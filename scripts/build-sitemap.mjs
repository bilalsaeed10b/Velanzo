// Builds sitemap.xml and a static page per product (p/<slug>.html) with
// real title / description / Open Graph / Product data, so Google, WhatsApp
// and Facebook see the product without running JavaScript.
// Run: node scripts/build-sitemap.mjs   (GitHub Action runs it daily)
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';

const ROOT = new URL('../', import.meta.url);
const BASE = 'https://velanzoclothing.com/';
const cfg = readFileSync(new URL('assets/js/supabase-config.js', ROOT), 'utf8');
const url = cfg.match(/url:\s*'([^']+)'/)[1];
const key = cfg.match(/anonKey:\s*'([^']+)'/)[1];

// [path, priority, changefreq, source file for lastmod]
const STATIC = [
  ['', '1.0', 'daily', 'index.html'],
  ['collection.html?c=all&dept=men', '0.9', 'daily', 'collection.html'],
  ['collection.html?c=footwear&dept=men', '0.8', 'weekly', 'collection.html'],
  ['collection.html?c=all&sale=1', '0.8', 'daily', 'collection.html'],
  ['about.html', '0.6', 'monthly', 'about.html'],
  ['why-choose-us.html', '0.6', 'monthly', 'why-choose-us.html'],
  ['contact.html', '0.7', 'monthly', 'contact.html'],
  ['shipping.html', '0.5', 'yearly', 'shipping.html'],
  ['returns.html', '0.5', 'yearly', 'returns.html'],
  ['terms.html', '0.3', 'yearly', 'terms.html'],
  ['privacy.html', '0.3', 'yearly', 'privacy.html'],
];

const today = new Date().toISOString().slice(0, 10);
const gitDate = (file) => {
  try { return execSync(`git log -1 --format=%cs -- "${file}"`, { cwd: ROOT }).toString().trim() || today; }
  catch { return today; }
};

const res = await fetch(`${url}/rest/v1/products?active=is.true&select=*&order=position.asc`, {
  headers: { apikey: key, authorization: `Bearer ${key}` },
});
if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
const products = await res.json();

const x = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const abs = (u) => (/^https?:/.test(u) ? u : BASE + String(u).replace(/^\/+/, ''));
// Same rule as LUNA.productSlug in assets/js/data.js
const slug = (p) => String(p.name || 'product').toLowerCase().normalize('NFKD')
  .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) + '-' + String(p.id).slice(0, 8);

// Published reviews (migration 17). Missing function -> no ratings, build continues.
const rpc = async (fn, body) => {
  try {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
    });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};
const reviewSummary = (await rpc('review_summary')) || {};
const reviewsFor = {};
for (const id of Object.keys(reviewSummary)) {
  const d = await rpc('product_reviews', { p_product_id: id, p_limit: 10 });
  if (d && d.count) reviewsFor[id] = d;
}

