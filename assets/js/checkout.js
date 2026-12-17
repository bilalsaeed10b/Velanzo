/* ============================================================
   Velanzo - Checkout (Cash on Delivery).
   Orders go through the Supabase `place_order` RPC: the server computes
   prices and shipping (client input is never trusted for totals).
   ============================================================ */
window.LUNA.onReady(function () {
  const { Store, getProduct, formatPrice, esc } = window.LUNA;
  const root = document.querySelector('[data-checkout]');
  if (!root) return;
  root.querySelector('[data-co-loading]').remove();
  if (!window.LUNA.live || window.LUNA_LOAD_FAILED) {
    root.innerHTML = `<div class="co-done"><h1 class="sec-title">We couldn’t load your bag</h1>
      <p>Check your connection and try again. Your items are saved.</p>
      <button class="btn" onclick="location.reload()">Try again</button></div>`;
    return;
  }
  const SHIPPING_OUT_OF_CITY = 200; // display only - the server applies the real fee
  const shippingFor = (city) => (/karachi/i.test(city || '') ? 0 : SHIPPING_OUT_OF_CITY);

  const trackLink = (o, e) => `track.html?o=${encodeURIComponent(o)}&e=${encodeURIComponent(e)}`;

  /* ---------- Checkout form ---------- */
  const itemsEl = root.querySelector('[data-co-items]');
  const form = root.querySelector('[data-co-form]');
  const errEl = root.querySelector('[data-co-error]');
  const submitBtn = root.querySelector('[data-co-submit]');
  const citySel = form.querySelector('[data-co-city]');
  const otherWrap = form.querySelector('[data-co-other]');

  // A direct purchase is independent of the saved bag. Only carry the
  // selection in the URL and resolve product details from live inventory.
  const params = new URLSearchParams(location.search);
  let directItem = null;
  if (params.has('buy')) {
    const product = getProduct(params.get('buy'));
    const size = params.get('size');
    const color = product?.colors.find((c) => c.id === params.get('color'));
    if (!product || product.soldOut || !product.sizes.includes(size) || (product.hasColors && !color)) {
      const href = product ? window.LUNA.productPath(product) : 'collection.html';
      root.innerHTML = `<div class="co-done"><h1 class="sec-title">This selection is unavailable</h1>
        <a class="btn" href="${esc(href)}">${product ? 'View product' : 'Continue shopping'}</a></div>`;
      return;
    }
    directItem = { id: product.id, size, color: product.hasColors ? color.name : null, qty: 1 };
    const heading = form.querySelector('.co-head');
    heading.innerHTML = `<h2>Your order</h2><a class="co-edit" href="${esc(window.LUNA.productPath(product))}">Change selection</a>`;
  }
  const orderItems = () => directItem ? [directItem] : Store.cart;
  const subtotal = () => directItem ? getProduct(directItem.id).price : Store.subtotal();

  const currentCity = () => (citySel.value === '__other' ? form.city_other.value.trim() : citySel.value);

  let checkoutStarted = false;
  function renderSummary() {
    const cart = orderItems();
    form.hidden = !cart.length;
    root.querySelector('[data-co-empty]').hidden = !!cart.length;
    errEl.hidden = true;
    if (!cart.length) {
      if (checkoutStarted) window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (!checkoutStarted) {
      checkoutStarted = true;
      window.LUNA.track('InitiateCheckout', {
        content_ids: cart.map((i) => i.id), content_type: 'product',
        num_items: directItem ? 1 : Store.cartCount(), value: subtotal(), currency: 'PKR',
      });
    }
    itemsEl.innerHTML = cart.map((item) => {
      const p = getProduct(item.id);
      if (!p) return '';
      return `<div class="co-line">
        <img src="${esc(window.LUNA.bagImage(p, item))}" alt="" />
        <div style="flex:1">
          <div>${esc(p.name)}</div>
          <small>${esc([item.size, item.color].filter(Boolean).join(' · '))} × ${item.qty}</small>
        </div>
        <div>${formatPrice(p.price * item.qty)}</div>
      </div>`;
    }).join('');
    syncCity();
  }

  function renderTotals() {
    const sub = subtotal();
    const city = currentCity();
    const ship = city.length >= 2 ? shippingFor(city) : null;
    const total = ship === null ? null : formatPrice(sub + ship);
    root.querySelector('[data-co-subtotal]').textContent = formatPrice(sub);
    root.querySelector('[data-co-shipping]').textContent = ship === null ? 'Select your city' : ship ? formatPrice(ship) : 'Free';
    root.querySelector('[data-co-total]').textContent = total || '—';
    if (!submitBtn.disabled) submitBtn.textContent = total ? `Place Order · ${total}` : 'Place Order';
  }

  function syncCity() {
    otherWrap.hidden = citySel.value !== '__other';
    form.city_other.required = !otherWrap.hidden;
    renderTotals();
  }

  // The cart can arrive asynchronously for a signed-in shopper.
  renderSummary();
  window.addEventListener('luna:change', () => {
    if (!directItem && document.contains(form) && !submitBtn.disabled) renderSummary();
  });
  citySel.addEventListener('change', () => {
    syncCity();
    if (!otherWrap.hidden) form.city_other.focus();
    else clearError(form.city_other);
  });
  form.city_other.addEventListener('input', renderTotals);

  function setCity(city) {
    if (!city || citySel.value) return;
    const opt = [...citySel.options].find((o) => o.value.toLowerCase() === city.toLowerCase());
    if (opt) citySel.value = opt.value;
    else { citySel.value = '__other'; form.city_other.value = city; }
    syncCity();
  }

  // Signed-in customers get their saved details pre-filled.
  window.LUNA.authReady.then(async (user) => {
    if (!user || !window.LUNA.sb || !document.contains(form)) return;
    if (!form.email.value) form.email.value = user.email || '';
    const { data } = await window.LUNA.sb.from('profiles').select('full_name,phone,address,city').eq('user_id', user.id).maybeSingle();
    if (!data || !document.contains(form)) return;
    const nameField = form.elements.namedItem('name');
    if (!nameField.value) nameField.value = data.full_name || '';
    if (!form.phone.value) form.phone.value = data.phone || '';
    if (!form.address.value) form.address.value = data.address || '';
    setCity(data.city);
  });

  function showError(msg) {
    errEl.textContent = msg;
    errEl.hidden = false;
    errEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function clearError(field) {
    if (!field.hasAttribute('aria-invalid')) return;
    document.getElementById(field.id + '-error')?.remove();
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
  const steps = new Set();
  form.addEventListener('input', (e) => {
    clearError(e.target);
    const step = ['city_select', 'city_other', 'address'].includes(e.target.name)
      ? 'checkout_delivery' : 'checkout_contact';
    if (!steps.has(step)) {
      steps.add(step);
      window.LUNA.logShopping?.(step);
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const items = orderItems();
    if (submitBtn.disabled || !items.length) return;
    errEl.hidden = true;
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const email = String(fd.get('email') || '').trim();
    const phone = String(fd.get('phone') || '').trim();
    const address = String(fd.get('address') || '').trim();
    const city = currentCity();
    const invalid = [
      [form.elements.namedItem('name'), name.length < 2, 'Enter your full name.'],
      [form.phone, phone.replace(/\D/g, '').length < 10, 'Enter a phone number with at least 10 digits.'],
      [form.email, !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), 'Enter a valid email, for example you@example.com.'],
      [form.address, address.length < 5, 'Include your house or flat number, street and area.'],
      [citySel.value === '__other' ? form.city_other : citySel, city.length < 2, 'Choose or enter your city.'],
    ].filter(([, failed]) => failed);
    form.querySelectorAll('[aria-invalid]').forEach(clearError);
    if (invalid.length) {
      window.LUNA.logShopping?.('checkout_error');
      for (const [field, , message] of invalid) {
        const note = document.createElement('p');
        note.className = 'co-error';
        note.id = field.id + '-error';
        note.textContent = message;
        field.after(note);
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', note.id);
      }
      const first = invalid[0][0];
      first.focus({ preventScroll: true });
      first.scrollIntoView({ block: 'center' });
      return;
    }

    // Bag lines that can't be ordered any more (sold out / not enough stock).
    const qtyById = {};
    items.forEach((i) => { qtyById[i.id] = (qtyById[i.id] || 0) + i.qty; });
    for (const id of Object.keys(qtyById)) {
      const p = getProduct(id);
      if (!p) return showError('An item is unavailable. Please refresh your bag.');
      if (p.soldOut) return showError(`"${p.name}" is sold out. Please remove it from your bag.`);
      if (p.stock != null && qtyById[id] > p.stock) return showError(`Only ${p.stock} of "${p.name}" left. Please reduce the quantity in your bag.`);
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Placing order…';
    // Meta Conversions API: same event_id for the browser pixel and the server event (deduplication)
    const cookie = (n) => (document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')) || [])[1] || '';
    const eventId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'ev-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    window.LUNA.logShopping?.('checkout_submit');
    const tracking = { ...window.LUNA.attribution, event_id: eventId, fbp: cookie('_fbp'), fbc: cookie('_fbc'), url: location.href.split('?')[0] };
    try {
      const order = {
        p_name: name, p_email: email, p_phone: phone, p_address: address, p_city: city,
        p_items: items.map((i) => ({ id: i.id, size: i.size, color: i.color, qty: i.qty })),
        p_payment: 'cod',
      };
      const place = (body) => window.LUNA.api('/rest/v1/rpc/place_order', { method: 'POST', body: JSON.stringify(body) });
      let result;
      try {
        result = await place({ ...order, p_tracking: tracking });
      } catch (err) {
        // Database not yet updated for the Conversions API (schema13): place the order without it.
        if (!/p_tracking|PGRST202|Could not find the function/i.test(err.message || '')) throw err;
        result = await place(order);
      }
      const bought = order.p_items.map((i) => ({ id: i.id, quantity: i.qty }));
      if (!directItem) Store.clearCart();
      window.LUNA.track('Purchase', {
        content_ids: bought.map((i) => i.id), contents: bought, content_type: 'product',
        num_items: bought.reduce((n, i) => n + i.quantity, 0), value: result.total, currency: 'PKR', order_id: result.order_number,
      }, { eventID: eventId });


      root.innerHTML = `<div class="co-done">
        <h1 class="sec-title">Order Placed</h1>
        <p style="color:var(--ink-2);margin-top:1rem">Thank you, ${esc(name)}. A confirmation has been emailed to you. Save your order number:</p>
        <div class="co-num">${esc(result.order_number)}</div>
        <p style="color:var(--ink-2)">Total: <b>${formatPrice(result.total)}</b>${result.shipping ? ` (incl. ${formatPrice(result.shipping)} shipping)` : ''} - Cash on Delivery</p>
        <p style="color:var(--ink-2);font-size:var(--fs-sm)">Check your order before you pay. Free 7-day returns.</p>
        <a class="btn btn--lg" style="margin-top:1.5rem" href="${trackLink(result.order_number, email)}">Track Your Order</a>
      </div>`;
      window.scrollTo({ top: 0 });
    } catch (err) {
      window.LUNA.logShopping?.('checkout_error');
      submitBtn.disabled = false;
      renderSummary();
      showError(err.message || 'Could not place order. Please try again.');
    }
  });
});
