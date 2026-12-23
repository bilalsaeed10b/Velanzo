-- Manual orders use the same stock triggers as checkout, without storefront events.
alter table public.orders
  add column message_channel text check (message_channel in ('WhatsApp','Instagram','Messenger','Other')),
  alter column email drop not null,
  add constraint orders_email_or_message check (email is not null or message_channel is not null);

create schema if not exists order_internal;
revoke all on schema order_internal from public;
grant usage on schema order_internal to authenticated;

create function order_internal.add_message_order(p_id uuid, p_customer jsonb, p_items jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  num text;
  customer text := trim(p_customer->>'customer');
  phone text := trim(p_customer->>'phone');
  email text := nullif(lower(trim(p_customer->>'email')),'');
  city text := trim(p_customer->>'city');
  address text := trim(p_customer->>'address');
  channel text := p_customer->>'channel';
  shipping int := (p_customer->>'shipping')::int;
  subtotal bigint := 0;
  item jsonb;
  product public.products%rowtype;
  pid uuid;
  title text;
  photo text;
  sz text;
  colour text;
  units int;
  cost int;
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Admin access required.' using errcode='42501';
  end if;
  if p_id is null or channel is null or coalesce(length(customer),0) not between 1 and 120
    or length(regexp_replace(coalesce(phone,''),'[^0-9]','','g')) < 10 or length(phone)>40
    or coalesce(length(city),0) not between 1 and 100 or coalesce(length(address),0) not between 1 and 500
    or length(email)>254 or email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  then raise exception 'Check the customer and delivery details.'; end if;
  if shipping is null or shipping < 0 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Check shipping and items.'; end if;

  -- Keep the same order ID on network retries to avoid a second stock deduction.
  insert into public.orders(id,order_number,customer_name,email,phone,address,city,message_channel,shipping_fee)
    values(p_id,'VZ-'||upper(left(gen_random_uuid()::text,8)),customer,email,phone,address,city,channel,shipping)
    on conflict (id) do nothing returning order_number into num;
  if not found then
    select order_number into strict num from public.orders where id=p_id and message_channel is not null;
    return num;
  end if;
  for item in select * from jsonb_array_elements(p_items) loop
    sz := trim(coalesce(item->>'size',''));
    colour := trim(coalesce(item->>'color',''));
    units := (item->>'qty')::int;
    cost := (item->>'price')::int;
    if units is null or units not between 1 and 20 or cost is null or cost < 0
      or length(sz)>60 or length(colour)>80 then raise exception 'Check price, quantity, size and colour.'; end if;
    if item->>'article' = 'custom' then
      pid := null;
      photo := '';
      title := trim(item->>'description');
      if coalesce(length(title),0) not between 1 and 300 then raise exception 'Describe the custom item.'; end if;
      title := 'Custom: ' || title;
    else
      pid := (item->>'article')::uuid;
      select * into product from public.products where id=pid and active for update;
      if not found or product.sold_out or product.stock=0 then raise exception 'Article unavailable. Refresh the catalogue.'; end if;
      if jsonb_array_length(product.sizes)>0 and not (product.sizes ? sz) then raise exception 'Select a valid size.'; end if;
      if jsonb_array_length(product.colors)>0 and not exists
        (select from jsonb_array_elements(product.colors) c where c->>'name'=colour)
      then raise exception 'Select a valid colour.'; end if;
      title := product.name;
      photo := coalesce(product.images->>0,'');
    end if;
    insert into public.order_items(order_id,product_id,name,price,color,size,qty,image)
      values(p_id,pid,title,cost,colour,sz,units,photo);
    subtotal := subtotal + cost::bigint * units;
  end loop;
  if subtotal+shipping > 2147483647 then raise exception 'Order total is too large.'; end if;
  update public.orders set total=subtotal+shipping where id=p_id;
  return num;
end $$;

create function public.add_message_order(p_id uuid, p_customer jsonb, p_items jsonb)
returns text language sql security invoker set search_path = '' as $$
  select order_internal.add_message_order(p_id,p_customer,p_items)
$$;
revoke all on function order_internal.add_message_order(uuid,jsonb,jsonb),
  public.add_message_order(uuid,jsonb,jsonb) from public, anon;
grant execute on function order_internal.add_message_order(uuid,jsonb,jsonb),
  public.add_message_order(uuid,jsonb,jsonb) to authenticated;