// Readable HTML for crawlers and link previews; product.js replaces it once the page loads
// (the loading screen covers the swap). Without this the raw page is nearly empty.
const thumb = (u) => (/\.o\.(webp|jpg)$/.test(u) ? u.replace(/\.o\.(webp|jpg)$/, '.o.sm.$1') : u);
const tc = (n) => String(n).replace(/(^|[\s(\/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
function staticBody(p, pageUrl, images, soldOut) {
  const paras = String(p.description || '').replace(/<[^>]*>/g, '').split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
  const body = paras.map((t) => {
    const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
    return lines.every((l) => /^[*•-]\s*/.test(l))
      ? `<ul>${lines.map((l) => `<li>${x(l.replace(/^[*•-]\s*/, ''))}</li>`).join('')}</ul>`
      : `<p>${lines.map(x).join('<br>')}</p>`;
  }).join('\n      ');
  const colors = (Array.isArray(p.colors) ? p.colors : []).map((c) => c && c.name).filter(Boolean);
  const sizes = Array.isArray(p.sizes) ? p.sizes.filter(Boolean) : [];
  const same = products.filter((q) => q.id !== p.id && q.category_slug === p.category_slug);
  const more = [...same, ...products.filter((q) => q.id !== p.id && q.category_slug !== p.category_slug)].slice(0, 6);
  const cat = p.category_slug ? `${BASE}collection.html?c=${encodeURIComponent(p.category_slug)}&dept=men` : `${BASE}collection.html?c=all&dept=men`;
  return `
    <nav aria-label="Breadcrumb" class="crumbs"><a href="${BASE}">Home</a> / <a href="${x(cat)}">Men</a> / <span>${x(tc(p.name))}</span></nav>
    <article class="pdp-static">
      ${images[0] ? `<img src="${x(thumb(images[0]))}" alt="${x(p.name)}" width="600" height="800">` : ''}
      <h1>${x(tc(p.name))}</h1>
      <p><b>PKR ${Number(p.price).toLocaleString('en-US')}</b>${p.compare_at && p.compare_at > p.price ? ` <s>PKR ${Number(p.compare_at).toLocaleString('en-US')}</s>` : ''} - ${soldOut ? 'Sold out' : 'In stock'}</p>
      ${colors.length ? `<p>Colours: ${x(colors.join(', '))}</p>` : ''}
      ${sizes.length ? `<p>Sizes: ${x(sizes.join(', '))}</p>` : ''}
      ${body}
      <h2>Delivery &amp; Returns</h2>
      <p>Cash on Delivery anywhere in Pakistan - check your parcel before you pay. Free delivery in Karachi, PKR 200 to other cities, delivered in 2-4 days. Free 7-day returns.</p>
    </article>
    ${more.length ? `<section><h2>You May Also Like</h2><ul>${more.map((q) => `<li><a href="${BASE}p/${slug(q)}.html">${x(tc(q.name))}</a></li>`).join('')}</ul></section>` : ''}
  `;
}

// ---------- static product pages ----------
const template = readFileSync(new URL('product.html', ROOT), 'utf8').replace(/^\uFEFF/, '');
const PDIR = new URL('p/', ROOT);
rmSync(PDIR, { recursive: true, force: true });
mkdirSync(PDIR, { recursive: true });

for (const p of products) {
  const pageUrl = `${BASE}p/${slug(p)}.html`;
  const images = (Array.isArray(p.images) ? p.images : []).map(abs);
  const soldOut = p.sold_out || p.stock === 0;
  const blurb = String(p.description || `${p.fit || 'Regular'} fit by Velanzo.`).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const prefix = `${p.name} - PKR ${Number(p.price).toLocaleString('en-US')}. Cash on Delivery, free 7-day returns. `;
  const room = Math.max(0, 155 - prefix.length);
  const cut = blurb.length > room ? blurb.slice(0, room).replace(/\s+\S*$/, '') + (room ? '…' : '') : blurb;
  const desc = (prefix + cut).trim();
  const title = ((n) => { const t = String(n).replace(/(^|[\s(\/-])([a-z])/g, (m, a, b) => a + b.toUpperCase()); return (t + ' - Buy Online in Pakistan | Velanzo').length <= 65 ? t + ' - Buy Online in Pakistan | Velanzo' : (t + ' in Pakistan | Velanzo').length <= 65 ? t + ' in Pakistan | Velanzo' : t + ' | Velanzo'; })(p.name);
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [{
      '@type': 'Product', name: p.name, sku: p.id, url: pageUrl, image: images, description: p.description || desc,
      brand: { '@type': 'Brand', name: 'Velanzo' },
      offers: {
        '@type': 'Offer', url: pageUrl, priceCurrency: 'PKR', price: p.price,
        itemCondition: 'https://schema.org/NewCondition',
        availability: soldOut ? 'https://schema.org/OutOfStock' : (p.stock != null && p.stock < 6 ? 'https://schema.org/LimitedAvailability' : 'https://schema.org/InStock'),
        seller: { '@type': 'Organization', name: 'Velanzo' },
        shippingDetails: {
          '@type': 'OfferShippingDetails',
          shippingRate: { '@type': 'MonetaryAmount', value: 200, currency: 'PKR' },
          shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'PK' },
          deliveryTime: {
            '@type': 'ShippingDeliveryTime',
            handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
            transitTime: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 4, unitCode: 'DAY' },
          },
        },
        hasMerchantReturnPolicy: {
          '@type': 'MerchantReturnPolicy', applicableCountry: 'PK',
          returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
          merchantReturnDays: 7, returnFees: 'https://schema.org/FreeReturn', returnMethod: 'https://schema.org/ReturnByMail',
        },
      },
      ...(reviewsFor[p.id] ? {
        aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(reviewsFor[p.id].average), reviewCount: reviewsFor[p.id].count, bestRating: 5, worstRating: 1 },
        review: reviewsFor[p.id].reviews.map((r) => ({
          '@type': 'Review', author: { '@type': 'Person', name: r.author }, datePublished: String(r.created_at).slice(0, 10),
          reviewBody: r.body, reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
        })),
      } : {}),
    }, {
      '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: BASE },
        { '@type': 'ListItem', position: 2, name: 'Shop', item: `${BASE}collection.html?c=all&dept=men` },
        { '@type': 'ListItem', position: 3, name: p.name, item: pageUrl },
      ],
    }],
  };
  let html = template
    .replace('<main class="container" data-pdp></main>', `<main class="container" data-pdp>${staticBody(p, pageUrl, images, soldOut)}</main>`)
    .replace(/<meta charset="UTF-8" \/>/, '<meta charset="UTF-8" />\n  <base href="/" />')
    .replace('content="noindex, follow"', 'content="index, follow, max-image-preview:large"')
    .replace(/<title>.*?<\/title>/, `<title>${x(title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${x(desc)}`)
    .replace(/(<link rel="canonical" href=")[^"]*/, `$1${pageUrl}`)
    .replace(/(<meta property="og:type" content=")[^"]*/, '$1product')
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${x(title)}`)
    .replace(/(<meta name="twitter:title" content=")[^"]*/, `$1${x(title)}`)
    .replace(/(<meta property="og:description" content=")[^"]*/, `$1${x(desc)}`)
    .replace(/(<meta name="twitter:description" content=")[^"]*/, `$1${x(desc)}`)
    .replace(/(<meta property="og:url" content=")[^"]*/, `$1${pageUrl}`);
  if (images[0]) {
    html = html
      .replace(/(<meta property="og:image" content=")[^"]*/, `$1${x(images[0])}`)
      .replace(/(<meta name="twitter:image" content=")[^"]*/, `$1${x(images[0])}`)
      .replace(/\s*<meta property="og:image:width"[^>]*>\s*<meta property="og:image:height"[^>]*>/, '');
  }
  html = html.replace('</head>',
    `  <meta property="product:price:amount" content="${p.price}" />\n  <meta property="product:price:currency" content="PKR" />\n` +
    (images[0] ? `  <link rel="preload" as="image" href="${x(images[0])}" fetchpriority="high" />\n` : '') +
    `  <script>window.VZ_PRODUCT_ID = ${JSON.stringify(p.id)}; window.VZ_PRODUCT_NAME = ${JSON.stringify(p.name).replace(/</g, '\\u003c')};</script>\n` +
    `  <script type="application/ld+json" id="ld-page">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>\n</head>`);
  writeFileSync(new URL(`${slug(p)}.html`, PDIR), html);
}

// ---------- sitemap ----------
let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n';
// Skip filter pages that would be empty (Google treats them as soft 404s).
const hasCat = (c) => products.some((p) => p.category_slug === c);
const hasSale = products.some((p) => p.compare_at && Number(p.compare_at) > Number(p.price));
for (const [p, pr, cf, file] of STATIC) {
  if (p.includes('c=footwear') && !hasCat('footwear')) continue;
  if (p.includes('sale=1') && !hasSale) continue;
  xml += `  <url><loc>${x(BASE + p)}</loc><lastmod>${gitDate(file)}</lastmod><changefreq>${cf}</changefreq><priority>${pr}</priority></url>\n`;
}
for (const c of [...new Set(products.map((p) => p.category_slug).filter(Boolean))].sort()) {
  if (c === 'footwear' || /^sale/.test(c)) continue; // footwear is listed above; sale-stock is internal
  xml += `  <url><loc>${x(`${BASE}collection.html?c=${c}&dept=men`)}</loc><lastmod>${gitDate('collection.html')}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n`;
}
for (const p of products) {
  const lastmod = String(p.updated_at || p.created_at || today).slice(0, 10);
  const img = Array.isArray(p.images) && p.images[0]
    ? `<image:image><image:loc>${x(abs(p.images[0]))}</image:loc><image:title>${x(p.name)}</image:title></image:image>` : '';
  xml += `  <url><loc>${x(`${BASE}p/${slug(p)}.html`)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority>${img}</url>\n`;
}
xml += '</urlset>\n';
writeFileSync(new URL('sitemap.xml', ROOT), xml);
console.log(`sitemap.xml: ${STATIC.length} pages + ${products.length} products; wrote ${products.length} product pages to p/`);
