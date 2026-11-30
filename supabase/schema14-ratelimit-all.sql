-- ============================================================
-- Velanzo - Migration 14: rate limiting on every API endpoint.
-- Run ONCE in Supabase SQL Editor (after migration 13).
--
-- Already in place (migration 5/10/13): per-endpoint limits on
-- place_order, submit_inquiry, track_order, and per-user write
-- throttles on carts, profiles, products, categories, orders, inquiries.
-- This adds:
--   1. A global per-IP cap on every write/RPC call (PostgREST pre-request hook).
--   2. Write throttles on the remaining tables (order_items, admins, settings).
--   3. Real HTTP 429 responses instead of 400.
-- Reads (GET) run in read-only transactions and can't be counted here;
-- they are cached static catalogue reads protected by Supabase's own limits.
-- ============================================================

-- 3. Return HTTP 429 (PostgREST maps SQLSTATE PT429 -> status 429).
create or replace function hit_rate_limit(p_bucket text, p_max int, p_window interval)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from rate_limits
       where bucket = p_bucket and created_at > now() - p_window) >= p_max then
    raise exception 'Too many requests. Please slow down and try again later.'
      using errcode = 'PT429';
  end if;
  insert into rate_limits (bucket) values (p_bucket);
  if random() < 0.01 then
    delete from rate_limits where created_at < now() - interval '1 day';
  end if;
end $$;
revoke all on function hit_rate_limit(text, int, interval) from public, anon, authenticated;

-- 1. Runs before every REST/RPC request. Caps write requests per IP.
create or replace function api_pre_request() returns void
language plpgsql security definer set search_path = public as $$
declare
  m text := upper(coalesce(current_setting('request.method', true), ''));
  ip text := client_ip();
begin
  -- GETs and POSTs to stable/immutable RPCs (e.g. is_admin) run read-only: can't record hits.
  if m in ('', 'GET', 'HEAD', 'OPTIONS')
     or current_setting('transaction_read_only', true) = 'on' then return; end if;
  perform hit_rate_limit('api:ip:' || ip, 120, interval '1 minute');
  perform hit_rate_limit('api:ip-hour:' || ip, 1500, interval '1 hour');
end $$;
revoke all on function api_pre_request() from public;
grant execute on function api_pre_request() to anon, authenticated, authenticator;

alter role authenticator set pgrst.db_pre_request = 'public.api_pre_request';
notify pgrst, 'reload config';

-- 2. Write throttles on tables not covered yet.
do $$
declare t text;
begin
  foreach t in array array['order_items','admins','alert_settings','email_alert_settings','meta_capi_settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists throttle on %I', t);
      execute format('create trigger throttle before insert or update or delete on %I
                      for each statement execute function throttle_writes(%L)', t, '120');
    end if;
  end loop;
end $$;
