# Luno — Admin Panel & Live Store Setup

Turn the demo storefront into a real store with an admin panel, live product
management, and order tracking. Takes ~15 minutes. Free.

Until you finish these steps the site keeps running on built-in demo data,
and `admin.html` shows a "not connected" notice.

## 1. Create a Supabase project

1. Go to [supabase.com](https://supabase.com) → sign up (free) → **New project**.
2. Pick a name (e.g. `lunowear`), a strong database password, and a region near
   your customers. Wait ~1 minute for it to provision.

## 2. Create the database

1. In the Supabase dashboard open **SQL Editor** → **New query**.
2. Paste the entire contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. Done — this creates all tables, security rules, image storage, and imports
   the current demo catalog so the store isn't empty.

## 3. Create your admin account

1. Dashboard → **Authentication** → **Users** → **Add user** → **Create new user**.
   Use your email + a strong password, and tick **Auto Confirm User**.
2. Back in **SQL Editor**, run (with your email):

```sql
insert into admins (user_id, email)
select id, email from auth.users where email = 'you@example.com';
```

Repeat both steps for each staff member who needs admin access.
To revoke someone: `delete from admins where email = 'person@example.com';`
(also delete/disable their user under Authentication).

## 3b. Customer accounts (migration 2)

In **SQL Editor**, run the contents of
[`supabase/schema2-accounts.sql`](supabase/schema2-accounts.sql) once.
This adds customer profiles, saved carts/wishlists, and links orders to
accounts (customers see their order history on the Account page).

**Google login (optional):** Dashboard → **Authentication** →
**Sign In / Providers** → **Google** → enable it and paste a Client ID +
Secret from [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
(create an OAuth 2.0 Client, authorized redirect URI =
`https://YOUR-PROJECT-ID.supabase.co/auth/v1/callback`). Until enabled, the
"Continue with Google" button shows an error. Google sign-in also requires the
site to be opened over http(s) — `node server.mjs` locally, not a `file://` path.

## 3c. Security hardening (migration 3)

In **SQL Editor**, run [`supabase/schema3-security.sql`](supabase/schema3-security.sql)
once — it rate-limits order placement (max 5 orders/email/hour). Then in the
dashboard: **Authentication → Attack Protection → enable Leaked password
protection**, and **Authentication → URL Configuration → set your Site URL**.

## 3d. Inquiries + rate limiting (migration 5)

In **SQL Editor**, run [`supabase/schema5-inquiries-ratelimit.sql`](supabase/schema5-inquiries-ratelimit.sql)
once (after `schema4-image-colors.sql`). It adds the `inquiries` table used by the
"Get Quotation" dialog and contact form (Admin → Inquiries), and rate limits every
endpoint: orders, order tracking, inquiries, and writes to carts, profiles and admin tables.

## 3e. Order deletion (migration 6)

In **SQL Editor**, run [`supabase/schema6-order-delete.sql`](supabase/schema6-order-delete.sql)
once. It lets admins delete orders from Admin → Orders.

## 3f. Paid flag (migration 7)

In **SQL Editor**, run [`supabase/schema7-order-paid.sql`](supabase/schema7-order-paid.sql)
once. It adds the "Paid" checkbox in Admin → Orders; only paid orders count as received.

## 3g. WhatsApp alerts for inquiries (migration 8)

Follow the steps at the top of [`supabase/schema8-whatsapp-alerts.sql`](supabase/schema8-whatsapp-alerts.sql)
to get a free CallMeBot key, paste your number + key into the last statement, and run it.

## 3h. Email alerts for inquiries (migration 9)

Follow the steps at the top of [`supabase/schema9-email-alerts.sql`](supabase/schema9-email-alerts.sql)
(free Brevo account + API key), fill in the key, sender and recipients at the bottom, and run it.

## 3i. Checkout: shipping + order emails (migration 10)

**SQL Editor** -> run [`supabase/schema10-checkout.sql`](supabase/schema10-checkout.sql)
(needs migrations 5, 7 and 9 first). Adds shipping (PKR 200 nationwide after the delivery update)
and order confirmation emails. Payment is Cash on Delivery only.

## 4. Connect the website

1. Dashboard → **Settings** → **API Keys**: copy the **Project URL** and the
   **anon / public** key.
2. Paste both into [`assets/js/supabase-config.js`](assets/js/supabase-config.js).

That's it. Open `admin.html`, sign in, and manage everything:

| Tab | What you can do |
| --- | --- |
| Products | Add/edit/delete products — name, price, sale price, description, sizes, colors, photos (upload), badge, hide/show, sold out |
| Categories | Add, rename, delete categories — they appear on the site automatically |
| Orders | See every order with customer details, change status (pending → confirmed → shipped → delivered / cancelled) |

Customers check their order on `track.html` with their order number + email.

## Security — the rules that keep you safe

- **Never** put the `service_role` key in any file in this project. Only the
  **anon** key belongs in `supabase-config.js` — it is public by design.
- All permissions are enforced by **Row Level Security on Supabase's servers**.
  Editing the site's JavaScript cannot bypass it: only accounts listed in the
  `admins` table can change products, categories, orders, or upload images.
- Order prices are computed **server-side** from the database — a tampered
  cart cannot change what an order costs.
- Customers can only look up an order with **both** the order number and the
  email used — orders can't be browsed or guessed.
- Use strong, unique passwords for admin accounts. In Supabase you can also
  enable MFA (Authentication → Providers) and leaked-password protection.
- Host the site on HTTPS (GitHub Pages, Netlify, Vercel, Cloudflare Pages —
  all free and automatic).

## Optional next steps

- **Backups**: Supabase Pro has daily backups; on the free tier, occasionally
  export via Database → Backups or `pg_dump`.
- **Spam protection**: if fake orders become a problem, enable Supabase
  [Attack Protection / CAPTCHA] and we can wire it into checkout.
- **Emails**: order-confirmation emails can be added later with a Supabase
  Edge Function + Resend (free tier).

## 3j. Meta Conversions API (migration 13)

Sends every order to Meta from the server as a `Purchase` (with hashed email/phone/name/city,
IP, browser, and the `_fbp`/`_fbc` cookies). The browser pixel sends the same `event_id`, so
Meta counts each order once.

1. **SQL Editor** -> run [`supabase/schema13-meta-capi.sql`](supabase/schema13-meta-capi.sql).
2. **Meta Events Manager** -> your pixel -> **Settings** -> **Conversions API** -> **Generate access token**.
3. **Events Manager** -> **Test events** -> copy the test code (e.g. `TEST12345`).
4. **SQL Editor** -> run (token only goes here, never in chat or code):
   ```sql
   insert into meta_capi_settings (id, pixel_id, access_token, test_event_code)
   values (1, '1481007437569774', 'PASTE_TOKEN', 'TEST12345')
   on conflict (id) do update set access_token = excluded.access_token, test_event_code = excluded.test_event_code;
   ```
5. Place a test order -> it appears under **Test events** as *Server* (and *Browser*), deduplicated.
6. Go live: `update meta_capi_settings set test_event_code = null where id = 1;`

## 3k. Order checks + shipping fee (migration 15)

**SQL Editor** -> run [`supabase/schema15-order-checks.sql`](supabase/schema15-order-checks.sql).
Sets out-of-city shipping to PKR 200 (Karachi free) and makes checkout reject a size or
colour the product doesn't offer.

## 3l. Visitor analytics (migration 16)

**SQL Editor** -> run [`supabase/schema16-analytics.sql`](supabase/schema16-analytics.sql).
Then open **Admin -> Analytics**. Visits are anonymous (no cookies, names, emails or IPs).
Tag ad links so campaigns show up, e.g. `?utm_source=facebook&utm_campaign=winter-sale`.
Visitors outside Pakistan see a banner saying we only deliver within Pakistan.

### 3m. Product reviews (migration 17)
Run `supabase/schema17-reviews.sql` once in the SQL Editor. Customers review from the product page
with their order number + checkout phone/email; only **Delivered** orders qualify. New reviews wait in
**Admin → Reviews** - publish every genuine one (low ratings too). Star ratings reach Google via the
daily sitemap/product-page build.
