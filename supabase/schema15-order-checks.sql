-- ============================================================
-- Velanzo - Migration 15: order checks + new shipping fee.
--   * Out-of-city shipping is PKR 200 (Karachi stays free).
--   * place_order only accepts a size / colour the product really offers.
-- Run ONCE in Supabase SQL Editor (after migration 13).
-- ============================================================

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
    -- Size: must be one the product offers (none when it has no sizes).
    v_size := nullif(trim(coalesce(v_item->>'size', '')), '');
    if jsonb_array_length(coalesce(v_product.sizes, '[]'::jsonb)) > 0 then
      select s into v_size from jsonb_array_elements_text(v_product.sizes) s
        where lower(trim(s)) = lower(v_size) limit 1;
      if v_size is null then raise exception 'Please choose a valid size for %.', v_product.name; end if;
    else
      v_size := '';
    end if;

    -- Colour: must be one the product offers; a single-colour product gets that colour.
    v_color := nullif(trim(coalesce(v_item->>'color', '')), '');
    if jsonb_array_length(coalesce(v_product.colors, '[]'::jsonb)) > 0 then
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
  perform meta_capi_purchase(v_order_id, coalesce(p_tracking, '{}'::jsonb));

  return jsonb_build_object('order_number', v_order_number, 'total', v_subtotal + v_shipping,
                            'shipping', v_shipping, 'payment_method', v_method);
end $fn$;
grant execute on function place_order(text, text, text, text, text, jsonb, text, jsonb) to anon, authenticated;
