-- ============================================================
-- Velanzo - Migration 13: Meta Conversions API (server-side Purchase).
-- Sends a Purchase event to Meta from the database the moment an order is
-- placed - not blocked by ad blockers or iOS - with the same event_id as the
-- browser pixel, so Meta counts it once.
-- Run ONCE in Supabase SQL Editor (after migrations 10 and 12).
-- Then save your token with the INSERT at the very bottom (see SETUP.md 3j).
-- ============================================================

create table if not exists meta_capi_settings (
  id int primary key default 1 check (id = 1),
  pixel_id text not null,
  access_token text not null,
  test_event_code text           -- set while testing in Events Manager, then null
);
alter table meta_capi_settings enable row level security;  -- no policies: only server functions can read it
revoke all on meta_capi_settings from anon, authenticated;

create or replace function sha256_hex(t text) returns text
language sql immutable as $fn$
  select case when coalesce(trim(t), '') = '' then null
              else encode(sha256(convert_to(lower(trim(t)), 'UTF8')), 'hex') end;
$fn$;

-- Pakistani phone -> E.164 digits (03xx... -> 923xx...)
create or replace function pk_phone_digits(t text) returns text
language sql immutable as $fn$
  select case
    when d = '' then null
    when d like '92%' then d
    when d like '0%' then '92' || substring(d from 2)
    when length(d) = 10 and d like '3%' then '92' || d
    else d end
  from (select regexp_replace(coalesce(t, ''), '\D', '', 'g') as d) s;
$fn$;

create or replace function meta_capi_purchase(p_order_id uuid, p_tracking jsonb)
returns void
language plpgsql security definer set search_path = public, extensions as $fn$
declare
  s meta_capi_settings%rowtype;
  o orders%rowtype;
  hdr json;
  first_name text;
  last_name text;
  user_data jsonb;
  items jsonb;
  ev jsonb;
begin
  select * into s from meta_capi_settings where id = 1;
  if not found then return; end if;
  select * into o from orders where id = p_order_id;
  if not found then return; end if;

  hdr := coalesce(nullif(current_setting('request.headers', true), '')::json, '{}'::json);
  first_name := split_part(trim(o.customer_name), ' ', 1);
  last_name := nullif(trim(substring(trim(o.customer_name) from length(first_name) + 1)), '');

  user_data := jsonb_strip_nulls(jsonb_build_object(
    'em', jsonb_build_array(sha256_hex(o.email)),
    'ph', case when pk_phone_digits(o.phone) is not null then jsonb_build_array(sha256_hex(pk_phone_digits(o.phone))) end,
    'fn', case when first_name <> '' then jsonb_build_array(sha256_hex(first_name)) end,
    'ln', case when last_name is not null then jsonb_build_array(sha256_hex(last_name)) end,
    'ct', case when coalesce(o.city, '') <> '' then jsonb_build_array(sha256_hex(regexp_replace(o.city, '[^a-zA-Z]', '', 'g'))) end,
    'country', jsonb_build_array(sha256_hex('pk')),
    'external_id', jsonb_build_array(sha256_hex(o.email)),
    'client_ip_address', nullif(client_ip(), 'unknown'),
    'client_user_agent', nullif(hdr ->> 'user-agent', ''),
    'fbp', nullif(left(p_tracking ->> 'fbp', 200), ''),
    'fbc', nullif(left(p_tracking ->> 'fbc', 300), '')));

  select jsonb_agg(jsonb_build_object('id', product_id, 'quantity', qty, 'item_price', price))
    into items from order_items where order_id = o.id;

  ev := jsonb_build_object(
    'event_name', 'Purchase',
    'event_time', extract(epoch from now())::bigint,
    'event_id', coalesce(nullif(left(p_tracking ->> 'event_id', 100), ''), o.order_number),
    'action_source', 'website',
    'event_source_url', coalesce(nullif(left(p_tracking ->> 'url', 500), ''), 'https://velanzoclothing.com/checkout.html'),
    'user_data', user_data,
    'custom_data', jsonb_build_object(
      'currency', 'PKR', 'value', o.total, 'order_id', o.order_number,
      'content_type', 'product', 'contents', coalesce(items, '[]'::jsonb),
      'content_ids', coalesce((select jsonb_agg(i ->> 'id') from jsonb_array_elements(items) i), '[]'::jsonb),
      'num_items', coalesce((select sum(qty) from order_items where order_id = o.id), 0)));

  perform net.http_post(
    url := 'https://graph.facebook.com/v21.0/' || s.pixel_id || '/events?access_token=' || s.access_token,
    headers := '{"content-type":"application/json"}'::jsonb,
    body := jsonb_strip_nulls(jsonb_build_object('data', jsonb_build_array(ev), 'test_event_code', s.test_event_code)));
