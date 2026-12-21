/* ============================================================
   Velanzo - Homepage behaviour: feature grids (FEAR-style)
   ============================================================ */
(function () {
  const { products } = window.LUNA;

  function fill(selector, list) {
    const el = document.querySelector(selector);
    if (el) el.innerHTML = list.map(window.LUNA.fearCardHTML).join('');
  }

  function boot() {
    if (products.length) document.querySelectorAll('[data-cat-link]').forEach((link) => {
      link.hidden = !products.some((p) => p.category === link.dataset.catLink);
    });
    // NEW IN - newest first, then fill up
    const newIn = products.filter((p) => p.badge === 'new').concat(products).slice(0, 8);
    fill('[data-new-in]', newIn);
    // BEST SELLERS - discounted / most-loved
    const best = products.filter((p) => p.compareAt).concat(products.slice(0, 8)).slice(0, 8);
    fill('[data-best]', best);
  }

  window.LUNA.onReady(boot);
})();
