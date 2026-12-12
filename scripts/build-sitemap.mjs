// Refresh static pages from the public catalog with Node 20+.
// No database mutations. Build every page in memory before replacing any files.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import catalog from '../assets/js/catalog.js';
import seo from '../assets/js/seo.js';

const { esc, productPath, collectionPath, thumb, srcset, formatPrice } = catalog;
const { site, collectionSEO, productSEO, titleCase } = seo;
const path = (name) => new URL('../' + name, import.meta.url);
const read = (name) => readFileSync(path(name), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const config = read('assets/js/supabase-config.js');
const url = config.match(/url:\s*'([^']+)'/)[1];
const key = config.match(/anonKey:\s*'([^']+)'/)[1];

async function get(route, args) {
  const res = await fetch(url + '/rest/v1/' + route, {
    method: args ? 'POST' : 'GET',
    body: args ? JSON.stringify(args) : undefined,
    headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Catalog ${route.split('?')[0]} returned HTTP ${res.status}`);
  return res.json();
}

const [rows, categoryRows, summary] = await Promise.all([
  get('products?active=is.true&select=*&order=position.asc,created_at.desc'),
  get('categories?select=slug,name&order=position.asc'),
  get('rpc/review_summary', {}),
]);
if (!rows.length || !categoryRows.length) throw new Error('Empty catalog. Keeping the previous build.');
const products = rows.map(catalog.fromRow);
const categories = catalog.catalogCategories(categoryRows, products);
const listings = [...categories];
if (products.some((p) => p.compareAt)) listings.push({ slug: 'sale', label: 'Sale' });
const reviewData = new Map();
for (const p of products) {
  if (!/^[0-9a-f-]{36}$/i.test(p.id) || !p.name?.trim() || !(p.price > 0) || !p.images[0]) {
    throw new Error('Check SKU, name, price and cover for ' + p.id);
  }
  if (summary[p.id]) reviewData.set(p.id, await get('rpc/product_reviews', { p_product_id: p.id, p_limit: 10 }));
}

const pages = new Map();
function put(filename, content) {
  if (pages.has(filename)) throw new Error('Duplicate output ' + filename);
  pages.set(filename, content.replace(/[ \t]+$/gm, ''));
}

function snapshot(html, name, content) {
  const start = `<!-- snapshot:${name} -->`;
  const end = '<!-- /snapshot -->';
  const a = html.indexOf(start), b = html.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error('Missing snapshot markers for ' + name);
  return html.slice(0, a + start.length) + '\n' + content + '\n      ' + html.slice(b);
}

function head(template, meta, p) {
  const { title, desc, url, image, name, jsonld } = meta;
  const cover = p?.images[0];
  const markup = `<!-- metadata -->
  <base href="/" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}" />
  <link rel="canonical" href="${esc(url)}" />
  <meta name="robots" content="index, follow, max-image-preview:large" />
  <meta property="og:type" content="${p ? 'product' : 'website'}" />
  <meta property="og:site_name" content="Velanzo" />
  <meta property="og:locale" content="en_PK" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(desc)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:image" content="${esc(image)}" />
  <meta property="og:image:alt" content="${esc(name)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(desc)}" />
  <meta name="twitter:image" content="${esc(image)}" />
  <meta name="twitter:image:alt" content="${esc(name)}" />
  ${p ? `<meta property="product:price:amount" content="${Number(p.price)}" />
  <meta property="product:price:currency" content="PKR" />
  <link rel="preload" as="image" href="${esc(cover)}" imagesrcset="${esc(srcset(cover))}" imagesizes="${catalog.gallerySizes}" fetchpriority="high" />
  <script>window.VZ_PRODUCT_ID = ${json(p.id)}; window.VZ_PRODUCT_NAME = ${json(p.name)};</script>` : ''}
  <script type="application/ld+json" id="ld-page">${json(jsonld)}</script>
  <!-- /metadata -->`.replace(/\n +\n/g, '\n');
  if (!template.includes('<!-- metadata -->')) throw new Error('Missing metadata markers');
  return template.replace(/<!-- metadata -->[^]*?<!-- \/metadata -->/, () => markup);
}

function card(p, featured, index) {
  const href = productPath(p), label = esc(titleCase(p.name));
  const cls = featured ? 'fcard' : 'prod';
  const compare = p.compareAt ? `<del>${formatPrice(p.compareAt)}</del>` : '';
  const tag = p.soldOut ? 'Sold Out' : p.compareAt ? `Save ${p.discount}%` : p.badge === 'new' ? 'New' : '';
  const badge = tag ? `<span class="prod__badge${p.compareAt && !p.soldOut ? ' prod__badge--sale' : ''}">${tag}</span>` : '';
  const loading = !featured && index < 2 ? (index === 0 ? 'fetchpriority="high"' : 'loading="eager"') : 'loading="lazy"';
  return `        <article class="${cls}" data-id="${esc(p.id)}">
          <a class="${cls}__media" href="${href}">${badge}<img class="${cls}__img" src="${esc(thumb(p.images[0]))}" alt="${label}" width="600" height="800" ${loading} /></a>
          <a class="${cls}__info" href="${href}">
            <h3 class="${cls}__name">${label}</h3>
            ${featured ? '' : `<p class="prod__sub">${esc(p.subtitle)}</p>`}
            <div class="${cls}__price"><b>${formatPrice(p.price)}</b>${compare}</div>
          </a>
          ${featured || p.soldOut ? '' : `<a class="prod__add" href="${href}">View Product</a>`}
        </article>`;
}

const home = catalog.homeSelection(products);
let index = read('index.html')
  .replace(/data-sale-cta href="[^"]*"/, `data-sale-cta href="${collectionPath(home.sale.length ? 'sale' : 'all')}"`)
  .replace(/<h2 class="fear-title">[^<]*<\/h2>/, `<h2 class="fear-title">${home.heading}</h2>`)
  .replace(/data-sale-section(?: hidden)?>/, home.sale.length ? 'data-sale-section>' : 'data-sale-section hidden>');
index = snapshot(index, 'categories', categories.filter((c) => home.available.some((p) => p.category === c.slug))
  .map((c) => `      <a href="${collectionPath(c.slug)}">${esc(c.label)}</a>`).join('\n'));
index = snapshot(index, 'new', home.featured.map((p, i) => card(p, true, i)).join('\n'));
index = snapshot(index, 'sale', home.sale.map((p, i) => card(p, true, i)).join('\n'));
put('index.html', index);

// The all-items listing doubles as the template. Only marked regions are regenerated.
const listing = read('collection.html');
for (const category of listings) {
  const { slug } = category;
  const list = catalog.collectionItems(products, slug);
  const meta = collectionSEO(category, list);
  let html = head(listing, meta)
    .replace(/data-collection="[^"]*"/, `data-collection="${slug}"`)
    .replace(/data-title style="[^"]*">[^<]*/, () => `data-title style="margin-bottom:.6rem">${esc(meta.name)}`)
    .replace(/data-intro>[^<]*/, () => `data-intro>${esc(meta.intro)}`)
    .replace(/data-count aria-live="polite">[^<]*/, `data-count aria-live="polite">${list.length} item${list.length === 1 ? '' : 's'}`);
  html = snapshot(html, 'trail', `      <a href="/">Home</a> / ${slug === 'all' ? '' : '<a href="collection.html">Men’s Clothing</a> / '}<b data-crumb-cat aria-current="page">${esc(meta.name)}</b>`);
  html = snapshot(html, 'tabs', catalog.categoryLinks(listings, slug));
  html = snapshot(html, 'items', list.map((p, i) => card(p, false, i)).join('\n'));
  put(collectionPath(slug), html);
}

// Match the live gallery geometry so stock refreshes do not move the main image.
function productBody(p, meta, reviews) {
  const { name, category } = meta;
  const cover = p.images[0];
  const related = products.filter((other) => other.id !== p.id && !other.soldOut)
    .sort((a, b) => Number(b.category === p.category) - Number(a.category === p.category)).slice(0, 4);
  const colours = p.hasColors ? p.colors.map((c) => c.name).join(', ') : '';
  return `
    <nav class="crumb container" aria-label="Breadcrumb" style="padding-inline:0">
      <a href="/">Home</a> / <a href="collection.html">Men’s Clothing</a> /
      ${category ? `<a href="${collectionPath(category.slug)}">${esc(category.label)}</a> /` : ''}
      <b aria-current="page">${esc(name)}</b>
    </nav>
    <article class="pdp" data-snapshot>
      <div class="pdp__gallery">
        <div class="pdp__thumbwrap"><div class="pdp__thumbs">
          ${p.images.map((src, i) => `<a class="pdp__thumb" href="${esc(src)}"><img src="${esc(thumb(src))}" alt="${esc(name)} view ${i + 1}" loading="lazy" width="600" height="800" /></a>`).join('')}
        </div></div>
        <div class="pdp__main"><img src="${esc(cover)}" srcset="${esc(srcset(cover))}" sizes="${catalog.gallerySizes}" alt="${esc(name)}" width="600" height="800" fetchpriority="high" /></div>
      </div>
      <div class="pdp__details">
        ${p.badge === 'new' && !p.soldOut ? '<span class="eyebrow">New Arrival</span>' : ''}
        <h1 class="pdp__title">${esc(name)}</h1>
        <p class="pdp__sub">${esc(p.subtitle)}</p>
        <div class="pdp__price"><b>${formatPrice(p.price)}</b>${p.compareAt ? `<del>${formatPrice(p.compareAt)}</del><span class="off">Save ${p.discount}%</span>` : ''}</div>
        <p class="pdp__intro">${esc(p.description).replace(/\n/g, '<br>')}</p>
        <p>${p.soldOut ? 'Sold out' : 'In stock'}</p>
        ${colours ? `<p>Colours: ${esc(colours)}</p>` : ''}
        <p>Sizes: ${esc(p.sizes.join(', '))}</p>
        <p><a href="shipping.html">Cash on delivery across Pakistan</a>. Free in Karachi, PKR 200 elsewhere. <a href="returns.html">Free 7-day returns</a>.</p>
        <noscript><p>Enable JavaScript to check current stock and order, or <a href="contact.html">contact the store</a>.</p></noscript>
      </div>
    </article>
    ${reviews?.count ? `<section><h2>Customer reviews</h2>${reviews.reviews.map((r) => `<p>${esc(r.author)} · ${Number(r.rating)}/5 · ${esc(r.body)}</p>`).join('')}</section>` : ''}
    ${related.length ? `<section><h2>You May Also Like</h2>${related.map((q) => `<a href="${productPath(q)}">${esc(titleCase(q.name))}</a>`).join(' · ')}</section>` : ''}
  `;
}
const template = read('product.html');
for (const p of products) {
  const reviews = reviewData.get(p.id);
  const meta = productSEO(p, categories, reviews);
  const html = head(template, meta, p).replace('<main class="container" data-pdp></main>',
    () => `<main class="container" data-pdp>${productBody(p, meta, reviews)}</main>`);
  if (!html.includes('data-snapshot')) throw new Error('Missing product slot');
  put(productPath(p), html);
}

// Only canonical pages. Avoid guessing lastmod for pages with multiple data sources.
const info = ['about', 'why-choose-us', 'contact', 'shipping', 'returns', 'terms', 'privacy'].map((s) => s + '.html');
const images = new Map(products.map((p) => [productPath(p), p.allImages]));
const urls = [...pages.keys(), ...info].map((file) => {
  const loc = site + (file === 'index.html' ? '' : file);
  const body = pages.get(file) || read(file);
  if (!body.includes(`rel="canonical" href="${loc}"`) || body.includes('content="noindex')) {
    throw new Error('Canonical mismatch ' + file);
  }
  const gallery = [...new Set(images.get(file) || [])].filter(Boolean).map((src) =>
    `    <image:image><image:loc>${esc(new URL(src, site).href)}</image:loc></image:image>`).join('\n');
  return `  <url>\n    <loc>${esc(loc)}</loc>${gallery ? '\n' + gallery : ''}\n  </url>`;
});
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
</urlset>
`;

for (const dir of ['p', 'collections']) mkdirSync(path(dir), { recursive: true });
for (const [file, content] of pages) writeFileSync(path(file), content);
writeFileSync(path('sitemap.xml'), sitemap);
// Retire only generated pages that disappeared from a successful catalog fetch.
for (const dir of ['p', 'collections']) {
  const marker = dir === 'p' ? 'window.VZ_PRODUCT_ID =' : 'data-collection="';
  for (const name of readdirSync(path(dir))) {
    const file = dir + '/' + name;
    if (/^[a-z0-9-]+\.html$/.test(name) && !pages.has(file) && read(file).includes(marker)) unlinkSync(path(file));
  }
}
console.log(`Built ${listings.length} collections, ${products.length} product pages and ${urls.length} sitemap URLs.`);
