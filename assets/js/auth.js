/* ============================================================
   Luna - Shared Supabase client + auth state (all pages).
   Requires supabase-config.js. Emits 'luna:auth' with the user (or null)
   on load and whenever the session changes.
   ============================================================ */
(function () {
  const cfg = window.LUNA_SUPABASE || {};
  const configured = !!(cfg.url && cfg.anonKey && !String(cfg.url).includes('YOUR-') && !String(cfg.anonKey).includes('YOUR-'));
  const L = window.LUNA = window.LUNA || {};
  L.user = L.sb = null;

  // Sign-in and returning customers need the SDK. Guests only
  // need the public catalog API. Restore existing sessions off the render path.
  async function restore() {
    if (!configured) return null;
    if (!window.supabase) {
      const project = new URL(cfg.url).hostname.split('.')[0];
      if (!document.querySelector('[data-acc-root]') && !localStorage.getItem('sb-' + project + '-auth-token') &&
          !/(?:[?#&])(access_token|code|token_hash)=/.test(location.search + location.hash)) return null;
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://unpkg.com/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
        script.integrity = 'sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV';
        script.crossOrigin = 'anonymous';
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }
    const sb = L.sb = window.supabase.createClient(cfg.url, cfg.anonKey);
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        try { localStorage.removeItem('vz:notrack'); } catch {}
      }
      L.user = session?.user || null;
      window.dispatchEvent(new CustomEvent('luna:auth', { detail: L.user }));
    });
    const { data } = await sb.auth.getSession();
    return data.session?.user || null;
  }
  L.authReady = restore().catch(() => null);
})();
