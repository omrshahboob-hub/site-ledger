'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });

const db = new DatabaseSync(path.join(DATA, 'siteledger.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
db.transaction = fn => (...a) => { db.exec('BEGIN'); try { const r = fn(...a); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

db.exec(`
CREATE TABLE IF NOT EXISTS companies(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, plan TEXT DEFAULT 'pilot',
  max_projects INTEGER DEFAULT 3, max_users INTEGER DEFAULT 25,
  active INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, company_id TEXT REFERENCES companies(id),
  email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT, role TEXT NOT NULL,
  pass TEXT NOT NULL, must_change INTEGER DEFAULT 1, totp TEXT, totp_pending TEXT,
  project_ids TEXT, active INTEGER DEFAULT 1, failed INTEGER DEFAULT 0,
  locked_until INTEGER DEFAULT 0, last_login TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS sessions(
  hash TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER, seen INTEGER, ip TEXT, ua TEXT);
CREATE TABLE IF NOT EXISTS records(
  id TEXT PRIMARY KEY, company_id TEXT NOT NULL, col TEXT NOT NULL, project_id TEXT,
  data TEXT NOT NULL, archived INTEGER DEFAULT 0, created_by TEXT,
  created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS ix_rec ON records(company_id, col, project_id, archived);
CREATE TABLE IF NOT EXISTS files(
  id TEXT PRIMARY KEY, company_id TEXT NOT NULL, project_id TEXT, name TEXT, stored TEXT,
  mime TEXT, size INTEGER, sha256 TEXT, category TEXT, ref_col TEXT, ref_id TEXT, note TEXT,
  uploaded_by TEXT, uploaded_by_name TEXT, created_at TEXT, archived INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_files ON files(company_id, project_id, archived);
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id TEXT, user_id TEXT, user_name TEXT,
  action TEXT, col TEXT, rec_id TEXT, before TEXT, after TEXT, ip TEXT, at TEXT);
CREATE INDEX IF NOT EXISTS ix_audit ON audit(company_id, at);
CREATE TABLE IF NOT EXISTS tg_links(
  chat_id TEXT PRIMARY KEY, company_id TEXT, project_id TEXT, title TEXT, linked_by TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT, exp INTEGER);
CREATE TABLE IF NOT EXISTS ai_usage(company_id TEXT, day TEXT, n INTEGER, PRIMARY KEY(company_id, day));
`);

const uid = (n = 12) => crypto.randomBytes(n).toString('base64url');
const now = () => new Date().toISOString();

function audit({ company_id, user, action, col, rec_id, before, after, ip }) {
  db.prepare(`INSERT INTO audit(company_id,user_id,user_name,action,col,rec_id,before,after,ip,at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(company_id || null, user ? user.id : null,
    user ? (user.name || user.email) : 'system', action, col || null, rec_id || null,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, ip || null, now());
}

const kv = {
  get(k) { const r = db.prepare('SELECT v,exp FROM kv WHERE k=?').get(k); if (!r) return null; if (r.exp && r.exp < Date.now()) { db.prepare('DELETE FROM kv WHERE k=?').run(k); return null; } return JSON.parse(r.v); },
  set(k, v, ttlMs) { db.prepare('INSERT INTO kv(k,v,exp) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, exp=excluded.exp').run(k, JSON.stringify(v), ttlMs ? Date.now() + ttlMs : null); },
  del(k) { db.prepare('DELETE FROM kv WHERE k=?').run(k); }
};

module.exports = { db, DATA, uid, now, audit, kv };
