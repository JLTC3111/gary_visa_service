import test from 'node:test';
import assert from 'node:assert/strict';
import {database,denied,png,r2Server,uid} from './r2-test-fixture.mjs';
import {createPrivateFilesHandler} from '../supabase/functions/_shared/private-files-handler.mjs';
import {createProfilePhotoHandler} from '../supabase/functions/_shared/profile-photo-handler.mjs';
import {r2Photos} from '../supabase/functions/_shared/r2-photos.mjs';
import {caseDocumentUrl,profilePhotoUrl,storeCaseDocument} from '../dist/private-files.js';

const bucket='visa-private-test';
const webp=Buffer.from('UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoQABAAAMAWJaACdLoB+AADsAD+8ut//cHHsHHsHH71v/z8zu3F/OYAAAA=','base64');
const serviceOnly=new Set(['gary_document_settle','gary_document_cleanup','visa_avatar_maintenance']);

async function setup(){
 const h=await database(),r2=r2Server(bucket),hooks={};
 const enable=(documents,photos)=>h.admin(`insert into gary_private.private_r2_config(bucket,documents,photos) values($1,$2,$3)
  on conflict(singleton) do update set documents=excluded.documents,photos=excluded.photos`,[bucket,documents,photos]);
 // PostgREST and Auth stand-in: the bearer token is the fixture person's name.
 const fetcher=async(address,init={})=>{
  const target=new URL(address),name=target.pathname.split('/').at(-1),token=init.headers.Authorization?.slice(7);
  if(name==='user')return uid[token]?Response.json({id:uid[token]}):new Response('{}',{status:401});
  if(name==='visa_avatar_profiles')return Response.json([]);
  const service=serviceOnly.has(name);
  if(service)assert.equal(init.headers.apikey,'sb_secret_test');
  else if(!uid[token])return Response.json({},{status:401});
  if(name==='gary_document_settle'&&hooks.settleFails){delete hooks.settleFails;return new Response('{}',{status:500});}
  try{
   const rows=await h.call(token,name,JSON.parse(init.body),service?'service_role':'authenticated');
   return Response.json(name==='gary_document_cleanup'?rows.map(row=>Object.values(row)[0]):Object.values(rows[0])[0]);
  }catch(error){return Response.json({code:error.code,message:error.message},{status:error.code==='42501'?403:error.code==='PT409'?409:400});}
 };
 const settings={url:'https://db.test',publishableKey:'public',serviceKey:'sb_secret_test',fetcher},tasks=[];
 const handle=createPrivateFilesHandler({...settings,bucket,storage:r2.storage,defer:task=>tasks.push(task)});
 // Background cleanup shares the fixture's one connection, so let it finish.
 const send=async(method,who,id,body,{kind='document',type='image/png'}={})=>{
  const response=await handle(new Request('https://edge.test',{method,body,
   headers:{...(who?{authorization:'Bearer '+who}:{}),'x-file-id':id,'x-file-kind':kind,...(body?{'content-type':type}:{})}}));
  await Promise.all(tasks.splice(0));return response;
 };
 const status=async(...args)=>(await send(...args)).status;
 const caseFor=async who=>(await h.call(who,'gary_test_case',{}))[0].id;
 await h.admin(`create function public.gary_test_case() returns table(id uuid) language sql security invoker as $$
  insert into public.gary_applications(service,subject,details) values('visa','Fixture case','Fixture details') returning id $$`);
 for(const who of ['customer','customer2'])await h.admin("insert into public.gary_profiles(id,full_name) values($1,$2) on conflict do nothing",[uid[who],'Fixture '+who]);
 const reserve=async(who,id,size=png.length,mime='image/png')=>(await h.call(who,'gary_reserve_document',{p_application_id:id,p_name:'passport.png',p_mime:mime,p_size:size}))[0].gary_reserve_document;
 return {...h,r2,hooks,enable,settings,tasks,send,status,caseFor,reserve};
}

