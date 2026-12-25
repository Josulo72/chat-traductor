-- Apply after chat_v2_admin_new_chat.sql. Existing guests keep their identity.
begin;

-- A name must never claim a pending room. Existing guests enter via RLS.
revoke execute on function public.chat_v2_register(text) from public, anon, authenticated;

create table public.chat_v2_invites (
  room_id uuid primary key references public.chat_v2_rooms(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null
);
alter table public.chat_v2_invites enable row level security;
revoke all on public.chat_v2_invites from public, anon, authenticated;

-- Closing and reopening a room must not bring a previous link back to life.
create function public.chat_v2_forget_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.chat_v2_invites where room_id = new.id;
  return new;
end $$;
revoke all on function public.chat_v2_forget_invite() from public, anon, authenticated;
create trigger chat_v2_invalidate after update of active, guest_id on public.chat_v2_rooms
for each row when (not new.active or new.guest_id is not null)
execute function public.chat_v2_forget_invite();

-- Creation and first invitation commit together. Rotation never detaches a guest.
create function public.chat_v2_invite(p_room uuid, p_name text, p_revoke boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room uuid := p_room;
  v_token text;
begin
  if not exists (select 1 from public.chat_v2_config where owner_id = auth.uid())
  then raise exception 'not_admin' using errcode='42501'; end if;
  if v_room is null then
    if p_revoke then raise exception 'invalid_room'; end if;
    v_room := public.chat_v2_create_room(p_name);
  end if;
  perform 1 from public.chat_v2_rooms
    where id = v_room and active and guest_id is null for update;
  if not found then raise exception 'room_unavailable'; end if;
  if p_revoke then
    delete from public.chat_v2_invites where room_id = v_room;
    return jsonb_build_object('room_id',v_room);
  end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.chat_v2_invites(room_id, token_hash, expires_at)
    values (v_room, sha256(convert_to(v_token,'UTF8')), now() + interval '7 days')
    on conflict (room_id) do update set token_hash=excluded.token_hash, expires_at=excluded.expires_at;
  return jsonb_build_object('room_id',v_room,'token',v_token);
end $$;
revoke all on function public.chat_v2_invite(uuid,text,boolean) from public, anon;
grant execute on function public.chat_v2_invite(uuid,text,boolean) to authenticated;

create function public.chat_v2_accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_room uuid;
  v_hash bytea;
begin
  if v_uid is null or p_token is null or p_token !~ '^[a-f0-9]{64}$'
    or exists (select 1 from public.chat_v2_config where owner_id = v_uid)
    or exists (select 1 from public.profiles where id = v_uid and lang = 'bg')
    or exists (select 1 from public.chat_v2_rooms where guest_id = v_uid)
  then return null; end if;
  v_hash := sha256(convert_to(p_token,'UTF8'));
  select room_id into v_room from public.chat_v2_invites where token_hash = v_hash;
  if not found then return null; end if;
  -- Same lock order as rotation and closure. Recheck the token after waiting.
  perform 1 from public.chat_v2_rooms
    where id=v_room and active and guest_id is null for update;
  if not found then return null; end if;
  delete from public.chat_v2_invites
    where room_id=v_room and token_hash=v_hash and expires_at > clock_timestamp();
  if not found then return null; end if;
  update public.chat_v2_rooms set guest_id=v_uid where id=v_room;
  return v_room;
exception when unique_violation then
  return null;
end $$;
revoke all on function public.chat_v2_accept_invite(text) from public, anon;
grant execute on function public.chat_v2_accept_invite(text) to authenticated;
commit;
