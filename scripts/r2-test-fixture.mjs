import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createStorage} from '../supabase/functions/_shared/storage/index.mjs';
import {createR2Adapter} from '../supabase/functions/_shared/storage/r2.mjs';

// Every migration in order, on an isolated database with fixture people only.
export const uid=Object.fromEntries(['owner','editor','editor2','publisher','customer','customer2','agent','opsAdmin'].map((name,i)=>[name,`90000000-0000-4000-8000-00000000000${i+1}`]));
export const origin='https://media.example.test';
export const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8foAAAAASUVORK5CYII=','base64');
const migrations=new URL('../supabase/migrations/',import.meta.url);

export async function database(){
 const db=new PGlite(),q=(text,args=[])=>db.query(text,args);
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema storage;create schema realtime;
  create function realtime.send(payload jsonb,event text,topic text,private boolean default true) returns void language sql as $$ select $$;
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',email_confirmed_at timestamptz default now(),
   deleted_at timestamptz,is_anonymous boolean not null default false,banned_until timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  grant usage on schema auth,storage to authenticated,anon,service_role;grant execute on function auth.uid(),auth.jwt() to authenticated,anon;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb not null default '{}',user_metadata jsonb,unique(bucket_id,name));
  create function storage.allow_only_operation(p text) returns boolean language sql stable as $$ select coalesce(current_setting('test.storage_operation',true)=p,false) $$;
  alter table storage.objects enable row level security;grant select,insert,update,delete on storage.objects to authenticated,anon;`);
 for(const [name,id] of Object.entries(uid))await q('insert into auth.users(id,email) values($1,$2)',[id,name+'@example.test']);
 for(const name of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort()){
  try{await db.exec(await readFile(new URL(name,migrations),'utf8'));}catch(error){throw new Error(name+': '+error.message);}
 }
 for(const name of ['owner','editor','editor2','publisher'])await q('insert into gary_private.staff_members(user_id,site_owner) values($1,$2)',[uid[name],name==='owner']);
 for(const [name,role] of [['agent','staff'],['opsAdmin','admin']])await q('insert into gary_private.staff_members(user_id,operations_role) values($1,$2)',[uid[name],role]);
 await q("insert into gary_private.cms_members(user_id,role) values($1,'editor'),($2,'editor'),($3,'publisher')",[uid.editor,uid.editor2,uid.publisher]);
 const as=async(who,role='authenticated')=>{await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[uid[who]??'']);if(role)await db.exec('set role '+role);};
 const admin=async(text,args)=>{await as(null,null);return (await q(text,args)).rows;};
 const call=async(who,name,args,role)=>{
  await as(who,role);
  const keys=Object.keys(args);
  return (await q(`select * from public.${name}(${keys.map((key,i)=>`${key}=>$${i+1}`)})`,Object.values(args))).rows;
 };
 return {db,admin,call};
}
export const denied=(promise,message)=>assert.rejects(promise,error=>error.message===message);
// A signed-S3 stand-in for R2, driven through the real adapter.
export function r2Server(bucket,publicOrigin){
 const objects=new Map(),hooks={},log=[];
 const fetcher=async request=>{
  const key=decodeURIComponent(new URL(request.url).pathname.slice(1)),name=key.slice(bucket.length+1);
  log.push(request.method);
  assert.ok(key===bucket||key.startsWith(bucket+'/'));
  if(request.method==='PUT'){
   if(objects.has(name)){assert.equal(request.headers.get('if-none-match'),'*');return new Response('<Code>PreconditionFailed</Code>',{status:412});}
   objects.set(name,{body:Buffer.from(await request.arrayBuffer()),type:request.headers.get('content-type')});
   if(hooks.afterPut){const run=hooks.afterPut;delete hooks.afterPut;await run();}
   return new Response(null,{headers:{etag:'"e"'}});
  }
  if(request.method==='DELETE'){if(!hooks.keep)objects.delete(name);return new Response(null,{status:204});}
  if(key===bucket)return new Response(null);
  const object=objects.get(name);if(!object)return new Response(null,{status:404});
  return new Response(request.method==='HEAD'?null:object.body,{headers:{etag:'"e"','content-type':object.type,'content-length':String(object.body.length)}});
 };
 const adapter=createR2Adapter({accountId:'a'.repeat(32),signer:{sign:async(url,init)=>new Request(url,init)},fetcher,publicOrigins:publicOrigin?{[bucket]:publicOrigin}:{}});
 return {objects,hooks,log,storage:createStorage({adapters:{r2:adapter},buckets:[{provider:'r2',bucket,publicRead:Boolean(publicOrigin)}]})};
}
