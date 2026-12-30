const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const admin = { id: '2f875952-22b6-44c4-85a5-a9ba0996e3f3' };
const sessionKey = 'sb-shop-auth-token';
const conversions = ['AddToCart', 'InitiateCheckout', 'Purchase'];

function storefront(authReady = Promise.resolve(null)) {
  const pixel = [], storage = new Map();
  const listeners = {}, scripts = [];
  const context = vm.createContext({
    URL, URLSearchParams, crypto: require('node:crypto').webcrypto,
    location: new URL('https://example.org/checkout.html'),
    navigator: { userAgent: 'test' }, screen: { width: 400 },
    localStorage: { getItem: k => storage.get(k) ?? null, removeItem: k => storage.delete(k) },
    sessionStorage: { getItem: () => null, setItem() {} },
    document: { querySelector: () => null, addEventListener() {}, cookie: '_fbp=browser; _fbc=click' },
    addEventListener(name, fn) { listeners[name] = fn; }, scrollTo() {}, setTimeout: () => 1, clearTimeout() {},
    fetch: async () => ({ ok: true, text: async () => '' }),
    LUNA_SUPABASE: { url: 'https://shop.example.org', anonKey: 'test' },
    LUNA: { authReady },
  });
  context.window = context;
  context.document.createElement = () => ({});
  context.document.head = { appendChild(script) {
    scripts.push(script.src);
    context.fbq.callMethod = (...args) => pixel.push(args);
  } };
  const load = name => vm.runInContext(readFileSync(require.resolve('../assets/js/' + name + '.js'), 'utf8'), context);
  load('meta');
  load('data');
  load('analytics');
  return { context, L: context.LUNA, load, pixel, storage, listeners, scripts };
}

test('admin page, product and custom events never load the Pixel, even during session restore', async () => {
  const restore = Promise.withResolvers();
  const { L, pixel, scripts } = storefront(restore.promise);
  const pending = [...conversions, 'ViewContent', 'Lead', 'Contact'].map(name => L.track(name));
  L.logShopping('select_size');
  L.logShopping('buy_now');
  assert.equal(scripts.length, 0);
  L.user = admin;
  restore.resolve(admin);
  await Promise.all(pending);
  await L.track('AnyFutureEvent');
  assert.equal(scripts.length, 0);
  assert.equal(pixel.length, 0);
  for (const account of [null, { id: 'customer' }]) {
    L.user = account;
    for (const name of conversions) await L.track(name);
    assert.deepEqual(pixel.slice(-3).map(p => p[1]), conversions);
  }
});

test('guest tracking starts once and signing in elsewhere revokes a loaded Pixel', async () => {
  const { L, storage, pixel, listeners, scripts } = storefront();
  L.logShopping('select_size');
  await L.track('ViewContent');
  assert.equal(scripts.length, 1);
  assert.deepEqual(pixel.map(p => p[1]), ['1481007437569774', 'PageView', 'SelectSize', 'ViewContent']);
  storage.set(sessionKey, JSON.stringify({ user: admin }));
  listeners.storage({ key: sessionKey });
  L.logShopping('buy_now');
  for (const name of [...conversions, 'ViewContent']) await L.track(name);
  assert.deepEqual(pixel.slice(4), [['consent', 'revoke']]);
});

test('storefront sign-out clears the dashboard staff flag for future visits', async () => {
  const { context, L, storage, load } = storefront();
  let change;
  storage.set('vz:notrack', '1');
  context.CustomEvent = CustomEvent;
  context.dispatchEvent = () => {};
  context.supabase = { createClient: () => ({ auth: {
    onAuthStateChange(fn) { change = fn; },
    getSession: async () => ({ data: { session: { user: admin } } }),
  } }) };
  load('auth');
  await L.authReady;
  change('SIGNED_IN', { user: admin });
  assert.equal(L.excludeMeta(), true);
  change('SIGNED_OUT', null);
  assert.equal(storage.has('vz:notrack'), false);
  assert.equal(L.excludeMeta(), false);
});

// Exercise the real submit handler with a local form and a stubbed order RPC.
async function submitOrder(signedIn) {
  const { L, context, load, storage, pixel } = storefront();
  if (signedIn) storage.set(sessionKey, JSON.stringify({ user: admin }));
  let submit, order;
  const field = { value: 'Lahore', addEventListener() {}, remove() {}, style: {}, lastElementChild: {} };
  const form = {
    city_other: field, elements: { namedItem: () => field }, querySelector: () => field,
    querySelectorAll: () => [], addEventListener(name, fn) { if (name === 'submit') submit = fn; },
  };
  const root = { querySelector: s => s === '[data-co-form]' ? form : field };
  context.document.querySelector = () => root;
  context.VZSale = { saving: () => 0 };
  context.FormData = class {
    get(k) { return { name: 'Test Shopper', email: 'shopper@example.org', phone: '03000000000', address: '123 Street' }[k]; }
  };
  Object.assign(L, {
    Store: { cart: [{ id: 'a', qty: 1 }], subtotal: () => 1000, cartCount: () => 1, clearCart() {} },
    formatPrice: String, esc: String, bagImage: () => '', getProduct: () => ({ name: 'Shirt', price: 1000 }),
    api: async (path, opts) => {
      order = JSON.parse(opts.body);
      storage.delete(sessionKey); // Sign out before the order confirmation arrives.
      return { total: 1200, shipping: 200, order_number: 'TEST' };
    },
  });
  load('checkout');
  await new Promise(setImmediate);
  await submit({ preventDefault() {} });
  assert.match(root.innerHTML, /Order received/);
  return { tracking: order.p_tracking, pixel };
}

test('admin checkout excludes the server purchase and keeps the exclusion through confirmation', async () => {
  const { tracking, pixel } = await submitOrder(true);
  assert.equal(tracking.exclude_meta, true);
  assert.equal(tracking.fbp, undefined);
  assert.equal(tracking.fbc, undefined);
  assert.equal(pixel.length, 0);
});

test('guest checkout still sends matching browser and server purchase IDs', async () => {
  const { tracking, pixel } = await submitOrder(false);
  assert.equal(tracking.exclude_meta, undefined);
  assert.equal(tracking.fbp, 'browser');
  assert.equal(tracking.fbc, 'click');
  assert.deepEqual(pixel.map(p => p[1]), ['1481007437569774', 'PageView', 'InitiateCheckout', 'Purchase']);
  assert.ok(tracking.event_id);
  assert.equal(pixel.at(-1)[3].eventID, tracking.event_id);
});
