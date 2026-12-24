import { createHash } from 'node:crypto';
import catalog from '../assets/js/catalog.js';
import seo from '../assets/js/seo.js';

const clean = value => String(value).replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ').trim();
const tag = (key, value) => '      <g:' + key + '>' + catalog.esc(clean(value)) + '</g:' + key + '>';
const money = n => Number(n).toFixed(2) + ' PKR';

export function merchantFeed(products, categories) {
  const items = [], ids = new Set();
  for (const p of products) {
    const base = new URL(catalog.productPath(p), seo.site);
    const category = categories.find(c => c.slug === p.category)?.label;
    const dept = String(p.dept).trim().toLowerCase();
    const gender = /^(men|male|boys?)$/.test(dept) ? 'male' : /^(women|female|girls?)$/.test(dept) ? 'female' : 'unisex';
    const colors = p.hasColors ? p.colors : [null];
    const sizes = [...new Set(p.sizes.map(String))];
    for (const color of colors) {
      const photo = color && p.mainGroups.find(g => g.byColor[color.id])?.byColor[color.id];
      const image = new URL(photo || p.images[0], seo.site);
      const shade = color?.name.replace(/\s+colou?r$/i, '').replace(/\s+&\s+/g, '/');
      for (const size of sizes) {
        const link = new URL(base);
        if (color) link.searchParams.set('color', color.id);
        link.searchParams.set('size', size);
        // Stable even if the merchant reorders photos, colors or sizes.
        const variant = createHash('sha256').update(JSON.stringify([color?.id, size])).digest('hex').slice(0, 16);
        const id = p.id.replaceAll('-', '') + '-' + variant;
        if (ids.has(id) || !size.trim() || image.protocol !== 'https:') throw Error('Invalid variant ' + id);
        ids.add(id);
        const title = [seo.titleCase(p.name), shade, size].filter(Boolean).join(' - ');
        const fields = {
          id, item_group_id: p.id, title: title.slice(0,150),
          description: (clean(p.description || '').replace(/<[^>]*>/g, '') || title).slice(0,5000),
          link: link.href, canonical_link: base.href, image_link: image.href,
          availability: p.soldOut ? 'out_of_stock' : 'in_stock',
          price: money(p.compareAt || p.price), ...(p.compareAt ? { sale_price: money(p.price) } : {}),
          brand: 'Velanzo', condition: 'new', google_product_category: '1604',
          ...(category ? { product_type: 'Clothing > ' + category } : {}),
          gender, age_group: /kids?|boys?|girls?|children/.test(dept) ? 'kids' : 'adult',
          ...(shade ? { color: shade } : {}), size,
        };
        items.push('    <item>\n' + Object.entries(fields).map(pair => tag(...pair)).join('\n') + '\n    </item>');
      }
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '  <channel>', '    <title>Velanzo</title>', '    <link>' + seo.site + '</link>',
    '    <description>Velanzo clothing in Pakistan</description>',
    ...items, '  </channel>', '</rss>', '',
  ].join('\n');
}
