// API de cuentas y movimientos. Todas las consultas filtran por el usuario de la sesión.
'use strict';
const db = require('./db');
const S = require('./security');
const mailer = require('./mailer');
const { PROD, json, fail, readBody, cookies, clientIp, sameOrigin, cookieHeader, routeLabel } = require('./http');
const admin = require('./admin');
const pro = require('./pro');

const SESSION_DAYS = 14;
const COOKIE = PROD ? '__Host-fa_session' : 'fa_session';


function setSessionCookie(res, value, maxAge) { res.setHeader('Set-Cookie', cookieHeader(COOKIE, value, maxAge, 'Lax')); }

// ---------- sesiones ----------
async function createSession(res, userId) {
  const raw = S.token(32), csrf = S.token(24);
  await db.query("INSERT INTO sessions (user_id, token_hash, csrf_token, expires_at) VALUES ($1, $2, $3, now() + ($4 || ' days')::interval)", [userId, S.sha256(raw), csrf, String(SESSION_DAYS)]);
  setSessionCookie(res, raw, SESSION_DAYS * 86400);
  return csrf;
}
async function getSession(req) {
  const raw = cookies(req)[COOKIE];
  if (!raw || raw.length > 100) return null;
  const r = await db.query(
    'UPDATE sessions s SET last_seen_at = now() FROM users u WHERE s.token_hash = $1 AND s.expires_at > now() AND u.id = s.user_id AND u.status = \'activa\' RETURNING s.id, s.user_id, s.csrf_token, u.email',
    [S.sha256(raw)]);
  return r.rows[0] || null;
}

// ---------- formato ----------
const txRow = (r) => ({ id: r.id, kind: r.kind, categoryId: r.category_id, category: r.category, concept: r.concept, amount: Number(r.amount_cents) / 100, date: r.occurred_on, createdAt: r.created_at });
const TX_SELECT = `SELECT t.id, t.kind, t.category_id, c.name AS category, t.concept, t.amount_cents, to_char(t.occurred_on, 'YYYY-MM-DD') AS occurred_on, t.created_at
  FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.user_id = $1`;

async function validTx(body, userId) {
  const kind = body.kind === 'ingreso' || body.kind === 'gasto' ? body.kind : null;
  const concept = S.cleanText(body.concept, 60);
  const cents = S.toCents(body.amount);
  const date = S.cleanDate(body.date);
  const catId = Number.isInteger(body.categoryId) ? body.categoryId : (/^\d{1,9}$/.test(String(body.categoryId)) ? Number(body.categoryId) : NaN);
  if (!Number.isInteger(catId)) return { error: 'La categoría no es válida.' };
  if (!kind) return { error: 'Elige si es un ingreso o un gasto.' };
  if (!concept) return { error: 'Escribe un concepto (hasta 60 caracteres).' };
  if (!cents) return { error: 'El importe debe ser un número mayor que 0 (máximo dos decimales).' };
  if (!date) return { error: 'La fecha no es válida.' };
  const c = await db.query('SELECT id FROM categories WHERE id = $1 AND kind = $2 AND (user_id IS NULL OR user_id = $3)', [catId, kind, userId]);
  if (!c.rows.length) return { error: 'La categoría no es válida.' };
  return { kind, concept, cents, date, catId };
}

