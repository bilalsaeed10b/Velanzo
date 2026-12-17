/* Cart and wishlist for the current guest or signed-in customer.
   Both drawers, badges and checkout use the same live catalog view. */
(function () {
  const L = window.LUNA = window.LUNA || {};
  const guestKey = 'luna.bag.v2.guest';
  const accountKey = (id) => 'luna.bag.v2.' + id;
  const emptyBag = () => ({ cart: [], wishlist: [] });
  const notify = () => window.dispatchEvent(new CustomEvent('luna:change'));
  const known = (id) => !!L.getProduct(id);
  let state = emptyBag();
  let owner; // undefined while resolving the session, null for a guest
  let loaded = false;
  let mergeOnLoad = true;
  let revision;
  let version = 0;
  let pushTimer;

  function read(key) {
    for (const area of ['sessionStorage', 'localStorage']) {
      try {
        const data = JSON.parse(window[area].getItem(key));
        if (data !== null) return data;
      } catch {}
    }
    return null;
  }

  function write(key, value) {
    const text = JSON.stringify(value);
    try {
      localStorage.setItem(key, text);
    } catch {
      try { sessionStorage.setItem(key, text); }
      catch { L.toast?.('Enable browser storage to keep your bag between pages.'); }
      return;
    }
    try { sessionStorage.removeItem(key); } catch {}
  }

  function restore(bag) {
    const cart = [];
    for (const line of Array.isArray(bag?.cart) ? bag.cart : []) {
      const qty = Number(line?.qty);
      if (typeof line?.id !== 'string' || !Number.isSafeInteger(qty) || qty < 1 || qty > 20) continue;
      cart.push({ id: line.id, size: line.size ?? null, color: line.color ?? null, qty });
    }
    const ids = Array.isArray(bag?.wishlist) ? bag.wishlist : [];
    return { cart, wishlist: [...new Set(ids.filter((id) => typeof id === 'string'))] };
  }

  const sameVariant = (a, b) => a.id === b.id && a.size === b.size && a.color === b.color;

  // Bring guest selections into an account once. Revisiting a product or
  // signing in again must never multiply its quantity.
  function mergeSelections(bag, additions) {
    for (const line of additions.cart) {
      const existing = bag.cart.find((item) => sameVariant(item, line));
      if (existing) existing.qty = Math.max(existing.qty, line.qty);
      else bag.cart.push(line);
    }
    bag.wishlist = [...new Set([...bag.wishlist, ...additions.wishlist])];
    return bag;
  }

  function save() {
    if (owner) {
      write(accountKey(owner), { ...state, pending: true, merge: mergeOnLoad, revision });
      if (loaded) queuePush();
    } else {
      write(guestKey, state);
    }
    notify();
  }

  // Most units of one product the bag may hold (server allows 20 per line, and stock).
  const maxQty = (id) => {
    const p = window.LUNA.getProduct && window.LUNA.getProduct(id);
    return p && p.stock != null ? Math.min(20, p.stock) : 20;
  };
  const qtyOf = (id, except) => state.cart.reduce((n, i) => n + (i.id === id && i !== except ? i.qty : 0), 0);
  const capMsg = (id) => {
    const p = window.LUNA.getProduct && window.LUNA.getProduct(id);
    const m = maxQty(id);
    if (window.LUNA.toast) window.LUNA.toast(p && p.stock != null && p.stock < 20 ? `Only ${m} left in stock` : `Maximum ${m} per order`);
  };

  const Store = {
    get cart() { return state.cart.filter((line) => known(line.id)); },
    get wishlist() { return state.wishlist.filter(known); },

    cartCount() { return this.cart.reduce((n, i) => n + i.qty, 0); },
    wishCount() { return this.wishlist.length; },

    subtotal() {
      return this.cart.reduce((sum, i) => {
        const p = window.LUNA.getProduct(i.id);
        return sum + (p ? p.price * i.qty : 0);
      }, 0);
    },

    addToCart(id, { size = null, color = null, qty = 1 } = {}) {
      if (!known(id) || !Number.isSafeInteger(qty) || qty < 1) return false;
      const line = { id, size, color, qty };
      const existing = state.cart.find((i) => sameVariant(i, line));
      if (qtyOf(id) + qty > maxQty(id)) { capMsg(id); return false; }
      if (existing) existing.qty += qty;
      else state.cart.push(line);
      save();
      const p = window.LUNA.getProduct && window.LUNA.getProduct(id);
      if (p && window.LUNA.track) window.LUNA.track('AddToCart', { content_ids: [id], content_name: p.name, content_type: 'product', value: p.price * qty, currency: 'PKR' });
      return true;
    },

    updateQty(index, delta) {
      const item = this.cart[index];
      if (!item) return;
      if (delta > 0 && qtyOf(item.id, item) + item.qty + delta > maxQty(item.id)) { capMsg(item.id); return; }
      item.qty += delta;
      if (item.qty <= 0) state.cart.splice(state.cart.indexOf(item), 1);
      save();
    },

    removeFromCart(index) {
      const item = this.cart[index];
      if (!item) return;
      state.cart.splice(state.cart.indexOf(item), 1);
      save();
    },

    clearCart() {
      state.cart.length = 0;
      save();
    },

    isWished(id) { return known(id) && state.wishlist.includes(id); },

    toggleWish(id) {
      if (!known(id)) return false;
      const i = state.wishlist.indexOf(id);
      if (i > -1) state.wishlist.splice(i, 1);
      else state.wishlist.push(id);
      save();
      return this.isWished(id);
    },
  };

  L.Store = Store;

  // Persist pending edits before navigation. In particular, an empty bag after
  // checkout is an intentional edit and must win over an older server copy.
  let writes = Promise.resolve();
  function queuePush() {
    clearTimeout(pushTimer);
    const id = owner;
    const current = version;
    pushTimer = setTimeout(() => {
      writes = writes.then(async () => {
        if (version !== current || L.user?.id !== id) return;
        const snapshot = JSON.stringify(state);
        const { cart, wishlist } = JSON.parse(snapshot);
        const values = { items: cart, wishlist, updated_at: new Date().toISOString() };
        // A different device or tab may have cleared the bag since our read.
        const carts = L.sb.from('carts');
        const query = revision == null
          ? carts.insert({ user_id: id, ...values })
          : carts.update(values).eq('user_id', id).eq('updated_at', revision);
        const { data, error } = await query.select('updated_at').maybeSingle();
        if (version !== current) return;
        if (error?.code === '23505' || error?.code === 'PGRST116' || (!error && !data)) {
          L.toast?.('Your saved bag changed. Please check it and try again.');
          return switchUser(L.user, true);
        }
        if (error) throw error;
        revision = data.updated_at;
        if (JSON.stringify(state) !== snapshot) {
          write(accountKey(id), { ...state, pending: true, merge: false, revision });
          return;
        }
        const pending = read(accountKey(id));
        if (pending?.pending && JSON.stringify(restore(pending)) === snapshot) {
          write(accountKey(id), { ...state, revision });
        }
      }).catch((e) => console.warn('Luna: cart save failed', e));
    }, 700);
  }

  async function switchUser(user, refresh = false) {
    const id = user?.id || null;
    if (id === owner && loaded && !refresh) return;
    const current = ++version;
    clearTimeout(pushTimer);
    const previous = owner;
    owner = id;
    loaded = false;
    revision = undefined;

    if (!id) {
      // The old v1 keys were shared across accounts and have no known owner.
      state = previous ? emptyBag() : restore(read(guestKey));
      if (previous) write(guestKey, state);
      loaded = true;
      notify();
      return;
    }

    const saved = read(accountKey(id));
    revision = saved?.revision;
    const guest = previous ? emptyBag() : restore(read(guestKey));
    state = mergeSelections(saved?.pending ? restore(saved) : emptyBag(), guest);
    mergeOnLoad = !saved?.pending || saved.merge;
    if (guest.cart.length || guest.wishlist.length) {
      write(accountKey(id), { ...state, pending: true, merge: mergeOnLoad, revision });
    }
    if (!previous) write(guestKey, emptyBag());
    notify();

    try {
      const { data, error } = await L.sb.from('carts').select('items, wishlist, updated_at').eq('user_id', id).maybeSingle();
      if (current !== version) return;
      if (error) throw error;
      const remote = restore({ cart: data?.items, wishlist: data?.wishlist });
      const before = JSON.stringify(remote);
      revision = data?.updated_at ?? null;
      if (saved?.pending && saved.revision !== revision && data) {
        state = mergeSelections(remote, guest);
      } else if (mergeOnLoad) state = mergeSelections(remote, state);
      mergeOnLoad = false;
      loaded = true;
      if (JSON.stringify(state) !== before) save();
      else {
        if (saved || guest.cart.length || guest.wishlist.length) write(accountKey(id), { ...state, revision });
        notify();
      }
    } catch (e) {
      console.warn('Luna: cart sync failed', e);
    }
  }

  window.addEventListener('luna:auth', (e) => switchUser(e.detail));
  if (L.user) switchUser(L.user);
  else Promise.resolve(L.authReady).then((user) => {
    if (owner === undefined) switchUser(user);
  });

  // Reconcile other tabs and pages restored by the browser's back button.
  function refreshSaved() {
    if (owner === undefined || !loaded) return;
    const saved = read(owner ? accountKey(owner) : guestKey);
    if (!saved) return;
    if (owner) revision = saved.revision;
    state = restore(saved);
    notify();
  }
  window.addEventListener('storage', (e) => {
    if (e.key === (owner ? accountKey(owner) : guestKey)) {
      clearTimeout(pushTimer);
      refreshSaved();
    }
  });
  window.addEventListener('pageshow', async (e) => {
    if (!e.persisted) return;
    if (L.sb) {
      const { data, error } = await L.sb.auth.getSession();
      if (error) return;
      const user = data.session?.user || null;
      if (user || owner) return switchUser(user, true);
    }
    refreshSaved();
  });
})();
