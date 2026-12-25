import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {database,denied,origin,png,r2Server,uid} from './r2-test-fixture.mjs';
import {createCmsMediaHandler} from '../supabase/functions/_shared/cms-media-handler.mjs';
import {createAgencyCmsAdapter} from '../dist/cms.js';
import {publicCmsImage} from '../dist/cms-articles.js';

const bucket='visa-cms-test';
const cmsDatabase=async()=>{
 const h=await database();
 const enable=(on=true)=>h.admin(`insert into gary_private.cms_r2_config(bucket,public_origin,enabled) values($1,$2,$3)
  on conflict(singleton) do update set enabled=excluded.enabled`,[bucket,origin,on]);
 return {...h,enable};
};
const bucketServer=()=>r2Server(bucket,origin);
const reserveArgs=(who,extension='png',mime='image/png')=>({p_path:`${uid[who]}/${randomUUID()}.${extension}`,p_name:'cover.png',p_mime:mime,p_size:png.length,
 p_alt_en:'Cover',p_alt_vi:'Ảnh bìa',p_caption_en:'',p_caption_vi:'',p_public_confirmed:true});

// Dispatches the handler's PostgREST calls to the isolated database.
function service(h,r2,options={}){
 const hooks={};
 const fetcher=async(address,init)=>{
  const name=address.split('/').at(-1),token=init.headers.Authorization?.slice(7),args=JSON.parse(init.body);
  if(name==='gary_cms_r2_settle'){assert.equal(init.headers.apikey,'sb_secret_test');if(hooks.settleFails){delete hooks.settleFails;return new Response('{}',{status:500});}}
  else if(!uid[token])return Response.json({code:'PGRST301'},{status:401});
  try{const rows=await h.call(token,name,args,name==='gary_cms_r2_settle'?'service_role':'authenticated');return Response.json(Object.values(rows[0])[0]);}
  catch(error){return Response.json({code:error.code,message:error.message},{status:error.code==='42501'?403:400});}
 };
 const handle=createCmsMediaHandler({url:'https://db.test',publishableKey:'public',serviceKey:'sb_secret_test',bucket,publicOrigin:origin,storage:r2.storage,fetcher,...options});
 const send=async(method,who,id,body,type='image/png')=>{
  const response=await handle(new Request('https://edge.test',{method,body,headers:{...(who?{authorization:'Bearer '+who}:{}),'x-cms-media-id':id,...(body?{'content-type':type}:{})}}));
  return {status:response.status,...await response.json()};
 };
 return {send,handle,hooks};
}

test('R2 is off by default and existing Supabase images are unaffected by enabling it',async()=>{
 const h=await cmsDatabase();
 try{
  const args=reserveArgs('editor');
  const [row]=await h.call('editor','gary_cms_reserve_media',args);
  assert.deepEqual([row.provider,row.bucket,row.public_origin],['supabase','gary-cms-media',null]);
  await h.enable();
  // An upload already in progress finishes on the provider that was reserved.
  await h.call('editor','gary_cms_capabilities',{});
  await h.db.query("insert into storage.objects(bucket_id,name,metadata) values('gary-cms-media',$1,$2)",[args.p_path,JSON.stringify({mimetype:'image/png',size:png.length})]);
  const register={p_path:args.p_path,p_name:'cover.png',p_mime:'image/png',p_size:png.length};
  assert.equal((await h.call('editor','gary_cms_register_media',register))[0].state,'ready');
  const url='https://duyiihsmaqfgwezmsnjs.supabase.co/storage/v1/object/public/gary-cms-media/'+args.p_path;
  assert.equal((await h.admin('select gary_private.cms_asset_key($1) k',[url]))[0].k,args.p_path);
  assert.equal((await h.admin('select gary_private.cms_asset_key($1) k',[origin+'/'+args.p_path]))[0].k,null);
  await denied(h.call('editor','gary_cms_r2_target',{p_id:row.id,p_action:'store'}),'CMS_MEDIA_DENIED');
  assert.equal((await h.call('owner','gary_cms_prepare_media_removal',{p_id:row.id}))[0].state,'deleting');
  assert.equal((await h.call('owner','gary_cms_confirm_media_removal',{p_id:row.id}))[0].gary_cms_confirm_media_removal,false);
  await h.admin("delete from storage.objects where name=$1",[args.p_path]);
  assert.equal((await h.call('owner','gary_cms_confirm_media_removal',{p_id:row.id}))[0].gary_cms_confirm_media_removal,true);
 }finally{await h.db.close();}
});

