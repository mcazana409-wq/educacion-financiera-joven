// Utilidades de seguridad: hash de contraseñas, tokens, validación y límites de intentos.
'use strict';
const crypto = require('crypto');
const { hash, verify, Algorithm } = require('@node-rs/argon2');
const db = require('./db');

const ARGON = { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
// Hash ficticio para igualar tiempos cuando el email no existe (evita enumerar usuarios).
let dummyHash = null;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest();
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

async function hashPassword(pw) { return hash(pw, ARGON); }
async function verifyPassword(stored, pw) {
  try { return await verify(stored, pw); } catch (e) { return false; }
}
async function burnTime(pw) {
  if (!dummyHash) dummyHash = await hash('contraseña-ficticia-para-igualar-tiempos', ARGON);
  await verifyPassword(dummyHash, pw);
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
function cleanEmail(v) {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}
function checkPassword(v) {
  if (typeof v !== 'string') return 'La contraseña no es válida.';
  if (v.length < 10) return 'La contraseña debe tener al menos 10 caracteres.';
  if (v.length > 200) return 'La contraseña es demasiado larga.';
  return null;
}
function cleanText(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : null;
}
function toCents(v) {
  let s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().replace(/\s|€/g, '') : '';
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(parseFloat(s) * 100);
  return c > 0 && c <= 1e9 ? c : null;
}
function cleanDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === v && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100 ? v : null;
}

// Fuerza bruta: como máximo N intentos fallidos por clave (email o IP, guardados como hash) en una ventana.
async function tooManyAttempts(keys, max, minutes) {
  for (const k of keys) {
    const r = await db.query("SELECT count(*)::int AS n FROM auth_attempts WHERE key_hash = $1 AND created_at > now() - ($2 || ' minutes')::interval", [sha256(k), String(minutes)]);
    if (r.rows[0].n >= max) return true;
  }
  return false;
}
async function recordAttempt(keys) {
  for (const k of keys) await db.query('INSERT INTO auth_attempts (key_hash) VALUES ($1)', [sha256(k)]);
}
async function clearAttempts(keys) {
  for (const k of keys) await db.query('DELETE FROM auth_attempts WHERE key_hash = $1', [sha256(k)]);
}

module.exports = { sha256, token, hashPassword, verifyPassword, burnTime, cleanEmail, checkPassword, cleanText, toCents, cleanDate, tooManyAttempts, recordAttempt, clearAttempts };
