-- Permit active, protected Visa Site Owners to grant Admin roles.
-- Existing Admin assignments and Site Owner memberships retain their protection.
-- Reuse the existing audited Team Access RPCs and their execute privileges.
begin;

create or replace function gary_private.staff_access_list() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_operations text:=gary_private.operations_role(); v_cms text:=gary_private.cms_role(); v_owner boolean:=gary_private.is_site_owner(); v_members jsonb;
begin
  if not gary_private.is_staff() then raise exception 'AGENCY_STAFF_REQUIRED' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',s.user_id,'display_name',coalesce(s.display_name_override,gary_private.staff_identity_name(p.full_name,u.raw_user_meta_data),''),
    'display_name_override',s.display_name_override,'email',coalesce(u.email,''),'operations_role',s.operations_role,
    'cms_role',case when m.active then m.role end,'self',s.user_id=auth.uid(),
    'account',case when gary_private.staff_identity_eligible(s.user_id) then 'active' else 'unavailable' end,
    'manage_operations',not s.site_owner and (v_owner or v_operations is not distinct from 'admin') and s.user_id<>auth.uid() and s.operations_role is distinct from 'admin',
    'manage_cms',not s.site_owner and (v_owner or v_cms is not distinct from 'admin') and s.user_id<>auth.uid() and m.role is distinct from 'admin',
    'manage_membership',not s.site_owner and s.user_id<>auth.uid()
      and (v_operations is not distinct from 'admin' or v_cms is not distinct from 'admin')
      and gary_private.can_manage_membership(s.operations_role,m.role,m.active,
        v_operations is not distinct from 'admin',v_cms is not distinct from 'admin')
  ) order by lower(coalesce(s.display_name_override,gary_private.staff_identity_name(p.full_name,u.raw_user_meta_data),u.email,'')),s.user_id),'[]'::jsonb)
  into v_members
  from gary_private.staff_members s left join public.gary_profiles p on p.id=s.user_id
  left join auth.users u on u.id=s.user_id left join gary_private.cms_members m on m.user_id=s.user_id
  where gary_private.can_view_staff_account(s.user_id);
  return jsonb_build_object('members',v_members,'operations_role',v_operations,'cms_role',v_cms,'site_owner',v_owner);
end;
$$;

