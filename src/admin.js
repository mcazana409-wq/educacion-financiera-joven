// Administración de FINZORA: acceso, autorización y acciones del panel /panel-admin.html.
// Todo se comprueba en el servidor: la página solo muestra lo que esta API devuelve
// a una sesión de administración válida.
'use strict';
const os = require('os');
const db = require('./db');
const S = require('./security');
const { PROD, json, fail, readBody, cookies, clientIp, cookieHeader } = require('./http');
const pkg = require('../package.json');
const pro = require('./pro');

const ADMIN_USER = 'Admin';
const COOKIE = PROD ? '__Host-fa_admin' : 'fa_admin';
const SESSION_HOURS = 8;        // caducidad absoluta
const IDLE_MINUTES = 30;        // caducidad por inactividad
const STARTED = Date.now();
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

// ---------- contraseña de Admin (variable secreta ADMIN_PASSWORD) ----------
// Al arrancar se convierte en un hash Argon2id en memoria y se borra de process.env,
// de modo que la contraseña en claro no queda accesible para el resto del proceso.
const WEAK = new Set(['admin', 'administrador', 'password', 'contraseña', 'changeme', 'cambiame', 'finzora', 'finance', '123456789012', 'qwertyuiop12']);
let adminHash = null;
let configError = null;
const ready = (async () => {
  const pw = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  if (!pw) { configError = 'missing'; return; }
  if (pw.length < 12 || pw.length > 200 || WEAK.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw)) { configError = 'weak'; return; }
  adminHash = await S.hashPassword(pw);
})();

const CONFIG_MSG = {
  missing: 'El acceso de administración no está configurado: falta la variable ADMIN_PASSWORD en Railway.',
  weak: 'El acceso de administración está bloqueado: ADMIN_PASSWORD es demasiado débil (mínimo 12 caracteres y no puede ser una contraseña predeterminada).'
};

// ---------- utilidades ----------
// Hash de la IP con una sal aleatoria por arranque: permite ver patrones recientes sin poder recuperar la IP.
const IP_SALT = S.token(16);
const ipHash = (req) => S.sha256(IP_SALT + clientIp(req));
async function audit(req, actor, action, target = null, details = null) {
  try {
    await db.query('INSERT INTO audit_log (actor, action, target, details, ip_hash) VALUES ($1, $2, $3, $4, $5)',
      [String(actor).slice(0, 254), action, target ? String(target).slice(0, 254) : null, details ? JSON.stringify(details) : null, req ? ipHash(req) : null]);
  } catch (e) { console.error('[admin] no se pudo registrar la auditoría', e.code || ''); }
}
async function count(metric) {
  if (!db.enabled) return;
  try { await db.query('INSERT INTO usage_daily (day, metric, count) VALUES (current_date, $1, 1) ON CONFLICT (day, metric) DO UPDATE SET count = usage_daily.count + 1', [metric]); }
  catch (e) { /* los contadores nunca deben romper una petición */ }
}
function logError(route, code) {
  if (!db.enabled) return;
  db.query('INSERT INTO error_log (route, code) VALUES ($1, $2)', [String(route).slice(0, 100), String(code).slice(0, 40)]).catch(() => {});
}
// Límite en memoria para los contadores anónimos de uso (sin guardar la IP).
const usageHits = new Map();
function throttleUsage(ip) {
  const now = Date.now(), k = S.sha256(ip).toString('hex');
  const h = (usageHits.get(k) || []).filter((t) => now - t < 3600e3);
  h.push(now); usageHits.set(k, h);
  if (usageHits.size > 5000) usageHits.clear();
  return h.length > 60;
}
const cleanUser = (v) => (typeof v === 'string' ? v.trim().slice(0, 254) : '');
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);
const param = (req, k) => new URL(req.url, 'http://x').searchParams.get(k);

function setCookie(res, value, maxAge) { res.setHeader('Set-Cookie', cookieHeader(COOKIE, value, maxAge, 'Strict')); }

