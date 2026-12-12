/* The static listing is usable while the live catalog loads. Category links
   are real page navigations, so back/forward and sharing work without JS. */
(function () {
  const L = window.LUNA;
  const params = new URLSearchParams(location.search);
  const grid = document.querySelector('[data-grid]');
  if (!grid) return;
  const query = (params.get('q') || '').trim();
  const page = grid.dataset.collection || 'all';
  const legacy = params.get('c') || 'all';
  const saleFilter = params.get('sale') === '1' && legacy !== 'all';
  const slug = page === 'all' ? (params.get('sale') === '1' && !saleFilter ? 'sale' : legacy) : page;
  const sort = document.querySelector('[data-sort]');
  const count = document.querySelector('[data-count]');
  const title = document.querySelector('[data-title]');
  const intro = document.querySelector('[data-intro]');
  const crumb = document.querySelector('[data-crumb-cat]');
  const tabs = document.querySelector('[data-tabbar]');
  const robots = document.querySelector('meta[name="robots"]');

  // Search and combined filters are useful to shoppers but not landing pages.
  if (query || saleFilter || slug !== page) {
    grid.replaceChildren();
    count.textContent = 'Loading…';
    document.getElementById('ld-page')?.remove();
    if (query || saleFilter) robots.content = 'noindex, follow';
    if (query) {
      title.textContent = crumb.textContent = `Search results for “${query}”`;
      intro.hidden = true;
      document.title = 'Search results | Velanzo';
    }
  }

  const words = (text) => text.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function matches(p) {
    const text = words([p.name, p.category, p.fit, ...p.colors.map((c) => c.name)].join(' '));
    return words(query).split(' ').every((word) => text.includes(word) ||
      (word.length > 3 && word.endsWith('s') && text.includes(word.slice(0, -1))));
  }

  function boot() {
    if (window.LUNA_LOAD_FAILED) {
      grid.insertAdjacentHTML('beforebegin', '<p class="catalog-notice">Couldn’t refresh prices and availability. <button class="pill" onclick="location.reload()">Try again</button></p>');
      count.textContent = '';
      return;
    }
    const categories = L.categories.slice();
    if (L.products.some((p) => p.compareAt)) categories.push({ slug: 'sale', label: 'Sale' });
    const current = categories.find((c) => c.slug === slug);
    const list = L.collectionItems(L.products, slug).filter((p) =>
      (!saleFilter || p.compareAt) && (!query || matches(p)));
    const indexable = !!current && list.length && !query && !saleFilter;
    tabs.innerHTML = L.categoryLinks(categories, query ? null : slug);
    const active = tabs.querySelector('[aria-current]');
    if (active && active.offsetLeft + active.offsetWidth - tabs.offsetLeft > tabs.clientWidth) {
      tabs.scrollLeft = active.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - active.offsetWidth) / 2;
    }

    if (indexable) {
      const meta = L.seo.collectionSEO(current, list);
      title.textContent = crumb.textContent = meta.name;
      intro.textContent = meta.intro;
      L.setSEO(meta);
      // Normalize the old query routes while retaining campaign attribution.
      if (params.has('c') || params.has('dept') || params.has('sale')) {
        ['c', 'dept', 'sale'].forEach((key) => params.delete(key));
        history.replaceState(null, '', '/' + L.collectionPath(slug) + (params.size ? '?' + params : '') + location.hash);
      }
    } else {
      robots.content = 'noindex, follow';
      document.getElementById('ld-page')?.remove();
      if (!query) {
        title.textContent = crumb.textContent = current && saleFilter ? current.label + ' Sale' : 'Collection unavailable';
        document.title = title.textContent + ' | Velanzo';
        intro.hidden = true;
      }
    }

    const render = () => {
      const sorted = list.slice();
      switch (sort.value) {
        case 'price-asc': sorted.sort((a, b) => a.price - b.price); break;
        case 'price-desc': sorted.sort((a, b) => b.price - a.price); break;
        case 'discount': sorted.sort((a, b) => b.discount - a.discount); break;
        case 'name': sorted.sort((a, b) => a.name.localeCompare(b.name)); break;
      }
      grid.innerHTML = sorted.length ? sorted.map(L.productCardHTML).join('') :
        '<div class="empty-note" style="grid-column:1/-1"><p>No products match your selection.</p><a class="btn btn--outline" href="collection.html">Shop all menswear</a></div>';
      count.textContent = `${sorted.length} item${sorted.length === 1 ? '' : 's'}`;
    };
    sort.addEventListener('change', render);
    const layouts = document.querySelectorAll('[data-layout]');
    layouts.forEach((button) => button.addEventListener('click', () => {
      layouts.forEach((b) => {
        b.classList.toggle('is-active', b === button);
        b.setAttribute('aria-pressed', String(b === button));
      });
      grid.dataset.cols = button.dataset.layout;
    }));
    const nav = document.querySelector('[data-cat-nav]');
    const i = categories.indexOf(current);
    if (i >= 0 && !query) {
      const prev = categories[i - 1], next = categories[i + 1];
      nav.innerHTML = [
        prev && `<a class="btn btn--outline cat-nav__btn cat-nav__btn--prev" href="${L.collectionPath(prev.slug)}">${L.I.chevL} ${L.esc(prev.label)}</a>`,
        next && `<a class="btn btn--outline cat-nav__btn cat-nav__btn--next" href="${L.collectionPath(next.slug)}">${L.esc(next.label)} ${L.I.chevR}</a>`,
      ].filter(Boolean).join('');
    }
    render();
  }
  L.onReady(boot);
})();
