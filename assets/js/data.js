/* ============================================================
   Velanzo - Live inventory from Supabase. If a refresh fails,
   keep the storefront snapshots readable and disable checkout.
   Pages that need catalog data must boot via LUNA.onReady(fn).
   ============================================================ */
(function () {
  // Live arrays - consumers keep references to these, so they are
  // mutated in place (never reassigned) when data arrives.
  const products = [];
  const categories = [{ slug: 'all', label: 'All' }];

  const cfg = window.LUNA_SUPABASE || {};
  const live = !!(cfg.url && cfg.anonKey && !String(cfg.url).includes('YOUR-') && !String(cfg.anonKey).includes('YOUR-'));

  // Minimal REST client (anon key only - safe to expose; RLS guards writes).
  async function api(path, opts = {}) {
    let res;
    try {
      res = await fetch(cfg.url + path, {
      ...opts,
      headers: {
        apikey: cfg.anonKey,
        Authorization: 'Bearer ' + cfg.anonKey,
        'Content-Type': 'application/json',
        ...(opts.headers || {}),
      },
      });
    } catch (e) {
      throw new Error('Connection problem - please check your internet and try again.');
    }
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try { msg = JSON.parse(text).message || text; } catch {}
      throw new Error(msg || `Request failed (${res.status})`);
    }
    return text ? JSON.parse(text) : null;
  }

  async function loadLive() {
    const signal = AbortSignal.timeout?.(15000);
    // Keep live prices and inventory on every catalog read. Only the product
    // page renders descriptions and size charts.
    const cardFields = 'id,name,category_slug,fit,dept,price,compare_at,badge,colors,sizes,images,image_colors,sold_out,stock,fabric_type,gsm';
    const fields = document.querySelector('[data-pdp]') ? cardFields + ',description,size_chart' : cardFields;
    const [prows, crows] = await Promise.all([
      api(`/rest/v1/products?active=is.true&select=${fields}&order=position.asc,created_at.desc`, { signal }),
      api('/rest/v1/categories?select=slug,name&order=position.asc', { signal }),
    ]);
    products.length = 0;
    prows.forEach((r) => products.push(window.LUNA.fromRow(r)));
    categories.splice(0, categories.length, ...window.LUNA.catalogCategories(crows, products));
    // Re-render badges/drawers that may have rendered before data arrived.
    window.dispatchEvent(new CustomEvent('luna:change'));
  }

  /* ---------- Ready gate: DOM parsed + catalog resolved ---------- */
  const domReady = new Promise((resolve) => {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => resolve());
    else resolve();
  });
  // Information pages don't need an inventory round trip for an empty bag.
  let needsProducts = !!document.querySelector('[data-new-in], [data-grid], [data-pdp], [data-checkout], [data-acc-root]');
  if (!needsProducts) {
    try {
      const saved = (key) => JSON.parse(sessionStorage.getItem(key) || localStorage.getItem(key) || 'null');
      const bag = saved('luna.bag.v2.guest');
      const hasItems = bag?.cart?.length || bag?.wishlist?.length;
      needsProducts = !!hasItems ||
        !!localStorage.getItem('sb-' + new URL(cfg.url).hostname.split('.')[0] + '-auth-token');
    } catch { needsProducts = true; }
  }
  const dataReady = !needsProducts ? Promise.resolve() : live
    ? loadLive().catch((e) => { window.LUNA_LOAD_FAILED = true; console.warn('Luna: catalog unavailable.', e); })
    : Promise.resolve(console.warn('Luna: Supabase not configured - catalog is empty. See SETUP.md.'));

  window.LUNA = window.LUNA || {};
  window.LUNA.products = products;
  window.LUNA.categories = categories;
  window.LUNA.getProduct = (id) => products.find((p) => p.id === id);
  window.LUNA.live = live;
  window.LUNA.api = api;
  window.LUNA.ready = Promise.all([domReady, dataReady]);
  window.LUNA.onReady = (fn) => window.LUNA.ready.then(fn);
  // Match the storefront account, never the contact email entered at checkout.
  // The saved session also covers early checkout renders and guest tabs where
  // the SDK wasn't loaded when another tab signed in.
  const excludedUserId = '2f875952-22b6-44c4-85a5-a9ba0996e3f3';
  window.LUNA.excludeMetaConversions = () => {
    if (window.LUNA.user?.id === excludedUserId) return true;
    try {
      const key = 'sb-' + new URL(cfg.url).hostname.split('.')[0] + '-auth-token';
      return JSON.parse(localStorage.getItem(key))?.user?.id === excludedUserId;
    } catch { return false; }
  };

  const conversions = new Set(['AddToCart', 'InitiateCheckout', 'Purchase']);
  window.LUNA.track = async (event, data, opts) => {
    try {
      if (conversions.has(event)) {
        if (opts?.exclude_meta || window.LUNA.excludeMetaConversions()) return;
        await window.LUNA.authReady;
        if (window.LUNA.excludeMetaConversions()) return;
      }
      window.fbq?.('track', event, data || {}, opts || {});
    } catch {} // A blocked pixel must never interrupt shopping.
  };
})();
