create table public.kopru_presence (
  participant uuid primary key references public.kopru_keys(participant) on delete cascade,
  last_seen timestamptz not null
);
alter table public.kopru_presence enable row level security;
revoke all on public.kopru_presence from public, anon, authenticated;

create function public.kopru_heartbeat() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.kopru_me();
  seen timestamptz;
begin
  if me is null then raise insufficient_privilege; end if;
  insert into public.kopru_presence as p values (me, now())
  on conflict (participant) do update set last_seen = greatest(p.last_seen, excluded.last_seen);
  select max(last_seen) into seen from public.kopru_presence where participant <> me;
  return jsonb_build_object('last_seen',seen,'online',coalesce(seen > now() - interval '16 seconds',false));
end;
$$;
revoke all on function public.kopru_heartbeat() from public;
grant execute on function public.kopru_heartbeat() to anon, authenticated;
