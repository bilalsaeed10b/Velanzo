// The server supplies wallet details only after matching the order and email.
window.showDeliveryPayment = (slot, order) => {
  const wallet = order?.delivery_wallet;
  if (!wallet || order.status !== 'pending' || order.paid) return;
  const { esc, formatPrice } = window.LUNA;
  const message = 'Please verify my JazzCash payment for order ' + order.order_number + '. Transaction reference: ';
  slot.innerHTML = `<section class="delivery-payment" aria-label="JazzCash payment instructions">
    <h2>Pay ${formatPrice(order.shipping)} via JazzCash</h2>
    <p>Send only the delivery fee. Check the account title before sending.</p>
    <div><strong>${esc(wallet.title)}</strong><br><b dir="ltr">${esc(wallet.mobile)}</b></div>
    <p>Pay the remaining <strong>${formatPrice(order.total - order.shipping)}</strong> in cash when your parcel arrives.</p>
    <p>Already paid? Please don’t pay again. Send your transaction reference so we can confirm your order.</p>
    <a href="https://wa.me/923141385681?text=${encodeURIComponent(message)}" target="_blank" rel="noopener noreferrer">Share reference on WhatsApp ↗</a>
  </section>`;
};
