// Panel privado: resumen del mes, gráfico por categorías, movimientos y gestión de la cuenta.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ICO = (p) => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>';
  const PEN = ICO('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m14 6 4 4"/>');
  const BIN = ICO('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>');
  const fmtDate = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short' });
  const fmtMonth = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });

  let cats = [], txs = [], month = new Date().toISOString().slice(0, 7), editing = null;

  const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + k, 1)); return d.toISOString().slice(0, 7); };

  function renderSummary() {
    let inc = 0, out = 0;
    txs.forEach((t) => { if (t.kind === 'ingreso') inc += t.amount; else out += t.amount; });
    FA.animateMoney($('s-in'), inc);
    FA.animateMoney($('s-out'), out);
    FA.animateMoney($('s-bal'), Math.round((inc - out) * 100) / 100);

    const by = {};
    txs.filter((t) => t.kind === 'gasto').forEach((t) => { by[t.category] = (by[t.category] || 0) + t.amount; });
    const rows = Object.entries(by).sort((a, b) => b[1] - a[1]);
    const chart = $('cat-chart');
    chart.innerHTML = '';
    if (!rows.length) { chart.innerHTML = '<p class="hint" style="color:var(--muted);margin:0">Cuando añadas gastos, aquí verás en qué categorías se va tu dinero.</p>'; return; }
    const max = rows[0][1];
    rows.forEach(([name, val]) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<div class="top"><span></span><b></b></div><div class="track"><i></i></div>';
      row.querySelector('span').textContent = name;
      row.querySelector('b').textContent = FA.eur.format(val);
      chart.appendChild(row);
      const bar = row.querySelector('i');
      requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = (val / max * 100).toFixed(1) + '%'; }));
    });
  }

  function renderList() {
    const list = $('tx-list');
    list.innerHTML = '';
    $('empty').hidden = txs.length > 0;
    list.hidden = txs.length === 0;
    txs.forEach((t, i) => {
      const li = document.createElement('li');
      li.className = 'tx ' + (t.kind === 'ingreso' ? 'in' : 'out');
      li.style.animationDelay = Math.min(i, 12) * 30 + 'ms';
      li.innerHTML = '<span class="badge" aria-hidden="true"></span><div><div class="t1"></div><div class="t2"></div></div>' +
        '<div><div class="amt"></div><div class="acts"><button class="icon-btn" type="button" data-edit aria-label="Editar">' + PEN + '</button><button class="icon-btn danger" type="button" data-del aria-label="Borrar">' + BIN + '</button></div></div>';
      li.querySelector('.badge').textContent = t.kind === 'ingreso' ? '+' : '−';
      li.querySelector('.t1').textContent = t.concept;
      li.querySelector('.t2').textContent = t.category + ' · ' + fmtDate.format(new Date(t.date + 'T12:00:00'));
      li.querySelector('.amt').textContent = (t.kind === 'ingreso' ? '+' : '−') + FA.eur.format(t.amount);
      li.querySelector('[data-edit]').addEventListener('click', () => openSheet(t));
      li.querySelector('[data-del]').addEventListener('click', (e) => removeTx(t, e.currentTarget));
      list.appendChild(li);
    });
  }

  async function load() {
    const [y, m] = month.split('-');
    const label = fmtMonth.format(new Date(+y, +m - 1, 1));
    $('month-label').textContent = label.charAt(0).toUpperCase() + label.slice(1);
    $('loading').hidden = false; $('tx-list').hidden = true; $('empty').hidden = true;
    try {
      const r = await FA.api('/api/transactions?month=' + month);
      txs = r.transactions;
      renderSummary(); renderList();
    } catch (e) {
      if (e.status === 401) return goLogin();
      FA.toast(e.message, 'err');
    } finally { $('loading').hidden = true; }
  }

  function goLogin() { location.replace('entrar.html?next=panel.html'); }

  // ---------- hoja para añadir o editar ----------
  function fillCats(kind, selected) {
    const box = $('f-cats');
    box.innerHTML = '';
    cats.filter((c) => c.kind === kind).forEach((c, i) => {
      const l = document.createElement('label');
      l.innerHTML = '<input type="radio" name="cat"><span></span>';
      const input = l.querySelector('input');
      input.value = c.id;
      input.checked = selected ? c.id === selected : c.name === 'Otros';
      l.querySelector('span').textContent = c.name;
      box.appendChild(l);
    });
  }
  function openSheet(t) {
    editing = t || null;
    const f = $('tx-form');
    f.reset();
    $('sheet-title').textContent = t ? 'Editar movimiento' : 'Nuevo movimiento';
    const kind = t ? t.kind : 'gasto';
    f.querySelector(`input[name="kind"][value="${kind}"]`).checked = true;
    fillCats(kind, t && t.categoryId);
    f.amount.value = t ? String(t.amount).replace('.', ',') : '';
    f.concept.value = t ? t.concept : '';
    f.date.value = t ? t.date : (month === today().slice(0, 7) ? today() : month + '-01');
    FA.showMsg($('tx-msg'), '');
    $('sheet').showModal();
    setTimeout(() => f.amount.focus(), 60);
  }
  async function saveTx(e) {
    e.preventDefault();
    const f = $('tx-form'), btn = $('tx-save');
    const cat = f.querySelector('input[name="cat"]:checked');
    const body = { kind: f.querySelector('input[name="kind"]:checked').value, categoryId: cat ? parseInt(cat.value, 10) : null, amount: f.amount.value, concept: f.concept.value, date: f.date.value };
    FA.setLoading(btn, true);
    try {
      if (editing) await FA.api('/api/transactions/' + editing.id, { method: 'PATCH', body });
      else await FA.api('/api/transactions', { method: 'POST', body });
      $('sheet').close();
      FA.toast(editing ? 'Movimiento actualizado' : 'Movimiento guardado');
      month = body.date.slice(0, 7);
      await load();
    } catch (err) {
      if (err.status === 401) return goLogin();
      FA.showMsg($('tx-msg'), err.message, 'err');
    } finally { FA.setLoading(btn, false); }
  }
  async function removeTx(t, btn) {
    // Confirmación en dos toques, sin ventanas emergentes.
    if (btn.dataset.armed !== '1') {
      btn.dataset.armed = '1';
      btn.setAttribute('aria-label', 'Toca otra vez para borrar');
      btn.style.color = 'var(--coral)'; btn.style.borderColor = 'rgba(255,143,122,.6)';
      FA.toast('Toca otra vez la papelera para borrar «' + t.concept + '»', 'err');
      setTimeout(() => { btn.dataset.armed = ''; btn.style.color = ''; btn.style.borderColor = ''; btn.setAttribute('aria-label', 'Borrar'); }, 3500);
      return;
    }
    try { await FA.api('/api/transactions/' + t.id, { method: 'DELETE' }); FA.toast('Movimiento borrado'); await load(); }
    catch (err) { if (err.status === 401) return goLogin(); FA.toast(err.message, 'err'); }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    let me;
    try { me = await FA.api('/api/me'); } catch (e) { if (e.status === 401) return goLogin(); FA.toast(e.message, 'err'); return; }
    $('who').textContent = me.email;
    $('app').hidden = false;
    if (new URLSearchParams(location.search).get('bienvenida')) { FA.toast('¡Cuenta creada! Añade tu primer movimiento.'); history.replaceState(null, '', 'panel.html'); }
    try { cats = (await FA.api('/api/categories')).categories; } catch (e) { FA.toast(e.message, 'err'); }
    // Las funciones Pro (pro-panel.js) se activan con este aviso y piden recargar categorías si cambian.
    document.addEventListener('fz:categories-changed', async () => {
      try { cats = (await FA.api('/api/categories')).categories; await load(); } catch (e) { /* se reintentará al recargar */ }
    });
    document.dispatchEvent(new CustomEvent('fz:ready', { detail: me }));

    $('prev').addEventListener('click', () => { month = shiftMonth(month, -1); load(); });
    $('next').addEventListener('click', () => { month = shiftMonth(month, 1); load(); });
    document.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => openSheet(null)));
    $('tx-form').addEventListener('submit', saveTx);
    $('tx-cancel').addEventListener('click', () => $('sheet').close());
    $('tx-form').querySelectorAll('input[name="kind"]').forEach((r) => r.addEventListener('change', () => fillCats(r.value)));

    $('logout').addEventListener('click', async (e) => {
      FA.setLoading(e.currentTarget, true);
      try { await FA.api('/api/auth/logout', { method: 'POST' }); } catch (err) { /* da igual: salimos */ }
      location.href = 'entrar.html?salida=1';
    });

    $('privacy-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget, btn = f.querySelector('button[type="submit"]'), msg = f.querySelector('.form-msg');
      FA.setLoading(btn, true);
      try {
        await FA.api('/api/privacy-requests', { method: 'POST', body: { type: f.type.value, message: f.message.value.trim() || null } });
        f.reset(); FA.showMsg(msg, 'Solicitud enviada. La revisaremos y te responderemos por email.', 'ok');
      } catch (err) { FA.showMsg(msg, err.message, 'err'); }
      finally { FA.setLoading(btn, false); }
    });

    $('delete-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget, btn = f.querySelector('button[type="submit"]'), msg = f.querySelector('.form-msg');
      if (f.confirmText.value.trim().toUpperCase() !== 'ELIMINAR') return FA.showMsg(msg, 'Escribe ELIMINAR para confirmar.', 'err');
      FA.setLoading(btn, true);
      try {
        await FA.api('/api/account', { method: 'DELETE', body: { password: f.password.value } });
        location.href = 'index.html?cuenta=eliminada';
      } catch (err) { FA.showMsg(msg, err.message, 'err'); }
      finally { FA.setLoading(btn, false); }
    });

    load();
  });
})();
