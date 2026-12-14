// Utilidades compartidas y menú móvil.
(function () {
  'use strict';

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

  document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.querySelector('.nav-toggle');
    const nav = document.getElementById('menu');
    if (toggle && nav) {
      toggle.addEventListener('click', () => {
        const open = nav.classList.toggle('open');
        toggle.setAttribute('aria-expanded', String(open));
        toggle.textContent = open ? 'Cerrar' : 'Menú';
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && nav.classList.contains('open')) {
          nav.classList.remove('open');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.textContent = 'Menú';
          toggle.focus();
        }
      });
    }
  });
})();
