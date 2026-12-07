'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const D = require('./lib/db');
const { q, one, exec, tx, DATA, uid, audit, kv } = D;
const A = require('./lib/auth');
const R = require('./lib/rules');
const C = require('./lib/calc');
const AI = require('./lib/ai');
const REP = require('./lib/reports');
const PDF = require('./lib/pdf');
const BK = require('./lib/backup');
const TG = require('./lib/telegram');
const { flat, recs, projectBundle } = require('./lib/store');
const { fail, say, langOf, wrap } = require('./lib/http');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? parseInt(process.env.TRUST_PROXY, 10) : process.env.TRUST_PROXY);

// ---------- security headers ----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// ---------- API rate limit (per IP, per minute) ----------
const hits = new Map();
setInterval(() => hits.clear(), 60e3).unref();
app.use('/api', (req, res, next) => {
  const ip = A.clientIp(req), n = (hits.get(ip) || 0) + 1; hits.set(ip, n);
  if (n > parseInt(process.env.RATE_PER_MIN || '600', 10)) return res.status(429).json({ error: say(req, 'طلبات كثيرة. انتظر دقيقة.', 'Too many requests. Wait a minute.') });
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(A.loadUser);

// CSRF: state-changing API calls must carry our header and, when the browser sends one, our own Origin
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-requested-with'] !== 'SL') return res.status(403).json({ error: say(req, 'طلب مرفوض.', 'Request refused.') });
  const o = req.headers.origin;
  if (o && o !== 'null') { try { if (new URL(o).host !== req.headers.host) return res.status(403).json({ error: say(req, 'طلب مرفوض.', 'Request refused.') }); } catch (e) { return res.status(403).json({ error: 'Request refused.' }); } }
  next();
});

const unauth = req => fail(401, 'سجّل الدخول أولاً.', 'Please sign in first.', 'unauthenticated');
const needUser = (req, res, next) => req.user ? next() : next(unauth(req));
const needCompany = (req, res, next) => (req.user && req.company && req.user.role !== 'superadmin') ? next() : next(unauth(req));
const needReady = (req, res, next) => req.user.must_change ? next(fail(403, 'غيّر كلمة المرور المؤقتة أولاً.', 'Change your temporary password first.', 'must_change')) : next();
const needSuper = (req, res, next) => (req.user && req.user.role === 'superadmin' && !req.user.must_change) ? next() : next(fail(403, 'غير مسموح.', 'Not allowed.'));
const needPerm = p => (req, res, next) => R.perms(req.user.role)[p] ? next() : next(fail(403, 'صلاحيتك لا تسمح بهذا.', 'Your role does not allow this.'));
const co = [needCompany, needReady];
const userProjects = u => Array.isArray(u.project_ids) && u.project_ids.length ? u.project_ids : null;
const canSeeProject = (u, pid) => { const p = userProjects(u); return !p || p.includes(pid); };
const ip = req => A.clientIp(req);

async function checkProject(req, pid, c) {
  if (!pid) throw fail(400, 'المشروع مطلوب.', 'Project is required.');
  const p = await one("SELECT * FROM records WHERE id=$1 AND company_id=$2 AND col='projects' AND NOT archived", [String(pid), req.company.id], c);
  if (!p || !canSeeProject(req.user, p.id)) throw fail(403, 'ليس لديك صلاحية على هذا المشروع.', 'You have no access to this project.');
  return p.data;
}
function checkLock(req, project, date) {
  const m = String(date || '').slice(0, 7);
  if (project.lockedThrough && m && m <= project.lockedThrough) throw fail(403, `فترة ${m} مقفولة (المستخلصات صدرت). اطلب من الإدارة أو مدير المشروع.`, `Period ${m} is locked (certificates issued). Ask management or the PM.`);
}
async function getRec(req, col, id, c) {
  const r = await one('SELECT * FROM records WHERE id=$1 AND company_id=$2 AND col=$3 AND NOT archived', [String(id), req.company.id, col], c);
  if (!r || (r.project_id && !canSeeProject(req.user, r.project_id))) throw fail(404, 'السجل غير موجود.', 'Record not found.');
  return r;
}
async function checkRefs(req, data, pid) {
  // linked items must belong to the same company (and project for BOQ)
  if (data.boqId) { const b = await one("SELECT 1 FROM records WHERE id=$1 AND company_id=$2 AND col='boq' AND project_id=$3", [data.boqId, req.company.id, pid]); if (!b) throw fail(400, 'البند المرتبط غير موجود في هذا المشروع.', 'The linked BOQ item is not in this project.'); }
  if (data.subId) { const s = await one("SELECT 1 FROM records WHERE id=$1 AND company_id=$2 AND col='subs'", [data.subId, req.company.id]); if (!s) throw fail(400, 'المقاول الباطن غير موجود.', 'Subcontractor not found.'); }
  if (data.equipmentId) { const e = await one("SELECT 1 FROM records WHERE id=$1 AND company_id=$2 AND col='equipment' AND project_id=$3", [data.equipmentId, req.company.id, pid]); if (!e) throw fail(400, 'المعدة غير موجودة في هذا المشروع.', 'Equipment not found in this project.'); }
  if (data.assigneeId) { const u = await one('SELECT name, email FROM users WHERE id=$1 AND company_id=$2 AND active', [data.assigneeId, req.company.id]); if (!u) throw fail(400, 'المستخدم غير موجود.', 'User not found.'); data.assigneeName = u.name || u.email; }
  for (const k of ['meetingId', 'docId', 'voId']) if (data[k]) { const r = await one('SELECT 1 FROM records WHERE id=$1 AND company_id=$2 AND project_id=$3', [data[k], req.company.id, pid]); if (!r) throw fail(400, 'السجل المرتبط غير موجود.', 'Linked record not found.'); }
}
// records the system writes by itself (costs from deliveries, invoices from certificates…)
async function autoRecord(req, col, pid, data, c) {
  const id = uid();
  data = { ...data, projectId: pid, auto: true, byName: 'System' };
  await exec('INSERT INTO records(id,company_id,col,project_id,data,created_by) VALUES($1,$2,$3,$4,$5,$6)', [id, req.company.id, col, pid, JSON.stringify(data), 'system'], c);
  await audit({ company_id: req.company.id, user: { id: 'system', name: 'System' }, action: 'create', col, rec_id: id, after: data, ip: ip(req) }, c);
  return id;
}
async function afterWrite(req, col, before, after, pid, recId, c) {
  if (col === 'procurement') {
    const dq = C.num(after.qtyDelivered) - C.num(before && before.qtyDelivered);
    if (dq > 0 && after.status !== 'cancelled') {
      const amount = Math.round(dq * C.num(after.unitPrice) * 100) / 100;
      if (amount) await autoRecord(req, 'costs', pid, { date: C.todayISO(), category: 'material', boqId: after.boqId || null, amount, party: after.supplier || '', ref: after.poNo || '', note: `${after.material || ''} · ${dq} ${after.unit || ''}`, sourceId: recId }, c);
      await autoRecord(req, 'stock', pid, { date: C.todayISO(), material: after.material || '', unit: after.unit || '', qty: dq, move: 'in', boqId: after.boqId || null, ref: after.poNo || '', party: after.supplier || '', note: 'PO', sourceId: recId }, c);
    }
  }
  if (col === 'equiplogs' && !before) {
    const eq = await one("SELECT data FROM records WHERE id=$1 AND company_id=$2", [after.equipmentId, req.company.id], c);
    if (eq && eq.data.ownership === 'rented') {
      const h = C.num(after.hours), amount = Math.round((C.num(eq.data.rateHour) ? h * C.num(eq.data.rateHour) : (h > 0 ? C.num(eq.data.rateDay) : 0)) * 100) / 100;
      if (amount) await autoRecord(req, 'costs', pid, { date: after.date || C.todayISO(), category: 'equipment', amount, party: eq.data.supplier || '', ref: eq.data.code || '', note: `${eq.data.name} · ${h}h`, sourceId: recId }, c);
    }
  }
  if (col === 'tasks' && after.status === 'done' && !(before && before.status === 'done') && !after.doneAt) {
    await c.query('UPDATE records SET data=data || $1::jsonb WHERE id=$2', [JSON.stringify({ doneAt: C.todayISO() }), recId]);
  }
}

