// Utilidades comunes de las páginas con cuenta: llamadas a la API, avisos y animación de cifras.
(function () {
  'use strict';
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let csrf = null;

  const ICON = {
    ok: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg>',
    err: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>',
  };

  async function api(path, opts = {}) {
    const init = { method: opts.method || 'GET', credentials: 'same-origin', headers: {} };
    if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    if (init.method !== 'GET' && csrf) init.headers['X-CSRF-Token'] = csrf;
    let res;
    try { res = await fetch(path, init); }
    catch (e) { throw Object.assign(new Error('Sin conexión. Comprueba tu internet y vuelve a intentarlo.'), { status: 0 }); }
    let data = {};
    try { data = await res.json(); } catch (e) { /* sin cuerpo */ }
    if (data && data.csrf) csrf = data.csrf;
    if (!res.ok) throw Object.assign(new Error(data.error || 'Ha ocurrido un error.'), { status: res.status });
    return data;
  }

  function toast(msg, kind = 'ok') {
    let box = document.querySelector('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.innerHTML = ICON[kind] || '';
    el.appendChild(document.createTextNode(msg));
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, 3200);
  }

  function setLoading(btn, on) {
    if (!btn) return;
    btn.classList.toggle('loading', on);
    btn.disabled = on;
    btn.setAttribute('aria-busy', String(on));
  }

  function showMsg(el, text, kind = 'err') {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'form-msg ' + kind;
    el.hidden = !text;
  }

  // Cifra que se mueve suavemente de su valor anterior al nuevo.
  const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
  function animateMoney(el, to) {
    const from = parseFloat(el.dataset.v || '0');
    el.dataset.v = String(to);
    if (reduce || from === to) { el.textContent = eur.format(to); return; }
    const t0 = performance.now(), dur = 650;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = eur.format(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function nextUrl() {
    const n = new URLSearchParams(location.search).get('next');
    return n && /^[a-z0-9-]+\.html$/.test(n) ? n : 'panel.html';
  }

  window.FA = { api, toast, setLoading, showMsg, animateMoney, eur, nextUrl, reduce, setCsrf: (t) => { csrf = t; } };
})();
