begin;

-- Cloudflare R2 for new case documents and profile photos, in one private
-- bucket. Off until a row is added and enabled. Files already in Supabase
-- keep their provider and continue to work. Profile details stay in Postgres.
create table gary_private.private_r2_config (
  singleton boolean primary key default true check(singleton),
  bucket text not null check(bucket ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'),
  documents boolean not null default false,
  photos boolean not null default false
);
alter table gary_private.private_r2_config enable row level security;
revoke all on gary_private.private_r2_config from public,anon,authenticated;

-- Column-level insert grants keep this value out of the browser's control.
alter table public.gary_documents add column provider text not null default 'supabase' check(provider in ('supabase','r2'));

-- One row for each document that exists, or may exist, in R2. There is no
-- foreign key: a file must be removed before its row can disappear.
create table gary_private.r2_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  uploaded_by uuid not null,
  bucket text not null,
  object_path text not null unique,
  file_name text not null check(char_length(file_name) between 1 and 200),
  mime_type text not null check(mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  size_bytes integer not null check(size_bytes between 1 and 10485760),
  sha256 text check(sha256 ~ '^[0-9a-f]{64}$'),
  state text not null default 'reserved' check(state in ('reserved','ready','deleting')),
  touched_at timestamptz not null default now(),
  check(state<>'ready' or sha256 is not null)
);
create index r2_documents_application on gary_private.r2_documents(application_id);
create index r2_documents_cleanup on gary_private.r2_documents(touched_at) where state<>'ready';
alter table gary_private.r2_documents enable row level security;
revoke all on gary_private.r2_documents from public,anon,authenticated;

create function gary_private.r2_document_json(d gary_private.r2_documents) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('id',d.id,'bucket',d.bucket,'object_path',d.object_path,'mime_type',d.mime_type,'size_bytes',d.size_bytes,'state',d.state);
$$;

-- Returns null while R2 is off, which tells the browser to use Supabase.
create function public.gary_reserve_document(p_application_id uuid,p_name text,p_mime text,p_size integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target text; d gary_private.r2_documents; new_id uuid:=gen_random_uuid();
begin
  if not gary_private.lock_document_case(p_application_id::text) then raise exception 'DOCUMENT_DENIED' using errcode='42501'; end if;
  select bucket into target from gary_private.private_r2_config where documents;
  if target is null then return null; end if;
  insert into gary_private.r2_documents(id,application_id,uploaded_by,bucket,object_path,file_name,mime_type,size_bytes)
    values(new_id,p_application_id,auth.uid(),target,p_application_id::text||'/'||auth.uid()::text||'/'||new_id::text||'.'||
      case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end,
      p_name,p_mime,p_size) returning * into d;
  return gary_private.r2_document_json(d);
end;
$$;

-- Reading inherits the row security of the document list itself.
create function public.gary_document_location(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('object_path',d.object_path) from public.gary_documents d where d.id=p_id and d.provider='r2';
$$;

create function public.gary_document_target(p_id uuid,p_action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d gary_private.r2_documents; live boolean:=false;
begin
  -- Lock the case first, in the same order as permanent deletion.
  if p_action='store' then
    select gary_private.lock_document_case(r.application_id::text) into live from gary_private.r2_documents r where r.id=p_id;
  end if;
  select * into d from gary_private.r2_documents where id=p_id for update;
  if not found or auth.uid() is null then raise exception 'DOCUMENT_DENIED' using errcode='42501'; end if;
  if p_action='store' and d.uploaded_by=auth.uid() and live then
    return gary_private.r2_document_json(d);
  end if;
  if p_action='remove' and d.uploaded_by=auth.uid() and d.state='reserved' then
    -- The uploader may discard an upload that never became a case document.
    update gary_private.r2_documents set state='deleting',touched_at=now() where id=p_id returning * into d;
    return gary_private.r2_document_json(d);
  end if;
  if p_action='remove' and d.state='deleting' and (d.uploaded_by=auth.uid() or (gary_private.operations_role() is not distinct from 'admin'
    and exists(select 1 from gary_private.application_purges p where p.application_id=d.application_id))) then
    return gary_private.r2_document_json(d);
  end if;
  raise exception 'DOCUMENT_DENIED' using errcode='42501';
end;
$$;

-- Service only. A verified file becomes a case document in the same
-- transaction. Any other answer tells the server to discard the object.
create function public.gary_document_settle(p_id uuid,p_result text,p_sha256 text default null) returns text
language plpgsql security definer set search_path='' as $$
declare d gary_private.r2_documents; case_id uuid;
begin
  if p_result is null or p_result not in ('ready','removed') then raise exception 'DOCUMENT_INVALID' using errcode='22023'; end if;
  select application_id into case_id from gary_private.r2_documents where id=p_id;
  if not found then return 'removed'; end if;
  -- Lock the case first, in the same order as permanent deletion.
  perform 1 from public.gary_applications a where a.id=case_id and a.deleted_at is null for share;
  if not found and p_result='ready' then
    update gary_private.r2_documents set state='deleting',touched_at=now() where id=p_id and state='reserved';
  end if;
  select * into d from gary_private.r2_documents where id=p_id for update;
  if not found then return 'removed'; end if;
  if p_result='ready' and d.state='reserved' then
    insert into public.gary_documents(id,application_id,uploaded_by,object_path,file_name,mime_type,size_bytes,provider)
      values(d.id,d.application_id,d.uploaded_by,d.object_path,d.file_name,d.mime_type,d.size_bytes,'r2');
    update gary_private.r2_documents set state='ready',sha256=p_sha256,touched_at=now() where id=p_id;
    return 'ready';
  elsif p_result='removed' and d.state='deleting' then
    delete from gary_private.r2_documents where id=p_id;
    return 'removed';
  end if;
  return d.state;
end;
$$;

-- Service only. Abandoned uploads can contain customer papers, so they are
-- collected after an hour. An interrupted removal is retried.
create function public.gary_document_cleanup() returns setof jsonb
language sql security definer set search_path='' as $$
  with due as (
    select id from gary_private.r2_documents where (state='reserved' and touched_at<now()-interval '1 hour')
      or (state='deleting' and touched_at<now()-interval '15 minutes') order by touched_at limit 5 for update skip locked
  ), claimed as (
    update gary_private.r2_documents r set state='deleting',touched_at=now() from due where r.id=due.id returning r.*
  ) select jsonb_build_object('id',c.id,'bucket',c.bucket,'object_path',c.object_path) from claimed c;
$$;

revoke all on function gary_private.r2_document_json(gary_private.r2_documents),public.gary_reserve_document(uuid,text,text,integer),
  public.gary_document_location(uuid),public.gary_document_target(uuid,text),public.gary_document_settle(uuid,text,text),
  public.gary_document_cleanup() from public,anon,authenticated;
grant execute on function public.gary_reserve_document(uuid,text,text,integer),public.gary_document_location(uuid),
  public.gary_document_target(uuid,text) to authenticated;
grant execute on function public.gary_document_settle(uuid,text,text),public.gary_document_cleanup() to service_role;

-- Profile photos keep their existing reservation, save and cleanup flow.
alter table gary_private.visa_avatar_uploads
  add column provider text not null default 'supabase' check(provider in ('supabase','r2')),
  add column stored boolean not null default false;
alter table public.visa_avatar_profiles add column provider text not null default 'supabase' check(provider in ('supabase','r2'));

create or replace function gary_private.visa_avatar_object_owned(p_path text,p_owner uuid,p_id uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from gary_private.visa_avatar_uploads u
    where u.id=p_id and u.user_id=p_owner and u.path=p_path and u.provider='r2' and u.stored)
  or exists (
    select 1 from storage.objects o
    where o.bucket_id='gary-visa-profile-photos' and o.name=p_path
      and o.user_metadata->'profileAvatar'=jsonb_build_object('app','visa','owner',p_owner,'id',p_id)
  );
$$;
create function public.visa_avatar_location(p_user_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('path',p.path) from public.visa_avatar_profiles p
  where p.user_id=p_user_id and p.provider='r2' and p.path is not null;
$$;
revoke all on function public.visa_avatar_location(uuid) from public,anon,authenticated;
grant execute on function public.visa_avatar_location(uuid) to authenticated;

-- Unchanged except that the saved photo records its provider.
create or replace function gary_private.visa_avatar_save(p_id uuid,p_expected uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  previous public.visa_avatar_profiles;
  replacement gary_private.visa_avatar_uploads;
  next_path text;
begin
  if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'Own profile required' using errcode='42501';
  end if;
  -- Serialize the first write as well as replacements/removals for the same identity.
  perform pg_advisory_xact_lock(hashtextextended('visa:profile-avatar:' || actor::text,0));
  select * into previous from public.visa_avatar_profiles p where p.user_id=actor;
  if previous.version=p_id then
    return jsonb_build_object('ok',true,'version',previous.version,'path',previous.path);
  end if;
  if previous.version is distinct from p_expected then
    raise exception 'Avatar version changed' using errcode='PT409';
  end if;

  select * into replacement from gary_private.visa_avatar_uploads u
  where u.id=p_id and u.user_id=actor and u.state='pending' and u.retry_at>now() for update;
  if not found then raise exception 'Avatar reservation unavailable' using errcode='42501'; end if;
  if not replacement.removing then
    if not gary_private.visa_avatar_object_owned(replacement.path,actor,p_id) then
      raise exception 'Avatar upload unavailable' using errcode='PT422';
    end if;
    next_path:=replacement.path;
  end if;

  insert into public.visa_avatar_profiles(user_id,version,path,provider)
  values(actor,p_id,next_path,replacement.provider)
  on conflict(user_id) do update set version=excluded.version,path=excluded.path,provider=excluded.provider;

  if replacement.removing then
    delete from gary_private.visa_avatar_uploads where id=p_id;
  else
    update gary_private.visa_avatar_uploads set state='active',retry_at='infinity' where id=p_id;
  end if;
  update gary_private.visa_avatar_uploads set state='retired',retry_at=now()
  where id=previous.version and state='active' and user_id=actor;
  return jsonb_build_object('ok',true,'version',p_id,'path',next_path);
end;
$$;

-- Unchanged except for the provider. The server finishes an R2 cleanup only
-- after confirming that the object is gone.
create or replace function public.visa_avatar_maintenance(
  p_action text,p_owner uuid default null,p_id uuid default null,p_remove boolean default false,p_token uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  case p_action
    when 'reserve' then
      insert into gary_private.visa_avatar_uploads(id,user_id,removing,provider)
      values(p_id,p_owner,p_remove,case when not p_remove and exists(select 1 from gary_private.private_r2_config where photos) then 'r2' else 'supabase' end)
      returning jsonb_build_object('id',id,'path',path,'provider',provider) into result;
      return result;
    when 'stored' then
      update gary_private.visa_avatar_uploads set stored=true
      where id=p_id and user_id=p_owner and state='pending' and provider='r2';
      return to_jsonb(found);
    when 'abandon' then
      -- The commit might have succeeded even if its response was lost.
      update gary_private.visa_avatar_uploads set state='retired'
      where id=p_id and user_id=p_owner and state='pending';
      return 'null'::jsonb;
    when 'claim' then
      with due as (
        select u.id from gary_private.visa_avatar_uploads u
        where (p_owner is null or u.user_id=p_owner)
          and not u.removing and u.retry_at<=now()
          and u.state in ('pending','retired','deleting')
          and not exists (select 1 from public.visa_avatar_profiles p where p.user_id=u.user_id and p.path=u.path)

          and (u.provider='r2' or gary_private.visa_avatar_object_owned(u.path,u.user_id,u.id)
            or (u.state='deleting' and not exists (select 1 from storage.objects o where o.bucket_id='gary-visa-profile-photos' and o.name=u.path)))
        order by u.retry_at,u.id limit 8 for update of u skip locked
      ), claimed as (
        update gary_private.visa_avatar_uploads u
        set state='deleting',cleanup_token=gen_random_uuid(),retry_at=now()+interval '15 minutes'
        from due where u.id=due.id
        returning u.id,u.path,u.cleanup_token,u.provider,u.provider='r2' or exists (select 1 from storage.objects o where o.bucket_id='gary-visa-profile-photos' and o.name=u.path) as remove_object
      )
      select coalesce(jsonb_agg(to_jsonb(claimed)),'[]'::jsonb) into result from claimed;
      return result;
    when 'finish' then
      delete from gary_private.visa_avatar_uploads u
      where u.id=p_id and u.state='deleting' and u.cleanup_token=p_token
        and not exists (select 1 from storage.objects o where o.bucket_id='gary-visa-profile-photos' and o.name=u.path);
      return to_jsonb(found);
    else
      raise exception 'Unknown avatar maintenance action' using errcode='22023';
  end case;
end;
$$;

-- Unchanged except that a case also waits for its R2 documents to be removed.
CREATE OR REPLACE FUNCTION gary_private.permanently_delete_trash(p_kind text, p_id uuid, p_deleted_at timestamp with time zone, p_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare marked timestamptz; problem text; paths jsonb; audit_kind text;
begin
  if p_kind='case' then
    if auth.uid() is null or gary_private.operations_role() is distinct from 'admin' then raise exception 'AGENCY_OPERATIONS_ADMIN_REQUIRED' using errcode='42501';end if;
    audit_kind:='case';
  elsif p_kind='article' then
    if auth.uid() is null or gary_private.cms_role() is distinct from 'admin' then raise exception 'AGENCY_CMS_ADMIN_REQUIRED' using errcode='42501';end if;
    audit_kind:='cms';
  else raise exception 'AGENCY_KIND_INVALID' using errcode='22023';end if;
  if p_confirmed is distinct from true then raise exception 'AGENCY_PURGE_CONFIRMATION' using errcode='23514';end if;

  if p_kind='case' then
    select deleted_at into marked from public.gary_applications where id=p_id for update;
  else
    select deleted_at into marked from public.gary_cms_entries where id=p_id and kind='article' for update;
  end if;
  if not found and exists(select 1 from gary_private.deletion_events e where e.kind=audit_kind and e.record_id=p_id and e.action='permanently_deleted') then
    return jsonb_build_object('id',p_id,'deleted',true);
  end if;
  if marked is null or marked is distinct from p_deleted_at then raise exception 'AGENCY_TRASH_CHANGED' using errcode='PT409';end if;
  problem:=gary_private.trash_purge_blocker(p_kind,p_id,marked);
  if problem is not null then raise exception '%',problem using errcode='23514';end if;
  perform gary_private.assert_purge_dependencies(p_kind);

  if p_kind='case' then
    if not gary_private.case_purge_bucket_ready() then raise exception 'AGENCY_PURGE_STORAGE_SETUP' using errcode='23514';end if;
    if exists(select 1 from public.gary_documents d where d.application_id=p_id and split_part(d.object_path,'/',1)<>p_id::text)
      or exists(select 1 from public.gary_documents d where d.object_path like p_id::text||'/%' and d.application_id<>p_id) then
      raise exception 'AGENCY_PURGE_DEPENDENCY' using errcode='23514';
    end if;
    if exists(select 1 from storage.objects o where o.bucket_id='gary-documents' and o.name like p_id::text||'/%' and (
      o.name !~ ('^'||p_id::text||'/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/[^/]+$')
      or coalesce((to_jsonb(o)->>'is_versioned')::boolean,false) or coalesce(to_jsonb(o)->>'archived_at','')<>''
      or coalesce((to_jsonb(o)->>'is_delete_marker')::boolean,false))) then
      raise exception 'AGENCY_PURGE_DEPENDENCY' using errcode='23514';
    end if;

    if exists(select 1 from storage.objects o where o.bucket_id='gary-documents' and o.name like p_id::text||'/%') then
      insert into gary_private.application_purges(application_id,deleted_at) values(p_id,marked) on conflict do nothing;
      if found then
        insert into gary_private.application_purge_objects(application_id,object_id,object_path)
          select p_id,o.id,o.name from storage.objects o where o.bucket_id='gary-documents' and o.name like p_id::text||'/%';
      end if;
      if exists(select 1 from storage.objects o where o.bucket_id='gary-documents' and o.name like p_id::text||'/%'
        and not exists(select 1 from gary_private.application_purge_objects m where m.application_id=p_id and m.object_id=o.id and m.object_path=o.name)) then
        raise exception 'AGENCY_PURGE_DEPENDENCY' using errcode='23514';
      end if;
      select jsonb_agg(batch.name order by batch.name) into paths from (
        select o.name from storage.objects o where o.bucket_id='gary-documents' and o.name like p_id::text||'/%' order by o.name limit 100
      ) batch;
      return jsonb_build_object('id',p_id,'deleted',false,'paths',paths);
    end if;

    if exists(select 1 from gary_private.r2_documents d where d.application_id=p_id) then
      insert into gary_private.application_purges(application_id,deleted_at) values(p_id,marked) on conflict do nothing;
      update gary_private.r2_documents set state='deleting',touched_at=now() where application_id=p_id and state<>'deleting';
      return jsonb_build_object('id',p_id,'deleted',false,'files',(select jsonb_agg(f.id) from (
        select d.id from gary_private.r2_documents d where d.application_id=p_id order by d.id limit 20) f));
    end if;

    -- The Storage API has removed all case-owned object keys. FKs remove only
    -- case documents, messages, notes and events, plus the temporary manifest.
    delete from public.gary_applications where id=p_id;
  else
    if exists(select 1 from public.gary_cms_public where entry_id=p_id) then raise exception 'AGENCY_PURGE_DEPENDENCY' using errcode='23514';end if;
    -- CMS library assets have their own lifecycle and may be reused anywhere.
    delete from public.gary_cms_revisions where entry_id=p_id;
    delete from public.gary_cms_entries where id=p_id;
  end if;
  if not found then raise exception 'AGENCY_TRASH_CHANGED' using errcode='PT409';end if;
  insert into gary_private.deletion_events(kind,record_id,action,actor_id) values(audit_kind,p_id,'permanently_deleted',auth.uid());
  return jsonb_build_object('id',p_id,'deleted',true);
end;
$function$;

notify pgrst,'reload schema';
commit;
