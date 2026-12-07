'use strict';
// PostgreSQL data layer: one pool, versioned migrations, small query helpers.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Pool, types } = require('pg');

types.setTypeParser(20, v => (v === null ? null : Number(v)));   // int8 -> number (counts, sums)
types.setTypeParser(1700, v => (v === null ? null : Number(v))); // numeric -> number

const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });

if (!process.env.DATABASE_URL) {
  console.error('[Site Ledger] DATABASE_URL is not set. Point it at a PostgreSQL database (see README).');
}
const ssl = (() => {
  const u = process.env.DATABASE_URL || '';
  if (process.env.PGSSL === '0' || /sslmode=disable/.test(u)) return false;
  if (process.env.PGSSL === '1' || /sslmode=require/.test(u)) return { rejectUnauthorized: false };
  return false; // internal networks (Railway private network, docker compose) need no TLS
})();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: parseInt(process.env.PG_POOL || '10', 10), idleTimeoutMillis: 30000 });
pool.on('error', e => console.error('[db] idle client error', e.message));

const q = (sql, params, c) => (c || pool).query(sql, params).then(r => r.rows);
const one = (sql, params, c) => q(sql, params, c).then(r => r[0] || null);
const exec = (sql, params, c) => (c || pool).query(sql, params).then(r => r.rowCount);
async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}

const MIGRATIONS = [
  // 1 — base schema
  `CREATE TABLE companies(
     id TEXT PRIMARY KEY, name TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'pilot',
     max_projects INT NOT NULL DEFAULT 3, max_users INT NOT NULL DEFAULT 25,
     active BOOLEAN NOT NULL DEFAULT TRUE, settings JSONB NOT NULL DEFAULT '{}',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now());
   CREATE TABLE users(
     id TEXT PRIMARY KEY, company_id TEXT REFERENCES companies(id),
     email TEXT NOT NULL, name TEXT, role TEXT NOT NULL, pass TEXT NOT NULL,
     must_change BOOLEAN NOT NULL DEFAULT TRUE, totp TEXT, totp_pending TEXT,
     project_ids JSONB, active BOOLEAN NOT NULL DEFAULT TRUE, failed INT NOT NULL DEFAULT 0,
     locked_until BIGINT NOT NULL DEFAULT 0, last_login TIMESTAMPTZ, lang TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now());
   CREATE UNIQUE INDEX ux_users_email ON users(lower(email));
   CREATE INDEX ix_users_company ON users(company_id);
   CREATE TABLE sessions(
     hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created BIGINT NOT NULL, seen BIGINT NOT NULL, ip TEXT, ua TEXT);
   CREATE INDEX ix_sessions_user ON sessions(user_id);
   CREATE TABLE records(
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), col TEXT NOT NULL,
     project_id TEXT, data JSONB NOT NULL, archived BOOLEAN NOT NULL DEFAULT FALSE,
     created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     version INT NOT NULL DEFAULT 1);
   CREATE INDEX ix_records ON records(company_id, col, project_id) WHERE NOT archived;
   CREATE TABLE files(
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), project_id TEXT,
     name TEXT NOT NULL, stored TEXT NOT NULL, mime TEXT, size BIGINT, sha256 TEXT, category TEXT,
     ref_col TEXT, ref_id TEXT, note TEXT, uploaded_by TEXT, uploaded_by_name TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(), archived BOOLEAN NOT NULL DEFAULT FALSE);
   CREATE INDEX ix_files ON files(company_id, project_id) WHERE NOT archived;
   CREATE TABLE audit(
     id BIGSERIAL PRIMARY KEY, company_id TEXT, user_id TEXT, user_name TEXT, action TEXT NOT NULL,
     col TEXT, rec_id TEXT, before JSONB, after JSONB, ip TEXT, at TIMESTAMPTZ NOT NULL DEFAULT now());
   CREATE INDEX ix_audit ON audit(company_id, id DESC);
   -- the audit trail is append-only
   CREATE FUNCTION audit_immutable() RETURNS trigger AS $$
     BEGIN RAISE EXCEPTION 'audit log is append-only'; END; $$ LANGUAGE plpgsql;
   CREATE TRIGGER tr_audit_immutable BEFORE UPDATE OR DELETE ON audit
     FOR EACH ROW EXECUTE FUNCTION audit_immutable();
   CREATE TABLE tg_links(
     chat_id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), project_id TEXT NOT NULL,
     title TEXT, linked_by TEXT, at TIMESTAMPTZ NOT NULL DEFAULT now());
   CREATE TABLE kv(k TEXT PRIMARY KEY, v JSONB, exp BIGINT);
   CREATE TABLE ai_usage(company_id TEXT NOT NULL, day TEXT NOT NULL, n INT NOT NULL DEFAULT 0, PRIMARY KEY(company_id, day));
   CREATE TABLE counters(company_id TEXT NOT NULL, k TEXT NOT NULL, n INT NOT NULL DEFAULT 0, PRIMARY KEY(company_id, k));`,
  // 2 — file contents inside the database (for hosts without a persistent disk)
  `CREATE TABLE file_blobs(file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE, data BYTEA NOT NULL);`
];
// FILE_STORAGE=db keeps uploaded files in PostgreSQL instead of the data folder
const filesInDb = () => process.env.FILE_STORAGE === 'db';

