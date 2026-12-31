const test = require('node:test');
const assert = require('node:assert/strict');
const { hasPhotoReviews, realLifeGallery } = require('../assets/js/catalog.js');

test('only photo reviews enable the customer panel, independently of admin uploads', () => {
  assert.equal(hasPhotoReviews(null), false);
  assert.equal(hasPhotoReviews({ reviews: [] }), false);
  const data = { real_life_images: ['store.webp'], reviews: [{ body: 'Great fit', photos: [] }] };
  assert.equal(hasPhotoReviews(data), false);
  data.reviews.push({ photos: ['approved-id'] });
  assert.equal(hasPhotoReviews(data), true);
  data.real_life_images = [];
  assert.equal(hasPhotoReviews(data), true);
});

test('the gallery hides when empty and links each thumbnail to its full image', () => {
  assert.equal(realLifeGallery('Tee', []), '');
  assert.equal(realLifeGallery('Tee', undefined), '');
  const html = realLifeGallery('A & B', ['/hoodie.o.webp', '/back.o.jpg']);
  assert.equal((html.match(/data-life-photo/g) || []).length, 2);
  assert.match(html, /href="\/hoodie\.o\.webp"/);
  assert.match(html, /src="\/hoodie\.o\.sm\.webp"/);
  assert.match(html, /src="\/back\.o\.sm\.jpg"/);
  assert.match(html, /A &amp; B in real life, photo 2 of 2/);
});
