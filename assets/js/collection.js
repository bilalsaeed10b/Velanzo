/* ============================================================
   Luna - Collection/listing page: tabs, sort, filter, layout
   ============================================================ */
(function () {
  const { products, categories, productCardHTML, esc, I } = window.LUNA;
  const params = new URLSearchParams(location.search);

  const state = {
    category: params.get('c') || 'all',
    dept: params.get('dept') || 'men',
    query: (params.get('q') || '').toLowerCase(),
    saleOnly: params.get('sale') === '1',
    sort: 'featured',
    cols: 4,
  };

  const els = {
    tabbar: document.querySelector('[data-tabbar]'),
    grid: document.querySelector('[data-grid]'),
    count: document.querySelector('[data-count]'),
    crumb: document.querySelector('[data-crumb-cat]'),
    title: document.querySelector('[data-title]'),
    sort: document.querySelector('[data-sort]'),
    layout: document.querySelectorAll('[data-layout]'),
    catNav: document.querySelector('[data-cat-nav]'),
  };

  function currentLabel() {
    if (state.query) return `Search: “${state.query}”`;
    const c = categories.find((x) => x.slug === state.category);
    const DEPT = { MEN: "Men's Clothing", WOMEN: "Women's Clothing", JUNIORS: "Juniors' Clothing" };
    const base = c && c.slug !== 'all' ? c.label : (DEPT[String(state.dept).toUpperCase()] || `${state.dept} Collection`);
    return state.saleOnly ? (c && c.slug !== 'all' ? `${c.label} Sale` : 'Sale') : base;
  }

  function filtered() {
    let list = products.slice();
    if (state.category !== 'all') list = list.filter((p) => p.category === state.category);
    if (state.saleOnly) list = list.filter((p) => p.compareAt);
    if (state.query) list = list.filter((p) =>
      (p.name + ' ' + p.category + ' ' + p.subtitle).toLowerCase().includes(state.query));
    switch (state.sort) {
      case 'price-asc': list.sort((a, b) => a.price - b.price); break;
      case 'price-desc': list.sort((a, b) => b.price - a.price); break;
      case 'discount': list.sort((a, b) => b.discount - a.discount); break;
      case 'name': list.sort((a, b) => a.name.localeCompare(b.name)); break;
    }
    return list;
  }

  function renderTabs() {
    els.tabbar.innerHTML = categories.map((c) =>
      `<button class="tab ${c.slug === state.category ? 'is-active' : ''}" data-cat="${esc(c.slug)}">${esc(c.label)}</button>`
    ).join('');
    els.tabbar.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
      state.category = t.dataset.cat;
      state.query = '';
      syncURL();
      renderAll();
    }));
  }

  function renderGrid() {
    const list = filtered();
    els.grid.dataset.cols = state.cols;
    els.grid.innerHTML = list.length
      ? list.map(productCardHTML).join('')
      : `<div class="empty-note" style="grid-column:1/-1">No products match your selection.</div>`;
    els.count.textContent = `${list.length} item${list.length === 1 ? '' : 's'}`;
  }

  // Search-friendly names + one-line intros per category (what people type into Google).
  const SEO_COPY = {
    all: { name: "Men's Clothing Online", text: "Shop men's clothing online from Velanzo, Karachi: sweatshirts, hoodies, shirts, high necks and jeans." },
    sweatshirt: { name: "Men's Sweatshirts & Hoodies", text: "Men's sweatshirts, hoodies and half-zip pullovers from Velanzo - soft premium fabric, relaxed modern fits." },
    shirts: { name: "Men's Shirts", text: "Men's casual and long-sleeve shirts from Velanzo - clean cuts and comfortable fabric for every day." },
    tops: { name: "Men's High Necks & Half Necks", text: "Men's high neck and half neck tops from Velanzo - warm, stretchy layers for winter." },
    jeans: { name: "Men's Jeans", text: "Men's wide-leg and denim jeans from Velanzo - relaxed fits in durable denim." },
    activewear: { name: "Men's Activewear", text: "Men's activewear and sports sweatshirts from Velanzo." },
    tshirts: { name: "Men's T-Shirts", text: "Men's t-shirts from Velanzo - everyday essentials in soft cotton." },
    polos: { name: "Men's Polo Shirts", text: "Men's polo shirts from Velanzo." },
    trousers: { name: "Men's Trousers", text: "Men's trousers from Velanzo." },
    shorts: { name: "Men's Shorts", text: "Men's shorts from Velanzo." },
    sale: { name: 'Sale - Men\'s Clothing', text: "Men's clothing on sale at Velanzo - discounted sweatshirts, shirts and more." },
  };

  function renderHeadings() {
    const label = currentLabel();
    if (els.title) els.title.textContent = label.toUpperCase();
    if (els.crumb) els.crumb.textContent = label.toUpperCase();
    const qs = new URLSearchParams(location.search);
    const keep = new URLSearchParams();
    keep.set('c', qs.get('c') || state.category || 'all');
    if (qs.get('dept') || !qs.get('sale')) keep.set('dept', qs.get('dept') || state.dept || 'men');
    if (qs.get('sale')) keep.set('sale', qs.get('sale'));
    const nice = label === label.toUpperCase() ? label.charAt(0) + label.slice(1).toLowerCase() : label;
    const cat = qs.get('sale') ? 'sale' : (qs.get('c') || state.category || 'all');
    const kw = SEO_COPY[cat] || { name: `Men's ${nice}`, text: `Shop men's ${nice.toLowerCase()} online from Velanzo, Karachi.` };
    const intro = document.querySelector('[data-intro]');
    if (intro) intro.textContent = `${kw.text} Cash on Delivery across Pakistan, free delivery in Karachi and free 7-day returns.`;
    window.LUNA.setSEO({
      title: `${kw.name} in Pakistan | Velanzo`,
      desc: `${kw.text} Cash on Delivery across Pakistan, free delivery in Karachi, check before payment, free 7-day returns.`.slice(0, 160),
      url: `https://velanzoclothing.com/collection.html${keep.toString() ? '?' + keep : ''}`,
    });
  }

  function syncURL() {
    const p = new URLSearchParams();
    p.set('c', state.category);
    p.set('dept', state.dept);
    if (state.saleOnly) p.set('sale', '1');
    history.replaceState(null, '', `?${p.toString()}`);
  }

  function renderCatNav() {
    if (!els.catNav) return;
    const currentIndex = categories.findIndex((c) => c.slug === state.category);
    if (currentIndex === -1) {
      els.catNav.innerHTML = '';
      return;
    }
    const prevCat = currentIndex > 0 ? categories[currentIndex - 1] : null;
    const nextCat = currentIndex < categories.length - 1 ? categories[currentIndex + 1] : null;

    els.catNav.innerHTML = `
      <button class="btn btn--outline cat-nav__btn cat-nav__btn--prev" data-target="${prevCat ? esc(prevCat.slug) : ''}" ${prevCat ? '' : 'style="visibility:hidden"'}>
        ${I.chevL} Previous: ${prevCat ? esc(prevCat.label) : ''}
      </button>
      <button class="btn btn--outline cat-nav__btn cat-nav__btn--next" data-target="${nextCat ? esc(nextCat.slug) : ''}" ${nextCat ? '' : 'style="visibility:hidden"'}>
        Next: ${nextCat ? esc(nextCat.label) : ''} ${I.chevR}
      </button>
    `;

    els.catNav.querySelectorAll('.cat-nav__btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slug = btn.dataset.target;
        if (slug) {
          state.category = slug;
          state.query = '';
          syncURL();
          renderAll();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });
  }

  function renderAll() {
    renderTabs();
    renderHeadings();
    renderGrid();
    renderCatNav();
  }

  function wire() {
    if (els.sort) els.sort.addEventListener('change', () => { state.sort = els.sort.value; renderGrid(); });
    els.layout.forEach((btn) => btn.addEventListener('click', () => {
      els.layout.forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.cols = parseInt(btn.dataset.layout, 10);
      renderGrid();
    }));
  }

  function boot() {
    if (!els.grid) return;
    wire();
    renderAll();
  }
  window.LUNA.onReady(boot);
})();
