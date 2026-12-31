-- Store editorial photos independently of product variants and moderated reviews.
alter table public.products add column real_life_images text[] not null default '{}';

-- Return the product gallery alongside reviews in the existing detail request.
-- Rank photo reviews before applying the limit so older photos aren't missed.
create or replace function public.product_reviews(p_product_id uuid, p_limit int default 50)
returns jsonb language sql stable security definer set search_path = '' as $$
  with published as (
    select id, author, rating, body, created_at from public.reviews
    where product_id = p_product_id and status = 'published'
  ), visible as (
    select public.review_display_name(r.author) as author, r.rating, r.body, r.created_at,
      array(select f.id from public.review_photos f
        where f.review_id = r.id and f.status = 'approved' order by f.position) as photos
    from published r
  )
  select jsonb_build_object(
    'real_life_images', coalesce((select real_life_images from public.products
      where id = p_product_id and active), '{}'::text[]),
    'count', (select count(*) from published),
    'average', (select round(avg(rating)::numeric, 1) from published),
    'reviews', coalesce((select jsonb_agg(x) from (
      select * from visible order by (cardinality(photos) > 0) desc, created_at desc
      limit greatest(1, least(coalesce(p_limit, 50), 100))
    ) x), '[]'::jsonb)
  );
$$;
revoke all on function public.product_reviews(uuid,int) from public;
grant execute on function public.product_reviews(uuid,int) to anon, authenticated;
