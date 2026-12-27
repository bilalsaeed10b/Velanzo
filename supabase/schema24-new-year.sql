-- New Year 2027. Order prices are whole PKR. Round the saving once per order.
alter table public.orders add column new_year_discount integer not null default 0
  check (new_year_discount >= 0);

create function order_internal.new_year_saving(amount bigint, units bigint, at_time timestamptz)
returns integer language sql immutable strict set search_path = '' as $$
  select case when units >= 2 and at_time >= timestamptz '2026-12-27 17:17:00+05'
    and at_time < timestamptz '2027-01-03 17:17:00+05'
    then round(amount::numeric / 4)::integer else 0 end
$$;
revoke all on function order_internal.new_year_saving(bigint,bigint,timestamptz) from public, anon, authenticated;

-- Preserve the existing checkout validation, payment, inventory and notification logic.
-- Abort the migration if a production function no longer matches the expected revision.
do $migration$
declare
  f text;
  change record;
begin
  for change in select * from (values
    ('public.place_order(text,text,text,text,text,jsonb,text,jsonb)',
      'v_subtotal integer := 0;', 'v_subtotal integer := 0; sale_saving integer := 0;'),
    ('public.place_order(text,text,text,text,text,jsonb,text,jsonb)',
      'update orders set total = v_subtotal + v_shipping where id = v_order_id;',
      $code$sale_saving := order_internal.new_year_saving(v_subtotal,
        (select sum(qty) from public.order_items where order_id = v_order_id), statement_timestamp());
      if (p_tracking->>'sale_saving')::integer > sale_saving then
        raise exception 'The offer changed. Please review your total before placing the order.';
      end if;
      v_subtotal := v_subtotal - sale_saving;
      update orders set new_year_discount = sale_saving, total = v_subtotal + v_shipping where id = v_order_id;$code$),
    ('public.place_order(text,text,text,text,text,jsonb,text,jsonb)',
      $code$'shipping', v_shipping, 'payment_method'$code$,
      $code$'discount', sale_saving, 'shipping', v_shipping, 'payment_method'$code$),
    ('order_internal.add_message_order(uuid,jsonb,jsonb)',
      'subtotal bigint := 0;', 'subtotal bigint := 0; sale_saving integer;'),
    ('order_internal.add_message_order(uuid,jsonb,jsonb)',
      'update public.orders set total=subtotal+shipping where id=p_id;',
      $code$sale_saving := order_internal.new_year_saving(subtotal,
        (select sum(qty) from public.order_items where order_id=p_id), statement_timestamp());
      if (p_customer->>'sale_saving')::integer > sale_saving then raise exception 'Sale changed. Check the total.'; end if;
      update public.orders set new_year_discount=sale_saving,total=subtotal-sale_saving+shipping where id=p_id;$code$),
    ('order_internal.place_design_order(text,text,text,text,text,jsonb,text,jsonb)',
      'receipt public.orders%rowtype;', 'receipt public.orders%rowtype; sale_saving integer;'),
    ('order_internal.place_design_order(text,text,text,text,text,jsonb,text,jsonb)',
      'ship:=public.shipping_fee_for(p_city);',
      $code$ship:=public.shipping_fee_for(p_city);
      sale_saving:=order_internal.new_year_saving((product.price+fee)*units,units,statement_timestamp());
      if (p_tracking->>'sale_saving')::integer > sale_saving then raise exception 'Sale changed. Review your total.'; end if;$code$),
    ('order_internal.place_design_order(text,text,text,text,text,jsonb,text,jsonb)',
      'payment_method,shipping_fee,total)', 'payment_method,shipping_fee,new_year_discount,total)'),
    ('order_internal.place_design_order(text,text,text,text,text,jsonb,text,jsonb)',
      'ship,(product.price+fee)*units+ship)', 'ship,sale_saving,(product.price+fee)*units-sale_saving+ship)'),
    ('order_internal.place_design_order(text,text,text,text,text,jsonb,text,jsonb)',
      $code$'total',receipt.total,$code$, $code$'total',receipt.total,'discount',receipt.new_year_discount,$code$),
    ('public.track_order(text,text)', $code$'total', v_order.total,$code$,
      $code$'total', v_order.total, 'discount', v_order.new_year_discount,$code$),
    ('public.notify_order(uuid,text)', $code$|| '<tr><td>Shipping</td>$code$,
      $code$|| case when o.new_year_discount > 0 then '<tr><td>New Year sale (25% off)</td><td align="right">-PKR ' || o.new_year_discount || '</td></tr>' else '' end
      || '<tr><td>Shipping</td>$code$)
  ) as edits(signature,old_text,new_text)
  loop
    f := pg_get_functiondef(change.signature::regprocedure);
    if strpos(f,change.old_text)=0 then raise exception 'Unexpected function body for %',change.signature; end if;
    execute replace(f,change.old_text,change.new_text);
  end loop;
end
$migration$;
