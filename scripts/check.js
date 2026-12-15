// Comprobaciones rápidas sin dependencias: `npm test`
// 1) Todas las páginas incluyen el aviso legal completo y enlazan a privacidad.
// 2) Ninguna página carga scripts, estilos o fuentes de terceros.
// 3) No hay patrones típicos de claves o tokens en el repositorio.
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const DISCLAIMER = 'Esta web ofrece información educativa y general sobre finanzas personales. No constituye asesoramiento financiero, jurídico, fiscal ni de inversión. No recomendamos comprar, vender o contratar ningún producto financiero. Las decisiones económicas corresponden exclusivamente al usuario. Si necesitas asesoramiento personalizado, consulta con un profesional autorizado.';

let failures = 0;
const fail = (msg) => { failures++; console.error('✗ ' + msg); };
const ok = (msg) => console.log('✓ ' + msg);

const pages = fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.html'));
const required = ['index.html', 'conceptos.html', 'registro.html', 'calculadora.html', 'recursos.html', 'contacto.html', 'privacidad.html', 'aviso-legal.html', 'pro.html', 'entrar.html', 'crear-cuenta.html', 'recuperar.html', 'restablecer.html', 'panel.html', 'panel-admin.html', 'condiciones.html'];
required.forEach((p) => { if (!pages.includes(p)) fail(`Falta la página ${p}`); });

// SQL: ninguna consulta puede construirse con texto que venga de la petición.
// Solo se permiten interpolaciones de constantes del propio código (lista blanca).
const SQL_ALLOWED = new Set(['CONTENT_COLS', 'where', 'args.length + 1']);
const srcDir = path.join(__dirname, '..', 'src');
for (const f of fs.readdirSync(srcDir).filter((n) => n.endsWith('.js'))) {
  const code = fs.readFileSync(path.join(srcDir, f), 'utf8');
  for (const m of code.matchAll(/query\(\s*`([^`]*)`/g)) {
    for (const e of m[1].matchAll(/\$\{([^}]*)\}/g)) if (!SQL_ALLOWED.has(e[1].trim())) fail(`src/${f}: consulta SQL con interpolación no permitida: ${e[1]}`);
  }
  for (const m of code.matchAll(/query\(\s*(['"])(?:(?!\1).)*\1\s*\+\s*(\w+)/g)) fail(`src/${f}: consulta SQL concatenada con ${m[2]}`);
}
ok('Consultas SQL parametrizadas');

pages.forEach((p) => {
  const html = fs.readFileSync(path.join(PUBLIC, p), 'utf8');
  if (!html.includes(DISCLAIMER)) fail(`${p}: no contiene el aviso legal completo`);
  if (!html.includes('privacidad.html')) fail(`${p}: no enlaza a la política de privacidad`);
  if (/<(script|link)[^>]+(src|href)="https?:\/\//i.test(html)) fail(`${p}: carga recursos externos`);
  if (/pasta\s*clara|finance\s*ai/i.test(html)) fail(`${p}: contiene el nombre antiguo`);
  // Comprueba que los recursos locales existen
  for (const m of html.matchAll(/(?:src|href)="((?:css|js|img)\/[^"]+)"/g)) {
    const file = m[1].split('?')[0];
    if (!fs.existsSync(path.join(PUBLIC, file))) fail(`${p}: no existe ${file}`);
  }
});
ok(`${pages.length} páginas revisadas`);

const SECRET_PATTERNS = [
  /AKIA[0-9A-Z]{16}/,                       // AWS
  /gh[pousr]_[A-Za-z0-9]{30,}/,             // GitHub
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk-[A-Za-z0-9_-]{20,}/,                  // OpenAI/otros
  /xox[baprs]-[A-Za-z0-9-]{10,}/,           // Slack
  /AIza[0-9A-Za-z_-]{35}/,                  // Google
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"'\s]{8,}["']/i
];
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.env'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
walk(ROOT).forEach((f) => {
  if (path.basename(f) === 'check.js') return;
  const txt = fs.readFileSync(f, 'utf8');
  SECRET_PATTERNS.forEach((re) => { if (re.test(txt)) fail(`Posible secreto en ${path.relative(ROOT, f)} (${re})`); });
});
if (fs.existsSync(path.join(ROOT, '.env'))) console.warn('! Existe un archivo .env local: comprueba que .gitignore lo excluye (lo hace por defecto).');
ok('Búsqueda de secretos completada');

if (failures) { console.error(`\n${failures} problema(s) encontrado(s).`); process.exit(1); }
console.log('\nTodo correcto.');
