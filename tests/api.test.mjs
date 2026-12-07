// End-to-end API tests against a real PostgreSQL database.
// TEST_DATABASE_URL must point at a disposable database: it is wiped at the start.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const pg = require('pg');
const { totpAt } = require('../lib/auth.js');
const DB = process.env.TEST_DATABASE_URL || 'postgres://sl:sl@localhost/sl_test';
const PORT = 3311, B = `http://127.0.0.1:${PORT}`;
const OWNER_PW = 'OwnerStart2026x';
const PW = 'StrongPass2026';
let srv, dataDir;

class S {
  constructor() { this.c = ''; }
  async r(method, url, body, o = {}) {
    const h = { 'X-Requested-With': 'SL', 'X-Lang': o.lang || 'en', ...(o.headers || {}) }; if (this.c) h.cookie = this.c;
    if (o.noCsrf) delete h['X-Requested-With'];
    let b; if (body instanceof FormData) b = body; else if (body !== undefined) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(B + url, { method, headers: h, body: b, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); if (sc) this.c = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const j = o.raw ? Buffer.from(await res.arrayBuffer()) : ct.includes('json') ? await res.json() : await res.text();
    return { s: res.status, j, h: res.headers };
  }
}
const login = async (email, pw, code) => { const s = new S(); const r = await s.r('POST', '/api/login', { email, password: pw, code }); return { s, r }; };
async function ready(email, temp) { const { s, r } = await login(email, temp); assert.equal(r.s, 200, `login ${email}`); assert.equal((await s.r('POST', '/api/me/password', { current: temp, next: PW })).s, 200); return s; }

before(async () => {
  const c = new pg.Client({ connectionString: DB }); await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await c.end();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-test-'));
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, DATABASE_URL: DB, PORT: String(PORT), DATA_DIR: dataDir, OWNER_EMAIL: 'owner@test.qa', OWNER_INITIAL_PASSWORD: OWNER_PW, RATE_PER_MIN: '100000', FILE_STORAGE: process.env.FILE_STORAGE || '', BACKUP_EVERY_HOURS: '0', ANTHROPIC_API_KEY: '', TELEGRAM_BOT_TOKEN: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(B + '/healthz')).ok) return; } catch (e) { /* not yet */ } await new Promise(r => setTimeout(r, 150)); }
  throw new Error('server did not start\n' + log);
});
after(() => { srv && srv.kill(); });

const ctx = {};

test('owner account, password rules, CSRF and headers', async () => {
  const { s: owner, r } = await login('owner@test.qa', OWNER_PW);
  assert.equal(r.s, 200); assert.equal(r.j.superadmin, true);
  assert.equal((await owner.r('GET', '/api/sa/companies')).s, 403, 'blocked before password change');
  assert.equal((await owner.r('POST', '/api/me/password', { current: OWNER_PW, next: 'short' })).s, 400);
  assert.equal((await owner.r('POST', '/api/me/password', { current: OWNER_PW, next: 'onlyletterslong' })).s, 400);
  assert.equal((await owner.r('POST', '/api/me/password', { current: OWNER_PW, next: PW }, { noCsrf: true })).s, 403, 'CSRF header required');
  assert.equal((await owner.r('POST', '/api/me/password', { current: OWNER_PW, next: PW }, { headers: { Origin: 'https://evil.example' } })).s, 403, 'foreign origin refused');
  assert.equal((await owner.r('POST', '/api/me/password', { current: OWNER_PW, next: PW })).s, 200);
  const page = await owner.r('GET', '/healthz');
  assert.ok(page.h.get('content-security-policy').includes("frame-ancestors 'none'"));
  assert.equal(page.h.get('x-frame-options'), 'DENY');
  ctx.owner = owner;
});

