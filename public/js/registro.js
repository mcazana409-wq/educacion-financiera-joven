// Registro de ingresos y gastos. Todo se guarda en localStorage del navegador.
(function () {
  'use strict';

  const KEY = 'finzora.registro.v1';
  // Conserva los datos guardados con nombres anteriores de la web.
  try {
    if (localStorage.getItem(KEY) === null) {
      for (const old of ['financeai.registro.v1', 'pastaclara.registro.v1']) {
        const v = localStorage.getItem(old);
        if (v !== null) { localStorage.setItem(KEY, v); localStorage.removeItem(old); break; }
      }
    }
  } catch (e) { /* almacenamiento no disponible */ }
  const CATS = {
    gasto: ['Vivienda', 'Comida', 'Transporte', 'Ocio', 'Suscripciones', 'Ropa', 'Estudios', 'Salud', 'Regalos', 'Otros'],
    ingreso: ['Nómina', 'Beca', 'Paga', 'Trabajo puntual', 'Venta', 'Otros']
  };

  const $ = (id) => document.getElementById(id);
  let entries = [];

  function load() {
    const data = window.PCStore.get(KEY, []);
    entries = Array.isArray(data) ? data.filter(valid) : [];
  }
  function save() {
    const ok = window.PCStore.set(KEY, entries);
    if (!ok) showError('Tu navegador no permite guardar datos: lo que anotes se perderá al cerrar la página.');
  }
  function valid(e) {
    return e && typeof e.id === 'string' && (e.type === 'gasto' || e.type === 'ingreso') &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.date) && typeof e.concept === 'string' &&
      typeof e.cat === 'string' && Number.isFinite(e.amount) && e.amount > 0;
  }
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function today() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function showError(msg) {
    const el = $('form-error');
    el.textContent = msg; el.hidden = !msg;
  }

  function fillCats() {
    const type = document.querySelector('input[name="type"]:checked').value;
    const sel = $('f-cat');
    sel.innerHTML = '';
    CATS[type].forEach((c) => {
      const o = document.createElement('option'); o.value = c; o.textContent = c; sel.appendChild(o);
    });
  }

  function render() {
    const month = $('f-month').value;
    const list = entries.filter((e) => e.date.startsWith(month))
      .sort((a, b) => b.date.localeCompare(a.date));

    let inc = 0, out = 0;
    const byCat = {};
    list.forEach((e) => {
      if (e.type === 'ingreso') inc += e.amount;
      else { out += e.amount; byCat[e.cat] = (byCat[e.cat] || 0) + e.amount; }
    });
    tween($('s-in'), inc);
    tween($('s-out'), out);
    const bal = $('s-bal');
    tween(bal, inc - out);
    bal.style.color = inc - out < 0 ? 'var(--coral)' : 'var(--ink)';

    const body = $('entries-body');
    body.innerHTML = '';
    if (!list.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5; td.className = 'empty';
      td.textContent = 'Todavía no hay movimientos este mes. Añade el primero arriba.';
      tr.appendChild(td); body.appendChild(tr);
    }
    list.forEach((e) => {
      const tr = document.createElement('tr');
      const [y, m, d] = e.date.split('-');
      tr.innerHTML = `
        <td class="c-date">${d}/${m}/${y}</td>
        <td class="c-concept"></td>
        <td class="c-cat"><span class="tag"></span></td>
        <td class="amount ${e.type === 'ingreso' ? 'in' : 'out'}">${e.type === 'ingreso' ? '+' : '−'}${window.PCFormat(e.amount)}</td>
        <td class="c-actions"><button class="btn btn-ghost btn-small" type="button" data-del="${e.id}" aria-label="Eliminar movimiento">✕</button></td>`;
      // textContent para evitar inyectar HTML desde el texto del usuario
      tr.querySelector('.c-concept').textContent = e.concept;
      tr.querySelector('.tag').textContent = e.cat;
      body.appendChild(tr);
    });

    const bars = $('cat-bars');
    bars.innerHTML = '';
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    if (!cats.length) {
      const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'Sin gastos registrados este mes.';
      bars.appendChild(p);
    }
    const max = cats.length ? cats[0][1] : 1;
    cats.forEach(([cat, val]) => {
      const row = document.createElement('div');
      row.className = 'cat-row';
      row.innerHTML = `<span class="name"></span><div class="bar"><span style="width:${(val / max * 100).toFixed(1)}%"></span></div><span class="val">${window.PCFormat(val)}</span>`;
      row.querySelector('.name').textContent = cat;
      bars.appendChild(row);
    });
  }

  // Las cifras cambian con una transición corta en lugar de saltar.
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function tween(el, to) {
    const from = parseFloat(el.dataset.v || '0');
    el.dataset.v = String(to);
    if (reduceMotion || from === to) { el.textContent = window.PCFormat(to); return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 600), e = 1 - Math.pow(1 - p, 3);
      el.textContent = window.PCFormat(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function exportCsv() {
    if (!entries.length) { alertMsg('No hay movimientos para exportar.'); return; }
    const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const rows = [['fecha', 'tipo', 'concepto', 'categoria', 'importe']]
      .concat(entries.slice().sort((a, b) => a.date.localeCompare(b.date))
        .map((e) => [e.date, e.type, e.concept, e.cat, e.amount.toFixed(2).replace('.', ',')]));
    const csv = '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'mis-movimientos.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function alertMsg(msg) { showError(msg); setTimeout(() => showError(''), 3500); }

  document.addEventListener('DOMContentLoaded', () => {
    load();
    $('f-date').value = today();
    $('f-month').value = today().slice(0, 7);
    fillCats();

    document.querySelectorAll('input[name="type"]').forEach((r) => r.addEventListener('change', fillCats));
    $('f-month').addEventListener('change', render);

    $('entry-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const type = document.querySelector('input[name="type"]:checked').value;
      const date = $('f-date').value;
      const concept = $('f-concept').value.trim().slice(0, 60);
      const amount = Math.round(window.PCParse($('f-amount').value) * 100) / 100;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return showError('Elige una fecha.');
      if (!concept) return showError('Escribe un concepto (por ejemplo, “abono transporte”).');
      if (!Number.isFinite(amount) || amount <= 0) return showError('El importe debe ser un número mayor que 0.');
      if (amount > 1e7) return showError('Ese importe parece demasiado alto. Revísalo.');
      showError('');
      entries.push({ id: uid(), type, date, concept, cat: $('f-cat').value, amount });
      save();
      if (window.FZUsage) window.FZUsage('registro_local');
      $('f-month').value = date.slice(0, 7);
      $('f-concept').value = ''; $('f-amount').value = '';
      $('f-concept').focus();
      render();
    });

    $('entries-body').addEventListener('click', (ev) => {
      const id = ev.target.closest('[data-del]')?.getAttribute('data-del');
      if (!id) return;
      entries = entries.filter((e) => e.id !== id);
      save(); render();
    });

    $('btn-export').addEventListener('click', exportCsv);
    $('btn-clear').addEventListener('click', () => {
      if (!entries.length) return alertMsg('No hay datos guardados.');
      if (window.confirm('¿Borrar todos tus movimientos de este navegador? No se puede deshacer.')) {
        entries = []; window.PCStore.remove(KEY); render();
      }
    });

    render();
  });
})();
