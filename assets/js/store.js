/* ============================================================
   Luna - Client-side store (cart + wishlist, localStorage-backed)
   Emits 'luna:change' on window whenever state mutates.
   ============================================================ */
(function () {
  const CART_KEY = 'luna.cart.v1';
  const WISH_KEY = 'luna.wishlist.v1';

  // A full or disabled storage area should never make a confirmed order
  // look like a failed purchase. Keep the bag in this tab when possible.
  const read = (k) => {
    for (const area of ['sessionStorage', 'localStorage']) {
      try {
        const items = JSON.parse(window[area].getItem(k));
        if (Array.isArray(items)) return items;
      } catch {}
    }
    return [];
  };
  function write(k, value) {
    const text = JSON.stringify(value);
    try {
      localStorage.setItem(k, text);
    } catch {
      try { sessionStorage.setItem(k, text); }
      catch { window.LUNA.toast?.('Enable browser storage to keep your bag between pages.'); }
      return;
    }
    try { sessionStorage.removeItem(k); } catch {}
  }

  const state = {
    cart: read(CART_KEY),     // [{ id, size, color, qty }]
    wishlist: read(WISH_KEY), // [ id ]
  };

  const notify = () => window.dispatchEvent(new CustomEvent('luna:change'));
  function emit() {
    notify();
    pushRemote();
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
    get cart() { return state.cart; },
    get wishlist() { return state.wishlist; },

    cartCount() { return state.cart.reduce((n, i) => n + i.qty, 0); },
    wishCount() { return state.wishlist.length; },

    subtotal() {
      return state.cart.reduce((sum, i) => {
        const p = window.LUNA.getProduct(i.id);
        return sum + (p ? p.price * i.qty : 0);
      }, 0);
    },

    addToCart(id, { size = null, color = null, qty = 1 } = {}) {
      const key = (x) => `${x.id}|${x.size}|${x.color}`;
      const line = { id, size, color, qty };
      const existing = state.cart.find((i) => key(i) === key(line));
      if (qtyOf(id) + qty > maxQty(id)) { capMsg(id); return false; }
      if (existing) existing.qty += qty;
      else state.cart.push(line);
      write(CART_KEY, state.cart);
      emit();
      const p = window.LUNA.getProduct && window.LUNA.getProduct(id);
      if (p && window.LUNA.track) window.LUNA.track('AddToCart', { content_ids: [id], content_name: p.name, content_type: 'product', value: p.price * qty, currency: 'PKR' });
      return true;
    },

    updateQty(index, delta) {
      const item = state.cart[index];
      if (!item) return;
      if (delta > 0 && qtyOf(item.id, item) + item.qty + delta > maxQty(item.id)) { capMsg(item.id); return; }
      item.qty += delta;
      if (item.qty <= 0) state.cart.splice(index, 1);
      write(CART_KEY, state.cart);
      emit();
    },

    removeFromCart(index) {
      state.cart.splice(index, 1);
      write(CART_KEY, state.cart);
      emit();
    },

    clearCart() {
      state.cart.length = 0;
      write(CART_KEY, state.cart);
      emit();
    },

    isWished(id) { return state.wishlist.includes(id); },

    toggleWish(id) {
      const i = state.wishlist.indexOf(id);
      if (i > -1) state.wishlist.splice(i, 1);
      else state.wishlist.push(id);
      write(WISH_KEY, state.wishlist);
      emit();
      return this.isWished(id);
    },
  };

  window.LUNA = window.LUNA || {};
  window.LUNA.Store = Store;

  /* ---------- Account sync: saved cart + wishlist ----------
     When signed in, the bag/wishlist live in the `carts` table
     (one row per user, guarded by RLS) and follow the customer
     across devices. Local storage stays the source while guest. */
  let syncedUserId = null;
  let pullVersion = 0;
  let pushTimer;

  async function pullRemote(user) {
    const version = ++pullVersion;
    const sb = window.LUNA.sb;
    if (syncedUserId !== user?.id) {
      clearTimeout(pushTimer);
      syncedUserId = null;
    }
    if (!sb || !user) return;
    try {
      const { data, error } = await sb.from('carts').select('items, wishlist').eq('user_id', user.id).maybeSingle();
      if (version !== pullVersion) return;
      if (error) throw error;
      if (data) {
        if (!state.cart.length && Array.isArray(data.items) && data.items.length) {
          state.cart.push(...data.items);
          write(CART_KEY, state.cart);
        }
        if (!state.wishlist.length && Array.isArray(data.wishlist) && data.wishlist.length) {
          state.wishlist.push(...data.wishlist);
          write(WISH_KEY, state.wishlist);
        }
      }
      syncedUserId = user.id;
      notify();
      // Restoring an unchanged cart or refreshing the catalog is a read.
      // Save only when the guest bag or wishlist contributed local changes.
      const items = data?.items || [];
      const wishlist = data?.wishlist || [];
      const sameCart = items.length === state.cart.length && state.cart.every((line, i) =>
        ['id', 'size', 'color', 'qty'].every((key) => line[key] === items[i]?.[key]));
      const sameWishlist = wishlist.length === state.wishlist.length && state.wishlist.every((id, i) => id === wishlist[i]);
      if (!sameCart || !sameWishlist) pushRemote();
    } catch (e) {
      console.warn('Luna: cart sync failed', e);
    }
  }

  function pushRemote() {
    const sb = window.LUNA.sb;
    const user = window.LUNA.user;
    if (!sb || !user || syncedUserId !== user.id) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      sb.from('carts').upsert({
        user_id: user.id,
        items: state.cart,
        wishlist: state.wishlist,
        updated_at: new Date().toISOString(),
      }).then(({ error }) => { if (error) console.warn('Luna: cart save failed', error.message); });
    }, 700);
  }

  window.addEventListener('luna:auth', (e) => pullRemote(e.detail));
  // A cached session can resolve before this deferred script runs.
  if (window.LUNA.user) pullRemote(window.LUNA.user);

  // Drop bag/wishlist entries whose product no longer exists in the
  // catalog (e.g. deleted in the admin panel). Only when the catalog
  // actually loaded - never wipe the bag on a network failure.
  if (window.LUNA.ready) window.LUNA.ready.then(() => {
    if (!window.LUNA.live || !window.LUNA.products.length) return;
    const known = (id) => !!window.LUNA.getProduct(id);
    const cartLen = state.cart.length, wishLen = state.wishlist.length;
    for (let i = state.cart.length - 1; i >= 0; i--) if (!known(state.cart[i].id)) state.cart.splice(i, 1);
    for (let i = state.wishlist.length - 1; i >= 0; i--) if (!known(state.wishlist[i])) state.wishlist.splice(i, 1);
    if (cartLen !== state.cart.length || wishLen !== state.wishlist.length) {
      write(CART_KEY, state.cart);
      write(WISH_KEY, state.wishlist);
      emit();
    }
  });
})();
