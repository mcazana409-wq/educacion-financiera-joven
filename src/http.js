// Utilidades HTTP compartidas por la API pública y la de administración.
'use strict';
const PROD = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.NODE_ENV === 'production');
const MAX_BODY = 16 * 1024;

function json(res, status, data, extra = {}) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extra));
  res.end(JSON.stringify(data));
}
const fail = (res, status, error) => json(res, status, { error });

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reject(Object.assign(new Error('type'), { status: 415 }));
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('big'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(Object.assign(new Error('json'), { status: 400 })); } });
    req.on('error', reject);
  });
}
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function clientIp(req) {
  const xff = process.env.TRUST_PROXY === '1' || PROD ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  return xff || req.socket.remoteAddress || 'desconocida';
}
// Peticiones que cambian datos: deben venir de esta misma web (Origin) y, con sesión, llevar el token CSRF.
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}


function cookieHeader(name, value, maxAge, sameSite) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', `SameSite=${sameSite}`, `Max-Age=${maxAge}`];
  if (PROD) parts.push('Secure');
  return parts.join('; ');
}
// Ruta sin identificadores, para registrar errores sin datos personales.
const routeLabel = (method, pathname) => method + ' ' + pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id').slice(0, 80);

// Cuerpo sin interpretar (para verificar firmas de webhooks). Límite propio, mayor que el de la API.
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('big'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

module.exports = { PROD, json, fail, readBody, readRaw, cookies, clientIp, sameOrigin, cookieHeader, routeLabel };
