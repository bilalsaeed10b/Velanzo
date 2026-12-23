-- Guest reviews use the existing moderation queue and JPEG constraints.
create schema if not exists review_internal;
revoke all on schema review_internal from public;
grant usage on schema review_internal to anon, authenticated;

create function review_internal.submit_photo_review(
  p_product_id uuid, p_rating integer, p_photos text[], p_body text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  rid uuid;
  note text := trim(coalesce(p_body,''));
  bucket text := 'review:ip:' || public.client_ip();
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'Choose a rating from 1 to 5 stars.';
  end if;
  if length(note) > 2000 then raise exception 'Please shorten your review.'; end if;
  if coalesce(cardinality(p_photos),0) not between 1 and 3
    or array_ndims(p_photos) <> 1
    or exists (select from unnest(p_photos) s where s is null or octet_length(s) not between 136 and 204800)
  then raise exception 'Add 1 to 3 photos.'; end if;
  if not exists (select from public.products where id=p_product_id and active)
  then raise exception 'This product is unavailable.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(bucket,0));
  perform public.hit_rate_limit(bucket,10,interval '1 hour');
  insert into public.reviews(product_id,author,rating,body,status)
    values (p_product_id,'Anonymous',p_rating,note,'pending') returning id into rid;
  insert into public.review_photos(review_id,position,jpeg,status)
    select rid,n,decode(photo,'base64'),'pending'
    from unnest(p_photos) with ordinality as t(photo,n);
  return 'ok';
exception when check_violation or invalid_parameter_value then
  raise exception 'Invalid photo. Please choose another image.';
end $$;

create function public.submit_photo_review(
  p_product_id uuid, p_rating integer, p_photos text[], p_body text default ''
) returns text language sql security invoker set search_path = '' as $$
  select review_internal.submit_photo_review(p_product_id,p_rating,p_photos,p_body)
$$;
revoke all on function review_internal.submit_photo_review(uuid,int,text[],text),
  public.submit_photo_review(uuid,int,text[],text) from public;
grant execute on function review_internal.submit_photo_review(uuid,int,text[],text),
  public.submit_photo_review(uuid,int,text[],text) to anon, authenticated;

-- Retire the previous public paths, including the text-only submission.
revoke execute on function public.submit_review(text,text,uuid,text,int,text),
  public.submit_review_with_photos(text,text,uuid,text,int,text,text[])
  from public, anon, authenticated;
