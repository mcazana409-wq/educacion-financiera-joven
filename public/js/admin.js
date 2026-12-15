// FINZORA · Panel de administración (cliente).
// Este archivo no decide quién entra: el servidor valida cada petición a /api/admin/*.
// Todo lo que llega de la API se pinta con textContent, nunca como HTML.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let csrf = null, me = null, section = null;
  const state = { uPage: 1, uQ: '', cType: '', pStatus: '' };

  // ---------- utilidades ----------
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  }
  const fmt = (n) => new Intl.NumberFormat('es-ES').format(n);
  function toast(msg, kind) {
    const t = el('div', { class: 'toast' + (kind === 'err' ? ' err' : ''), role: 'status', text: msg });
    $('toasts').append(t); setTimeout(() => t.remove(), 3600);
  }
  function showMsg(form, text, kind) {
    const m = form.querySelector('.form-msg');
    if (!m) return;
    m.textContent = text || ''; m.hidden = !text; m.className = 'form-msg alert ' + (kind || 'err');
  }
  function loading(btn, on) { if (btn) { btn.disabled = on; btn.classList.toggle('loading', on); } }

  async function api(path, opts = {}) {
    const init = { method: opts.method || 'GET', credentials: 'same-origin', headers: {} };
    if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    if (init.method !== 'GET' && csrf) init.headers['X-CSRF-Token'] = csrf;
    const res = await fetch('/api/admin/' + path, init);
    let data = {};
    try { data = await res.json(); } catch (e) { /* respuesta vacía */ }
    if (res.status === 401 && path !== 'login') { sessionLost(); throw Object.assign(new Error(data.error || 'Sesión caducada.'), { status: 401 }); }
    if (!res.ok) throw Object.assign(new Error(data.error || 'Ha ocurrido un error.'), { status: res.status });
    return data;
  }

  // ---------- acceso ----------
  async function checkConfig() {
    try {
      const s = await api('status');
      const box = $('config-msg');
      box.hidden = s.configured; box.textContent = s.message || '';
    } catch (e) { /* sin conexión: el formulario mostrará el error */ }
  }
  function showLogin(msg) {
    $('shell').hidden = true; $('login-view').hidden = false;
    const f = $('login-form'); f.reset(); showMsg(f, msg || '', 'err');
    checkConfig();
    setTimeout(() => f.username.focus(), 50);
  }
  function sessionLost() { csrf = null; me = null; showLogin('Tu sesión ha caducado o se ha cerrado. Vuelve a entrar.'); }

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget, btn = f.querySelector('button[type=submit]');
    if (!f.username.value.trim() || !f.password.value) return showMsg(f, 'Escribe el usuario y la contraseña.');
    showMsg(f, ''); loading(btn, true);
    try {
      const r = await api('login', { method: 'POST', body: { username: f.username.value.trim(), password: f.password.value } });
      f.password.value = '';
      csrf = r.csrf; me = r; enter();
    } catch (err) { f.password.value = ''; showMsg(f, err.message); }
    finally { loading(btn, false); }
  });

  function enter() {
    $('login-view').hidden = true; $('shell').hidden = false;
    $('who').textContent = me.actor; $('who-role').textContent = me.role === 'admin' ? 'Administrador' : 'Editor';
    document.querySelectorAll('[data-admin]').forEach((b) => { b.hidden = me.role !== 'admin'; });
    const wanted = (location.hash || '').slice(1);
    go(me.role === 'admin' ? (['resumen', 'usuarios', 'contenido', 'suscripciones', 'privacidad', 'sistema'].includes(wanted) ? wanted : 'resumen') : 'contenido');
  }

  $('logout').addEventListener('click', async (e) => {
    loading(e.currentTarget, true);
    try { await api('logout', { method: 'POST', body: {} }); } catch (err) { /* ya estaba cerrada */ }
    loading(e.currentTarget, false); csrf = null; me = null; history.replaceState(null, '', location.pathname);
    showLogin(''); toast('Sesión cerrada.');
  });

  // ---------- navegación ----------
  const sidebar = $('sidebar'), menuBtn = $('menu-btn'), scrim = $('scrim');
  function menu(open) { sidebar.classList.toggle('open', open); scrim.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open)); }
  menuBtn.addEventListener('click', () => menu(!sidebar.classList.contains('open')));
  scrim.addEventListener('click', () => menu(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu(false); });
  document.querySelectorAll('.sidebar nav button').forEach((b) => b.addEventListener('click', () => { go(b.dataset.section); menu(false); }));
  document.querySelectorAll('[data-reload]').forEach((b) => b.addEventListener('click', () => load(section)));

  function go(name) {
    section = name;
    document.querySelectorAll('.section').forEach((s) => { s.hidden = s.id !== 'sec-' + name; });
    document.querySelectorAll('.sidebar nav button').forEach((b) => { if (b.dataset.section === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    history.replaceState(null, '', '#' + name);
    $('main').focus({ preventScroll: true }); window.scrollTo(0, 0);
    load(name);
  }
  function load(name) {
    const f = { resumen: loadOverview, usuarios: loadUsers, contenido: loadContent, suscripciones: loadPro, privacidad: loadPrivacy, sistema: loadSystem }[name];
    if (f) f().catch((e) => { if (e.status !== 401) toast(e.message, 'err'); });
  }
  const skeleton = (box, n = 3) => { box.replaceChildren(...Array.from({ length: n }, () => el('div', { class: 'skeleton' }))); };
  const empty = (text) => el('div', { class: 'glass empty', text });

  // ---------- confirmación ----------
  const dlg = $('confirm'), dForm = $('confirm-form');
  let onConfirm = null;
  function confirmBox({ title, text, label, expect, ok = 'Confirmar', run }) {
    $('confirm-title').textContent = title; $('confirm-text').textContent = text; $('confirm-ok').textContent = ok;
    $('confirm-field').hidden = !expect; $('confirm-label').textContent = label || ''; $('confirm-input').value = '';
    showMsg(dForm, ''); onConfirm = { run, expect }; dlg.showModal();
    if (expect) $('confirm-input').focus();
  }
  dForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = $('confirm-input').value.trim();
    if (onConfirm.expect && val.toLowerCase() !== onConfirm.expect.toLowerCase()) return showMsg(dForm, 'El texto no coincide.');
    const btn = $('confirm-ok'); loading(btn, true);
    try { await onConfirm.run(val); dlg.close(); } catch (err) { showMsg(dForm, err.message); }
    finally { loading(btn, false); }
  });
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  // ---------- resumen ----------
  function kpi(k, v, s, cls) { return el('div', { class: 'glass kpi ' + (cls || '') }, el('div', { class: 'k', text: k }), el('div', { class: 'v', text: v }), s ? el('div', { class: 's', text: s }) : null); }
  const METRICS = { registros: 'Registros', inicios_sesion: 'Inicios de sesión', movimientos_creados: 'Movimientos guardados', exportaciones: 'Exportaciones', uso_calculadora: 'Calculadora', uso_registro_local: 'Registro sin cuenta', solicitudes_privacidad: 'Solicitudes de privacidad', cuentas_eliminadas: 'Cuentas eliminadas' };
  async function loadOverview() {
    skeleton($('kpis'), 4);
    const d = await api('overview'), t = d.totals;
    $('kpis').replaceChildren(
      kpi('Usuarios registrados', fmt(t.users), t.disabled ? fmt(t.disabled) + ' desactivadas' : 'Todas activas', 'accent'),
      kpi('Usuarios activos', fmt(t.active30), 'Entraron en 30 días · ' + fmt(t.active7) + ' en 7 días', 'good'),
      kpi('Nuevos registros', fmt(t.new7), 'Últimos 7 días · ' + fmt(t.new30) + ' en 30 días'),
      kpi('Movimientos guardados', fmt(t.transactions), 'Total de todas las cuentas'),
      kpi('Pro activos', fmt(d.pro.proActive), fmt(d.pro.sales30) + ' ventas en 30 días · ' + eur(d.pro.revenue30), 'good'),
      kpi('Errores (24 h)', fmt(t.errors24), 'Errores técnicos registrados', t.errors24 ? 'bad' : 'good'),
      kpi('Privacidad pendiente', fmt(d.pendingPrivacy), 'Solicitudes abiertas', d.pendingPrivacy ? 'bad' : '')
    );
    const max = Math.max(1, ...d.registrationsByDay.map((r) => r.n));
    $('reg-chart').replaceChildren(...d.registrationsByDay.map((r, i) => el('div', { class: 'b', title: r.day + ': ' + r.n },
      el('i', { style: `height:${Math.max(2, (r.n / max) * 100)}%;animation-delay:${i * 30}ms` }), r.n ? el('em', { text: r.n }) : null,
      i % 2 === 0 ? el('span', { text: r.day.slice(8) + '/' + r.day.slice(5, 7) }) : null)));
    const umax = Math.max(1, ...d.usage.map((u) => u.n));
    $('usage-list').replaceChildren(...(d.usage.length ? d.usage.map((u, i) => el('div', { class: 'hbar' },
      el('div', { class: 'row' }, el('span', { text: METRICS[u.metric] || u.metric }), el('span', { text: fmt(u.n) })),
      el('div', { class: 'track' }, el('div', { class: 'fill', style: `width:${(u.n / umax) * 100}%;animation-delay:${i * 60}ms` }))))
      : [el('p', { class: 'muted', text: 'Todavía no hay uso registrado.' })]));
    $('ov-errors').replaceChildren(errorsTable(d.recentErrors));
  }
  function errorsTable(rows) {
    if (!rows.length) return el('p', { class: 'muted', text: 'Sin errores registrados. 👍' });
    return el('table', { class: 'table' }, el('thead', null, el('tr', null, el('th', { text: 'Fecha' }), el('th', { text: 'Ruta' }), el('th', { text: 'Código' }))),
      el('tbody', null, rows.map((r) => el('tr', null, el('td', { text: r.at }), el('td', { text: r.route }), el('td', { text: r.code })))));
  }

  // ---------- usuarios ----------
  $('user-search').addEventListener('submit', (e) => { e.preventDefault(); state.uQ = e.currentTarget.q.value.trim(); state.uPage = 1; loadUsers(); });
  $('u-prev').addEventListener('click', () => { if (state.uPage > 1) { state.uPage--; loadUsers(); } });
  $('u-next').addEventListener('click', () => { state.uPage++; loadUsers(); });
  async function loadUsers() {
    const box = $('user-list'); skeleton(box);
    const d = await api('users?q=' + encodeURIComponent(state.uQ) + '&page=' + state.uPage);
    const pages = Math.max(1, Math.ceil(d.total / d.pageSize));
    if (state.uPage > pages) { state.uPage = pages; return loadUsers(); }
    $('u-page').textContent = `Página ${d.page} de ${pages} · ${fmt(d.total)} cuentas`;
    $('u-prev').disabled = d.page <= 1; $('u-next').disabled = d.page >= pages;
    if (!d.users.length) return box.replaceChildren(empty(state.uQ ? 'Ninguna cuenta coincide con la búsqueda.' : 'Todavía no hay cuentas registradas.'));
    box.replaceChildren(...d.users.map(userRow));
  }
  function userRow(u) {
    const active = u.status === 'activa';
    const role = el('select', { 'aria-label': 'Rol de ' + u.email }, el('option', { value: 'usuario', text: 'Usuario' }), el('option', { value: 'editor', text: 'Editor de contenido' }));
    role.value = u.role === 'editor' ? 'editor' : 'usuario';
    role.addEventListener('change', async () => {
      try { await api('users/' + u.id, { method: 'PATCH', body: { role: role.value } }); toast('Rol actualizado.'); }
      catch (e) { toast(e.message, 'err'); role.value = u.role; }
    });
    return el('div', { class: 'glass item' },
      el('div', null, el('div', { class: 'title', text: u.email }),
        el('div', { class: 'meta' }, el('span', { class: 'badge ' + (active ? 'green' : 'red'), text: active ? 'Activa' : 'Desactivada' }),
          u.pro_until ? el('span', { class: 'badge indigo', text: 'Pro hasta ' + u.pro_until }) : null,
          el('span', { text: 'Alta: ' + u.created_at }), el('span', { text: 'Último acceso: ' + (u.last_login_at || '—') }), el('span', { text: fmt(u.movements) + ' movimientos' }))),
      el('div', { class: 'actions' }, role,
        el('button', { class: 'btn ghost small', type: 'button', text: active ? 'Desactivar' : 'Activar', onclick: () => confirmBox({
          title: active ? 'Desactivar cuenta' : 'Activar cuenta',
          text: active ? `${u.email} no podrá entrar y se cerrarán sus sesiones abiertas. Sus datos se conservan.` : `${u.email} podrá volver a entrar.`,
          ok: active ? 'Desactivar' : 'Activar',
          run: async () => { await api('users/' + u.id, { method: 'PATCH', body: { status: active ? 'desactivada' : 'activa' } }); toast('Cuenta actualizada.'); loadUsers(); } }) }),
        el('a', { class: 'btn ghost small', href: '/api/admin/users/' + u.id + '/export', download: true, text: 'Exportar' }),
        el('button', { class: 'btn ghost small', type: 'button', text: 'Borrar datos', onclick: () => confirmBox({
          title: 'Borrar los movimientos', text: `Se eliminarán todos los movimientos de ${u.email}. La cuenta seguirá existiendo. No se puede deshacer.`,
          label: 'Escribe el email de la cuenta para confirmar', expect: u.email, ok: 'Borrar movimientos',
          run: async (v) => { const r = await api('users/' + u.id + '/data', { method: 'DELETE', body: { confirmEmail: v } }); toast(fmt(r.deleted) + ' movimientos eliminados.'); loadUsers(); } }) }),
        el('button', { class: 'btn danger small', type: 'button', text: 'Eliminar', onclick: () => confirmBox({
          title: 'Eliminar cuenta', text: `Se borrarán al momento la cuenta ${u.email} y todos sus datos. No se puede deshacer.`,
          label: 'Escribe el email de la cuenta para confirmar', expect: u.email, ok: 'Eliminar definitivamente',
          run: async (v) => { await api('users/' + u.id, { method: 'DELETE', body: { confirmEmail: v } }); toast('Cuenta eliminada.'); loadUsers(); } }) })));
  }

  // ---------- contenido ----------
  const TYPES = { articulo: 'Artículo', recurso: 'Recurso', faq: 'Pregunta frecuente', curso: 'Curso' };
  const cDlg = $('c-dialog'), cForm = $('c-form');
  let editing = null;
  document.querySelectorAll('[data-ctype]').forEach((b) => b.addEventListener('click', () => {
    state.cType = b.dataset.ctype;
    document.querySelectorAll('[data-ctype]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    loadContent();
  }));
  $('c-new').addEventListener('click', () => openEditor(null));
  function openEditor(item) {
    editing = item; cForm.reset(); showMsg(cForm, '');
    $('c-title').textContent = item ? 'Editar contenido' : 'Nuevo contenido';
    if (item) { cForm.type.value = item.type; cForm.title.value = item.title; cForm.summary.value = item.summary || ''; cForm.body.value = item.body || ''; cForm.url.value = item.url || ''; cForm.pro.checked = Boolean(item.pro); }
    else if (state.cType) cForm.type.value = state.cType;
    cDlg.showModal(); cForm.title.focus();
  }
  cForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.submitter, status = btn && btn.value === 'publicado' ? 'publicado' : 'borrador';
    const body = { type: cForm.type.value, title: cForm.title.value, summary: cForm.summary.value || null, body: cForm.body.value, url: cForm.url.value.trim() || null, status, pro: cForm.pro.checked };
    loading(btn, true);
    try {
      await api(editing ? 'content/' + editing.id : 'content', { method: editing ? 'PATCH' : 'POST', body });
      cDlg.close(); toast(status === 'publicado' ? 'Contenido publicado.' : 'Borrador guardado.'); loadContent();
    } catch (err) { showMsg(cForm, err.message); }
    finally { loading(btn, false); }
  });
  async function loadContent() {
    const box = $('content-list'); skeleton(box);
    const d = await api('content' + (state.cType ? '?type=' + state.cType : ''));
    box.replaceChildren(...(d.items.length ? d.items.map((c) => el('div', { class: 'glass item' },
      el('div', null, el('div', { class: 'title', text: c.title }),
        el('div', { class: 'meta' }, el('span', { class: 'badge indigo', text: TYPES[c.type] }),
          el('span', { class: 'badge ' + (c.status === 'publicado' ? 'green' : 'amber'), text: c.status === 'publicado' ? 'Publicado' : 'Borrador' }),
          c.pro ? el('span', { class: 'badge indigo', text: 'Solo Pro' }) : null,
          el('span', { text: 'Creado ' + c.created_at + ' por ' + c.created_by }), el('span', { text: 'Último cambio ' + c.updated_at + ' por ' + c.updated_by }))),
      el('div', { class: 'actions' },
        el('button', { class: 'btn ghost small', type: 'button', text: 'Editar', onclick: () => openEditor(c) }),
        el('button', { class: 'btn danger small', type: 'button', text: 'Eliminar', onclick: () => confirmBox({
          title: 'Eliminar contenido', text: `Se eliminará «${c.title}». No se puede deshacer.`, ok: 'Eliminar',
          run: async () => { await api('content/' + c.id, { method: 'DELETE', body: { confirm: true } }); toast('Contenido eliminado.'); loadContent(); } }) })),
      c.summary ? el('div', { class: 'body', text: c.summary }) : null))
      : [empty('No hay contenido todavía. Crea el primero con «+ Nuevo».')]));
    const a = await api('audit?scope=content');
    $('content-audit').replaceChildren(auditTable(a.entries));
  }
  const ACTIONS = { pro_concedido: 'Dio acceso Pro', pro_retirado: 'Retiró acceso Pro', contenido_creado: 'Creó', contenido_editado: 'Editó', contenido_eliminado: 'Eliminó', login_ok: 'Entró', login_fallido: 'Intento fallido', login_bloqueado: 'Bloqueado por intentos', login_sin_permiso: 'Sin permiso', logout: 'Salió', usuario_actualizado: 'Actualizó usuario', usuario_eliminado: 'Eliminó usuario', datos_usuario_eliminados: 'Borró datos de usuario', datos_usuario_exportados: 'Exportó datos de usuario', solicitud_privacidad_creada: 'Registró solicitud', solicitud_privacidad_actualizada: 'Actualizó solicitud' };
  function auditTable(rows) {
    if (!rows.length) return el('p', { class: 'muted', text: 'Sin cambios registrados.' });
    return el('table', { class: 'table' }, el('thead', null, el('tr', null, el('th', { text: 'Fecha' }), el('th', { text: 'Quién' }), el('th', { text: 'Acción' }), el('th', { text: 'Detalle' }))),
      el('tbody', null, rows.map((r) => el('tr', null, el('td', { text: r.at }), el('td', { text: r.actor }), el('td', { text: ACTIONS[r.action] || r.action }),
        el('td', { text: [r.details && (r.details.titulo || r.details.estado || r.details.rol || r.details.tipo || r.details.status || r.details.role), r.target && !/^[0-9a-f-]{36}$/.test(r.target) ? r.target : null].filter(Boolean).join(' · ') })))));
  }

  // ---------- suscripciones ----------
  const eur = (n) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n || 0);
  const PSRC = { shopify: 'Shopify', admin: 'Manual' };
  const PST = { activa: ['Activa', 'green'], reembolsada: ['Reembolsada', 'gray'], cancelada: ['Cancelada', 'gray'], revocada: ['Retirada', 'red'] };
  let proQ = '';
  $('pro-search').addEventListener('submit', (e) => { e.preventDefault(); proQ = e.currentTarget.q.value.trim(); loadPro(); });
  $('pro-grant').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget, btn = f.querySelector('button[type=submit]');
    loading(btn, true); showMsg(f, '');
    try { await api('pro/grant', { method: 'POST', body: { email: f.email.value, days: f.days.value, note: f.note.value || null } }); f.reset(); f.days.value = 30; toast('Acceso Pro concedido.'); loadPro(); }
    catch (err) { showMsg(f, err.message); } finally { loading(btn, false); }
  });
  async function loadPro() {
    skeleton($('pro-list'), 2);
    const d = await api('pro' + (proQ ? '?q=' + encodeURIComponent(proQ) : ''));
    $('pro-kpis').replaceChildren(
      kpi('Pro activos', fmt(d.overview.proActive), 'Cuentas con acceso ahora', 'good'),
      kpi('Ventas (30 días)', fmt(d.overview.sales30), 'Pagos recibidos de Shopify'),
      kpi('Ingresos (30 días)', eur(d.overview.revenue30), 'Importe de esos pagos, IVA incluido', 'accent'));
    const cfg = $('pro-config');
    cfg.hidden = d.config.webhookConfigured;
    cfg.className = 'alert err';
    cfg.textContent = 'Falta la variable SHOPIFY_WEBHOOK_SECRET en Railway: los pagos no activarán Pro hasta que la añadas.';
    $('pro-links').textContent = 'Tienda: ' + d.config.shop;
    $('pro-list').replaceChildren(...(d.purchases.length ? d.purchases.map((p) => {
      const [label, color] = PST[p.status];
      return el('div', { class: 'glass item' },
        el('div', null, el('div', { class: 'title', text: p.email }),
          el('div', { class: 'meta' }, el('span', { class: 'badge indigo', text: p.plan === 'manual' ? 'Manual' : 'Pro ' + p.plan }),
            el('span', { class: 'badge ' + color, text: label }), p.current ? el('span', { class: 'badge green', text: 'En curso' }) : null,
            el('span', { text: PSRC[p.source] + (p.order_name ? ' ' + p.order_name : '') }),
            el('span', { text: p.period_start + ' → ' + p.period_end }),
            p.amount != null ? el('span', { text: eur(p.amount) }) : null,
            p.note ? el('span', { text: '«' + p.note + '»' }) : null)),
        el('div', { class: 'actions' }, p.status === 'activa' ? el('button', { class: 'btn danger small', type: 'button', text: 'Retirar', onclick: () => confirmBox({
          title: 'Retirar acceso Pro', text: `Se retirará este periodo de Pro a ${p.email}.` + (p.source === 'shopify' ? ' Esto no cancela ni reembolsa el cobro en Shopify: hazlo allí si corresponde.' : ''), ok: 'Retirar',
          run: async () => { await api('pro/' + p.id + '/revoke', { method: 'POST', body: { confirm: true } }); toast('Acceso retirado.'); loadPro(); } }) }) : null));
    }) : [empty('No hay compras ni accesos Pro todavía.')]));
  }

  // ---------- privacidad ----------
  const PTYPES = { exportacion: 'Exportación', eliminacion: 'Eliminación', otra: 'Otra' };
  const PSTATUS = { pendiente: ['Pendiente', 'amber'], en_curso: ['En curso', 'indigo'], completada: ['Completada', 'green'], rechazada: ['Rechazada', 'gray'] };
  document.querySelectorAll('[data-pstatus]').forEach((b) => b.addEventListener('click', () => {
    state.pStatus = b.dataset.pstatus;
    document.querySelectorAll('[data-pstatus]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    loadPrivacy();
  }));
  $('privacy-new').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget, btn = f.querySelector('button[type=submit]');
    loading(btn, true); showMsg(f, '');
    try { await api('privacy', { method: 'POST', body: { email: f.email.value, type: f.type.value, message: f.message.value || null } }); f.reset(); toast('Solicitud registrada.'); loadPrivacy(); }
    catch (err) { showMsg(f, err.message); }
    finally { loading(btn, false); }
  });
  const RETENTION = [
    ['Cuentas', 'cuentas', 'Hasta que la persona la elimina (o se elimina desde aquí).'],
    ['Movimientos', 'movimientos', 'Mientras exista la cuenta.'],
    ['Sesiones', 'sesiones', '14 días o hasta cerrar sesión.'],
    ['Enlaces de recuperación', 'enlaces_recuperacion', '1 hora; se borran al usarse.'],
    ['Intentos de acceso', 'intentos_acceso', '24 horas (hash, sin email ni IP en claro).'],
    ['Solicitudes de privacidad', 'solicitudes', 'Mientras sea necesario para acreditar que se atendieron.'],
    ['Auditoría', 'auditoria', '1 año. Sin contraseñas.'],
    ['Errores técnicos', 'errores', '90 días. Solo ruta y código.']
  ];
  async function loadPrivacy() {
    const box = $('privacy-list'); skeleton(box, 2);
    const d = await api('privacy' + (state.pStatus ? '?status=' + state.pStatus : ''));
    box.replaceChildren(...(d.requests.length ? d.requests.map(privacyRow) : [empty('No hay solicitudes en este estado.')]));
    $('inventory').replaceChildren(el('table', { class: 'table' },
      el('thead', null, el('tr', null, el('th', { text: 'Dato' }), el('th', { text: 'Registros' }), el('th', { text: 'Conservación' }))),
      el('tbody', null, RETENTION.map(([n, k, r]) => el('tr', null, el('td', { text: n }), el('td', { text: fmt(d.inventory[k]) }), el('td', { text: r }))))));
  }
  function privacyRow(p) {
    const st = el('select', { 'aria-label': 'Estado de la solicitud' }, Object.entries(PSTATUS).map(([v, [t]]) => el('option', { value: v, text: t })));
    st.value = p.status;
    const note = el('input', { placeholder: 'Nota interna (opcional)', maxlength: '1000', value: p.admin_note || '', 'aria-label': 'Nota interna' });
    const save = el('button', { class: 'btn primary small', type: 'button', text: 'Guardar', onclick: async () => {
      loading(save, true);
      try { await api('privacy/' + p.id, { method: 'PATCH', body: { status: st.value, adminNote: note.value || null } }); toast('Solicitud actualizada.'); loadPrivacy(); }
      catch (e) { toast(e.message, 'err'); } finally { loading(save, false); }
    } });
    const tools = [];
    if (p.account_exists && p.user_id && p.type === 'exportacion') tools.push(el('a', { class: 'btn mint small', href: '/api/admin/users/' + p.user_id + '/export', download: true, text: 'Descargar sus datos' }));
    if (p.account_exists && p.user_id && p.type === 'eliminacion') tools.push(el('button', { class: 'btn danger small', type: 'button', text: 'Eliminar su cuenta', onclick: () => confirmBox({
      title: 'Eliminar cuenta', text: `Se borrarán la cuenta ${p.email} y todos sus datos. No se puede deshacer. Después marca la solicitud como completada.`,
      label: 'Escribe el email de la cuenta para confirmar', expect: p.email, ok: 'Eliminar definitivamente',
      run: async (v) => { await api('users/' + p.user_id, { method: 'DELETE', body: { confirmEmail: v } }); toast('Cuenta eliminada.'); loadPrivacy(); } }) }));
    const [label, color] = PSTATUS[p.status];
    return el('div', { class: 'glass item' },
      el('div', null, el('div', { class: 'title', text: p.email }),
        el('div', { class: 'meta' }, el('span', { class: 'badge indigo', text: PTYPES[p.type] }), el('span', { class: 'badge ' + color, text: label }),
          el('span', { text: 'Recibida ' + p.created_at }), p.resolved_at ? el('span', { text: 'Cerrada ' + p.resolved_at + ' por ' + p.resolved_by }) : null,
          p.account_exists ? null : el('span', { text: 'La cuenta ya no existe' }))),
      el('div', { class: 'actions' }, tools),
      p.message ? el('div', { class: 'body', text: '«' + p.message + '»' }) : null,
      el('div', { class: 'inline', style: 'grid-column:1/-1' }, st, note, save));
  }

  // ---------- sistema ----------
  function uptime(s) { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return (d ? d + ' d ' : '') + h + ' h ' + m + ' min'; }
  async function loadSystem() {
    skeleton($('sys-kpis'), 3);
    const [d, a] = await Promise.all([api('system'), api('audit')]);
    $('sys-kpis').replaceChildren(
      kpi('Base de datos', d.database.ok ? 'Conectada' : 'Sin conexión', d.database.ok ? `PostgreSQL ${d.database.version} · ${d.database.latencyMs} ms · ${d.database.size}` : 'Revisa Railway', d.database.ok ? 'good' : 'bad'),
      kpi('Servidor', 'En marcha', `Activo ${uptime(d.app.uptimeSeconds)} · ${d.app.memoryMb} MB · Node ${d.app.node}`, 'good'),
      kpi('Versión', d.app.name + ' ' + d.app.version, d.app.environment + (d.app.region ? ' · ' + d.app.region : ''), 'accent'));
    $('sys-errors').replaceChildren(errorsTable(d.errors));
    $('sys-access').replaceChildren(d.adminAccess.length ? el('table', { class: 'table' },
      el('thead', null, el('tr', null, el('th', { text: 'Fecha' }), el('th', { text: 'Usuario' }), el('th', { text: 'Resultado' }))),
      el('tbody', null, d.adminAccess.map((r) => el('tr', null, el('td', { text: r.at }), el('td', { text: r.actor }),
        el('td', null, el('span', { class: 'badge ' + (r.action === 'login_ok' ? 'green' : r.action === 'logout' ? 'gray' : 'red'), text: ACTIONS[r.action] || r.action }))))))
      : el('p', { class: 'muted', text: 'Sin accesos registrados.' }));
    $('sys-migrations').replaceChildren(el('table', { class: 'table' }, el('tbody', null, d.migrations.map((m) => el('tr', null, el('td', { text: m.name }), el('td', { text: m.at }))))));
    $('sys-audit').replaceChildren(auditTable(a.entries));
  }

  // ---------- arranque ----------
  (async () => {
    try {
      const r = await fetch('/api/admin/me', { credentials: 'same-origin' });
      if (r.ok) { me = await r.json(); csrf = me.csrf; return enter(); }
    } catch (e) { /* sin sesión */ }
    showLogin('');
  })();
})();
