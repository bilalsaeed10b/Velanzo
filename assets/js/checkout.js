/* ============================================================
   Velanzo - Checkout (Cash on Delivery).
   Orders go through the Supabase `place_order` RPC: the server computes
   prices and shipping (client input is never trusted for totals).
   ============================================================ */
window.LUNA.onReady(function () {
  const { Store, getProduct, formatPrice } = window.LUNA;
  const root = document.querySelector('[data-checkout]');
  if (!root) return;
  const cfg = window.LUNA_SUPABASE || {};
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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

  const currentCity = () => (citySel.value === '__other' ? form.city_other.value.trim() : citySel.value);

  function renderSummary() {
    const cart = Store.cart;
    if (!cart.length) {
      root.innerHTML = `<div class="co-done"><h1 class="sec-title">Your bag is empty</h1>
        <a class="btn btn--lg" style="margin-top:1.5rem" href="collection.html?c=all&dept=men">Start Shopping</a></div>`;
      return false;
    }
    itemsEl.innerHTML = cart.map((item) => {
      const p = getProduct(item.id);
      if (!p) return '';
      return `<div class="co-line">
        <img src="${esc(window.LUNA.thumb(p.images[0]))}" alt="" />
        <div style="flex:1">
          <div>${esc(p.name)}</div>
          <small>${esc([item.size, item.color].filter(Boolean).join(' · '))} × ${item.qty}</small>
        </div>
        <div>${formatPrice(p.price * item.qty)}</div>
      </div>`;
    }).join('');
    const sub = Store.subtotal();
    const city = currentCity();
    const ship = city ? shippingFor(city) : 0;
    root.querySelector('[data-co-subtotal]').textContent = formatPrice(sub);
    root.querySelector('[data-co-shipping]').textContent = !city ? '—' : (ship ? formatPrice(ship) : 'Free');
    root.querySelector('[data-co-total]').textContent = formatPrice(sub + ship);
    return true;
  }

  if (!renderSummary()) return;
  window.LUNA.track('InitiateCheckout', {
    content_ids: Store.cart.map((i) => i.id), content_type: 'product',
    num_items: Store.cart.reduce((n, i) => n + i.qty, 0), value: Store.subtotal(), currency: 'PKR',
  });
  window.addEventListener('luna:change', () => { if (Store.cart.length && document.contains(form)) renderSummary(); });
  citySel.addEventListener('change', () => {
    otherWrap.hidden = citySel.value !== '__other';
    if (!otherWrap.hidden) form.city_other.focus();
    renderSummary();
  });
  form.city_other.addEventListener('input', renderSummary);

  function setCity(city) {
    if (!city) return;
    const opt = [...citySel.options].find((o) => o.value.toLowerCase() === city.toLowerCase());
    if (opt) citySel.value = opt.value;
    else { citySel.value = '__other'; otherWrap.hidden = false; form.city_other.value = city; }
    renderSummary();
  }

  // Signed-in customers get their saved details pre-filled.
  window.LUNA.authReady.then(async (user) => {
    if (!user || !window.LUNA.sb || !document.contains(form)) return;
    if (!form.email.value) form.email.value = user.email || '';
    const { data } = await window.LUNA.sb.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
    if (!data || !document.contains(form)) return;
    if (!form.name.value) form.name.value = data.full_name || '';
    if (!form.phone.value) form.phone.value = data.phone || '';
    if (!form.address.value) form.address.value = data.address || '';
    setCity(data.city);
  });

  function showError(msg) {
    errEl.textContent = msg;
    errEl.style.display = 'block';
    errEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.style.display = 'none';

    if (!window.LUNA.live) {
      window.LUNA.toast('Checkout is unavailable right now - please try again later.');
      return;
    }
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const email = String(fd.get('email') || '').trim();
    const phone = String(fd.get('phone') || '').trim();
    const address = String(fd.get('address') || '').trim();
    const city = currentCity();
    if (name.length < 2) return showError('Please enter your name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showError('Please enter a valid email.');
    if (phone.replace(/\D/g, '').length < 10) return showError('Please enter a valid phone number.');
    if (address.length < 5) return showError('Please enter a delivery address.');
    if (city.length < 2) return showError('Please enter your city.');

    // Bag lines that can't be ordered any more (sold out / not enough stock).
    const qtyById = {};
    Store.cart.forEach((i) => { qtyById[i.id] = (qtyById[i.id] || 0) + i.qty; });
    for (const id of Object.keys(qtyById)) {
      const p = getProduct(id);
      if (!p) continue;
      if (p.soldOut) return showError(`"${p.name}" is sold out. Please remove it from your bag.`);
      if (p.stock != null && qtyById[id] > p.stock) return showError(`Only ${p.stock} of "${p.name}" left. Please reduce the quantity in your bag.`);
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Placing order…';
    // Meta Conversions API: same event_id for the browser pixel and the server event (deduplication)
    const cookie = (n) => (document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')) || [])[1] || '';
    const eventId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'ev-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    const tracking = { event_id: eventId, fbp: cookie('_fbp'), fbc: cookie('_fbc'), url: location.href.split('?')[0] };
    try {
      const order = {
        p_name: name, p_email: email, p_phone: phone, p_address: address, p_city: city,
        p_items: Store.cart.map((i) => ({ id: i.id, size: i.size, color: i.color, qty: i.qty })),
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
      const bought = Store.cart.map((i) => ({ id: i.id, quantity: i.qty }));
      Store.clearCart();
      window.LUNA.track('Purchase', {
        content_ids: bought.map((i) => i.id), contents: bought, content_type: 'product',
        num_items: bought.reduce((n, i) => n + i.quantity, 0), value: result.total, currency: 'PKR', order_id: result.order_number,
      }, { eventID: eventId });


      root.innerHTML = `<div class="co-done">
        <h1 class="sec-title">Order Placed</h1>
        <p style="color:var(--ink-2);margin-top:1rem">Thank you, ${esc(name)}. A confirmation has been emailed to you. Save your order number:</p>
        <div class="co-num">${esc(result.order_number)}</div>
        <p style="color:var(--ink-2)">Total: <b>${formatPrice(result.total)}</b>${result.shipping ? ` (incl. ${formatPrice(result.shipping)} shipping)` : ''} - Cash on Delivery</p>
        <p style="color:var(--ink-2);font-size:var(--fs-sm)">Check before payment and Free 7 day Returns.</p>
        <a class="btn btn--lg" style="margin-top:1.5rem" href="${trackLink(result.order_number, email)}">Track Your Order</a>
      </div>`;
      window.scrollTo({ top: 0 });
    } catch (err) {
      showError(err.message || 'Could not place order. Please try again.');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Place Order';
      renderSummary();
    }
  });
});
