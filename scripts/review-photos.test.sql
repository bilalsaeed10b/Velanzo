-- Run on a test catalog with at least one product. No changes are retained.
begin;
do $check$
declare rid uuid; pid uuid; fid uuid; payload bytea := decode('ffd8ff'||repeat('00',100)||'ffd9','hex');
begin
 select id into strict pid from public.products limit 1;
 insert into public.reviews(product_id,author,rating,body) values(pid,'Test',5,'Private test') returning id into rid;
 insert into public.review_photos(review_id,position,jpeg) values(rid,1,payload) returning id into fid;
 update public.reviews set status='published' where id=rid;
 if public.review_photo(fid) is not null or public.product_reviews(pid)::text like '%'||fid||'%' then raise exception 'pending leak'; end if;
 update public.review_photos set status='approved' where id=fid;
 if decode(public.review_photo(fid),'base64') is distinct from payload or public.product_reviews(pid)::text not like '%'||fid||'%' then raise exception 'missing'; end if;
 update public.reviews set status='hidden' where id=rid;
 if public.review_photo(fid) is not null then raise exception 'hidden leak'; end if;
 update public.review_photos set status='rejected' where id=fid;
 update public.reviews set status='published' where id=rid;
 if public.review_photo(fid) is not null then raise exception 'rejected leak'; end if;
end $check$;
set local role authenticated;
do $permissions$ begin
  if exists (select from public.review_photos) then raise exception 'non-admin preview access'; end if;
  if has_column_privilege('authenticated','public.review_photos','jpeg','UPDATE')
    or has_table_privilege('anon','public.review_photos','SELECT')
  then raise exception 'unexpected photo permission'; end if;
end $permissions$;
rollback;
