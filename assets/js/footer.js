/* ============================================================
   Velanzo - Footer render + misc icon injection
   ============================================================ */
(function () {
  const I = window.LUNA.I;
  const logo = window.LUNA.logoHTML ? window.LUNA.logoHTML() : 'VELANZO';

  const footerHTML = `
  <footer class="footer">
    <div class="container">
      <div class="footer__top">
        <div class="footer__brand">
          <span class="logo">${logo}</span>
          <p>Modern men's clothing from Karachi - everyday essentials, custom designs and bulk manufacturing.</p>
          <div class="footer__social">
            <a href="https://www.instagram.com/velanzoclothing" target="_blank" rel="noopener noreferrer" aria-label="Instagram">${I.ig}</a>
            <a href="https://www.facebook.com/velanzoclothing" target="_blank" rel="noopener noreferrer" aria-label="Facebook">${I.fb}</a>
          </div>
        </div>
        <div class="footer__col">
          <h2 class="footer__h">Shop</h2>
          <a href="collection.html?c=all&dept=men">Men</a>
          <a href="coming-soon.html?dept=women">Women <span class="soon-tag">Soon</span></a>
          <a href="coming-soon.html?dept=juniors">Juniors <span class="soon-tag">Soon</span></a>
          <a href="coming-soon.html?dept=custom">Custom Designs <span class="soon-tag">Soon</span></a>
          <a href="collection.html?c=all&sale=1">Sale</a>
          <a href="collection.html?c=footwear&dept=men" data-cat-link="footwear">Footwear</a>
        </div>
        <div class="footer__col">
          <h2 class="footer__h">Help</h2>
          <a href="track.html">Track Your Order</a>
          <a href="shipping.html">Shipping &amp; Delivery</a>
          <a href="returns.html">Returns &amp; Exchanges</a>
          <a href="contact.html">Contact Us</a>
          <button type="button" class="footer__link-btn" data-quote-open>Inquiry / Get Quotation</button>
        </div>
        <div class="footer__col">
          <h2 class="footer__h">Company</h2>
          <a href="about.html">About Velanzo</a>
          <a href="contact.html">Our Store</a>
          <a href="why-choose-us.html">Why Choose Us</a>
          <a href="privacy.html">Privacy Policy</a>
          <a href="terms.html">Terms &amp; Conditions</a>
        </div>
        <div class="footer__col footer__contact">
          <h2 class="footer__h">Contact</h2>
          <a href="tel:+923141385681">+92 314 1385681</a>
          <a href="https://wa.me/923141385681" target="_blank" rel="noopener noreferrer">WhatsApp Us</a>
          <p>Korangi 2. Market, Murshid Electronics Street, Sector 33-A, Korangi, Karachi</p>
          <p>Sat–Thu: 11am–11pm<br>Fri: 3pm–11pm</p>
        </div>
      </div>
      <div class="footer__bottom">
        <p>© ${new Date().getFullYear()} Velanzo. All rights reserved.</p>
        <div class="footer__pay">
          <span>CASH ON DELIVERY</span><span>CHECK BEFORE PAYMENT</span><span>FREE 7 DAY RETURNS</span>
        </div>
      </div>
    </div>
  </footer>`;

  function boot() {
    const slot = document.querySelector('[data-slot="footer"]');
    if (slot) slot.innerHTML = footerHTML;

    // Inject feature-row icons where requested
    document.querySelectorAll('[data-feature]').forEach((el) => {
      const ico = el.querySelector('[data-ico]');
      if (ico && I[el.dataset.feature]) ico.innerHTML = I[el.dataset.feature];
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
