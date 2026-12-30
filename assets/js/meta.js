// Load the Pixel only after storefront authentication has settled. A guest tab
// may never load the auth SDK, so also check the session saved by other tabs.
(function () {
  const L = window.LUNA;
  if (!L?.authReady) return;
  const excludedId = '2f875952-22b6-44c4-85a5-a9ba0996e3f3';
  const project = new URL(window.LUNA_SUPABASE.url).hostname.split('.')[0];
  const sessionKey = 'sb-' + project + '-auth-token';
  const disabled = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ||
    navigator.webdriver || /bot|crawl|spider|slurp|lighthouse|headless|preview|facebookexternalhit/i.test(navigator.userAgent);
  let ready = false, started = false, revoked = false;

  function excluded() {
    if (disabled || L.user?.id === excludedId) return true;
    try {
      return localStorage.getItem('vz:notrack') === '1' ||
        JSON.parse(localStorage.getItem(sessionKey))?.user?.id === excludedId;
    } catch { return true; }
  }
  // Checkout can still proceed if auth is unavailable, without server tracking.
  L.excludeMeta = () => !ready || excluded();

  function stopIfExcluded() {
    if (!started || revoked || !excluded()) return;
    // Never grant again on this document. Queued automatic events could replay.
    revoked = true;
    try { window.fbq('consent', 'revoke'); } catch {}
  }
  window.addEventListener('luna:auth', stopIfExcluded);
  window.addEventListener('pageshow', stopIfExcluded);
  window.addEventListener('storage', e => {
    if (!e.key || e.key === sessionKey || e.key === 'vz:notrack') stopIfExcluded();
  });

  function start() {
    if (!window.fbq) {
      const fbq = window.fbq = window._fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
        else fbq.queue.push(arguments);
      };
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = '2.0';
      fbq.queue = [];
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      document.head.appendChild(script);
    }
    started = true;
    window.fbq('init', '1481007437569774');
  }

  const restored = L.authReady.then(() => { ready = true; });
  L.sendMeta = async (method, event, data, opts) => {
    try {
      if (revoked || opts?.exclude_meta || excluded()) return;
      await restored;
      if (revoked || excluded()) return;
      if (!started) start();
      window.fbq(method, event, data || {}, opts || {});
    } catch {} // A blocked pixel must never interrupt shopping.
  };
  L.sendMeta('track', 'PageView', {}, { eventID: crypto.randomUUID?.() || 'pv-' + Date.now() + '-' + Math.random() });
})();
