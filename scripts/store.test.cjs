const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const source = readFileSync(require.resolve('../assets/js/store.js'), 'utf8');
const line = (id, qty = 1) => ({ id, qty, size: 'L', color: 'Blue' });

function openPage({ storage = new Map(), account = null, rows = {}, active = ['a', 'b'] } = {}) {
  const listeners = {};
  const writes = [];
  let timer;
  const localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  const LUNA = {
    user: account ? { id: account } : null,
    getProduct: (id) => active.includes(id) ? { id, price: 10 } : undefined,
    sb: {
      from(table) {
        assert.equal(table, 'carts');
        return {
          select() { return this; },
          eq(key, id) { this.id = id; return this; },
          async maybeSingle() { return { data: await rows[this.id] }; },
          async upsert(row) { writes.push(structuredClone(row)); return {}; },
        };
      },
    },
  };
  const window = {
    LUNA, localStorage,
    addEventListener(type, fn) { listeners[type] = fn; },
    dispatchEvent(event) { listeners[event.type]?.(event); },
  };
  runInNewContext(source, {
    window, localStorage, CustomEvent, console,
    sessionStorage: { getItem: () => null, removeItem() {} },
    setTimeout(fn) { timer = fn; return 1; },
    clearTimeout() { timer = null; },
  });
  return {
    store: LUNA.Store, writes,
    auth(id) {
      LUNA.user = id ? { id } : null;
      return listeners['luna:auth']({ detail: LUNA.user });
    },
    async settle() {
      await new Promise(setImmediate);
      timer?.();
      timer = null;
      await new Promise(setImmediate);
    },
  };
}

test('stale IDs cannot inflate badges or shift remove and quantity controls', async () => {
  const active = [];
  const storage = new Map([
    ['luna.cart.v1', JSON.stringify([line('hidden', 13), line('a', '1')])],
    ['luna.wishlist.v1', JSON.stringify(['a', ...Array(9).fill('hidden')])],
  ]);
  const { store, settle } = openPage({ storage, active });
  await settle();
  assert.equal(store.cartCount(), 0);
  assert.equal(store.wishCount(), 0);
  active.push('a');
  assert.equal(store.cartCount(), 1);
  assert.equal(store.wishCount(), 1);
  assert.equal(store.cart.length, 1);
  store.updateQty(0, 1);
  assert.equal(store.subtotal(), 20);
  store.removeFromCart(0);
  assert.equal(store.cartCount(), 0);
});

test('account restore ignores unowned browser data and filters late results', async () => {
  const storage = new Map([['luna.cart.v1', JSON.stringify([line('b')])]]);
  const rows = { first: { items: [line('removed', 13), line('a')], wishlist: ['removed', 'a', 'a'] } };
  const page = openPage({ account: 'first', rows, storage });
  await page.settle();
  assert.equal(page.store.cartCount(), 1);
  assert.equal(page.store.cart[0].id, 'a');
  assert.equal(page.store.wishCount(), 1);
  assert.equal(page.writes.length, 0);
  await page.auth('second');
  assert.equal(page.store.cartCount(), 0);
  assert.equal(page.store.wishCount(), 0);
  await page.auth(null);
  const guest = openPage({ storage });
  await guest.settle();
  assert.equal(guest.store.cartCount(), 0);
});

test('an untouched legacy guest bag cannot seed a different signed-in account', async () => {
  const storage = new Map([
    ['luna.cart.v1', JSON.stringify([line('a')])],
    ['luna.wishlist.v1', JSON.stringify(['b'])],
  ]);
  const page = openPage({ storage });
  await page.settle();
  assert.equal(page.store.cartCount(), 1);
  await page.auth('second');
  await page.settle();
  assert.equal(page.store.cartCount(), 0);
  assert.equal(page.store.wishCount(), 0);
  assert.equal(page.writes.length, 0);
});

test('sign-out ignores late reads and cancels queued saves', async () => {
  const pending = Promise.withResolvers();
  const page = openPage({ rows: { first: pending.promise } });
  const read = page.auth('first');
  await page.auth(null);
  pending.resolve({ items: [line('a')], wishlist: ['b'] });
  await read;
  assert.equal(page.store.cartCount(), 0);
  assert.equal(page.store.wishCount(), 0);
  await page.auth('second');
  page.store.addToCart('b');
  await page.auth(null);
  await page.settle();
  assert.equal(page.writes.length, 0);
  assert.equal(page.store.cartCount(), 0);
});

test('guest selections merge once and a reload after checkout keeps the bag empty', async () => {
  const storage = new Map();
  const rows = { first: { items: [line('a')], wishlist: ['a'] } };
  const page = openPage({ storage, rows });
  await page.settle();
  page.store.addToCart('a', line('a'));
  page.store.toggleWish('b');
  await page.auth('first');
  await page.settle();
  assert.equal(page.store.cartCount(), 1);
  assert.equal(page.store.wishCount(), 2);
  assert.equal(page.writes.length, 1);
  page.store.clearCart();
  const next = openPage({ storage, rows, account: 'first' });
  await next.settle();
  assert.equal(next.store.cartCount(), 0);
  assert.equal(next.store.wishCount(), 2);
  assert.equal(next.writes[0].items.length, 0);
});
