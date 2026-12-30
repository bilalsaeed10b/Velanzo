/* ============================================================
   Velanzo - Checkout (Cash on Delivery).
   Orders go through the Supabase `place_order` RPC: the server computes
   prices and shipping (client input is never trusted for totals).
   ============================================================ */
window.LUNA.onReady(async function () {
  const root = document.querySelector('[data-checkout]');
  if (new URLSearchParams(location.search).get('design') !== '1') return checkout();
  root.querySelector('[data-co-loading]').textContent = 'Loading Custom Designs...';
  try {
    const studio = await import('./designer.js?v=newyear27');
    studio.start(root,checkout);
  } catch (err) {
    console.error(err);
    root.innerHTML = '<div class="co-done"><h1>Preview unavailable</h1><p>Please check your connection or send your design via <a href="https://wa.me/923141385681">WhatsApp</a> or <a href="https://www.instagram.com/velanzoclothing/">Instagram</a>.</p><button class="btn" onclick="location.reload()">Try again</button></div>';
  }
});

function checkout(custom) {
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
  const shipping = 200; // Server calculates the final amount.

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
  let directItem = custom?.item || null;
  if (custom) {
    const heading = form.querySelector('.co-head');
    heading.innerHTML = '<h2>Your design</h2><button class="co-edit" type="button">Edit design</button>';
    heading.querySelector('button').onclick = () => { if (!submitBtn.disabled) custom.edit(); };
  } else if (params.has('buy')) {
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
  const subtotal = () => directItem ? (getProduct(directItem.id).price + (custom?.fee || 0)) * directItem.qty : Store.subtotal();
  const saving = () => window.VZSale.saving(subtotal(), directItem ? directItem.qty : Store.cartCount());
  let displayedSaving = 0;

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
        num_items: directItem ? directItem.qty : Store.cartCount(), value: subtotal() - saving(), currency: 'PKR',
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
    if (custom) {
      const {design,item,fee}=custom;
      itemsEl.insertAdjacentHTML('beforeend',`
        <div class="co-sum-row"><span>Printing (${formatPrice(fee)} each)</span><span>${formatPrice(fee*item.qty)}</span></div>
        <img class="design-proof" src="data:image/jpeg;base64,${design.preview}" alt="Your final print placement">
        ${design.settings.source==='estimate' ? '<p class="co-note"><b>Estimated back view.</b> Actual cut, details and colour may vary.</p>' : ''}
        <label><input type="checkbox" data-approve> I approve this ${design.settings.side} print and its placement.</label>`);
    }
    syncCity();
  }

  function renderTotals() {
    const sub = subtotal();
    displayedSaving = saving();
    const promo = root.querySelector('[data-co-sale]');
    promo.style.display = displayedSaving ? 'flex' : 'none';
    promo.lastElementChild.textContent = '−' + formatPrice(displayedSaving);
    const balance = sub - displayedSaving;
    const total = formatPrice(balance + shipping);
    root.querySelector('[data-co-subtotal]').textContent = formatPrice(sub);
    root.querySelector('[data-co-shipping]').textContent = '+' + formatPrice(shipping);
    root.querySelector('[data-co-balance]').textContent = formatPrice(balance);
    root.querySelector('[data-co-total]').textContent = total;
    if (!submitBtn.disabled) submitBtn.textContent = `Place Order · ${total}`;
  }

  function syncCity() {
    otherWrap.hidden = citySel.value !== '__other';
    form.city_other.required = !otherWrap.hidden;
    renderTotals();
  }

  // The cart can arrive asynchronously for a signed-in shopper.
  renderSummary();
  window.addEventListener('vz:sale', () => {
    if (document.contains(form) && !submitBtn.disabled) renderTotals();
  });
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
    if (displayedSaving !== saving()) {
      renderTotals();
      return showError('The offer has changed. Please check your updated total and submit again.');
    }
    errEl.hidden = true;
    if (custom && !form.querySelector('[data-approve]').checked) {
      form.querySelector('[data-approve]').focus();
      return showError('Please approve your design before placing the order.');
    }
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
    const eventId = custom?.design.key || ((window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'ev-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    window.LUNA.logShopping?.('checkout_submit');
    const tracking = window.LUNA.excludeMeta?.() !== false || window.LUNA.attribution?.exclude_meta
      ? { ...window.LUNA.attribution, exclude_meta: true }
      : { ...window.LUNA.attribution, event_id: eventId, fbp: cookie('_fbp'), fbc: cookie('_fbc'), url: location.href.split('?')[0] };
    try {
      const order = {
        p_name: name, p_email: email, p_phone: phone, p_address: address, p_city: city,
        p_items: items.map((i) => ({ id: i.id, size: i.size, color: i.color, qty: i.qty })),
        p_payment: 'cod',
      };
      if (custom) order.p_items[0].design = custom.design;
      const place = (body) => window.LUNA.api(custom ? '/rest/v1/rpc/place_design_order' : '/rest/v1/rpc/place_order', { method: 'POST', body: JSON.stringify(body) });
      let result;
      try {
        result = await place({ ...order, p_tracking: { ...tracking, sale_saving: displayedSaving } });
      } catch (err) {
        // Database not yet updated for the Conversions API (schema13): place the order without it.
        if (custom || displayedSaving || !/p_tracking|PGRST202|Could not find the function/i.test(err.message || '')) throw err;
        result = await place(order);
      }
      const bought = order.p_items.map((i) => ({ id: i.id, quantity: i.qty }));
      if (custom) { custom.finish(); custom=null; }
      if (!directItem) Store.clearCart();
      window.LUNA.track('Purchase', {
        content_ids: bought.map((i) => i.id), contents: bought, content_type: 'product',
        num_items: bought.reduce((n, i) => n + i.quantity, 0), value: result.total, currency: 'PKR', order_id: result.order_number,
      }, tracking.exclude_meta ? { exclude_meta: true } : { eventID: eventId });


      root.innerHTML = `<div class="co-done">
        <h1 class="sec-title">Order received</h1>
        <p class="co-note">Thank you, ${esc(name)}. Your order is pending confirmation. Please save your order number.</p>
        <div class="co-num">${esc(result.order_number)}</div>
        ${result.discount ? `<p>You saved ${formatPrice(result.discount)} in the New Year Sale.</p>` : ''}
        <p>Total <b>${formatPrice(result.total)}</b> · Cash on delivery <b>${formatPrice(result.total - result.shipping)}</b></p>
        <p class="co-note">We’ll confirm by phone or WhatsApp once we receive the delivery fee.</p>
        <div data-wallet aria-live="polite"><p class="co-note">You can also check payment instructions under Track Your Order.</p></div>
        <p class="co-note">Need help? <a href="https://wa.me/923141385681" target="_blank" rel="noopener noreferrer">WhatsApp</a> · <a href="tel:+923141385681">Call us</a></p>
        <p style="color:var(--ink-2);font-size:var(--fs-sm)">Check your order before you pay. Free 7-day returns.</p>
        <a class="btn btn--lg" style="margin-top:1.5rem" href="${trackLink(result.order_number, email)}">Track Your Order</a>
      </div>`;
      window.scrollTo({ top: 0 });
      // A failed lookup must never turn a successful checkout into a retry.
      const slot = root.querySelector('[data-wallet]');
      Promise.resolve().then(() => window.LUNA.api('/rest/v1/rpc/track_order', {
        method: 'POST', body: JSON.stringify({p_order_number: result.order_number, p_email: email}),
      })).then(order => window.showDeliveryPayment?.(slot, order)).catch(() => {
        slot.textContent = 'Payment details unavailable. Track your order or contact us before paying.';
      });
    } catch (err) {
      window.LUNA.logShopping?.('checkout_error');
      submitBtn.disabled = false;
      renderSummary();
      showError(err.message || 'Could not place order. Please try again.');
    }
  });
  if (custom) return next => {
    custom=next;
    directItem=next.item;
    renderSummary();
  };
}
