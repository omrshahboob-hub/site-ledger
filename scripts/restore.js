'use strict';
// Restore a backup into an EMPTY database: npm run restore -- path/to/siteledger-....jsonl.gz [--force]
// --force wipes the current data first. Uploaded files live on the data volume and are not part of this file.
const fs = require('fs');
const zlib = require('zlib');
const readline = require('readline');
const D = require('../lib/db');
const { TABLES } = require('../lib/backup');
(async () => {
  const file = process.argv[2], force = process.argv.includes('--force');
  if (!file || !fs.existsSync(file)) { console.error('Usage: npm run restore -- backup.jsonl.gz [--force]'); process.exit(1); }
  await D.migrate();
  const n = (await D.one('SELECT COUNT(*)::int n FROM companies')).n;
  if (n && !force) { console.error(`The database already has ${n} companies. Use --force to wipe it and restore.`); process.exit(1); }
  const cols = {};
  for (const t of TABLES) cols[t] = (await D.q("SELECT column_name, data_type FROM information_schema.columns WHERE table_name=$1", [t]));
  await D.tx(async c => {
    if (force) {
      await c.query('ALTER TABLE audit DISABLE TRIGGER tr_audit_immutable');
      await c.query(`TRUNCATE ${TABLES.concat(['sessions', 'kv']).join(', ')} RESTART IDENTITY CASCADE`);
      await c.query('ALTER TABLE audit ENABLE TRIGGER tr_audit_immutable');
    }
    const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
    let count = 0;
    for await (const line of rl) {
      if (!line.trim()) continue;
      const o = JSON.parse(line); if (o.meta) continue;
      if (!TABLES.includes(o.t)) throw new Error('Unknown table in backup: ' + o.t);
      const names = cols[o.t].map(x => x.column_name).filter(k => k in o.r);
      const vals = names.map(k => { const v = o.r[k], ty = cols[o.t].find(x => x.column_name === k).data_type; return ty === 'jsonb' && v !== null ? JSON.stringify(v) : v; });
      await c.query(`INSERT INTO ${o.t}(${names.map(k => '"' + k + '"').join(',')}) VALUES(${names.map((_, i) => '$' + (i + 1)).join(',')})`, vals);
      count++;
    }
    await c.query("SELECT setval('audit_id_seq', GREATEST((SELECT COALESCE(MAX(id),0) FROM audit), 1))");
    console.log('Restored', count, 'rows.');
  });
  await D.pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
