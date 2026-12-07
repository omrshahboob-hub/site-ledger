'use strict';
// Logical backups: every table as JSON lines, gzipped, kept on the data volume.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pool, DATA } = require('./db');

const TABLES = ['companies', 'users', 'records', 'files', 'audit', 'tg_links', 'counters', 'ai_usage'];
const DIR = path.join(DATA, 'backups');
const KEEP = parseInt(process.env.BACKUP_KEEP || '14', 10);

async function makeBackup() {
  fs.mkdirSync(DIR, { recursive: true });
  const name = `siteledger-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.jsonl.gz`;
  const tmp = path.join(DIR, name + '.part');
  const gz = zlib.createGzip(); const out = fs.createWriteStream(tmp); gz.pipe(out);
  const c = await pool.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); // one consistent snapshot
    gz.write(JSON.stringify({ meta: { app: 'site-ledger', at: new Date().toISOString(), tables: TABLES } }) + '\n');
    for (const t of TABLES) {
      const { rows } = await c.query(`SELECT * FROM ${t}`);
      for (const r of rows) gz.write(JSON.stringify({ t, r }) + '\n');
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); gz.destroy(); out.destroy(); fs.rmSync(tmp, { force: true }); throw e; }
  finally { c.release(); }
  await new Promise((res, rej) => { out.on('finish', res); out.on('error', rej); gz.end(); });
  fs.renameSync(tmp, path.join(DIR, name));
  prune();
  return name;
}
function list() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter(f => f.endsWith('.jsonl.gz')).sort().reverse()
    .map(f => ({ name: f, size: fs.statSync(path.join(DIR, f)).size, at: fs.statSync(path.join(DIR, f)).mtime.toISOString() }));
}
function prune() { for (const f of list().slice(KEEP)) fs.rmSync(path.join(DIR, f.name), { force: true }); }
const filePath = name => /^siteledger-[\w-]+\.jsonl\.gz$/.test(name) ? path.join(DIR, name) : null;

let timer = null;
function schedule() {
  const hours = parseFloat(process.env.BACKUP_EVERY_HOURS || '24');
  if (!(hours > 0)) return;
  let busy = false;
  const check = async () => {
    const last = list()[0];
    if (busy || (last && Date.now() - Date.parse(last.at) < hours * 3600e3)) return;
    busy = true;
    try { console.log('[backup] saved', await makeBackup()); } catch (e) { console.error('[backup] failed', e.message); } finally { busy = false; }
  };
  setTimeout(check, 60e3).unref();
  timer = setInterval(check, 15 * 60e3); timer.unref();
}

module.exports = { makeBackup, list, filePath, schedule, TABLES };