test('case documents in R2 follow the same access as the case, and stay private',async()=>{
 const h=await setup();
 try{
  const caseId=await h.caseFor('customer');
  assert.equal(await h.reserve('customer',caseId),null,'R2 is off by default');
  await h.enable(true,false);
  for(const who of ['customer2','agent','editor'])await denied(h.reserve(who,caseId),'DOCUMENT_DENIED');
  const file=await h.reserve('customer',caseId);
  assert.equal(file.object_path,`${caseId}/${uid.customer}/${file.id}.png`);

  await assert.rejects(h.db.query("insert into public.gary_documents(application_id,object_path,file_name,mime_type,size_bytes,provider) values($1,$2,'x','image/png',1,'r2')",[caseId,file.object_path]),{code:'42501'});
  await assert.rejects(h.db.query('select * from gary_private.r2_documents'),{code:'42501'});
  await assert.rejects(h.call('customer','gary_document_settle',{p_id:file.id,p_result:'ready',p_sha256:'0'.repeat(64)}),{code:'42501'});

  assert.equal(await h.status('PUT',null,file.id,png),401);
  for(const who of ['customer2','agent','opsAdmin'])assert.equal(await h.status('PUT',who,file.id,png),403,who);
  assert.equal(await h.status('PUT','customer',file.id,Buffer.alloc(png.length,'<')),415);
  assert.equal(h.r2.objects.size,0);
  assert.equal(await h.status('GET','customer',file.id),404,'an unfinished upload cannot be opened');

  h.hooks.settleFails=true;
  assert.equal(await h.status('PUT','customer',file.id,png),502);
  assert.equal(await h.status('POST','customer',file.id),200,'a lost response is recovered');
  assert.deepEqual([...h.r2.objects.keys()],['documents/'+file.object_path]);
  const [row]=await h.admin('select * from public.gary_documents where id=$1',[file.id]);
  assert.deepEqual([row.provider,row.uploaded_by,row.file_name,row.application_id],['r2',uid.customer,'passport.png',caseId]);

  for(const who of ['customer','opsAdmin']){
   const {url}=await (await h.send('GET',who,file.id)).json(),link=new URL(url);
   assert.ok(link.hostname.endsWith('.r2.cloudflarestorage.com'));assert.equal(link.searchParams.get('X-Amz-Expires'),'60');
  }
  for(const who of ['customer2','agent','editor'])assert.equal(await h.status('GET',who,file.id),404,who);
  await h.admin('update public.gary_applications set assigned_staff_id=$1 where id=$2',[uid.agent,caseId]);
  assert.equal(await h.status('GET','agent',file.id),200,'the assigned staff member gains access');
  assert.equal(await h.status('DELETE','customer',file.id),403,'a saved document cannot be discarded');
  assert.equal(await h.status('DELETE','opsAdmin',file.id),403,'removal requires permanent deletion');

  // A document already in Supabase is unaffected.
  const old=`${caseId}/${uid.customer}/old.pdf`;
  await h.admin("insert into public.gary_documents(application_id,uploaded_by,object_path,file_name,mime_type,size_bytes) values($1,$2,$3,'old.pdf','application/pdf',10)",[caseId,uid.customer,old]);
  assert.equal((await h.admin('select provider from public.gary_documents where object_path=$1',[old]))[0].provider,'supabase');
 }finally{await h.db.close();}
});

test('permanent deletion waits for R2 and leaves no customer files behind',async()=>{
 const h=await setup();
 try{
  await h.enable(true,false);
  const caseId=await h.caseFor('customer'),saved=await h.reserve('customer',caseId),pending=await h.reserve('customer',caseId);
  assert.equal(await h.status('PUT','customer',saved.id,png),200);
  await h.admin("insert into gary_private.trash_retention(kind,minimum_days) values('case',0) on conflict(kind) do update set minimum_days=0");
  const [{result:{deleted_at}}]=(await h.call('opsAdmin','gary_trash_record',{p_kind:'case',p_id:caseId,p_expected_version:null})).map(row=>({result:row.gary_trash_record}));
  assert.equal(await h.status('GET','customer',saved.id),404,'a case in Trash hides its files');
  assert.equal(await h.status('PUT','customer',pending.id,png),403,'a case in Trash accepts no files');
  assert.equal(await h.status('DELETE','opsAdmin',saved.id),403);
  const purge=async()=>(await h.call('opsAdmin','gary_permanently_delete_trash',{p_kind:'case',p_id:caseId,p_deleted_at:deleted_at,p_confirmed:true}))[0].gary_permanently_delete_trash;
  const first=await purge();
  assert.equal(first.deleted,false);assert.deepEqual(first.files.sort(),[saved.id,pending.id].sort());
  await denied(h.call('opsAdmin','gary_restore_record',{p_kind:'case',p_id:caseId,p_expected_version:null}),'AGENCY_PURGE_IN_PROGRESS');
  assert.equal(await h.status('DELETE','agent',saved.id),403);
  h.r2.hooks.keep=true;assert.equal(await h.status('DELETE','opsAdmin',saved.id),409);assert.equal((await purge()).deleted,false,'an unconfirmed removal blocks deletion');
  delete h.r2.hooks.keep;
  for(const id of first.files)assert.equal(await h.status('DELETE','opsAdmin',id),200);
  assert.equal(h.r2.objects.size,0);
  assert.equal((await purge()).deleted,true);
  assert.equal((await h.admin('select 1 from gary_private.r2_documents')).length,0);
  assert.equal((await h.admin('select 1 from public.gary_documents')).length,0);
 }finally{await h.db.close();}
});

