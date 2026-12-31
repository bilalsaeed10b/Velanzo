-- Preserve private wallet configuration. Do not expose it via order tracking or email.
set local lock_timeout='3s';
create table order_internal.whatsapp_payment_opt_in (
 order_id uuid primary key references public.orders(id),
 opted_in_at timestamptz not null default now()
);
revoke all on order_internal.whatsapp_payment_opt_in from public,anon,authenticated;
alter table order_internal.whatsapp_payment_opt_in enable row level security;

do $migration$
declare def text; patch record;
begin
 for patch in select * from (values
 ('public.track_order(text,text)', $src$
'delivery_wallet', case when v_order.delivery_advance and v_order.status='pending'
 and not v_order.paid and v_order.confirmed_at is null and v_order.refunded_at is null
 and v_order.payment_method='cod' and v_order.shipping_fee=200 and v_order.message_channel is null
 then (select jsonb_build_object('title',title,'mobile',mobile) from order_internal.delivery_wallet where singleton)
 end,$src$, ''),
 ('public.notify_order(uuid,text)', $src$|| case when p_event='placed' and o.delivery_advance and not o.paid
 and o.status='pending' and o.shipping_fee=200 and o.payment_method='cod' and o.message_channel is null
 then '<p>Pay the PKR 200 delivery fee via JazzCash to confirm your order. Pay PKR '
 || to_char(o.total-o.shipping_fee,'FM999,999,999') || ' in cash at delivery.</p>'
 || '<p><a href="https://velanzoclothing.com/track.html?o=' || h(o.order_number)
 || '">View JazzCash instructions</a> using your checkout email. If you already paid, please wait for confirmation and do not pay again.</p>'
 else '<p>Track your order on our website with your order number and email.</p>' end$src$,
 $dst$|| '<p>You can track it anytime on our website (Track Your Order) with your order number and email.</p>'$dst$),
 ('public.place_order(text,text,text,text,text,jsonb,text,jsonb)',
 $src$if v_method = 'cod' then perform notify_order(v_order_id, 'placed');$src$,
 $dst$if v_method='cod' and p_tracking->'whatsapp_payment'='true'::jsonb then
   insert into order_internal.whatsapp_payment_opt_in(order_id) values(v_order_id) on conflict do nothing;
 end if;
 if v_method = 'cod' then perform notify_order(v_order_id, 'placed');$dst$),
 ('order_internal.place_design_order(text,text,text,text,text,jsonb,text,jsonb)',
 $src$perform public.notify_order(receipt.id,'placed');$src$,
 $dst$if p_tracking->'whatsapp_payment'='true'::jsonb then
      insert into order_internal.whatsapp_payment_opt_in(order_id) values(receipt.id) on conflict do nothing;
    end if;
    perform public.notify_order(receipt.id,'placed');$dst$)
 ) as fixes(fn,src,dst)
 loop
   def:=pg_get_functiondef(patch.fn::regprocedure);
   if strpos(def,patch.src)=0 then raise exception 'Unexpected definition for %',patch.fn; end if;
   execute replace(def,patch.src,patch.dst);
 end loop;
end $migration$;