async function migrate() {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations(version INT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now())');
  // one instance migrates at a time
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(424242)');
    const done = new Set((await c.query('SELECT version FROM schema_migrations')).rows.map(r => r.version));
    for (let i = 0; i < MIGRATIONS.length; i++) {
      const v = i + 1;
      if (done.has(v)) continue;
      await c.query('BEGIN');
      try { await c.query(MIGRATIONS[i]); await c.query('INSERT INTO schema_migrations(version) VALUES($1)', [v]); await c.query('COMMIT'); console.log(`[db] migration ${v} applied`); }
      catch (e) { await c.query('ROLLBACK'); throw e; }
    }
  } finally { await c.query('SELECT pg_advisory_unlock(424242)').catch(() => {}); c.release(); }
}

const uid = (n = 12) => crypto.randomBytes(n).toString('base64url');
const now = () => new Date().toISOString();

function audit({ company_id, user, action, col, rec_id, before, after, ip }, c) {
  return exec(`INSERT INTO audit(company_id,user_id,user_name,action,col,rec_id,before,after,ip)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [company_id || null, user ? user.id : null,
    user ? (user.name || user.email) : 'system', action, col || null, rec_id || null,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, ip || null], c);
}

const kv = {
  async get(k) {
    const r = await one('SELECT v, exp FROM kv WHERE k=$1', [k]);
    if (!r) return null;
    if (r.exp && r.exp < Date.now()) { await exec('DELETE FROM kv WHERE k=$1', [k]); return null; }
    return r.v;
  },
  set: (k, v, ttlMs) => exec('INSERT INTO kv(k,v,exp) VALUES($1,$2,$3) ON CONFLICT(k) DO UPDATE SET v=excluded.v, exp=excluded.exp',
    [k, JSON.stringify(v), ttlMs ? Date.now() + ttlMs : null]),
  del: k => exec('DELETE FROM kv WHERE k=$1', [k]),
  // atomically read and delete (one-time codes)
  take: async k => { const r = await one('DELETE FROM kv WHERE k=$1 RETURNING v, exp', [k]); return r && (!r.exp || r.exp >= Date.now()) ? r.v : null; }
};

// next number in a per-company sequence (IPC numbers, document refs)
const nextCounter = (companyId, k, c) => one(`INSERT INTO counters(company_id,k,n) VALUES($1,$2,1)
  ON CONFLICT(company_id,k) DO UPDATE SET n=counters.n+1 RETURNING n`, [companyId, k], c).then(r => r.n);

module.exports = { pool, q, one, exec, tx, migrate, DATA, uid, now, audit, kv, nextCounter, filesInDb };