test('R2 images require server verification, publish, resist misuse and are removed once unused',async()=>{
 const h=await cmsDatabase(),r2=bucketServer(),edge=service(h,r2);
 try{
  await h.enable();
  const reserve=async()=>(await h.call('editor','gary_cms_reserve_media',reserveArgs('editor')))[0];
  const state=async id=>(await h.admin('select state,sha256 from public.gary_cms_media where id=$1',[id]))[0];
  const row=await reserve();
  assert.deepEqual([row.provider,row.bucket,row.public_origin],['r2',bucket,origin]);

  // Browsers cannot complete an R2 image or use its reservation on Supabase.
  await denied(h.call('editor','gary_cms_register_media',{p_path:row.object_path,p_name:'cover.png',p_mime:'image/png',p_size:png.length}),'CMS_MEDIA_MISSING');
  await assert.rejects(h.db.query("insert into storage.objects(bucket_id,name) values('gary-cms-media',$1)",[row.object_path]),{code:'42501'});
  await assert.rejects(h.call('editor','gary_cms_r2_settle',{p_id:row.id,p_result:'ready',p_sha256:'0'.repeat(64)}),{code:'42501'});
  await assert.rejects(h.db.query('select * from gary_private.cms_r2_config'),{code:'42501'});

  assert.equal((await edge.send('PUT',null,row.id,png)).status,401);
  assert.equal((await edge.send('PUT','stranger',row.id,png)).status,401);
  for(const who of ['customer','publisher','editor2'])assert.equal((await edge.send('PUT',who,row.id,png)).status,403,who);
  assert.equal((await edge.send('PUT','editor',row.id,Buffer.concat([png,png]))).status,415);
  assert.equal((await edge.send('PUT','editor',row.id,png.subarray(1))).status,415);
  assert.equal((await edge.send('PUT','editor',row.id,Buffer.alloc(png.length,'<'))).status,415,'declared type must match the bytes');
  assert.equal((await edge.send('POST','editor',row.id)).status,502,'nothing has been stored yet');
  assert.equal(r2.objects.size,0);
  assert.equal((await service(h,r2,{bucket:'other-bucket'}).send('PUT','editor',row.id,png)).status,503);

  // Bytes stored, then the final database step fails: a recheck completes it.
  edge.hooks.settleFails=true;
  assert.equal((await edge.send('PUT','editor',row.id,png)).status,502);
  assert.equal((await state(row.id)).state,'reserved');
  assert.deepEqual(await edge.send('POST','editor',row.id),{status:200,ok:true});
  assert.deepEqual(await state(row.id),{state:'ready',sha256:createHash('sha256').update(png).digest('hex')});
  assert.deepEqual(await edge.send('PUT','editor',row.id,png),{status:200,ok:true},'repeating a finished upload is harmless');

  // A lost response is retried against the same key; different bytes are not accepted.
  const retried=await reserve();
  r2.objects.set(retried.object_path,{body:png,type:'image/png'});
  assert.equal((await edge.send('PUT','editor',retried.id,png)).status,200);
  const conflicting=await reserve(),changed=Buffer.from(png);changed[changed.length-1]^=1;
  r2.objects.set(conflicting.object_path,{body:changed,type:'image/png'});
  assert.equal((await edge.send('PUT','editor',conflicting.id,png)).status,409);
  assert.equal((await state(conflicting.id)).state,'reserved');

  // Publish with the R2 cover, and refuse lookalike addresses.
  const url=origin+'/'+row.object_path;
  const record={kind:'article',slug:'r2-cover',title_en:'Title',title_vi:'Tiêu đề',summary_en:'Summary',summary_vi:'Tóm tắt',body_en:'Body',body_vi:'Nội dung',data:{category:'work',image_url:url}};
  const save=async data=>(await h.call('editor','gary_cms_save',{p_record:JSON.stringify({...record,...data}),p_expected_version:null}))[0];
  for(const image_url of ['https://evil.example.test/'+row.object_path,url+'?x','https://duyiihsmaqfgwezmsnjs.supabase.co/storage/v1/object/public/gary-cms-media/'+row.object_path,origin+'/'+conflicting.object_path])
   await denied(save({slug:'bad-cover',data:{category:'work',image_url}}),'CMS_MEDIA_NOT_PUBLIC');
  let entry=await save();
  entry=(await h.call('editor','gary_cms_transition',{p_id:entry.id,p_status:'review',p_expected_version:entry.version}))[0];
  entry=(await h.call('publisher','gary_cms_transition',{p_id:entry.id,p_status:'published',p_expected_version:entry.version}))[0];
  const [live]=await h.admin('select content from public.gary_cms_public where entry_id=$1',[entry.id]);
  assert.equal(live.content.data.image_url,url);assert.equal(live.content.data.image_alt_vi,'Ảnh bìa');
  assert.ok((await h.call('editor','gary_cms_ready_images',{})).some(image=>image.object_path===row.object_path&&image.provider==='r2'&&image.public_origin===origin));
  await denied(h.call('owner','gary_cms_prepare_media_removal',{p_id:row.id}),'CMS_MEDIA_IN_USE');
  assert.equal((await edge.send('DELETE','owner',row.id)).status,409,'removal must be prepared first');
  assert.ok(r2.objects.has(row.object_path));

  // Removal is settled only once R2 confirms the object is gone.
  await denied(h.call('editor','gary_cms_prepare_media_removal',{p_id:retried.id}),'CMS_MEDIA_DENIED');
  await h.call('owner','gary_cms_prepare_media_removal',{p_id:retried.id});
  assert.equal((await edge.send('DELETE','editor',retried.id)).status,403);
  r2.hooks.keep=true;assert.equal((await edge.send('DELETE','owner',retried.id)).status,409);assert.equal((await state(retried.id)).state,'deleting');
  delete r2.hooks.keep;assert.equal((await edge.send('DELETE','owner',retried.id)).status,200);
  assert.equal((await state(retried.id)).state,'removed');assert.ok(!r2.objects.has(retried.object_path));
  assert.equal((await h.call('owner','gary_cms_confirm_media_removal',{p_id:retried.id}))[0].gary_cms_confirm_media_removal,true);

  // An upload overtaken by a removal does not leave an orphan behind.
  const raced=await reserve();
  r2.hooks.afterPut=()=>h.call('owner','gary_cms_prepare_media_removal',{p_id:raced.id});
  assert.equal((await edge.send('PUT','editor',raced.id,png)).status,409);
  assert.ok(!r2.objects.has(raced.object_path));

  // Turning R2 off affects new reservations only.
  await h.enable(false);
  assert.equal((await reserve()).provider,'supabase');
  assert.equal((await h.admin('select gary_private.cms_asset_key($1) k',[url]))[0].k,row.object_path);
 }finally{await h.db.close();}
});

