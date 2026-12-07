'use strict';
const crypto = require('crypto');
const { promisify } = require('util');
const { q, one, exec, now, audit, kv } = require('./db');
const { say } = require('./http');

const scrypt = promisify(crypto.scrypt);
const IDLE_MS = 8 * 3600e3;        // sign out after 8 hours without activity
const ABS_MS = 7 * 24 * 3600e3;    // sign out after 7 days whatever happens
const COOKIE = 'sl_sid';
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// ---------- passwords (scrypt) ----------
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(String(pw), salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
async function verifyPassword(pw, stored) {
  try {
    const [, s, h] = String(stored).split('$');
    const a = await scrypt(String(pw ?? ''), Buffer.from(s, 'base64'), 64, SCRYPT);
    const b = Buffer.from(h, 'base64');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) { return false; }
}
function passwordProblem(pw) {
  pw = String(pw || '');
  if (pw.length < 10) return ['كلمة المرور لازم تكون 10 حروف على الأقل.', 'Password must be at least 10 characters.'];
  if (pw.length > 200) return ['كلمة المرور طويلة جداً.', 'Password is too long.'];
  if (!/[A-Za-z؀-ۿ]/.test(pw) || !/\d/.test(pw)) return ['كلمة المرور لازم يكون فيها حروف وأرقام.', 'Password must contain letters and numbers.'];
  return null;
}
function tempPassword() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  while (s.length < 14) { const x = crypto.randomBytes(1)[0]; if (x < 216) s += abc[x % abc.length]; } // no modulo bias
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
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1e6).toString().padStart(6, '0');
}
// returns the matched time step (truthy) or false
function verifyTotp(secret, code) {
  code = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code) || !secret) return false;
  const step = Math.floor(Date.now() / 30000);
  let ok = false;
  for (const d of [-1, 0, 1]) if (crypto.timingSafeEqual(Buffer.from(totpAt(secret, step + d)), Buffer.from(code))) ok = step + d;
  return ok;
}
const newTotpSecret = () => b32enc(crypto.randomBytes(20));

