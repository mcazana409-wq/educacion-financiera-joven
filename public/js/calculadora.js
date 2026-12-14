// Calculadora de presupuesto. Cálculos en el navegador; cifras guardadas en localStorage.
(function () {
  'use strict';

  const KEY = 'finzora.calculadora.v1';
  // Conserva los datos guardados con nombres anteriores de la web.
  try {
    if (localStorage.getItem(KEY) === null) {
      for (const old of ['financeai.calculadora.v1', 'pastaclara.calculadora.v1']) {
        const v = localStorage.getItem(old);
        if (v !== null) { localStorage.setItem(KEY, v); localStorage.removeItem(old); break; }
      }
    }
  } catch (e) { /* almacenamiento no disponible */ }
  const $ = (id) => document.getElementById(id);
  const num = (el) => {
    const v = window.PCParse(el.value);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  };
  const sliders = ['needs', 'wants', 'save'];

  function state() {
    return {
      income: $('c-income').value, fixed: $('c-fixed').value, goal: $('c-goal').value,
      needs: +$('r-needs').value, wants: +$('r-wants').value, save: +$('r-save').value
    };
  }

  function restore() {
    const s = window.PCStore.get(KEY, null);
    if (!s || typeof s !== 'object') return;
    ['income', 'fixed', 'goal'].forEach((k) => { if (typeof s[k] === 'string') $('c-' + k).value = s[k]; });
    sliders.forEach((k) => { if (Number.isFinite(s[k]) && s[k] >= 0 && s[k] <= 100) $('r-' + k).value = s[k]; });
  }

  function msg(cls, text) {
    const p = document.createElement('p');
    p.className = 'msg ' + cls; p.textContent = text;
    $('c-msgs').appendChild(p);
  }

  function update() {
    const income = num($('c-income'));
    const fixed = num($('c-fixed'));
    const goal = num($('c-goal'));
    const pct = {};
    sliders.forEach((k) => { pct[k] = +$('r-' + k).value; $('o-' + k).textContent = pct[k] + ' %'; });
    const total = pct.needs + pct.wants + pct.save;

    const scale = total > 0 ? 100 / total : 0;
    sliders.forEach((k) => { $('v-' + k).style.width = (pct[k] * scale) + '%'; });

    const amt = {};
    sliders.forEach((k) => {
      amt[k] = income * pct[k] / 100;
      $('a-' + k).textContent = income ? window.PCFormat(amt[k]) : '—';
    });

    $('c-msgs').innerHTML = '';
    if (total !== 100) {
      msg('warn', `Los porcentajes suman ${total} %. Ajústalos para que sumen 100 %.`);
    } else if (!income) {
      msg('info', 'Escribe tu ingreso mensual para ver el reparto en euros.');
    } else {
      if (fixed > 0) {
        if (fixed <= amt.needs) {
          msg('ok', `Tus gastos fijos (${window.PCFormat(fixed)}) caben en el bloque de necesidades. Te sobran ${window.PCFormat(amt.needs - fixed)} en ese bloque.`);
        } else {
          msg('warn', `Tus gastos fijos (${window.PCFormat(fixed)}) superan el bloque de necesidades en ${window.PCFormat(fixed - amt.needs)}. Puedes revisar los porcentajes o mirar qué fijos se pueden ajustar.`);
        }
        if (fixed > income) {
          msg('warn', 'Tus gastos fijos son mayores que tu ingreso. Si te ocurre de forma habitual, puede ayudarte hablar con alguien de confianza o con un profesional.');
        }
      }
    }

    if (goal > 0 && total === 100 && amt.save > 0) {
      const months = Math.ceil(goal / amt.save);
      $('c-months').textContent = months === 1 ? '≈ 1 mes' : `≈ ${months} meses`;
    } else {
      $('c-months').textContent = '—';
    }

    window.PCStore.set(KEY, state());
  }

  document.addEventListener('DOMContentLoaded', () => {
    restore();
    ['c-income', 'c-fixed', 'c-goal'].forEach((id) => $(id).addEventListener('input', update));
    sliders.forEach((k) => $('r-' + k).addEventListener('input', update));
    document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const [n, w, s] = b.getAttribute('data-preset').split(',').map(Number);
      $('r-needs').value = n; $('r-wants').value = w; $('r-save').value = s; update();
    }));
    $('c-reset').addEventListener('click', () => {
      window.PCStore.remove(KEY);
      ['c-income', 'c-fixed', 'c-goal'].forEach((id) => { $(id).value = ''; });
      $('r-needs').value = 50; $('r-wants').value = 30; $('r-save').value = 20;
      update();
      window.PCStore.remove(KEY);
    });
    $('calc-form').addEventListener('submit', (e) => e.preventDefault());
    $('c-income').addEventListener('change', () => { if (window.PCParse($('c-income').value) > 0 && window.FZUsage) window.FZUsage('calculadora'); });
    update();
  });
})();
