'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { db, DATA, uid, now, audit, kv } = require('./lib/db');
const A = require('./lib/auth');
const R = require('./lib/rules');
const { aiJSON } = require('./lib/ai');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : process.env.TRUST_PROXY);

// ---------- security headers ----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.use(express.json({ limit: '200kb' }));
app.use(A.loadUser);

// CSRF: every state-changing API call must carry our custom header (browsers block it cross-site)
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-requested-with'] !== 'SL') return res.status(403).json({ error: 'طلب مرفوض.' });
  next();
});

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const needUser = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'سجّل الدخول أولاً.', code: 'unauthenticated' });
const needCompany = (req, res, next) => (req.user && req.company && req.user.role !== 'superadmin') ? next() : res.status(401).json({ error: 'سجّل الدخول أولاً.', code: 'unauthenticated' });
const needReady = (req, res, next) => req.user.must_change ? res.status(403).json({ error: 'غيّر كلمة المرور المؤقتة أولاً.', code: 'must_change' }) : next();
const needSuper = (req, res, next) => (req.user && req.user.role === 'superadmin' && !req.user.must_change) ? next() : res.status(403).json({ error: 'غير مسموح.' });
const userProjects = u => { try { const p = JSON.parse(u.project_ids || 'null'); return Array.isArray(p) && p.length ? p : null; } catch (e) { return null; } };
const canSeeProject = (u, pid) => { const p = userProjects(u); return !p || p.includes(pid); };
const fail = (status, msg, code) => Object.assign(new Error(msg), { status, code });

// ---------- auth ----------
app.post('/api/login', A.login);
app.post('/api/logout', (req, res) => { if (req.user) audit({ company_id: req.user.company_id, user: req.user, action: 'logout', ip: A.clientIp(req) }); A.destroySession(req, res); res.json({ ok: true }); });

app.get('/api/me', needUser, (req, res) => {
  const u = req.user;
  res.json({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: R.ROLES[u.role] || (u.role === 'superadmin' ? 'مالك المنصة' : u.role),
    mustChange: !!u.must_change, totp: !!u.totp, projects: userProjects(u),
    company: req.company ? { id: req.company.id, name: req.company.name, plan: req.company.plan, maxProjects: req.company.max_projects } : null,
    perms: u.role === 'superadmin' ? {} : R.perms(u.role) });
});
app.post('/api/me/password', needUser, (req, res) => {
  const u = req.user;
  if (!A.verifyPassword(req.body.current, u.pass)) return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
  const p = A.passwordProblem(req.body.next); if (p) return res.status(400).json({ error: p });
  if (A.verifyPassword(req.body.next, u.pass)) return res.status(400).json({ error: 'اختر كلمة مرور مختلفة عن الحالية.' });
  db.prepare('UPDATE users SET pass=?, must_change=0 WHERE id=?').run(A.hashPassword(req.body.next), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND hash<>?').run(u.id, req.sessionHash); // sign out other devices
  audit({ company_id: u.company_id, user: u, action: 'password_changed', ip: A.clientIp(req) });
  res.json({ ok: true });
});
app.post('/api/me/totp/setup', needUser, (req, res) => {
  const s = A.newTotpSecret();
  db.prepare('UPDATE users SET totp_pending=? WHERE id=?').run(s, req.user.id);
  const issuer = encodeURIComponent(process.env.APP_NAME || 'Site Ledger');
  res.json({ secret: s, uri: `otpauth://totp/${issuer}:${encodeURIComponent(req.user.email)}?secret=${s}&issuer=${issuer}` });
});
app.post('/api/me/totp/enable', needUser, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!u.totp_pending || !A.verifyTotp(u.totp_pending, req.body.code)) return res.status(400).json({ error: 'الرمز غير صحيح. تأكد من وقت الجوال وحاول مرة أخرى.' });
  db.prepare('UPDATE users SET totp=?, totp_pending=NULL WHERE id=?').run(u.totp_pending, u.id);
  audit({ company_id: u.company_id, user: u, action: '2fa_enabled', ip: A.clientIp(req) });
  res.json({ ok: true });
});
app.post('/api/me/totp/disable', needUser, (req, res) => {
  if (!A.verifyPassword(req.body.password, req.user.pass)) return res.status(400).json({ error: 'كلمة المرور غير صحيحة.' });
  db.prepare('UPDATE users SET totp=NULL WHERE id=?').run(req.user.id);
  audit({ company_id: req.user.company_id, user: req.user, action: '2fa_disabled', ip: A.clientIp(req) });
  res.json({ ok: true });
});
app.post('/api/me/logout-all', needUser, (req, res) => { db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id); A.destroySession(req, res); res.json({ ok: true }); });