// ---------- auth & account ----------
app.post('/api/login', wrap(A.login));
app.post('/api/logout', wrap(async (req, res) => { if (req.user) await audit({ company_id: req.user.company_id, user: req.user, action: 'logout', ip: ip(req) }); await A.destroySession(req, res); res.json({ ok: true }); }));

app.get('/api/me', needUser, (req, res) => {
  const u = req.user, lang = langOf(req), cs = req.company ? req.company.settings || {} : {};
  res.json({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: R.roleLabel(u.role, lang), lang: u.lang || null,
    mustChange: !!u.must_change, totp: !!u.totp, projects: userProjects(u),
    company: req.company ? { id: req.company.id, name: cs.displayName || req.company.name, plan: req.company.plan, maxProjects: req.company.max_projects, maxUsers: req.company.max_users, logo: cs.logo || null, currency: cs.currency || 'QAR' } : null,
    perms: u.role === 'superadmin' ? {} : R.perms(u.role), ai: AI.enabled(), pdf: PDF.available() });
});
app.post('/api/me/lang', needUser, wrap(async (req, res) => {
  const l = req.body.lang === 'en' ? 'en' : 'ar';
  await exec('UPDATE users SET lang=$1 WHERE id=$2', [l, req.user.id]); res.json({ ok: true });
}));
app.post('/api/me/password', needUser, wrap(async (req, res) => {
  const u = req.user;
  if (!(await A.verifyPassword(req.body.current, u.pass))) throw fail(400, 'كلمة المرور الحالية غير صحيحة.', 'Current password is wrong.');
  const p = A.passwordProblem(req.body.next); if (p) throw fail(400, p[0], p[1]);
  if (await A.verifyPassword(req.body.next, u.pass)) throw fail(400, 'اختر كلمة مرور مختلفة عن الحالية.', 'Choose a password different from the current one.');
  await exec('UPDATE users SET pass=$1, must_change=FALSE WHERE id=$2', [await A.hashPassword(req.body.next), u.id]);
  await exec('DELETE FROM sessions WHERE user_id=$1 AND hash<>$2', [u.id, req.sessionHash]); // sign out other devices
  await audit({ company_id: u.company_id, user: u, action: 'password_changed', ip: ip(req) });
  res.json({ ok: true });
}));
app.post('/api/me/totp/setup', needUser, wrap(async (req, res) => {
  const s = A.newTotpSecret();
  await exec('UPDATE users SET totp_pending=$1 WHERE id=$2', [s, req.user.id]);
  const issuer = encodeURIComponent(process.env.APP_NAME || 'Site Ledger');
  res.json({ secret: s, uri: `otpauth://totp/${issuer}:${encodeURIComponent(req.user.email)}?secret=${s}&issuer=${issuer}` });
}));
app.post('/api/me/totp/enable', needUser, wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  if (!u.totp_pending || !A.verifyTotp(u.totp_pending, req.body.code)) throw fail(400, 'الرمز غير صحيح. تأكد من وقت الجوال وحاول مرة أخرى.', 'Wrong code. Check your phone clock and try again.');
  await exec('UPDATE users SET totp=$1, totp_pending=NULL WHERE id=$2', [u.totp_pending, u.id]);
  await audit({ company_id: u.company_id, user: u, action: '2fa_enabled', ip: ip(req) });
  res.json({ ok: true });
}));
app.post('/api/me/totp/disable', needUser, wrap(async (req, res) => {
  if (!(await A.verifyPassword(req.body.password, req.user.pass))) throw fail(400, 'كلمة المرور غير صحيحة.', 'Wrong password.');
  await exec('UPDATE users SET totp=NULL WHERE id=$1', [req.user.id]);
  await audit({ company_id: req.user.company_id, user: req.user, action: '2fa_disabled', ip: ip(req) });
  res.json({ ok: true });
}));
app.post('/api/me/logout-all', needUser, wrap(async (req, res) => { await exec('DELETE FROM sessions WHERE user_id=$1', [req.user.id]); await A.destroySession(req, res); res.json({ ok: true }); }));

// ---------- company profile (letterhead) ----------
app.get('/api/company', ...co, (req, res) => { const s = req.company.settings || {}; res.json({ name: req.company.name, displayName: s.displayName || '', address: s.address || '', currency: s.currency || 'QAR', logo: s.logo || null }); });
app.patch('/api/company', ...co, needPerm('company'), wrap(async (req, res) => {
  const b = req.body, s = { ...(req.company.settings || {}) };
  if (b.displayName !== undefined) s.displayName = String(b.displayName).slice(0, 160);
  if (b.address !== undefined) s.address = String(b.address).slice(0, 300);
  if (b.currency !== undefined) s.currency = String(b.currency).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'QAR';
  if (b.logo !== undefined) {
    if (b.logo === null) delete s.logo;
    else { if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(b.logo)) || String(b.logo).length > 400000) throw fail(400, 'الشعار لازم يكون صورة PNG أو JPG أصغر من 300 كيلو.', 'The logo must be a PNG or JPG under 300 KB.'); s.logo = b.logo; }
  }
  await exec('UPDATE companies SET settings=$1 WHERE id=$2', [JSON.stringify(s), req.company.id]);
  await audit({ company_id: req.company.id, user: req.user, action: 'company_profile', after: { displayName: s.displayName, address: s.address, currency: s.currency, logo: !!s.logo }, ip: ip(req) });
  res.json({ ok: true });
}));

// ---------- records ----------
const rowOut = r => ({ id: r.id, data: { ...r.data, createdAt: r.created_at, updatedAt: r.updated_at, by: r.created_by, v: r.version } });
const colOk = (req, res, next) => R.COLS.includes(req.params.col) ? next() : next(fail(404, 'غير موجود.', 'Not found.'));
const colW = (req, res, next) => R.GENERIC_WRITE.includes(req.params.col) ? next() : next(fail(404, 'غير موجود.', 'Not found.'));

app.get('/api/c/:col', ...co, colOk, wrap(async (req, res) => {
  const col = req.params.col, pid = req.query.projectId;
  if (!R.canRead(req.user.role, col)) return res.json([]);
  let rows;
  if (R.PROJECT_SCOPED.includes(col)) {
    if (!pid || !canSeeProject(req.user, String(pid))) return res.json([]);
    rows = await q('SELECT * FROM records WHERE company_id=$1 AND col=$2 AND project_id=$3 AND NOT archived ORDER BY created_at', [req.company.id, col, String(pid)]);
  } else {
    rows = await q('SELECT * FROM records WHERE company_id=$1 AND col=$2 AND NOT archived ORDER BY created_at', [req.company.id, col]);
    if (col === 'projects') rows = rows.filter(r => canSeeProject(req.user, r.id));
  }
  res.json(rows.map(rowOut));
}));

