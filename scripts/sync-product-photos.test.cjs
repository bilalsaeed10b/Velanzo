const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { optimize, sourceKey } = require('./sync-product-photos.cjs');

test('matches both uploaders and keeps shop-project URLs distinct', () => {
  const site = 'https://storefront.supabase.co';
  const storage = '/storage/v1/object/public/';
  const object = 'product-images/products/example.o.webp';
  const shop = 'https://shop.supabase.co' + storage + 'item-images/items/m1abc-123abc.jpg';
  assert.equal(sourceKey(site + storage + object, site), object);
  assert.equal(sourceKey(shop, site), shop);
  assert.equal(sourceKey(shop.replace('shop.supabase.co', 'another.supabase.co'), site), shop.replace('shop.', 'another.'));
  assert.equal(sourceKey(shop.replace('shop.supabase.co', 'example.com'), site), null);
});

test('uploads, repeated syncs and replacements under the same URL', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'velanzo-photo-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const frame = color => sharp({ create: { width: 1800, height: 1200, channels: 3, background: color } }).png().toBuffer();
  let bytes = await frame('red');
  let version = '"first"';
  let downloaded = 0;
  t.mock.method(global, 'fetch', async (_source, { headers }) => {
    if (headers['If-None-Match'] === version) return new Response(null, { status: 304 });
    downloaded++;
    return new Response(bytes, { headers: { etag: version } });
  });

  const url = 'https://example.test/storage/v1/object/public/inventory/from-shop-app.png';
  const first = await optimize(url, undefined, directory);
  assert.equal(first.full, 1350);
  assert.equal(first.small, 800);
  assert.deepEqual(await optimize(url, first, directory), first);
  assert.equal(downloaded, 1);

  version = '"replacement"';
  bytes = await frame('blue');
  const replacement = await optimize(url, first, directory);
  assert.notEqual(replacement.file, first.file);
  assert.equal(downloaded, 2);
  for (const entry of [first, replacement]) {
    const meta = await sharp(await fs.readFile(path.join(directory, entry.file + '.o.webp'))).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, entry.full);
    assert.equal(meta.height, 900);
  }

  await fs.unlink(path.join(directory, replacement.file + '.o.sm.webp'));
  await optimize(url, replacement, directory);
  assert.equal(downloaded, 3);
  assert.equal((await sharp(await fs.readFile(path.join(directory, replacement.file + '.o.sm.webp'))).metadata()).width, 800);

  version = '"animated"';
  bytes = await sharp([await frame('red'), await frame('blue')], { join: { animated: true } })
    .gif({ delay: [200, 200] }).toBuffer();
  const animated = await optimize(url, replacement, directory);
  const metadata = await sharp(await fs.readFile(path.join(directory, animated.file + '.o.webp')), { animated: true }).metadata();
  assert.equal(metadata.pages, 2);
  assert.deepEqual(metadata.delay, [200, 200]);
});
