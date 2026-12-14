// Servidor estático mínimo, sin dependencias externas.
// Sirve la carpeta /public, añade cabeceras de seguridad y, si se define
// CONTACT_EMAIL, sustituye la dirección de ejemplo en las páginas HTML.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const { apiHandler, cleanup } = require('./src/api');
const { migrate } = require('./src/migrate');
const db = require('./src/db');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.join(__dirname, 'public');
const PLACEHOLDER_EMAIL = 'contacto@example.com';
const CONTACT_EMAIL = (process.env.CONTACT_EMAIL || '').trim();
const EMAIL_OK = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(CONTACT_EMAIL);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self' mailto:; frame-ancestors 'none'; base-uri 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'X-Frame-Options': 'DENY'
};

function send(res, status, body, type, extra = {}) {
  res.writeHead(status, Object.assign({ 'Content-Type': type }, SECURITY_HEADERS, extra));
  res.end(body);
}

function serveFile(res, filePath, status = 200) {
  fs.readFile(filePath, (err, data) => {
    if (err) return notFound(res);
    const ext = path.extname(filePath).toLowerCase();
    const type = TYPES[ext] || 'application/octet-stream';
    let body = data;
    if (ext === '.html' && EMAIL_OK) {
      body = data.toString('utf8').split(PLACEHOLDER_EMAIL).join(CONTACT_EMAIL);
    }
    const cache = ext === '.html' ? 'no-cache' : 'public, max-age=3600';
    // El panel de administración no se indexa ni se guarda en caché.
    const extra = path.basename(filePath) === 'panel-admin.html' ? { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } : { 'Cache-Control': cache };
    send(res, status, body, type, extra);
  });
}

function notFound(res) {
  const p = path.join(ROOT, '404.html');
  fs.readFile(p, (err, data) => {
    if (err) return send(res, 404, 'No encontrado', 'text/plain; charset=utf-8');
    send(res, 404, data, TYPES['.html']);
  });
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    return apiHandler(req, res, new URL(req.url, 'http://localhost').pathname);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'Método no permitido', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' });
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (e) {
    return send(res, 400, 'Petición no válida', 'text/plain; charset=utf-8');
  }

  if (pathname === '/health') {
    if (!db.enabled) return send(res, 200, 'ok (sin base de datos)', 'text/plain; charset=utf-8');
    return db.query('SELECT 1').then(() => send(res, 200, 'ok', 'text/plain; charset=utf-8'), () => send(res, 503, 'base de datos no disponible', 'text/plain; charset=utf-8'));
  }
  if (pathname.endsWith('/')) pathname += 'index.html';

  // Evita salir de /public (path traversal)
  const filePath = path.normalize(path.join(ROOT, pathname));
  if (!filePath.startsWith(ROOT + path.sep)) return notFound(res);

  fs.stat(filePath, (err, st) => {
    if (!err && st.isFile()) return serveFile(res, filePath);
    // Permite URLs sin extensión: /conceptos -> /conceptos.html
    const withHtml = filePath + '.html';
    fs.stat(withHtml, (err2, st2) => {
      if (!err2 && st2.isFile()) return serveFile(res, withHtml);
      notFound(res);
    });
  });
});

async function start() {
  if (db.enabled) {
    const r = await migrate();
    console.log(r.applied.length ? 'Migraciones aplicadas: ' + r.applied.join(', ') : 'Base de datos al día.');
    setInterval(cleanup, 60 * 60 * 1000).unref();
    cleanup();
  } else {
    console.warn('DATABASE_URL no está definida: la web funciona, pero las cuentas estarán desactivadas.');
  }
  server.listen(PORT, HOST, () => {
  console.log(`Finzora escuchando en http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (CONTACT_EMAIL && !EMAIL_OK) console.warn('CONTACT_EMAIL no parece un email válido; se mantiene la dirección de ejemplo.');
  });
}
start().catch((e) => { console.error('No se pudo arrancar:', e.code || e.message); process.exit(1); });
