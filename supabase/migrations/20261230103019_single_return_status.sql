set local lock_timeout='3s';
alter table public.orders drop constraint orders_status_check,
 add constraint orders_status_check check (status in ('pending','confirmed','shipped','delivered','cancelled','returned'));

-- Keep existing payment checks, admin permissions and history intact.
do $migration$
declare definition text;
begin
 definition := pg_get_functiondef('public.manage_order(uuid,integer,text,text)'::regprocedure);
 definition := replace(definition, $part$,'refused'$part$, '');
 if definition ilike '%refused%' then raise exception 'Unexpected order definition'; end if;
 execute definition;
end $migration$;
