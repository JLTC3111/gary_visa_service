import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const folder=new URL('../supabase/migrations/',import.meta.url);
const limits='20261225123000_visa_visitor_chat_limit.sql';
const lastChatUpdate='20261124115915_visa_crm_relationships.sql';
const emailRule='20261228012500_visa_visitor_chat_email.sql';

test('visitors who are not signed in can start only so many chats',async t=>{
 const db=new PGlite(),customer=randomUUID();
 const q=(sql,params=[])=>db.query(sql,params);
 const as=async(role,id='')=>{await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);if(role)await db.exec('set role '+role);};
 const headers=value=>q("select set_config('request.headers',$1,false)",[value?JSON.stringify(value):'']);
 const from=address=>headers({'x-forwarded-for':address+', 10.0.0.1'});
 const open=async(email='',token=randomBytes(32).toString('hex'),message=randomUUID())=>
  (await q("select public.gary_open_chat($1,'Visitor',$2,'Hello',$3,null) as chat",[token,email,message])).rows[0].chat;
 const refused=email=>assert.rejects(open(email),error=>error.code==='P0001');
 const saved=async()=>{await as();const {rows}=await q('select (select count(*)::int from public.gary_chat_conversations) as chats,(select count(*)::int from public.gary_crm_contacts) as contacts');await as('anon');return rows[0];};
 const fresh=async()=>{await as();await q('delete from gary_private.visitor_chat_counts');await as('anon');};
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema storage;create schema realtime;
  create function realtime.send(payload jsonb,event text,topic text,private boolean default true) returns void language sql as 'select';
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',email_confirmed_at timestamptz default now(),banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean default false);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth,storage to authenticated,anon;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner_id text,metadata jsonb,created_at timestamptz default now());
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name,'/') $$;
  alter table storage.objects enable row level security;create publication supabase_realtime;`);
 for(const name of (await readdir(folder)).filter(name=>name<=lastChatUpdate||name===limits).sort())await db.exec(await readFile(new URL(name,folder),'utf8'));
 await q("insert into auth.users(id,email) values($1,'customer@example.test')",[customer]);
 await as('authenticated',customer);await q("insert into public.gary_profiles(full_name,contact_email) values('Customer','customer@example.test')");

 await t.test('one connection can start five an hour, whatever email address it gives',async()=>{
  await fresh();await from('203.0.113.7');
  const token=randomBytes(32).toString('hex'),message=randomUUID();
  const first=await open('',token,message);
  for(const email of ['','','one@example.test','two@example.test'])await open(email);
  const before=await saved();
  await refused('');await refused('three@example.test');
  assert.deepEqual(await saved(),before,'a refused chat leaves no conversation or contact');
  assert.equal((await open('',token,message)).conversation.id,first.conversation.id,'an existing chat can still be reopened');
  await q('select public.gary_send_chat_message($1,$2,$3,$4)',[first.conversation.id,'One more question',randomUUID(),token]);
  await from('203.0.113.8');await open();
  await as();await q("update gary_private.visitor_chat_counts set started_at=started_at-interval '1 hour'");await as('anon');
  await from('203.0.113.7');await open();
  await as();assert.equal((await q('select count(*)::int as n from gary_private.visitor_chat_counts')).rows[0].n,2,'finished hours are removed');
 });

 await t.test('all of them together can start thirty an hour, and signed-in customers are not affected',async()=>{
  await fresh();
  for(let n=1;n<=30;n++){await from('198.51.100.'+n);await open();}
  await from('198.51.100.31');await refused('');
  await headers(null);await refused('');
  await as('authenticated',customer);assert.ok((await open('customer@example.test')).conversation.id);
 });

 await t.test('an IPv6 block is one connection, and an unreadable address uses only the shared limit',async()=>{
  await fresh();
  for(let n=1;n<=5;n++){await from('2001:db8:1:2::'+n);await open();}
  await from('2001:db8:1:2:ffff::9');await refused('');
  await from('2001:db8:1:3::1');await open();
  for(const value of [{'x-forwarded-for':'unknown'},{'x-forwarded-for':''},{'user-agent':'test'}])for(let n=1;n<=3;n++){await headers(value);await open();}
 });

 await t.test('no address is kept in a readable form, and nobody can read or change the counts',async()=>{
  await fresh();await from('203.0.113.7');await open();
  await as();const sources=(await q("select encode(source,'hex') as source from gary_private.visitor_chat_counts")).rows.map(row=>row.source);
  assert.equal(sources.length,2);
  assert.ok(!sources.includes(createHash('sha256').update('203.0.113.7').digest('hex')),'a fingerprint cannot be matched without the key');
  assert.ok(!sources.some(source=>Buffer.from(source,'hex').toString('latin1').includes('203.0.113.7')));
  for(const role of ['anon','authenticated','service_role'])for(const sql of ['select * from gary_private.visitor_chat_counts','delete from gary_private.visitor_chat_counts',
   'select * from gary_private.visitor_chat_key','select gary_private.limit_visitor_chats()',"select gary_private.count_visitor_chat('all')"]){
   await as(role,role==='authenticated'?customer:'');await assert.rejects(q(sql),error=>error.code==='42501',role+': '+sql);
  }
 });

 await t.test('the email update refuses a new visitor chat without an address, and keeps the limits',async()=>{
  await fresh();await from('203.0.113.7');
  const token=randomBytes(32).toString('hex'),message=randomUUID(),earlier=await open('',token,message);
  await as();await db.exec(await readFile(new URL(emailRule,folder),'utf8'));
  const before=await saved();
  await assert.rejects(open(''),error=>error.code==='22023');
  assert.deepEqual(await saved(),before,'a refused chat leaves no conversation or contact');
  assert.equal((await open('',token,message)).conversation.id,earlier.conversation.id,'an earlier chat can still be reopened');
  await q('select public.gary_send_chat_message($1,$2,$3,$4)',[earlier.conversation.id,'One more question',randomUUID(),token]);
  for(const name of ['one','two','three','four'])await open(name+'@example.test');
  await refused('five@example.test');
  await as('authenticated',customer);assert.ok((await open('')).conversation.id,'the account already has an address');
 });
});
