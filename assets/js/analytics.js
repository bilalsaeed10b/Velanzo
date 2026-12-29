/* ============================================================
   Velanzo - anonymous visitor analytics + "we don't ship here" banner.
   No cookies, no names/emails/IPs: a random id per browser tab
   (sessionStorage) groups one visit. Events go to the log_events RPC
   and show up in Admin -> Analytics.
   ============================================================ */
(function () {
  const cfg = window.LUNA_SUPABASE || {};
  const ss = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
  };
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  const ua = navigator.userAgent || '';
  const isBot = navigator.webdriver || /bot|crawl|spider|slurp|lighthouse|headless|preview|facebookexternalhit/i.test(ua);
  const isStaff = ls.get('vz:notrack') === '1'; // set when an admin signs in
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const enabled = !local && !!(cfg.url && cfg.anonKey) && !isBot && !isStaff && !/\/admin\.html$/.test(location.pathname);

  /* ---------- Visit context (computed once per tab) ---------- */
  let sid = ss.get('vz:sid');
  const q = new URLSearchParams(location.search);
  const tagged = ['utm_campaign','utm_source','utm_content','fbclid','gclid'].some((key) => q.has(key));
  const entry = tagged ? JSON.stringify(['utm_source','utm_campaign','utm_content','fbclid','gclid'].map((k) => q.get(k))) : '';
  if (!sid || (tagged && entry !== ss.get('vz:entry'))) {
    sid = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 's' + Date.now().toString(36) + Math.random().toString(36).slice(2);
    ss.set('vz:sid', sid);
    // Where this visit came from: ad tags first, then the referring site.
    ss.set('vz:entry', entry);
    let source = q.get('utm_source') || (q.get('fbclid') ? 'facebook' : '') || (q.get('gclid') ? 'google' : '');
    if (!source && document.referrer) {
      try {
        const h = new URL(document.referrer).hostname.replace(/^www\.|^m\.|^l\.|^lm\./, '');
        if (h && h !== location.hostname.replace(/^www\./, '')) source = h;
      } catch (e) {}
    }
    ss.set('vz:src', (source || '').toLowerCase().slice(0, 60));
    ss.set('vz:cmp', (q.get('utm_campaign') || '').slice(0, 100));
    ss.set('vz:ad', (q.get('utm_content') || '').slice(0, 100));
  }
  const w = Math.min(window.innerWidth || 0, screen.width || 9999);
  const device = /iPad|Tablet/i.test(ua) || (w >= 600 && w < 1024 && /Mobi|Android/i.test(ua)) ? 'tablet'
    : (/Mobi|Android|iPhone/i.test(ua) || w < 600 ? 'mobile' : 'desktop');

  /* ---------- Country (Cloudflare tells us; no third party) ---------- */
  const countryReady = (async () => {
    if (local) return '';
    const cached = ss.get('vz:cc');
    if (cached !== null) return cached;
    let cc = '';
    try {
      const res = await fetch('/cdn-cgi/trace', { cache: 'no-store' });
      if (res.ok) cc = ((await res.text()).match(/^loc=([A-Z]{2})$/m) || [])[1] || '';
    } catch (e) {}
    if (cc === 'XX' || cc === 'T1') cc = '';
    ss.set('vz:cc', cc);
    return cc;
  })();

  /* ---------- Sending (small batches, survives page close) ---------- */
  const pendingKey='vz:outbox';
  const queue = [];
  if (enabled) {
    try {
      const items=JSON.parse(ss.get(pendingKey)||'[]');
      if (Array.isArray(items)) queue.push(...items.filter(e=>e && e.eid && Date.now()-e.queued<86400000).slice(-100));
    } catch {}
  } else ss.set(pendingKey,'[]');
  const persist=()=>ss.set(pendingKey,JSON.stringify(queue));
  const uuid=()=>crypto.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
    const n=crypto.getRandomValues(new Uint8Array(1))[0]&15;
    return (c==='x'?n:8|(n&3)).toString(16);
  });
  let sending=false, failures=0;
  let timer = null;
  async function flush() {
    clearTimeout(timer);
    timer=null;
    if (sending || !queue.length || !enabled) return;
    sending=true;
    const batch=queue.slice(0,20).map(e=>({...e,country:e.country||country}));
    try {
      const res=await fetch(cfg.url+'/rest/v1/rpc/log_events',{
        method:'POST',keepalive:true,
        headers:{apikey:cfg.anonKey, Authorization:'Bearer '+cfg.anonKey,'Content-Type':'application/json'},
        body:JSON.stringify({p_events:batch})
      });
      if (!res.ok) throw Error('Analytics HTTP '+res.status);
      queue.splice(0,batch.length);
      failures=0;
    } catch (err) {
      console.warn('Visit reporting delayed',err.message);
      failures++;
      if (!queue.some(e=>e.event==='analytics_retry')) queue.push({...attribution,event:'analytics_retry',eid:uuid(),queued:Date.now()});
    } finally {
      persist();
      sending=false;
      if (queue.length && failures<5) timer=setTimeout(flush,failures?1000*2**failures:0);
    }
  }
  addEventListener('online',()=>{ failures=0; flush(); });
  const attribution = { sid, device, source: ss.get('vz:src') || '', campaign: ss.get('vz:cmp') || '', ad: ss.get('vz:ad') || '' };
  if (location.pathname.endsWith('/checkout.html')) attribution.route = (q.has('buy') || q.get('design') === '1') ? 'buy' : 'bag';
  let country = ss.get('vz:cc') || '';
  countryReady.then((cc) => { country = cc; });
  function log(event, extra) {
    if (!enabled) return;
    const eid=uuid();
    if (queue.length<100) queue.push({ ...attribution, event, path: location.pathname, country, ...extra,eid,queued:Date.now() });
    persist();
    const custom={select_size:'SelectSize',buy_now:'BuyNow'}[event];
    if (custom && window.fbq) {
      try { window.fbq('trackCustom',custom,{content_ids:[extra?.product_id],size:extra?.size},{eventID:eid}); } catch {}
    }
    if (event === 'buy_now' || event === 'purchase') return flush();
    if (!timer) timer = setTimeout(flush, 1500);
  }
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  /* ---------- Hook the existing Meta-pixel events ---------- */
  const MAP = { ViewContent: 'product_view', AddToCart: 'add_to_cart', InitiateCheckout: 'begin_checkout', Purchase: 'purchase', Lead: 'quote_request', Contact: 'contact' };
  function hook() {
    const L = window.LUNA;
    if (!L || L._vzHooked) return;
    const orig = L.track || function () {};
    L.track = function (name, data, opts) {
      try {
        const ev = MAP[name];
        if (ev) {
          const d = data || {};
          const id = Array.isArray(d.content_ids) && d.content_ids.length === 1 ? d.content_ids[0] : null;
          log(ev, { product_id: id, value: Math.round(Number(d.value) || 0) || null });
        }
      } catch (e) {}
      if (!enabled) return;
      return orig.call(this,name,data,{...opts,eventID:opts?.eventID || uuid()});
    };
    L._vzHooked = true;
    L.logShopping = log;
    L.attribution = enabled ? attribution : {exclude_meta:true};
  }
  hook();
  log('page_view');

  /* ---------- Outside Pakistan: "we only ship within Pakistan" ---------- */
  countryReady.then((cc) => {
    if (!cc || cc === 'PK' || ls.get('vz:geoBannerClosed') === '1') return;
    const show = () => {
      if (document.querySelector('.geo-banner')) return;
      const st = document.createElement('style');
      st.textContent = '.geo-banner{position:relative;z-index:60;display:flex;align-items:center;gap:12px;' +
        'padding:10px 48px 10px 16px;background:#b3261e;color:#fff;font:500 14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center;justify-content:center}' +
        '.geo-banner p{margin:0;max-width:900px}.geo-banner b{font-weight:700}' +
        '.geo-banner button{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:32px;height:32px;border:0;' +
        'background:transparent;color:#fff;font-size:22px;line-height:1;cursor:pointer}';
      document.head.appendChild(st);
      const el = document.createElement('div');
      el.className = 'geo-banner';
      el.setAttribute('role', 'status');
      el.innerHTML = '<p>We currently deliver only within <b>Pakistan</b>.</p>' +
        '<button type="button" aria-label="Close">&times;</button>';
      el.querySelector('button').addEventListener('click', () => { el.remove(); ls.set('vz:geoBannerClosed', '1'); });
      document.body.prepend(el);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  });
})();
