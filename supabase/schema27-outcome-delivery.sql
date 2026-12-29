-- Delivery requires a dedicated Vault token and explicit administrator activation.
create extension if not exists pg_cron;
create function public.set_outcome_delivery(p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Admin access required'; end if;
 perform pg_advisory_xact_lock(51984002);
 if p_enabled then
    if not exists(select from vault.decrypted_secrets where name='velanzo_meta_outcomes_token'
             and length(trim(decrypted_secret))>20)
      then raise exception 'First save the Velanzo dataset access token in Supabase Vault as velanzo_meta_outcomes_token.'; end if;
    insert into order_internal.meta_start(id) values(true) on conflict do nothing;
    perform cron.schedule('velanzo-order-outcomes','*/5 * * * *','select order_internal.send_outcomes()');
 else
    if exists(select from cron.job where jobname='velanzo-order-outcomes') then
       perform cron.unschedule('velanzo-order-outcomes');
    end if;
    delete from order_internal.meta_start where id;
 end if;
end $$;
revoke all on function public.set_outcome_delivery(boolean) from public,anon;
grant execute on function public.set_outcome_delivery(boolean) to authenticated;
notify pgrst,'reload schema';