create or replace function gary_private.lookup_staff_account(p_email text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_user uuid;
begin
 if not gary_private.is_site_owner() and gary_private.operations_role() is distinct from 'admin' and gary_private.cms_role() is distinct from 'admin' then
  raise exception 'AGENCY_STAFF_ADMIN_REQUIRED' using errcode='42501';
 end if;
 v_user:=gary_private.staff_candidate(p_email);
 return (select jsonb_build_object('email',u.email,'full_name',gary_private.staff_identity_name(p.full_name,u.raw_user_meta_data))
  from auth.users u left join public.gary_profiles p on p.id=u.id where u.id=v_user);
end;$$;

create or replace function gary_private.add_staff_member(p_email text,p_operations_role text,p_cms_role text,p_full_name text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_operations text:=gary_private.operations_role();v_cms text:=gary_private.cms_role();v_user uuid; v_owner boolean:=gary_private.is_site_owner();
 v_name text:=nullif(btrim(p_full_name),'');v_identity_name text;v_stored_cms text;v_cms_active boolean;
begin
 if not v_owner and v_operations is distinct from 'admin' and v_cms is distinct from 'admin' then
  raise exception 'AGENCY_STAFF_ADMIN_REQUIRED' using errcode='42501';
 end if;
 if not v_owner and (p_operations_role='admin' or p_cms_role='admin') then raise exception 'AGENCY_PROTECTED_ROLE' using errcode='42501';end if;
 if (p_operations_role is not null and p_operations_role not in('staff','manager','admin')) or (p_cms_role is not null and p_cms_role not in('editor','publisher','admin')) then
  raise exception 'AGENCY_ROLE_INVALID' using errcode='22023';
 end if;
 if p_operations_role is null and p_cms_role is null then raise exception 'AGENCY_ROLE_REQUIRED' using errcode='22023';end if;
 if p_operations_role is not null and not v_owner and v_operations is distinct from 'admin' then raise exception 'AGENCY_OPERATIONS_ADMIN_REQUIRED' using errcode='42501';end if;
 if p_cms_role is not null and not v_owner and v_cms is distinct from 'admin' then raise exception 'AGENCY_CMS_ADMIN_REQUIRED' using errcode='42501';end if;
 if char_length(v_name)>100 or v_name ~ '[[:cntrl:]]' then raise exception 'AGENCY_STAFF_NAME_INVALID' using errcode='22023';end if;
 v_user:=gary_private.staff_candidate(p_email);
 if v_user=auth.uid() then raise exception 'AGENCY_SELF_ROLE_DENIED' using errcode='42501';end if;
 perform 1 from gary_private.staff_members where user_id=v_user for update;
 if not gary_private.staff_candidate_visible(v_user) then
  raise exception 'AGENCY_ACCOUNT_UNAVAILABLE' using errcode='P0002';
 end if;
 select gary_private.staff_identity_name(p.full_name,u.raw_user_meta_data) into v_identity_name
 from auth.users u left join public.gary_profiles p on p.id=u.id where u.id=v_user;
 v_name:=nullif(v_name,v_identity_name);
 insert into gary_private.staff_members as s(user_id,operations_role,display_name_override)
 values(v_user,p_operations_role,v_name) on conflict(user_id) do update
 set operations_role=excluded.operations_role,display_name_override=excluded.display_name_override,revoked_at=null
 where s.revoked_at is not null and not s.site_owner and s.operations_role is distinct from 'admin';
 if not found then
  if not gary_private.staff_candidate_visible(v_user) then
   raise exception 'AGENCY_ACCOUNT_UNAVAILABLE' using errcode='P0002';
  end if;
  raise exception 'AGENCY_STAFF_EXISTS' using errcode='23505';
 end if;
 select role,active into v_stored_cms,v_cms_active from gary_private.cms_members where user_id=v_user for update;
 if v_cms_active or (v_stored_cms='admin' and (p_cms_role is not null or v_name is not null)) then
  raise exception 'AGENCY_CMS_REVIEW_REQUIRED' using errcode='42501';
 end if;
 if p_cms_role is not null then
  insert into gary_private.cms_members(user_id,role,active) values(v_user,p_cms_role,true)
  on conflict(user_id) do update set role=excluded.role,active=true;
 end if;
 insert into gary_private.access_events(member_id,scope,from_role,to_role,actor_id,source)
 select v_user,e.scope,null,e.role,auth.uid(),'portal' from (values('membership','member'),('operations',p_operations_role),('cms',p_cms_role)) e(scope,role) where e.role is not null;
 return jsonb_build_object('user_id',v_user,'operations_role',p_operations_role,'cms_role',p_cms_role);
end;$$;

create or replace function gary_private.set_operations_role(p_user_id uuid, p_role text, p_expected_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_owner boolean:=gary_private.is_site_owner(); v_current text;
begin
 if auth.uid() is null or not gary_private.is_staff() or (not v_owner and gary_private.operations_role() is distinct from 'admin') then
  raise exception 'AGENCY_OPERATIONS_ADMIN_REQUIRED' using errcode='42501';
 end if;
 if p_user_id is null or (p_role is not null and p_role not in('staff','manager','admin')) or (p_expected_role is not null and p_expected_role not in('staff','manager','admin')) then
  raise exception 'AGENCY_ROLE_INVALID' using errcode='22023';
 end if;
 if p_user_id=auth.uid() then raise exception 'AGENCY_SELF_ROLE_DENIED' using errcode='42501';end if;
 select operations_role into v_current from gary_private.staff_members where user_id=p_user_id and revoked_at is null for update;
 if not found then raise exception 'AGENCY_STAFF_MISSING' using errcode='P0002';end if;
 perform gary_private.require_visible_staff_target(p_user_id);
 if v_current='admin' or (p_role='admin' and not v_owner) then raise exception 'AGENCY_PROTECTED_ROLE' using errcode='42501';end if;
 if v_current is distinct from p_expected_role then raise exception 'AGENCY_ROLE_CONFLICT' using errcode='PT409';end if;
 if p_role is not null and not gary_private.staff_identity_eligible(p_user_id) then
  raise exception 'AGENCY_TARGET_INELIGIBLE' using errcode='P0002';
 end if;
 if v_current is distinct from p_role then
  if p_role is null then perform gary_private.require_case_reassignment(p_user_id);end if;
  update gary_private.staff_members set operations_role=p_role where user_id=p_user_id;
  insert into gary_private.access_events(member_id,scope,from_role,to_role,actor_id,source) values(p_user_id,'operations',v_current,p_role,auth.uid(),'portal');
  if p_role is distinct from 'manager' then update gary_private.chat_staff_presence set available=false where staff_id=p_user_id and available;end if;
 end if;
 return jsonb_build_object('user_id',p_user_id,'operations_role',p_role);
end;$function$;

create or replace function gary_private.set_cms_role(p_user_id uuid, p_role text, p_expected_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_owner boolean:=gary_private.is_site_owner(); v_current text;v_stored_role text;
begin
 if auth.uid() is null or not gary_private.is_staff() or (not v_owner and gary_private.cms_role() is distinct from 'admin') then
  raise exception 'AGENCY_CMS_ADMIN_REQUIRED' using errcode='42501';
 end if;
 if p_user_id is null or (p_role is not null and p_role not in('editor','publisher','admin')) or (p_expected_role is not null and p_expected_role not in('editor','publisher','admin')) then
  raise exception 'AGENCY_ROLE_INVALID' using errcode='22023';
 end if;
 if p_user_id=auth.uid() then raise exception 'AGENCY_SELF_ROLE_DENIED' using errcode='42501';end if;
 perform 1 from gary_private.staff_members where user_id=p_user_id and revoked_at is null for update;
 if not found then raise exception 'AGENCY_STAFF_MISSING' using errcode='P0002';end if;
 perform gary_private.require_visible_staff_target(p_user_id);
 select role,case when active then role end into v_stored_role,v_current from gary_private.cms_members where user_id=p_user_id for update;
 if v_stored_role='admin' or (p_role='admin' and not v_owner) then raise exception 'AGENCY_PROTECTED_ROLE' using errcode='42501';end if;
 if v_current is distinct from p_expected_role then raise exception 'AGENCY_ROLE_CONFLICT' using errcode='PT409';end if;
 if p_role is not null and not gary_private.staff_identity_eligible(p_user_id) then
  raise exception 'AGENCY_TARGET_INELIGIBLE' using errcode='P0002';
 end if;
 if v_current is distinct from p_role then
  if p_role is null then update gary_private.cms_members set active=false where user_id=p_user_id;
  else insert into gary_private.cms_members(user_id,role,active) values(p_user_id,p_role,true) on conflict(user_id) do update set role=excluded.role,active=true;end if;
  insert into gary_private.access_events(member_id,scope,from_role,to_role,actor_id,source) values(p_user_id,'cms',v_current,p_role,auth.uid(),'portal');
 end if;
 return jsonb_build_object('user_id',p_user_id,'cms_role',p_role);
end;$function$;

create or replace function gary_private.edit_staff_member(p_user_id uuid, p_full_name text, p_expected_name text, p_operations_role text, p_expected_operations_role text, p_cms_role text, p_expected_cms_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_member gary_private.staff_members%rowtype;v_cms text;v_cms_active boolean;v_current_cms text;
 v_name text:=nullif(btrim(p_full_name),'');v_identity_name text;
 v_admin_operations boolean:=gary_private.operations_role() is not distinct from 'admin';
 v_admin_cms boolean:=gary_private.cms_role() is not distinct from 'admin';
begin
 if not (v_admin_operations or v_admin_cms or gary_private.is_site_owner()) then raise exception 'AGENCY_STAFF_ADMIN_REQUIRED' using errcode='42501';end if;
 if p_user_id=auth.uid() then raise exception 'AGENCY_SELF_ROLE_DENIED' using errcode='42501';end if;
 select * into v_member from gary_private.staff_members where user_id=p_user_id and revoked_at is null for update;
 if not found then raise exception 'AGENCY_STAFF_MISSING' using errcode='P0002';end if;
 perform gary_private.require_visible_staff_target(p_user_id);
 select role,active into v_cms,v_cms_active from gary_private.cms_members where user_id=p_user_id for update;
 v_current_cms:=case when v_cms_active then v_cms end;
 if v_member.operations_role is distinct from p_expected_operations_role or v_current_cms is distinct from p_expected_cms_role
  or v_member.display_name_override is distinct from p_expected_name then
  raise exception 'AGENCY_ROLE_CONFLICT' using errcode='PT409';
 end if;
 if v_name is distinct from v_member.display_name_override then
  if not gary_private.can_manage_membership(v_member.operations_role,v_cms,v_cms_active,v_admin_operations,v_admin_cms) then
   raise exception 'AGENCY_STAFF_NAME_DENIED' using errcode='42501';
  end if;
  if char_length(v_name)>100 or v_name ~ '[[:cntrl:]]' then raise exception 'AGENCY_STAFF_NAME_INVALID' using errcode='22023';end if;
  select gary_private.staff_identity_name(p.full_name,u.raw_user_meta_data) into v_identity_name
  from auth.users u left join public.gary_profiles p on p.id=u.id where u.id=p_user_id;
  update gary_private.staff_members set display_name_override=nullif(v_name,v_identity_name) where user_id=p_user_id;
 end if;
 if p_operations_role is distinct from p_expected_operations_role then
  perform gary_private.set_operations_role(p_user_id,p_operations_role,p_expected_operations_role);
 end if;
 if p_cms_role is distinct from p_expected_cms_role then
  perform gary_private.set_cms_role(p_user_id,p_cms_role,p_expected_cms_role);
 end if;
 return jsonb_build_object('user_id',p_user_id);
end;$function$;

notify pgrst,'reload schema';
commit;
