// Offline regression checks for the committed HTML. Run with node scripts/check-seo.mjs.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import seo from '../assets/js/seo.js';

const { site } = seo;
const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const decode = (s) => s.replaceAll('&amp;', '&');
const fileFor = (url) => new URL(url).pathname.slice(1) || 'index.html';
const entries = [...read('sitemap.xml').matchAll(/<url>\s*<loc>([^<]+)<\/loc>([^]*?)<\/url>/g)];
const urls = entries.map((m) => decode(m[1]));
const gallery = new Map(entries.map(([, loc, body]) => [
  decode(loc), [...body.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map((m) => decode(m[1])),
]));
const sitemap = new Set(urls);
const shoppingIds = new Set(), shoppingLinks = new Set(), shoppingGroups = new Map();
for (const [, body] of read('google-shopping.xml').matchAll(/<item>([^]*?)<\/item>/g)) {
  const fields = Object.fromEntries([...body.matchAll(/<g:(\w+)>(.*?)<\/g:\1>/g)].map(([, k, v]) => [k, decode(v)]));
  const { id, link, canonical_link: page, image_link: image, item_group_id: sku } = fields;
  assert(id && id.length <= 50 && !shoppingIds.has(id), 'Duplicate or invalid Google product ID');
  assert(!shoppingLinks.has(link) && gallery.has(page) && gallery.get(page).includes(image), link);
  const url = new URL(link);
  assert.equal(url.searchParams.get('size'), fields.size);
  if (fields.color) assert(url.searchParams.get('color'));
  url.search = '';
  assert.equal(url.href, page);
  shoppingIds.add(id);
  shoppingLinks.add(link);
  if (!shoppingGroups.has(sku)) shoppingGroups.set(sku, []);
  shoppingGroups.get(sku).push(fields);
}
assert(sitemap.has(site) && sitemap.size === urls.length, 'Missing homepage or duplicate sitemap URL');
assert(read('robots.txt').includes('Sitemap: ' + site + 'sitemap.xml'));
const titles = new Set(), descriptions = new Set(), links = new Map();
const listed = new Set();
let productCount = 0, collectionCount = 0;

for (const url of urls) {
  const file = fileFor(url);
  assert(url.startsWith(site) && !/[?#]/.test(url), 'Noncanonical sitemap URL ' + url);
  const html = read(file);
  const base = html.includes('<base href="/"') ? site : url;
  const one = (regex) => {
    const matches = [...html.matchAll(regex)];
    assert.equal(matches.length, 1, file + ' expected one ' + regex);
    assert(matches[0][1]?.trim(), file + ' has empty ' + regex);
    return decode(matches[0][1]);
  };
  const title = one(/<title>([^<]+)<\/title>/g);
  const desc = one(/<meta name="description" content="([^"]*)"/g);
  assert(!/\bundefined\b|\[object Object\]/.test(title + desc), file + ' invalid snippet');
  assert(!titles.has(title), file + ' duplicate title');
  assert(!descriptions.has(desc), file + ' duplicate description');
  titles.add(title);
  descriptions.add(desc);
  one(/<h1\b[^>]*>([^]*?)<\/h1>/g);
  assert(!one(/<meta name="robots" content="([^"]*)"/g).includes('noindex'), file);
  assert.equal(one(/<link rel="canonical" href="([^"]*)"/g), url, file);
  assert.equal(one(/<meta property="og:url" content="([^"]*)"/g), url, file);
  const preview = one(/<meta property="og:image" content="([^"]*)"/g);
  if (preview.startsWith(site)) assert(existsSync(new URL(fileFor(preview), root)), file + ' missing preview');
  for (const tag of ['og', 'twitter']) {
    assert.equal(one(new RegExp(`<meta (?:name|property)="${tag}:title" content="([^"]*)"`, 'g')), title, file);
    assert.equal(one(new RegExp(`<meta (?:name|property)="${tag}:description" content="([^"]*)"`, 'g')), desc, file);
    assert.equal(one(new RegExp(`<meta (?:name|property)="${tag}:image" content="([^"]*)"`, 'g')), preview, file);
  }
  assert.match(preview, /^https:\/\//, file);
  const targets = new Set();
  for (const [, tag, src] of html.matchAll(/<(a|img|script|link|base) [^>]*?\b(?:href|src)="([^"]+)"/g)) {
    const to = new URL(decode(src), base);
    if (to.origin !== new URL(site).origin) continue;
    assert(existsSync(new URL(fileFor(to), root)), `${file} references missing ${src}`);
    if (tag === 'a') targets.add(to.href);
  }
  links.set(url, targets);
  const graph = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([^]*?)<\/script>/g)]
    .flatMap((m) => { const data = JSON.parse(m[1]); return data['@graph'] || [data]; });
  if (file.startsWith('p/')) {
    productCount++;
    const product = graph.find((g) => g['@type'] === 'Product');
    assert.equal(product?.url, url, file);
    const offers = shoppingGroups.get(product.sku);
    assert(offers?.length, 'Missing from Google Shopping: ' + file);
    for (const item of offers) {
      assert.equal(item.canonical_link, url);
      assert.equal(item.sale_price || item.price, Number(product.offers.price).toFixed(2) + ' PKR');
      assert.equal(item.availability, product.offers.availability.endsWith('/OutOfStock') ? 'out_of_stock' : 'in_stock');
    }
    if ('color' in product) assert(typeof product.color === 'string' && product.color.trim(), file + ' needs one cover color');
    assert.equal(product.offers.url, url, file);
    assert.equal(product.offers.priceCurrency, 'PKR');
    assert.deepEqual(product.image, gallery.get(url), file + ' sitemap and product photos disagree');
    assert(product.image.includes(preview) && product.image.every((src) => /^https:\/\//.test(src)), file);
    assert(html.includes('data-snapshot') && html.includes('data-pdp'), file + ' empty product template');
    assert.equal(product.offers.shippingDetails.shippingRate.currency, product.offers.priceCurrency);
    assert.equal(product.offers.shippingDetails.shippingRate.value, 200);
    assert.equal(product.offers.shippingDetails.shippingDestination.addressCountry, 'PK');
    assert(product.image.length && product.offers.availability && product.offers.price > 0, file);
    assert.equal(String(product.offers.price), one(/<meta property="product:price:amount" content="([^"]*)"/g), file);
    assert(!product.aggregateRating || product.review?.length, file + ' missing published reviews');
  }
  if (file === 'collection.html' || file.startsWith('collections/')) {
    collectionCount++;
    const page = graph.find((g) => g['@type'] === 'CollectionPage');
    assert.equal(page?.url, url, file);
    const items = page.mainEntity.itemListElement;
    assert(items.length && items.length === page.mainEntity.numberOfItems, file);
    assert.equal(items.length, new Set(items.map((i) => i.url)).size, file);
    for (const item of items) {
      assert(targets.has(item.url) && sitemap.has(item.url), file + ' missing product link ' + item.url);
      listed.add(item.url);
    }
  }
  if (file.startsWith('p/') || file.startsWith('collection')) {
    const crumbs = graph.find((g) => g['@type'] === 'BreadcrumbList').itemListElement;
    assert.equal(crumbs.at(-1).item, url);
    assert(crumbs.every((c, i) => c.position === i + 1 && sitemap.has(c.item)), file);
  }
}

const reached = new Set([site]);
for (const url of reached) for (const target of links.get(url)) if (sitemap.has(target)) reached.add(target);
for (const url of sitemap) {
  assert(reached.has(url), 'Orphan URL ' + url);
  if (url.startsWith(site + 'p/')) assert(listed.has(url), 'Unlisted product ' + url);
}
for (const dir of ['p', 'collections']) {
  for (const name of readdirSync(new URL(dir, root)).filter((f) => f.endsWith('.html'))) {
    assert(sitemap.has(site + dir + '/' + name), 'Absent from sitemap ' + name);
  }
}
for (const page of ['account', 'admin', 'checkout', 'track', 'product', 'coming-soon', '404']) {
  assert.match(read(page + '.html'), /name="robots" content="noindex/, page);
}
console.log(`Verified ${urls.length} linked canonical pages including ${collectionCount} collections and ${productCount} products.`);
