// FINZORA Pro: acceso de pago (vía Shopify), metas de ahorro, categorías propias, informes y contenido exclusivo.
// Shopify cobra; esta web nunca ve datos de tarjeta. Shopify avisa de cada pago con un webhook firmado
// (HMAC-SHA256 con SHOPIFY_WEBHOOK_SECRET) y aquí se activa Pro para el email del pedido.
'use strict';
const crypto = require('crypto');
const db = require('./db');
const S = require('./security');
const { json, fail, readBody, readRaw } = require('./http');

// ---------- configuración (no son secretos; se pueden cambiar con variables de entorno) ----------
const SHOP = process.env.SHOPIFY_SHOP_DOMAIN || 'nexus-2027-store.myshopify.com';
const checkoutUrl = (variant, plan) => `https://${SHOP}/cart/add?id=${variant}&quantity=1&selling_plan=${plan}&return_to=/checkout`;
const CONFIG = {
  monthly: { price: 10, url: process.env.PRO_CHECKOUT_MONTHLY_URL || checkoutUrl('61116624798041', '697161187673') },
  annual: { price: 80, url: process.env.PRO_CHECKOUT_ANNUAL_URL || checkoutUrl('61116646949209', '697161220441') },
  manageUrl: process.env.PRO_MANAGE_URL || `https://${SHOP}/account`
};
for (const u of [CONFIG.monthly.url, CONFIG.annual.url, CONFIG.manageUrl]) {
  if (!/^https:\/\/[^\s"'<>]+$/.test(u)) throw new Error('URL de Shopify no válida en la configuración de Pro');
}
const SKU_PLAN = { 'FINZORA-PRO-MENSUAL': 'mensual', 'FINZORA-PRO-ANUAL': 'anual' };
const PLAN_INTERVAL = { mensual: '1 month', anual: '1 year' };
const webhookSecret = () => process.env.SHOPIFY_WEBHOOK_SECRET || '';

// ---------- estado Pro ----------
async function proStatus(email) {
  const r = await db.query(
    `SELECT max(period_end) FILTER (WHERE period_end > now()) AS until,
            bool_or(period_start <= now() AND period_end > now()) AS active,
            (array_agg(plan ORDER BY paid_at DESC))[1] AS plan,
            bool_or(source = 'shopify' AND period_end > now()) AS via_shopify
       FROM pro_purchases WHERE email = $1 AND status = 'activa'`, [email]);
  const row = r.rows[0] || {};
  return { pro: Boolean(row.active), until: row.active ? row.until : null, plan: row.active ? row.plan : null, viaShopify: Boolean(row.via_shopify) };
}

// Encadena los periodos de las compras activas de Shopify de un email: cada renovación empieza donde acaba la anterior.
async function rechain(client, email) {
  const rows = (await client.query(
    "SELECT id, paid_at, period_end - period_start AS dur FROM pro_purchases WHERE email = $1 AND source = 'shopify' AND status = 'activa' ORDER BY paid_at, created_at", [email])).rows;
  let prevEnd = null;
  for (const p of rows) {
    const start = prevEnd && prevEnd > p.paid_at ? prevEnd : p.paid_at;
    const r = await client.query('UPDATE pro_purchases SET period_start = $2, period_end = $2::timestamptz + $3::interval, updated_at = now() WHERE id = $1 RETURNING period_end', [p.id, start, p.dur]);
    prevEnd = r.rows[0].period_end;
  }
}

// ---------- webhook de Shopify ----------
function validSignature(raw, header) {
  const secret = webhookSecret();
  if (!secret || typeof header !== 'string' || header.length > 200) return false;
  const expected = crypto.createHmac('sha256', secret).update(raw).digest();
  let got;
  try { got = Buffer.from(header, 'base64'); } catch (e) { return false; }
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

const orderEmail = (o) => S.cleanEmail(o.email || o.contact_email || (o.customer && o.customer.email) || '');
const proLines = (o) => (Array.isArray(o.line_items) ? o.line_items : [])
  .map((li) => ({ li, plan: SKU_PLAN[String(li.sku || '').toUpperCase()] }))
  .filter((x) => x.plan);

async function applyPaid(order) {
  const email = orderEmail(order);
  const lines = proLines(order);
  if (!email || !lines.length) return 'ignorado';
  await db.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
    for (const { li, plan } of lines) {
      const qty = Math.min(Math.max(parseInt(li.quantity, 10) || 1, 1), 10);
      const cents = Math.round(parseFloat(li.price || '0') * 100) * qty;
      await c.query(
        `INSERT INTO pro_purchases (email, plan, source, order_id, order_name, line_item_id, amount_cents, currency, paid_at, period_start, period_end)
         VALUES ($1, $2, 'shopify', $3, $4, $5, $6, $7, now(), now(), now() + ($8::interval * $9))
         ON CONFLICT (order_id, line_item_id) WHERE order_id IS NOT NULL DO NOTHING`,
        [email, plan, String(order.id), String(order.name || '').slice(0, 40), String(li.id), Number.isFinite(cents) ? cents : null, String(order.currency || 'EUR').slice(0, 3), PLAN_INTERVAL[plan], qty]);
    }
    await rechain(c, email);
  });
  return 'activado';
}

async function applyReversal(order, newStatus) {
  if (!order || !order.id) return 'ignorado';
  const r = await db.query('SELECT DISTINCT email FROM pro_purchases WHERE order_id = $1', [String(order.id)]);
  if (!r.rows.length) return 'ignorado';
  // Reembolso parcial: solo las líneas reembolsadas. Cancelación o reembolso total: todo el pedido.
  let lineIds = null;
  if (newStatus === 'reembolsada' && order.financial_status === 'partially_refunded') {
    lineIds = [];
    for (const rf of order.refunds || []) for (const rl of rf.refund_line_items || []) lineIds.push(String(rl.line_item_id));
    if (!lineIds.length) return 'ignorado';
  }
  await db.tx(async (c) => {
    for (const { email } of r.rows) {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
      if (lineIds) await c.query("UPDATE pro_purchases SET status = $3, updated_at = now() WHERE order_id = $1 AND line_item_id = ANY($2) AND status = 'activa'", [String(order.id), lineIds, newStatus]);
      else await c.query("UPDATE pro_purchases SET status = $2, updated_at = now() WHERE order_id = $1 AND status = 'activa'", [String(order.id), newStatus]);
      await rechain(c, email);
    }
  });
  return 'retirado';
}

async function handleWebhook(req, res) {
  if (!webhookSecret()) return fail(res, 503, 'Webhook no configurado.');
  const raw = await readRaw(req, 1024 * 1024);
  if (!validSignature(raw, req.headers['x-shopify-hmac-sha256'])) return fail(res, 401, 'Firma no válida.');
  const id = String(req.headers['x-shopify-webhook-id'] || req.headers['x-shopify-event-id'] || '').slice(0, 100);
  const topic = String(req.headers['x-shopify-topic'] || '').slice(0, 60);
  if (id) {
    const ins = await db.query('INSERT INTO shopify_events (webhook_id, topic) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING webhook_id', [id, topic]);
    if (!ins.rows.length) return json(res, 200, { ok: true, duplicado: true });
  }
  let order;
  try { order = JSON.parse(raw.toString('utf8')); } catch (e) { return fail(res, 400, 'JSON no válido.'); }
  let result = 'ignorado';
  if (topic === 'orders/paid') result = await applyPaid(order);
  else if (topic === 'orders/cancelled') result = await applyReversal(order, 'cancelada');
  else if (topic === 'orders/updated' && ['refunded', 'partially_refunded', 'voided'].includes(order.financial_status)) {
    result = await applyReversal(order, order.financial_status === 'voided' ? 'cancelada' : 'reembolsada');
  } else if (topic === 'refunds/create' && order.order_id) {
    const lineIds = (order.refund_line_items || []).map((rl) => String(rl.line_item_id));
    result = await applyReversal({ id: order.order_id, financial_status: 'partially_refunded', refunds: [{ refund_line_items: lineIds.map((x) => ({ line_item_id: x })) }] }, 'reembolsada');
  }
  if (result !== 'ignorado') console.log('[pro] webhook', topic, result); // sin emails ni importes en el log
  return json(res, 200, { ok: true });
}

// ---------- validación ----------
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
function validGoal(b) {
  const name = S.cleanText(b.name, 60);
  const target = S.toCents(b.target);
  const deadline = b.deadline ? S.cleanDate(b.deadline) : null;
  if (!name) return { error: 'Ponle un nombre a la meta (hasta 60 caracteres).' };
  if (!target) return { error: 'El objetivo debe ser un importe mayor que 0.' };
  if (b.deadline && !deadline) return { error: 'La fecha límite no es válida.' };
  return { name, target, deadline };
}
const goalRow = (g) => {
  const saved = Number(g.saved_cents) / 100, target = Number(g.target_cents) / 100;
  let monthsLeft = null, perMonth = null;
  if (g.deadline) {
    const now = new Date(), d = new Date(g.deadline + 'T00:00:00');
    monthsLeft = Math.max(0, (d.getFullYear() - now.getFullYear()) * 12 + (d.getMonth() - now.getMonth()) + (d.getDate() >= now.getDate() ? 0 : -1)) + 1;
    perMonth = Math.max(0, Math.ceil(((target - saved) / monthsLeft) * 100) / 100);
  }
  return { id: g.id, name: g.name, target, saved, deadline: g.deadline, deposits: g.deposits, progress: Math.min(1, saved / target), monthsLeft, suggestedPerMonth: perMonth };
};
const GOAL_SELECT = `SELECT g.id, g.name, g.target_cents, to_char(g.deadline, 'YYYY-MM-DD') AS deadline,
  COALESCE((SELECT sum(amount_cents) FROM goal_deposits d WHERE d.goal_id = g.id), 0) AS saved_cents,
  (SELECT count(*) FROM goal_deposits d WHERE d.goal_id = g.id)::int AS deposits
  FROM savings_goals g WHERE g.user_id = $1`;

// ---------- rutas de usuario /api/pro/* (con sesión) ----------
async function handle(req, res, pathname, sess) {
  const method = req.method, uid = sess.user_id;
  const st = await proStatus(sess.email);

  if (pathname === '/api/pro/status' && method === 'GET') {
    return json(res, 200, { ...st, email: sess.email, checkout: { monthly: CONFIG.monthly.url, annual: CONFIG.annual.url }, manageUrl: CONFIG.manageUrl });
  }
  if (!st.pro) return fail(res, 402, 'Esta función es de FINZORA Pro.');

  // metas de ahorro
  if (pathname === '/api/pro/goals' && method === 'GET') {
    const r = await db.query(GOAL_SELECT + ' ORDER BY g.created_at', [uid]);
    return json(res, 200, { goals: r.rows.map(goalRow) });
  }
  if (pathname === '/api/pro/goals' && method === 'POST') {
    const v = validGoal(await readBody(req));
    if (v.error) return fail(res, 400, v.error);
    const n = await db.query('SELECT count(*)::int AS n FROM savings_goals WHERE user_id = $1', [uid]);
    if (n.rows[0].n >= 20) return fail(res, 400, 'Puedes tener hasta 20 metas.');
    const r = await db.query('INSERT INTO savings_goals (user_id, name, target_cents, deadline) VALUES ($1, $2, $3, $4) RETURNING id', [uid, v.name, v.target, v.deadline]);
    const g = await db.query(GOAL_SELECT + ' AND g.id = $2', [uid, r.rows[0].id]);
    return json(res, 201, { goal: goalRow(g.rows[0]) });
  }
  let m = pathname.match(new RegExp(`^/api/pro/goals/(${UUID})$`));
  if (m && method === 'PATCH') {
    const v = validGoal(await readBody(req));
    if (v.error) return fail(res, 400, v.error);
    const r = await db.query('UPDATE savings_goals SET name = $3, target_cents = $4, deadline = $5, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING id', [m[1], uid, v.name, v.target, v.deadline]);
    if (!r.rows.length) return fail(res, 404, 'No se ha encontrado la meta.');
    const g = await db.query(GOAL_SELECT + ' AND g.id = $2', [uid, m[1]]);
    return json(res, 200, { goal: goalRow(g.rows[0]) });
  }
  if (m && method === 'DELETE') {
    const r = await db.query('DELETE FROM savings_goals WHERE id = $1 AND user_id = $2', [m[1], uid]);
    if (!r.rowCount) return fail(res, 404, 'No se ha encontrado la meta.');
    return json(res, 200, { ok: true });
  }
  m = pathname.match(new RegExp(`^/api/pro/goals/(${UUID})/deposits$`));
  if (m && (method === 'GET' || method === 'POST')) {
    const g = await db.query('SELECT id FROM savings_goals WHERE id = $1 AND user_id = $2', [m[1], uid]);
    if (!g.rows.length) return fail(res, 404, 'No se ha encontrado la meta.');
    if (method === 'GET') {
      const r = await db.query("SELECT id, amount_cents, to_char(occurred_on, 'YYYY-MM-DD') AS date FROM goal_deposits WHERE goal_id = $1 ORDER BY occurred_on DESC, created_at DESC LIMIT 200", [m[1]]);
      return json(res, 200, { deposits: r.rows.map((d) => ({ id: d.id, amount: Number(d.amount_cents) / 100, date: d.date })) });
    }
    const b = await readBody(req);
    const cents = S.toCents(b.amount);
    const date = S.cleanDate(b.date || new Date().toISOString().slice(0, 10));
    if (!cents) return fail(res, 400, 'El importe debe ser mayor que 0.');
    if (!date) return fail(res, 400, 'La fecha no es válida.');
    const signed = b.kind === 'retirada' ? -cents : cents;
    const n = await db.query('SELECT count(*)::int AS n FROM goal_deposits WHERE goal_id = $1', [m[1]]);
    if (n.rows[0].n >= 1000) return fail(res, 400, 'Esta meta ya tiene demasiados movimientos.');
    await db.query('INSERT INTO goal_deposits (goal_id, user_id, amount_cents, occurred_on) VALUES ($1, $2, $3, $4)', [m[1], uid, signed, date]);
    const gg = await db.query(GOAL_SELECT + ' AND g.id = $2', [uid, m[1]]);
    return json(res, 201, { goal: goalRow(gg.rows[0]) });
  }
  m = pathname.match(new RegExp(`^/api/pro/deposits/(${UUID})$`));
  if (m && method === 'DELETE') {
    const r = await db.query('DELETE FROM goal_deposits WHERE id = $1 AND user_id = $2', [m[1], uid]);
    if (!r.rowCount) return fail(res, 404, 'No se ha encontrado la aportación.');
    return json(res, 200, { ok: true });
  }

  // categorías propias
  if (pathname === '/api/pro/categories' && method === 'POST') {
    const b = await readBody(req);
    const kind = b.kind === 'ingreso' || b.kind === 'gasto' ? b.kind : null;
    const name = S.cleanText(b.name, 30);
    if (!kind) return fail(res, 400, 'Elige si es de ingresos o de gastos.');
    if (!name) return fail(res, 400, 'Escribe un nombre (hasta 30 caracteres).');
    const n = await db.query('SELECT count(*)::int AS n FROM categories WHERE user_id = $1', [uid]);
    if (n.rows[0].n >= 30) return fail(res, 400, 'Puedes crear hasta 30 categorías propias.');
    try {
      const r = await db.query('INSERT INTO categories (user_id, kind, name) VALUES ($1, $2, $3) RETURNING id, kind, name', [uid, kind, name]);
      return json(res, 201, { category: { ...r.rows[0], own: true } });
    } catch (e) {
      if (e.code === '23505') return fail(res, 409, 'Ya existe una categoría con ese nombre.');
      throw e;
    }
  }
  m = pathname.match(/^\/api\/pro\/categories\/(\d{1,9})$/);
  if (m && method === 'PATCH') {
    const name = S.cleanText((await readBody(req)).name, 30);
    if (!name) return fail(res, 400, 'Escribe un nombre (hasta 30 caracteres).');
    try {
      const r = await db.query('UPDATE categories SET name = $3 WHERE id = $1 AND user_id = $2 RETURNING id, kind, name', [Number(m[1]), uid, name]);
      if (!r.rows.length) return fail(res, 404, 'No se ha encontrado la categoría.');
      return json(res, 200, { category: { ...r.rows[0], own: true } });
    } catch (e) {
      if (e.code === '23505') return fail(res, 409, 'Ya existe una categoría con ese nombre.');
      throw e;
    }
  }
  if (m && method === 'DELETE') {
    // Los movimientos de esa categoría pasan a «Otros» del mismo tipo.
    const out = await db.tx(async (c) => {
      const cat = await c.query('SELECT id, kind FROM categories WHERE id = $1 AND user_id = $2', [Number(m[1]), uid]);
      if (!cat.rows.length) return null;
      const other = await c.query("SELECT id FROM categories WHERE user_id IS NULL AND kind = $1 AND name = 'Otros'", [cat.rows[0].kind]);
      const moved = await c.query('UPDATE transactions SET category_id = $3 WHERE category_id = $1 AND user_id = $2', [cat.rows[0].id, uid, other.rows[0].id]);
      await c.query('DELETE FROM categories WHERE id = $1 AND user_id = $2', [cat.rows[0].id, uid]);
      return moved.rowCount;
    });
    if (out === null) return fail(res, 404, 'No se ha encontrado la categoría.');
    return json(res, 200, { ok: true, moved: out });
  }

  // informes
  if (pathname === '/api/pro/report' && method === 'GET') {
    const months = Math.min(24, Math.max(3, parseInt(new URL(req.url, 'http://x').searchParams.get('months'), 10) || 12));
    const series = await db.query(
      `SELECT to_char(m, 'YYYY-MM') AS month,
              COALESCE(sum(t.amount_cents) FILTER (WHERE t.kind = 'ingreso'), 0) AS income,
              COALESCE(sum(t.amount_cents) FILTER (WHERE t.kind = 'gasto'), 0) AS expense
         FROM generate_series(date_trunc('month', current_date) - (($2::int - 1) || ' months')::interval, date_trunc('month', current_date), interval '1 month') AS m
         LEFT JOIN transactions t ON t.user_id = $1 AND date_trunc('month', t.occurred_on) = m
        GROUP BY m ORDER BY m`, [uid, months]);
    const byCat = await db.query(
      `SELECT c.name AS category, to_char(date_trunc('month', t.occurred_on), 'YYYY-MM') AS month, sum(t.amount_cents) AS cents
         FROM transactions t JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = $1 AND t.kind = 'gasto' AND t.occurred_on >= date_trunc('month', current_date) - (($2::int - 1) || ' months')::interval
        GROUP BY 1, 2`, [uid, months]);
    const toEur = (c) => Number(c) / 100;
    const rows = series.rows.map((r) => ({ month: r.month, income: toEur(r.income), expense: toEur(r.expense), balance: toEur(r.income) - toEur(r.expense) }));
    const tot = rows.reduce((a, r) => ({ income: a.income + r.income, expense: a.expense + r.expense }), { income: 0, expense: 0 });
    const active = rows.filter((r) => r.income || r.expense).length || 1;
    const cats = {};
    for (const r of byCat.rows) {
      cats[r.category] = cats[r.category] || { category: r.category, total: 0, months: {} };
      cats[r.category].total += toEur(r.cents); cats[r.category].months[r.month] = toEur(r.cents);
    }
    const categories = Object.values(cats).sort((a, b) => b.total - a.total);
    const last = rows[rows.length - 1], prev = rows[rows.length - 2];
    return json(res, 200, {
      months, series: rows, categories,
      totals: { income: tot.income, expense: tot.expense, balance: tot.income - tot.expense,
        savingsRate: tot.income > 0 ? (tot.income - tot.expense) / tot.income : null,
        avgIncome: tot.income / active, avgExpense: tot.expense / active },
      change: prev ? { expense: last.expense - prev.expense, income: last.income - prev.income } : null
    });
  }

  // contenido exclusivo
  if (pathname === '/api/pro/content' && method === 'GET') {
    const r = await db.query("SELECT id, type, title, summary, body, url, to_char(updated_at, 'YYYY-MM-DD') AS updated FROM content_items WHERE pro AND status = 'publicado' ORDER BY type, updated_at DESC LIMIT 100");
    return json(res, 200, { items: r.rows });
  }

  return fail(res, 404, 'Ruta no encontrada.');
}

// ---------- administración ----------
async function adminOverview() {
  const r = await db.query(`SELECT
      (SELECT count(DISTINCT email) FROM pro_purchases WHERE status = 'activa' AND period_start <= now() AND period_end > now())::int AS pro_active,
      (SELECT count(*) FROM pro_purchases WHERE source = 'shopify' AND paid_at > now() - interval '30 days' AND status = 'activa')::int AS sales30,
      (SELECT COALESCE(sum(amount_cents), 0) FROM pro_purchases WHERE source = 'shopify' AND paid_at > now() - interval '30 days' AND status = 'activa')::bigint AS revenue30_cents`);
  return { proActive: r.rows[0].pro_active, sales30: r.rows[0].sales30, revenue30: Number(r.rows[0].revenue30_cents) / 100 };
}
async function adminList(q) {
  const args = [], where = q ? (args.push('%' + q.toLowerCase().replace(/[\\%_]/g, (c) => '\\' + c) + '%'), "WHERE email ILIKE $1 ESCAPE '\\'") : '';
  const r = await db.query(`SELECT id, email, plan, source, order_name, amount_cents, currency, status, note, created_by,
      to_char(paid_at, 'YYYY-MM-DD HH24:MI') AS paid_at, to_char(period_start, 'YYYY-MM-DD') AS period_start, to_char(period_end, 'YYYY-MM-DD') AS period_end,
      (status = 'activa' AND period_start <= now() AND period_end > now()) AS current
      FROM pro_purchases ${where} ORDER BY paid_at DESC LIMIT 200`, args);
  return r.rows.map((p) => ({ ...p, amount: p.amount_cents == null ? null : Number(p.amount_cents) / 100 }));
}
async function adminGrant(email, days, note, who) {
  const r = await db.query("INSERT INTO pro_purchases (email, plan, source, status, period_start, period_end, note, created_by) VALUES ($1, 'manual', 'admin', 'activa', now(), now() + ($2 || ' days')::interval, $3, $4) RETURNING id",
    [email, String(days), note, who]);
  return r.rows[0].id;
}
async function adminRevoke(id) {
  return db.tx(async (c) => {
    const r = await c.query("UPDATE pro_purchases SET status = 'revocada', updated_at = now() WHERE id = $1 AND status = 'activa' RETURNING email", [id]);
    if (!r.rows.length) return null;
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [r.rows[0].email]);
    await rechain(c, r.rows[0].email);
    return r.rows[0].email;
  });
}
function adminConfig() {
  return { webhookConfigured: Boolean(webhookSecret()), shop: SHOP, monthlyUrl: CONFIG.monthly.url, annualUrl: CONFIG.annual.url, manageUrl: CONFIG.manageUrl };
}

function publicConfig() {
  return { prices: { monthly: CONFIG.monthly.price, annual: CONFIG.annual.price }, checkout: { monthly: CONFIG.monthly.url, annual: CONFIG.annual.url }, manageUrl: CONFIG.manageUrl };
}

module.exports = { handle, handleWebhook, proStatus, publicConfig, adminOverview, adminList, adminGrant, adminRevoke, adminConfig };