test('two-step verification for the owner', async () => {
  const st = await ctx.owner.r('POST', '/api/me/totp/setup');
  const secret = st.j.secret;
  assert.equal((await ctx.owner.r('POST', '/api/me/totp/enable', { code: '000000' })).s, 400);
  assert.equal((await ctx.owner.r('POST', '/api/me/totp/enable', { code: totpAt(secret, Math.floor(Date.now() / 30000)) })).s, 200);
  const { r: r1 } = await login('owner@test.qa', PW); assert.equal(r1.j.need2fa, true);
  const code = totpAt(secret, Math.floor(Date.now() / 30000));
  const { s, r: r2 } = await login('owner@test.qa', PW, code); assert.equal(r2.s, 200);
  const { r: r3 } = await login('owner@test.qa', PW, code); assert.equal(r3.s, 401, 'a code cannot be replayed');
  ctx.owner = s;
});

test('companies are created by the platform owner only', async () => {
  const a = await ctx.owner.r('POST', '/api/sa/companies', { name: 'Valencia', adminEmail: 'admin@valencia.qa', maxProjects: 3, maxUsers: 20 });
  const b = await ctx.owner.r('POST', '/api/sa/companies', { name: 'UC', adminEmail: 'admin@uc.qa' });
  assert.equal(a.s, 200); assert.equal(b.s, 200);
  assert.equal((await ctx.owner.r('POST', '/api/sa/companies', { name: 'X', adminEmail: 'ADMIN@uc.qa' })).s, 400, 'duplicate email (case-insensitive)');
  assert.equal((await ctx.owner.r('GET', '/api/c/projects')).s, 401, 'owner cannot read company data');
  ctx.aAdmin = await ready('admin@valencia.qa', a.j.tempPassword);
  ctx.bAdmin = await ready('admin@uc.qa', b.j.tempPassword);
  assert.equal((await ctx.aAdmin.r('GET', '/api/sa/companies')).s, 403);
});

test('project setup, users and roles', async () => {
  const A = ctx.aAdmin;
  ctx.p1 = (await A.r('POST', '/api/c/projects', { name: 'Villa', code: 'V-01', tolerance: 3, retentionDefault: 10 })).j.id;
  ctx.p2 = (await A.r('POST', '/api/c/projects', { name: 'Tower' })).j.id;
  assert.ok(ctx.p1 && ctx.p2);
  ctx.sub = (await A.r('POST', '/api/c/subs', { name: 'Concrete Co', retention: 10, advanceRecovery: 5 })).j.id;
  ctx.boq = (await A.r('POST', '/api/c/boq', { projectId: ctx.p1, code: 'C-01', desc: 'Concrete', unit: 'm3', qty: 100, rate: 500, subId: ctx.sub, start: '2026-10-01', finish: '2026-12-31' })).j.id;
  assert.ok(ctx.boq);
  const bulk = await A.r('POST', '/api/c/boq/bulk', { projectId: ctx.p1, items: [{ code: 'B-01', desc: 'Blockwork', unit: 'm2', qty: '1,000', rate: 45, subId: ctx.sub }, { code: 'P-01', desc: 'Plaster', unit: 'm2', qty: 800, rate: 30 }] });
  assert.equal(bulk.s, 200); assert.equal(bulk.j.ids.length, 2); ctx.boq2 = bulk.j.ids[0];
  assert.equal((await A.r('POST', '/api/c/boq', { projectId: ctx.p1, desc: 'x', qty: 'abc' })).s, 400, 'invalid number');
  const mk = async (email, role, projects) => { const r = await A.r('POST', '/api/users', { name: role, email, role, projects }); assert.equal(r.s, 200, email); return ready(email, r.j.tempPassword); };
  ctx.site = await mk('site@valencia.qa', 'site');
  ctx.tech = await mk('to@valencia.qa', 'techoffice');
  ctx.proc = await mk('proc@valencia.qa', 'procurement');
  ctx.plan = await mk('plan@valencia.qa', 'planning');
  ctx.view = await mk('view@valencia.qa', 'viewer');
  ctx.pm = await mk('pm@valencia.qa', 'pm');
  ctx.site2 = await mk('site2@valencia.qa', 'site', [ctx.p2]);
  assert.equal((await A.r('POST', '/api/users', { email: 'bad', role: 'site' })).s, 400);
  assert.equal((await A.r('POST', '/api/users', { email: 'x@y.qa', role: 'superadmin' })).s, 400, 'cannot create platform owners');
  assert.equal((await ctx.tech.r('GET', '/api/users')).s, 403);
});

