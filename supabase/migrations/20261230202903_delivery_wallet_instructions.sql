-- Configure the receiving wallet separately, outside source control.
create table order_internal.delivery_wallet (
 singleton boolean primary key default true check(singleton),
 title text not null check(length(trim(title)) between 1 and 80),
 mobile text not null check(mobile ~ '^03[0-9]{9}$')
);
revoke all on order_internal.delivery_wallet from public,anon,authenticated;
alter table order_internal.delivery_wallet enable row level security;

-- Keep the existing email/order match, throttling and receipt fields.
do $migration$
declare def text; anchor text;
begin
 def:=pg_get_functiondef('public.track_order(text,text)'::regprocedure);
 anchor:=$src$'shipping', v_order.shipping_fee,$src$;
 if strpos(def,anchor)=0 then raise exception 'Unexpected tracking function'; end if;
 execute replace(def,anchor,anchor || $add$
'delivery_wallet', case when v_order.delivery_advance and v_order.status='pending'
 and not v_order.paid and v_order.confirmed_at is null and v_order.refunded_at is null
 and v_order.payment_method='cod' and v_order.shipping_fee=200 and v_order.message_channel is null
 then (select jsonb_build_object('title',title,'mobile',mobile) from order_internal.delivery_wallet where singleton)
 end,$add$);

 def:=pg_get_functiondef('public.notify_order(uuid,text)'::regprocedure);
 anchor:=$src$|| '<p>You can track it anytime on our website (Track Your Order) with your order number and email.</p>'$src$;
 if strpos(def,anchor)=0 then raise exception 'Unexpected email template'; end if;
 execute replace(def,anchor,$add$|| case when p_event='placed' and o.delivery_advance and not o.paid
 and o.status='pending' and o.shipping_fee=200 and o.payment_method='cod' and o.message_channel is null
 then '<p>Pay the PKR 200 delivery fee via JazzCash to confirm your order. Pay PKR '
 || to_char(o.total-o.shipping_fee,'FM999,999,999') || ' in cash at delivery.</p>'
 || '<p><a href="https://velanzoclothing.com/track.html?o=' || h(o.order_number)
 || '">View JazzCash instructions</a> using your checkout email. If you already paid, please wait for confirmation and do not pay again.</p>'
 else '<p>Track your order on our website with your order number and email.</p>' end$add$);
end $migration$;