// ---------- sessions ----------
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
function parseCookies(req) {
  const out = {}; const h = req.headers.cookie || '';
  for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { /* bad cookie */ } } }
  return out;
}
const secureCookies = () => process.env.COOKIE_SECURE === '1' || (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== '0');
function setCookie(res, token, maxAgeMs) {
  const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
  if (maxAgeMs != null) parts.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  if (secureCookies()) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
const clientIp = req => String(req.ip || req.socket.remoteAddress || '').slice(0, 64);
async function createSession(res, user, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const t = Date.now();
  await exec('INSERT INTO sessions(hash,user_id,created,seen,ip,ua) VALUES($1,$2,$3,$4,$5,$6)',
    [sha(token), user.id, t, t, clientIp(req), String(req.headers['user-agent'] || '').slice(0, 200)]);
  setCookie(res, token, ABS_MS);
}
async function destroySession(req, res) {
  const tok = parseCookies(req)[COOKIE];
  if (tok) await exec('DELETE FROM sessions WHERE hash=$1', [sha(tok)]);
  setCookie(res, '', 0);
}

// attaches req.user (+ req.company) when a valid session exists
async function loadUser(req, res, next) {
  try {
    const tok = parseCookies(req)[COOKIE];
    if (!tok || tok.length > 100) return next();
    const s = await one('SELECT * FROM sessions WHERE hash=$1', [sha(tok)]);
    const t = Date.now();
    if (!s) return next();
    if (t - s.seen > IDLE_MS || t - s.created > ABS_MS) { await exec('DELETE FROM sessions WHERE hash=$1', [s.hash]); return next(); }
    const u = await one('SELECT * FROM users WHERE id=$1', [s.user_id]);
    if (!u || !u.active) return next();
    if (u.company_id) {
      const c = await one('SELECT * FROM companies WHERE id=$1', [u.company_id]);
      if (!c || !c.active) return next();
      req.company = c;
    }
    if (t - s.seen > 60e3) await exec('UPDATE sessions SET seen=$1 WHERE hash=$2', [t, s.hash]);
    req.user = u; req.sessionHash = s.hash;
    next();
  } catch (e) { next(e); }
}

// ---------- login with lockout ----------
const ipFails = new Map(); // ip -> [timestamps]
setInterval(() => { const t = Date.now(); for (const [k, v] of ipFails) { const f = v.filter(x => t - x < 15 * 60e3); if (f.length) ipFails.set(k, f); else ipFails.delete(k); } }, 5 * 60e3).unref();
const DUMMY = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

async function login(req, res) {
  const ip = clientIp(req);
  const recent = (ipFails.get(ip) || []).filter(x => Date.now() - x < 15 * 60e3);
  if (recent.length >= 20) return res.status(429).json({ error: say(req, 'محاولات كثيرة من نفس الجهاز. حاول بعد 15 دقيقة.', 'Too many attempts from this device. Try again in 15 minutes.') });
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
  const u = email ? await one('SELECT * FROM users WHERE lower(email)=$1', [email]) : null;
  const bad = (ar = 'البريد أو كلمة المرور غير صحيحة.', en = 'Wrong email or password.') => { recent.push(Date.now()); ipFails.set(ip, recent); return res.status(401).json({ error: say(req, ar, en) }); };
  if (!u) { await verifyPassword('x', DUMMY); return bad(); }
  if (Number(u.locked_until) > Date.now()) return res.status(423).json({ error: say(req, 'الحساب مقفول مؤقتاً بسبب محاولات خاطئة. حاول بعد 15 دقيقة أو اطلب من الإدارة.', 'This account is temporarily locked after failed attempts. Try again in 15 minutes or ask your administrator.') });
  if (!(await verifyPassword(req.body.password, u.pass))) {
    const f = u.failed + 1;
    await exec('UPDATE users SET failed=$1, locked_until=$2 WHERE id=$3', [f >= 5 ? 0 : f, f >= 5 ? Date.now() + 15 * 60e3 : 0, u.id]);
    await audit({ company_id: u.company_id, user: u, action: 'login_failed', ip });
    return bad();
  }
  if (!u.active) return bad('هذا الحساب موقوف. تواصل مع إدارة شركتك.', 'This account is disabled. Contact your company administrator.');
  if (u.company_id) { const c = await one('SELECT active FROM companies WHERE id=$1', [u.company_id]); if (!c || !c.active) return bad('حساب الشركة موقوف. تواصل مع إدارة المنصة.', 'Your company account is suspended. Contact the platform.'); }
  if (u.totp) {
    if (!req.body.code) return res.json({ need2fa: true });
    const step = verifyTotp(u.totp, req.body.code);
    if (!step) return bad('رمز التحقق غير صحيح.', 'Wrong verification code.');
    // a code works once: block replay of an intercepted code
    const used = await one(`INSERT INTO kv(k,v,exp) VALUES($1,'1',$2) ON CONFLICT(k) DO NOTHING RETURNING k`, ['totp:' + u.id + ':' + step, Date.now() + 120e3]);
    if (!used) return bad('هذا الرمز استُخدم بالفعل. انتظر الرمز التالي.', 'This code was already used. Wait for the next code.');
  }
  await exec('UPDATE users SET failed=0, locked_until=0, last_login=now() WHERE id=$1', [u.id]);
  await createSession(res, u, req);
  await audit({ company_id: u.company_id, user: u, action: 'login', ip });
  res.json({ ok: true, superadmin: u.role === 'superadmin' });
}

// expired sessions cleanup
async function sweepSessions() { const t = Date.now(); await exec('DELETE FROM sessions WHERE seen < $1 OR created < $2', [t - IDLE_MS, t - ABS_MS]); await exec('DELETE FROM kv WHERE exp IS NOT NULL AND exp < $1', [t]); }

module.exports = { hashPassword, verifyPassword, passwordProblem, tempPassword, verifyTotp, newTotpSecret, totpAt, b32enc,
  loadUser, login, destroySession, createSession, clientIp, sha, sweepSessions, now };