test('permissions and separation of duties', async () => {
  const { site, tech, proc, plan, view, aAdmin } = ctx;
  const pre = await site.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'qty', date: '2026-11-10', boqId: ctx.boq, actual: 40, status: 'approved' });
  assert.equal(pre.s, 403, 'cannot create pre-approved');
  const e1 = (await site.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'qty', date: '2026-11-10', boqId: ctx.boq, planned: 42, actual: 40 })).j.id;
  assert.ok(e1); ctx.e1 = e1;
  assert.equal((await site.r('PATCH', '/api/c/entries/' + e1, { status: 'approved' })).s, 403, 'site cannot approve');
  assert.equal((await site.r('POST', '/api/c/boq', { projectId: ctx.p1, desc: 'x' })).s, 403);
  assert.equal((await site.r('POST', '/api/c/procurement', { projectId: ctx.p1, material: 'x' })).s, 403);
  assert.equal((await proc.r('POST', '/api/c/procurement', { projectId: ctx.p1, material: 'Concrete', qtyOrdered: 110, unitPrice: 290, boqId: ctx.boq })).s, 200);
  assert.equal((await view.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'note', note: 'x' })).s, 403, 'viewer read-only');
  assert.equal((await plan.r('PATCH', '/api/c/boq/' + ctx.boq, { finish: '2027-01-31' })).s, 200, 'planning edits dates');
  assert.equal((await plan.r('PATCH', '/api/c/boq/' + ctx.boq, { rate: 1 })).s, 403, 'planning cannot edit rates');
  assert.equal((await tech.r('PATCH', '/api/c/entries/' + e1, { status: 'approved', actual: 999 })).s, 403, 'approval cannot smuggle edits');
  assert.equal((await tech.r('PATCH', '/api/c/entries/' + e1, { status: 'approved' })).s, 200);
  const own = (await tech.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'qty', date: '2026-11-12', boqId: ctx.boq, actual: 5 })).j.id;
  assert.equal((await tech.r('PATCH', '/api/c/entries/' + own, { status: 'approved' })).s, 403, 'cannot approve own entry');
  assert.equal((await site.r('PATCH', '/api/c/entries/' + e1, { actual: 120 })).s, 403, 'approved entry locked');
  assert.equal((await site.r('DELETE', '/api/c/boq/' + ctx.boq)).s, 403);
  const list = (await aAdmin.r('GET', '/api/c/entries?projectId=' + ctx.p1)).j;
  assert.equal(list.find(x => x.id === e1).data.approvedByName, 'techoffice');
  // bulk decide skips own entries
  const d = await tech.r('POST', '/api/entries/decide', { ids: [own], status: 'approved' });
  assert.equal(d.j.done, 0); assert.equal(d.j.skipped, 1);
  const d2 = await aAdmin.r('POST', '/api/entries/decide', { ids: [own], status: 'approved' });
  assert.equal(d2.j.done, 1);
  // optimistic concurrency
  const pr = (await aAdmin.r('GET', '/api/c/projects')).j.find(x => x.id === ctx.p1);
  assert.equal((await aAdmin.r('PATCH', '/api/c/projects/' + ctx.p1, { client: 'Owner', v: pr.data.v + 5 })).s, 409);
});

