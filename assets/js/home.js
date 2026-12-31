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
    const { featured, more } = window.LUNA.homeSelection(products);
    fill('[data-new-in]', featured);
    fill('[data-best]', more);
    document.querySelector('[data-best]').closest('section').hidden = !more.length;
  }

  window.LUNA.onReady(boot);
})();
