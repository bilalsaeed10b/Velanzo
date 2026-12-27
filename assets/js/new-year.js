(() => {
  const start = Date.parse('2026-12-27T17:17:00+05:00');
  const end = Date.parse('2027-01-03T17:17:00+05:00');
  const active = (now = Date.now()) => now >= start && now < end;
  const saving = (amount, count) => active() && count >= 2 ? Math.round(amount / 4) : 0;
  let previous = active();
  let timer;
  function refresh() {
    clearTimeout(timer);
    const now = Date.now();
    if (previous !== active(now)) {
      previous = active(now);
      window.dispatchEvent(new Event('vz:sale'));
    }
    if (now < end) timer = setTimeout(refresh, Math.min(2147483647, (now < start ? start : end) - now + 10));
  }
  window.VZSale = {
    active, saving,
    banner(ticker) {
      if (!active()) return '<div class="topbar__track">' + ticker + '</div>';
      return `<a href="collection.html" style="width:100%;text-align:center;color:#fff7df;font-weight:700;letter-spacing:.045em;font-size:clamp(11px,3vw,14px);line-height:1.25;padding:0 4px">New Year Sale <span style="color:#e7bd76">✦</span> 25% off 2+ items</a>`;
    },
    cart(sub, count, format) {
      const discount = saving(sub, count);
      const promo = discount
        ? `<div class="drawer__row"><span>Subtotal</span><span>${format(sub)}</span></div>
           <div class="drawer__row" style="color:#216342"><span>New Year Sale · 25% off</span><span>−${format(discount)}</span></div>`
        : active() && count === 1 ? '<p style="color:#216342;margin-bottom:.6rem">Add one more item for 25% off both. Same or different styles count.</p>' : '';
      return promo + `<div class="drawer__row total"><span>${discount ? 'After discount' : 'Subtotal'}</span><span>${format(sub - discount)}</span></div>`;
    },
  };
  refresh();
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', refresh);
})();