test('project-level access and tenant isolation', async () => {
  const { site2, bAdmin, aAdmin } = ctx;
  const mine = (await site2.r('GET', '/api/c/projects')).j.map(x => x.id);
  assert.deepEqual(mine, [ctx.p2], 'restricted user sees only allowed project');
  assert.deepEqual((await site2.r('GET', '/api/c/entries?projectId=' + ctx.p1)).j, []);
  assert.equal((await site2.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'note', note: 'x' })).s, 403);
  assert.deepEqual((await bAdmin.r('GET', '/api/c/projects')).j, [], 'other company sees nothing');
  assert.deepEqual((await bAdmin.r('GET', '/api/c/boq?projectId=' + ctx.p1)).j, []);
  assert.equal((await bAdmin.r('PATCH', '/api/c/boq/' + ctx.boq, { desc: 'hacked' })).s, 404);
  assert.equal((await bAdmin.r('GET', '/api/reports/boq?projectId=' + ctx.p1 + '&format=xlsx')).s, 403);
  assert.equal((await bAdmin.r('GET', `/api/ipc/preview?projectId=${ctx.p1}&subId=${ctx.sub}&month=2026-11`)).s, 403);
  const bp = (await bAdmin.r('POST', '/api/c/projects', { name: 'UC project' })).j.id;
  assert.equal((await bAdmin.r('POST', '/api/c/entries', { projectId: bp, type: 'qty', boqId: ctx.boq, actual: 1 })).s, 400, 'cannot link another company BOQ item');
  assert.equal((await aAdmin.r('PATCH', '/api/users/' + 'nope', { role: 'pm' })).s, 404);
});

test('period lock blocks entries in closed months', async () => {
  const { aAdmin, site } = ctx;
  assert.equal((await site.r('PATCH', '/api/c/projects/' + ctx.p1, { lockedThrough: '2026-09' })).s, 403);
  assert.equal((await aAdmin.r('PATCH', '/api/c/projects/' + ctx.p1, { lockedThrough: '2026-09' })).s, 200);
  assert.equal((await site.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'qty', date: '2026-09-15', boqId: ctx.boq, actual: 1 })).s, 403);
  assert.equal((await site.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'note', date: '2026-10-15', note: 'ok' })).s, 200);
});

test('IPC: calculation, certification, freezing and next month', async () => {
  const { tech, pm, aAdmin, site } = ctx;
  // October: 30 m3 approved; November: 40 + 5 (from earlier tests)
  const oct = (await site.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'qty', date: '2026-10-20', boqId: ctx.boq, actual: 30 })).j.id;
  const blk = (await site.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'qty', date: '2026-11-20', boqId: ctx.boq2, actual: 200 })).j.id;
  await tech.r('POST', '/api/entries/decide', { ids: [oct, blk], status: 'approved' });
  const pv = await tech.r('GET', `/api/ipc/preview?projectId=${ctx.p1}&subId=${ctx.sub}&month=2026-11`);
  assert.equal(pv.s, 200);
  const c = pv.j.calc, row = c.rows.find(r => r.boqId === ctx.boq);
  assert.equal(row.prevQty, 30); assert.equal(row.curQty, 45); assert.equal(row.cumQty, 75);
  // gross cum = 75*500 + 200*45 = 46,500; prev = 30*500 = 15,000
  assert.equal(c.totals.grossCum, 46500); assert.equal(c.totals.grossPrev, 15000); assert.equal(c.totals.grossCur, 31500);
  assert.equal(c.totals.retentionCum, 4650); assert.equal(c.totals.advanceCum, 2325);
  // net prev (no earlier IPC) = 15000 - 10% - 5% = 12750; net cum = 46500-4650-2325 = 39525
  assert.equal(c.totals.netCum, 39525); assert.equal(c.totals.netDue, 39525 - 12750);
  // draft by tech office, with a deduction
  assert.equal((await site.r('POST', '/api/ipc', { projectId: ctx.p1, subId: ctx.sub, month: '2026-11' })).s, 403);
  const id = (await tech.r('POST', '/api/ipc', { projectId: ctx.p1, subId: ctx.sub, month: '2026-11' })).j.id;
  assert.ok(id); ctx.ipc = id;
  assert.equal((await tech.r('POST', '/api/ipc', { projectId: ctx.p1, subId: ctx.sub, month: '2026-11' })).s, 400, 'one IPC per month');
  assert.equal((await tech.r('PATCH', '/api/ipc/' + id, { deductions: [{ desc: 'Cement supplied', amount: 1000 }] })).s, 200);
  assert.equal((await tech.r('POST', `/api/ipc/${id}/certify`)).s, 403, 'tech office cannot certify');
  const pv2 = (await pm.r('GET', `/api/ipc/preview?projectId=${ctx.p1}&subId=${ctx.sub}&month=2026-11`)).j;
  assert.equal(pv2.calc.totals.netDue, 39525 - 12750 - 1000);
  assert.equal((await pm.r('POST', `/api/ipc/${id}/certify`)).s, 200);
  assert.equal((await tech.r('PATCH', '/api/ipc/' + id, { note: 'x' })).s, 400, 'certified is frozen');
  assert.equal((await tech.r('DELETE', '/api/ipc/' + id)).s, 400);
  // a late approval dated in November does not change the certified IPC…
  const late = (await site.r('POST', '/api/c/entries', { projectId: ctx.p1, type: 'qty', date: '2026-11-28', boqId: ctx.boq, actual: 10 })).j.id;
  await tech.r('POST', '/api/entries/decide', { ids: [late], status: 'approved' });
  const frozen = (await pm.r('GET', `/api/ipc/preview?projectId=${ctx.p1}&subId=${ctx.sub}&month=2026-11`)).j;
  assert.equal(frozen.calc.rows.find(r => r.boqId === ctx.boq).cumQty, 75);
  // …it is picked up in December, with "previous" taken from the certified IPC
  const dec = (await pm.r('GET', `/api/ipc/preview?projectId=${ctx.p1}&subId=${ctx.sub}&month=2026-12`)).j;
  const dr = dec.calc.rows.find(r => r.boqId === ctx.boq);
  assert.equal(dr.prevQty, 75); assert.equal(dr.curQty, 10);
  assert.equal(dec.calc.totals.netPrev, 39525 - 1000);
  assert.equal(dec.calc.totals.deductionsCum, 1000);
  // earlier month cannot be issued after a later one is certified
  assert.equal((await tech.r('POST', '/api/ipc', { projectId: ctx.p1, subId: ctx.sub, month: '2026-10' })).s, 400);
  // admin may certify own IPC; tech office cannot certify at all
  const own = (await aAdmin.r('POST', '/api/ipc', { projectId: ctx.p1, subId: ctx.sub, month: '2026-12' })).j.id;
  assert.equal((await pm.r('POST', `/api/ipc/${own}/certify`)).s, 200);
});

