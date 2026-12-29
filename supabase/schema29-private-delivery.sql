-- Send only in the gated background worker. No tokens in pg_net's request table.
create extension if not exists http with schema extensions;
do $$
declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_depend d on d.objid=p.oid and d.classid='pg_proc'::regclass
 join pg_extension x on d.refobjid=x.oid and d.refclassid='pg_extension'::regclass
 where x.extname='http' and d.deptype='e'
 loop
   execute format('revoke execute on function %s from public, anon, authenticated',f);
 end loop;
end $$;
create or replace function order_internal.send_outcomes() returns void
language plpgsql security definer set search_path='' as $$
declare token text; r record; result extensions.http_response; ok boolean; started timestamptz; payload jsonb;
begin
 if not pg_try_advisory_xact_lock(51984002) then return; end if;
 select started_at into started from order_internal.meta_start where id;
 if started is null then return; end if;
 select decrypted_secret into token from vault.decrypted_secrets where name='velanzo_meta_outcomes_token';
 if coalesce(token,'')='' then return; end if;
 for r in select l.id,l.event_name,l.happened,o.order_number,o.total,o.phone,o.email,o.message_channel
   from order_internal.order_log l join public.orders o on o.id=l.order_id
   left join order_internal.origin a on a.order_id=o.id
   where l.event_name is not null and l.sent_at is null and not coalesce(a.excluded,false)
   and l.happened>=started and l.happened>now()-interval '6 days'
   and l.attempts<6 and (l.tried_at is null or l.tried_at<now()-interval '10 minutes'*l.attempts)
   order by l.id limit 12
 loop
   payload:=jsonb_build_object('event_name',r.event_name,'event_id','vz-outcome-'||r.id,
    'event_time',floor(extract(epoch from r.happened))::bigint,'action_source','system_generated',
    'user_data',jsonb_strip_nulls(jsonb_build_object('ph',public.sha256_hex(public.pk_phone_digits(r.phone)),
     'em',case when nullif(trim(r.email),'') is not null then public.sha256_hex(lower(trim(r.email))) end)),
    'custom_data',jsonb_build_object('order_id',r.order_number,'currency','PKR','value',r.total,
       'channel',coalesce(r.message_channel,'Website')));
   ok:=false;
   begin
     select * into result from extensions.http(('POST','https://graph.facebook.com/v25.0/1481007437569774/events',
       array[extensions.http_header('Authorization','Bearer '||token)],'application/json',
       jsonb_build_object('data',jsonb_build_array(payload))::text)::extensions.http_request);
     ok:=result.status between 200 and 299 and (result.content::jsonb->>'events_received')::int=1;
   exception when others then ok:=false;
   end;
   update order_internal.order_log set attempts=attempts+1,tried_at=now(),
     sent_at=case when ok then now() end where id=r.id;
 end loop;
end $$;
