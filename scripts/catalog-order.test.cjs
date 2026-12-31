const { test } = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../assets/js/catalog.js');

test('creation time takes priority over manual position and badge', () => {
  assert.equal(catalog.productOrder.split(',')[0], 'created_at.desc');
  const products = Array.from({ length: 15 }, (_, id) => ({
    id, badge: id ? 'new' : null, position: 15 - id, compareAt: id % 2 ? 1200 : null,
  }));
  const { featured, more } = catalog.homeSelection(products);
  assert.deepEqual(featured, products.slice(0, 8));
  assert.deepEqual(more, products.slice(8));
});

test('collection and sale filtering retain newest-first source order', () => {
  const items = [
    { category: 'shirts', soldOut: true, compareAt: 2000 },
    { category: 'jeans', soldOut: false },
    { category: 'shirts', soldOut: false, compareAt: 1400 },
  ];
  assert.deepEqual(catalog.collectionItems(items, 'all'), items);
  for (const slug of ['shirts', 'sale']) {
    assert.deepEqual(catalog.collectionItems(items, slug), [items[0], items[2]]);
  }
});