test('owner IPC, automatic invoices and costs, variations', async () => {
  const { tech, pm, aAdmin, site, proc } = ctx;
  // subcontract rate lower than the contract rate
  assert.equal((await tech.r('PATCH', '/api/c/boq/' + ctx.boq2, { subRate: 40, budgetRate: 38 })).s, 200);
  const pv = (await pm.r('GET', `/api/ipc/preview?projectId=${ctx.p1}&subId=owner&month=2026-11`)).j;
  assert.equal(pv.calc.rows.length, 3, 'all BOQ items in the client certificate');
  const blk = pv.calc.rows.find(r => r.boqId === ctx.boq2);
  assert.equal(blk.rate, 45, 'client certificate uses the contract rate');
  // project has no ownerRetention -> 10%
  assert.equal(pv.calc.totals.retentionPct, 0.1);
  const oid = (await tech.r('POST', '/api/ipc', { projectId: ctx.p1, subId: 'owner', month: '2026-11' })).j.id;
  assert.ok(oid);
  assert.equal((await pm.r('POST', `/api/ipc/${oid}/certify`)).s, 200);
  const inv = (await pm.r('GET', '/api/c/invoices?projectId=' + ctx.p1)).j.map(x => x.data);
  assert.ok(inv.some(x => x.direction === 'in' && x.auto && x.amount > 0), 'receivable from the client');
  assert.ok(inv.some(x => x.direction === 'out' && x.partyType === 'sub'), 'payable to the subcontractor');
  const costs = (await pm.r('GET', '/api/c/costs?projectId=' + ctx.p1)).j.map(x => x.data);
  assert.ok(costs.some(c => c.category === 'subcontract' && c.auto), 'subcontract cost from certified IPC');
  assert.deepEqual((await site.r('GET', '/api/c/costs?projectId=' + ctx.p1)).j, [], 'site cannot read costs');
  assert.equal((await site.r('POST', '/api/c/costs', { projectId: ctx.p1, amount: 5 })).s, 403);
  // auto cost and stock from a PO delivery
  const po = (await proc.r('POST', '/api/c/procurement', { projectId: ctx.p1, material: 'Cement', unit: 'bag', qtyOrdered: 100, unitPrice: 20, boqId: ctx.boq })).j.id;
  assert.equal((await proc.r('PATCH', '/api/c/procurement/' + po, { qtyDelivered: 40 })).s, 200);
  const c2 = (await pm.r('GET', '/api/c/costs?projectId=' + ctx.p1)).j.map(x => x.data);
  assert.ok(c2.some(c => c.category === 'material' && c.amount === 800));
  const st = (await site.r('GET', '/api/c/stock?projectId=' + ctx.p1)).j.map(x => x.data);
  assert.ok(st.some(x => x.material === 'Cement' && x.qty === 40 && x.move === 'in'));
  const autoCost = (await pm.r('GET', '/api/c/costs?projectId=' + ctx.p1)).j.find(x => x.data.auto);
  assert.equal((await pm.r('PATCH', '/api/c/costs/' + autoCost.id, { amount: 1 })).s, 403, 'automatic records are protected');
  // invoice payment status
  const iv = (await aAdmin.r('GET', '/api/c/invoices?projectId=' + ctx.p1)).j.find(x => x.data.direction === 'in');
  await aAdmin.r('PATCH', '/api/c/invoices/' + iv.id, { paid: 100, paidDate: '2026-12-05' });
  assert.equal((await aAdmin.r('GET', '/api/c/invoices?projectId=' + ctx.p1)).j.find(x => x.id === iv.id).data.status, 'partial');
  // variations
  const vo = (await tech.r('POST', '/api/c/vos', { projectId: ctx.p1, kind: 'vo', title: 'Extra slab', submittedAmount: 20000, daysRequested: 10 })).j.id;
  const vr = (await tech.r('GET', '/api/c/vos?projectId=' + ctx.p1)).j.find(x => x.id === vo).data;
  assert.equal(vr.ref, 'VO-001');
  assert.equal((await tech.r('PATCH', '/api/c/vos/' + vo, { status: 'approved', approvedAmount: 18000 })).s, 200);
  assert.equal((await tech.r('POST', '/api/c/boq', { projectId: ctx.p1, desc: 'VO slab', qty: 30, rate: 600, voId: vo })).s, 200);
  assert.equal((await site.r('POST', '/api/c/vos', { projectId: ctx.p1, title: 'x' })).s, 403);
});

