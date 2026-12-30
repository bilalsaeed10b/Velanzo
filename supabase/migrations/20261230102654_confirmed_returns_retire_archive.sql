create or replace function public.manage_order(p_id uuid,p_revision integer,p_action text,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype; ev text; why text:=nullif(btrim(p_reason),'');
begin
 if not public.is_admin() then raise exception 'Admin access required'; end if;
 select * into strict o from public.orders where id=p_id for update;
 if o.revision is distinct from p_revision then raise exception 'Order changed. Refresh before editing.'; end if;
 if p_action in ('cancelled','refused','returned','refund','unpaid') and why is null then raise exception 'A reason is required.'; end if;
 if length(why)>300 then raise exception 'Keep the reason under 300 characters.'; end if;
 if o.delivery_advance then
   if p_action='confirm_delivery_paid' and o.status='pending' and o.shipping_fee=200 then
     p_action:='confirmed';
   elsif p_action='confirmed' or (p_action='paid' and o.confirmed_at is null) then
     raise exception 'Verify receipt of the PKR 200 delivery fee in Admin before confirming.';
   end if;
 end if;
 if p_action='paid' and not o.paid and o.refunded_at is null and o.status in ('pending','confirmed','shipped','delivered') then
    o.paid:=true; o.collected_at:=now(); ev:='PaymentCollected';
 elsif p_action='unpaid' and o.paid then
    o.paid:=false; o.collected_at:=null; ev:='PaymentCorrected';
 elsif p_action='refund' and o.paid and o.status in ('cancelled','returned','refused') then
    o.paid:=false; o.refunded_at:=now(); ev:='OrderRefunded';
 elsif (o.status='pending' and p_action in ('confirmed','cancelled'))
    or (o.status='confirmed' and p_action in ('shipped','returned','cancelled'))
    or (o.status='shipped' and p_action in ('delivered','refused','returned'))
    or (o.status='delivered' and p_action='returned') then
    o.status:=p_action;
    if p_action='confirmed' then o.confirmed_at:=now(); end if;
    if p_action='delivered' then o.delivered_at:=now(); end if;
    ev:='Order'||initcap(p_action);
 else raise exception 'Invalid change. Resolve payment or fulfillment first.'; end if;
 update public.orders set status=o.status,paid=o.paid,refunded_at=o.refunded_at,
    collected_at=o.collected_at,confirmed_at=o.confirmed_at,delivered_at=o.delivered_at,revision=revision+1 where id=p_id;
 insert into order_internal.order_log(order_id,action,reason,actor,event_name) values(p_id,p_action,why,auth.uid(),ev);
end $$;
