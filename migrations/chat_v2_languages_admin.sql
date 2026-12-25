-- After chat_v2_private_invites.sql. Existing rooms retain the ES / PT-BR route.
begin;
alter table public.chat_v2_rooms
  add column guest_lang text not null default 'pt-BR' check (guest_lang in ('es','en','tr','ar','pt-BR')),
  add column translator text default 'deepl',
  add constraint chat_v2_room_pair check (
    (guest_lang='es' and translator is null) or
    (guest_lang<>'es' and translator is not null and translator in ('deepl','openai','gemini','claude'))
  );
-- Existing owner-only close/reopen stays compatible with clients open during deployment.
revoke update on public.chat_v2_rooms from authenticated, anon, public;
grant update(active) on public.chat_v2_rooms to authenticated;

-- One dedicated, revocable MCP capability. No user JWT, provider key or message access.
create table public.chat_v2_mcp_grant (
  singleton boolean primary key default true check(singleton),
  owner_id uuid not null references auth.users(id),
  credential_hash bytea not null check(octet_length(credential_hash)=32),
  expires_at timestamptz not null
);
alter table public.chat_v2_mcp_grant enable row level security;
revoke all on public.chat_v2_mcp_grant from public, anon, authenticated;

create function public.chat_v2_manage(p_action text, p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  owner_uid uuid;
  capability text;
  r public.chat_v2_rooms%rowtype;
  invite text;
  label text;
  lang text;
  provider text;
  allowed text[];
begin
  select owner_id into owner_uid from public.chat_v2_config where singleton;
  if owner_uid is null then raise exception 'forbidden' using errcode='42501'; end if;
  if auth.uid() is distinct from owner_uid then
    capability := nullif(current_setting('request.headers',true),'')::jsonb->>'x-chat-admin';
    if auth.uid() is not null or current_setting('role',true) is distinct from 'anon'
      or capability is null or capability !~ '^[a-f0-9]{64}$'
      or not exists(select from public.chat_v2_mcp_grant g where g.owner_id=owner_uid
        and g.expires_at>clock_timestamp() and g.credential_hash=sha256(convert_to(capability,'UTF8')))
    then raise exception 'forbidden' using errcode='42501'; end if;
  end if;
  allowed := case p_action
    when 'list' then array[]::text[]
    when 'create' then array['name','language','provider']
    when 'edit' then array['id','name','language','provider']
    when 'active' then array['id','active']
    when 'invite' then array['id']
    when 'revoke' then array['id']
  end;
  if allowed is null or jsonb_typeof(p_args) is distinct from 'object'
    or p_args-allowed <> '{}'::jsonb or not(p_args ?& allowed)
  then raise exception 'invalid_arguments'; end if;
  if p_action='list' then
    return coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'name',guest_name,'language',guest_lang,'provider',translator,
      'active',active,'linked',guest_id is not null) order by created_at desc)
      from public.chat_v2_rooms),'[]'::jsonb);
  end if;
  if p_action<>'create' then
    select * into r from public.chat_v2_rooms where id=(p_args->>'id')::uuid for update;
    if not found then raise exception 'room_unavailable'; end if;
  end if;
  if p_action in ('create','edit') then
    label:=btrim(p_args->>'name');
    lang:=p_args->>'language';
    provider:=p_args->>'provider';
    if jsonb_typeof(p_args->'name')<>'string' or char_length(label) not between 1 and 40 or label ~ '[[:cntrl:]]'
      or lang is null or lang not in ('es','en','tr','ar','pt-BR')
      or (lang='es' and provider is not null)
      or (lang<>'es' and (provider is null or provider not in ('deepl','openai','gemini','claude')))
    then raise exception 'invalid_settings'; end if;
    if p_action='create' then
      insert into public.chat_v2_rooms(guest_name,guest_lang,translator)
      values(label,lang,provider) returning * into r;
    else
      update public.chat_v2_rooms set guest_name=label,guest_lang=lang,translator=provider
        where id=r.id returning * into r;
    end if;
  elsif p_action='active' then
    if jsonb_typeof(p_args->'active')<>'boolean' then raise exception 'invalid_active'; end if;
    update public.chat_v2_rooms set active=(p_args->>'active')::boolean where id=r.id returning * into r;
  end if;
  if p_action in ('create','invite','revoke') then
    if not r.active or r.guest_id is not null then raise exception 'room_unavailable'; end if;
    if p_action='revoke' then
      delete from public.chat_v2_invites where room_id=r.id;
    else
      invite:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
      insert into public.chat_v2_invites(room_id,token_hash,expires_at)
        values(r.id,sha256(convert_to(invite,'UTF8')),now()+interval '7 days')
        on conflict(room_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
    end if;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('room_id',r.id,'token',invite));
exception when unique_violation then raise exception 'name_already_waiting';
end $$;
revoke all on function public.chat_v2_manage(text,jsonb) from public;
grant execute on function public.chat_v2_manage(text,jsonb) to authenticated,anon;

alter table public.chat_v2_messages
  drop constraint chat_v2_messages_source_lang_check,
  add constraint chat_v2_messages_source_lang_check check(source_lang in ('es','en','tr','ar','pt-BR')),
  add column target_lang text,
  add column translator text,
  add column translation_started_at timestamptz;

-- Freeze the route when a message is inserted. Never trust a client-supplied route.
create function public.chat_v2_route_message() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  r public.chat_v2_rooms%rowtype;
  is_owner boolean;
begin
  select * into r from public.chat_v2_rooms where id=new.room_id and active for share;
  if not found then raise exception 'room_unavailable' using errcode='42501'; end if;
  is_owner:=exists(select from public.chat_v2_config where owner_id=auth.uid());
  if new.sender_id is distinct from auth.uid() or (not is_owner and r.guest_id is distinct from auth.uid())
    or new.source_lang is distinct from (case when is_owner then 'es' else r.guest_lang end)
  then raise exception 'invalid_sender' using errcode='42501'; end if;
  new.translation_started_at:=null;
  new.target_lang:=case when is_owner then r.guest_lang else 'es' end;
  new.translator:=case when new.media_kind is null then r.translator end;
  if new.media_kind is null and new.target_lang=new.source_lang then new.status:='translated'; end if;
  return new;
end $$;
revoke all on function public.chat_v2_route_message() from public,anon,authenticated;
create trigger chat_v2_route_message before insert on public.chat_v2_messages
for each row execute function public.chat_v2_route_message();

alter policy "v2 insert only sender participant" on public.chat_v2_messages
with check (
  sender_id=(select auth.uid()) and translated_text is null
  and status=case when media_kind is null and target_lang=source_lang then 'translated' else 'pending' end
  and (
    (media_kind is null and media_path is null and media_mime is null)
    or (media_kind in ('image','video','audio') and media_path like (room_id::text||'/'||sender_id::text||'/%')
      and ((media_kind='image' and media_mime in ('image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif'))
      or (media_kind='video' and media_mime in ('video/mp4','video/quicktime','video/webm'))
      or (media_kind='audio' and media_mime in ('audio/mp4','audio/webm','audio/ogg','audio/aac','audio/mpeg'))))
  )
  and exists (select 1 from public.chat_v2_rooms r
    where r.id=room_id and r.active
      and ((r.guest_id=(select auth.uid()) and source_lang=r.guest_lang)
       or (source_lang='es' and exists
        (select 1 from public.chat_v2_config c where c.owner_id=(select auth.uid())))))
);
commit;