test('discarded, overtaken and abandoned uploads are removed from R2',async()=>{
 const h=await setup();
 try{
  await h.enable(true,false);
  const caseId=await h.caseFor('customer');
  const discarded=await h.reserve('customer',caseId);
  h.hooks.settleFails=true;await h.status('PUT','customer',discarded.id,png);assert.equal(h.r2.objects.size,1);
  assert.equal(await h.status('DELETE','customer2',discarded.id),403);
  assert.equal(await h.status('DELETE','customer',discarded.id),200);assert.equal(h.r2.objects.size,0);

  // The case moves to Trash while the bytes are in flight.
  const raced=await h.reserve('customer',caseId);
  h.r2.hooks.afterPut=()=>h.admin('update public.gary_applications set deleted_at=now() where id=$1',[caseId]);
  assert.equal(await h.status('PUT','customer',raced.id,png),409);
  assert.equal(h.r2.objects.size,0);assert.equal((await h.admin('select 1 from public.gary_documents')).length,0);
  await h.admin('update public.gary_applications set deleted_at=null where id=$1',[caseId]);

  const abandoned=await h.reserve('customer',caseId);
  h.hooks.settleFails=true;await h.status('PUT','customer',abandoned.id,png);
  await h.admin("update gary_private.r2_documents set touched_at=now()-interval '2 hours'");
  const next=await h.reserve('customer',caseId);
  assert.equal(await h.status('PUT','customer',next.id,png),200);
  assert.deepEqual([...h.r2.objects.keys()],['documents/'+next.object_path],'the next upload collects abandoned files');
  assert.deepEqual((await h.admin('select id from gary_private.r2_documents')).map(row=>row.id),[next.id]);
 }finally{await h.db.close();}
});

test('profile photos move to R2 on their next change and old copies are collected',async()=>{
 const h=await setup();
 try{
  const deferred=[];
  const photos=createProfilePhotoHandler({app:'visa',...h.settings,ownerHeader:'x-visa-avatar-owner',r2:r2Photos(bucket,h.r2.storage),defer:task=>deferred.push(task)});
  const change=async(who,version,method='POST')=>{
   const response=await photos(new Request('https://edge.test',{method,body:method==='POST'?webp:undefined,headers:{authorization:'Bearer '+who,'x-visa-avatar-owner':uid[who],'x-avatar-version':version,'content-type':'image/webp'}}));
   const result={status:response.status,...await response.json()};await Promise.all(deferred.splice(0));return result;
  };
  const read=(who,owner)=>h.send('GET',who,uid[owner],undefined,{kind:'photo'});
  await h.enable(false,true);
  const first=await change('agent','none');assert.equal(first.status,200);
  assert.deepEqual([...h.r2.objects.keys()],['avatars/'+first.path]);
  assert.equal((await h.admin('select provider from public.visa_avatar_profiles where user_id=$1',[uid.agent]))[0].provider,'r2');
  for(const who of ['agent','opsAdmin'])assert.deepEqual(Buffer.from(await (await read(who,'agent')).arrayBuffer()),webp,who);
  for(const who of ['customer','customer2'])assert.equal((await read(who,'agent')).status,404,who);
  assert.equal((await read(null,'agent')).status,401);

  const second=await change('agent',first.version);
  assert.deepEqual([...h.r2.objects.keys()],['avatars/'+second.path],'the replaced photo is removed');
  assert.equal((await change('agent',first.version)).status,409);
  const removed=await change('agent',second.version,'DELETE');assert.equal(removed.status,200);
  assert.ok(!h.r2.objects.has('avatars/'+second.path));
  assert.equal((await read('agent','agent')).status,404);
 }finally{await h.db.close();}
});

test('the browser falls back to Supabase, recovers uploads and accepts only R2 links',async()=>{
 const file=new File([png],'passport.png',{type:'image/png'}),calls=[],id='90000000-0000-4000-8000-0000000000aa';
 let reserved=null,outcome={};
 const db={rpc:async name=>{calls.push(name);return {data:reserved};},functions:{async invoke(name,{method,headers}){
  assert.equal(name,'visa-private-files');assert.equal(headers['x-file-id'],id);calls.push(method);
  return outcome[method]??{error:{context:Response.json({error:'documentUnavailable'},{status:502})}};
 }}};
 assert.equal(await storeCaseDocument(db,'case',file),false);assert.deepEqual(calls.splice(0),[],'off in this release: no request is made');
 assert.equal(await storeCaseDocument(db,'case',file,true),false);assert.deepEqual(calls.splice(0),['gary_reserve_document']);
 reserved={id};outcome={POST:{data:{ok:true}}};
 assert.equal(await storeCaseDocument(db,'case',file,true),true);assert.deepEqual(calls.splice(0),['gary_reserve_document','PUT','POST']);
 outcome={DELETE:{data:{ok:true}}};
 await assert.rejects(storeCaseDocument(db,'case',file,true),/documentUnavailable/);assert.deepEqual(calls.splice(0),['gary_reserve_document','PUT','POST','DELETE']);
 const host='a'.repeat(32)+'.r2.cloudflarestorage.com';
 outcome={GET:{data:{url:`https://${host}/x`}}};assert.equal((await caseDocumentUrl(db,id)).hostname,host);
 for(const url of [`https://${host}.evil.test/x`,`http://${host}/x`,'javascript:alert(1)']){outcome={GET:{data:{url}}};await assert.rejects(caseDocumentUrl(db,id));}
 outcome={GET:{data:new Blob([webp])}};assert.equal(await profilePhotoUrl(db,id),'data:image/webp;base64,'+webp.toString('base64'));
});
