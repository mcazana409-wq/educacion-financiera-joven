// Migraciones versionadas: cada archivo migrations/NNN_nombre.sql se aplica una sola vez, en orden.
'use strict';
const fs = require('fs');
const path = require('path');
const db = require('./db');

const DIR = path.join(__dirname, '..', 'migrations');

async function migrate() {
  if (!db.enabled) return { applied: [] };
  const files = fs.readdirSync(DIR).filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();
  const applied = [];
  await db.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(727274)'); // evita que dos réplicas migren a la vez
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version));
    for (const f of files) {
      const version = f.slice(0, -4);
      if (done.has(version)) continue;
      await c.query(fs.readFileSync(path.join(DIR, f), 'utf8'));
      await c.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
      applied.push(version);
    }
  });
  return { applied };
}

module.exports = { migrate };

if (require.main === module) {
  migrate()
    .then((r) => { console.log(r.applied.length ? 'Migraciones aplicadas: ' + r.applied.join(', ') : 'Base de datos al día.'); process.exit(0); })
    .catch((e) => { console.error('Error en migraciones:', e.message); process.exit(1); });
}
