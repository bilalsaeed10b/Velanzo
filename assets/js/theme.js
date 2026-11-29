/* ============================================================
   Velanzo - Light / dark theme
   Loaded in <head> before the stylesheets so the page never
   flashes the wrong theme. Sets <html data-theme="light|dark">.
   - First visit: follows the device setting (prefers-color-scheme).
   - After the visitor toggles: their choice is remembered.
   Any element with [data-theme-toggle] switches the theme.
   ============================================================ */
(function () {
  var KEY = 'velanzo.theme';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() {
    try { var v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch (e) { return null; }
  }
  function system() { return media && media.matches ? 'dark' : 'light'; }
  function current() { return root.getAttribute('data-theme') || 'light'; }

  function sync() {
    var dark = current() === 'dark';
    var btns = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', dark ? 'true' : 'false');
      btns[i].setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0e0f11' : '#ffffff');
  }

  function apply(theme) {
    root.setAttribute('data-theme', theme);
    sync();
  }

  function set(theme) {
    // Brief class turns on colour transitions only while switching.
    root.classList.add('theme-switching');
    apply(theme);
    try { localStorage.setItem(KEY, theme); } catch (e) {}
    clearTimeout(set._t);
    set._t = setTimeout(function () { root.classList.remove('theme-switching'); }, 400);
  }

  apply(stored() || system());

  // Follow the device setting live until the visitor makes a choice.
  if (media) {
    var onChange = function () { if (!stored()) apply(system()); };
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-theme-toggle]');
    if (!btn) return;
    e.preventDefault();
    set(current() === 'dark' ? 'light' : 'dark');
  });

  // Buttons are injected later by ui.js; label them once the page is built.
  document.addEventListener('DOMContentLoaded', sync);

  window.VelanzoTheme = { get: current, set: set, sync: sync, toggle: function () { set(current() === 'dark' ? 'light' : 'dark'); } };
})();