// ---------- company data (records) ----------
const rowOut = r => ({ id: r.id, data: { ...JSON.parse(r.data), createdAt: r.created_at, by: r.created_by } });
function getRec(req, col, id) {
  const r = db.prepare('SELECT * FROM records WHERE id=? AND company_id=? AND col=? AND archived=0').get(id, req.company.id, col);
  if (!r) throw fail(404, 'السجل غير موجود.');
  if (r.project_id && !canSeeProject(req.user, r.project_id)) throw fail(404, 'السجل غير موجود.');
  return { ...r, data: JSON.parse(r.data) };
}
function checkProject(req, pid) {
  if (!pid) throw fail(400, 'المشروع مطلوب.');
  const p = db.prepare("SELECT * FROM records WHERE id=? AND company_id=? AND col='projects' AND archived=0").get(pid, req.company.id);
  if (!p || !canSeeProject(req.user, pid)) throw fail(403, 'ليس لديك صلاحية على هذا المشروع.', 'forbidden');
  return JSON.parse(p.data);
}
function checkLock(project, date) {
  const m = String(date || '').slice(0, 7);
  if (project.lockedThrough && m && m <= project.lockedThrough) throw fail(403, `فترة ${m} مقفولة (المستخلصات صدرت). اطلب من الإدارة أو مدير المشروع.`, 'forbidden');
}
const API_COLS = (req, res, next) => R.COLS.includes(req.params.col) ? next() : res.status(404).json({ error: 'غير موجود.' });

app.get('/api/c/:col', needCompany, needReady, API_COLS, (req, res) => {
  const col = req.params.col, pid = req.query.projectId;
  let rows;
  if (R.PROJECT_SCOPED.includes(col)) {
    if (!pid || !canSeeProject(req.user, pid)) return res.json([]);
    rows = db.prepare('SELECT * FROM records WHERE company_id=? AND col=? AND project_id=? AND archived=0').all(req.company.id, col, pid);
  } else {
    rows = db.prepare('SELECT * FROM records WHERE company_id=? AND col=? AND archived=0').all(req.company.id, col);
    if (col === 'projects') rows = rows.filter(r => canSeeProject(req.user, r.id));
  }
  res.json(rows.map(rowOut));
});

