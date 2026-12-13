create table public.kopru_keys (digest text primary key, participant uuid unique not null, lang text unique not null);
alter table public.kopru_keys enable row level security;
revoke all on public.kopru_keys from anon, authenticated, public;
grant select on public.kopru_keys to service_role;
insert into public.kopru_keys values ('<ES_SHA256>','90ef67b8-a76f-4f2a-80ad-3cc8ec7c48dc','es'),('<TR_SHA256>','4a732f02-79b5-4860-8553-1abfad2ea145','tr');
create function public.kopru_me() returns uuid language sql stable security definer set search_path='' as $$
select participant from public.kopru_keys where digest=encode(sha256(convert_to(current_setting('request.headers',true)::json->>'x-kopru','UTF8')),'hex') $$;
revoke all on function public.kopru_me() from public;
grant execute on function public.kopru_me() to anon,authenticated;
create table public.kopru_messages(id bigint generated always as identity primary key, sender text not null check(sender in ('es','tr')),original text,translation text,media text,created_at timestamptz default now());
alter table public.kopru_messages enable row level security;
revoke all on public.kopru_messages from public,anon,authenticated;
grant select on public.kopru_messages to anon,authenticated;
grant insert,select on public.kopru_messages to service_role;
create policy kopru_read on public.kopru_messages for select to anon,authenticated using ((select public.kopru_me()) is not null);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('kopru-private','kopru-private',false,26214400,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime','audio/webm','audio/mp4','audio/ogg','audio/mpeg']);
-- Llamadas 1:1, señalización privada. Nunca almacena audio ni vídeo.
create table if not exists public.kopru_calls(
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null,
 caller_id uuid not null,
 kind text not null check (kind in ('audio','video')),
 status text not null default 'ringing' check (status in ('ringing','active','declined','ended')),
 offer jsonb not null,
 answer jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists kopru_one_live_call on public.kopru_calls(room_id) where status in ('ringing','active');
create index if not exists kopru_calls_room_created on public.kopru_calls(room_id,created_at desc);
create table if not exists public.kopru_ice_candidates(
 id bigint generated always as identity primary key,
 call_id uuid not null references public.kopru_calls(id) on delete cascade,
 sender_id uuid not null,
 candidate jsonb not null,
 created_at timestamptz not null default now()
);
create index if not exists kopru_ice_call_id on public.kopru_ice_candidates(call_id,id);

alter table public.kopru_calls enable row level security;
alter table public.kopru_ice_candidates enable row level security;
revoke all on public.kopru_calls from anon, authenticated;
revoke all on public.kopru_ice_candidates from anon, authenticated;
grant select on public.kopru_calls to anon, authenticated;
grant select,insert on public.kopru_ice_candidates to anon, authenticated;

create or replace function public.kopru_is_participant(p_room uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select public.kopru_me() is not null and p_room='e8015afb-9e5f-42d9-af46-1a707b6cc8f1'::uuid $$;
revoke all on function public.kopru_is_participant(uuid) from public,anon;
grant execute on function public.kopru_is_participant(uuid) to anon, authenticated;

create policy kopru_calls_select on public.kopru_calls
for select to anon, authenticated using (public.kopru_is_participant(room_id));
create policy kopru_ice_select on public.kopru_ice_candidates
for select to anon, authenticated using (
 exists (select 1 from public.kopru_calls c
 where c.id=call_id and public.kopru_is_participant(c.room_id)));
create policy kopru_ice_insert on public.kopru_ice_candidates
for insert to anon, authenticated with check (
 sender_id=public.kopru_me()
 and jsonb_typeof(candidate)='object'
 and pg_catalog.octet_length(candidate::text) < 5000
 and exists (select 1 from public.kopru_calls c where c.id=call_id
  and c.status in ('ringing','active')
  and public.kopru_is_participant(c.room_id))
);

create or replace function public.kopru_start_call(p_room uuid,p_kind text,p_offer jsonb)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid;
begin
 if not public.kopru_is_participant(p_room) then raise exception 'forbidden' using errcode='42501'; end if;
 if p_kind not in ('audio','video') or jsonb_typeof(p_offer)<>'object'
   or pg_catalog.octet_length(p_offer::text)>150000 then raise exception 'invalid_offer'; end if;
 -- Expire stale ringing calls so they never permanently lock a room.
 update public.kopru_calls set status='ended',updated_at=now()
 where room_id=p_room and ((status='ringing' and created_at < now()-interval '90 seconds') or (status='active' and created_at < now()-interval '6 hours'));
 insert into public.kopru_calls(room_id,caller_id,kind,offer)
 values(p_room,public.kopru_me(),p_kind,p_offer) returning id into v_id;
 return v_id;
end $$;
revoke all on function public.kopru_start_call(uuid,text,jsonb) from public,anon;
grant execute on function public.kopru_start_call(uuid,text,jsonb) to anon, authenticated;

create or replace function public.kopru_answer_call(p_call uuid,p_answer jsonb)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 if jsonb_typeof(p_answer)<>'object' or pg_catalog.octet_length(p_answer::text)>150000
 then raise exception 'invalid_answer'; end if;
 update public.kopru_calls c set answer=p_answer,status='active',updated_at=now()
 where c.id=p_call and c.status='ringing'
 and c.caller_id<>public.kopru_me()
 and c.created_at > now()-interval '90 seconds'
 and public.kopru_is_participant(c.room_id);
 get diagnostics v_count=row_count;
 return v_count=1;
end $$;
revoke all on function public.kopru_answer_call(uuid,jsonb) from public,anon;
grant execute on function public.kopru_answer_call(uuid,jsonb) to anon, authenticated;

create or replace function public.kopru_finish_call(p_call uuid,p_decline boolean default false)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 update public.kopru_calls c
 set status=case when p_decline and status='ringing' then 'declined' else 'ended' end,
 updated_at=now()
 where c.id=p_call and c.status in ('ringing','active')
 and public.kopru_is_participant(c.room_id);
 get diagnostics v_count=row_count;
 return v_count=1;
end $$;
revoke all on function public.kopru_finish_call(uuid,boolean) from public,anon;
grant execute on function public.kopru_finish_call(uuid,boolean) to anon, authenticated;

grant usage,select on sequence public.kopru_ice_candidates_id_seq to anon,authenticated;
grant usage,select on sequence public.kopru_messages_id_seq to service_role;