test('schedule import from Primavera XER, tasks and equipment', async () => {
  const { pm, plan, site, view, aAdmin } = ctx;
  const xer = ['ERMHDR\t19.12', '%T\tPROJECT', '%F\tproj_id\tproj_short_name\tlast_recalc_date', '%R\t1\tM126A\t2026-12-01 08:00',
    '%T\tPROJWBS', '%F\twbs_id\tproj_node_flag\twbs_name\tparent_wbs_id', '%R\t10\tY\tM126A\t', '%R\t11\tN\tStructure\t10',
    '%T\tTASK', '%F\ttask_id\twbs_id\ttask_code\ttask_name\ttask_type\ttarget_start_date\ttarget_end_date\tact_start_date\tact_end_date\tphys_complete_pct\ttotal_float_hr_cnt',
    '%R\t100\t11\tA100\tFoundations\tTT_Task\t2026-10-01 08:00\t2026-10-20 17:00\t2026-10-01 08:00\t\t60\t0',
    '%R\t101\t11\tA110\tColumns\tTT_Task\t2026-10-21 08:00\t2026-11-15 17:00\t\t\t0\t0',
    '%R\t102\t11\tM900\tStructure complete\tTT_FinMile\t2026-11-15 17:00\t2026-11-15 17:00\t\t\t0\t0',
    '%T\tTASKPRED', '%F\ttask_pred_id\ttask_id\tpred_task_id\tpred_type\tlag_hr_cnt', '%R\t1\t101\t100\tPR_FS\t0', '%R\t2\t102\t101\tPR_FS\t16', '%E'].join('\r\n');
  const fd = new FormData(); fd.append('projectId', ctx.p1); fd.append('file', new Blob([xer]), 'M126A.xer');
  assert.equal((await site.r('POST', '/api/schedule/import', fd)).s, 403);
  const fd2 = new FormData(); fd2.append('projectId', ctx.p1); fd2.append('file', new Blob([xer]), 'M126A.xer');
  const r = await plan.r('POST', '/api/schedule/import', fd2);
  assert.equal(r.s, 200); assert.equal(r.j.count, 3);
  const acts = (await pm.r('GET', '/api/c/activities?projectId=' + ctx.p1)).j.map(x => x.data);
  const m = acts.find(a => a.code === 'M900');
  assert.equal(m.preds, 'A110 FS+2'); assert.equal(m.isMilestone, true); assert.equal(acts.find(a => a.code === 'A100').progress, 60);
  assert.equal(acts.find(a => a.code === 'A110').wbs, 'Structure');
  // tasks: assignee may update own task status
  const people = (await site.r('GET', '/api/people')).j; const siteId = people.find(p => p.name === 'site').id;
  const task = (await pm.r('POST', '/api/c/tasks', { projectId: ctx.p1, title: 'Submit pour cards', assigneeId: siteId, due: '2026-12-10' })).j.id;
  assert.equal((await site.r('PATCH', '/api/c/tasks/' + task, { status: 'done' })).s, 200);
  assert.equal((await view.r('POST', '/api/c/tasks', { projectId: ctx.p1, title: 'x' })).s, 403);
  const tk = (await pm.r('GET', '/api/c/tasks?projectId=' + ctx.p1)).j.find(x => x.id === task).data;
  assert.equal(tk.assigneeName, 'site'); assert.ok(tk.doneAt);
  // rented equipment hours become cost
  const eq = (await site.r('POST', '/api/c/equipment', { projectId: ctx.p1, name: 'Concrete pump', ownership: 'rented', rateHour: 250 })).j.id;
  assert.equal((await site.r('POST', '/api/c/equiplogs', { projectId: ctx.p1, equipmentId: eq, date: '2026-12-02', hours: 6 })).s, 200);
  const costs = (await aAdmin.r('GET', '/api/c/costs?projectId=' + ctx.p1)).j.map(x => x.data);
  assert.ok(costs.some(c => c.category === 'equipment' && c.amount === 1500));
  for (const k of ['vos', 'cost', 'cashflow', 'schedule', 'stock', 'tasks']) {
    const x = await aAdmin.r('GET', `/api/reports/${k}?projectId=${ctx.p1}&format=xlsx`, undefined, { raw: true });
    assert.equal(x.s, 200, k); assert.equal(x.j.slice(0, 2).toString(), 'PK', k);
  }
  assert.equal((await site.r('GET', `/api/reports/cost?projectId=${ctx.p1}&format=xlsx`)).s, 403);
});

