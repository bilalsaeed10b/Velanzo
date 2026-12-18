-- Review photos are small, transactionally stored JPEGs. No public bucket or
-- permanent object URLs. Admin lists fetch metadata only.
create table public.review_photos (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.reviews(id) on delete cascade,
  position smallint not null check (position between 1 and 3),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  jpeg bytea not null check (octet_length(jpeg) between 100 and 153600
    and substring(jpeg from 1 for 3) = decode('ffd8ff','hex')
    and substring(jpeg from octet_length(jpeg)-1) = decode('ffd9','hex')),
  unique(review_id, position)
);
alter table public.review_photos enable row level security;
revoke all on public.review_photos from public, anon, authenticated;
grant select, update(status) on public.review_photos to authenticated;
create policy "Admin photo previews" on public.review_photos for select to authenticated
  using ((select public.is_admin()));
create policy "Admin photo decisions" on public.review_photos for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create function public.submit_review_with_photos(
  p_order_number text, p_contact text, p_product_id uuid, p_name text,
  p_rating int, p_body text, p_photos text[]
) returns text language plpgsql security definer set search_path = '' as $$
declare
  rid uuid;
begin
  if coalesce(cardinality(p_photos),0) not between 1 and 3
     or exists (select from unnest(p_photos) s where s is null or octet_length(s)>204800)
  then raise exception 'Choose up to three smaller photos.'; end if;
  -- Reuse the verified-order, delivered, product, rate and duplicate checks.
  perform public.submit_review(p_order_number,p_contact,p_product_id,p_name,p_rating,p_body);
  select r.id into rid from public.reviews r join public.orders o on r.order_id=o.id
   where o.order_number=upper(trim(p_order_number)) and r.product_id=p_product_id
     and nullif(trim(p_contact),'') is not null
     and (lower(nullif(trim(o.email),''))=lower(trim(p_contact)) or
       (length(regexp_replace(p_contact,'\D','','g')) >= 10 and
        right(regexp_replace(o.phone,'\D','','g'),10)=right(regexp_replace(p_contact,'\D','','g'),10)));
  if rid is null then raise exception 'Check the phone or email used at checkout.'; end if;
  insert into public.review_photos(review_id,position,jpeg)
    select rid, n, decode(photo,'base64') from unnest(p_photos) with ordinality as t(photo,n);
  return 'ok';
end $$;
revoke all on function public.submit_review_with_photos(text,text,uuid,text,int,text,text[]) from public;
grant execute on function public.submit_review_with_photos(text,text,uuid,text,int,text,text[]) to anon, authenticated;

create function public.review_photo(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select replace(encode(f.jpeg,'base64'),chr(10),'')
    from public.review_photos f join public.reviews r on r.id=f.review_id
   where f.id=p_id and f.status='approved' and r.status='published'
$$;
revoke all on function public.review_photo(uuid) from public;
grant execute on function public.review_photo(uuid) to anon, authenticated;

create or replace function public.product_reviews(p_product_id uuid, p_limit int default 50) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'count', (select count(*) from public.reviews where product_id=p_product_id and status='published'),
    'average', (select round(avg(rating)::numeric,1) from public.reviews where product_id=p_product_id and status='published'),
    'reviews', coalesce((select jsonb_agg(x) from (
      select public.review_display_name(author) as author, rating, body, created_at,
        array(select f.id from public.review_photos f where f.review_id=r.id
              and f.status='approved' order by f.position) as photos
        from public.reviews r where product_id=p_product_id and status='published'
        order by created_at desc limit greatest(1,least(coalesce(p_limit,50),100))) x),'[]'::jsonb))
$$;
