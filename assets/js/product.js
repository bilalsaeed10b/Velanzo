/* ============================================================
   Luna - Product detail page
   ============================================================ */
window.LUNA.onReady(function () {
  const { products, getProduct, formatPrice, productCardHTML, Store, I, esc } = window.LUNA;
  const qs = new URLSearchParams(location.search);
  const ref = (qs.get('ref') || (location.pathname.match(/-([0-9a-f]{8})\.html$/) || [])[1] || '').toLowerCase();
  const id = qs.get('id') || window.VZ_PRODUCT_ID || '';
  const p = getProduct(id) || (ref ? products.find((x) => String(x.id).toLowerCase().startsWith(ref)) : null);
  const root = document.querySelector('[data-pdp]');
  if (!root) return;
  // Old links (product.html?id=...) -> the product's own page, so Google indexes one URL per product.
  if (p && !window.VZ_PRODUCT_ID && /\/product\.html$/.test(location.pathname)) {
    location.replace('/' + window.LUNA.productPath(p) + location.hash);
    return;
  }
  if (!p && window.LUNA_LOAD_FAILED) {
    // Temporary outage: keep the page indexable, ask the visitor to retry.
    root.innerHTML = `<div class="empty-note" style="text-align:center;padding:4rem 1rem">
      <h1 class="sec-title">${esc(window.VZ_PRODUCT_NAME || 'Loading product')}</h1>
      <p style="color:var(--ink-2);margin:1rem 0 2rem">We couldn't load this product right now. Please refresh the page.</p>
      <button class="btn btn--lg" onclick="location.reload()">Refresh</button></div>`;
    return;
  }
  if (!p) {
    const nr = document.createElement('meta'); nr.name = 'robots'; nr.content = 'noindex'; document.head.appendChild(nr);
    const old = document.head.querySelector('meta[name="robots"]:not([content="noindex"])'); if (old) old.remove();
    root.innerHTML = `<div class="empty-note" style="text-align:center;padding:4rem 1rem">
      <h1 class="sec-title">Product not found</h1>
      <p style="color:var(--ink-2);margin:1rem 0 2rem">It may have been removed or the store is still being set up.</p>
      <a class="btn btn--lg" href="collection.html?c=all&dept=men">Browse Collection</a></div>`;
    return;
  }

  const sel = { color: '', colorId: null, size: null }; // color set once the gallery inits
  const hasSizes = (p.sizes || []).length > 0;
  const hasDiscount = p.compareAt && p.compareAt > p.price;

  function priceHTML() {
    return hasDiscount
      ? `<b>${formatPrice(p.price)}</b><del>${formatPrice(p.compareAt)}</del><span class="off">Save ${p.discount}%</span>`
      : `<b>${formatPrice(p.price)}</b>`;
  }

  root.innerHTML = `
    <nav class="crumb container" style="padding-inline:0">
      <a href="index.html">Home</a> / <a href="collection.html?c=all&dept=men">${esc(p.dept)}</a> / <b>${esc(p.name)}</b>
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
        ${hasDiscount
          ? `<span class="eyebrow" style="color:var(--sale)">Save ${p.discount}%</span>`
          : (p.badge === 'new' ? `<span class="eyebrow" style="color:var(--sale)">New Arrival</span>` : '')}
        <h1 class="pdp__title">${esc(p.name)}</h1>
        <p class="pdp__sub">${esc(p.subtitle)}</p>
        <div class="pdp__price">${priceHTML()}</div>
        <a class="pdp__rating" href="#reviews" data-rating hidden></a>

        <span class="pdp__label" ${p.hasColors ? '' : 'style="display:none"'}>Color: <span data-color-name></span></span>
        <div class="swatches" data-swatches ${p.hasColors ? '' : 'style="display:none"'}></div>

        ${hasSizes ? `<span class="pdp__label pdp__sizehead">Select Size${p.sizeChart ? '<button type="button" class="pdp__sclink" data-sc-open>Size Chart</button>' : ''}</span>
        <div class="sizes" data-sizes>
          ${p.sizes.map((s) => `<button class="size" data-size="${esc(s)}">${esc(s)}</button>`).join('')}
        </div>` : ''}

        ${!p.soldOut && p.stock != null && p.stock < 6 ? `<p class="pdp__stock">Only ${p.stock} left in stock</p>` : ''}
        <div class="pdp__actions">
          <button class="btn btn--lg" data-add ${p.soldOut ? 'disabled' : ''}>${I.bag}<span>${p.soldOut ? 'Sold Out' : 'Add to Basket'}</span></button>
          <button class="iconbtn iconbtn--square ${Store.isWished(p.id) ? 'is-active' : ''}" data-wish-btn aria-label="Wishlist">${I.heart.replace('<svg', '<svg fill="none" stroke="currentColor" stroke-width="1.6"')}</button>
        </div>

        <p class="pdp__assure"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>Check before payment and Free 7 day Returns</p>

        <div class="accordion">
          ${accordion('Description', esc(p.description || `A wardrobe staple reimagined. The ${p.name.toLowerCase()} is cut for a ${p.fit.toLowerCase()} and finished with premium, durable fabrication for everyday wear.`))}
          ${accordion('Material & Care', 'Premium cotton-blend. Machine wash cold, tumble dry low, do not bleach. Iron on reverse if needed.')}
          ${accordion('Delivery & Returns', 'Cash on Delivery - check your order before you pay. Free delivery in Karachi, PKR 200 to other cities. Free 7-day returns on unworn items with tags attached.')}
        </div>
      </div>
    </div>

    <section class="section container reviews" id="reviews" data-reviews>
      <div class="sec-head reviews__head">
        <h2 class="sec-title">Customer Reviews</h2>
        <button type="button" class="btn btn--outline reviews__write" data-review-open>Write a Review</button>
      </div>
      <div class="reviews__summary" data-review-summary></div>
      <div class="reviews__list" data-review-list></div>
    </section>

    <section class="section container">
      <div class="sec-head"><h2 class="sec-title">You May Also Like</h2></div>
      <div class="grid-products" data-related></div>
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
      <button class="accordion__head">${title} ${I.plus}</button>
      <div class="accordion__body"><p>${body}</p></div>
    </div>`;
  }

  // Wishlist button state
  const wishBtn = root.querySelector('[data-wish-btn]');
  wishBtn.classList.toggle('is-active', Store.isWished(p.id));

  // Gallery: one slide per gallery slot (main photo). Each slot has its own set
  // of colours - its main photo's colour plus its "color images". The swatches
  // show only the colours of the slot you're viewing; picking one swaps that
  // slot's image in place. Swiping / thumbnails move between slots.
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
  const slotImage = (i) => groups[i].byColor[pick[i]] || groups[i].url;

  track.innerHTML = groups.map((g, i) =>
    `<div class="pdp__slide"><img src="${esc(slotImage(i))}" srcset="${esc(window.LUNA.srcset(slotImage(i)))}" sizes="(min-width: 900px) 50vw, 100vw" alt="${esc(p.name)} view ${i + 1}" width="600" height="800" draggable="false"${i ? ' loading="lazy"' : ' fetchpriority="high"'}></div>`).join('');
  thumbsEl.innerHTML = groups.map((g, i) =>
    `<button type="button" class="pdp__thumb" data-thumb="${i}"><img src="${esc(window.LUNA.thumb(slotImage(i)))}" alt="${esc(p.name)} view ${i + 1}" width="600" height="800" loading="lazy"></button>`).join('');
  [...thumbsEl.children].forEach((btn) => btn.addEventListener('click', () => goTo(+btn.dataset.thumb, true)));

  function refreshSlot(i) {
    const src = slotImage(i);
    const s = track.children[i] && track.children[i].querySelector('img');
    const t = thumbsEl.children[i] && thumbsEl.children[i].querySelector('img');
    if (s) { s.srcset = window.LUNA.srcset(src); s.src = src; }
    if (t) t.src = window.LUNA.thumb(src);
  }
  function syncColorLabel() {
    const c = colorObj(pick[cur]);
    sel.colorId = pick[cur];
    sel.color = c ? c.name : '';
    nameEl.textContent = sel.color;
  }
  function renderSwatches() {
    const g = groups[cur];
    swatchEl.innerHTML = g.colorIds.map((id) => {
      const c = colorObj(id);
      return `<button class="swatch ${id === pick[cur] ? 'is-active' : ''}" data-cid="${esc(id)}" style="background:${esc(c ? c.hex : '#1a1a1a')}" aria-label="${esc(c ? c.name : '')}"></button>`;
    }).join('');
    swatchEl.querySelectorAll('[data-cid]').forEach((b) => b.addEventListener('click', () => {
      pick[cur] = b.dataset.cid;                 // change only the current slot
      refreshSlot(cur);
      syncColorLabel();
      [...swatchEl.children].forEach((s) => s.classList.toggle('is-active', s.dataset.cid === pick[cur]));
    }));
  }

  function goTo(i, animate) {
    cur = Math.max(0, Math.min(groups.length - 1, i));
    track.classList.toggle('is-anim', !!animate);
    track.style.transform = `translateX(${-cur * 100}%)`;
    [...thumbsEl.children].forEach((b, bi) => b.classList.toggle('is-active', bi === cur));
    // keep the active thumb in view inside the strip
    const active = thumbsEl.children[cur];
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    renderSwatches(); // swatches reflect the slot you're now viewing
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
  // Open on the cover slot with its colour selected.
  goTo(0, false);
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

  // Sizes
  root.querySelectorAll('[data-size]').forEach((btn) => btn.addEventListener('click', () => {
    root.querySelectorAll('[data-size]').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    sel.size = btn.dataset.size;
  }));
  // Only one size (e.g. "One Size"): pick it for the customer.
  const sizeBtns = root.querySelectorAll('[data-size]');
  if (sizeBtns.length === 1) sizeBtns[0].click();

  // Add to basket
  root.querySelector('[data-add]').addEventListener('click', () => {
    if (hasSizes && !sel.size) { window.LUNA.toast('Please select a size'); return; }
    if (p.hasColors && !sel.color) { window.LUNA.toast('Please select a color'); return; }
    if (!Store.addToCart(p.id, { size: sel.size, color: p.hasColors ? sel.color : null, qty: 1 })) return;
    window.LUNA.toast('Added to bag');
    window.LUNA.openDrawer('cart');
  });

  // Wishlist
  wishBtn.addEventListener('click', () => window.LUNA.onWish(wishBtn, p.id));

  // Accordion
  root.querySelectorAll('.accordion__head').forEach((h) => h.addEventListener('click', () => {
    const item = h.parentElement;
    const body = h.nextElementSibling;
    const open = item.classList.toggle('is-open');
    body.style.maxHeight = open ? body.scrollHeight + 'px' : 0;
  }));

  // Related
  const related = products.filter((x) => x.category === p.category && x.id !== p.id)
    .concat(products.filter((x) => x.category !== p.category))
    .slice(0, 4);
  root.querySelector('[data-related]').innerHTML = related.map(productCardHTML).join('');

  window.LUNA.track('ViewContent', { content_ids: [p.id], content_name: p.name, content_type: 'product', value: p.price, currency: 'PKR' });

  // SEO: title, description, canonical and Product structured data
  const SITE = 'https://velanzoclothing.com/';
  const abs = (u) => (/^https?:/.test(u) ? u : SITE + String(u).replace(/^\/+/, ''));
  const pageUrl = SITE + window.LUNA.productPath(p);
  const blurb = String(p.description || `${p.fit} fit by Velanzo.`).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const prefix = `${p.name} - PKR ${p.price.toLocaleString('en-PK')}. Cash on Delivery, free 7-day returns. `;
  const room = Math.max(0, 155 - prefix.length);
  const cut = blurb.length > room ? blurb.slice(0, room).replace(/\s+\S*$/, '') + (room ? '…' : '') : blurb;
  const desc = (prefix + cut).trim();
  const seo = {
    title: ((n) => { const t = String(n).replace(/(^|[\s(\/-])([a-z])/g, (m, a, b) => a + b.toUpperCase()); return (t + ' - Buy Online in Pakistan | Velanzo').length <= 65 ? t + ' - Buy Online in Pakistan | Velanzo' : (t + ' in Pakistan | Velanzo').length <= 65 ? t + ' in Pakistan | Velanzo' : t + ' | Velanzo'; })(p.name),
    desc,
    url: pageUrl,
    image: p.images[0] ? abs(p.images[0]) : '',
    jsonld: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Product', name: p.name, sku: p.id, url: pageUrl,
          image: p.images.map(abs), description: p.description || desc,
          brand: { '@type': 'Brand', name: 'Velanzo' },
          ...(p.colors && p.colors.length ? { color: p.colors.map((c) => c.name).join(', ') } : {}),
          size: p.sizes.join(', '),
          offers: {
            '@type': 'Offer', url: pageUrl, priceCurrency: 'PKR', price: p.price,
            itemCondition: 'https://schema.org/NewCondition',
            availability: p.soldOut ? 'https://schema.org/OutOfStock' : (p.stock != null && p.stock < 6 ? 'https://schema.org/LimitedAvailability' : 'https://schema.org/InStock'),
            seller: { '@type': 'Organization', name: 'Velanzo' },
            shippingDetails: {
              '@type': 'OfferShippingDetails',
              shippingRate: { '@type': 'MonetaryAmount', value: 200, currency: 'PKR' },
              shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'PK' },
              deliveryTime: {
                '@type': 'ShippingDeliveryTime',
                handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
                transitTime: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 4, unitCode: 'DAY' },
              },
            },
            hasMerchantReturnPolicy: {
              '@type': 'MerchantReturnPolicy', applicableCountry: 'PK',
              returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
              merchantReturnDays: 7, returnFees: 'https://schema.org/FreeReturn', returnMethod: 'https://schema.org/ReturnByMail',
            },
          },
        },
        {
          '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
            { '@type': 'ListItem', position: 2, name: 'Shop', item: `${SITE}collection.html?c=all&dept=men` },
            { '@type': 'ListItem', position: 3, name: p.name, item: pageUrl },
          ],
        },
      ],
    },
  };
  window.LUNA.setSEO(seo);

  /* ---------- Reviews (verified buyers only; see supabase/schema17-reviews.sql) ---------- */
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>';
  const stars = (r) => `<span class="stars" style="--r:${Math.max(0, Math.min(5, r)) / 5 * 100}%" role="img" aria-label="${r} out of 5 stars"><span>${STAR.repeat(5)}</span><span class="stars__fill">${STAR.repeat(5)}</span></span>`;
  const fmtDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const summaryEl = root.querySelector('[data-review-summary]');
  const listEl = root.querySelector('[data-review-list]');
  const ratingEl = root.querySelector('[data-rating]');

  async function loadReviews() {
    let data;
    try {
      data = await window.LUNA.api('/rest/v1/rpc/product_reviews', { method: 'POST', body: JSON.stringify({ p_product_id: p.id }) });
    } catch (e) { data = null; }
    const count = data ? data.count : 0;
    if (!count) {
      ratingEl.hidden = true;
      summaryEl.innerHTML = '<p class="reviews__empty">No reviews yet. Bought this? Once your order is delivered, you can be the first to review it.</p>';
      listEl.innerHTML = '';
      return;
    }
    const avg = Number(data.average);
    ratingEl.hidden = false;
    ratingEl.innerHTML = `${stars(avg)}<span>${avg.toFixed(1)} (${count} review${count > 1 ? 's' : ''})</span>`;
    summaryEl.innerHTML = `<div class="reviews__avg"><b>${avg.toFixed(1)}</b>${stars(avg)}<span>Based on ${count} verified review${count > 1 ? 's' : ''}</span></div>`;
    listEl.innerHTML = data.reviews.map((r) => `
      <article class="review">
        <div class="review__top">${stars(r.rating)}<time datetime="${esc(r.created_at)}">${fmtDate(r.created_at)}</time></div>
        <p class="review__body">${esc(r.body)}</p>
        <p class="review__by">${esc(r.author)} <span>Verified buyer</span></p>
      </article>`).join('');
    // Rich results: only real, published reviews from this page.
    const prod = seo.jsonld['@graph'][0];
    prod.aggregateRating = { '@type': 'AggregateRating', ratingValue: avg, reviewCount: count, bestRating: 5, worstRating: 1 };
    prod.review = data.reviews.slice(0, 10).map((r) => ({
      '@type': 'Review', author: { '@type': 'Person', name: r.author }, datePublished: String(r.created_at).slice(0, 10),
      reviewBody: r.body, reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
    }));
    window.LUNA.setSEO({ jsonld: seo.jsonld });
  }
  loadReviews();

  // Write-a-review dialog
  const rdlg = document.createElement('dialog');
  rdlg.className = 'quote';
  rdlg.innerHTML = `<form class="quote__form" data-review-form novalidate>
      <div class="quote__head"><h3 tabindex="-1" autofocus>Review this product</h3><button type="button" class="iconbtn" aria-label="Close" data-review-close>&times;</button></div>
      <p class="quote__sub">For customers whose order has been delivered. Use the order number from your confirmation and the phone or email you ordered with.</p>
      <div class="field"><span class="pdp__label" id="rv-stars-l">Your rating *</span>
        <div class="rate-pick" role="radiogroup" aria-labelledby="rv-stars-l">${[5, 4, 3, 2, 1].map((n) => `<label><input type="radio" name="rating" value="${n}" required><span aria-hidden="true">${STAR}</span><span class="sr-only">${n} star${n > 1 ? 's' : ''}</span></label>`).join('')}</div></div>
      <div class="field"><label class="pdp__label" for="rv-order">Order number *</label><input class="input" id="rv-order" name="order" required maxlength="20" placeholder="VZ-XXXXXXXX" autocapitalize="characters" spellcheck="false" /></div>
      <div class="field"><label class="pdp__label" for="rv-contact">Phone or email used at checkout *</label><input class="input" id="rv-contact" name="contact" required maxlength="200" autocomplete="tel" spellcheck="false" /></div>
      <div class="field"><label class="pdp__label" for="rv-name">Your name *</label><input class="input" id="rv-name" name="name" required maxlength="60" autocomplete="name" /><small class="reviews__note">Shown as first name and last initial.</small></div>
      <div class="field"><label class="pdp__label" for="rv-body">Your review *</label><textarea class="textarea" id="rv-body" name="body" required minlength="10" maxlength="2000" placeholder="Fit, fabric, quality…"></textarea></div>
      <p class="quote__err" data-review-err hidden></p>
      <button type="submit" class="btn btn--block">Submit Review</button>
    </form>
    <div class="quote__form" data-review-done hidden>
      <div class="quote__head"><h3>Thank you!</h3><button type="button" class="iconbtn" aria-label="Close" data-review-close>&times;</button></div>
      <p class="quote__sub">Your review has been received and will appear on this page shortly.</p>
    </div>`;
  document.body.appendChild(rdlg);
  const rform = rdlg.querySelector('[data-review-form]');
  const rerr = rdlg.querySelector('[data-review-err]');
  root.querySelector('[data-review-open]').addEventListener('click', () => {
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
    if (!f.order.value.trim()) return fail('Please enter your order number.', f.order);
    if (!f.contact.value.trim()) return fail('Please enter the phone or email you ordered with.', f.contact);
    if (f.name.value.trim().length < 2) return fail('Please enter your name.', f.name);
    if (f.body.value.trim().length < 10) return fail('Please write at least a sentence about the product.', f.body);
    const btn = rform.querySelector('[type="submit"]');
    btn.disabled = true; btn.textContent = 'Sending…'; rerr.hidden = true;
    try {
      await window.LUNA.api('/rest/v1/rpc/submit_review', {
        method: 'POST',
        body: JSON.stringify({
          p_order_number: f.order.value.trim(), p_contact: f.contact.value.trim(), p_product_id: p.id,
          p_name: f.name.value.trim(), p_rating: rating, p_body: f.body.value.trim(),
        }),
      });
      rform.reset(); rform.hidden = true;
      rdlg.querySelector('[data-review-done]').hidden = false;
    } catch (err) {
      fail(/rate limit|too many/i.test(err.message) ? 'Too many attempts. Please try again later.' : err.message);
    } finally { btn.disabled = false; btn.textContent = 'Submit Review'; }
  });
});
