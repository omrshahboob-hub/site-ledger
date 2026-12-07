'use strict';
// Create (or reset) the platform owner account: npm run create-owner -- you@example.com
const D = require('../lib/db');
const A = require('../lib/auth');
(async () => {
  const em = String(process.argv[2] || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { console.error('Usage: npm run create-owner -- you@example.com'); process.exit(1); }
  await D.migrate();
  const temp = A.tempPassword(), hash = await A.hashPassword(temp);
  const u = await D.one('SELECT * FROM users WHERE lower(email)=$1', [em]);
  if (u && u.role !== 'superadmin') { console.error('This email belongs to a company user.'); process.exit(1); }
  if (u) { await D.exec('UPDATE users SET pass=$1, must_change=TRUE, failed=0, locked_until=0, totp=NULL, active=TRUE WHERE id=$2', [hash, u.id]); await D.exec('DELETE FROM sessions WHERE user_id=$1', [u.id]); }
  else await D.exec("INSERT INTO users(id,company_id,email,name,role,pass,must_change) VALUES($1,NULL,$2,'مالك المنصة','superadmin',$3,TRUE)", [D.uid(), em, hash]);
  await D.audit({ action: u ? 'owner_reset_cli' : 'owner_created_cli', after: { email: em } });
  console.log(`Owner: ${em}\nTemporary password (change it at first sign-in): ${temp}`);
  await D.pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