async function createRecord(req, col, body, c) {
  const u = req.user;
  const data = R.clean(col, body);
  R.checkCreate(u, col, data);
  let pid = null;
  if (R.PROJECT_SCOPED.includes(col)) { pid = String(body.projectId || ''); const p = await checkProject(req, pid, c); data.projectId = pid; if (col === 'entries') checkLock(req, p, data.date); await checkRefs(req, data, pid); }
  if (col === 'subs' && data.projectId) await checkProject(req, data.projectId, c);
  if (col === 'projects') {
    const n = (await one("SELECT COUNT(*)::int n FROM records WHERE company_id=$1 AND col='projects' AND NOT archived", [req.company.id], c)).n;
    if (n >= req.company.max_projects) throw fail(403, `باقة شركتك تسمح بـ ${req.company.max_projects} مشاريع. تواصل معنا لترقية الباقة.`, `Your plan allows ${req.company.max_projects} projects. Contact us to upgrade.`);
  }
  if (col === 'entries') { data.status = 'pending'; if (!data.source) data.source = 'manual'; if (!data.date) data.date = C.todayISO(); }
  if (col === 'docs' && !data.ref) data.ref = await nextDocRef(req.company.id, pid, data.kind || 'other', c);
  data.byName = u.name || u.email;
  const id = uid();
  if (col === 'vos' && !data.ref) data.ref = `${data.kind === 'claim' ? 'CLM' : 'VO'}-${String(await D.nextCounter(req.company.id, `${data.kind || 'vo'}:${pid}`, c)).padStart(3, '0')}`;
  if (col === 'invoices') data.status = invStatus(data);
  if (col === 'tasks' && !data.status) data.status = 'open';
  await exec('INSERT INTO records(id,company_id,col,project_id,data,created_by) VALUES($1,$2,$3,$4,$5,$6)',
    [id, req.company.id, col, col === 'projects' ? id : pid, JSON.stringify(data), u.id], c);
  await audit({ company_id: req.company.id, user: u, action: 'create', col, rec_id: id, after: data, ip: ip(req) }, c);
  if (pid) await afterWrite(req, col, null, data, pid, id, c);
  return id;
}
const invStatus = d => d.status === 'cancelled' ? 'cancelled' : C.num(d.paid) <= 0 ? 'open' : C.num(d.paid) + 0.005 >= C.num(d.amount) ? 'paid' : 'partial';
const DPRE = { letter_in: 'IN', letter_out: 'OUT', drawing: 'DWG', shop: 'SD', submittal: 'MS', rfi: 'RFI', ncr: 'NCR', wir: 'WIR', mir: 'MIR', mom: 'MOM', vo: 'VO', other: 'DOC' };
async function nextDocRef(companyId, pid, kind, c) { const n = await D.nextCounter(companyId, `doc:${pid}:${kind}`, c); return `${DPRE[kind] || 'DOC'}-${String(n).padStart(3, '0')}`; }

app.post('/api/c/:col', ...co, colW, wrap(async (req, res) => {
  const id = await tx(c => createRecord(req, req.params.col, req.body, c));
  res.json({ id });
}));
// many at once (BOQ paste from Excel, AI results)
app.post('/api/c/:col/bulk', ...co, colW, wrap(async (req, res) => {
  const col = req.params.col, items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!['boq', 'entries', 'subs', 'activities', 'costs', 'stock'].includes(col)) throw fail(400, 'غير مدعوم.', 'Not supported.');
  if (!items.length || items.length > 1000) throw fail(400, 'من 1 إلى 1000 سطر في المرة.', 'Send 1 to 1000 rows at a time.');
  const ids = await tx(async c => { const out = []; for (const it of items) out.push(await createRecord(req, col, { ...it, projectId: req.body.projectId || it.projectId }, c)); return out; });
  res.json({ ids });
}));

app.patch('/api/c/:col/:id', ...co, colW, wrap(async (req, res) => {
  const col = req.params.col, u = req.user;
  await tx(async c => {
    const rec = await getRec(req, col, req.params.id, c);
    await c.query('SELECT 1 FROM records WHERE id=$1 FOR UPDATE', [rec.id]);
    const patch = R.clean(col, req.body); delete patch.projectId;
    if (col === 'entries' && 'status' in patch && patch.status !== 'rejected') delete patch.rejectReason;
    if (!Object.keys(patch).length) return;
    R.checkUpdate(u, col, rec, patch);
    if (req.body.v != null && Number(req.body.v) !== rec.version) throw fail(409, 'السجل اتعدّل من شخص آخر. حدّث الصفحة وحاول مرة أخرى.', 'Someone else changed this record. Refresh and try again.', 'conflict');
    if (R.PROJECT_SCOPED.includes(col)) await checkRefs(req, patch, rec.project_id);
    if (col === 'entries') { const p = await checkProject(req, rec.project_id, c); checkLock(req, p, rec.data.date); if (patch.date) checkLock(req, p, patch.date); }
    if (col === 'entries' && 'status' in patch) { patch.approvedBy = u.id; patch.approvedByName = u.name || u.email; patch.approvedAt = new Date().toISOString(); }
    if (col === 'tasks' && patch.assigneeId) await checkRefs(req, patch, rec.project_id);
    if (col === 'invoices') patch.status = invStatus({ ...rec.data, ...patch });
    const before = {}; for (const k of Object.keys(patch)) before[k] = rec.data[k] ?? null;
    await c.query('UPDATE records SET data=data || $1::jsonb, updated_at=now(), version=version+1 WHERE id=$2', [JSON.stringify(patch), rec.id]);
    if (rec.project_id && col !== 'projects') await afterWrite(req, col, rec.data, { ...rec.data, ...patch }, rec.project_id, rec.id, c);
    await audit({ company_id: req.company.id, user: u, action: col === 'entries' && 'status' in patch ? (patch.status === 'approved' ? 'approve' : patch.status === 'rejected' ? 'reject' : 'update') : 'update', col, rec_id: rec.id, before, after: patch, ip: ip(req) }, c);
  });
  res.json({ ok: true });
}));
// approve / reject many pending entries at once
app.post('/api/entries/decide', ...co, needPerm('approve'), wrap(async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.slice(0, 500).map(String) : [];
  const status = req.body.status === 'rejected' ? 'rejected' : 'approved';
  let done = 0; const skipped = [];
  await tx(async c => {
    for (const id of ids) {
      let rec; try { rec = await getRec(req, 'entries', id, c); } catch (e) { skipped.push(id); continue; }
      try {
        R.checkUpdate(req.user, 'entries', rec, { status });
        checkLock(req, await checkProject(req, rec.project_id, c), rec.data.date);
      } catch (e) { skipped.push(id); continue; }
      const patch = { status, approvedBy: req.user.id, approvedByName: req.user.name || req.user.email, approvedAt: new Date().toISOString() };
      if (status === 'rejected' && req.body.reason) patch.rejectReason = String(req.body.reason).slice(0, 500);
      await c.query('UPDATE records SET data=data || $1::jsonb, updated_at=now(), version=version+1 WHERE id=$2', [JSON.stringify(patch), rec.id]);
      await audit({ company_id: req.company.id, user: req.user, action: status === 'approved' ? 'approve' : 'reject', col: 'entries', rec_id: rec.id, before: { status: rec.data.status }, after: patch, ip: ip(req) }, c);
      done++;
    }
  });
  res.json({ done, skipped: skipped.length });
}));

app.delete('/api/c/:col/:id', ...co, colW, wrap(async (req, res) => {
  const col = req.params.col, u = req.user;
  const rec = await getRec(req, col, req.params.id);
  R.checkArchive(u, col, rec);
  if (col === 'entries') checkLock(req, await checkProject(req, rec.project_id), rec.data.date);
  await exec('UPDATE records SET archived=TRUE, updated_at=now() WHERE id=$1', [rec.id]);
  await audit({ company_id: req.company.id, user: u, action: 'archive', col, rec_id: rec.id, before: rec.data, ip: ip(req) });
  res.json({ ok: true });
}));

// ---------- files & archive ----------
const ALLOWED = /\.(pdf|dwg|dxf|rvt|ifc|nwd|jpg|jpeg|png|webp|heic|gif|tif|tiff|xlsx|xls|xlsm|csv|docx|doc|pptx|ppt|xer|xml|mpp|pp|zip|rar|7z|txt|msg|eml)$/i;
const fileName = f => Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/[\u0000-\u001f\\/]/g, '_').slice(0, 200);
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const d = path.join(DATA, 'uploads', req.company.id); fs.mkdirSync(d, { recursive: true }); cb(null, d); },
    filename: (req, file, cb) => cb(null, uid(18))
  }),
  limits: { fileSize: (parseInt(process.env.MAX_UPLOAD_MB || '50', 10)) * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED.test(fileName(file)))
});
const fileOut = f => ({ id: f.id, data: { name: f.name, size: f.size, mime: f.mime, category: f.category, refCol: f.ref_col, refId: f.ref_id, note: f.note, byName: f.uploaded_by_name, by: f.uploaded_by, createdAt: f.created_at, projectId: f.project_id, url: '/api/files/' + f.id } });

