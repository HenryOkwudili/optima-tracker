'use strict';
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const DATABASE_URL = process.env.DATABASE_URL;
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS docs (
  coll text NOT NULL,
  id text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (coll, id)
);
CREATE TABLE IF NOT EXISTS meta (k text PRIMARY KEY, v bigint NOT NULL);
INSERT INTO meta (k, v) VALUES ('rev', 1) ON CONFLICT (k) DO NOTHING;
CREATE TABLE IF NOT EXISTS audit (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  who text NOT NULL,
  action text NOT NULL,
  coll text NOT NULL,
  doc text NOT NULL,
  detail jsonb
);
CREATE TABLE IF NOT EXISTS app_settings (
  name text PRIMARY KEY,
  value jsonb NOT NULL
);
INSERT INTO app_settings (name, value) VALUES
  ('workstreams', '[]'::jsonb),
  ('owners', '[]'::jsonb)
ON CONFLICT (name) DO NOTHING;`;

function makePool() {
  let host = '';
  try { host = new URL(DATABASE_URL).hostname; } catch (e) { /* leave empty */ }
  // Render's internal hostname has no dots and needs no TLS; the external one does.
  const plain = process.env.PGSSL === 'off' || host === 'localhost' || host === '127.0.0.1' || !host.includes('.');
  return new Pool({ connectionString: DATABASE_URL, max: 8, ssl: plain ? false : { rejectUnauthorized: false } });
}

async function migrate(pool) {
  await pool.query(SCHEMA_SQL);
  const migrationDir = path.join(__dirname, '../../migrations');
  if (!fs.existsSync(migrationDir)) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const names = fs.readdirSync(migrationDir)
      .filter((name) => /^\d+.*\.sql$/.test(name))
      .sort();
    for (const name of names) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name]);
      if (applied.rowCount) continue;
      const sql = fs.readFileSync(path.join(migrationDir, name), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}


module.exports = { DATABASE_URL, makePool, migrate };
