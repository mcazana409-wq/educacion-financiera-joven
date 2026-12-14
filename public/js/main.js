// Utilidades compartidas y menú móvil.
(function () {
  'use strict';

  // Marca que hay JavaScript: solo entonces se ocultan los elementos que entran con animación.
  document.documentElement.classList.add('js');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Almacenamiento local seguro: si el navegador lo bloquea, las herramientas
  // siguen funcionando en memoria durante la visita.
  const memory = {};
  window.PCStore = {
    get(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) {
        return key in memory ? memory[key] : fallback;
      }
    },
    set(key, value) {
      memory[key] = value;
      try { window.localStorage.setItem(key, JSON.stringify(value)); return true; }
      catch (e) { return false; }
    },
    remove(key) {
      delete memory[key];
      try { window.localStorage.removeItem(key); } catch (e) { /* nada */ }
    }
  };

  const fmt = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
  window.PCFormat = (n) => fmt.format(Number.isFinite(n) ? n : 0);

  // Convierte texto escrito al estilo español ("1.250,50", "20,5", "900") en número.
  window.PCParse = (value) => {
    let s = String(value || '').trim().replace(/\s|€/g, '');
    if (!s) return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    return /^-?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
  };

  // Animaciones al entrar en pantalla: aparecer, rellenar barras y contar números (una sola vez).
  const nf = new Intl.NumberFormat('es-ES');
  function countUp(el) {
    const target = parseFloat(el.getAttribute('data-count'));
    if (!Number.isFinite(target) || reduce) return;
    const start = performance.now(), dur = 1100;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = nf.format(Math.round(target * e));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  function activate(root) {
    root.classList.add('in');
    const targets = [root].concat(Array.from(root.querySelectorAll('[data-fill], .mini-bars, .ring, [data-count]')));
    targets.forEach((el) => {
      if (el.hasAttribute && el.hasAttribute('data-fill')) el.classList.add('filled');
      if (el.classList.contains('mini-bars') || el.classList.contains('ring')) el.classList.add('filled');
      if (el.hasAttribute && el.hasAttribute('data-count') && !el.dataset.done) { el.dataset.done = '1'; countUp(el); }
    });
  }
  function setupReveal() {
    const items = Array.from(document.querySelectorAll('.reveal'));
    // Elementos animables que no están dentro de un .reveal
    document.querySelectorAll('[data-fill], .mini-bars, .ring').forEach((el) => { if (!el.closest('.reveal')) items.push(el); });
    if (reduce || !('IntersectionObserver' in window)) { items.forEach(activate); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { activate(en.target); io.unobserve(en.target); } });
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
    items.forEach((el) => io.observe(el));
  }

  // Profundidad suave al mover el ratón sobre una tarjeta (solo con ratón y sin movimiento reducido).
  function setupTilt() {
    if (reduce || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    document.querySelectorAll('.tilt').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty('--ry', (x * 5).toFixed(2) + 'deg');
        el.style.setProperty('--rx', (-y * 5).toFixed(2) + 'deg');
      });
      el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
    });
  }

  // Contador anónimo de uso de herramientas: una vez por visita, sin cookies ni identificadores.
  const counted = new Set();
  window.FZUsage = function (tool) {
    if (counted.has(tool) || !window.fetch) return;
    counted.add(tool);
    fetch('/api/usage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool }), credentials: 'omit', keepalive: true }).catch(() => {});
  };

  document.addEventListener('DOMContentLoaded', () => {
    setupReveal();
    setupTilt();
    const toggle = document.querySelector('.nav-toggle');
    const nav = document.getElementById('menu');
    if (toggle && nav) {
      toggle.addEventListener('click', () => {
        const open = nav.classList.toggle('open');
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
      });
      nav.addEventListener('click', (e) => {
        if (e.target.closest('a')) { nav.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && nav.classList.contains('open')) {
          nav.classList.remove('open');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.setAttribute('aria-label', 'Abrir menú');
          toggle.focus();
        }
      });
    }
  });
})();
