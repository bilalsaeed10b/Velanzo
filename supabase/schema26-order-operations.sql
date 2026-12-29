-- Existing order rows and inventory are preserved. Run once via migration.
set local lock_timeout='3s';
alter table public.orders drop constraint orders_status_check,
 add constraint orders_status_check check(status in ('pending','confirmed','shipped','delivered','cancelled','refused','returned')),
 add column collected_at timestamptz,
 add column refunded_at timestamptz,
 add column archived_at timestamptz,
 add column confirmed_at timestamptz,
 add column delivered_at timestamptz,
 add column revision integer not null default 0;

-- Keep private notes, ad attribution and internal IDs off customer-readable orders.
create table order_internal.order_log(
 id bigint generated always as identity primary key, order_id uuid not null references public.orders(id),
 happened timestamptz not null default now(), action text not null, reason text, actor uuid,
 event_name text, request_id bigint, attempts int not null default 0, tried_at timestamptz, sent_at timestamptz
);
create index order_log_by_order on order_internal.order_log(order_id,happened);
create table order_internal.origin(
 order_id uuid primary key references public.orders(id), campaign text, ad text, source text, route text, excluded boolean default false
);
revoke all on order_internal.order_log,order_internal.origin from public,anon,authenticated;
alter table order_internal.order_log enable row level security;
alter table order_internal.origin enable row level security;
insert into order_internal.order_log(order_id, action)
 select id,'Existing record · '||status||case when paid then ' · paid' else ' · unpaid' end from public.orders;
insert into order_internal.origin(order_id,campaign,ad,source,route)
 select o.id,e.campaign,e.details->>'ad',e.source,e.details->>'route'
 from public.orders o join public.site_events e on e.details->>'order_id'=o.id::text
 where e.event='order_placed' on conflict do nothing;

create function order_internal.on_order_insert() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into order_internal.order_log(order_id,action,actor,event_name)
 values(new.id,'Placed',auth.uid(),case when new.message_channel is not null then 'MessagingOrderPlaced' end);
 return new;
end $$;
create trigger order_open after insert on public.orders for each row execute function order_internal.on_order_insert();

