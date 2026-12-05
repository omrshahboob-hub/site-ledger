// Usage: node scripts/create-owner.js you@example.com
// Creates (or resets) the platform owner account and prints a temporary password once.
'use strict';
const { db, uid, now } = require('../lib/db');
const A = require('../lib/auth');
const em = String(process.argv[2] || '').trim().toLowerCase();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { console.error('Usage: node scripts/create-owner.js you@example.com'); process.exit(1); }
const temp = A.tempPassword();
const u = db.prepare('SELECT * FROM users WHERE email=?').get(em);
if (u && u.role !== 'superadmin') { console.error('This email belongs to a company user.'); process.exit(1); }
if (u) db.prepare('UPDATE users SET pass=?, must_change=1, totp=NULL, failed=0, locked_until=0, active=1 WHERE id=?').run(A.hashPassword(temp), u.id);
else db.prepare("INSERT INTO users(id,company_id,email,name,role,pass,must_change,created_at) VALUES(?,NULL,?,?,'superadmin',?,1,?)").run(uid(), em, 'مالك المنصة', A.hashPassword(temp), now());
console.log(`Owner: ${em}\nTemporary password (shown once): ${temp}`);
