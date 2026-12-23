-- Versioned 3D proof, normalized transparent PNG and small order-list thumbnail.
-- Art stays out of public storage, analytics, emails and the standard order API.
create table public.order_designs (
  order_id uuid primary key references public.orders(id) on delete cascade,
  request_id uuid unique not null,
  settings jsonb not null,
  art text not null,
  preview text not null,
  thumb text not null,
  print_fee integer not null check (print_fee>=0)
);
alter table public.order_designs enable row level security;
revoke all on public.order_designs from public, anon, authenticated;
grant select on public.order_designs to authenticated;
create policy "Admin design proofs" on public.order_designs for select to authenticated
  using ((select public.is_admin()));

-- A dedicated COD path ensures older checkout servers cannot silently drop a print.
create function order_internal.place_design_order(
  p_name text,p_email text,p_phone text,p_address text,p_city text,p_items jsonb,
  p_payment text,p_tracking jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  item jsonb := p_items->0;
  design jsonb := item->'design';
  model jsonb := design->'settings';
  product public.products%rowtype;
  receipt public.orders%rowtype;
  request uuid := (design->>'key')::uuid;
  units int := (item->>'qty')::int;
  sz text := coalesce(item->>'size','');
  shade text := coalesce(item->>'color','');
  fee constant int := 500;
  ship int;
  field text;
  raw bytea;
begin
  if p_payment is distinct from 'cod' or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items)<>1 or units is null or units not between 1 and 20
    or request is null or jsonb_typeof(model) is distinct from 'object'
  then raise exception 'Please review your custom design.'; end if;
  if coalesce(length(trim(p_name)),0) not between 2 and 80 or coalesce(length(p_email),0)>254
    or coalesce(p_email,'') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    or length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'))<10 or length(p_phone)>40
    or coalesce(length(trim(p_address)),0) not between 5 and 500
    or coalesce(length(trim(p_city)),0) not between 2 and 100
  then raise exception 'Please check your contact and delivery details.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(request::text,0));
  select o.* into receipt from public.orders o join public.order_designs d on d.order_id=o.id
    where d.request_id=request and o.email=lower(trim(p_email));
  if not found then
    perform public.hit_rate_limit('order:ip:'||public.client_ip(),30,interval '1 hour');
    perform public.hit_rate_limit('order:email:'||lower(trim(p_email)),5,interval '1 hour');
    perform public.hit_rate_limit('order:global',500,interval '1 hour');
    perform public.hit_rate_limit('design:ip:'||public.client_ip(),8,interval '1 hour');
    if (jsonb_typeof(model->'version')='number' and model->>'version'='1'
      and model->>'kind' in ('crew','crop','hood','ziphood','block','halfzip','shirt','highneck','denim','trousers')
      and model->>'side' in ('front','back') and model->'leg' in ('1'::jsonb,'-1'::jsonb)
      and model->>'hex' ~ '^#[0-9a-fA-F]{6}$' and model->>'panel' ~ '^#[0-9a-fA-F]{6}$'
      and (model->>'scale')::int between 10 and 100 and (model->>'x')::int between -100 and 100
      and (model->>'y')::int between -100 and 100 and octet_length(model::text)<600
      and jsonb_typeof(model->'x')='number' and jsonb_typeof(model->'y')='number'
      and jsonb_typeof(model->'scale')='number') is not true
    then raise exception 'Invalid print settings.'; end if;
    foreach field in array array['art','preview','thumb'] loop
      if coalesce(octet_length(design->>field),0) not between 64 and
        (case field when 'art' then 2800000 when 'preview' then 650000 else 40000 end)
      then raise exception 'Check your artwork and preview sizes.'; end if;
      raw := decode(design->>field,'base64');
      if field='art' then
        if substring(raw from 1 for 16)<>decode('89504e470d0a1a0a0000000d49484452','hex')
          or substring(raw from 17 for 4)>decode('00000960','hex')
          or substring(raw from 21 for 4)>decode('00000960','hex')
          or substring(raw from octet_length(raw)-7)<>decode('49454e44ae426082','hex')
        then raise exception 'Invalid artwork.'; end if;
      elsif substring(raw from 1 for 3)<>decode('ffd8ff','hex')
        or substring(raw from octet_length(raw)-1)<>decode('ffd9','hex')
      then raise exception 'Invalid preview.'; end if;
    end loop;
    select * into product from public.products where id=(item->>'id')::uuid and active for update;
    if not found or product.sold_out or product.stock=0 then raise exception 'This garment is unavailable.'; end if;
    if product.price is distinct from (design->>'price')::int then raise exception 'Price changed. Reload to review the new price.'; end if;
    if jsonb_array_length(product.sizes)>0 then
      if not (product.sizes ? sz) then raise exception 'Choose an available size.'; end if;
    else sz:=''; end if;
    if jsonb_array_length(product.colors)>0 then
      if not exists(select from jsonb_array_elements(product.colors) c where c->>'name'=shade)
      then raise exception 'Choose an available colour.'; end if;
    else shade:=''; end if;
    ship:=public.shipping_fee_for(p_city);
    insert into public.orders(order_number,customer_name,email,phone,address,city,user_id,payment_method,shipping_fee,total)
      values('VZ-'||upper(left(gen_random_uuid()::text,8)),trim(p_name),lower(trim(p_email)),trim(p_phone),
        trim(p_address),trim(p_city),auth.uid(),'cod',ship,(product.price+fee)*units+ship) returning * into receipt;
    insert into public.order_items(order_id,product_id,name,price,color,size,qty,image)
      values(receipt.id,product.id,'Custom print - '||product.name,product.price+fee,shade,sz,units,coalesce(product.images->>0,''));
    insert into public.order_designs(order_id,request_id,settings,art,preview,thumb,print_fee)
      values(receipt.id,request,model,design->>'art',design->>'preview',design->>'thumb',fee);

    perform public.notify_order(receipt.id,'placed');
    perform public.meta_capi_purchase(receipt.id,coalesce(p_tracking,'{}'::jsonb));
    if coalesce(p_tracking->>'sid','')<>'' then
      begin
        insert into public.site_events(session_id,event,value,source,campaign,device,details)
        values(left(p_tracking->>'sid',40),'order_placed',receipt.total,
          nullif(left(lower(p_tracking->>'source'),60),''),nullif(left(p_tracking->>'campaign',100),''),
          case when p_tracking->>'device' in ('mobile','tablet','desktop') then p_tracking->>'device' end,
          jsonb_build_object('order_id',receipt.id,'ad',nullif(left(p_tracking->>'ad',100),''),'route','buy'));
      exception when others then raise warning 'Order analytics unavailable (%)',sqlstate;
      end;
    end if;
  end if;
  return jsonb_build_object('order_number',receipt.order_number,'total',receipt.total,
                            'shipping',receipt.shipping_fee,'payment_method',receipt.payment_method);
end $$;

grant usage on schema order_internal to anon,authenticated;
create function public.place_design_order(
  p_name text,p_email text,p_phone text,p_address text,p_city text,p_items jsonb,
  p_payment text,p_tracking jsonb
) returns jsonb language sql security invoker set search_path='' as $$
  select order_internal.place_design_order(p_name,p_email,p_phone,p_address,p_city,p_items,p_payment,p_tracking)
$$;
revoke all on function order_internal.place_design_order(text,text,text,text,text,jsonb,text,jsonb),
  public.place_design_order(text,text,text,text,text,jsonb,text,jsonb) from public;
grant execute on function order_internal.place_design_order(text,text,text,text,text,jsonb,text,jsonb),
  public.place_design_order(text,text,text,text,text,jsonb,text,jsonb) to anon,authenticated;
