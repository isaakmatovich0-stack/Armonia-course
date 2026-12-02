-- Aggregate page-view counts only. No raw IP, URL, referrer or visitor ID is stored.
create table if not exists public.store_view_totals (
  id boolean primary key default true check (id),
  total bigint not null default 0 check (total >= 0),
  first_view_at timestamptz
);
insert into public.store_view_totals (id) values (true) on conflict (id) do nothing;
create table if not exists public.store_view_daily (
  day date primary key,
  views bigint not null default 0 check (views >= 0)
);
-- Short-lived rotating HMACs of edge IPs bound public endpoint abuse; not visitor analytics.
create table if not exists public.store_view_limits (
  client_hash text not null,
  window_start timestamptz not null,
  attempts integer not null,
  primary key (client_hash, window_start)
);
create index if not exists store_view_limits_window_idx on public.store_view_limits (window_start);
alter table public.store_view_totals enable row level security;
alter table public.store_view_daily enable row level security;
alter table public.store_view_limits enable row level security;
revoke all on public.store_view_totals, public.store_view_daily, public.store_view_limits from public, anon, authenticated;

create or replace function public.record_store_view(p_client_hash text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n integer;
  window_time timestamptz := to_timestamp(floor(extract(epoch from now()) / 900) * 900);
  utc_day date := (now() at time zone 'UTC')::date;
begin
  if p_client_hash is null or p_client_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  insert into public.store_view_limits as limits (client_hash, window_start, attempts)
  values (p_client_hash, window_time, 1)
  on conflict (client_hash, window_start) do update set attempts = limits.attempts + 1 returning attempts into n;
  if random() < 0.01 then delete from public.store_view_limits where window_start < now() - interval '1 day'; end if;
  if n > 60 then return false; end if;
  update public.store_view_totals set total = total + 1, first_view_at = coalesce(first_view_at, now()) where id = true;
  if not found then raise exception 'Store view counter not initialized'; end if;
  insert into public.store_view_daily as daily (day, views) values (utc_day, 1)
  on conflict (day) do update set views = daily.views + 1;
  return true;
end; $$;

create or replace function public.get_store_views()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('total', t.total, 'today', coalesce((select views from public.store_view_daily where day = (now() at time zone 'UTC')::date), 0),
    'last7Days', coalesce((select sum(views) from public.store_view_daily where day between (now() at time zone 'UTC')::date - 6 and (now() at time zone 'UTC')::date), 0),
    'firstViewAt', t.first_view_at, 'timezone', 'UTC') from public.store_view_totals t where id = true;
$$;
revoke all on function public.record_store_view(text) from public, anon, authenticated;
revoke all on function public.get_store_views() from public, anon, authenticated;
grant execute on function public.record_store_view(text), public.get_store_views() to service_role;
