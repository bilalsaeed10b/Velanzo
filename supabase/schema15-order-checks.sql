-- ============================================================
-- Velanzo - Migration 15: order checks + new shipping fee.
--   * Out-of-city shipping is PKR 200 (Karachi stays free).
--   * place_order only accepts a size / colour the product really offers.
--   * Clear errors naming the product (sold out / not enough stock).
--   * Per-IP limits raised (mobile networks share IPs): orders 30/hour, inquiries 20/hour.
-- Run ONCE in Supabase SQL Editor (after migration 13).
-- ============================================================

alter table products add column if not exists stock integer;

create or replace function shipping_fee_for(p_city text) returns integer
language sql immutable as $$
  select case when lower(coalesce(p_city, '')) like '%karachi%' then 0 else 200 end;
$$;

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
  v_size text;
  v_color text;
begin
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'Please enter your name.'; end if;
  if p_email is null or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Please enter a valid email.'; end if;
  if p_phone is null or length(regexp_replace(p_phone, '\D', '', 'g')) < 10 then raise exception 'Please enter a valid phone number.'; end if;
  if p_address is null or length(trim(p_address)) < 5 then raise exception 'Please enter a delivery address.'; end if;
  if p_city is null or length(trim(p_city)) < 2 then raise exception 'Please choose your city.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Your bag is empty.'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Too many items in one order.'; end if;

  perform hit_rate_limit('order:ip:' || client_ip(), 30, interval '1 hour');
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
    begin
      select * into v_product from products where id = (v_item->>'id')::uuid and active;
    exception when invalid_text_representation then
      raise exception 'A product in your bag is no longer available. Please remove it and try again.';
    end;
    if not found then raise exception 'A product in your bag is no longer available. Please remove it and try again.'; end if;
    if v_product.sold_out or v_product.stock = 0 then
      raise exception '"%" is sold out. Please remove it from your bag.', v_product.name;
    end if;
    begin
      v_qty := coalesce((v_item->>'qty')::int, 1);
    exception when others then v_qty := 0;
    end;
    if v_qty < 1 or v_qty > 20 then raise exception 'Invalid quantity.'; end if;
    -- Size: must be one the product offers (none when it has no sizes).
    v_size := nullif(trim(coalesce(v_item->>'size', '')), '');
    if jsonb_typeof(v_product.sizes) = 'array' and jsonb_array_length(v_product.sizes) > 0 then
      select s into v_size from jsonb_array_elements_text(v_product.sizes) s
        where lower(trim(s)) = lower(v_size) limit 1;
      if v_size is null then raise exception 'Please choose a valid size for %.', v_product.name; end if;
    else
      v_size := '';
    end if;

    -- Colour: must be one the product offers; a single-colour product gets that colour.
    v_color := nullif(trim(coalesce(v_item->>'color', '')), '');
    if jsonb_typeof(v_product.colors) = 'array' and jsonb_array_length(v_product.colors) > 0 then
      if v_color is null then
        if jsonb_array_length(v_product.colors) = 1 then v_color := v_product.colors->0->>'name'; end if;
      else
        select c->>'name' into v_color from jsonb_array_elements(v_product.colors) c
          where lower(trim(c->>'name')) = lower(v_color) limit 1;
        if v_color is null then raise exception 'Please choose a valid color for %.', v_product.name; end if;
      end if;
    else
      v_color := '';
    end if;

    v_subtotal := v_subtotal + v_product.price * v_qty;
    insert into order_items (order_id, product_id, name, price, color, size, qty, image)
    values (v_order_id, v_product.id, v_product.name, v_product.price,
            left(coalesce(v_color, ''), 40), left(v_size, 20),
            v_qty, coalesce(v_product.images->>0, ''));
  end loop;

  update orders set total = v_subtotal + v_shipping where id = v_order_id;

  -- COD is confirmed now; card orders are confirmed by the Safepay webhook.
  if v_method = 'cod' then perform notify_order(v_order_id, 'placed'); end if;

  -- Meta Conversions API: server-side Purchase (deduplicated with the browser pixel by event_id).
  if to_regprocedure('meta_capi_purchase(uuid,jsonb)') is not null then
    perform meta_capi_purchase(v_order_id, coalesce(p_tracking, '{}'::jsonb));
  end if;

  return jsonb_build_object('order_number', v_order_number, 'total', v_subtotal + v_shipping,
                            'shipping', v_shipping, 'payment_method', v_method);
end $fn$;
grant execute on function place_order(text, text, text, text, text, jsonb, text, jsonb) to anon, authenticated;

-- Stock: check before deducting so the customer gets a clear message
-- (instead of a raw "violates check constraint" error).
create or replace function deduct_stock() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare v_stock integer; v_name text;
begin
  select stock, name into v_stock, v_name from products where id = new.product_id for update;
  if v_stock is null then return new; end if;
  if v_stock < new.qty then
    if v_stock = 0 then raise exception '"%" is sold out. Please remove it from your bag.', v_name; end if;
    raise exception 'Only % of "%" left in stock. Please reduce the quantity.', v_stock, v_name;
  end if;
  update products set stock = stock - new.qty where id = new.product_id;
  return new;
end
$fn$;

-- Inquiries: per-IP limit 5 -> 20/hour (many mobile customers share one IP).
create or replace function submit_inquiry(
  p_kind text, p_name text, p_email text, p_phone text,
  p_company text, p_quantity text, p_subject text, p_message text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'Please enter your name.'; end if;
  if p_email is null or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Please enter a valid email.'; end if;
  if p_message is null or length(trim(p_message)) < 5 then raise exception 'Please write a message.'; end if;

  perform hit_rate_limit('inquiry:ip:' || client_ip(), 20, interval '1 hour');
  perform hit_rate_limit('inquiry:email:' || lower(trim(p_email)), 3, interval '1 hour');
  perform hit_rate_limit('inquiry:global', 200, interval '1 hour');

  insert into inquiries (kind, name, email, phone, company, quantity, subject, message)
  values (case when p_kind = 'quotation' then 'quotation' else 'contact' end,
          left(trim(p_name), 120), lower(left(trim(p_email), 200)),
          coalesce(left(trim(p_phone), 40), ''), coalesce(left(trim(p_company), 120), ''),
          coalesce(left(trim(p_quantity), 60), ''), coalesce(left(trim(p_subject), 120), ''),
          left(trim(p_message), 4000))
  returning id into v_id;
  return jsonb_build_object('ok', true);
end $$;
