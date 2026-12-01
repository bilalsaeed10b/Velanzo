-- ============================================================
-- Velanzo - Migration 16: anonymous visitor analytics.
--   * site_events: one row per page view / action. No names, emails,
--     IP addresses or cookies - only a random per-tab session id.
--   * log_events(): the only way the public site can write events.
--   * analytics_summary(): numbers for Admin -> Analytics (admins only).
-- Run ONCE in Supabase SQL Editor (after migration 15).
-- ============================================================

create table if not exists site_events (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  session_id text not null,
  event text not null,
  path text,
  product_id uuid,
  value integer,
  source text,
  campaign text,
  device text,
  country text
);
create index if not exists site_events_time on site_events (created_at);
create index if not exists site_events_session on site_events (session_id, created_at);
alter table site_events enable row level security;      -- no policies: only the functions below touch it
revoke all on site_events from anon, authenticated;

-- Public write path. Accepts a small batch of events from the browser.
create or replace function log_events(p_events jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then return; end if;
  perform hit_rate_limit('events:ip:' || client_ip(), 240, interval '1 minute');

  insert into site_events (session_id, event, path, product_id, value, source, campaign, device, country)
  select left(e->>'sid', 40),
         e->>'event',
         left(e->>'path', 200),
         case when (e->>'product_id') ~ '^[0-9a-fA-F-]{36}$' then (e->>'product_id')::uuid end,
         case when (e->>'value') ~ '^[0-9]{1,9}$' then (e->>'value')::int end,
         nullif(left(lower(e->>'source'), 60), ''),
         nullif(left(e->>'campaign', 100), ''),
         case when e->>'device' in ('mobile', 'tablet', 'desktop') then e->>'device' end,
         case when (e->>'country') ~ '^[A-Z]{2}$' then e->>'country' end
    from (select value as e from jsonb_array_elements(p_events) limit 20) x
   where coalesce(e->>'sid', '') <> ''
     and e->>'event' in ('page_view', 'product_view', 'add_to_cart', 'begin_checkout',
                         'purchase', 'quote_request', 'contact');

  -- Keep about 13 months of history.
  if random() < 0.002 then
    delete from site_events where created_at < now() - interval '400 days';
  end if;
end $fn$;
revoke all on function log_events(jsonb) from public;
grant execute on function log_events(jsonb) to anon, authenticated;

-- Analytics events must not eat into the shared per-IP write cap
-- (mobile networks put many shoppers behind one IP). log_events has its own limit.
create or replace function api_pre_request() returns void
language plpgsql security definer set search_path = public as $$
declare
  m text := upper(coalesce(current_setting('request.method', true), ''));
  p text := coalesce(current_setting('request.path', true), '');
  ip text := client_ip();
begin
  if m in ('', 'GET', 'HEAD', 'OPTIONS')
     or current_setting('transaction_read_only', true) = 'on'
     or p like '%/rpc/log_events' then return; end if;
  perform hit_rate_limit('api:ip:' || ip, 120, interval '1 minute');
  perform hit_rate_limit('api:ip-hour:' || ip, 1500, interval '1 hour');
end $$;
revoke all on function api_pre_request() from public;
grant execute on function api_pre_request() to anon, authenticated, authenticator;

-- Admin dashboard numbers. Days are Pakistan time.
create or replace function analytics_summary(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare
  v_from timestamptz;
  v_days int := greatest(1, least(coalesce(p_days, 30), 400));
  r jsonb;
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  v_from := (date_trunc('day', now() at time zone 'Asia/Karachi') - make_interval(days => v_days - 1)) at time zone 'Asia/Karachi';

  with ev as (select * from site_events where created_at >= v_from),
  first_touch as (
    select distinct on (session_id) session_id, coalesce(source, 'direct') as source, campaign, device, country
      from ev order by session_id, created_at
  ),
  totals as (
    select
      count(distinct session_id) as visitors,
      count(*) filter (where event = 'page_view') as page_views,
      count(*) filter (where event = 'product_view') as product_views,
      count(distinct session_id) filter (where event = 'product_view') as s_view,
      count(distinct session_id) filter (where event = 'add_to_cart') as s_cart,
      count(distinct session_id) filter (where event = 'begin_checkout') as s_checkout,
      count(distinct session_id) filter (where event = 'purchase') as s_purchase,
      count(*) filter (where event = 'purchase') as purchases,
      coalesce(sum(value) filter (where event = 'purchase'), 0) as revenue,
      count(*) filter (where event in ('quote_request', 'contact')) as inquiries
    from ev
  ),
  per_day as (
    select (created_at at time zone 'Asia/Karachi')::date as day,
      count(distinct session_id) as visitors,
      count(*) filter (where event = 'page_view') as views,
      count(*) filter (where event = 'purchase') as orders
    from ev group by 1
  ),
  daily as (
    select d::date as day, coalesce(p.visitors, 0) as visitors, coalesce(p.views, 0) as views, coalesce(p.orders, 0) as orders
    from generate_series((v_from at time zone 'Asia/Karachi')::date, (now() at time zone 'Asia/Karachi')::date, interval '1 day') d
    left join per_day p on p.day = d::date
  ),
  prod as (
    select e.product_id, coalesce(p.name, 'Deleted product') as name,
      count(*) filter (where e.event = 'product_view') as views,
      count(*) filter (where e.event = 'add_to_cart') as carts
    from ev e left join products p on p.id = e.product_id
    where e.product_id is not null
    group by e.product_id, p.name
  ),
  pages as (
    select path, count(*) as views from ev where event = 'page_view' and path is not null
    group by path order by views desc limit 10
  ),
  conv as (
    select f.source, count(distinct f.session_id) as visitors,
      count(distinct e.session_id) filter (where e.event = 'purchase') as buyers
    from first_touch f left join ev e on e.session_id = f.session_id
    group by f.source
  )
  select jsonb_build_object(
    'days', v_days,
    'totals', (select to_jsonb(totals) from totals),
    'daily', coalesce((select jsonb_agg(daily order by day) from daily), '[]'),
    'products', coalesce((select jsonb_agg(x) from (select * from prod order by views desc, carts desc limit 10) x), '[]'),
    'pages', coalesce((select jsonb_agg(pages) from pages), '[]'),
    'sources', coalesce((select jsonb_agg(x) from (select * from conv order by visitors desc limit 10) x), '[]'),
    'campaigns', coalesce((select jsonb_agg(x) from (
        select campaign, source, count(*) as visitors from first_touch where campaign is not null
        group by campaign, source order by visitors desc limit 10) x), '[]'),
    'countries', coalesce((select jsonb_agg(x) from (
        select coalesce(country, '??') as country, count(*) as visitors from first_touch
        group by 1 order by visitors desc limit 10) x), '[]'),
    'devices', coalesce((select jsonb_agg(x) from (
        select coalesce(device, 'unknown') as device, count(*) as visitors from first_touch
        group by 1 order by visitors desc) x), '[]')
  ) into r;
  return r;
end $fn$;
revoke all on function analytics_summary(int) from public, anon;
grant execute on function analytics_summary(int) to authenticated;
