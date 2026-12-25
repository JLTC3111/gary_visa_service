begin;

-- Cloudflare R2 for editorial CMS images. Nothing changes until a row is added
-- to cms_r2_config and enabled: new reservations continue to use Supabase.
-- Customer documents and profile photos are outside this migration.
create table gary_private.cms_r2_config (
  singleton boolean primary key default true check(singleton),
  bucket text not null check(bucket ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'),
  public_origin text not null check(public_origin ~ '^https://[a-z0-9-]+([.][a-z0-9-]+)+$'
    and public_origin !~ '[.](supabase[.]co|r2[.]cloudflarestorage[.]com)$'),
  enabled boolean not null default false
);
alter table gary_private.cms_r2_config enable row level security;
revoke all on gary_private.cms_r2_config from public,anon,authenticated;

-- The provider and address are recorded per image, so a later configuration
-- change never reroutes an existing file.
alter table public.gary_cms_media
  add column provider text not null default 'supabase' check(provider in ('supabase','r2')),
  add column bucket text not null default 'gary-cms-media',
  add column public_origin text,
  add column sha256 text check(sha256 ~ '^[0-9a-f]{64}$'),
  add constraint gary_cms_media_location check(
    (provider='supabase' and bucket='gary-cms-media' and public_origin is null and sha256 is null)
    or (provider='r2' and public_origin is not null and (state<>'ready' or sha256 is not null)));

create function gary_private.cms_media_url(p_provider text,p_origin text,p_path text) returns text
language sql immutable set search_path='' as $$
  select case p_provider when 'r2' then p_origin||'/'||p_path
    when 'supabase' then 'https://duyiihsmaqfgwezmsnjs.supabase.co/storage/v1/object/public/gary-cms-media/'||p_path end;
$$;
-- Resolve a URL only when it is the exact address of a recorded image.
create or replace function gary_private.cms_asset_key(p_url text) returns text
language sql stable set search_path='' as $$
  select m.object_path from public.gary_cms_media m
  where m.object_path=substring(p_url from '/([a-f0-9-]{36}/[a-f0-9-]{36}[.](?:jpg|png|webp|avif))$')
    and p_url=gary_private.cms_media_url(m.provider,m.public_origin,m.object_path);
$$;
revoke all on function gary_private.cms_media_url(text,text,text) from public,anon,authenticated;

create or replace function public.gary_cms_reserve_media(p_path text,p_name text,p_mime text,p_size integer,p_alt_en text,p_alt_vi text,
  p_caption_en text,p_caption_vi text,p_public_confirmed boolean) returns public.gary_cms_media
language plpgsql security definer set search_path='' as $$
declare media public.gary_cms_media; r2 gary_private.cms_r2_config;
begin
  if not (gary_private.is_site_owner() or coalesce(gary_private.cms_role() in('editor','admin'),false)) then
    raise exception 'CMS_MEDIA_DENIED' using errcode='42501'; end if;
  if p_public_confirmed is distinct from true then raise exception 'CMS_MEDIA_PUBLIC_CONFIRMATION' using errcode='23514'; end if;
  if p_path is null or p_path !~ ('^'||auth.uid()::text||'/[a-f0-9-]{36}[.](jpg|png|webp|avif)$') then
    raise exception 'CMS_INVALID_MEDIA_URL' using errcode='23514'; end if;
  if not coalesce((case p_mime when 'image/jpeg' then right(p_path,4)='.jpg' when 'image/png' then right(p_path,4)='.png'
    when 'image/webp' then right(p_path,5)='.webp' when 'image/avif' then right(p_path,5)='.avif' end),false)
    or trim(coalesce(p_alt_en,''))='' or trim(coalesce(p_alt_vi,''))='' then raise exception 'CMS_MEDIA_INVALID' using errcode='23514'; end if;
  select * into r2 from gary_private.cms_r2_config where enabled;
  insert into public.gary_cms_media(object_path,file_name,mime_type,size_bytes,alt_en,alt_vi,caption_en,caption_vi,state,provider,bucket,public_origin)
    values(p_path,p_name,p_mime,p_size,trim(p_alt_en),trim(p_alt_vi),trim(coalesce(p_caption_en,'')),trim(coalesce(p_caption_vi,'')),'reserved',
      case when r2.enabled then 'r2' else 'supabase' end,coalesce(r2.bucket,'gary-cms-media'),r2.public_origin)
    returning * into media;
  return media;
end;
$$;

-- An R2 reservation never grants a write to the Supabase bucket.
create or replace function gary_private.cms_media_path(p_name text) returns boolean
language sql volatile security definer set search_path='' as $$
  select (gary_private.is_site_owner() or coalesce(gary_private.cms_role() in('editor','admin'),false)) and exists(
    select 1 from public.gary_cms_media m where m.object_path=p_name and m.uploaded_by=auth.uid() and m.state='reserved'
      and m.provider='supabase' for share);
$$;

create or replace function gary_private.cms_register_media(p_path text,p_name text,p_mime text,p_size integer,p_alt_en text default '',p_alt_vi text default '') returns public.gary_cms_media
language plpgsql security definer set search_path='' as $$
declare media public.gary_cms_media; object_metadata jsonb;
begin
  if not (gary_private.is_site_owner() or coalesce(gary_private.cms_role() in('editor','admin'),false)) then
    raise exception 'CMS_MEDIA_DENIED' using errcode='42501'; end if;
  select * into media from public.gary_cms_media m where m.object_path=p_path for update;
  if not found or (media.uploaded_by<>auth.uid() and not gary_private.is_site_owner()) then
    raise exception 'CMS_MEDIA_DENIED' using errcode='42501'; end if;
  if media.state='ready' then return media; end if;
  if media.state<>'reserved' then raise exception 'CMS_MEDIA_NOT_PUBLIC' using errcode='23514'; end if;
  -- Only the server that verified the stored bytes can complete an R2 image.
  if media.provider='r2' then raise exception 'CMS_MEDIA_MISSING' using errcode='23514'; end if;
  select o.metadata into object_metadata from storage.objects o where o.bucket_id='gary-cms-media' and o.name=p_path;
  if not found then raise exception 'CMS_MEDIA_MISSING' using errcode='23514'; end if;
  if object_metadata->>'mimetype' is distinct from media.mime_type or object_metadata->>'size' is distinct from media.size_bytes::text then
    raise exception 'CMS_MEDIA_INVALID' using errcode='23514'; end if;
  update public.gary_cms_media set state='ready',version=version+1 where id=media.id returning * into media;
  return media;
end;
$$;

create or replace function public.gary_cms_prepare_media_removal(p_id uuid) returns public.gary_cms_media
language plpgsql security definer set search_path='' as $$
declare media public.gary_cms_media; object_id uuid;
begin
  select * into media from public.gary_cms_media where id=p_id for update;
  if not found or not gary_private.cms_may_remove_media(media.uploaded_by) then raise exception 'CMS_MEDIA_DENIED' using errcode='42501'; end if;
  if media.state in ('removed','deleting') then return media; end if;
  if gary_private.cms_media_in_use(media.object_path) then raise exception 'CMS_MEDIA_IN_USE' using errcode='23514'; end if;
  if media.provider='r2' then
    update public.gary_cms_media set state='deleting',version=version+1 where id=p_id returning * into media;
    return media;
  end if;
  if not exists(select 1 from storage.buckets b where b.id='gary-cms-media'
    and coalesce(to_jsonb(b)->>'versioning_status','DISABLED')='DISABLED') then raise exception 'CMS_MEDIA_PENDING' using errcode='23514'; end if;
  select o.id into object_id from storage.objects o where o.bucket_id='gary-cms-media' and o.name=media.object_path
    and not coalesce((to_jsonb(o)->>'is_versioned')::boolean,false) and coalesce(to_jsonb(o)->>'archived_at','')=''
    and not coalesce((to_jsonb(o)->>'is_delete_marker')::boolean,false);
  if object_id is null then
    if media.state='reserved' and not exists(select 1 from storage.objects o where o.bucket_id='gary-cms-media' and o.name=media.object_path) then
      update public.gary_cms_media set state='removed',removed_at=clock_timestamp(),version=version+1 where id=p_id returning * into media;
      return media;
    end if;
    raise exception 'CMS_MEDIA_MISSING' using errcode='23514';
  end if;
  update public.gary_cms_media set state='deleting',removal_object_id=object_id,version=version+1 where id=p_id returning * into media;
  return media;
end;
$$;

create or replace function public.gary_cms_confirm_media_removal(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare media public.gary_cms_media;
begin
  select * into media from public.gary_cms_media where id=p_id for update;
  if not found or not gary_private.cms_may_remove_media(media.uploaded_by) then raise exception 'CMS_MEDIA_DENIED' using errcode='42501'; end if;
  if media.state='removed' then return true; end if;
  -- R2 absence is not visible here; its server settles the removal.
  if media.provider='r2' then return false; end if;
  if media.state<>'deleting' or exists(select 1 from storage.objects o where o.bucket_id='gary-cms-media' and o.name=media.object_path) then return false; end if;
  update public.gary_cms_media set state='removed',removed_at=clock_timestamp(),version=version+1 where id=p_id;
  return true;
end;
$$;

-- Called with the staff member's own session: the database decides whether
-- they may store or remove this image before the server contacts R2.
create function public.gary_cms_r2_target(p_id uuid,p_action text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare media public.gary_cms_media; allowed boolean;
begin
  select * into media from public.gary_cms_media where id=p_id and provider='r2';
  allowed:=found and case p_action
    when 'store' then gary_private.is_site_owner()
      or (media.uploaded_by=auth.uid() and coalesce(gary_private.cms_role() in('editor','admin'),false))
    when 'remove' then gary_private.cms_may_remove_media(media.uploaded_by) else false end;
  if allowed is distinct from true then raise exception 'CMS_MEDIA_DENIED' using errcode='42501'; end if;
  if p_action='remove' and media.state not in('deleting','removed') then raise exception 'CMS_MEDIA_PENDING' using errcode='23514'; end if;
  return jsonb_build_object('id',media.id,'bucket',media.bucket,'public_origin',media.public_origin,'object_path',media.object_path,
    'mime_type',media.mime_type,'size_bytes',media.size_bytes,'state',media.state);
end;
$$;

-- Service only. Returns the authoritative state so an upload that finishes
-- after a removal began can discard its object.
create function public.gary_cms_r2_settle(p_id uuid,p_result text,p_sha256 text default null) returns text
language plpgsql security definer set search_path='' as $$
declare media public.gary_cms_media;
begin
  if p_result is null or p_result not in('ready','removed') then raise exception 'CMS_MEDIA_INVALID' using errcode='22023'; end if;
  select * into media from public.gary_cms_media where id=p_id and provider='r2' for update;
  if not found then raise exception 'CMS_MEDIA_MISSING' using errcode='P0002'; end if;
  if p_result='ready' and media.state='reserved' then
    update public.gary_cms_media set state='ready',sha256=p_sha256,version=version+1 where id=p_id returning * into media;
  elsif p_result='removed' and media.state='deleting' then
    update public.gary_cms_media set state='removed',removed_at=clock_timestamp(),version=version+1 where id=p_id returning * into media;
  end if;
  return media.state;
end;
$$;
revoke all on function public.gary_cms_r2_target(uuid,text),public.gary_cms_r2_settle(uuid,text,text) from public,anon,authenticated;
grant execute on function public.gary_cms_r2_target(uuid,text) to authenticated;
grant execute on function public.gary_cms_r2_settle(uuid,text,text) to service_role;

-- Cover selection also needs each image's address.
drop function public.gary_cms_ready_images();
drop function gary_private.cms_ready_images();
create function gary_private.cms_ready_images() returns table(file_name text,object_path text,provider text,public_origin text)
language sql stable security definer set search_path='' as $$
  select m.file_name,m.object_path,m.provider,m.public_origin from public.gary_cms_media m
  where m.state='ready' and (gary_private.cms_role() is not null or gary_private.is_site_owner())
  order by m.created_at desc,m.id limit 200;
$$;
create function public.gary_cms_ready_images() returns table(file_name text,object_path text,provider text,public_origin text)
language sql stable security invoker set search_path='' as $$
  select * from gary_private.cms_ready_images();
$$;
revoke all on function gary_private.cms_ready_images(),public.gary_cms_ready_images() from public,anon,authenticated;
grant execute on function gary_private.cms_ready_images(),public.gary_cms_ready_images() to authenticated;

-- Unchanged except that publishing also accepts a recorded R2 image address.
CREATE OR REPLACE FUNCTION gary_private.cms_transition(p_id uuid, p_status text, p_expected_version integer)
 RETURNS gary_cms_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.gary_cms_entries; v_role text;
begin
 v_role:=gary_private.cms_role();
 if auth.uid() is null or v_role is null then raise exception 'CMS_ACCESS_DENIED' using errcode='42501';end if;
 if p_status is null or p_status not in ('draft','review','published','archived') then raise exception 'CMS_INVALID_STATUS' using errcode='22023';end if;
 if p_status in ('published','archived') and v_role not in ('publisher','admin') then raise exception 'CMS_PUBLISH_DENIED' using errcode='42501';end if;
 select * into v from public.gary_cms_entries where id=p_id for update;
 if not found then raise exception 'CMS_RECORD_MISSING' using errcode='P0002';end if;
 if p_expected_version is null or v.version<>p_expected_version then raise exception 'CMS_VERSION_CONFLICT' using errcode='PT409';end if;
 if p_status='published' and v.status<>'review' then raise exception 'CMS_REVIEW_REQUIRED' using errcode='23514';end if;
 if p_status in ('review','published') and (trim(v.title_en)='' or trim(v.title_vi)='' or trim(v.summary_en)='' or trim(v.summary_vi)='' or (v.kind<>'landing' and (trim(v.body_en)='' or trim(v.body_vi)=''))) then raise exception 'CMS_TRANSLATION_REQUIRED' using errcode='23514';end if;
 if p_status in ('review','published') and v.kind='landing' and (coalesce(v.data->>'slot','') not in ('hero','services','process','about','faq','contact')) then raise exception 'CMS_LANDING_SLOT_REQUIRED' using errcode='23514';end if;
 if p_status in ('review','published') and v.kind='service' and (coalesce(v.data->>'category','') not in ('travel','settle','documents') or coalesce(v.data->>'service_type','') not in ('visa','work','residence','documents')) then raise exception 'CMS_SERVICE_GROUP_REQUIRED' using errcode='23514';end if;
 if p_status='published' and coalesce(v.data->>'image_url','')<>'' and not (v.data->>'image_url' ~ '^https://duyiihsmaqfgwezmsnjs[.]supabase[.]co/storage/v1/object/public/gary-cms-media/[^[:space:]]+$' or v.data->>'image_url' ~ '^/[^/[:space:]][^[:space:]]*$' or gary_private.cms_asset_key(v.data->>'image_url') is not null) then raise exception 'CMS_INVALID_MEDIA_URL' using errcode='23514';end if;
 update public.gary_cms_entries set status=p_status,version=version+1,updated_by=auth.uid(),updated_at=clock_timestamp(),published_at=case when p_status='published' then clock_timestamp() else published_at end where id=p_id returning * into v;
 if p_status='published' then
  insert into public.gary_cms_public(entry_id,kind,slug,content,published_at) values(v.id,v.kind,v.slug,gary_private.cms_public_payload(v),v.published_at)
  on conflict(entry_id) do update set kind=excluded.kind,slug=excluded.slug,content=excluded.content,published_at=excluded.published_at;
 elsif p_status='archived' then delete from public.gary_cms_public where entry_id=v.id;
 end if;
 insert into public.gary_cms_revisions(entry_id,version,status,action,actor_id,snapshot) values(v.id,v.version,v.status,p_status,auth.uid(),to_jsonb(v));
 return v;
end;$function$;

notify pgrst,'reload schema';
commit;
