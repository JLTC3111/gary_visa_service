begin;

-- Visitors could start a chat without an email address. When they closed the page, the
-- team had no way to answer them. Visitors who are not signed in must now leave one.
-- Signed-in customers already have an address in their account.
--
-- The website asks for the name and the email address too. Apply this only after that
-- version has been live for more than 4 hours. Until then, a browser can still run the
-- older chat window, which calls the email address optional.
--
-- The same function as before, with this rule added. Chats that already exist can
-- continue without an email address.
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
 if v_profile is null and v_email='' then raise exception 'Please check your chat details.' using errcode='22023'; end if;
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
