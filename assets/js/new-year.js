(() => {
  const start = Date.parse('2026-12-27T17:17:00+05:00');
  const end = Date.parse('2027-01-03T17:17:00+05:00');
  const active = (now = Date.now()) => now >= start && now < end;
  const saving = (amount, count) => active() && count >= 2 ? Math.round(amount / 4) : 0;
  let previous = active();
  let timer;
  const labels = ['Days', 'Hrs', 'Min', 'Sec'];
  function remaining(now) {
    const seconds = Math.max(0, Math.ceil((end - now) / 1000));
    return [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24,
      Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0'));
  }
  function refresh() {
    clearTimeout(timer);
    const now = Date.now();
    if (previous !== active(now)) {
      previous = active(now);
      window.dispatchEvent(new Event('vz:sale'));
    }
    if (now >= end || document.hidden) return;
    const clock = document.querySelector('[data-sale-clock]');
    if (clock) {
      const values = remaining(now);
      clock.querySelectorAll('b').forEach((digit, i) => {
        if (digit.textContent !== values[i]) digit.textContent = values[i];
      });
    }
    const next = now < start ? start - now : clock ? 1000 - now % 1000 : end - now;
    timer = setTimeout(refresh, Math.min(2147483647, next + 5));
  }
  window.VZSale = {
    active, saving,
    banner(ticker) {
      if (!active()) return '<div class="topbar__track">' + ticker + '</div>';
      // The header may mount after the first refresh or after a catalogue fetch.
      queueMicrotask(refresh);
      const digits = remaining(Date.now()).map((n, i) =>
        `<span><b>${n}</b>${labels[i]}</span>`).join('');
      return `<a class="ny-sale" href="collection.html" aria-label="New Year Sale. 25% off on 2 or more products. Ends January 3, 2027 at 5:17 PM Pakistan time.">
        <span class="ny-offer">New Year Sale <span class="ny-star" aria-hidden="true">✦</span> <strong style="text-transform:none;letter-spacing:normal">25% off on 2 or more products</strong></span>
        <span class="ny-remaining">Ends in <span data-sale-clock role="timer" aria-live="off">${digits}</span></span>
      </a>`;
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