test('the CMS client sends R2 reservations to the server and recovers a lost response',async()=>{
 const owner=uid.editor,calls=[];let row,failPut=true;
 const file=new File([png],'cover.png',{type:'image/png'});
 const db={
  storage:{from:()=>({getPublicUrl:()=>assert.fail('R2 rows never use Supabase URLs'),upload:()=>assert.fail('unexpected Supabase upload'),remove:()=>assert.fail('unexpected Supabase removal')})},
  rpc:async(name,args)=>{
   calls.push(name);
   if(name==='gary_cms_reserve_media')return {data:row={id:randomUUID(),provider:'r2',public_origin:origin,object_path:args.p_path,file_name:args.p_name,mime_type:args.p_mime,size_bytes:args.p_size,alt_en:'A',alt_vi:'B',state:'reserved',uploaded_by:owner}};
   if(name==='gary_cms_register_media')return {data:row={...row,state:'ready'}};
   if(name==='gary_cms_prepare_media_removal')return {data:{...row,state:'deleting'}};
   if(name==='gary_cms_confirm_media_removal')return {data:true};
   assert.fail(name);
  },
  functions:{async invoke(name,{method,headers,body}){
   assert.equal(name,'visa-cms-media');assert.equal(headers['x-cms-media-id'],row.id);calls.push(method);
   if(method==='PUT'){assert.equal(body.size,png.length);assert.equal(headers['Content-Type'],'image/png');if(failPut)return {error:{context:Response.json({error:'CMS_MEDIA_MISSING'},{status:502})}};}
   return {data:{ok:true}};
  }}
 };
 const adapter=createAgencyCmsAdapter({db,isStaff:()=>true,getUser:()=>({id:owner}),mediaOrigin:origin});
 globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
 try{
  const metadata={alt_en:'A',alt_vi:'B',publicConfirmed:true};
  assert.equal((await adapter.uploadMedia(file,metadata)).url,origin+'/'+row.object_path);
  assert.deepEqual(calls.splice(0),['gary_cms_reserve_media','PUT','POST','gary_cms_register_media']);
  failPut=false;await adapter.uploadMedia(file,metadata);
  assert.deepEqual(calls.splice(0),['gary_cms_reserve_media','PUT','gary_cms_register_media']);
  await adapter.removeMedia(row.id);
  assert.deepEqual(calls.splice(0),['gary_cms_prepare_media_removal','DELETE','gary_cms_confirm_media_removal']);
 }finally{delete globalThis.createImageBitmap;}
 const url=origin+'/'+row.object_path;
 assert.equal(publicCmsImage(url,undefined,origin),url);
 assert.equal(publicCmsImage(url),'','an unconfigured origin is refused');
 assert.equal(publicCmsImage('https://visa-media.garyagency.com/'+row.object_path),'https://visa-media.garyagency.com/'+row.object_path,'the configured origin is accepted');
 assert.equal(publicCmsImage('https://media.example.test.evil.test/'+row.object_path,undefined,origin),'');
});
