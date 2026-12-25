begin;

-- Visitors who are not signed in could start any number of chats. The existing check
-- counts chats by email address or account, and a visitor can leave the email out or
-- change it each time. Each new chat also adds a contact.
--
-- Count these visitors' new chats in one-hour periods: 5 from one connection, and 30
-- from all of them together. Signed-in customers keep their own limit of 3.
create table gary_private.visitor_chat_counts (
 source bytea primary key,
 started_at timestamptz not null,
 chats integer not null
);
-- An address is kept only as a keyed fingerprint, until the first new chat after its
-- hour ends. The key never leaves the database.
create table gary_private.visitor_chat_key (
 singleton boolean primary key default true check(singleton),
 key text not null default gen_random_uuid()::text||gen_random_uuid()::text
);
insert into gary_private.visitor_chat_key default values;
alter table gary_private.visitor_chat_counts enable row level security;
alter table gary_private.visitor_chat_key enable row level security;
revoke all on gary_private.visitor_chat_counts,gary_private.visitor_chat_key from public,anon,authenticated,service_role;

create function gary_private.count_visitor_chat(p_source bytea) returns integer
language sql security definer set search_path='' as $$
 insert into gary_private.visitor_chat_counts as c(source,started_at,chats) values(p_source,clock_timestamp(),1)
 on conflict(source) do update set
  started_at=case when c.started_at<=excluded.started_at-interval '1 hour' then excluded.started_at else c.started_at end,
  chats=case when c.started_at<=excluded.started_at-interval '1 hour' then 1 else c.chats+1 end
 returning chats;
$$;

-- A refusal rolls back its own count, so waiting out the hour is always enough.
create function gary_private.limit_visitor_chats() returns void
language plpgsql security definer set search_path='' as $$
declare v_address inet; v_network text; v_connection integer:=0;
begin
 begin
  -- Supabase puts the visitor's address first in this header. A script can forge it,
  -- which is why the shared limit exists.
  v_address:=trim(split_part(nullif(current_setting('request.headers',true),'')::json->>'x-forwarded-for',',',1))::inet;
 exception when invalid_text_representation then v_address:=null;
 end;
 -- One IPv6 connection can use every address in its /64 block. Without a readable
 -- address, only the shared limit applies.
 v_network:=case family(v_address) when 4 then host(v_address) when 6 then network(set_masklen(v_address,64))::text end;
 if v_network is not null then
  select gary_private.count_visitor_chat(sha256(convert_to(k.key||v_network,'UTF8'))) into v_connection from gary_private.visitor_chat_key k;
 end if;
 if v_connection>5 or gary_private.count_visitor_chat('all')>30 then
  raise exception 'Please continue your existing conversation or try again later.' using errcode='P0001';
 end if;
 delete from gary_private.visitor_chat_counts where source in (
  select c.source from gary_private.visitor_chat_counts c where c.started_at<=clock_timestamp()-interval '1 hour' for update skip locked);
end;$$;
revoke all on function gary_private.count_visitor_chat(bytea),gary_private.limit_visitor_chats() from public,anon,authenticated,service_role;

-- The same function as before, with the visitor limit added before a contact is created.
create or replace function gary_private.open_chat(p_token text,p_name text,p_email text,p_message text,p_client_id uuid,p_service text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_hash bytea; v_id uuid; v_contact uuid; v_profile uuid; v_name text; v_email text;
begin
 if p_token is null or p_name is null or p_email is null or p_message is null
  or p_token !~ '^[0-9a-f]{64}$' or char_length(trim(p_name)) not between 2 and 100 or char_length(p_email)>254
  or (p_email<>'' and p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') or char_length(trim(p_message)) not between 1 and 4000 or p_client_id is null
  or (p_service is not null and p_service not in('visa','work','residence','documents')) then raise exception 'Please check your chat details.' using errcode='22023'; end if;
 v_hash:=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8'));
 perform pg_advisory_xact_lock(hashtextextended(encode(v_hash,'hex'),0));
 select conversation_id into v_id from gary_private.chat_sessions where token_hash=v_hash;
 if v_id is not null then return gary_private.read_chat(v_id,p_token,null,null,true); end if;
 v_profile:=auth.uid();v_name:=trim(p_name);v_email:=lower(trim(p_email));
 if v_profile is not null and gary_private.is_staff() then raise exception 'Use the staff inbox to reply to conversations.' using errcode='42501'; end if;
 if v_profile is not null and not exists(select 1 from public.gary_profiles where id=v_profile) then raise exception 'Please complete your profile first.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_email,1));
 if v_profile is not null then perform pg_advisory_xact_lock(hashtextextended(v_profile::text,2)); end if;
 if (select count(*) from public.gary_chat_conversations where ((v_email<>'' and lower(visitor_email)=v_email) or (v_profile is not null and customer_id=v_profile)) and created_at>clock_timestamp()-interval '1 hour')>=3 then
  raise exception 'Please continue your existing conversation or try again later.' using errcode='P0001';
 end if;
 if v_profile is null then perform gary_private.limit_visitor_chats(); end if;
 if v_profile is not null then
  select id into v_contact from public.gary_crm_contacts where profile_id=v_profile;
 elsif v_email<>'' then
  select id into v_contact from public.gary_crm_contacts where profile_id is null and source='website_chat'
    and deleted_at is null and not internal_test and stage<>'archived'
    and lower(btrim(email))=v_email and lower(btrim(full_name))=lower(v_name) order by created_at,id limit 1;
 end if;
 if v_contact is null then
  insert into public.gary_crm_contacts(profile_id,full_name,email,stage,source,interested_service)
  values(v_profile,v_name,v_email,'lead','website_chat',p_service) on conflict(profile_id) do nothing returning id into v_contact;
  if v_contact is null then select id into v_contact from public.gary_crm_contacts where profile_id=v_profile; end if;
 end if;
 insert into public.gary_chat_conversations(contact_id,customer_id,visitor_name,visitor_email,subject)
 values(v_contact,v_profile,v_name,v_email,coalesce(p_service,'Website')||' enquiry') returning id into v_id;
 insert into gary_private.chat_sessions(conversation_id,token_hash,guest_allowed) values(v_id,v_hash,v_profile is null);
 perform gary_private.send_chat(v_id,p_message,p_client_id,p_token);
 return gary_private.read_chat(v_id,p_token,null,null,true);
end;$$;

commit;