app.post('/api/c/:col', needCompany, needReady, API_COLS, (req, res) => {
  const col = req.params.col, u = req.user;
  const data = R.clean(req.body);
  R.checkCreate(u, col, data);
  let pid = null;
  if (R.PROJECT_SCOPED.includes(col)) { pid = data.projectId; const p = checkProject(req, pid); if (col === 'entries') checkLock(p, data.date); }
  else data.projectId = col === 'subs' ? (data.projectId || null) : null;
  if (col === 'projects') {
    const n = db.prepare("SELECT COUNT(*) n FROM records WHERE company_id=? AND col='projects' AND archived=0").get(req.company.id).n;
    if (n >= req.company.max_projects) throw fail(403, `باقة شركتك تسمح بـ ${req.company.max_projects} مشاريع. تواصل معنا لترقية الباقة.`, 'forbidden');
  }
  if (col === 'entries') data.status = 'pending';
  data.byName = u.name || u.email;
  const id = uid(), t = now();
  db.prepare('INSERT INTO records(id,company_id,col,project_id,data,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, req.company.id, col, col === 'projects' ? id : pid, JSON.stringify(data), u.id, t, t);
  audit({ company_id: req.company.id, user: u, action: 'create', col, rec_id: id, after: data, ip: A.clientIp(req) });
  res.json({ id });
});

app.patch('/api/c/:col/:id', needCompany, needReady, API_COLS, (req, res) => {
  const col = req.params.col, u = req.user;
  const rec = getRec(req, col, req.params.id);
  const patch = R.clean(req.body); delete patch.projectId; delete patch.byName;
  R.checkUpdate(u, col, rec, patch);
  if (col === 'entries') { const p = checkProject(req, rec.project_id); checkLock(p, rec.data.date); if (patch.date) checkLock(p, patch.date); }
  if (col === 'entries' && 'status' in patch) { patch.approvedBy = u.id; patch.approvedByName = u.name || u.email; patch.approvedAt = now(); }
  const before = {}; for (const k of Object.keys(patch)) before[k] = rec.data[k] ?? null;
  const next = { ...rec.data, ...patch };
  db.prepare('UPDATE records SET data=?, updated_at=? WHERE id=?').run(JSON.stringify(next), now(), rec.id);
  audit({ company_id: req.company.id, user: u, action: 'update', col, rec_id: rec.id, before, after: patch, ip: A.clientIp(req) });
  res.json({ ok: true });
});

app.delete('/api/c/:col/:id', needCompany, needReady, API_COLS, (req, res) => {
  const col = req.params.col, u = req.user;
  const rec = getRec(req, col, req.params.id);
  R.checkArchive(u, col, rec);
  if (col === 'entries') checkLock(checkProject(req, rec.project_id), rec.data.date);
  db.prepare('UPDATE records SET archived=1, updated_at=? WHERE id=?').run(now(), rec.id);
  audit({ company_id: req.company.id, user: u, action: 'archive', col, rec_id: rec.id, before: rec.data, ip: A.clientIp(req) });
  res.json({ ok: true });
});

// ---------- files & archive ----------
const ALLOWED = /\.(pdf|dwg|dxf|rvt|ifc|jpg|jpeg|png|webp|heic|xlsx|xls|csv|docx|doc|pptx|xer|xml|mpp|zip|rar|7z|txt|msg|eml)$/i;
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const d = path.join(DATA, 'uploads', req.company.id); fs.mkdirSync(d, { recursive: true }); cb(null, d); },
    filename: (req, file, cb) => cb(null, uid(18))
  }),
  limits: { fileSize: (parseInt(process.env.MAX_UPLOAD_MB || '50', 10)) * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED.test(Buffer.from(file.originalname, 'latin1').toString('utf8')))
});
const fileOut = f => ({ id: f.id, data: { name: f.name, size: f.size, mime: f.mime, category: f.category, refCol: f.ref_col, refId: f.ref_id, note: f.note, byName: f.uploaded_by_name, by: f.uploaded_by, createdAt: f.created_at, projectId: f.project_id, url: '/api/files/' + f.id } });

