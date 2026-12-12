/* ============================================================
   Velanzo - Homepage behaviour: hero slider + feature grids (FEAR-style)
   ============================================================ */
(function () {
  const { products, categories, esc } = window.LUNA;

  /* ---------- Hero slider ---------- */
  function initHero() {
    const slides = [...document.querySelectorAll('.hero__slide')];
    const dots = [...document.querySelectorAll('.hero__dot')];
    if (!slides.length) return;
    const go = (n) => {
      // Remaining campaign photos are only needed after a slide is selected.
      const pending = slides[n].querySelector('template');
      if (pending) pending.replaceWith(pending.content.cloneNode(true));
      slides.forEach((s, k) => s.classList.toggle('is-active', k === n));
      dots.forEach((d, k) => {
        d.classList.toggle('is-active', k === n);
        d.setAttribute('aria-pressed', String(k === n));
      });
    };
    dots.forEach((d, k) => d.addEventListener('click', () => go(k)));
    go(0);
  }

  function fill(selector, list) {
    const el = document.querySelector(selector);
    if (el) el.innerHTML = list.map(window.LUNA.fearCardHTML).join('');
  }

  function boot() {
    if (window.LUNA_LOAD_FAILED && document.querySelector('[data-new-in] a')) return;
    const { available, featured, sale, heading } = window.LUNA.homeSelection(products);
    if (!available.length) {
      document.querySelector('[data-sale-section]').hidden = true;
      document.querySelector('[data-shop-categories]').hidden = true;
      const section = document.querySelector('[data-new-in]').closest('section');
      section.innerHTML = window.LUNA_LOAD_FAILED
        ? '<p class="empty-note">We couldn’t load the collection. <button class="pill" onclick="location.reload()">Try again</button></p>'
        : '<p class="empty-note">There are no items in stock right now.</p>';
      return;
    }
    document.querySelector('[data-shop-categories]').innerHTML = categories
      .filter((c) => available.some((p) => p.category === c.slug))
      .map((c) => `<a href="${window.LUNA.collectionPath(c.slug)}">${esc(c.label)}</a>`).join('');

    document.querySelector('.fear-title').textContent = heading;
    fill('[data-new-in]', featured);
    document.querySelector('[data-sale-section]').hidden = !sale.length;
    if (sale.length) document.querySelector('[data-sale-cta]').href = window.LUNA.collectionPath('sale');
    fill('[data-sale]', sale);
  }

  initHero();
  window.LUNA.onReady(boot);
})();
