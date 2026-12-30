set local lock_timeout='3s';
-- Old orders retain their original prices and confirmation workflow.
alter table public.orders add column delivery_advance boolean not null default false;
alter table public.orders alter column delivery_advance set default true;

create or replace function public.shipping_fee_for(p_city text) returns integer
language sql immutable as $$ select 200; $$;

-- Preserve current permissions, audit history and downstream integrations.
do $migration$
declare d text; patch record;
begin
 for patch in select * from (values
 ('order_internal.add_message_order(uuid,jsonb,jsonb)', $old$shipping int := (p_customer->>'shipping')::int;$old$,
 $new$shipping int := public.shipping_fee_for(p_customer->>'city');$new$),
 ('public.manage_order(uuid,integer,text,text)', $old$if p_action='archive' and o.status$old$,
 $new$if o.delivery_advance then
   if p_action='confirm_delivery_paid' and o.status='pending' and o.shipping_fee=200 then
     p_action:='confirmed';
   elsif p_action='confirmed' or (p_action='paid' and o.confirmed_at is null) then
     raise exception 'Verify receipt of the PKR 200 delivery fee in Admin before confirming.';
   end if;
 end if;
 if p_action='archive' and o.status$new$),
 ('public.notify_order(uuid,text)', $old$'Your Velanzo order ' || o.order_number || ' is confirmed'$old$,
 $new$'Velanzo received your order ' || o.order_number$new$),
 ('public.notify_order(uuid,text)', $old$'. You''ll pay when it arrives.'$old$,
 $new$'. Your order is pending confirmation. For help, WhatsApp Velanzo at +92 314 1385681.'$new$)
 ) as changes(fn,src,dst)
 loop
   d:=pg_get_functiondef(patch.fn::regprocedure);
   if strpos(d,patch.src)=0 then raise exception 'Unexpected definition for %',patch.fn; end if;
   execute replace(d,patch.src,patch.dst);
 end loop;
end $migration$;
