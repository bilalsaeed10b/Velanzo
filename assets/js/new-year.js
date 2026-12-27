(() => {
  const start = Date.parse('2026-12-27T17:17:00+05:00');
  const end = Date.parse('2027-01-03T17:17:00+05:00');
  const active = (now = Date.now()) => now >= start && now < end;
  const saving = (amount, count) => active() && count >= 2 ? Math.round(amount / 4) : 0;
  let previous = active();
  document.documentElement.classList.toggle('quantity-sale', previous);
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
      document.documentElement.classList.toggle('quantity-sale', previous);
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
      queueMicrotask(() => { refresh(); welcome(); });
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
           <div class="drawer__row" style="color:var(--ink);font-weight:600"><span>New Year Sale · 25% off</span><span>−${format(discount)}</span></div>`
        : active() && count === 1 ? '<p style="color:var(--ink);font-weight:600;margin-bottom:.6rem">Add one more item for 25% off both. Same or different styles count.</p>' : '';
      return promo + `<div class="drawer__row total"><span>${discount ? 'After discount' : 'Subtotal'}</span><span>${format(sub - discount)}</span></div>`;
    },
  };
  refresh();
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', refresh);

  // Presentation only. The order discount never depends on this dialog or session storage.
  function welcome() {
    if (document.hidden) {
      document.addEventListener('visibilitychange', welcome, { once: true });
      return;
    }
    if (!active() || !document.querySelector('.ny-sale') ||
        !/^\/(?:index\.html|rack\.html|collection\.html|(?:p|collections)\/[^/]+\.html)?$/.test(location.pathname) ||
        location.hash || window.scrollY > 20 || document.querySelector('dialog[open], .is-open') ||
        document.activeElement !== document.body || !window.HTMLDialogElement?.prototype.showModal) return;
    const key = 'vz:new-year-2027:shown';
    try { if (sessionStorage.getItem(key)) return; } catch { return; }

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dialog = document.createElement('dialog');
    dialog.className = 'ny-welcome';
    dialog.setAttribute('aria-labelledby', 'ny-title ny-value');
    dialog.setAttribute('aria-describedby', 'ny-terms');
    dialog.innerHTML = `
      <div class="ny-ticket">
        <button type="button" class="ny-close" aria-label="Close offer">×</button>
        <div class="ny-ornament" aria-hidden="true">✦ <span>✦</span> ✦</div>
        <h2 id="ny-title">New Year Sale</h2>
        <div id="ny-value">25% OFF</div>
        <p id="ny-terms">On 2 or more products<br><small>Mix and match or buy two of a kind.</small></p>
        <div class="ny-stub">
          <button type="button" class="ny-claim" autofocus>Avail coupon <span aria-hidden="true">↗</span></button>
          <p>Applied automatically at checkout.</p>
        </div>
      </div>`;
    if (!reduced) {
      const burst = document.createElement('div');
      burst.className = 'ny-burst';
      burst.setAttribute('aria-hidden', 'true');
      const count = innerWidth < 600 ? 18 : 30;
      for (let i = 0; i < count; i++) {
        const spark = document.createElement('i');
        const angle = i * 2 * Math.PI / count;
        const radius = 32 + (i * 13 % 25);
        spark.style.cssText = `--x:${Math.cos(angle) * radius}vw;--y:${Math.sin(angle) * radius}vh;--delay:${i * 47 % 190}ms`;
        burst.append(spark);
      }
      dialog.append(burst);
      setTimeout(() => burst.remove(), 1500);
    }
    document.body.append(dialog);
    const close = () => {
      if (!dialog.open || dialog.classList.contains('ny-leaving')) return;
      if (reduced) return dialog.close();
      dialog.classList.add('ny-leaving');
      setTimeout(() => dialog.close(), 180);
    };
    dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
    dialog.addEventListener('click', e => {
      if (e.target === dialog || e.target.closest('.ny-close')) close();
      if (e.target.closest('.ny-claim')) {
        close();
        window.LUNA?.toast?.('25% off automatically on 2 or more products');
      }
    });
    const dismiss = () => dialog.close();
    window.addEventListener('vz:sale', dismiss);
    window.addEventListener('pagehide', dismiss);
    dialog.addEventListener('close', () => {
      window.removeEventListener('vz:sale', dismiss);
      window.removeEventListener('pagehide', dismiss);
      dialog.remove();
    }, { once: true });
    dialog.showModal();
    try { sessionStorage.setItem(key, '1'); } catch { /* The offer still applies. */ }
  }
})();
