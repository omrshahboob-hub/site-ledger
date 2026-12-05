// Run against a fresh server: node tests/security.test.mjs http://localhost:3000 <owner-temp-password>
const B = process.argv[2] || 'http://localhost:3311';
const ownerTemp = process.argv[3];
let ok = 0, bad = 0;
const t = (name, cond) => { if (cond) ok++; else { bad++; console.log('FAIL:', name); } };
class S {
  constructor() { this.c = ''; }
  async r(method, url, body, raw) {
    const h = { 'X-Requested-With': 'SL' }; if (this.c) h.cookie = this.c;
    let b; if (body instanceof FormData) b = body; else if (body !== undefined) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(B + url, { method, headers: h, body: b, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); if (sc) this.c = sc.split(';')[0];
    const j = raw ? await res.text() : await res.json().catch(() => null);
    return { s: res.status, j };
  }
}
const login = async (email, pw, code) => { const s = new S(); const r = await s.r('POST', '/api/login', { email, password: pw, code }); return { s, r }; };
const PW = 'StrongPass2026';

// owner
let { s: owner, r } = await login('owner@test.qa', ownerTemp); t('owner login', r.s === 200);
t('owner blocked before pw change', (await owner.r('GET', '/api/sa/companies')).s === 403);
t('weak pw rejected', (await owner.r('POST', '/api/me/password', { current: ownerTemp, next: 'short' })).s === 400);
t('owner pw change', (await owner.r('POST', '/api/me/password', { current: ownerTemp, next: PW })).s === 200);
const ca = (await owner.r('POST', '/api/sa/companies', { name: 'Valencia', adminEmail: 'admin@valencia.qa', adminName: 'إدارة فالنسيا', maxProjects: 3 })).j;
const cb = (await owner.r('POST', '/api/sa/companies', { name: 'UC', adminEmail: 'admin@uc.qa' })).j;
t('companies created', ca.tempPassword && cb.tempPassword);
t('dup email rejected', (await owner.r('POST', '/api/sa/companies', { name: 'X', adminEmail: 'admin@uc.qa' })).s === 400);
t('owner cannot read company data', (await owner.r('GET', '/api/c/projects')).s === 401);

// company A admin
let { s: aA } = await login('admin@valencia.qa', ca.tempPassword);
t('must change first', (await aA.r('GET', '/api/c/projects')).s === 403);
await aA.r('POST', '/api/me/password', { current: ca.tempPassword, next: PW });
const p1 = (await aA.r('POST', '/api/c/projects', { name: 'Villa', tolerance: 3 })).j.id; t('project', !!p1);
const sub = (await aA.r('POST', '/api/c/subs', { name: 'Concrete Co', retention: 10 })).j.id;
const boq = (await aA.r('POST', '/api/c/boq', { projectId: p1, code: 'C-01', desc: 'Concrete', unit: 'm3', qty: 100, rate: 500, subId: sub })).j.id; t('boq', !!boq);
const site = (await aA.r('POST', '/api/users', { name: 'Site Eng', email: 'site@valencia.qa', role: 'site' })).j;
const tech = (await aA.r('POST', '/api/users', { name: 'Tech Office', email: 'to@valencia.qa', role: 'techoffice' })).j;
const proc = (await aA.r('POST', '/api/users', { name: 'Proc', email: 'proc@valencia.qa', role: 'procurement' })).j;
t('users created', site.tempPassword && tech.tempPassword && proc.tempPassword);

let { s: sS } = await login('site@valencia.qa', site.tempPassword); await sS.r('POST', '/api/me/password', { current: site.tempPassword, next: PW });
let { s: sT } = await login('to@valencia.qa', tech.tempPassword); await sT.r('POST', '/api/me/password', { current: tech.tempPassword, next: PW });
let { s: sP } = await login('proc@valencia.qa', proc.tempPassword); await sP.r('POST', '/api/me/password', { current: proc.tempPassword, next: PW });

const e1 = (await sS.r('POST', '/api/c/entries', { projectId: p1, type: 'qty', date: '2026-12-01', boqId: boq, planned: 100, actual: 98, status: 'approved' })).j;
t('site cannot create pre-approved', !e1.id);
const e2 = (await sS.r('POST', '/api/c/entries', { projectId: p1, type: 'qty', date: '2026-12-01', boqId: boq, planned: 100, actual: 98 })).j.id; t('site entry', !!e2);
t('site cannot approve', (await sS.r('PATCH', '/api/c/entries/' + e2, { status: 'approved' })).s === 403);
t('site cannot add boq', (await sS.r('POST', '/api/c/boq', { projectId: p1, desc: 'x' })).s === 403);
t('site cannot add PO', (await sS.r('POST', '/api/c/procurement', { projectId: p1, material: 'x' })).s === 403);
t('proc can add PO', (await sP.r('POST', '/api/c/procurement', { projectId: p1, material: 'Concrete', qtyOrdered: 110, unitPrice: 290, boqId: boq })).s === 200);
t('tech approves', (await sT.r('PATCH', '/api/c/entries/' + e2, { status: 'approved' })).s === 200);
const e3 = (await sT.r('POST', '/api/c/entries', { projectId: p1, type: 'qty', date: '2026-12-02', boqId: boq, actual: 5 })).j.id;
t('tech cannot approve own', (await sT.r('PATCH', '/api/c/entries/' + e3, { status: 'approved' })).s === 403);
t('site cannot edit approved', (await sS.r('PATCH', '/api/c/entries/' + e2, { actual: 120 })).s === 403);
t('site cannot archive', (await sS.r('DELETE', '/api/c/boq/' + boq)).s === 403);
const list = (await aA.r('GET', '/api/c/entries?projectId=' + p1)).j;
t('entries list + by', list.length === 2 && list.find(x => x.id === e2).data.approvedByName === 'Tech Office');

// lock period
t('lock', (await aA.r('PATCH', '/api/c/projects/' + p1, { lockedThrough: '2026-11' })).s === 200);
t('locked month rejected', (await sS.r('POST', '/api/c/entries', { projectId: p1, type: 'qty', date: '2026-11-20', actual: 1 })).s === 403);
t('site cannot lock', (await sS.r('PATCH', '/api/c/projects/' + p1, { lockedThrough: '2026-12' })).s === 403);

// files
const fd = new FormData(); fd.append('projectId', p1); fd.append('category', 'خطابات'); fd.append('file', new Blob(['%PDF-1.4 test']), 'خطاب الاستشاري.pdf');
const up = await sT.r('POST', '/api/files', fd); t('upload', up.s === 200 && up.j.ids.length === 1);
const bad1 = new FormData(); bad1.append('projectId', p1); bad1.append('file', new Blob(['x']), 'virus.exe');
t('exe rejected', (await sT.r('POST', '/api/files', bad1)).s === 400);
const fl = (await sS.r('GET', '/api/files?projectId=' + p1)).j; t('file list utf8 name', fl[0] && fl[0].data.name === 'خطاب الاستشاري.pdf');
const dl = await sS.r('GET', '/api/files/' + fl[0].id, undefined, true); t('download', dl.s === 200 && dl.j.includes('%PDF'));

// tenant isolation: company B
let { s: bA } = await login('admin@uc.qa', cb.tempPassword); await bA.r('POST', '/api/me/password', { current: cb.tempPassword, next: PW });
t('B sees no projects', (await bA.r('GET', '/api/c/projects')).j.length === 0);
t('B cannot read A entries', (await bA.r('GET', '/api/c/entries?projectId=' + p1)).j.length === 0);
t('B cannot patch A record', (await bA.r('PATCH', '/api/c/boq/' + boq, { qty: 1 })).s === 404);
t('B cannot download A file', (await bA.r('GET', '/api/files/' + fl[0].id)).s === 404);
t('B cannot write into A project', (await bA.r('POST', '/api/c/boq', { projectId: p1, desc: 'x' })).s === 403);
t('B cannot see A users', (await bA.r('GET', '/api/users')).j.every(u => u.email.endsWith('uc.qa')));
t('B cannot upload into A project', (await bA.r('POST', '/api/files', (() => { const f = new FormData(); f.append('projectId', p1); f.append('file', new Blob(['x']), 'a.pdf'); return f; })())).s === 403);

// csrf
const raw = await fetch(B + '/api/c/projects', { method: 'POST', headers: { cookie: aA.c, 'content-type': 'application/json' }, body: '{"name":"x"}' });
t('csrf header required', raw.status === 403);

// audit
const au = (await aA.r('GET', '/api/audit')).j; t('audit has approve', au.some(a => a.action === 'update' && a.col === 'entries'));
t('site no audit', (await sS.r('GET', '/api/audit')).s === 403);

// project scoping per user
const p2 = (await aA.r('POST', '/api/c/projects', { name: 'Tower' })).j.id;
await aA.r('PATCH', '/api/users/' + site.id, { projects: [p2] });
t('site limited to p2', (await sS.r('GET', '/api/c/projects')).j.map(x => x.id).join() === p2);
t('site cannot read p1 now', (await sS.r('GET', '/api/c/entries?projectId=' + p1)).j.length === 0);

// plan limit
await aA.r('POST', '/api/c/projects', { name: 'P3' });
t('plan limit', (await aA.r('POST', '/api/c/projects', { name: 'P4' })).s === 403);

// deactivate kills session
await aA.r('PATCH', '/api/users/' + proc.id, { active: false });
t('deactivated out', (await sP.r('GET', '/api/me')).s === 401);

// lockout
for (let i = 0; i < 5; i++) await login('to@valencia.qa', 'wrongpass123');
t('lockout', (await login('to@valencia.qa', PW)).r.s === 423);

// suspend company
await owner.r('PATCH', '/api/sa/companies/' + cb.id, { active: false });
t('suspended company out', (await bA.r('GET', '/api/me')).s === 401);

console.log(`passed ${ok}, failed ${bad}`);
