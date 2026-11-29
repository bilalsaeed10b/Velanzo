// Builds sitemap.xml: static pages + every active product from Supabase.
// Run: node scripts/build-sitemap.mjs   (GitHub Action runs it daily)
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = 'https://velanzoclothing.com/';
const cfg = readFileSync(new URL('../assets/js/supabase-config.js', import.meta.url), 'utf8');
const url = cfg.match(/url:\s*'([^']+)'/)[1];
const key = cfg.match(/anonKey:\s*'([^']+)'/)[1];

const STATIC = [
  ['', '1.0', 'daily'],
  ['collection.html?c=all&dept=men', '0.9', 'daily'],
  ['collection.html?c=footwear&dept=men', '0.8', 'weekly'],
  ['collection.html?c=all&sale=1', '0.8', 'daily'],
  ['about.html', '0.6', 'monthly'],
  ['why-choose-us.html', '0.6', 'monthly'],
  ['contact.html', '0.7', 'monthly'],
  ['shipping.html', '0.5', 'yearly'],
  ['returns.html', '0.5', 'yearly'],
  ['terms.html', '0.3', 'yearly'],
  ['privacy.html', '0.3', 'yearly'],
];

const res = await fetch(`${url}/rest/v1/products?active=is.true&select=id,updated_at,created_at,images,name&order=position.asc`, {
  headers: { apikey: key, authorization: `Bearer ${key}` },
});
if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
const products = await res.json();

const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const abs = (u) => (/^https?:/.test(u) ? u : BASE + String(u).replace(/^\/+/, ''));
const today = new Date().toISOString().slice(0, 10);

let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n';
for (const [p, pr, cf] of STATIC) {
  xml += `  <url><loc>${x(BASE + p)}</loc><lastmod>${today}</lastmod><changefreq>${cf}</changefreq><priority>${pr}</priority></url>\n`;
}
for (const p of products) {
  const lastmod = String(p.updated_at || p.created_at || today).slice(0, 10);
  const img = Array.isArray(p.images) && p.images[0]
    ? `<image:image><image:loc>${x(abs(p.images[0]))}</image:loc><image:title>${x(p.name)}</image:title></image:image>` : '';
  xml += `  <url><loc>${x(`${BASE}product.html?id=${p.id}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority>${img}</url>\n`;
}
xml += '</urlset>\n';
writeFileSync(new URL('../sitemap.xml', import.meta.url), xml);
console.log(`sitemap.xml: ${STATIC.length} pages + ${products.length} products`);
