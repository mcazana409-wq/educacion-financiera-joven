// Página de planes: enlaza los botones con el pago en Shopify y recuerda usar el mismo email de la cuenta.
(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', async () => {
    const accept = document.getElementById('buy-accept'), msg = document.getElementById('buy-msg');
    const buttons = document.querySelectorAll('[data-buy]');
    let cfg = null;
    try { const r = await fetch('/api/pro/config', { credentials: 'same-origin' }); if (r.ok) cfg = await r.json(); } catch (e) { /* sin conexión */ }
    try {
      const r = await fetch('/api/me', { credentials: 'same-origin' });
      if (r.ok) {
        const me = await r.json();
        const hint = document.getElementById('buy-email');
        hint.textContent = me.pro ? '(Ya tienes Pro activo con ' + me.email + '.)' : '(Tu cuenta: ' + me.email + '.)';
      }
    } catch (e) { /* sin sesión */ }
    const show = (t) => { msg.textContent = t; msg.hidden = !t; msg.className = 'form-msg err'; };
    function refresh() {
      buttons.forEach((b) => {
        const url = cfg && cfg.checkout && cfg.checkout[b.dataset.buy];
        const ok = Boolean(url) && accept.checked;
        b.setAttribute('aria-disabled', String(!ok));
        b.classList.toggle('is-disabled', !ok);
        b.href = ok ? url : '#comprar';
      });
    }
    accept.addEventListener('change', () => { show(''); refresh(); });
    buttons.forEach((b) => b.addEventListener('click', (e) => {
      if (b.getAttribute('aria-disabled') === 'true') {
        e.preventDefault();
        if (!cfg) show('El pago no está disponible en este momento. Inténtalo más tarde.');
        else { show('Marca la casilla para confirmar que has leído las condiciones.'); accept.focus(); }
        document.getElementById('comprar').scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }));
    refresh();
  });
})();
