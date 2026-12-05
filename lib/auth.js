'use strict';
const crypto = require('crypto');
const { db, now, audit } = require('./db');

const IDLE_MS = 8 * 3600e3;        // sign out after 8 hours without activity
const ABS_MS = 7 * 24 * 3600e3;    // sign out after 7 days whatever happens
const COOKIE = 'sl_sid';

// ---------- passwords (scrypt, no external dependency) ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  try {
    const [, s, h] = String(stored).split('$');
    const a = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
    const b = Buffer.from(h, 'base64');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) { return false; }
}
function passwordProblem(pw) {
  pw = String(pw || '');
  if (pw.length < 10) return 'كلمة المرور لازم تكون 10 حروف على الأقل.';
  if (!/[A-Za-z؀-ۿ]/.test(pw) || !/\d/.test(pw)) return 'كلمة المرور لازم يكون فيها حروف وأرقام.';
  return null;
}
function tempPassword() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let s = ''; const b = crypto.randomBytes(14);
  for (const x of b) s += abc[x % abc.length];
  return s.slice(0, 4) + '-' + s.slice(4, 9) + '-' + s.slice(9, 14) + '7';
}

// ---------- TOTP (RFC 6238) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32enc(buf) { let bits = 0, val = 0, out = ''; for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) out += B32[(val << (5 - bits)) & 31]; return out; }
function b32dec(s) { s = String(s).replace(/=+$/, '').toUpperCase().replace(/\s/g, ''); let bits = 0, val = 0; const out = []; for (const c of s) { const i = B32.indexOf(c); if (i < 0) continue; val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); }
function totpAt(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', b32dec(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1e6).toString().padStart(6, '0');
  return code;
}
function verifyTotp(secret, code) {
  code = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code) || !secret) return false;
  const step = Math.floor(Date.now() / 30000);
  for (const d of [-1, 0, 1]) { const c = totpAt(secret, step + d); if (crypto.timingSafeEqual(Buffer.from(c), Buffer.from(code))) return true; }
  return false;
}
const newTotpSecret = () => b32enc(crypto.randomBytes(20));

// ---------- sessions ----------
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
function parseCookies(req) {
  const out = {}; const h = req.headers.cookie || '';
  for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
const secureCookies = () => process.env.COOKIE_SECURE === '1' || (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== '0');
function setCookie(res, token, maxAgeMs) {
  const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
  if (maxAgeMs != null) parts.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  if (secureCookies()) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function createSession(res, user, req) {
  const token = require('crypto').randomBytes(32).toString('base64url');
  const t = Date.now();
  db.prepare('INSERT INTO sessions(hash,user_id,created,seen,ip,ua) VALUES(?,?,?,?,?,?)')
    .run(sha(token), user.id, t, t, clientIp(req), String(req.headers['user-agent'] || '').slice(0, 200));
  setCookie(res, token, ABS_MS);
}
function destroySession(req, res) {
  const tok = parseCookies(req)[COOKIE];
  if (tok) db.prepare('DELETE FROM sessions WHERE hash=?').run(sha(tok));
  setCookie(res, '', 0);
}
function clientIp(req) { return String(req.ip || req.socket.remoteAddress || '').slice(0, 64); }

// attaches req.user (+ req.company) when a valid session exists
function loadUser(req, res, next) {
  const tok = parseCookies(req)[COOKIE];
  if (!tok) return next();
  const s = db.prepare('SELECT * FROM sessions WHERE hash=?').get(sha(tok));
  const t = Date.now();
  if (!s || t - s.seen > IDLE_MS || t - s.created > ABS_MS) { if (s) db.prepare('DELETE FROM sessions WHERE hash=?').run(s.hash); return next(); }
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id);
  if (!u || !u.active) return next();
  if (u.company_id) {
    const c = db.prepare('SELECT * FROM companies WHERE id=?').get(u.company_id);
    if (!c || !c.active) return next();
    req.company = c;
  }
  if (t - s.seen > 60e3) db.prepare('UPDATE sessions SET seen=? WHERE hash=?').run(t, s.hash);
  req.user = u; req.sessionHash = s.hash;
  next();
}

// ---------- login with lockout ----------
const ipFails = new Map(); // ip -> [timestamps]
function login(req, res) {
  const ip = clientIp(req);
  const recent = (ipFails.get(ip) || []).filter(x => Date.now() - x < 15 * 60e3);
  if (recent.length >= 20) return res.status(429).json({ error: 'محاولات كثيرة من نفس الجهاز. حاول بعد 15 دقيقة.' });
  const email = String(req.body.email || '').trim().toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const fail = (msg = 'البريد أو كلمة المرور غير صحيحة.') => { recent.push(Date.now()); ipFails.set(ip, recent); return res.status(401).json({ error: msg }); };
  if (!u) { verifyPassword('x', 'scrypt$AAAA$AAAA'); return fail(); }
  if (u.locked_until > Date.now()) return res.status(423).json({ error: 'الحساب مقفول مؤقتاً بسبب محاولات خاطئة. حاول بعد 15 دقيقة أو اطلب من الإدارة.' });
  if (!verifyPassword(req.body.password, u.pass)) {
    const f = u.failed + 1;
    db.prepare('UPDATE users SET failed=?, locked_until=? WHERE id=?').run(f >= 5 ? 0 : f, f >= 5 ? Date.now() + 15 * 60e3 : 0, u.id);
    audit({ company_id: u.company_id, user: u, action: 'login_failed', ip });
    return fail();
  }
  if (!u.active) return fail('هذا الحساب موقوف. تواصل مع إدارة شركتك.');
  if (u.company_id) { const c = db.prepare('SELECT active FROM companies WHERE id=?').get(u.company_id); if (!c || !c.active) return fail('حساب الشركة موقوف. تواصل مع إدارة المنصة.'); }
  if (u.totp) {
    if (!req.body.code) return res.json({ need2fa: true });
    if (!verifyTotp(u.totp, req.body.code)) return fail('رمز التحقق غير صحيح.');
  }
  db.prepare('UPDATE users SET failed=0, locked_until=0, last_login=? WHERE id=?').run(now(), u.id);
  createSession(res, u, req);
  audit({ company_id: u.company_id, user: u, action: 'login', ip });
  res.json({ ok: true, superadmin: u.role === 'superadmin' });
}

module.exports = { hashPassword, verifyPassword, passwordProblem, tempPassword, verifyTotp, newTotpSecret, b32enc,
  loadUser, login, destroySession, createSession, clientIp, sha };