-- Admin writes are serialized and use optimistic concurrency. No direct browser deletion.
revoke update,delete on public.orders from authenticated,anon;
create function public.manage_order(p_id uuid,p_revision integer,p_action text,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype; ev text; why text:=nullif(btrim(p_reason),'');
begin
 if not public.is_admin() then raise exception 'Admin access required'; end if;
 select * into strict o from public.orders where id=p_id for update;
 if o.revision is distinct from p_revision then raise exception 'Order changed. Refresh before editing.'; end if;
 if o.archived_at is not null and p_action<>'restore' then raise exception 'Restore this order first.'; end if;
 if p_action in ('cancelled','refused','returned','refund','unpaid','archive') and why is null then raise exception 'A reason is required.'; end if;
 if length(why)>300 then raise exception 'Keep the reason under 300 characters.'; end if;
 if p_action='archive' and o.status in ('delivered','cancelled','returned','refused')
    and (o.paid=(o.status='delivered')) then o.archived_at:=now();
 elsif p_action='restore' and o.archived_at is not null then o.archived_at:=null;
 elsif p_action='paid' and not o.paid and o.refunded_at is null and o.status in ('pending','confirmed','shipped','delivered') then
    o.paid:=true; o.collected_at:=now(); ev:='PaymentCollected';
 elsif p_action='unpaid' and o.paid then
    o.paid:=false; o.collected_at:=null; ev:='PaymentCorrected';
 elsif p_action='refund' and o.paid and o.status in ('cancelled','returned','refused') then
    o.paid:=false; o.refunded_at:=now(); ev:='OrderRefunded';
 elsif (o.status='pending' and p_action in ('confirmed','cancelled'))
    or (o.status='confirmed' and p_action in ('shipped','cancelled'))
    or (o.status='shipped' and p_action in ('delivered','refused','returned'))
    or (o.status='delivered' and p_action='returned') then
    o.status:=p_action;
    if p_action='confirmed' then o.confirmed_at:=now(); end if;
    if p_action='delivered' then o.delivered_at:=now(); end if;
    ev:='Order'||initcap(p_action);
 else raise exception 'Invalid change. Resolve payment or fulfillment first.'; end if;
 update public.orders set status=o.status,paid=o.paid,archived_at=o.archived_at,refunded_at=o.refunded_at,
    collected_at=o.collected_at,confirmed_at=o.confirmed_at,delivered_at=o.delivered_at,revision=revision+1 where id=p_id;
 insert into order_internal.order_log(order_id,action,reason,actor,event_name) values(p_id,p_action,why,auth.uid(),ev);
end $$;
revoke all on function public.manage_order from public,anon;
grant execute on function public.manage_order to authenticated;

-- A message order can optionally be matched to an ad. Keep the existing request-id retry protection.
create or replace function public.add_message_order(p_id uuid,p_customer jsonb,p_items jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare result text;
begin
 if not public.is_admin() then raise exception 'Admin access required'; end if;
 result:=order_internal.add_message_order(p_id,p_customer,p_items);
 insert into order_internal.origin(order_id,campaign,ad,source,route)
 values(p_id,nullif(left(trim(p_customer->>'campaign'),100),''),nullif(left(trim(p_customer->>'ad'),100),''),p_customer->>'channel','message')
 on conflict do nothing;
 return result;
end $$;

-- Persist attribution independently of analytics sessions. Keep the original Purchase sender gated.
alter function public.meta_capi_purchase(uuid,jsonb) rename to send_configured_purchase;
revoke all on function public.send_configured_purchase(uuid,jsonb) from public,anon,authenticated;
create function public.meta_capi_purchase(p_order_id uuid,p_tracking jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare skip_event boolean:=coalesce(p_tracking->>'exclude_meta','')='true';
begin
 insert into order_internal.origin(order_id,campaign,ad,source,route,excluded)
 values(p_order_id,nullif(left(p_tracking->>'campaign',100),''),nullif(left(p_tracking->>'ad',100),''),
 nullif(left(p_tracking->>'source',60),''),case when p_tracking->>'route' in ('buy','bag') then p_tracking->>'route' end,skip_event)
 on conflict do nothing;
 if not skip_event then perform public.send_configured_purchase(p_order_id,p_tracking); end if;
exception when others then raise warning 'Order attribution unavailable (%)',sqlstate;
end $$;
revoke all on function public.meta_capi_purchase(uuid,jsonb) from public,anon,authenticated;

create function public.order_context(p_ids uuid[]) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Admin access required'; end if;
 return (select jsonb_object_agg(o.id,jsonb_build_object('campaign',a.campaign,'ad',a.ad,'source',a.source,'route',a.route,
 'history',(select jsonb_agg(jsonb_build_object('at',l.happened,'action',l.action,'reason',l.reason) order by l.id desc)
 from order_internal.order_log l where l.order_id=o.id)))
 from public.orders o left join order_internal.origin a on a.order_id=o.id where o.id=any(p_ids));
end $$;
revoke all on function public.order_context from public,anon;
grant execute on function public.order_context to authenticated;

create table public.campaign_costs (
 period_start date not null, period_end date not null, channel text not null, campaign text not null,
 spend numeric(14,2) not null check(spend>=0), costs numeric(14,2) not null check(costs>=0),
 conversations integer check(conversations>=0), primary key(period_start,period_end,channel,campaign)
);
alter table public.campaign_costs enable row level security;
revoke all on public.campaign_costs from public,anon,authenticated;
grant select,insert,update on public.campaign_costs to authenticated;
create policy admin_costs on public.campaign_costs for all to authenticated using(public.is_admin()) with check(public.is_admin());

-- Replayed batches are harmless. Older storefronts without IDs continue to work.
alter table public.site_events add column client_event_id uuid;
create unique index site_events_client_event on public.site_events(client_event_id) where client_event_id is not null;
create or replace function public.log_events(p_events jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if jsonb_typeof(p_events) is distinct from 'array' then return; end if;
  perform hit_rate_limit('events:ip:' || client_ip(), 240, interval '1 minute');
  insert into site_events (session_id, event, path, product_id, value, source, campaign, device, country, client_event_id, details)
  select left(e->>'sid',40), e->>'event', left(e->>'path',200),
    case when pg_input_is_valid(e->>'product_id','uuid') then (e->>'product_id')::uuid end,
    case when e->>'value' ~ '^[0-9]{1,9}$' then (e->>'value')::int end,
    nullif(left(lower(e->>'source'),60),''), nullif(left(e->>'campaign',100),''),
    case when e->>'device' in ('mobile','tablet','desktop') then e->>'device' end,
    case when e->>'country' ~ '^[A-Z]{2}$' then e->>'country' end,
    case when pg_input_is_valid(e->>'eid','uuid') then (e->>'eid')::uuid end,
    jsonb_strip_nulls(jsonb_build_object(
      'color',left(e->>'color',60), 'size',left(e->>'size',30),
      'route',case when e->>'route' in ('buy','bag') then e->>'route' end,
      'ad',nullif(left(e->>'ad',100),'')
    ))
  from (select value as e from jsonb_array_elements(p_events) limit 20) x
  where coalesce(e->>'sid','') <> '' and e->>'event' in
    ('page_view','product_view','add_to_cart','begin_checkout','purchase','quote_request','contact',
     'select_color','select_size','buy_now','checkout_contact','checkout_delivery','checkout_submit','checkout_error','analytics_retry')
  on conflict do nothing;
  -- Retain the existing analytics expiry policy.
  if random() < 0.002 then
    delete from site_events where created_at < now() - interval '400 days';
  end if;
end $fn$;

-- Only custom lifecycle events. No second website Purchase feed.
-- The token is read exclusively from Vault, and only events after activation are eligible.
create table order_internal.meta_start (id boolean primary key default true check(id), started_at timestamptz not null default now());
alter table order_internal.meta_start enable row level security;
revoke all on order_internal.meta_start from public,anon,authenticated;
create function order_internal.send_outcomes() returns void
language plpgsql security definer set search_path='' as $$
declare token text; r record; req bigint; started timestamptz; payload jsonb;
begin
 if not pg_try_advisory_xact_lock(51984002) then return; end if;
 select started_at into started from order_internal.meta_start where id;
 if started is null then return; end if;
 select decrypted_secret into token from vault.decrypted_secrets where name='velanzo_meta_outcomes_token';
 if coalesce(token,'')='' then return; end if;
 update order_internal.order_log l set sent_at=now()
 from net._http_response n where l.request_id=n.id and l.sent_at is null
 and n.status_code between 200 and 299 and n.content ~ '"events_received"[[:space:]]*:[[:space:]]*1[},]';
 for r in select l.id,l.event_name,l.happened,o.order_number,o.total,o.phone,o.email,o.message_channel
   from order_internal.order_log l join public.orders o on o.id=l.order_id
   left join order_internal.origin a on a.order_id=o.id
   where l.event_name is not null and l.sent_at is null and not coalesce(a.excluded,false)
   and l.happened>=started and l.happened>now()-interval '6 days'
   and l.attempts<6 and (l.tried_at is null or l.tried_at<now()-interval '10 minutes'*l.attempts)
   order by l.id limit 30
 loop
   payload:=jsonb_build_object('event_name',r.event_name,'event_id','vz-outcome-'||r.id,
    'event_time',floor(extract(epoch from r.happened))::bigint,'action_source','system_generated',
    'user_data',jsonb_strip_nulls(jsonb_build_object('ph',public.sha256_hex(public.pk_phone_digits(r.phone)),
     'em',case when nullif(trim(r.email),'') is not null then public.sha256_hex(lower(trim(r.email))) end)),
    'custom_data',jsonb_build_object('order_id',r.order_number,'currency','PKR','value',r.total,
       'channel',coalesce(r.message_channel,'Website')));
   select net.http_post(url:='https://graph.facebook.com/v25.0/1481007437569774/events',
     headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),
     body:=jsonb_build_object('data',jsonb_build_array(payload))) into req;
   update order_internal.order_log set request_id=req,attempts=attempts+1,tried_at=now() where id=r.id;
 end loop;
end $$;
revoke all on function order_internal.send_outcomes() from public,anon,authenticated;
create function public.store_health(p_days integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare since_at timestamptz; started timestamptz;
begin
 if not public.is_admin() then raise exception 'Admin access required'; end if;
 since_at:=((now() at time zone 'Asia/Karachi')::date - (least(400,greatest(1,p_days))-1))::timestamp at time zone 'Asia/Karachi';
 select started_at into started from order_internal.meta_start where id;
 return jsonb_build_object(
 'cart_events',(select count(*) from public.site_events where event='add_to_cart' and created_at>=since_at),
 'buys',(select count(distinct session_id) from public.site_events where event='buy_now' and created_at>=since_at),
 'retries',(select count(*) from public.site_events where event='analytics_retry' and created_at>=since_at),
 'meta_enabled',started is not null and exists(select from vault.secrets where name='velanzo_meta_outcomes_token'),
 'sent',(select count(*) from order_internal.order_log where sent_at>=since_at),
 'waiting',(select count(*) from order_internal.order_log l left join order_internal.origin a on l.order_id=a.order_id
   where l.event_name is not null and not coalesce(a.excluded,false) and l.happened>=started and l.sent_at is null));
end $$;
revoke all on function public.store_health from public,anon;
grant execute on function public.store_health to authenticated;
create table public.meta_daily(
 campaign_id text not null, campaign text not null, day date not null, channel text not null,
 spend numeric(14,2) not null, landings integer, purchases integer, clicks integer, chats integer,
 captured_at timestamptz not null default now(), primary key(campaign_id,day)
);
alter table public.meta_daily enable row level security;
revoke all on public.meta_daily from public,anon,authenticated;
grant select on public.meta_daily to authenticated;
create policy admin_meta_daily on public.meta_daily for select to authenticated using(public.is_admin());
notify pgrst,'reload schema';
