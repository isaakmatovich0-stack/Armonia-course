-- Aggregate page loads and lesson opens only; no visitor identity or raw IPs.
create table if not exists public.analytics_site_daily (
  day date not null, section text not null check (section in ('home','course','store','transcription','other')),
  views bigint not null default 0 check (views >= 0), primary key (day, section)
);
create table if not exists public.analytics_lesson_daily (
  day date not null, lesson_id uuid not null references public.lessons(id) on delete cascade,
  views bigint not null default 0 check (views >= 0), primary key (day, lesson_id)
);
create table if not exists public.analytics_limits (
  client_hash text not null, window_start timestamptz not null, attempts integer not null,
  primary key (client_hash, window_start)
);
create index if not exists analytics_limits_window_idx on public.analytics_limits(window_start);
alter table public.analytics_site_daily enable row level security;
alter table public.analytics_lesson_daily enable row level security;
alter table public.analytics_limits enable row level security;
revoke all on public.analytics_site_daily, public.analytics_lesson_daily, public.analytics_limits from public, anon, authenticated;

create or replace function public.record_site_analytics(p_client_hash text, p_section text, p_lesson_id uuid default null)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer; window_time timestamptz := to_timestamp(floor(extract(epoch from now()) / 900) * 900); utc_day date := (now() at time zone 'UTC')::date;
begin
  if p_client_hash is null or p_client_hash !~ '^[0-9a-f]{64}$' or p_section not in ('home','course','store','transcription','other','lesson') then return false; end if;
  if p_section = 'lesson' and (p_lesson_id is null or not exists (select 1 from public.lessons where id = p_lesson_id)) then return false; end if;
  if p_section <> 'lesson' and p_lesson_id is not null then return false; end if;
  insert into public.analytics_limits as limits (client_hash, window_start, attempts) values (p_client_hash, window_time, 1)
  on conflict (client_hash, window_start) do update set attempts = limits.attempts + 1 returning attempts into n;
  if random() < 0.01 then delete from public.analytics_limits where window_start < now() - interval '1 day'; end if;
  if n > 120 then return false; end if;
  if p_section = 'lesson' then
    insert into public.analytics_lesson_daily as d (day, lesson_id, views) values (utc_day, p_lesson_id, 1)
    on conflict (day, lesson_id) do update set views = d.views + 1;
  else
    insert into public.analytics_site_daily as d (day, section, views) values (utc_day, p_section, 1)
    on conflict (day, section) do update set views = d.views + 1;
  end if;
  return true;
end; $$;

create or replace function public.get_site_analytics()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'total', coalesce((select sum(views) from public.analytics_site_daily), 0),
    'today', coalesce((select sum(views) from public.analytics_site_daily where day = (now() at time zone 'UTC')::date), 0),
    'last7Days', coalesce((select sum(views) from public.analytics_site_daily where day between (now() at time zone 'UTC')::date - 6 and (now() at time zone 'UTC')::date), 0),
    'firstDay', (select min(day) from public.analytics_site_daily),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('section', section, 'views', views) order by views desc) from (select section, sum(views) as views from public.analytics_site_daily group by section) s), '[]'::jsonb),
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'instrument', l.instrument_key, 'views', coalesce(v.views, 0)) order by coalesce(v.views, 0) desc, l.title) from public.lessons l left join (select lesson_id, sum(views) as views from public.analytics_lesson_daily group by lesson_id) v on l.id = v.lesson_id), '[]'::jsonb),
    'timezone', 'UTC'
  );
$$;
revoke all on function public.record_site_analytics(text,text,uuid), public.get_site_analytics() from public, anon, authenticated;
grant execute on function public.record_site_analytics(text,text,uuid), public.get_site_analytics() to service_role;
