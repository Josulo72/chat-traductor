create table public.kopru_vapid (
 singleton boolean primary key default true check(singleton),
 keys jsonb not null
);
create table public.kopru_devices (
 endpoint text primary key,
 lang text not null references public.kopru_keys(lang),
 subscription jsonb not null
);
alter table public.kopru_devices enable row level security;
alter table public.kopru_vapid enable row level security;
revoke all on public.kopru_devices, public.kopru_vapid from public, anon, authenticated;
grant select,insert on public.kopru_vapid to service_role;
grant select,insert,update,delete on public.kopru_devices to service_role;