app.get('/api/files', needCompany, needReady, (req, res) => {
  const pid = req.query.projectId;
  if (!pid || !canSeeProject(req.user, pid)) return res.json([]);
  res.json(db.prepare('SELECT * FROM files WHERE company_id=? AND project_id=? AND archived=0 ORDER BY created_at DESC').all(req.company.id, pid).map(fileOut));
});
app.post('/api/files', needCompany, needReady, (req, res, next) => {
  if (!R.perms(req.user.role).files) return res.status(403).json({ error: 'صلاحيتك اطلاع فقط.', code: 'forbidden' });
  upload.array('file', 10)(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `حجم الملف أكبر من ${process.env.MAX_UPLOAD_MB || 50} ميجا.` : 'تعذّر رفع الملف.' });
    try {
      const files = req.files || [];
      if (!files.length) return res.status(400).json({ error: 'نوع الملف غير مسموح أو لم يتم اختيار ملف.' });
      const pid = String(req.body.projectId || '');
      try { checkProject(req, pid); } catch (e) { files.forEach(f => fs.unlink(f.path, () => {})); throw e; }
      const ids = [];
      for (const f of files) {
        const name = Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 200);
        const sha = crypto.createHash('sha256').update(fs.readFileSync(f.path)).digest('hex');
        const id = uid();
        db.prepare(`INSERT INTO files(id,company_id,project_id,name,stored,mime,size,sha256,category,ref_col,ref_id,note,uploaded_by,uploaded_by_name,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, req.company.id, pid, name, f.filename, f.mimetype, f.size, sha,
          String(req.body.category || 'أخرى').slice(0, 60), req.body.refCol ? String(req.body.refCol).slice(0, 20) : null,
          req.body.refId ? String(req.body.refId).slice(0, 40) : null, String(req.body.note || '').slice(0, 500), req.user.id, req.user.name || req.user.email, now());
        audit({ company_id: req.company.id, user: req.user, action: 'file_upload', col: 'files', rec_id: id, after: { name, size: f.size, category: req.body.category }, ip: A.clientIp(req) });
        ids.push(id);
      }
      res.json({ ids });
    } catch (e) { next(e); }
  });
});
app.get('/api/files/:id', needCompany, needReady, (req, res) => {
  const f = db.prepare('SELECT * FROM files WHERE id=? AND company_id=?').get(req.params.id, req.company.id);
  if (!f || (f.project_id && !canSeeProject(req.user, f.project_id))) return res.status(404).json({ error: 'الملف غير موجود.' });
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.sendFile(path.join(DATA, 'uploads', req.company.id, f.stored));
});
app.delete('/api/files/:id', needCompany, needReady, (req, res) => {
  if (!R.perms(req.user.role).archiveFiles) return res.status(403).json({ error: 'أرشفة الملفات من صلاحية الإدارة ومدير المشروع.', code: 'forbidden' });
  const f = db.prepare('SELECT * FROM files WHERE id=? AND company_id=?').get(req.params.id, req.company.id);
  if (!f) return res.status(404).json({ error: 'الملف غير موجود.' });
  db.prepare('UPDATE files SET archived=1 WHERE id=?').run(f.id);
  audit({ company_id: req.company.id, user: req.user, action: 'file_archive', col: 'files', rec_id: f.id, before: { name: f.name }, ip: A.clientIp(req) });
  res.json({ ok: true });
});

// ---------- AI ----------
const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
app.post('/api/ai/json', needCompany, needReady, memUpload.single('image'), wrap(async (req, res) => {
  if (req.user.role === 'viewer') return res.status(403).json({ error: 'صلاحيتك اطلاع فقط.', code: 'forbidden' });
  const result = await aiJSON(req.body.prompt, req.file ? { buf: req.file.buffer, mime: req.file.mimetype } : null, req.company.id);
  res.json({ result });
}));

// ---------- users of a company (company admin) ----------
const needAdmin = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'إدارة المستخدمين من صلاحية الإدارة فقط.', code: 'forbidden' });
const userOut = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: R.ROLES[u.role], active: !!u.active, totp: !!u.totp, mustChange: !!u.must_change, lastLogin: u.last_login, projects: userProjects(u) });
app.get('/api/roles', needCompany, (req, res) => res.json(Object.entries(R.ROLES).map(([k, l]) => ({ key: k, label: l, perms: R.perms(k) }))));
app.get('/api/users', needCompany, needReady, needAdmin, (req, res) => res.json(db.prepare('SELECT * FROM users WHERE company_id=? ORDER BY created_at').all(req.company.id).map(userOut)));
app.post('/api/users', needCompany, needReady, needAdmin, (req, res) => {
  const { name, email, role } = req.body;
  if (!R.ROLES[role]) return res.status(400).json({ error: 'اختر دوراً صحيحاً.' });
  const em = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return res.status(400).json({ error: 'البريد غير صحيح.' });
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(em)) return res.status(400).json({ error: 'هذا البريد مسجّل بالفعل.' });
  const n = db.prepare('SELECT COUNT(*) n FROM users WHERE company_id=? AND active=1').get(req.company.id).n;
  if (n >= req.company.max_users) return res.status(403).json({ error: `باقة شركتك تسمح بـ ${req.company.max_users} مستخدم.` });
  const temp = A.tempPassword(), id = uid();
  const projects = Array.isArray(req.body.projects) && req.body.projects.length ? JSON.stringify(req.body.projects.map(String)) : null;
  db.prepare('INSERT INTO users(id,company_id,email,name,role,pass,must_change,project_ids,created_at) VALUES(?,?,?,?,?,?,1,?,?)')
    .run(id, req.company.id, em, String(name || '').slice(0, 80), role, A.hashPassword(temp), projects, now());
  audit({ company_id: req.company.id, user: req.user, action: 'user_created', col: 'users', rec_id: id, after: { email: em, role }, ip: A.clientIp(req) });
  res.json({ id, tempPassword: temp });
});
app.patch('/api/users/:id', needCompany, needReady, needAdmin, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=? AND company_id=?').get(req.params.id, req.company.id);
  if (!u) return res.status(404).json({ error: 'المستخدم غير موجود.' });
  const b = req.body, out = {};
  if (u.id === req.user.id && (b.role && b.role !== 'admin' || b.active === false)) return res.status(400).json({ error: 'لا يمكنك إيقاف حسابك أو تغيير دورك بنفسك.' });
  if (b.role !== undefined) { if (!R.ROLES[b.role]) return res.status(400).json({ error: 'دور غير صحيح.' }); db.prepare('UPDATE users SET role=? WHERE id=?').run(b.role, u.id); out.role = b.role; }
  if (b.name !== undefined) db.prepare('UPDATE users SET name=? WHERE id=?').run(String(b.name).slice(0, 80), u.id);
  if (b.active !== undefined) { db.prepare('UPDATE users SET active=? WHERE id=?').run(b.active ? 1 : 0, u.id); if (!b.active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); out.active = !!b.active; }
  if (b.projects !== undefined) db.prepare('UPDATE users SET project_ids=? WHERE id=?').run(Array.isArray(b.projects) && b.projects.length ? JSON.stringify(b.projects.map(String)) : null, u.id);
  if (b.reset2fa) db.prepare('UPDATE users SET totp=NULL WHERE id=?').run(u.id);
  let temp;
  if (b.resetPassword) { temp = A.tempPassword(); db.prepare('UPDATE users SET pass=?, must_change=1, failed=0, locked_until=0 WHERE id=?').run(A.hashPassword(temp), u.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); }
  audit({ company_id: req.company.id, user: req.user, action: 'user_updated', col: 'users', rec_id: u.id, after: { ...out, projects: b.projects, resetPassword: !!b.resetPassword, reset2fa: !!b.reset2fa }, ip: A.clientIp(req) });
  res.json({ ok: true, tempPassword: temp });
});

// ---------- audit trail & export ----------
app.get('/api/audit', needCompany, needReady, (req, res) => {
  if (!R.perms(req.user.role).audit) return res.status(403).json({ error: 'غير مسموح.', code: 'forbidden' });
  const lim = Math.min(500, parseInt(req.query.limit || '200', 10));
  res.json(db.prepare('SELECT id,user_name,action,col,rec_id,before,after,at FROM audit WHERE company_id=? ORDER BY id DESC LIMIT ?').all(req.company.id, lim));
});
app.get('/api/export', needCompany, needReady, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'غير مسموح.' });
  const out = { company: req.company.name, exportedAt: now(), records: {}, files: [] };
  for (const r of db.prepare('SELECT * FROM records WHERE company_id=?').all(req.company.id)) (out.records[r.col] = out.records[r.col] || []).push({ id: r.id, archived: !!r.archived, ...rowOut(r).data });
  out.files = db.prepare('SELECT id,project_id,name,size,sha256,category,ref_col,ref_id,note,uploaded_by_name,created_at,archived FROM files WHERE company_id=?').all(req.company.id);
  audit({ company_id: req.company.id, user: req.user, action: 'export', ip: A.clientIp(req) });
  res.setHeader('Content-Disposition', `attachment; filename="SiteLedger_Export_${now().slice(0, 10)}.json"`);
  res.json(out);
});

// ---------- Telegram linking ----------
const TG = require('./lib/telegram');
app.get('/api/tg/info', needCompany, needReady, (req, res) => {
  const pid = req.query.projectId;
  const links = pid && canSeeProject(req.user, pid) ? db.prepare('SELECT title, at FROM tg_links WHERE company_id=? AND project_id=?').all(req.company.id, pid) : [];
  res.json({ enabled: TG.enabled(), bot: TG.botName(), links });
});
app.post('/api/tg/code', needCompany, needReady, (req, res) => {
  if (!R.perms(req.user.role).manageProjects) return res.status(403).json({ error: 'ربط الجروبات من صلاحية الإدارة ومدير المشروع.', code: 'forbidden' });
  checkProject(req, req.body.projectId);
  const code = 'SL-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  kv.set('tg:code:' + code, { company_id: req.company.id, project_id: req.body.projectId, by: req.user.name || req.user.email }, 24 * 3600e3);
  res.json({ code });
});

// ---------- platform owner (super admin) ----------
app.get('/api/sa/companies', needSuper, (req, res) => {
  const cs = db.prepare('SELECT * FROM companies ORDER BY created_at DESC').all();
  res.json(cs.map(c => ({ ...c,
    users: db.prepare('SELECT COUNT(*) n FROM users WHERE company_id=? AND active=1').get(c.id).n,
    projects: db.prepare("SELECT COUNT(*) n FROM records WHERE company_id=? AND col='projects' AND archived=0").get(c.id).n,
    entries: db.prepare("SELECT COUNT(*) n FROM records WHERE company_id=? AND col='entries'").get(c.id).n,
    files: db.prepare('SELECT COUNT(*) n, COALESCE(SUM(size),0) s FROM files WHERE company_id=?').get(c.id),
    lastLogin: db.prepare('SELECT MAX(last_login) t FROM users WHERE company_id=?').get(c.id).t,
    admins: db.prepare("SELECT email FROM users WHERE company_id=? AND role='admin'").all(c.id).map(x => x.email) })));
});
app.post('/api/sa/companies', needSuper, (req, res) => {
  const b = req.body, name = String(b.name || '').trim();
  const em = String(b.adminEmail || '').trim().toLowerCase();
  if (!name) return res.status(400).json({ error: 'اكتب اسم الشركة.' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return res.status(400).json({ error: 'بريد مدير الشركة غير صحيح.' });
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(em)) return res.status(400).json({ error: 'هذا البريد مسجّل بالفعل.' });
  const cid = uid(), aid = uid(), temp = A.tempPassword();
  db.transaction(() => {
    db.prepare('INSERT INTO companies(id,name,plan,max_projects,max_users,active,created_at) VALUES(?,?,?,?,?,1,?)')
      .run(cid, name.slice(0, 120), String(b.plan || 'pilot'), parseInt(b.maxProjects || 3, 10), parseInt(b.maxUsers || 25, 10), now());
    db.prepare("INSERT INTO users(id,company_id,email,name,role,pass,must_change,created_at) VALUES(?,?,?,?,'admin',?,1,?)")
      .run(aid, cid, em, String(b.adminName || 'مدير النظام').slice(0, 80), A.hashPassword(temp), now());
  })();
  audit({ company_id: cid, user: req.user, action: 'company_created', after: { name, admin: em }, ip: A.clientIp(req) });
  res.json({ id: cid, adminEmail: em, tempPassword: temp });
});
app.patch('/api/sa/companies/:id', needSuper, (req, res) => {
  const c = db.prepare('SELECT * FROM companies WHERE id=?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'غير موجود.' });
  const b = req.body;
  if (b.active !== undefined) { db.prepare('UPDATE companies SET active=? WHERE id=?').run(b.active ? 1 : 0, c.id); if (!b.active) db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id=?)').run(c.id); }
  if (b.plan !== undefined) db.prepare('UPDATE companies SET plan=? WHERE id=?').run(String(b.plan), c.id);
  if (b.maxProjects !== undefined) db.prepare('UPDATE companies SET max_projects=? WHERE id=?').run(parseInt(b.maxProjects, 10) || 1, c.id);
  if (b.maxUsers !== undefined) db.prepare('UPDATE companies SET max_users=? WHERE id=?').run(parseInt(b.maxUsers, 10) || 1, c.id);
  audit({ company_id: c.id, user: req.user, action: 'company_updated', after: b, ip: A.clientIp(req) });
  res.json({ ok: true });
});
app.post('/api/sa/companies/:id/reset-admin', needSuper, (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE company_id=? AND role='admin' AND email=?").get(req.params.id, String(req.body.email || '').toLowerCase());
  if (!u) return res.status(404).json({ error: 'مدير الشركة غير موجود.' });
  const temp = A.tempPassword();
  db.prepare('UPDATE users SET pass=?, must_change=1, failed=0, locked_until=0, totp=NULL, active=1 WHERE id=?').run(A.hashPassword(temp), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  audit({ company_id: u.company_id, user: req.user, action: 'admin_reset_by_platform', rec_id: u.id, ip: A.clientIp(req) });
  res.json({ tempPassword: temp });
});

// ---------- pages ----------
const PUB = path.join(__dirname, 'public');
app.get('/', (req, res) => {
  if (!req.user) return res.redirect('/login.html');
  if (req.user.role === 'superadmin') return res.redirect('/owner.html');
  res.sendFile(path.join(PUB, 'app.html'));
});
app.get('/owner.html', (req, res, next) => (!req.user || req.user.role !== 'superadmin') ? res.redirect('/login.html') : next());
app.get('/app.html', (req, res) => res.redirect('/'));
app.use(express.static(PUB, { index: false, maxAge: '1h' }));
app.get('/favicon.ico', (req, res) => res.status(204).end());
app.get('/healthz', (req, res) => res.json({ ok: true }));

// ---------- errors ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'غير موجود.' }));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && !err.code ? 'حدث خطأ في الخادم.' : err.message, code: err.code });
});

// ---------- bootstrap the platform owner account ----------
function bootstrapOwner() {
  if (db.prepare("SELECT 1 FROM users WHERE role='superadmin'").get()) return;
  const em = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  if (!em) { console.log('\n[Site Ledger] No owner account yet. Set OWNER_EMAIL and restart, or run: node scripts/create-owner.js you@example.com\n'); return; }
  const temp = A.tempPassword();
  db.prepare("INSERT INTO users(id,company_id,email,name,role,pass,must_change,created_at) VALUES(?,NULL,?,?,'superadmin',?,1,?)").run(uid(), em, 'مالك المنصة', A.hashPassword(temp), now());
  console.log(`\n[Site Ledger] Owner account created: ${em}\n[Site Ledger] Temporary password (shown once): ${temp}\n`);
}

if (require.main === module) {
  bootstrapOwner();
  const port = parseInt(process.env.PORT || '3000', 10);
  app.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`[Site Ledger] running on port ${port}`));
  TG.start();
}
module.exports = app;
