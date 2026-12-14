// Conexión a PostgreSQL. La URL llega SOLO por la variable de entorno DATABASE_URL.
'use strict';
const { Pool } = require('pg');

const url = (process.env.DATABASE_URL || '').trim();
const pool = url
  ? new Pool({
      connectionString: url,
      // En la red privada de Railway no hace falta TLS; con una URL pública, pon PGSSLMODE=require.
      ssl: process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined,
      max: parseInt(process.env.PG_POOL_MAX, 10) || 5,
      idleTimeoutMillis: 30000,
    })
  : null;

if (pool) pool.on('error', (err) => console.error('[db] error en el pool:', err.code || 'desconocido'));

module.exports = {
  enabled: Boolean(pool),
  query: (text, params) => pool.query(text, params),
  tx: async (fn) => {
    const c = await pool.connect();
    try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    finally { c.release(); }
  },
  pool,
};
