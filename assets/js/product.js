/* ============================================================
   Luna - Product detail page
   ============================================================ */
window.LUNA.onReady(function () {
  const { products, getProduct, formatPrice, productCardHTML, Store, I, esc } = window.LUNA;
  const qs = new URLSearchParams(location.search);
  const ref = (qs.get('ref') || (location.pathname.match(/-([0-9a-f]{8})\.html$/) || [])[1] || '').toLowerCase();
  const id = window.VZ_PRODUCT_ID || qs.get('id') || '';
  const p = getProduct(id) || (ref ? products.find((x) => String(x.id).toLowerCase().startsWith(ref)) : null);
  const root = document.querySelector('[data-pdp]');
  if (!root) return;
  // Old links (product.html?id=...) -> the product's own page, so Google indexes one URL per product.
  // A short ref is the 404 fallback before the daily build. Render it here
  // instead of redirecting back to a potentially missing static file.
  if (p && id && !window.VZ_PRODUCT_ID && /\/product\.html$/.test(location.pathname)) {
    qs.delete('id');
    qs.delete('ref');
    location.replace('/' + window.LUNA.productPath(p) + (qs.size ? '?' + qs : '') + location.hash);
    return;
  }
  if (!p && window.LUNA_LOAD_FAILED) {
    if (root.querySelector('[data-snapshot]')) {
      root.insertAdjacentHTML('afterbegin', '<p class="catalog-notice">Live stock is unavailable. <button class="pill" onclick="location.reload()">Retry</button></p>');
      return;
    }
    root.innerHTML = `<div class="empty-note" style="text-align:center;padding:4rem 1rem">
      <h1 class="sec-title">${esc(window.VZ_PRODUCT_NAME || 'Loading product')}</h1>
      <p style="color:var(--ink-2);margin:1rem 0 2rem">We couldn't load this product right now. Please refresh the page.</p>
      <button class="btn btn--lg" onclick="location.reload()">Refresh</button></div>`;
    return;
  }
  if (!p) {
    document.getElementById('ld-page')?.remove();
    document.title = 'Product not found | Velanzo';
    const nr = document.createElement('meta'); nr.name = 'robots'; nr.content = 'noindex'; document.head.appendChild(nr);
    const old = document.head.querySelector('meta[name="robots"]:not([content="noindex"])'); if (old) old.remove();
    root.innerHTML = `<div class="empty-note" style="text-align:center;padding:4rem 1rem">
      <h1 class="sec-title">Product not found</h1>
      <p style="color:var(--ink-2);margin:1rem 0 2rem">It may have been removed or the store is still being set up.</p>
      <a class="btn btn--lg" href="collection.html">Browse Collection</a></div>`;
    return;
  }

  const seo = window.LUNA.seo.productSEO(p, window.LUNA.categories);
  const sel = { color: '', colorId: null, size: null }; // color set once the gallery inits
  const hasSizes = (p.sizes || []).length > 0;
  const hasDiscount = p.compareAt && p.compareAt > p.price;
  const purchaseButtons = p.soldOut
    ? '<button class="btn btn--lg" disabled>Sold Out</button>'
    : `<button type="button" class="btn btn--lg btn--outline" data-add>Add to Bag</button>
       <button type="button" class="btn btn--lg" data-buy>Buy Now</button>`;

  function priceHTML() {
    return hasDiscount
      ? `<b>${formatPrice(p.price)}</b><del>${formatPrice(p.compareAt)}</del>`
      : `<b>${formatPrice(p.price)}</b>`;
  }

  root.innerHTML = `
    <nav class="crumb container" aria-label="Breadcrumb" style="padding-inline:0">
      <a href="/">Home</a> / <a href="collection.html">Men’s Clothing</a> /
      ${seo.category ? `<a href="${window.LUNA.collectionPath(seo.category.slug)}">${esc(seo.category.label)}</a> /` : ''}
      <b aria-current="page">${esc(seo.name)}</b>
    </nav>
    <div class="pdp">
      <div class="pdp__gallery">
        <div class="pdp__thumbwrap">
          <div class="pdp__thumbs" data-thumbs></div>
          <button type="button" class="pdp__thumbnav" data-thumb-next hidden aria-label="More images">${I.chevR}</button>
        </div>
        <div class="pdp__main" data-stage>
          <div class="pdp__track" data-track></div>
        </div>
      </div>
      <div class="pdp__details">
        ${p.badge === 'new' && !p.soldOut ? '<span class="eyebrow">New Arrival</span>' : ''}
        <h1 class="pdp__title">${esc(seo.name)}</h1>
        <p class="pdp__sub">${esc(p.subtitle)}</p>
        <div class="pdp__price">${priceHTML()}${window.LUNA.offerTag(p)}</div>
        ${p.description ? `<p class="pdp__intro">${esc(p.description.split(/\n|(?<=[.!?]) /)[0])}</p>` : ''}
        <a class="pdp__rating" href="#reviews" data-rating hidden></a>

        <span class="pdp__label" ${p.hasColors ? '' : 'style="display:none"'}>Color: <span data-color-name></span></span>
        <div class="swatches" data-swatches ${p.hasColors ? '' : 'style="display:none"'}></div>

        ${hasSizes ? `<span class="pdp__label pdp__sizehead">Select Size${p.sizeChart ? '<button type="button" class="pdp__sclink" data-sc-open>Size Chart</button>' : ''}</span>
        <div class="sizes" data-sizes role="group" aria-label="Size">
          ${p.sizes.map((s) => `<button class="size" aria-pressed="false" data-size="${esc(s)}">${esc(s)}</button>`).join('')}
        </div>
        <p class="pdp__size-error" role="alert" hidden>Please choose a size to continue.</p>` : ''}
        ${window.LUNA.productDetails(p)}

        ${!p.soldOut && p.stock != null && p.stock < 6 ? `<p class="pdp__stock">Only ${p.stock} left in stock</p>` : ''}
        <div class="pdp__actions">
          ${purchaseButtons}
          <button class="iconbtn iconbtn--square ${Store.isWished(p.id) ? 'is-active' : ''}" data-wish-btn aria-label="Wishlist">${I.heart.replace('<svg', '<svg fill="none" stroke="currentColor" stroke-width="1.6"')}</button>
        </div>

        <h2 class="pdp__policies-title">Policies</h2>
        <p class="pdp__assure">${I.truck}<span>Usually arrives <strong>2–4 working days</strong> after confirmation.<br>PKR 200 delivery across Pakistan</span></p>
        <p class="pdp__assure">${I.shield}Cash on delivery · Check before you pay</p>
        <p class="pdp__assure">${I.refresh}<a href="returns.html">7-day Free Returns</a></p>
        <p class="pdp__assure">${I.support}<a href="https://wa.me/923141385681?text=${encodeURIComponent('I have a question about ' + p.name + ' ' + location.origin + '/' + window.LUNA.productPath(p))}" target="_blank" rel="noopener noreferrer">Ask about this item on WhatsApp</a></p>

        <div class="accordion">
          ${p.description ? accordion('Description', esc(p.description).replace(/\n/g, '<br>')) : ''}
          ${accordion('Care', 'Check the garment label for fabric details and washing instructions. Wash similar colours together.')}

          ${accordion('Delivery & Returns', 'Remote areas may take longer. Request a free return or an exchange within 7 days of delivery. Keep items unworn, unwashed and undamaged with original tags and packaging. Exchanges depend on stock. <a href="shipping.html">Delivery details</a> · <a href="returns.html">Returns policy</a>')}
        </div>
      </div>
    </div>

    ${p.soldOut ? '' : `<div class="pdp-buybar" hidden>
      <div><b>${formatPrice(p.price)}</b><small data-selection></small></div>
      ${purchaseButtons}
    </div>`}
    <div class="product-photos" data-product-photos hidden>
      <section class="reviews" id="reviews" data-reviews hidden>
        <div class="sec-head reviews__head"><h2 class="sec-title">Customer Reviews</h2></div>
        <div class="reviews__summary" data-review-summary></div>
        <div class="reviews__list" data-review-list></div>
      </section>
    </div>

    <section class="section container" data-outfit-section hidden>
      <div class="sec-head"><h2 class="sec-title">Complete the Look</h2></div>
      <div class="grid-products" data-outfit></div>
    </section>
    <section class="section container" data-similar-section>
      <div class="sec-head"><h2 class="sec-title">You May Also Like</h2></div>
      <div class="grid-products" data-related></div>
    </section>
    <section class="section container" data-history-section hidden>
      <div class="sec-head"><h2 class="sec-title">Recently Viewed</h2></div>
      <div class="grid-products" data-history></div>
    </section>
  `;

  // Size chart dialog
  if (p.sizeChart) {
    const sc = p.sizeChart;
    const dlg = document.createElement('dialog');
    dlg.className = 'sc-dialog';
    dlg.innerHTML = `<div class="sc-dialog__head"><span tabindex="-1" autofocus>Size Chart</span><button type="button" aria-label="Close" data-sc-close>✕</button></div>
      <div class="sc-dialog__body"><h3>${esc(p.name)}</h3><div class="sc-scroll"><table class="sc-table">
        <tr>${sc.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
        ${sc.rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}
      </table></div><p class="sc-note">All measurements in inches.</p></div>`;
    document.body.appendChild(dlg);
    root.querySelector('[data-sc-open]').addEventListener('click', () => dlg.showModal());
    dlg.querySelector('[data-sc-close]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  }

  function accordion(title, body) {
    return `<div class="accordion__item">
      <button class="accordion__head" aria-expanded="false">${title} ${I.plus}</button>
      <div class="accordion__body"><p>${body}</p></div>
    </div>`;
  }

  // Wishlist button state
  const wishBtn = root.querySelector('[data-wish-btn]');
  wishBtn.dataset.wish = p.id;
  wishBtn.classList.toggle('is-active', Store.isWished(p.id));

  // Each gallery slot holds a main photo and optional alternate color photos.
  const stage = root.querySelector('[data-stage]');
  const track = root.querySelector('[data-track]');
  const thumbsEl = root.querySelector('[data-thumbs]');
  const nextBtn = root.querySelector('[data-thumb-next]');
  const swatchEl = root.querySelector('[data-swatches]');
  const nameEl = root.querySelector('[data-color-name]');
  const allColorIds = p.hasColors ? p.colors.map((c) => c.id) : [];
  // Photos not tagged with a colour still let the customer pick any of the product's colours.
  const groups = ((p.mainGroups && p.mainGroups.length)
    ? p.mainGroups
    : [{ url: p.images[0], mainColorId: null, byColor: {}, colorIds: [] }])
    .map((g) => (g.colorIds.length ? g : { ...g, colorIds: allColorIds }));
  const set = groups; // one carousel slide per slot (drag code reads set.length)
  let cur = 0;

  const colorObj = (id) => p.colors.find((c) => c.id === id) || null;
  // the colour selected within each slot (defaults to the slot's main colour)
  const pick = groups.map((g) => g.mainColorId || g.colorIds[0] || null);
  const colorKey = (value) => String(value).trim().toLowerCase().replace(/[\s_-]+/g, '-');
  const requested = qs.get('color') || qs.get('colour');
  const advertised = requested && p.hasColors && (p.colors.find((c) => c.id === requested)
    || p.colors.find((c) => colorKey(c.name) === colorKey(requested)));
  const initial = advertised ? Math.max(0, groups.findIndex((g) => g.byColor[advertised.id])) : 0;
  if (advertised) pick[initial] = advertised.id;
  const slotImage = (i) => groups[i].byColor[pick[i]] || groups[i].url;

  track.innerHTML = groups.map((g, i) =>
    `<div class="pdp__slide"><img src="${esc(i ? window.LUNA.thumb(slotImage(i)) : slotImage(i))}" srcset="${i ? '' : esc(window.LUNA.srcset(slotImage(i)))}" sizes="${window.LUNA.gallerySizes}" alt="${esc(p.name)} — ${esc(colorObj(pick[i])?.name || 'view ' + (i + 1))}" width="600" height="800" draggable="false"${i ? ' loading="lazy"' : ' fetchpriority="high"'}></div>`).join('');
  thumbsEl.innerHTML = groups.map((g, i) =>
    `<button type="button" class="pdp__thumb" data-thumb="${i}"><img src="${esc(window.LUNA.thumb(slotImage(i)))}" alt="${esc(p.name)} view ${i + 1}" width="600" height="800" loading="lazy"></button>`).join('');
  [...thumbsEl.children].forEach((btn) => btn.addEventListener('click', () => goTo(+btn.dataset.thumb, true)));

  function refreshSlot(i) {
    const src = slotImage(i);
    const s = track.children[i] && track.children[i].querySelector('img');
    const t = thumbsEl.children[i] && thumbsEl.children[i].querySelector('img');
    if (s && s.getAttribute('src') !== src) {
      s.srcset = window.LUNA.srcset(src);
      s.src = src;
      s.alt = p.name + ' — ' + (colorObj(pick[i])?.name || 'view ' + (i + 1));
    }
    if (t && t.getAttribute('src') !== window.LUNA.thumb(src)) t.src = window.LUNA.thumb(src);
  }
  const selection = root.querySelector('[data-selection]');
  function updateSelection() {
    if (selection) selection.textContent = [sel.color, sel.size].filter(Boolean).join(' · ') || 'Cash on delivery';
  }
  function syncColorLabel() {
    const c = colorObj(pick[cur]);
    sel.colorId = pick[cur];
    sel.color = c ? c.name : '';
    nameEl.textContent = sel.color;
    updateSelection();
    for (const button of swatchEl.children) {
      const active = button.dataset.cid === sel.colorId;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }
  // A color may be a separate slide, an alternate photo, or have no tagged photo.
  swatchEl.innerHTML = allColorIds.map((id) => {
    const c = colorObj(id);
    return `<button class="swatch" data-cid="${esc(id)}" style="background:${esc(c.hex)}" aria-label="${esc(c.name)}" title="${esc(c.name)}"></button>`;
  }).join('');
  swatchEl.addEventListener('click', (e) => {
    const id = e.target.dataset.cid;
    if (!id) return;
    const tagged = groups.findIndex((g) => g.byColor[id]);
    const target = groups[cur].byColor[id] || tagged < 0 ? cur : tagged;
    pick[target] = id;
    goTo(target, true);
    recordSelection('select_color');
  });

  function goTo(i, animate) {
    cur = Math.max(0, Math.min(groups.length - 1, i));
    // Upgrade the selected slide only. Neighbouring slides share the small
    // images already requested by the thumbnail strip.
    if (animate) refreshSlot(cur);
    track.classList.toggle('is-anim', !!animate);
    track.style.transform = `translateX(${-cur * 100}%)`;
    [...thumbsEl.children].forEach((b, bi) => b.classList.toggle('is-active', bi === cur));
    // keep the active thumb in view inside the strip
    const active = thumbsEl.children[cur];
    if (active) {
      // Scroll only the strip. Selecting a swatch must leave the sizes in view.
      const box = thumbsEl.getBoundingClientRect(), thumb = active.getBoundingClientRect();
      thumbsEl.scrollBy(
        Math.min(0, thumb.left - box.left) + Math.max(0, thumb.right - box.right),
        Math.min(0, thumb.top - box.top) + Math.max(0, thumb.bottom - box.bottom)
      );
    }
    syncColorLabel();
  }
  // next button only when the strip overflows by a usable amount (a few px of
  // sub-pixel rounding - e.g. Windows 125% display scaling - must not count)
  function updateThumbNav() {
    const vertical = getComputedStyle(thumbsEl).flexDirection === 'column';
    const over = vertical
      ? thumbsEl.scrollHeight - thumbsEl.clientHeight
      : thumbsEl.scrollWidth - thumbsEl.clientWidth;
    nextBtn.hidden = over <= 4;
  }
  window.addEventListener('resize', updateThumbNav);
  window.addEventListener('load', updateThumbNav);
  goTo(initial, false);
  if (initial) refreshSlot(initial);
  updateThumbNav(); // sync - rAF may never fire in a background tab
  requestAnimationFrame(updateThumbNav); // and re-check once painted

  nextBtn.addEventListener('click', () => {
    const vertical = thumbsEl.scrollHeight > thumbsEl.clientHeight;
    const step = (thumbsEl.children[0] ? (vertical ? thumbsEl.children[0].offsetHeight : thumbsEl.children[0].offsetWidth) : 80) + 10;
    const atEnd = vertical
      ? thumbsEl.scrollTop + thumbsEl.clientHeight >= thumbsEl.scrollHeight - 2
      : thumbsEl.scrollLeft + thumbsEl.clientWidth >= thumbsEl.scrollWidth - 2;
    if (atEnd) thumbsEl.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    else thumbsEl.scrollBy({ top: vertical ? step : 0, left: vertical ? 0 : step, behavior: 'smooth' });
  });

  if (stage) {
    let x0 = 0, y0 = 0, w = 1, dragging = false, axis = null;
    stage.addEventListener('pointerdown', (e) => {
      x0 = e.clientX; y0 = e.clientY; w = stage.clientWidth || 1;
      dragging = true; axis = null;
      track.classList.remove('is-anim');
      stage.classList.add('is-grabbing');
      if (stage.setPointerCapture) stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (!axis && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (axis !== 'x') return;                       // vertical -> let the page scroll
      e.preventDefault();
      // rubber-band resistance at the first/last image
      const d = ((cur === 0 && dx > 0) || (cur === set.length - 1 && dx < 0)) ? dx * 0.35 : dx;
      track.style.transform = `translateX(${-cur * 100 + (d / w) * 100}%)`; // follow finger live
    });
    const end = (e) => {
      if (!dragging) return;
      dragging = false;
      stage.classList.remove('is-grabbing');
      const dx = (e.clientX || x0) - x0;
      if (axis === 'x' && Math.abs(dx) > w * 0.18) goTo(cur + (dx < 0 ? 1 : -1), true);
      else goTo(cur, true);                           // snap back
      axis = null;
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  }

  const sizeBtns = root.querySelectorAll('[data-size]');
  const sizeError = root.querySelector('.pdp__size-error');
  function recordSelection(event) {
    window.LUNA.logShopping?.(event, { product_id: p.id, color: sel.color || null, size: sel.size });
  }
  function selectSize(btn) {
    sizeBtns.forEach((b) => {
      b.classList.toggle('is-active', b === btn);
      b.setAttribute('aria-pressed', String(b === btn));
    });
    sizeError.hidden = true;
    sel.size = btn.dataset.size;
    updateSelection();
  }
  sizeBtns.forEach((btn) => btn.addEventListener('click', () => {
    selectSize(btn);
    if (sizeBtns.length > 1) recordSelection('select_size');
  }));
  const preset = sizeBtns.length === 1 ? sizeBtns[0] : [...sizeBtns].find(b => b.dataset.size === qs.get('size'));
  if (preset) selectSize(preset);

  const bar = root.querySelector('.pdp-buybar');
  if (bar && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      bar.hidden = entry.isIntersecting;
    }, { rootMargin: '-80px 0px 0px' }).observe(root.querySelector('.pdp__actions'));
  }
  function purchase(buyNow) {
    if (hasSizes && !sel.size) {
      sizeError.hidden = false;
      sizeBtns[0].focus({ preventScroll: true });
      root.querySelector('[data-sizes]').scrollIntoView({ block: 'center' });
      return;
    }
    if (p.hasColors && !sel.color) { window.LUNA.toast('Please select a color'); return; }
    if (buyNow) {
      recordSelection('buy_now');
      const params = new URLSearchParams({ buy: p.id, size: sel.size || '', color: sel.colorId || '' });
      location.assign('checkout.html?' + params);
      return;
    }
    if (!Store.addToCart(p.id, { size: sel.size, color: p.hasColors ? sel.color : null, qty: 1 })) return;
    window.LUNA.openDrawer('cart');
  }
  root.querySelectorAll('[data-add]').forEach((btn) => btn.addEventListener('click', () => purchase(false)));
  const buyButtons = root.querySelectorAll('[data-buy]');
  buyButtons.forEach((btn) => btn.addEventListener('click', () => purchase(true)));

  // Replay when the button returns to view or a shopper picks their size.
  if (buyButtons.length && 'IntersectionObserver' in window && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    const observer = new IntersectionObserver(entries => {
      for (const { target, intersectionRatio } of entries) {
        target.classList.toggle('buy-sheen', intersectionRatio >= 0.8);
      }
    }, { threshold: 0.8 });
    buyButtons.forEach(btn => observer.observe(btn));
    sizeBtns.forEach(btn => btn.addEventListener('click', () => {
      for (const buy of buyButtons) {
        const sweep = buy.getAnimations?.({ subtree: true }).find(a => a.animationName === 'buy-sheen');
        if (sweep && sweep.currentTime > 1800) sweep.currentTime = 0;
      }
    }));
  }

  // Wishlist
  wishBtn.addEventListener('click', () => window.LUNA.onWish(wishBtn, p.id));

  // Accordion
  root.querySelectorAll('.accordion__head').forEach((h) => h.addEventListener('click', () => {
    const item = h.parentElement;
    const body = h.nextElementSibling;
    const open = item.classList.toggle('is-open');
    h.setAttribute('aria-expanded', String(open));
    body.style.maxHeight = open ? body.scrollHeight + 'px' : 0;
  }));

  // Rank the live catalog locally and avoid repeating products across sections.
  let recent = [];
  try {
    const ids = JSON.parse(localStorage.getItem('vz:recent') || '[]');
    if (Array.isArray(ids)) recent = [...new Set(ids)].filter((id) => id !== p.id && getProduct(id)).slice(0, 12);
    localStorage.setItem('vz:recent', JSON.stringify([p.id, ...recent].slice(0, 12)));
  } catch {}
  const bottom = (x) => /jeans|trousers|shorts|pants|joggers/i.test(x.category + ' ' + x.name);
  const preferred = new Set([sel.color, ...recent.slice(0, 3).flatMap((id) => getProduct(id).colors.map((c) => c.name))].map(colorKey));
  const score = (x) => 4 * Number(x.category === p.category) + Number(x.fit === p.fit)
    + 2 * Number(x.hasColors && x.colors.some((c) => preferred.has(colorKey(c.name))))
    + 1 / (1 + Math.abs(x.price - p.price));
  function showSuggestions(section, grid, items) {
    const container = root.querySelector(`[data-${grid}]`);
    const ids = items.map((item) => item.id).join(',');
    if (container.dataset.products === ids) return;
    container.dataset.products = ids;
    root.querySelector(`[data-${section}-section]`).hidden = !items.length;
    container.innerHTML = items.map(productCardHTML).join('');
  }
  function recommend() {
    const inBag = new Set(Store.cart.map((item) => item.id));
    const available = products.filter((x) => !x.soldOut && x.id !== p.id && !inBag.has(x.id));
    const ranked = available.sort((a, b) => score(b) - score(a));
    const history = recent.map(getProduct).filter((x) => available.includes(x)).slice(0, 4);
    const outfit = ranked.filter((x) => bottom(x) !== bottom(p) && !history.includes(x)).slice(0, 4);
    const related = ranked.filter((x) => !outfit.includes(x) && !history.includes(x)).slice(0, 4);
    showSuggestions('outfit', 'outfit', outfit);
    showSuggestions('similar', 'related', related);
    showSuggestions('history', 'history', history);
  }
  recommend();
  window.addEventListener('luna:change', recommend);

  window.LUNA.track('ViewContent', { content_ids: [p.id], content_name: p.name, content_type: 'product', value: p.price, currency: 'PKR' });

  const landingSelection = advertised || preset ? { colorId: advertised?.id, size: preset?.dataset.size } : null;
  window.LUNA.setSEO(landingSelection ? window.LUNA.seo.productSEO(p, window.LUNA.categories, null, landingSelection) : seo);
  document.querySelector('meta[property="product:price:amount"]')?.setAttribute('content', String(p.price));
  root.querySelector('[data-rating]').href = location.pathname + location.search + '#reviews';

  /* ---------- Reviews (moderated guest photos, see supabase/schema20-guest-photo-reviews.sql) ---------- */
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>';
  const stars = (r) => `<span class="stars" style="--r:${Math.max(0, Math.min(5, r)) / 5 * 100}%" role="img" aria-label="${r} out of 5 stars"><span>${STAR.repeat(5)}</span><span class="stars__fill">${STAR.repeat(5)}</span></span>`;
  const fmtDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const summaryEl = root.querySelector('[data-review-summary]');
  const listEl = root.querySelector('[data-review-list]');
  const ratingEl = root.querySelector('[data-rating]');
  const panels = root.querySelector('[data-product-photos]');
  const reviews = root.querySelector('[data-reviews]');
  // Keep the first review reachable even before any photos have been published.
  const writeReview = document.createElement('button');
  writeReview.type = 'button';
  writeReview.className = 'btn btn--outline reviews__write';
  writeReview.dataset.reviewOpen = '';
  writeReview.textContent = 'Write a Review';
  root.querySelector('.pdp__details').append(writeReview);

  function enlargePhoto(src, alt) {
    const viewer = document.createElement('dialog');
    viewer.className = 'photo-viewer';
    viewer.setAttribute('aria-label', alt);
    viewer.innerHTML = '<button type="button" aria-label="Close photo">×</button><img>';
    const img = viewer.querySelector('img');
    img.src = src;
    img.alt = alt;
    viewer.onclick = () => viewer.close();
    viewer.onclose = () => viewer.remove();
    document.body.append(viewer);
    viewer.showModal();
  }

  async function loadReviews() {
    let data;
    try {
      data = await window.LUNA.api('/rest/v1/rpc/product_reviews', { method: 'POST', body: JSON.stringify({ p_product_id: p.id }) });
    } catch (e) { data = null; }
    const gallery = window.LUNA.realLifeGallery(seo.name, data?.real_life_images);
    if (gallery) {
      panels.insertAdjacentHTML('afterbegin', gallery);
      panels.querySelectorAll('[data-life-photo]').forEach(link => {
        link.onclick = e => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          enlargePhoto(link.href, link.querySelector('img').alt);
        };
      });
    }
    const hasPhotos = window.LUNA.hasPhotoReviews(data);
    panels.hidden = !gallery && !hasPhotos;
    if (!hasPhotos) return;
    reviews.hidden = false;
    reviews.querySelector('.reviews__head').append(writeReview);
    const count = data.count;
    const avg = Number(data.average);
    ratingEl.hidden = false;
    ratingEl.innerHTML = `${stars(avg)}<span>${avg.toFixed(1)} (${count} review${count > 1 ? 's' : ''})</span>`;
    summaryEl.innerHTML = `<div class="reviews__avg"><b>${avg.toFixed(1)}</b>${stars(avg)}<span>Based on ${count} review${count > 1 ? 's' : ''}</span></div>`;
    listEl.innerHTML = data.reviews.map((r) => `
      <article class="review">
        <div class="review__top">${stars(r.rating)}<time datetime="${esc(r.created_at)}">${fmtDate(r.created_at)}</time></div>
        ${r.body ? `<p class="review__body">${esc(r.body)}</p>` : ''}
        ${(r.photos || []).map((id, i) => `<button type="button" data-review-photo="${esc(id)}" hidden aria-label="Enlarge customer photo ${i+1}" style="margin:8px 8px 8px 0;cursor:zoom-in"><img alt="Customer photo ${i+1}" width="84" height="98" style="object-fit:cover;border-radius:5px"></button>`).join('')}
        <p class="review__by">${esc(r.author)}</p>
      </article>`).join('');
    const loadPhoto = async (button) => {
      try {
        const data = await window.LUNA.api('/rest/v1/rpc/review_photo', {
          method: 'POST', body: JSON.stringify({ p_id: button.dataset.reviewPhoto }),
        });
        if (!data) return;
        const img = button.querySelector('img');
        img.src = 'data:image/jpeg;base64,' + data;
        await img.decode();
        button.hidden = false;
        button.onclick = () => enlargePhoto(img.src, img.alt);
      } catch { /* Leave the text readable if a photo is unavailable. */ }
    };
    const showPhotos = article => article.querySelectorAll('[data-review-photo]').forEach(loadPhoto);
    const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        showPhotos(entry.target);
      }
    }, { rootMargin: '200px' });
    listEl.querySelectorAll('.review').forEach(article => observer ? observer.observe(article) : showPhotos(article));
    // Rich results: only real, published reviews from this page.
    window.LUNA.setSEO({ jsonld: window.LUNA.seo.productSEO(p, window.LUNA.categories, data, landingSelection).jsonld });
  }
  loadReviews();

  // Write-a-review dialog
  const rdlg = document.createElement('dialog');
  rdlg.className = 'quote';
  rdlg.innerHTML = `<form class="quote__form" data-review-form novalidate>
      <div class="quote__head"><h3 tabindex="-1" autofocus>Review this product</h3><button type="button" class="iconbtn" aria-label="Close" data-review-close>&times;</button></div>
      <div class="field"><span class="pdp__label" id="rv-stars-l">Your rating *</span>
        <div class="rate-pick" role="radiogroup" aria-labelledby="rv-stars-l">${[5, 4, 3, 2, 1].map((n) => `<label><input type="radio" name="rating" value="${n}" required><span aria-hidden="true">${STAR}</span><span class="sr-only">${n} star${n > 1 ? 's' : ''}</span></label>`).join('')}</div></div>
      <div class="field"><label class="pdp__label" for="rv-body">Your review (optional)</label><textarea class="textarea" id="rv-body" name="body" maxlength="2000" placeholder="Fit, fabric, quality…"></textarea></div>
      <div class="field">
        <label class="pdp__label" for="rv-photos">Photos *</label>
        <input id="rv-photos" type="file" required multiple accept="image/jpeg,image/png,image/webp" style="width:100%" aria-describedby="rv-hint">
        <small id="rv-hint" class="reviews__note">Add 1 to 3 JPG, PNG or WebP photos, 10 MB each. Only approved photos will be public.</small>
        <div data-previews style="display:flex;gap:10px;flex-wrap:wrap"></div>
      </div>
      <p class="quote__err" data-review-err hidden role="alert"></p>
      <button type="submit" class="btn btn--block">Submit Review</button>
    </form>
    <div class="quote__form" data-review-done hidden>
      <div class="quote__head"><h3>Thank you!</h3><button type="button" class="iconbtn" aria-label="Close" data-review-close>&times;</button></div>
      <p class="quote__sub">We received your review. Our team checks reviews and photos separately before publishing them.</p>
    </div>`;
  document.body.appendChild(rdlg);
  const rform = rdlg.querySelector('[data-review-form]');
  const rerr = rdlg.querySelector('[data-review-err]');
  const picker = rdlg.querySelector('#rv-photos');
  const previews = rdlg.querySelector('[data-previews]');
  const photos = [];
  const sendReview = rform.querySelector('[type="submit"]');
  async function compressPhoto(file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10000000)
      throw Error('Choose a JPG, PNG or WebP up to 10 MB.');
    const image = new Image();
    image.src = URL.createObjectURL(file);
    try { await image.decode(); }
    catch { throw Error('Could not read this photo. Please choose another.'); }
    finally { URL.revokeObjectURL(image.src); }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    for (const edge of [1024, 800, 600, 400]) {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL('image/jpeg', 0.8);
      if (jpeg.startsWith('data:image/jpeg;base64,') && jpeg.length <= 204823) return jpeg;
    }
    throw Error('Please choose a smaller photo.');
  }
  function drawPreviews() {
    picker.required = !photos.length;
    previews.innerHTML = photos.map((src, i) => `<button type="button" aria-label="Remove photo ${i+1}" style="font-size:12px"><img src="${src}" alt="" width="72" height="72" style="display:block;object-fit:cover;border-radius:4px">Remove</button>`).join('');
    previews.querySelectorAll('button').forEach((button, i) => {
      button.onclick = () => { photos.splice(i,1); drawPreviews(); rerr.hidden = true; };
    });
  }
  picker.onchange = async () => {
    const files = [...picker.files];
    picker.value = '';
    picker.disabled = sendReview.disabled = true;
    rerr.hidden = true;
    try {
      if (files.length + photos.length > 3) throw Error('Choose up to 3 photos in total.');
      for (const file of files) photos.push(await compressPhoto(file));
    } catch (e) {
      rerr.textContent = e.message;
      rerr.hidden = false;
    } finally {
      drawPreviews();
      picker.disabled = sendReview.disabled = false;
    }
  };
  writeReview.addEventListener('click', () => {
    rform.hidden = false; rdlg.querySelector('[data-review-done]').hidden = true; rerr.hidden = true;
    rdlg.showModal();
  });
  rdlg.querySelectorAll('[data-review-close]').forEach((b) => b.addEventListener('click', () => rdlg.close()));
  rdlg.addEventListener('click', (e) => { if (e.target === rdlg) rdlg.close(); });
  rform.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = rform.elements;
    const fail = (m, el) => { rerr.textContent = m; rerr.hidden = false; rerr.scrollIntoView({ block: 'nearest' }); if (el) el.focus(); };
    const rating = +(rform.querySelector('input[name="rating"]:checked') || {}).value || 0;
    if (!rating) return fail('Please choose a star rating.');
    if (!photos.length) return fail('Please add at least one photo.', picker);
    const btn = rform.querySelector('[type="submit"]');
    if (btn.disabled) return;
    picker.disabled = previews.inert = btn.disabled = true; btn.textContent = 'Sending…'; rerr.hidden = true;
    try {
      await window.LUNA.api('/rest/v1/rpc/submit_photo_review', {
        method: 'POST',
        body: JSON.stringify({
          p_product_id: p.id,
          p_rating: rating, p_body: f.body.value.trim(),
          p_photos: photos.map(src => src.split(',')[1]),
        }),
      });
      photos.length = 0; drawPreviews();
      rform.reset(); rform.hidden = true;
      rdlg.querySelector('[data-review-done]').hidden = false;
    } catch (err) {
      fail(/rate limit|too many/i.test(err.message) ? 'Too many attempts. Please try again later.' : err.message);
    } finally { picker.disabled = previews.inert = btn.disabled = false; btn.textContent = 'Submit Review'; }
  });
});