function csvEscape(v) { const s = String(v == null ? '' : v); return /[";\n\r]/.test(s) || /^[=+\-@]/.test(s) ? '"' + s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"' : s; }

// ---------- rutas ----------
async function handle(req, res, pathname) {
  if (!db.enabled) return fail(res, 503, 'Las cuentas no están disponibles en este momento.');
  const method = req.method;
  const mutating = method !== 'GET' && method !== 'HEAD';
  // Avisos de Shopify: vienen de sus servidores (sin Origin) y se autentican con su firma HMAC.
  if (pathname === '/api/shopify/webhook' && method === 'POST') return pro.handleWebhook(req, res);
  if (mutating && !sameOrigin(req)) return fail(res, 403, 'Petición no permitida.');

  if (pathname.startsWith('/api/admin/')) return admin.handle(req, res, pathname);

  // --- públicas ---
  if (pathname === '/api/content' && method === 'GET') {
    const type = new URL(req.url, 'http://x').searchParams.get('type');
    if (!['articulo', 'recurso', 'faq'].includes(type)) return fail(res, 400, 'Tipo no válido.');
    const r = await db.query("SELECT id, title, summary, body, url, to_char(updated_at, 'YYYY-MM-DD') AS updated FROM content_items WHERE type = $1 AND status = 'publicado' AND NOT pro ORDER BY updated_at DESC LIMIT 50", [type]);
    return json(res, 200, { items: r.rows });
  }
  if (pathname === '/api/pro/config' && method === 'GET') return json(res, 200, pro.publicConfig());
  if (pathname === '/api/usage' && method === 'POST') {
    const body = await readBody(req);
    const metric = { calculadora: 'uso_calculadora', registro_local: 'uso_registro_local' }[body.tool];
    if (!metric) return fail(res, 400, 'Herramienta no válida.');
    if (admin.throttleUsage(clientIp(req))) return json(res, 202, { ok: true });
    await admin.count(metric);
    return json(res, 202, { ok: true });
  }
  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readBody(req);
    const email = S.cleanEmail(body.email);
    if (!email) return fail(res, 400, 'Escribe un email válido.');
    const pwErr = S.checkPassword(body.password);
    if (pwErr) return fail(res, 400, pwErr);
    if (body.accept !== true) return fail(res, 400, 'Debes aceptar la política de privacidad para crear la cuenta.');
    const ipKey = 'reg-ip:' + clientIp(req);
    if (await S.tooManyAttempts([ipKey], 10, 60)) return fail(res, 429, 'Demasiados intentos. Espera un rato y vuelve a probar.');
    await S.recordAttempt([ipKey]);
    const pwHash = await S.hashPassword(body.password);
    const r = await db.query('INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id', [email, pwHash]);
    if (!r.rows.length) return fail(res, 409, 'No se ha podido crear la cuenta con ese email. Si ya tienes una, inicia sesión.');
    await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [r.rows[0].id]);
    await admin.count('registros');
    const csrf = await createSession(res, r.rows[0].id);
    return json(res, 201, { email, csrf });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readBody(req);
    const email = S.cleanEmail(body.email);
    const pw = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    const ipKey = 'login-ip:' + clientIp(req), emailKey = email ? 'login-email:' + email : null;
    const keys = emailKey ? [emailKey, ipKey] : [ipKey];
    if ((emailKey && await S.tooManyAttempts([emailKey], 5, 15)) || await S.tooManyAttempts([ipKey], 30, 15)) {
      return fail(res, 429, 'Demasiados intentos fallidos. Espera 15 minutos o recupera tu contraseña.');
    }
    const r = email ? await db.query('SELECT id, password_hash, status FROM users WHERE email = $1', [email]) : { rows: [] };
    const ok = r.rows.length ? await S.verifyPassword(r.rows[0].password_hash, pw) : (await S.burnTime(pw), false);
    if (!ok) { await S.recordAttempt(keys); return fail(res, 401, 'Email o contraseña incorrectos.'); }
    if (emailKey) await S.clearAttempts([emailKey]);
    if (r.rows[0].status !== 'activa') return fail(res, 403, 'Esta cuenta está desactivada. Escríbenos desde la página de contacto si crees que es un error.');
    await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [r.rows[0].id]);
    await admin.count('inicios_sesion');
    const csrf = await createSession(res, r.rows[0].id);
    return json(res, 200, { email, csrf });
  }

  if (pathname === '/api/auth/forgot' && method === 'POST') {
    const body = await readBody(req);
    const email = S.cleanEmail(body.email);
    const generic = { ok: true, message: 'Si existe una cuenta con ese email, te hemos enviado un enlace para restablecer la contraseña. Caduca en 1 hora.' };
    const keys = ['forgot-ip:' + clientIp(req)].concat(email ? ['forgot-email:' + email] : []);
    if (await S.tooManyAttempts([keys[0]], 10, 60) || (keys[1] && await S.tooManyAttempts([keys[1]], 3, 60))) return json(res, 200, generic);
    await S.recordAttempt(keys);
    if (!email || !mailer.enabled) { if (!mailer.enabled) console.warn('[auth] recuperación solicitada, pero el envío de correo no está configurado'); return json(res, 200, generic); }
    const u = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (u.rows.length) {
      const raw = S.token(32);
      await db.query("INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')", [u.rows[0].id, S.sha256(raw)]);
      const base = (process.env.APP_URL || `https://${req.headers.host}`).replace(/\/$/, '');
      await mailer.sendReset(email, `${base}/restablecer.html#token=${raw}`).catch(() => console.error('[mail] no se pudo enviar el correo de recuperación'));
    }
    return json(res, 200, generic);
  }

  if (pathname === '/api/auth/reset' && method === 'POST') {
    const body = await readBody(req);
    const raw = typeof body.token === 'string' && body.token.length < 100 ? body.token : '';
    const pwErr = S.checkPassword(body.password);
    if (pwErr) return fail(res, 400, pwErr);
    const pwHash = await S.hashPassword(body.password);
    const done = await db.tx(async (c) => {
      const r = await c.query('UPDATE password_resets SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id', [S.sha256(raw)]);
      if (!r.rows.length) return false;
      const uid = r.rows[0].user_id;
      await c.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [pwHash, uid]);
      await c.query('DELETE FROM sessions WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [uid]);
      return true;
    });
    if (!done) return fail(res, 400, 'El enlace no es válido o ha caducado. Pide uno nuevo.');
    return json(res, 200, { ok: true });
  }

  // --- privadas ---
  const sess = await getSession(req);
  if (pathname === '/api/me' && method === 'GET') {
    if (!sess) return fail(res, 401, 'No has iniciado sesión.');
    const st = await pro.proStatus(sess.email);
    return json(res, 200, { email: sess.email, csrf: sess.csrf_token, pro: st.pro, proUntil: st.until });
  }
  if (!sess) return fail(res, 401, 'Tu sesión ha caducado. Vuelve a iniciar sesión.');
  if (mutating && req.headers['x-csrf-token'] !== sess.csrf_token) return fail(res, 403, 'La sesión no es válida. Recarga la página.');
  const uid = sess.user_id;

  if (pathname === '/api/auth/logout' && method === 'POST') {
    await db.query('DELETE FROM sessions WHERE id = $1', [sess.id]);
    setSessionCookie(res, '', 0);
    return json(res, 200, { ok: true });
  }

  if (pathname.startsWith('/api/pro/')) return pro.handle(req, res, pathname, sess);

  if (pathname === '/api/categories' && method === 'GET') {
    const r = await db.query('SELECT id, kind, name, (user_id IS NOT NULL) AS own FROM categories WHERE user_id IS NULL OR user_id = $1 ORDER BY kind, (user_id IS NOT NULL), id', [uid]);
    return json(res, 200, { categories: r.rows });
  }

  if (pathname === '/api/transactions' && method === 'GET') {
    const month = new URL(req.url, 'http://x').searchParams.get('month');
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail(res, 400, 'Mes no válido.');
    const r = month
      ? await db.query(TX_SELECT + " AND t.occurred_on >= ($2 || '-01')::date AND t.occurred_on < ($2 || '-01')::date + interval '1 month' ORDER BY t.occurred_on DESC, t.created_at DESC LIMIT 1000", [uid, month])
      : await db.query(TX_SELECT + ' ORDER BY t.occurred_on DESC, t.created_at DESC LIMIT 1000', [uid]);
    return json(res, 200, { transactions: r.rows.map(txRow) });
  }

  if (pathname === '/api/transactions' && method === 'POST') {
    const v = await validTx(await readBody(req), uid);
    if (v.error) return fail(res, 400, v.error);
    const n = await db.query('SELECT count(*)::int AS n FROM transactions WHERE user_id = $1', [uid]);
    if (n.rows[0].n >= 20000) return fail(res, 400, 'Has alcanzado el máximo de movimientos guardados.');
    const r = await db.query('INSERT INTO transactions (user_id, kind, category_id, concept, amount_cents, occurred_on) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [uid, v.kind, v.catId, v.concept, v.cents, v.date]);
    await admin.count('movimientos_creados');
    const row = await db.query(TX_SELECT + ' AND t.id = $2', [uid, r.rows[0].id]);
    return json(res, 201, { transaction: txRow(row.rows[0]) });
  }

  const m = pathname.match(/^\/api\/transactions\/([0-9a-f-]{36})$/);
  if (m && (method === 'PATCH' || method === 'PUT')) {
    const v = await validTx(await readBody(req), uid);
    if (v.error) return fail(res, 400, v.error);
    const r = await db.query('UPDATE transactions SET kind=$3, category_id=$4, concept=$5, amount_cents=$6, occurred_on=$7, updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING id', [m[1], uid, v.kind, v.catId, v.concept, v.cents, v.date]);
    if (!r.rows.length) return fail(res, 404, 'No se ha encontrado el movimiento.');
    const row = await db.query(TX_SELECT + ' AND t.id = $2', [uid, m[1]]);
    return json(res, 200, { transaction: txRow(row.rows[0]) });
  }
  if (m && method === 'DELETE') {
    const r = await db.query('DELETE FROM transactions WHERE id = $1 AND user_id = $2', [m[1], uid]);
    if (!r.rowCount) return fail(res, 404, 'No se ha encontrado el movimiento.');
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/export' && method === 'GET') {
    const format = new URL(req.url, 'http://x').searchParams.get('format') === 'csv' ? 'csv' : 'json';
    const user = await db.query("SELECT email, to_char(created_at, 'YYYY-MM-DD\"T\"HH24:MI:SSOF') AS created_at FROM users WHERE id = $1", [uid]);
    const tx = (await db.query(TX_SELECT + ' ORDER BY t.occurred_on, t.created_at', [uid])).rows.map(txRow);
    const day = new Date().toISOString().slice(0, 10);
    await admin.count('exportaciones');
    if (format === 'csv') {
      const lines = [['fecha', 'tipo', 'categoria', 'concepto', 'importe'].join(';')]
        .concat(tx.map((t) => [t.date, t.kind, t.category, t.concept, t.amount.toFixed(2).replace('.', ',')].map(csvEscape).join(';')));
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="finzora-movimientos-${day}.csv"` });
      return res.end('﻿' + lines.join('\r\n'));
    }
    const goals = (await db.query("SELECT g.name, g.target_cents, to_char(g.deadline, 'YYYY-MM-DD') AS deadline, COALESCE(json_agg(json_build_object('fecha', to_char(d.occurred_on, 'YYYY-MM-DD'), 'importe', d.amount_cents / 100.0) ORDER BY d.occurred_on) FILTER (WHERE d.id IS NOT NULL), '[]') AS aportaciones FROM savings_goals g LEFT JOIN goal_deposits d ON d.goal_id = g.id WHERE g.user_id = $1 GROUP BY g.id ORDER BY g.created_at", [uid])).rows
      .map((g) => ({ meta: g.name, objetivo: Number(g.target_cents) / 100, fechaLimite: g.deadline, aportaciones: g.aportaciones }));
    const data = { exportedAt: new Date().toISOString(), account: { email: user.rows[0].email, createdAt: user.rows[0].created_at }, transactions: tx.map(({ categoryId, ...t }) => t), savingsGoals: goals };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="finzora-datos-${day}.json"` });
    return res.end(JSON.stringify(data, null, 2));
  }

  if (pathname === '/api/privacy-requests' && method === 'POST') {
    const body = await readBody(req);
    const type = ['exportacion', 'eliminacion', 'otra'].includes(body.type) ? body.type : null;
    if (!type) return fail(res, 400, 'Elige un tipo de solicitud.');
    const message = body.message ? S.cleanText(body.message, 1000) : null;
    if (body.message && !message) return fail(res, 400, 'El mensaje no puede superar 1000 caracteres.');
    const open = await db.query("SELECT count(*)::int AS n FROM privacy_requests WHERE user_id = $1 AND status IN ('pendiente','en_curso')", [uid]);
    if (open.rows[0].n >= 3) return fail(res, 429, 'Ya tienes solicitudes abiertas. Te responderemos lo antes posible.');
    await db.query('INSERT INTO privacy_requests (user_id, email, type, message) VALUES ($1, $2, $3, $4)', [uid, sess.email, type, message]);
    await admin.count('solicitudes_privacidad');
    return json(res, 201, { ok: true });
  }

  if (pathname === '/api/account' && method === 'DELETE') {
    const body = await readBody(req);
    const u = await db.query('SELECT password_hash FROM users WHERE id = $1', [uid]);
    if (!u.rows.length || !(await S.verifyPassword(u.rows[0].password_hash, String(body.password || '').slice(0, 200)))) {
      return fail(res, 401, 'La contraseña no es correcta.');
    }
    await admin.count('cuentas_eliminadas');
    await db.query('DELETE FROM users WHERE id = $1', [uid]); // en cascada: sesiones, movimientos, categorías propias y enlaces de recuperación
    setSessionCookie(res, '', 0);
    return json(res, 200, { ok: true });
  }

  return fail(res, 404, 'Ruta no encontrada.');
}

async function apiHandler(req, res, pathname) {
  try { await handle(req, res, pathname); }
  catch (e) {
    if (e.status) return fail(res, e.status, e.status === 413 ? 'Los datos enviados son demasiado grandes.' : 'Los datos enviados no son válidos.');
    console.error('[api] error interno', e.code || e.name || 'desconocido'); // sin datos del usuario
    admin.logError(routeLabel(req.method, pathname), e.code || e.name || 'desconocido');
    if (!res.headersSent) fail(res, 500, 'Ha ocurrido un error. Inténtalo de nuevo en un momento.');
  }
}

// Limpieza periódica: sesiones caducadas, intentos antiguos y enlaces de recuperación usados o vencidos.
async function cleanup() {
  if (!db.enabled) return;
  try {
    await db.query('DELETE FROM sessions WHERE expires_at < now()');
    await db.query("DELETE FROM auth_attempts WHERE created_at < now() - interval '1 day'");
    await db.query("DELETE FROM password_resets WHERE expires_at < now() - interval '1 day' OR used_at IS NOT NULL");
    await admin.cleanup();
  } catch (e) { console.error('[db] limpieza fallida', e.code || ''); }
}

module.exports = { apiHandler, cleanup };