test('reports in PDF and Excel', async () => {
  const { pm } = ctx;
  const x = await pm.r('GET', `/api/ipc/${ctx.ipc}/export?format=xlsx`, undefined, { raw: true });
  assert.equal(x.s, 200); assert.equal(x.j.slice(0, 2).toString(), 'PK');
  for (const k of ['daily&date=2026-11-10', 'monthly&month=2026-11', 'boq', 'delays', 'docs', 'procurement']) {
    const r = await pm.r('GET', `/api/reports/${k.split('&')[0]}?projectId=${ctx.p1}&${k.split('&')[1] || ''}&format=xlsx`, undefined, { raw: true });
    assert.equal(r.s, 200, k); assert.equal(r.j.slice(0, 2).toString(), 'PK', k);
  }
  const html = await pm.r('GET', `/api/ipc/${ctx.ipc}/export?format=html&lang=ar`);
  assert.ok(html.j.includes('مستخلص مقاول باطن')); assert.ok(html.j.includes('Concrete'));
  const pdf = await pm.r('GET', `/api/ipc/${ctx.ipc}/export?format=pdf&lang=en`, undefined, { raw: true });
  assert.equal(pdf.s, 200);
  if ((pdf.h.get('content-type') || '').includes('pdf')) assert.equal(pdf.j.slice(0, 4).toString(), '%PDF');
});

