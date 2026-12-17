-- Apply after schema17. Preserve the checkout signature and existing reports.
set local lock_timeout = '2s';
alter table public.site_events add column if not exists details jsonb;

create or replace function public.log_events(p_events jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if jsonb_typeof(p_events) is distinct from 'array' then return; end if;
  perform hit_rate_limit('events:ip:' || client_ip(), 240, interval '1 minute');
  insert into site_events (session_id, event, path, product_id, value, source, campaign, device, country, details)
  select left(e->>'sid',40), e->>'event', left(e->>'path',200),
    case when pg_input_is_valid(e->>'product_id','uuid') then (e->>'product_id')::uuid end,
    case when e->>'value' ~ '^[0-9]{1,9}$' then (e->>'value')::int end,
    nullif(left(lower(e->>'source'),60),''), nullif(left(e->>'campaign',100),''),
    case when e->>'device' in ('mobile','tablet','desktop') then e->>'device' end,
    case when e->>'country' ~ '^[A-Z]{2}$' then e->>'country' end,
    jsonb_strip_nulls(jsonb_build_object(
      'color',left(e->>'color',60), 'size',left(e->>'size',30),
      'route',case when e->>'route' in ('buy','bag') then e->>'route' end,
      'ad',nullif(left(e->>'ad',100),'')
    ))
  from (select value as e from jsonb_array_elements(p_events) limit 20) x
  where coalesce(e->>'sid','') <> '' and e->>'event' in
    ('page_view','product_view','add_to_cart','begin_checkout','purchase','quote_request','contact',
     'select_color','select_size','buy_now','checkout_contact','checkout_delivery','checkout_submit','checkout_error');
  -- Retain the existing analytics expiry policy.
  if random() < 0.002 then
    delete from site_events where created_at < now() - interval '400 days';
  end if;
end $fn$;

create or replace function public.place_order(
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

  -- Only the order function can record a verified order. Analytics failures
  -- must never prevent checkout. Keep personal fields out of the event log.
  if coalesce(p_tracking->>'sid','') <> '' then
    begin
      insert into public.site_events(session_id,event,value,source,campaign,device,details)
      values (left(p_tracking->>'sid',40), 'order_placed', v_subtotal + v_shipping,
        nullif(left(lower(p_tracking->>'source'),60),''), nullif(left(p_tracking->>'campaign',100),''),
        case when p_tracking->>'device' in ('mobile','tablet','desktop') then p_tracking->>'device' end,
        jsonb_build_object('order_id',v_order_id, 'ad',nullif(left(p_tracking->>'ad',100),''),
          'route',case when p_tracking->>'route'='buy' then 'buy' else 'bag' end));
    exception when others then
      raise warning 'Order analytics unavailable (%)', sqlstate;
    end;
  end if;

  return jsonb_build_object('order_number', v_order_number, 'total', v_subtotal + v_shipping,
                            'shipping', v_shipping, 'payment_method', v_method);
end $fn$;

-- Aggregate inside Postgres. Browser events never supply order totals or status here.
create or replace function public.conversion_summary(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare
  since_date timestamptz;
  result jsonb;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  since_date := (date_trunc('day',now() at time zone 'Asia/Karachi')
    - make_interval(days => greatest(1,least(coalesce(p_days,30),400))-1)) at time zone 'Asia/Karachi';

  with ev as (
    select session_id sid, event, product_id pid, created_at, id, source, campaign, device,
      details->>'ad' ad, details->>'route' route, details->>'color' color, details->>'size' size,
      case when event='order_placed' then (details->>'order_id')::uuid end oid
    from public.site_events where created_at >= since_date
  ), sales as (
    select e.sid, e.route, o.id, o.total, o.status
    from ev e join public.orders o on o.id=e.oid
  ), visits as (
    select distinct on (sid) sid, coalesce(source,'direct') source, campaign, ad, coalesce(device,'unknown') device
    from ev order by sid,created_at,id
  ), checkout as (
    select sid, coalesce(route,'unknown') route, min(created_at) started,
      bool_or(event='checkout_contact') contact, bool_or(event='checkout_delivery') delivery,
      bool_or(event='checkout_submit') submitted, bool_or(event='checkout_error') errors
    from ev where event in ('begin_checkout','checkout_contact','checkout_delivery','checkout_submit','checkout_error')
    group by 1,2 having bool_or(event='begin_checkout')
  ), paths as (
    select c.*, exists(select from ev e where e.sid=c.sid and e.created_at>=c.started and
      (e.event='order_placed' and e.route=c.route or e.event='purchase' and c.route='unknown')) completed
    from checkout c
  ), metrics as (
    select v.source,v.campaign,v.ad,v.device,count(distinct v.sid) visits,
      count(distinct v.sid) filter(where c.started is not null) checkouts,
      count(distinct s.sid) buyers, count(s.id) orders, coalesce(sum(s.total),0) revenue,
      count(*) filter(where s.status='cancelled') cancelled,
      count(*) filter(where s.status='delivered') delivered,
      coalesce(sum(s.total) filter(where s.status='delivered'),0) delivered_value,
      grouping(v.device) by_campaign
    from visits v left join (select sid,min(started) started from checkout group by sid) c using(sid)
    left join sales s using(sid)
    group by grouping sets ((v.source,v.campaign,v.ad),(v.device))
  ), product_steps as (
    select pid,sid,event from ev where pid is not null
    union all
    select i.product_id,s.sid,'ordered' from sales s join public.order_items i on i.order_id=s.id
  ), products as (
    select pid,count(distinct sid) filter(where event='product_view') views,
      count(distinct sid) filter(where event='select_size') sizes,
      count(distinct sid) filter(where event='add_to_cart') carts,
      count(distinct sid) filter(where event='buy_now') buys,
      count(distinct sid) filter(where event='ordered') buyers
    from product_steps group by pid order by views desc limit 60
  ), variants as (
    select pid,color,size,count(distinct sid) visits from ev
    where event in ('select_color','select_size') and pid is not null
    group by pid,color,size order by visits desc limit 40
  ), routes as (
    select route,count(*) starts,count(*) filter(where contact) contacts,count(*) filter(where delivery) deliveries,
      count(*) filter(where submitted) submitted,count(*) filter(where errors) errors,
      count(*) filter(where completed) completed,count(*) filter(where not completed) abandoned
    from paths group by route
  )
  select jsonb_build_object(
    'products',(select jsonb_agg(p) from products p),
    'variants',(select jsonb_agg(v) from variants v),
    'routes',(select jsonb_agg(r) from routes r),
    'campaigns',(select jsonb_agg(m) from (select * from metrics where by_campaign=1 order by orders desc,visits desc limit 100) m),
    'devices',(select jsonb_agg(m) from metrics m where by_campaign=0),
    'orders',(select count(*) from public.orders where created_at>=since_date),
    'delivered',(select count(*) from public.orders where created_at>=since_date and status='delivered'),
    'cancelled',(select count(*) from public.orders where created_at>=since_date and status='cancelled'),
    'revenue',(select coalesce(sum(total),0) from public.orders where created_at>=since_date and status='delivered')
  ) into result;
  return result;
end $fn$;
revoke all on function public.conversion_summary(integer) from public, anon;
grant execute on function public.conversion_summary(integer) to authenticated;
