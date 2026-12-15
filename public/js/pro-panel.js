// FINZORA Pro en el panel: metas de ahorro, informes, categorías propias y contenido exclusivo.
// Todo se pinta con textContent; el servidor comprueba en cada petición que la cuenta es Pro.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const eur = (n) => FA.eur.format(n || 0);
  let status = null, goals = [], depositGoal = null;

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  const fmtDate = (iso) => iso ? new Date(iso + (iso.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  document.addEventListener('fz:ready', async () => {
    try { status = await FA.api('/api/pro/status'); } catch (e) { return; }
    const badge = $('pro-badge'), sub = $('pro-sub');
    if (!status.pro) {
      badge.textContent = 'Plan gratis';
      sub.textContent = 'Desbloquea metas de ahorro, informes avanzados, categorías propias y cursos exclusivos.';
      $('pro-locked').hidden = false;
      return;
    }
    badge.textContent = 'FINZORA Pro';
    badge.classList.add('on');
    sub.textContent = 'Activo hasta el ' + fmtDate(String(status.until).slice(0, 10)) + (status.viaShopify ? ' · se renueva automáticamente si no la cancelas' : '');
    if (status.viaShopify) { const m = $('pro-manage'); m.href = status.manageUrl; m.hidden = false; }
    $('pro-app').hidden = false;
    setupTabs();
    setupGoals();
    setupCategories();
    $('rep-months').addEventListener('change', loadReport);
    loadGoals();
  });

  // ---------- pestañas ----------
  const loaded = {};
  function setupTabs() {
    const tabs = document.querySelectorAll('[data-protab]');
    tabs.forEach((t) => t.addEventListener('click', () => {
      tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== t.dataset.protab; });
      const k = t.dataset.protab;
      if (!loaded[k]) { loaded[k] = true; ({ informes: loadReport, categorias: loadCategories, aprende: loadContent })[k]?.(); }
    }));
  }

  // ---------- metas ----------
  function setupGoals() {
    $('goal-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget, btn = f.querySelector('button[type=submit]'), msg = f.querySelector('.form-msg');
      FA.setLoading(btn, true); FA.showMsg(msg, '');
      try {
        await FA.api('/api/pro/goals', { method: 'POST', body: { name: f.name.value, target: f.target.value, deadline: f.deadline.value || null } });
        f.reset(); FA.toast('Meta creada.'); loadGoals();
      } catch (err) { FA.showMsg(msg, err.message, 'err'); }
      finally { FA.setLoading(btn, false); }
    });
    $('deposit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget, btn = f.querySelector('button[type=submit]'), msg = f.querySelector('.form-msg');
      FA.setLoading(btn, true); FA.showMsg(msg, '');
      try {
        await FA.api('/api/pro/goals/' + depositGoal.id + '/deposits', { method: 'POST', body: { kind: f.kind.value, amount: f.amount.value, date: f.date.value } });
        $('deposit-sheet').close(); FA.toast(f.kind.value === 'retirada' ? 'Retirada anotada.' : '¡Aportación anotada!'); loadGoals();
      } catch (err) { FA.showMsg(msg, err.message, 'err'); }
      finally { FA.setLoading(btn, false); }
    });
    $('deposit-cancel').addEventListener('click', () => $('deposit-sheet').close());
  }
  async function loadGoals() {
    const box = $('goal-list');
    try { goals = (await FA.api('/api/pro/goals')).goals; } catch (e) { FA.toast(e.message, 'err'); return; }
    box.replaceChildren();
    if (!goals.length) { box.append(el('p', 'muted', 'Aún no tienes metas. Crea la primera: un viaje, un portátil, un colchón para imprevistos…')); return; }
    goals.forEach((g) => box.append(goalCard(g)));
  }
  function goalCard(g) {
    const c = el('article', 'goal-card');
    const head = el('div', 'goal-head');
    head.append(el('h4', null, g.name), el('span', 'goal-pct', Math.round(g.progress * 100) + ' %'));
    const bar = el('div', 'goal-bar'); const fill = el('i'); fill.style.width = (g.progress * 100).toFixed(1) + '%'; bar.append(fill);
    const meta = el('p', 'goal-meta', eur(g.saved) + ' de ' + eur(g.target));
    c.append(head, bar, meta);
    if (g.deadline) {
      const left = Math.max(0, g.target - g.saved);
      c.append(el('p', 'goal-tip', left <= 0 ? '¡Meta conseguida! 🎉'
        : 'Para llegar el ' + fmtDate(g.deadline) + ': unos ' + eur(g.suggestedPerMonth) + ' al mes durante ' + g.monthsLeft + (g.monthsLeft === 1 ? ' mes.' : ' meses.')));
    } else if (g.progress >= 1) c.append(el('p', 'goal-tip', '¡Meta conseguida! 🎉'));
    const acts = el('div', 'goal-acts');
    const add = el('button', 'btn btn-primary btn-small', 'Aportar'); add.type = 'button'; add.addEventListener('click', () => openDeposit(g, 'aporte'));
    const out = el('button', 'btn btn-secondary btn-small', 'Retirar'); out.type = 'button'; out.addEventListener('click', () => openDeposit(g, 'retirada'));
    const del = el('button', 'btn btn-ghost btn-small', 'Eliminar'); del.type = 'button';
    let armed = false;
    del.addEventListener('click', async () => {
      if (!armed) { armed = true; del.textContent = '¿Seguro? Toca otra vez'; setTimeout(() => { armed = false; del.textContent = 'Eliminar'; }, 3500); return; }
      try { await FA.api('/api/pro/goals/' + g.id, { method: 'DELETE' }); FA.toast('Meta eliminada.'); loadGoals(); } catch (e) { FA.toast(e.message, 'err'); }
    });
    acts.append(add, out, del);
    c.append(acts);
    return c;
  }
  function openDeposit(g, kind) {
    depositGoal = g;
    const f = $('deposit-form'); f.reset(); FA.showMsg(f.querySelector('.form-msg'), '');
    f.querySelector(`input[name=kind][value=${kind}]`).checked = true;
    f.date.value = new Date().toISOString().slice(0, 10);
    $('deposit-title').textContent = g.name;
    $('deposit-sheet').showModal(); f.amount.focus();
  }

  // ---------- informes ----------
  async function loadReport() {
    const months = $('rep-months').value;
    let d;
    try { d = await FA.api('/api/pro/report?months=' + months); } catch (e) { FA.toast(e.message, 'err'); return; }
    const k = $('rep-kpis'); k.replaceChildren();
    const kpi = (label, value, note) => { const b = el('div', 'rep-kpi'); b.append(el('span', null, label), el('strong', null, value)); if (note) b.append(el('small', null, note)); return b; };
    k.append(
      kpi('Ingresos', eur(d.totals.income), 'Media: ' + eur(d.totals.avgIncome) + '/mes'),
      kpi('Gastos', eur(d.totals.expense), 'Media: ' + eur(d.totals.avgExpense) + '/mes'),
      kpi('Balance', eur(d.totals.balance)),
      kpi('Tasa de ahorro', d.totals.savingsRate == null ? '—' : Math.round(d.totals.savingsRate * 100) + ' %', 'Lo que no gastaste de lo que ingresaste'));
    const chart = $('rep-chart'); chart.replaceChildren();
    const max = Math.max(1, ...d.series.map((r) => Math.max(r.income, r.expense)));
    d.series.forEach((r, i) => {
      const col = el('div', 'rep-col'); col.title = r.month + ': ingresos ' + eur(r.income) + ', gastos ' + eur(r.expense);
      const bars = el('div', 'rep-bars');
      const a = el('i', 'inc'); a.style.height = (r.income / max * 100) + '%'; a.style.animationDelay = (i * 35) + 'ms';
      const b = el('i', 'exp'); b.style.height = (r.expense / max * 100) + '%'; b.style.animationDelay = (i * 35 + 20) + 'ms';
      bars.append(a, b);
      const lab = new Date(r.month + '-01T00:00:00').toLocaleDateString('es-ES', { month: 'short' });
      col.append(bars, el('span', null, lab));
      chart.append(col);
    });
    const cats = $('rep-cats'); cats.replaceChildren();
    if (!d.categories.length) { cats.append(el('p', 'muted', 'Sin gastos en este periodo.')); return; }
    const top = d.categories[0].total || 1, sum = d.categories.reduce((a, c) => a + c.total, 0) || 1;
    d.categories.slice(0, 10).forEach((c) => {
      const row = el('div', 'rep-cat');
      const line = el('div', 'rep-cat-line'); line.append(el('span', null, c.category), el('span', null, eur(c.total) + ' · ' + Math.round(c.total / sum * 100) + ' %'));
      const bar = el('div', 'goal-bar'); const f = el('i'); f.style.width = (c.total / top * 100) + '%'; bar.append(f);
      row.append(line, bar); cats.append(row);
    });
    if (d.change) {
      const ch = d.change.expense;
      cats.append(el('p', 'goal-tip', ch === 0 ? 'Este mes llevas el mismo gasto que el anterior.' : 'Este mes llevas ' + eur(Math.abs(ch)) + (ch > 0 ? ' más' : ' menos') + ' de gasto que el mes pasado.'));
    }
  }

  // ---------- categorías propias ----------
  function setupCategories() {
    $('cat-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget, btn = f.querySelector('button[type=submit]'), msg = f.querySelector('.form-msg');
      FA.setLoading(btn, true); FA.showMsg(msg, '');
      try {
        await FA.api('/api/pro/categories', { method: 'POST', body: { kind: f.kind.value, name: f.name.value } });
        f.name.value = ''; FA.toast('Categoría creada.'); loadCategories(); document.dispatchEvent(new Event('fz:categories-changed'));
      } catch (err) { FA.showMsg(msg, err.message, 'err'); }
      finally { FA.setLoading(btn, false); }
    });
  }
  async function loadCategories() {
    let cats;
    try { cats = (await FA.api('/api/categories')).categories.filter((c) => c.own); } catch (e) { FA.toast(e.message, 'err'); return; }
    const box = $('cat-list'); box.replaceChildren();
    if (!cats.length) { box.append(el('p', 'muted', 'Todavía no has creado categorías. Las que crees aparecerán al añadir movimientos.')); return; }
    cats.forEach((c) => {
      const row = el('div', 'own-cat');
      row.append(el('span', 'badge ' + (c.kind === 'ingreso' ? 'in' : 'out'), c.kind === 'ingreso' ? 'Ingreso' : 'Gasto'), el('strong', null, c.name));
      const ren = el('button', 'btn btn-secondary btn-small', 'Renombrar'); ren.type = 'button';
      ren.addEventListener('click', () => {
        const input = el('input'); input.value = c.name; input.maxLength = 30; input.setAttribute('aria-label', 'Nuevo nombre');
        const ok = el('button', 'btn btn-primary btn-small', 'Guardar'); ok.type = 'button';
        ok.addEventListener('click', async () => {
          try { await FA.api('/api/pro/categories/' + c.id, { method: 'PATCH', body: { name: input.value } }); FA.toast('Categoría renombrada.'); loadCategories(); document.dispatchEvent(new Event('fz:categories-changed')); }
          catch (e) { FA.toast(e.message, 'err'); }
        });
        row.replaceChildren(input, ok); input.focus();
      });
      const del = el('button', 'btn btn-ghost btn-small', 'Eliminar'); del.type = 'button';
      let armed = false;
      del.addEventListener('click', async () => {
        if (!armed) { armed = true; del.textContent = 'Sus movimientos pasarán a «Otros». ¿Seguro?'; setTimeout(() => { armed = false; del.textContent = 'Eliminar'; }, 4000); return; }
        try { const r = await FA.api('/api/pro/categories/' + c.id, { method: 'DELETE' }); FA.toast('Categoría eliminada' + (r.moved ? ' · ' + r.moved + ' movimientos pasados a «Otros».' : '.')); loadCategories(); document.dispatchEvent(new Event('fz:categories-changed')); }
        catch (e) { FA.toast(e.message, 'err'); }
      });
      row.append(ren, del); box.append(row);
    });
  }

  // ---------- contenido exclusivo ----------
  async function loadContent() {
    const box = $('pro-content'); box.replaceChildren();
    let items;
    try { items = (await FA.api('/api/pro/content')).items; } catch (e) { FA.toast(e.message, 'err'); return; }
    if (!items.length) { box.append(el('p', 'muted', 'Pronto publicaremos aquí cursos cortos y guías exclusivas para Pro.')); return; }
    const LABEL = { curso: 'Curso', articulo: 'Guía', recurso: 'Recurso', faq: 'Pregunta' };
    items.forEach((it) => {
      const d = el('details', 'pro-item');
      const s = el('summary'); s.append(el('span', 'badge in', LABEL[it.type] || 'Contenido'), document.createTextNode(' ' + it.title)); d.append(s);
      if (it.summary) d.append(el('p', 'cms-summary', it.summary));
      (it.body || '').split(/\n{2,}/).forEach((p) => p.trim() && d.append(el('p', null, p)));
      if (it.url && /^https:\/\//.test(it.url)) { const a = el('a', null, 'Abrir enlace ↗'); a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; d.append(a); }
      box.append(d);
    });
  }
})();