test('files: upload, type filter, download isolation, archive', async () => {
  const { site, aAdmin, bAdmin, view } = ctx;
  const fd = new FormData(); fd.append('projectId', ctx.p1); fd.append('category', 'drawings'); fd.append('file', new Blob(['%PDF-1.4 test']), 'plan.pdf');
  const up = await site.r('POST', '/api/files', fd); assert.equal(up.s, 200); const fid = up.j.ids[0];
  const bad = new FormData(); bad.append('projectId', ctx.p1); bad.append('file', new Blob(['MZ']), 'virus.exe');
  assert.equal((await site.r('POST', '/api/files', bad)).s, 400);
  const vf = new FormData(); vf.append('projectId', ctx.p1); vf.append('file', new Blob(['x']), 'a.pdf');
  assert.equal((await view.r('POST', '/api/files', vf)).s, 403);
  const dl = await aAdmin.r('GET', '/api/files/' + fid, undefined, { raw: true });
  assert.equal(dl.s, 200); assert.equal(dl.j.toString(), '%PDF-1.4 test'); assert.match(dl.h.get('content-disposition'), /attachment/);
  assert.equal((await bAdmin.r('GET', '/api/files/' + fid)).s, 404, 'other company cannot download');
  assert.equal((await site.r('DELETE', '/api/files/' + fid)).s, 403);
  assert.equal((await aAdmin.r('DELETE', '/api/files/' + fid)).s, 200);
});

test('audit trail is append-only and visible to management', async () => {
  const a = await ctx.aAdmin.r('GET', '/api/audit?limit=50');
  assert.equal(a.s, 200); assert.ok(a.j.some(x => x.action === 'approve')); assert.ok(a.j.some(x => x.action === 'ipc_certified'));
  assert.equal((await ctx.site.r('GET', '/api/audit')).s, 403);
  const c = new pg.Client({ connectionString: DB }); await c.connect();
  await assert.rejects(c.query('UPDATE audit SET action=$1', ['tampered']));
  await assert.rejects(c.query('DELETE FROM audit'));
  await c.end();
});

test('lockout after repeated wrong passwords', async () => {
  for (let i = 0; i < 5; i++) await login('view@valencia.qa', 'wrong-password-1');
  const { r } = await login('view@valencia.qa', PW);
  assert.equal(r.s, 423);
});

test('backups and company suspension', async () => {
  const b = await ctx.owner.r('POST', '/api/sa/backups'); assert.equal(b.s, 200);
  const list = (await ctx.owner.r('GET', '/api/sa/backups')).j; assert.ok(list.length >= 1);
  const dl = await ctx.owner.r('GET', '/api/sa/backups/' + list[0].name, undefined, { raw: true });
  assert.equal(dl.j[0], 0x1f); // gzip
  assert.equal((await ctx.owner.r('GET', '/api/sa/backups/..%2F..%2Fetc%2Fpasswd')).s, 404);
  const cs = (await ctx.owner.r('GET', '/api/sa/companies')).j; const uc = cs.find(x => x.name === 'UC');
  assert.equal((await ctx.owner.r('PATCH', '/api/sa/companies/' + uc.id, { active: false })).s, 200);
  assert.equal((await ctx.bAdmin.r('GET', '/api/me')).s, 401, 'suspended company signed out');
});

test('error messages follow the language', async () => {
  const s = new S();
  const ar = await s.r('POST', '/api/login', { email: 'x@y.qa', password: 'nope' }, { lang: 'ar' });
  const en = await s.r('POST', '/api/login', { email: 'x@y.qa', password: 'nope' }, { lang: 'en' });
  assert.match(ar.j.error, /[؀-ۿ]/); assert.equal(en.j.error, 'Wrong email or password.');
});