exception when others then null;  -- tracking must never break an order
end $fn$;
revoke all on function meta_capi_purchase(uuid, jsonb) from public, anon, authenticated;

-- ---------- place_order: shipping + payment method ----------
drop function if exists place_order(text, text, text, text, text, jsonb);
drop function if exists place_order(text, text, text, text, text, jsonb, text);
create or replace function place_order(
  p_name text, p_email text, p_phone text, p_address text, p_city text, p_items jsonb,
  p_payment text default 'cod',
  p_tracking jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_order_id uuid;
  v_order_number text;
  v_subtotal integer := 0;
  v_shipping integer;
  v_item jsonb;
  v_product products%rowtype;
  v_qty int;
  v_method text := case when p_payment = 'card' then 'card' else 'cod' end;
begin
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'Please enter your name.'; end if;
  if p_email is null or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Please enter a valid email.'; end if;
  if p_phone is null or length(regexp_replace(p_phone, '\D', '', 'g')) < 10 then raise exception 'Please enter a valid phone number.'; end if;
  if p_address is null or length(trim(p_address)) < 5 then raise exception 'Please enter a delivery address.'; end if;
  if p_city is null or length(trim(p_city)) < 2 then raise exception 'Please choose your city.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Your bag is empty.'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Too many items in one order.'; end if;

  perform hit_rate_limit('order:ip:' || client_ip(), 10, interval '1 hour');
  perform hit_rate_limit('order:email:' || lower(trim(p_email)), 5, interval '1 hour');
  perform hit_rate_limit('order:global', 500, interval '1 hour');

  v_order_number := 'VZ-' || upper(substring(md5(random()::text || clock_timestamp()::text), 1, 8));
  v_shipping := shipping_fee_for(p_city);

  insert into orders (order_number, customer_name, email, phone, address, city, user_id, payment_method, shipping_fee)
  values (v_order_number, trim(p_name), lower(trim(p_email)),
          left(trim(p_phone), 40), left(trim(p_address), 500), left(trim(p_city), 100),
          auth.uid(), v_method, v_shipping)
  returning id into v_order_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_product from products where id = (v_item->>'id')::uuid and active and not sold_out;
    if not found then raise exception 'A product in your bag is sold out or no longer available.'; end if;
    v_qty := coalesce((v_item->>'qty')::int, 1);
    if v_qty < 1 or v_qty > 20 then raise exception 'Invalid quantity.'; end if;
    v_subtotal := v_subtotal + v_product.price * v_qty;
    insert into order_items (order_id, product_id, name, price, color, size, qty, image)
    values (v_order_id, v_product.id, v_product.name, v_product.price,
            coalesce(left(v_item->>'color', 40), ''), coalesce(left(v_item->>'size', 20), ''),
            v_qty, coalesce(v_product.images->>0, ''));
  end loop;

  update orders set total = v_subtotal + v_shipping where id = v_order_id;

  -- COD is confirmed now; card orders are confirmed by the Safepay webhook.
  if v_method = 'cod' then perform notify_order(v_order_id, 'placed'); end if;

  -- Meta Conversions API: server-side Purchase (deduplicated with the browser pixel by event_id).
  perform meta_capi_purchase(v_order_id, coalesce(p_tracking, '{}'::jsonb));

  return jsonb_build_object('order_number', v_order_number, 'total', v_subtotal + v_shipping,
                            'shipping', v_shipping, 'payment_method', v_method);
end $fn$;
grant execute on function place_order(text, text, text, text, text, jsonb, text, jsonb) to anon, authenticated;


-- ============================================================
-- YOUR TOKEN: replace the placeholder and run this part (SETUP.md 3j).
-- Never paste the token anywhere else (chat, code, GitHub).
-- ============================================================
-- insert into meta_capi_settings (id, pixel_id, access_token, test_event_code)
-- values (1, '1481007437569774', 'PASTE_YOUR_ACCESS_TOKEN_HERE', 'TEST12345')
-- on conflict (id) do update set pixel_id = excluded.pixel_id,
--   access_token = excluded.access_token, test_event_code = excluded.test_event_code;
--
-- When testing is done, stop sending test events:
-- update meta_capi_settings set test_event_code = null where id = 1;
