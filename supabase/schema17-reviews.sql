-- ============================================================
-- Velanzo - Migration 17: verified product reviews.
--   * Only real buyers can review: order number + the phone or email
--     used at checkout, and the order must be marked Delivered.
--   * One review per product per order.
--   * New reviews wait in Admin -> Reviews until published.
--   * Shoppers only ever see first name + last initial, rating, text, date.
-- Run ONCE in Supabase SQL Editor (after migration 16).
-- ============================================================

create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  order_id uuid references orders(id) on delete set null,
  author text not null,
  rating int not null check (rating between 1 and 5),
  body text not null default '',
  status text not null default 'pending' check (status in ('pending', 'published', 'hidden')),
  created_at timestamptz not null default now(),
  unique (order_id, product_id)
);
create index if not exists reviews_product on reviews (product_id, status, created_at desc);
alter table reviews enable row level security;
revoke all on reviews from anon;
grant select, update, delete on reviews to authenticated;
drop policy if exists "rev read" on reviews;
drop policy if exists "rev update" on reviews;
drop policy if exists "rev delete" on reviews;
create policy "rev read"   on reviews for select to authenticated using (is_admin());
create policy "rev update" on reviews for update to authenticated using (is_admin()) with check (is_admin());
create policy "rev delete" on reviews for delete to authenticated using (is_admin());

-- "Ali Khan" -> "Ali K."
create or replace function review_display_name(t text) returns text
language sql immutable as $$
  select case
    when array_length(w, 1) is null then 'Customer'
    when array_length(w, 1) = 1 then initcap(w[1])
    else initcap(w[1]) || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.'
  end
  from (select regexp_split_to_array(trim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g')), ' ') as w) x

$$;

-- Public: submit a review for a product in a delivered order.
create or replace function submit_review(
  p_order_number text, p_contact text, p_product_id uuid,
  p_name text, p_rating int, p_body text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_order orders%rowtype;
  v_contact text := lower(trim(coalesce(p_contact, '')));
  v_digits text := right(regexp_replace(coalesce(p_contact, ''), '\D', '', 'g'), 10);
begin
  perform hit_rate_limit('review:ip:' || client_ip(), 10, interval '1 hour');

  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Please choose a star rating.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Please enter your name.'; end if;
  if length(trim(coalesce(p_body, ''))) < 10 then raise exception 'Please write at least a sentence about the product.'; end if;

  select * into v_order from orders where order_number = upper(trim(coalesce(p_order_number, '')));
  if not found
     or not (lower(v_order.email) = v_contact
             or (length(v_digits) = 10 and right(regexp_replace(coalesce(v_order.phone, ''), '\D', '', 'g'), 10) = v_digits)) then
    raise exception 'We could not find that order. Check the order number and the phone or email you used at checkout.';
  end if;
  if v_order.status <> 'delivered' then
    raise exception 'You can review once your order has been delivered.';
  end if;
  if not exists (select 1 from order_items where order_id = v_order.id and product_id = p_product_id) then
    raise exception 'This product is not in that order.';
  end if;
  if exists (select 1 from reviews where order_id = v_order.id and product_id = p_product_id) then
    raise exception 'You have already reviewed this product for this order. Thank you!';
  end if;

  insert into reviews (product_id, order_id, author, rating, body)
  values (p_product_id, v_order.id, left(trim(p_name), 60), p_rating, left(trim(p_body), 2000));
  return 'ok';
end $$;
revoke all on function submit_review(text, text, uuid, text, int, text) from public;
grant execute on function submit_review(text, text, uuid, text, int, text) to anon, authenticated;

-- Public: published reviews + average for one product.
create or replace function product_reviews(p_product_id uuid, p_limit int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'count', (select count(*) from reviews where product_id = p_product_id and status = 'published'),
    'average', (select round(avg(rating)::numeric, 1) from reviews where product_id = p_product_id and status = 'published'),
    'reviews', coalesce((select jsonb_agg(x) from (
        select review_display_name(author) as author, rating, body, created_at
          from reviews where product_id = p_product_id and status = 'published'
         order by created_at desc limit greatest(1, least(coalesce(p_limit, 50), 100))) x), '[]'::jsonb))
$$;
revoke all on function product_reviews(uuid, int) from public;
grant execute on function product_reviews(uuid, int) to anon, authenticated;

-- Public: rating summary for every product (product cards, sitemap build).
create or replace function review_summary() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(product_id, jsonb_build_object('count', n, 'average', a)), '{}'::jsonb)
    from (select product_id, count(*) as n, round(avg(rating)::numeric, 1) as a
            from reviews where status = 'published' group by product_id) x
$$;
revoke all on function review_summary() from public;
grant execute on function review_summary() to anon, authenticated;