app.get('/api/files', ...co, wrap(async (req, res) => {
  const pid = String(req.query.projectId || '');
  if (!pid || !canSeeProject(req.user, pid)) return res.json([]);
  res.json((await q('SELECT * FROM files WHERE company_id=$1 AND project_id=$2 AND NOT archived ORDER BY created_at DESC', [req.company.id, pid])).map(fileOut));
}));
app.post('/api/files', ...co, (req, res, next) => {
  if (!R.perms(req.user.role).files) return next(fail(403, 'صلاحيتك اطلاع فقط.', 'Your access is view-only.'));
  upload.array('file', 10)(req, res, err => {
    const files = req.files || [];
    const cleanup = () => files.forEach(f => fs.unlink(f.path, () => {}));
    if (err) { cleanup(); return next(fail(400, err.code === 'LIMIT_FILE_SIZE' ? `حجم الملف أكبر من ${process.env.MAX_UPLOAD_MB || 50} ميجا.` : 'تعذّر رفع الملف.', err.code === 'LIMIT_FILE_SIZE' ? `File is larger than ${process.env.MAX_UPLOAD_MB || 50} MB.` : 'Upload failed.')); }
    (async () => {
      if (!files.length) throw fail(400, 'نوع الملف غير مسموح أو لم يتم اختيار ملف.', 'File type not allowed, or no file chosen.');
      const pid = String(req.body.projectId || '');
      await checkProject(req, pid);
      const refCol = ['docs', 'entries', 'procurement', 'ipcs'].includes(req.body.refCol) ? req.body.refCol : null;
      const refId = refCol && /^[\w-]{1,40}$/.test(req.body.refId || '') ? req.body.refId : null;
      if (refCol && refId) await getRec(req, refCol, refId);
      const ids = [];
      for (const f of files) {
        const name = fileName(f);
        const sha = await new Promise((ok, ko) => { const h = crypto.createHash('sha256'); fs.createReadStream(f.path).on('data', d => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', ko); });
        const id = uid(), inDb = D.filesInDb();
        await exec(`INSERT INTO files(id,company_id,project_id,name,stored,mime,size,sha256,category,ref_col,ref_id,note,uploaded_by,uploaded_by_name)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [id, req.company.id, pid, name, inDb ? 'db' : f.filename, String(f.mimetype).slice(0, 100), f.size, sha,
          String(req.body.category || 'other').slice(0, 60), refCol, refId, String(req.body.note || '').slice(0, 500), req.user.id, req.user.name || req.user.email]);
        if (inDb) { await exec('INSERT INTO file_blobs(file_id,data) VALUES($1,$2)', [id, await fs.promises.readFile(f.path)]); fs.unlink(f.path, () => {}); }
        await audit({ company_id: req.company.id, user: req.user, action: 'file_upload', col: 'files', rec_id: id, after: { name, size: f.size, category: req.body.category }, ip: ip(req) });
        ids.push(id);
      }
      res.json({ ids });
    })().catch(e => { cleanup(); next(e); });
  });
});
app.get('/api/files/:id', ...co, wrap(async (req, res) => {
  const f = await one('SELECT * FROM files WHERE id=$1 AND company_id=$2', [req.params.id, req.company.id]);
  if (!f || (f.project_id && !canSeeProject(req.user, f.project_id))) throw fail(404, 'الملف غير موجود.', 'File not found.');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, no-store');
  if (f.stored === 'db') {
    const b = await one('SELECT data FROM file_blobs WHERE file_id=$1', [f.id]);
    if (!b) throw fail(404, 'الملف غير موجود على الخادم.', 'File is missing on the server.');
    return res.end(b.data);
  }
  const p = path.join(DATA, 'uploads', req.company.id, f.stored);
  if (!fs.existsSync(p)) throw fail(404, 'الملف غير موجود على الخادم.', 'File is missing on the server.');
  res.sendFile(p);
}));
app.delete('/api/files/:id', ...co, needPerm('archiveFiles'), wrap(async (req, res) => {
  const f = await one('SELECT * FROM files WHERE id=$1 AND company_id=$2', [req.params.id, req.company.id]);
  if (!f || (f.project_id && !canSeeProject(req.user, f.project_id))) throw fail(404, 'الملف غير موجود.', 'File not found.');
  await exec('UPDATE files SET archived=TRUE WHERE id=$1', [f.id]);
  await audit({ company_id: req.company.id, user: req.user, action: 'file_archive', col: 'files', rec_id: f.id, before: { name: f.name }, ip: ip(req) });
  res.json({ ok: true });
}));

// ---------- AI extraction ----------
const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fieldSize: 200 * 1024 } });
const imgOf = req => req.file && /^image\/(jpeg|png|gif|webp)$/.test(req.file.mimetype) ? { buf: req.file.buffer, mime: req.file.mimetype } : null;
app.post('/api/ai/entries', ...co, memUpload.single('image'), wrap(async (req, res) => {
  if (!R.perms(req.user.role).write) throw fail(403, 'صلاحيتك اطلاع فقط.', 'Your access is view-only.');
  const pid = String(req.body.projectId || ''); await checkProject(req, pid);
  if (!String(req.body.text || '').trim() && !req.file) throw fail(400, 'الصق الرسالة الأول.', 'Paste the message first.');
  const boq = await recs(req.company.id, 'boq', pid);
  const subs = (await recs(req.company.id, 'subs')).filter(s => !s.projectId || s.projectId === pid);
  res.json({ entries: await AI.parseEntries({ text: req.body.text, image: imgOf(req), boq, subs, today: C.todayISO(), companyId: req.company.id }) });
}));
app.post('/api/ai/doc', ...co, memUpload.single('image'), wrap(async (req, res) => {
  if (!R.perms(req.user.role).docs) throw fail(403, 'صلاحيتك لا تسمح بتسجيل المستندات.', 'Your role cannot register documents.');
  const pid = String(req.body.projectId || ''); const project = await checkProject(req, pid);
  if (!String(req.body.text || '').trim() && !req.file) throw fail(400, 'الصق النص أو ارفع صورة الأول.', 'Paste the text or upload an image first.');
  const boq = await recs(req.company.id, 'boq', pid);
  res.json({ doc: await AI.parseDoc({ text: req.body.text, image: imgOf(req), project, boq, today: C.todayISO(), companyId: req.company.id, kinds: R.DOC_KINDS, statuses: R.DOC_STATUS }) });
}));

// ---------- schedule import (Primavera P6 .xer) ----------
const XER = require('./lib/xer');
const xerUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 1 } });
app.post('/api/schedule/import', ...co, needPerm('schedule'), xerUpload.single('file'), wrap(async (req, res) => {
  const pid = String(req.body.projectId || ''); await checkProject(req, pid);
  if (!req.file) throw fail(400, 'اختر ملف XER.', 'Choose an XER file.');
  let parsed;
  try { parsed = XER.readXer(req.file.buffer.toString('utf8')); }
  catch (e) { throw fail(400, 'الملف مش XER صالح من Primavera.', 'This is not a valid Primavera XER file.'); }
  const replace = req.body.mode !== 'merge';
  const n = await tx(async c => {
    const existing = await q("SELECT id, data FROM records WHERE company_id=$1 AND col='activities' AND project_id=$2 AND NOT archived", [req.company.id, pid], c);
    const byCode = Object.fromEntries(existing.map(r => [r.data.code, r]));
    if (replace) for (const r of existing) await c.query('UPDATE records SET archived=TRUE, updated_at=now() WHERE id=$1', [r.id]);
    let count = 0;
    for (const a of parsed.activities) {
      const data = R.clean('activities', a);
      const old = !replace && byCode[a.code];
      if (old) { delete data.blStart; delete data.blFinish; await c.query('UPDATE records SET data=data || $1::jsonb, updated_at=now(), version=version+1 WHERE id=$2', [JSON.stringify(data), old.id]); }
      else await exec('INSERT INTO records(id,company_id,col,project_id,data,created_by) VALUES($1,$2,$3,$4,$5,$6)', [uid(), req.company.id, 'activities', pid, JSON.stringify({ ...data, projectId: pid, byName: req.user.name || req.user.email }), req.user.id], c);
      count++;
    }
    await audit({ company_id: req.company.id, user: req.user, action: 'schedule_import', col: 'activities', rec_id: pid, after: { file: req.file.originalname, activities: count, mode: replace ? 'replace' : 'merge' }, ip: ip(req) }, c);
    return count;
  });
  res.json({ count: n, dataDate: parsed.project.dataDate });
}));
// company people, for assigning tasks
app.get('/api/people', ...co, wrap(async (req, res) => res.json(await q('SELECT id, COALESCE(NULLIF(name,\'\'), email) AS name, role FROM users WHERE company_id=$1 AND active ORDER BY name', [req.company.id]))));

// ---------- IPC (subcontractor interim payment certificates) ----------
const monthOk = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
function cleanDeductions(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 30).map(x => ({ desc: String((x && x.desc) || '').slice(0, 200), amount: Math.round(C.num(x && x.amount) * 100) / 100 })).filter(x => x.desc || x.amount);
}
// subId 'owner' = the main-contract certificate to the client
async function ipcContext(req, pid, subId, month) {
  const b = await projectBundle(req.company.id, pid);
  const owner = subId === 'owner';
  const sub = owner ? { id: 'owner', name: b.project.client || (langOf(req) === 'en' ? 'Client' : 'المالك') } : b.subs.find(s => s.id === subId);
  if (!sub) throw fail(404, 'المقاول الباطن غير موجود.', 'Subcontractor not found.');
  const prevIpc = b.ipcs.filter(x => x.subId === subId && x.status === 'certified' && x.month < month).sort((a, c) => a.month < c.month ? 1 : -1)[0] || null;
  return { b, sub, prevIpc, party: owner ? 'owner' : 'sub' };
}
const companyHead = req => { const s = req.company.settings || {}; return { name: s.displayName || req.company.name, address: s.address || '', logo: s.logo || null }; };

app.get('/api/ipc/preview', ...co, wrap(async (req, res) => {
  const { projectId, subId, month } = req.query;
  await checkProject(req, projectId);
  if (!monthOk(month)) throw fail(400, 'اختر الشهر.', 'Choose the month.');
  const { b, sub, prevIpc, party } = await ipcContext(req, String(projectId), String(subId), month);
  const draft = b.ipcs.find(x => x.subId === sub.id && x.month === month);
  const calc = draft && draft.status === 'certified' ? draft.snapshot : C.ipc({ project: b.project, sub, boq: b.boq, entries: b.entries, month, prevIpc, deductions: draft ? draft.deductions : [], party });
  const pending = b.entries.filter(e => e.status === 'pending' && e.type === 'qty' && C.monthOf(e.date) <= month && b.boq.some(x => x.id === e.boqId && (party === 'owner' || x.subId === sub.id))).length;
  res.json({ calc, ipc: draft || null, prev: prevIpc ? { id: prevIpc.id, no: prevIpc.no, month: prevIpc.month } : null, pending,
    later: b.ipcs.some(x => x.subId === sub.id && x.status === 'certified' && x.month > month),
    openEarlier: b.ipcs.filter(x => x.subId === sub.id && x.status === 'draft' && x.month < month).map(x => ({ no: x.no, month: x.month })) });
}));
app.post('/api/ipc', ...co, needPerm('ipc'), wrap(async (req, res) => {
  const { projectId, subId, month } = req.body;
  if (!monthOk(month)) throw fail(400, 'اختر الشهر.', 'Choose the month.');
  const id = await tx(async c => {
    await checkProject(req, projectId, c);
    const sub = subId === 'owner' ? { id: 'owner' } : await one("SELECT * FROM records WHERE id=$1 AND company_id=$2 AND col='subs' AND NOT archived", [String(subId), req.company.id], c);
    if (!sub) throw fail(404, 'المقاول الباطن غير موجود.', 'Subcontractor not found.');
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`ipc:${projectId}:${subId}`]);
    const exists = await one("SELECT 1 FROM records WHERE company_id=$1 AND col='ipcs' AND project_id=$2 AND NOT archived AND data->>'subId'=$3 AND data->>'month'=$4", [req.company.id, projectId, subId, month], c);
    if (exists) throw fail(400, 'فيه مستخلص لنفس المقاول والشهر بالفعل.', 'An IPC for this subcontractor and month already exists.');
    const later = await one("SELECT 1 FROM records WHERE company_id=$1 AND col='ipcs' AND project_id=$2 AND NOT archived AND data->>'subId'=$3 AND data->>'status'='certified' AND data->>'month'>$4", [req.company.id, projectId, subId, month], c);
    if (later) throw fail(400, 'فيه مستخلص معتمد لشهر لاحق. لا يمكن إصدار مستخلص لشهر سابق له.', 'A later month is already certified. You cannot issue an earlier one.');
    const no = await D.nextCounter(req.company.id, `ipc:${projectId}:${subId}`, c);
    const data = { projectId, subId, party: subId === 'owner' ? 'owner' : 'sub', month, no, status: 'draft', deductions: cleanDeductions(req.body.deductions), note: String(req.body.note || '').slice(0, 1000), byName: req.user.name || req.user.email };
    const nid = uid();
    await exec("INSERT INTO records(id,company_id,col,project_id,data,created_by) VALUES($1,$2,'ipcs',$3,$4,$5)", [nid, req.company.id, projectId, JSON.stringify(data), req.user.id], c);
    await audit({ company_id: req.company.id, user: req.user, action: 'ipc_created', col: 'ipcs', rec_id: nid, after: data, ip: ip(req) }, c);
    return nid;
  });
  res.json({ id });
}));
app.patch('/api/ipc/:id', ...co, needPerm('ipc'), wrap(async (req, res) => {
  const r = await getRec(req, 'ipcs', req.params.id);
  if (r.data.status !== 'draft') throw fail(400, 'المستخلص المعتمد لا يُعدَّل.', 'A certified IPC cannot be edited.');
  const patch = {};
  if (req.body.deductions !== undefined) patch.deductions = cleanDeductions(req.body.deductions);
  if (req.body.note !== undefined) patch.note = String(req.body.note).slice(0, 1000);
  await exec('UPDATE records SET data=data || $1::jsonb, updated_at=now(), version=version+1 WHERE id=$2', [JSON.stringify(patch), r.id]);
  await audit({ company_id: req.company.id, user: req.user, action: 'update', col: 'ipcs', rec_id: r.id, before: { deductions: r.data.deductions, note: r.data.note }, after: patch, ip: ip(req) });
  res.json({ ok: true });
}));
app.post('/api/ipc/:id/certify', ...co, needPerm('certifyIpc'), wrap(async (req, res) => {
  await tx(async c => {
    const r = await getRec(req, 'ipcs', req.params.id, c);
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`ipc:${r.project_id}:${r.data.subId}`]);
    if (r.data.status !== 'draft') throw fail(400, 'المستخلص معتمد بالفعل.', 'This IPC is already certified.');
    if (r.created_by === req.user.id && req.user.role !== 'admin') throw fail(403, 'لا يمكنك اعتماد مستخلص أعددته بنفسك.', 'You cannot certify an IPC you prepared yourself.');
    const { b, sub, prevIpc, party } = await ipcContext(req, r.project_id, r.data.subId, r.data.month);
    if (b.ipcs.some(x => x.subId === sub.id && x.status === 'certified' && x.month > r.data.month)) throw fail(400, 'فيه مستخلص معتمد لشهر لاحق.', 'A later month is already certified.');
    const snapshot = C.ipc({ project: b.project, sub, boq: b.boq, entries: b.entries, month: r.data.month, prevIpc, deductions: r.data.deductions, party });
    snapshot.sub = { id: sub.id, name: sub.name }; snapshot.prevIpcId = prevIpc ? prevIpc.id : null;
    const patch = { status: 'certified', snapshot, certifiedBy: req.user.id, certifiedByName: req.user.name || req.user.email, certifiedAt: new Date().toISOString(), netDue: snapshot.totals.netDue, grossCum: snapshot.totals.grossCum };
    await c.query('UPDATE records SET data=data || $1::jsonb, updated_at=now(), version=version+1 WHERE id=$2', [JSON.stringify(patch), r.id]);
    await audit({ company_id: req.company.id, user: req.user, action: 'ipc_certified', col: 'ipcs', rec_id: r.id, after: { no: r.data.no, month: r.data.month, netDue: snapshot.totals.netDue }, ip: ip(req) }, c);
    // follow-up records: receivable from the client, or payable + cost for a subcontractor
    const today = C.todayISO(), terms = C.num(b.project.paymentTermsDays) || 30;
    const due = new Date(Date.parse(today) + terms * 864e5).toISOString().slice(0, 10);
    const no = String(r.data.no).padStart(3, '0');
    if (snapshot.totals.netDue > 0) await autoRecord(req, 'invoices', r.project_id, { direction: party === 'owner' ? 'in' : 'out', number: `IPC-${party === 'owner' ? 'O' : 'S'}-${no}`, party: sub.name,
      partyType: party === 'owner' ? 'client' : 'sub', subId: party === 'owner' ? null : sub.id, date: today, due, amount: snapshot.totals.netDue, paid: 0, status: 'open', note: r.data.month, ipcId: r.id }, c);
    if (party === 'sub') for (const row of snapshot.rows) if (row.curValue) await autoRecord(req, 'costs', r.project_id, { date: today, category: 'subcontract', boqId: row.boqId, amount: row.curValue, party: sub.name, ref: `IPC-S-${no}`, note: r.data.month, ipcId: r.id }, c);
  });
  res.json({ ok: true });
}));
app.delete('/api/ipc/:id', ...co, needPerm('ipc'), wrap(async (req, res) => {
  const r = await getRec(req, 'ipcs', req.params.id);
  if (r.data.status !== 'draft') throw fail(400, 'المستخلص المعتمد لا يُحذف.', 'A certified IPC cannot be removed.');
  await exec('UPDATE records SET archived=TRUE, updated_at=now() WHERE id=$1', [r.id]);
  await audit({ company_id: req.company.id, user: req.user, action: 'archive', col: 'ipcs', rec_id: r.id, before: r.data, ip: ip(req) });
  res.json({ ok: true });
}));

// ---------- reports (PDF / Excel) ----------
async function sendReport(req, res, model, base) {
  const fmt = req.query.format === 'xlsx' ? 'xlsx' : 'pdf';
  const safe = base.replace(/[^\w؀-ۿ.-]+/g, '_');
  if (fmt === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safe + '.xlsx')}`);
    return res.end(await REP.toXLSX(model));
  }
  const html = REP.toHTML(model);
  if (!PDF.available() || req.query.format === 'html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:");
    return res.end(html);
  }
  let pdf;
  try { pdf = await PDF.htmlToPdf(html, { landscape: model.landscape }); }
  catch (e) {
    console.error('[pdf] falling back to HTML:', e.message);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:");
    return res.end(html);
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safe + '.pdf')}`);
  res.end(pdf);
}
app.get('/api/ipc/:id/export', ...co, wrap(async (req, res) => {
  const r = await getRec(req, 'ipcs', req.params.id);
  const lang = req.query.lang === 'en' ? 'en' : req.query.lang === 'ar' ? 'ar' : langOf(req);
  const { b, sub, prevIpc, party } = await ipcContext(req, r.project_id, r.data.subId, r.data.month);
  const calc = r.data.status === 'certified' ? r.data.snapshot : C.ipc({ project: b.project, sub, boq: b.boq, entries: b.entries, month: r.data.month, prevIpc, deductions: r.data.deductions, party });
  const model = REP.ipcModel({ project: b.project, sub, company: companyHead(req), party }, r.data, calc, lang);
  await audit({ company_id: req.company.id, user: req.user, action: 'report', col: 'ipcs', rec_id: r.id, after: { format: req.query.format || 'pdf' }, ip: ip(req) });
  await sendReport(req, res, model, `IPC-${String(r.data.no).padStart(3, '0')}_${sub.name}_${r.data.month}`);
}));
app.get('/api/reports/:kind', ...co, wrap(async (req, res) => {
  const kind = req.params.kind, pid = String(req.query.projectId || '');
  await checkProject(req, pid);
  const lang = req.query.lang === 'en' ? 'en' : req.query.lang === 'ar' ? 'ar' : langOf(req);
  const b = await projectBundle(req.company.id, pid);
  const ctx = { ...b, company: companyHead(req) };
  let model, base;
  if (kind === 'daily') { const d = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : C.todayISO(); model = REP.dailyModel(ctx, d, lang); base = `Daily_Report_${d}`; }
  else if (kind === 'monthly') { const m = monthOk(req.query.month) ? req.query.month : C.monthOf(C.todayISO()); model = REP.monthlyModel(ctx, m, lang); base = `Monthly_Report_${m}`; }
  else if (kind === 'delays') { model = REP.delaysModel(ctx, lang); base = `Delay_Register_${C.todayISO()}`; }
  else if (kind === 'docs') { model = REP.docsModel(ctx, lang); base = `Document_Register_${C.todayISO()}`; }
  else if (kind === 'boq') { model = REP.boqModel(ctx, lang); base = `BOQ_Progress_${C.todayISO()}`; }
  else if (kind === 'procurement') { model = REP.procModel(ctx, lang); base = `Procurement_Register_${C.todayISO()}`; }
  else if (kind === 'vos') { model = REP.vosModel(ctx, lang); base = `Variations_Claims_${C.todayISO()}`; }
  else if (kind === 'cost') { if (!R.canRead(req.user.role, 'costs')) throw fail(403, 'غير مسموح.', 'Not allowed.'); model = REP.costModel(ctx, lang); base = `Cost_Report_${C.todayISO()}`; }
  else if (kind === 'cashflow') { if (!R.canRead(req.user.role, 'invoices')) throw fail(403, 'غير مسموح.', 'Not allowed.'); model = REP.cashModel(ctx, lang); base = `Cash_Flow_${C.todayISO()}`; }
  else if (kind === 'schedule') { model = REP.scheduleModel(ctx, lang); base = `Schedule_${C.todayISO()}`; }
  else if (kind === 'stock') { model = REP.stockModel(ctx, lang); base = `Stock_${C.todayISO()}`; }
  else if (kind === 'tasks') { model = REP.tasksModel(ctx, lang); base = `Tasks_${C.todayISO()}`; }
  else throw fail(404, 'تقرير غير معروف.', 'Unknown report.');
  await audit({ company_id: req.company.id, user: req.user, action: 'report', col: 'projects', rec_id: pid, after: { kind, format: req.query.format || 'pdf' }, ip: ip(req) });
  await sendReport(req, res, model, `${(b.project.code || b.project.name || 'Project')}_${base}`);
}));

// ---------- users of a company (company admin) ----------
const userOut = (u, lang) => ({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: R.roleLabel(u.role, lang), active: u.active, totp: !!u.totp, mustChange: u.must_change, lastLogin: u.last_login, projects: userProjects(u) });
const validEmail = em => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em) && em.length <= 200;
async function projectIdsOk(req, list) {
  if (!Array.isArray(list) || !list.length) return null;
  const ids = [...new Set(list.map(String))].slice(0, 200);
  const n = (await one("SELECT COUNT(*)::int n FROM records WHERE company_id=$1 AND col='projects' AND id = ANY($2)", [req.company.id, ids])).n;
  if (n !== ids.length) throw fail(400, 'مشروع غير صحيح في القائمة.', 'Invalid project in the list.');
  return ids;
}
app.get('/api/roles', needCompany, (req, res) => { const lang = langOf(req); res.json(Object.keys(R.ROLES).map(k => ({ key: k, label: R.roleLabel(k, lang), perms: R.perms(k) }))); });
app.get('/api/users', ...co, needPerm('manageUsers'), wrap(async (req, res) => { const lang = langOf(req); res.json((await q('SELECT * FROM users WHERE company_id=$1 ORDER BY created_at', [req.company.id])).map(u => userOut(u, lang))); }));
app.post('/api/users', ...co, needPerm('manageUsers'), wrap(async (req, res) => {
  const { name, role } = req.body;
  if (!R.ROLES[role]) throw fail(400, 'اختر دوراً صحيحاً.', 'Choose a valid role.');
  const em = String(req.body.email || '').trim().toLowerCase();
  if (!validEmail(em)) throw fail(400, 'البريد غير صحيح.', 'Invalid email.');
  if (await one('SELECT 1 FROM users WHERE lower(email)=$1', [em])) throw fail(400, 'هذا البريد مسجّل بالفعل.', 'This email is already registered.');
  const n = (await one('SELECT COUNT(*)::int n FROM users WHERE company_id=$1 AND active', [req.company.id])).n;
  if (n >= req.company.max_users) throw fail(403, `باقة شركتك تسمح بـ ${req.company.max_users} مستخدم.`, `Your plan allows ${req.company.max_users} users.`);
  const temp = A.tempPassword(), id = uid();
  const projects = await projectIdsOk(req, req.body.projects);
  await exec('INSERT INTO users(id,company_id,email,name,role,pass,must_change,project_ids) VALUES($1,$2,$3,$4,$5,$6,TRUE,$7)',
    [id, req.company.id, em, String(name || '').slice(0, 80), role, await A.hashPassword(temp), projects ? JSON.stringify(projects) : null]);
  await audit({ company_id: req.company.id, user: req.user, action: 'user_created', col: 'users', rec_id: id, after: { email: em, role }, ip: ip(req) });
  res.json({ id, tempPassword: temp });
}));
app.patch('/api/users/:id', ...co, needPerm('manageUsers'), wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id=$1 AND company_id=$2', [req.params.id, req.company.id]);
  if (!u) throw fail(404, 'المستخدم غير موجود.', 'User not found.');
  const b = req.body, out = {};
  if (u.id === req.user.id && ((b.role && b.role !== 'admin') || b.active === false)) throw fail(400, 'لا يمكنك إيقاف حسابك أو تغيير دورك بنفسك.', 'You cannot disable your own account or change your own role.');
  let temp;
  await tx(async c => {
    if (b.role !== undefined) { if (!R.ROLES[b.role]) throw fail(400, 'دور غير صحيح.', 'Invalid role.'); await exec('UPDATE users SET role=$1 WHERE id=$2', [b.role, u.id], c); out.role = b.role; }
    if (b.name !== undefined) await exec('UPDATE users SET name=$1 WHERE id=$2', [String(b.name).slice(0, 80), u.id], c);
    if (b.active !== undefined) {
      if (b.active && !u.active) { const n = (await one('SELECT COUNT(*)::int n FROM users WHERE company_id=$1 AND active', [req.company.id], c)).n; if (n >= req.company.max_users) throw fail(403, `باقة شركتك تسمح بـ ${req.company.max_users} مستخدم.`, `Your plan allows ${req.company.max_users} users.`); }
      await exec('UPDATE users SET active=$1 WHERE id=$2', [!!b.active, u.id], c); if (!b.active) await exec('DELETE FROM sessions WHERE user_id=$1', [u.id], c); out.active = !!b.active;
    }
    if (b.projects !== undefined) { const p = await projectIdsOk(req, b.projects); await exec('UPDATE users SET project_ids=$1 WHERE id=$2', [p ? JSON.stringify(p) : null, u.id], c); out.projects = p; }
    if (b.reset2fa) await exec('UPDATE users SET totp=NULL WHERE id=$1', [u.id], c);
    if (b.resetPassword) { temp = A.tempPassword(); await exec('UPDATE users SET pass=$1, must_change=TRUE, failed=0, locked_until=0 WHERE id=$2', [await A.hashPassword(temp), u.id], c); await exec('DELETE FROM sessions WHERE user_id=$1', [u.id], c); }
    await audit({ company_id: req.company.id, user: req.user, action: 'user_updated', col: 'users', rec_id: u.id, after: { ...out, resetPassword: !!b.resetPassword, reset2fa: !!b.reset2fa }, ip: ip(req) }, c);
  });
  res.json({ ok: true, tempPassword: temp });
}));

// ---------- audit trail & export ----------
app.get('/api/audit', ...co, needPerm('audit'), wrap(async (req, res) => {
  const lim = Math.min(500, Math.max(1, parseInt(req.query.limit || '200', 10) || 200));
  const before = parseInt(req.query.before || '0', 10) || null;
  res.json(await q(`SELECT id,user_name,action,col,rec_id,before,after,at FROM audit WHERE company_id=$1 ${before ? 'AND id<$3' : ''} ORDER BY id DESC LIMIT $2`,
    before ? [req.company.id, lim, before] : [req.company.id, lim]));
}));
app.get('/api/export', ...co, needPerm('export'), wrap(async (req, res) => {
  const out = { company: req.company.name, exportedAt: new Date().toISOString(), records: {}, files: [] };
  for (const r of await q('SELECT * FROM records WHERE company_id=$1 ORDER BY created_at', [req.company.id])) (out.records[r.col] = out.records[r.col] || []).push({ id: r.id, archived: r.archived, ...rowOut(r).data });
  out.files = await q('SELECT id,project_id,name,size,sha256,category,ref_col,ref_id,note,uploaded_by_name,created_at,archived FROM files WHERE company_id=$1', [req.company.id]);
  await audit({ company_id: req.company.id, user: req.user, action: 'export', ip: ip(req) });
  res.setHeader('Content-Disposition', `attachment; filename="SiteLedger_Export_${C.todayISO()}.json"`);
  res.json(out);
}));

// ---------- Telegram linking ----------
app.get('/api/tg/info', ...co, wrap(async (req, res) => {
  const pid = String(req.query.projectId || '');
  const links = pid && canSeeProject(req.user, pid) ? await q('SELECT title, at FROM tg_links WHERE company_id=$1 AND project_id=$2', [req.company.id, pid]) : [];
  res.json({ enabled: TG.enabled(), bot: TG.botName(), links });
}));
app.post('/api/tg/code', ...co, needPerm('manageProjects'), wrap(async (req, res) => {
  await checkProject(req, req.body.projectId);
  const code = 'SL-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  await kv.set('tg:code:' + code, { company_id: req.company.id, project_id: String(req.body.projectId), by: req.user.name || req.user.email }, 24 * 3600e3);
  res.json({ code });
}));

// ---------- platform owner (super admin) ----------
app.get('/api/sa/companies', needSuper, wrap(async (req, res) => {
  res.json(await q(`SELECT c.id, c.name, c.plan, c.max_projects, c.max_users, c.active, c.created_at,
    (SELECT COUNT(*)::int FROM users u WHERE u.company_id=c.id AND u.active) users,
    (SELECT COUNT(*)::int FROM records r WHERE r.company_id=c.id AND r.col='projects' AND NOT r.archived) projects,
    (SELECT COUNT(*)::int FROM records r WHERE r.company_id=c.id AND r.col='entries') entries,
    (SELECT COUNT(*)::int FROM files f WHERE f.company_id=c.id) files_n,
    (SELECT COALESCE(SUM(size),0)::bigint FROM files f WHERE f.company_id=c.id) files_size,
    (SELECT MAX(last_login) FROM users u WHERE u.company_id=c.id) last_login,
    (SELECT COALESCE(json_agg(email),'[]') FROM users u WHERE u.company_id=c.id AND u.role='admin') admins
    FROM companies c ORDER BY c.created_at DESC`));
}));
app.post('/api/sa/companies', needSuper, wrap(async (req, res) => {
  const b = req.body, name = String(b.name || '').trim();
  const em = String(b.adminEmail || '').trim().toLowerCase();
  if (!name) throw fail(400, 'اكتب اسم الشركة.', 'Enter the company name.');
  if (!validEmail(em)) throw fail(400, 'بريد مدير الشركة غير صحيح.', 'Invalid admin email.');
  if (await one('SELECT 1 FROM users WHERE lower(email)=$1', [em])) throw fail(400, 'هذا البريد مسجّل بالفعل.', 'This email is already registered.');
  const cid = uid(), aid = uid(), temp = A.tempPassword(), hash = await A.hashPassword(temp);
  const lim = (v, d) => Math.max(1, Math.min(1000, parseInt(v, 10) || d));
  await tx(async c => {
    await exec('INSERT INTO companies(id,name,plan,max_projects,max_users) VALUES($1,$2,$3,$4,$5)', [cid, name.slice(0, 160), String(b.plan || 'pilot').slice(0, 20), lim(b.maxProjects, 3), lim(b.maxUsers, 25)], c);
    await exec("INSERT INTO users(id,company_id,email,name,role,pass,must_change) VALUES($1,$2,$3,$4,'admin',$5,TRUE)", [aid, cid, em, String(b.adminName || '').slice(0, 80) || (langOf(req) === 'en' ? 'Administrator' : 'مدير النظام'), hash], c);
    await audit({ company_id: cid, user: req.user, action: 'company_created', after: { name, admin: em }, ip: ip(req) }, c);
  });
  res.json({ id: cid, adminEmail: em, tempPassword: temp });
}));
app.patch('/api/sa/companies/:id', needSuper, wrap(async (req, res) => {
  const c0 = await one('SELECT * FROM companies WHERE id=$1', [req.params.id]);
  if (!c0) throw fail(404, 'غير موجود.', 'Not found.');
  const b = req.body, lim = v => Math.max(1, Math.min(1000, parseInt(v, 10) || 1));
  if (b.active !== undefined) { await exec('UPDATE companies SET active=$1 WHERE id=$2', [!!b.active, c0.id]); if (!b.active) await exec('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id=$1)', [c0.id]); }
  if (b.plan !== undefined) await exec('UPDATE companies SET plan=$1 WHERE id=$2', [String(b.plan).slice(0, 20), c0.id]);
  if (b.maxProjects !== undefined) await exec('UPDATE companies SET max_projects=$1 WHERE id=$2', [lim(b.maxProjects), c0.id]);
  if (b.maxUsers !== undefined) await exec('UPDATE companies SET max_users=$1 WHERE id=$2', [lim(b.maxUsers), c0.id]);
  if (b.name !== undefined && String(b.name).trim()) await exec('UPDATE companies SET name=$1 WHERE id=$2', [String(b.name).trim().slice(0, 160), c0.id]);
  await audit({ company_id: c0.id, user: req.user, action: 'company_updated', after: { active: b.active, plan: b.plan, maxProjects: b.maxProjects, maxUsers: b.maxUsers, name: b.name }, ip: ip(req) });
  res.json({ ok: true });
}));
app.post('/api/sa/companies/:id/reset-admin', needSuper, wrap(async (req, res) => {
  const u = await one("SELECT * FROM users WHERE company_id=$1 AND role='admin' AND lower(email)=$2", [req.params.id, String(req.body.email || '').toLowerCase()]);
  if (!u) throw fail(404, 'مدير الشركة غير موجود.', 'Company admin not found.');
  const temp = A.tempPassword();
  await exec('UPDATE users SET pass=$1, must_change=TRUE, failed=0, locked_until=0, totp=NULL, active=TRUE WHERE id=$2', [await A.hashPassword(temp), u.id]);
  await exec('DELETE FROM sessions WHERE user_id=$1', [u.id]);
  await audit({ company_id: u.company_id, user: req.user, action: 'admin_reset_by_platform', rec_id: u.id, ip: ip(req) });
  res.json({ tempPassword: temp });
}));
app.get('/api/sa/backups', needSuper, (req, res) => res.json(BK.list()));
app.post('/api/sa/backups', needSuper, wrap(async (req, res) => { const name = await BK.makeBackup(); await audit({ user: req.user, action: 'backup_created', after: { name }, ip: ip(req) }); res.json({ name }); }));
app.get('/api/sa/backups/:name', needSuper, wrap(async (req, res) => {
  const p = BK.filePath(req.params.name);
  if (!p || !fs.existsSync(p)) throw fail(404, 'غير موجود.', 'Not found.');
  await audit({ user: req.user, action: 'backup_downloaded', after: { name: req.params.name }, ip: ip(req) });
  res.download(p);
}));

// ---------- pages ----------
const PUB = path.join(__dirname, 'public');
const page = f => (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.sendFile(path.join(PUB, f)); };
app.get('/', (req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role === 'superadmin') return res.redirect('/owner');
  page('app.html')(req, res, next);
});
app.get('/login', (req, res, next) => req.user ? res.redirect('/') : page('login.html')(req, res, next));
app.get('/owner', (req, res, next) => (!req.user || req.user.role !== 'superadmin') ? res.redirect('/login') : page('owner.html')(req, res, next));
app.get(['/login.html', '/app.html', '/owner.html'], (req, res) => res.redirect('/'));
app.get('/js/calc.js', (req, res) => { res.setHeader('Cache-Control', 'public, max-age=300'); res.type('application/javascript').sendFile(path.join(__dirname, 'lib', 'calc.js')); });
app.use('/fonts', express.static(path.join(path.dirname(require.resolve('@fontsource/ibm-plex-sans-arabic/package.json')), 'files'), { maxAge: '30d', immutable: true }));
app.use(express.static(PUB, { index: false, maxAge: '5m' }));
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(PUB, 'favicon.svg')));
app.get('/healthz', wrap(async (req, res) => { await one('SELECT 1'); res.json({ ok: true, version: require('./package.json').version }); }));

// ---------- errors ----------
app.use('/api', (req, res) => res.status(404).json({ error: say(req, 'غير موجود.', 'Not found.') }));
app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
  if (err.type === 'entity.too.large') status = 413;
  if (err.type === 'entity.parse.failed') status = 400;
  if (status >= 500 && !err.ar) console.error(err);
  const lang = langOf(req);
  const msg = err.ar ? (lang === 'en' ? err.en : err.ar)
    : status === 413 ? say(req, 'البيانات أكبر من المسموح.', 'Request too large.')
    : status === 400 ? say(req, 'طلب غير صالح.', 'Bad request.')
    : say(req, 'حدث خطأ في الخادم. حاول مرة أخرى.', 'Server error. Please try again.');
  if (res.headersSent) return res.end();
  if (status === 401 && !req.path.startsWith('/api')) return res.redirect('/login');
  res.status(status).json({ error: msg, code: err.code });
});

// ---------- bootstrap the platform owner account ----------
async function bootstrapOwner() {
  if (await one("SELECT 1 FROM users WHERE role='superadmin'")) return;
  const em = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  if (!em) { console.log('\n[Site Ledger] No owner account yet. Set OWNER_EMAIL and restart, or run: npm run create-owner -- you@example.com\n'); return; }
  const temp = process.env.OWNER_INITIAL_PASSWORD && !A.passwordProblem(process.env.OWNER_INITIAL_PASSWORD) ? process.env.OWNER_INITIAL_PASSWORD : A.tempPassword();
  await exec("INSERT INTO users(id,company_id,email,name,role,pass,must_change) VALUES($1,NULL,$2,$3,'superadmin',$4,TRUE)", [uid(), em, 'مالك المنصة', await A.hashPassword(temp)]);
  console.log(`\n[Site Ledger] Owner account created: ${em}\n[Site Ledger] Temporary password (shown once): ${temp}\n`);
}

async function main() {
  await D.migrate();
  await bootstrapOwner();
  const port = parseInt(process.env.PORT || '3000', 10);
  const server = app.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`[Site Ledger] v${require('./package.json').version} running on port ${port}`));
  setInterval(() => A.sweepSessions().catch(() => {}), 3600e3).unref();
  BK.schedule();
  TG.start();
  const stop = async sig => {
    console.log(`[Site Ledger] ${sig} received, shutting down`);
    TG.stop(); server.close(); await PDF.close(); await D.pool.end().catch(() => {}); process.exit(0);
  };
  process.on('SIGTERM', () => stop('SIGTERM')); process.on('SIGINT', () => stop('SIGINT'));
}
if (require.main === module) main().catch(e => { console.error('[Site Ledger] failed to start:', e); process.exit(1); });
module.exports = { app, main, bootstrapOwner };