async function getAdminSession(req) {
  const raw = cookies(req)[COOKIE];
  if (!raw || raw.length > 100) return null;
  const r = await db.query(
    `UPDATE admin_sessions SET last_seen_at = now()
      WHERE token_hash = $1 AND expires_at > now() AND last_seen_at > now() - ($2 || ' minutes')::interval
      RETURNING id, actor, role, user_id, csrf_token`, [S.sha256(raw), String(IDLE_MINUTES)]);
  const s = r.rows[0];
  if (!s) return null;
  if (s.role === 'admin' && (configError || !adminHash)) return null;            // si se retira la variable, se corta el acceso
  if (s.user_id) {                                                                 // editores: la cuenta debe seguir activa y con su rol
    const u = await db.query('SELECT role, status FROM users WHERE id = $1', [s.user_id]);
    if (!u.rows.length || u.rows[0].status !== 'activa' || u.rows[0].role !== s.role) {
      await db.query('DELETE FROM admin_sessions WHERE id = $1', [s.id]);
      return null;
    }
  }
  return s;
}

// ---------- validación de contenido ----------
function validContent(b) {
  const type = ['articulo', 'recurso', 'faq', 'curso'].includes(b.type) ? b.type : null;
  const title = S.cleanText(b.title, 140);
  const summary = b.summary ? S.cleanText(b.summary, 300) : null;
  const body = typeof b.body === 'string' ? b.body.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim() : '';
  const url = b.url ? String(b.url).trim() : null;
  const status = b.status === 'publicado' ? 'publicado' : 'borrador';
  if (!type) return { error: 'Elige el tipo de contenido.' };
  if (!title) return { error: 'El título es obligatorio (máximo 140 caracteres).' };
  if (b.summary && !summary) return { error: 'El resumen no puede superar 300 caracteres.' };
  if (body.length > 20000) return { error: 'El texto no puede superar 20.000 caracteres.' };
  if (url && (url.length > 500 || !/^https:\/\/[^\s<>"']+$/.test(url))) return { error: 'El enlace debe empezar por https:// y no contener espacios.' };
  if (type === 'faq' && !body) return { error: 'Escribe la respuesta de la pregunta frecuente.' };
  return { type, title, summary, body, url, status, pro: b.pro === true };
}
const CONTENT_COLS = "id, type, title, summary, body, url, status, pro, created_by, updated_by, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS created_at, to_char(updated_at, 'YYYY-MM-DD HH24:MI') AS updated_at";

// ---------- rutas /api/admin/* ----------
async function handle(req, res, pathname) {
  await ready;
  const method = req.method;
  const mutating = method !== 'GET' && method !== 'HEAD';

  if (pathname === '/api/admin/status' && method === 'GET') {
    return json(res, 200, { configured: !configError, message: configError ? CONFIG_MSG[configError] : null });
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    const body = await readBody(req);
    const username = cleanUser(body.username);
    const pw = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    const ipKey = 'adm-ip:' + clientIp(req), userKey = 'adm-user:' + username.toLowerCase();
    if (await S.tooManyAttempts([ipKey], 5, 15) || await S.tooManyAttempts([userKey], 10, 15)) {
      await audit(req, username || '(vacío)', 'login_bloqueado');
      return fail(res, 429, 'Demasiados intentos. Espera 15 minutos antes de volver a probar.');
    }
    let ok = false, role = null, userId = null, actor = username;
    if (username === ADMIN_USER) {
      if (configError) return fail(res, 503, CONFIG_MSG[configError]);
      ok = await S.verifyPassword(adminHash, pw);
      role = 'admin';
    } else {
      const email = S.cleanEmail(username);
      const u = email ? await db.query('SELECT id, email, password_hash, role, status FROM users WHERE email = $1', [email]) : { rows: [] };
      const row = u.rows[0];
      const pwOk = row ? await S.verifyPassword(row.password_hash, pw) : (await S.burnTime(pw), false);
      // Solo los editores activos pueden entrar; un usuario normal recibe el mismo mensaje que con datos incorrectos.
      if (pwOk && row.status === 'activa' && row.role === 'editor') { ok = true; role = 'editor'; userId = row.id; actor = row.email; }
      else if (pwOk) await audit(req, row.email, 'login_sin_permiso');
    }
    if (!ok) {
      await S.recordAttempt([ipKey, userKey]);
      await audit(req, username || '(vacío)', 'login_fallido');
      return fail(res, 401, 'Usuario o contraseña incorrectos, o sin permiso de administración.');
    }
    await S.clearAttempts([userKey, ipKey]);
    const raw = S.token(32), csrf = S.token(24);
    await db.query("INSERT INTO admin_sessions (token_hash, csrf_token, actor, role, user_id, expires_at) VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' hours')::interval)",
      [S.sha256(raw), csrf, actor, role, userId, String(SESSION_HOURS)]);
    setCookie(res, raw, SESSION_HOURS * 3600);
    await audit(req, actor, 'login_ok', null, { rol: role });
    return json(res, 200, { actor, role, csrf });
  }

  const sess = await getAdminSession(req);
  if (!sess) {
    if (cookies(req)[COOKIE]) setCookie(res, '', 0);
    return fail(res, 401, 'Inicia sesión como administrador.');
  }
  if (mutating && req.headers['x-csrf-token'] !== sess.csrf_token) return fail(res, 403, 'La sesión no es válida. Recarga la página.');
  const isAdmin = sess.role === 'admin';
  const who = sess.actor;

  if (pathname === '/api/admin/me' && method === 'GET') return json(res, 200, { actor: who, role: sess.role, csrf: sess.csrf_token, idleMinutes: IDLE_MINUTES });

  if (pathname === '/api/admin/logout' && method === 'POST') {
    await db.query('DELETE FROM admin_sessions WHERE id = $1', [sess.id]);
    setCookie(res, '', 0);
    await audit(req, who, 'logout');
    return json(res, 200, { ok: true });
  }

  // ---------- contenido (admin y editores) ----------
  if (pathname === '/api/admin/content' && method === 'GET') {
    const type = param(req, 'type');
    const r = ['articulo', 'recurso', 'faq', 'curso'].includes(type)
      ? await db.query(`SELECT ${CONTENT_COLS} FROM content_items WHERE type = $1 ORDER BY updated_at DESC LIMIT 200`, [type])
      : await db.query(`SELECT ${CONTENT_COLS} FROM content_items ORDER BY updated_at DESC LIMIT 200`);
    return json(res, 200, { items: r.rows });
  }
  if (pathname === '/api/admin/content' && method === 'POST') {
    const v = validContent(await readBody(req));
    if (v.error) return fail(res, 400, v.error);
    const r = await db.query(`INSERT INTO content_items (type, title, summary, body, url, status, pro, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING ${CONTENT_COLS}`,
      [v.type, v.title, v.summary, v.body, v.url, v.status, v.pro, who]);
    await audit(req, who, 'contenido_creado', r.rows[0].id, { tipo: v.type, titulo: v.title, estado: v.status });
    return json(res, 201, { item: r.rows[0] });
  }
  let m = pathname.match(new RegExp(`^/api/admin/content/(${UUID})$`));
  if (m && method === 'PATCH') {
    const v = validContent(await readBody(req));
    if (v.error) return fail(res, 400, v.error);
    const r = await db.query(`UPDATE content_items SET type=$2, title=$3, summary=$4, body=$5, url=$6, status=$7, pro=$9, updated_by=$8, updated_at=now() WHERE id=$1 RETURNING ${CONTENT_COLS}`,
      [m[1], v.type, v.title, v.summary, v.body, v.url, v.status, who, v.pro]);
    if (!r.rows.length) return fail(res, 404, 'No se ha encontrado el contenido.');
    await audit(req, who, 'contenido_editado', m[1], { titulo: v.title, estado: v.status });
    return json(res, 200, { item: r.rows[0] });
  }
  if (m && method === 'DELETE') {
    const body = await readBody(req);
    if (body.confirm !== true) return fail(res, 400, 'Confirma la eliminación.');
    const r = await db.query('DELETE FROM content_items WHERE id = $1 RETURNING title', [m[1]]);
    if (!r.rows.length) return fail(res, 404, 'No se ha encontrado el contenido.');
    await audit(req, who, 'contenido_eliminado', m[1], { titulo: r.rows[0].title });
    return json(res, 200, { ok: true });
  }
  if (pathname === '/api/admin/audit' && method === 'GET') {
    const scope = param(req, 'scope');
    if (!isAdmin && scope !== 'content') return fail(res, 403, 'No tienes permiso para ver esta sección.');
    const r = scope === 'content'
      ? await db.query("SELECT actor, action, target, details, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS at FROM audit_log WHERE action LIKE 'contenido\\_%' ORDER BY created_at DESC LIMIT 50")
      : await db.query("SELECT actor, action, target, details, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS at FROM audit_log ORDER BY created_at DESC LIMIT 100");
    return json(res, 200, { entries: r.rows });
  }

  // ---------- a partir de aquí, solo Admin ----------
  if (!isAdmin) return fail(res, 403, 'No tienes permiso para ver esta sección.');

  if (pathname === '/api/admin/overview' && method === 'GET') {
    const [totals, perDay, usage, errors, pending, content] = await Promise.all([
      db.query(`SELECT
          (SELECT count(*) FROM users)::int AS users,
          (SELECT count(*) FROM users WHERE status = 'desactivada')::int AS disabled,
          (SELECT count(*) FROM users WHERE last_login_at > now() - interval '30 days')::int AS active30,
          (SELECT count(DISTINCT user_id) FROM sessions WHERE last_seen_at > now() - interval '7 days')::int AS active7,
          (SELECT count(*) FROM users WHERE created_at > now() - interval '7 days')::int AS new7,
          (SELECT count(*) FROM users WHERE created_at > now() - interval '30 days')::int AS new30,
          (SELECT count(*) FROM transactions)::int AS transactions,
          (SELECT count(*) FROM error_log WHERE created_at > now() - interval '24 hours')::int AS errors24`),
      db.query(`SELECT to_char(d, 'YYYY-MM-DD') AS day, (SELECT count(*) FROM users WHERE created_at::date = d)::int AS n
                  FROM generate_series(current_date - 13, current_date, interval '1 day') AS d ORDER BY d`),
      db.query("SELECT metric, sum(count)::int AS n FROM usage_daily WHERE day > current_date - 30 GROUP BY metric ORDER BY n DESC"),
      db.query("SELECT route, code, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS at FROM error_log ORDER BY created_at DESC LIMIT 5"),
      db.query("SELECT count(*)::int AS n FROM privacy_requests WHERE status IN ('pendiente','en_curso')"),
      db.query("SELECT status, count(*)::int AS n FROM content_items GROUP BY status")
    ]);
    return json(res, 200, { pro: await pro.adminOverview(), totals: totals.rows[0], registrationsByDay: perDay.rows, usage: usage.rows, recentErrors: errors.rows, pendingPrivacy: pending.rows[0].n, content: content.rows });
  }

  // ---------- usuarios ----------
  if (pathname === '/api/admin/users' && method === 'GET') {
    const q = (param(req, 'q') || '').trim().slice(0, 100);
    const page = Math.max(1, Math.min(1000, parseInt(param(req, 'page'), 10) || 1));
    const where = q ? "WHERE u.email ILIKE $1 ESCAPE '\\'" : '';
    const args = q ? ['%' + likeEscape(q.toLowerCase()) + '%'] : [];
    const total = await db.query(`SELECT count(*)::int AS n FROM users u ${where}`, args);
    const r = await db.query(
      `SELECT u.id, u.email, u.role, u.status, to_char(u.created_at, 'YYYY-MM-DD') AS created_at, to_char(u.last_login_at, 'YYYY-MM-DD HH24:MI') AS last_login_at,
              (SELECT count(*) FROM transactions t WHERE t.user_id = u.id)::int AS movements,
              (SELECT to_char(max(period_end), 'YYYY-MM-DD') FROM pro_purchases p WHERE p.email = u.email AND p.status = 'activa' AND p.period_start <= now() AND p.period_end > now()) AS pro_until
         FROM users u ${where} ORDER BY u.created_at DESC LIMIT 25 OFFSET $${args.length + 1}`, args.concat([(page - 1) * 25]));
    return json(res, 200, { users: r.rows, total: total.rows[0].n, page, pageSize: 25 });
  }
  m = pathname.match(new RegExp(`^/api/admin/users/(${UUID})(/export|/data)?$`));
  if (m && !m[2] && method === 'PATCH') {
    const body = await readBody(req);
    const u = await db.query('SELECT email, role, status FROM users WHERE id = $1', [m[1]]);
    if (!u.rows.length) return fail(res, 404, 'No se ha encontrado el usuario.');
    const changes = {};
    if (body.status !== undefined) {
      if (!['activa', 'desactivada'].includes(body.status)) return fail(res, 400, 'Estado no válido.');
      changes.status = body.status;
    }
    if (body.role !== undefined) {
      if (!['usuario', 'editor'].includes(body.role)) return fail(res, 400, 'Rol no válido. El rol admin está reservado a la cuenta Admin.');
      changes.role = body.role;
    }
    if (!Object.keys(changes).length) return fail(res, 400, 'No hay cambios.');
    await db.query('UPDATE users SET status = COALESCE($2, status), role = COALESCE($3, role), updated_at = now() WHERE id = $1', [m[1], changes.status || null, changes.role || null]);
    if (changes.status === 'desactivada') {
      await db.query('DELETE FROM sessions WHERE user_id = $1', [m[1]]);
      await db.query('DELETE FROM admin_sessions WHERE user_id = $1', [m[1]]);
    }
    if (changes.role) await db.query('DELETE FROM admin_sessions WHERE user_id = $1', [m[1]]);
    await audit(req, who, 'usuario_actualizado', u.rows[0].email, changes);
    return json(res, 200, { ok: true });
  }
  if (m && !m[2] && method === 'DELETE') {
    const body = await readBody(req);
    const u = await db.query('SELECT email FROM users WHERE id = $1', [m[1]]);
    if (!u.rows.length) return fail(res, 404, 'No se ha encontrado el usuario.');
    if (S.cleanEmail(body.confirmEmail) !== u.rows[0].email) return fail(res, 400, 'Para confirmar, escribe exactamente el email de la cuenta.');
    await db.query('DELETE FROM users WHERE id = $1', [m[1]]);
    await count('cuentas_eliminadas');
    await audit(req, who, 'usuario_eliminado', u.rows[0].email);
    return json(res, 200, { ok: true });
  }
  if (m && m[2] === '/data' && method === 'DELETE') {
    const body = await readBody(req);
    const u = await db.query('SELECT email FROM users WHERE id = $1', [m[1]]);
    if (!u.rows.length) return fail(res, 404, 'No se ha encontrado el usuario.');
    if (S.cleanEmail(body.confirmEmail) !== u.rows[0].email) return fail(res, 400, 'Para confirmar, escribe exactamente el email de la cuenta.');
    const r = await db.query('DELETE FROM transactions WHERE user_id = $1', [m[1]]);
    await audit(req, who, 'datos_usuario_eliminados', u.rows[0].email, { movimientos: r.rowCount });
    return json(res, 200, { ok: true, deleted: r.rowCount });
  }
  if (m && m[2] === '/export' && method === 'GET') {
    const u = await db.query("SELECT email, role, status, to_char(created_at, 'YYYY-MM-DD\"T\"HH24:MI:SSOF') AS created_at FROM users WHERE id = $1", [m[1]]);
    if (!u.rows.length) return fail(res, 404, 'No se ha encontrado el usuario.');
    const tx = await db.query(`SELECT t.kind AS tipo, c.name AS categoria, t.concept AS concepto, (t.amount_cents / 100.0)::text AS importe, to_char(t.occurred_on, 'YYYY-MM-DD') AS fecha
                                 FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.user_id = $1 ORDER BY t.occurred_on`, [m[1]]);
    await audit(req, who, 'datos_usuario_exportados', u.rows[0].email, { movimientos: tx.rowCount });
    const day = new Date().toISOString().slice(0, 10);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="finzora-exportacion-usuario-${day}.json"` });
    return res.end(JSON.stringify({ exportedAt: new Date().toISOString(), exportedBy: who, account: u.rows[0], transactions: tx.rows }, null, 2));
  }

  // ---------- suscripciones Pro ----------
  if (pathname === '/api/admin/pro' && method === 'GET') {
    const q = (param(req, 'q') || '').trim().slice(0, 100);
    return json(res, 200, { overview: await pro.adminOverview(), config: pro.adminConfig(), purchases: await pro.adminList(q) });
  }
  if (pathname === '/api/admin/pro/grant' && method === 'POST') {
    const body = await readBody(req);
    const email = S.cleanEmail(body.email);
    const days = parseInt(body.days, 10);
    const note = body.note ? S.cleanText(body.note, 300) : null;
    if (!email) return fail(res, 400, 'Escribe un email válido.');
    if (!(days >= 1 && days <= 730)) return fail(res, 400, 'Elige entre 1 y 730 días.');
    const id = await pro.adminGrant(email, days, note, who);
    await audit(req, who, 'pro_concedido', email, { dias: days });
    return json(res, 201, { ok: true, id });
  }
  m = pathname.match(new RegExp(`^/api/admin/pro/(${UUID})/revoke$`));
  if (m && method === 'POST') {
    const body = await readBody(req);
    if (body.confirm !== true) return fail(res, 400, 'Confirma la retirada.');
    const email = await pro.adminRevoke(m[1]);
    if (!email) return fail(res, 404, 'No se ha encontrado un acceso Pro activo con ese identificador.');
    await audit(req, who, 'pro_retirado', email);
    return json(res, 200, { ok: true });
  }

  // ---------- privacidad ----------
  if (pathname === '/api/admin/privacy' && method === 'GET') {
    const status = param(req, 'status');
    const r = ['pendiente', 'en_curso', 'completada', 'rechazada'].includes(status)
      ? await db.query("SELECT p.id, p.user_id, p.email, p.type, p.message, p.status, p.admin_note, to_char(p.created_at, 'YYYY-MM-DD HH24:MI') AS created_at, to_char(p.resolved_at, 'YYYY-MM-DD HH24:MI') AS resolved_at, p.resolved_by, (u.id IS NOT NULL) AS account_exists FROM privacy_requests p LEFT JOIN users u ON u.id = p.user_id WHERE p.status = $1 ORDER BY p.created_at DESC LIMIT 200", [status])
      : await db.query("SELECT p.id, p.user_id, p.email, p.type, p.message, p.status, p.admin_note, to_char(p.created_at, 'YYYY-MM-DD HH24:MI') AS created_at, to_char(p.resolved_at, 'YYYY-MM-DD HH24:MI') AS resolved_at, p.resolved_by, (u.id IS NOT NULL) AS account_exists FROM privacy_requests p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 200");
    const inv = await db.query(`SELECT
        (SELECT count(*) FROM users)::int AS cuentas, (SELECT count(*) FROM transactions)::int AS movimientos,
        (SELECT count(*) FROM sessions)::int AS sesiones, (SELECT count(*) FROM password_resets)::int AS enlaces_recuperacion,
        (SELECT count(*) FROM auth_attempts)::int AS intentos_acceso, (SELECT count(*) FROM audit_log)::int AS auditoria,
        (SELECT count(*) FROM error_log)::int AS errores, (SELECT count(*) FROM privacy_requests)::int AS solicitudes`);
    return json(res, 200, { requests: r.rows, inventory: inv.rows[0] });
  }
  if (pathname === '/api/admin/privacy' && method === 'POST') {
    const body = await readBody(req);
    const email = S.cleanEmail(body.email);
    const type = ['exportacion', 'eliminacion', 'otra'].includes(body.type) ? body.type : null;
    const message = body.message ? S.cleanText(body.message, 1000) : null;
    if (!email) return fail(res, 400, 'Escribe un email válido.');
    if (!type) return fail(res, 400, 'Elige el tipo de solicitud.');
    const u = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    const r = await db.query('INSERT INTO privacy_requests (user_id, email, type, message) VALUES ($1, $2, $3, $4) RETURNING id', [u.rows[0] ? u.rows[0].id : null, email, type, message]);
    await audit(req, who, 'solicitud_privacidad_creada', r.rows[0].id, { tipo: type });
    return json(res, 201, { ok: true });
  }
  m = pathname.match(new RegExp(`^/api/admin/privacy/(${UUID})$`));
  if (m && method === 'PATCH') {
    const body = await readBody(req);
    const status = ['pendiente', 'en_curso', 'completada', 'rechazada'].includes(body.status) ? body.status : null;
    const note = body.adminNote ? S.cleanText(body.adminNote, 1000) : null;
    if (!status) return fail(res, 400, 'Estado no válido.');
    if (body.adminNote && !note) return fail(res, 400, 'La nota no puede superar 1000 caracteres.');
    const closed = status === 'completada' || status === 'rechazada';
    const r = await db.query('UPDATE privacy_requests SET status = $2, admin_note = COALESCE($3, admin_note), resolved_at = CASE WHEN $4::boolean THEN now() ELSE NULL END, resolved_by = CASE WHEN $4::boolean THEN $5::text ELSE NULL END WHERE id = $1 RETURNING id',
      [m[1], status, note, closed, who]);
    if (!r.rows.length) return fail(res, 404, 'No se ha encontrado la solicitud.');
    await audit(req, who, 'solicitud_privacidad_actualizada', m[1], { estado: status });
    return json(res, 200, { ok: true });
  }

  // ---------- sistema ----------
  if (pathname === '/api/admin/system' && method === 'GET') {
    let dbInfo = { ok: false };
    try {
      const t0 = Date.now();
      const r = await db.query("SELECT current_setting('server_version') AS version, pg_size_pretty(pg_database_size(current_database())) AS size");
      dbInfo = { ok: true, latencyMs: Date.now() - t0, version: r.rows[0].version.split(' ')[0], size: r.rows[0].size };
    } catch (e) { dbInfo = { ok: false }; }
    const migrations = await db.query("SELECT version AS name, to_char(applied_at, 'YYYY-MM-DD HH24:MI') AS at FROM schema_migrations ORDER BY version").catch(() => ({ rows: [] }));
    const errors = await db.query("SELECT route, code, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS at FROM error_log ORDER BY created_at DESC LIMIT 20");
    const access = await db.query("SELECT actor, action, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS at FROM audit_log WHERE action LIKE 'login\\_%' OR action = 'logout' ORDER BY created_at DESC LIMIT 20");
    return json(res, 200, {
      app: { name: 'FINZORA', version: pkg.version, node: process.version, uptimeSeconds: Math.round((Date.now() - STARTED) / 1000), memoryMb: Math.round(process.memoryUsage().rss / 1048576), environment: PROD ? 'producción' : 'desarrollo', region: process.env.RAILWAY_REPLICA_REGION || null, load: os.loadavg()[0].toFixed(2) },
      database: dbInfo, migrations: migrations.rows, errors: errors.rows, adminAccess: access.rows
    });
  }

  return fail(res, 404, 'Ruta no encontrada.');
}

async function cleanup() {
  await db.query('DELETE FROM admin_sessions WHERE expires_at < now() OR last_seen_at < now() - ($1 || \' minutes\')::interval', [String(IDLE_MINUTES)]);
  await db.query("DELETE FROM error_log WHERE created_at < now() - interval '90 days'");
  await db.query("DELETE FROM audit_log WHERE created_at < now() - interval '1 year'");
  await db.query("DELETE FROM usage_daily WHERE day < current_date - 400");
}

module.exports = { handle, count, logError, throttleUsage, cleanup, audit };
