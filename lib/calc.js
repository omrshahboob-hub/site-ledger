// Shared calculations used by the server (reports, IPCs) and the browser (screens).
// Plain functions on plain objects, so both sides always agree on the numbers.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SLCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const num = v => { const n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : 0; };
  const r2 = x => Math.round(x * 100) / 100;
  const monthOf = d => String(d || '').slice(0, 7);
  const monthEnd = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
  const todayISO = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Gulf time

  function plannedPct(b, d) {
    if (!b.start || !b.finish) return null;
    const s = Date.parse(b.start), e = Date.parse(b.finish), t = Date.parse(d);
    if (!(e > s)) return t >= e ? 1 : 0;
    return Math.max(0, Math.min(1, (t - s) / (e - s)));
  }

  // progress of one BOQ item
  function itemStats(b, entries, proc, day) {
    day = day || todayISO();
    let exec = 0, pend = 0, siteDel = 0;
    for (const e of entries) {
      if (e.boqId !== b.id) continue;
      if (e.type === 'qty' && e.status === 'approved') exec += num(e.actual);
      else if (e.type === 'qty' && e.status === 'pending') pend += num(e.actual);
      else if (e.type === 'material' && e.status === 'approved') siteDel += num(e.actual);
    }
    let delivered = siteDel, ordered = 0, poCost = 0;
    for (const p of proc) { if (p.boqId !== b.id || p.status === 'cancelled') continue; delivered += num(p.qtyDelivered); ordered += num(p.qtyOrdered); poCost += num(p.qtyOrdered) * num(p.unitPrice); }
    const qty = num(b.qty), rate = num(b.rate);
    return { exec, pend, delivered, ordered, poCost, qty, rate, value: qty * rate, earned: Math.min(exec, qty) * rate,
      over: Math.max(0, exec - qty), actPct: qty ? exec / qty : 0, plPct: plannedPct(b, day), avgBuy: ordered ? poCost / ordered : null };
  }

  function projectTotals(boq, entries, proc, day) {
    day = day || todayISO();
    let value = 0, earned = 0, planned = 0, hasPlan = 0;
    for (const b of boq) { const st = itemStats(b, entries, proc, day); value += st.value; earned += st.earned; if (st.plPct != null) { planned += st.value * st.plPct; hasPlan += st.value; } }
    const m = monthOf(day), byId = Object.fromEntries(boq.map(b => [b.id, b]));
    let monthVar = 0;
    for (const e of entries) if (e.status === 'approved' && e.type === 'qty' && monthOf(e.date) === m && e.planned != null && e.planned !== '' && byId[e.boqId]) monthVar += (num(e.planned) - num(e.actual)) * num(byId[e.boqId].rate);
    return { value, earned, planned, hasPlan, monthVar, pending: entries.filter(e => e.status === 'pending').length,
      spi: planned ? earned / planned : null, progress: value ? earned / value : 0, plannedProgress: hasPlan ? planned / hasPlan : null };
  }

  // planned vs earned value over time
  function sCurve(boq, entries, points) {
    points = points || 40;
    const dated = boq.filter(b => b.start && b.finish);
    const starts = dated.map(b => Date.parse(b.start)).concat(entries.map(e => Date.parse(e.date)).filter(isFinite));
    if (!starts.length) return null;
    const ends = dated.map(b => Date.parse(b.finish)).concat([Date.now()]);
    const t0 = Math.min(...starts), t1 = Math.max(...ends), byId = Object.fromEntries(boq.map(b => [b.id, b]));
    const qtyE = entries.filter(e => e.status === 'approved' && e.type === 'qty' && byId[e.boqId]).sort((a, b) => a.date < b.date ? -1 : 1);
    const out = [];
    for (let i = 0; i <= points; i++) {
      const t = t0 + (t1 - t0) * i / points, d = new Date(t).toISOString().slice(0, 10);
      let pl = 0, ac = 0;
      for (const b of boq) { const pp = plannedPct(b, d); if (pp != null) pl += num(b.qty) * num(b.rate) * pp; }
      for (const e of qtyE) { if (e.date > d) break; ac += num(e.actual) * num(byId[e.boqId].rate); }
      out.push({ t, d, planned: pl, actual: t <= Date.now() ? ac : null });
    }
    return { t0, t1, points: out };
  }

  // Interim Payment Certificate for one subcontractor and month.
  // prevIpc: the latest certified IPC before this month (its snapshot fixes "previous" quantities).
  // party 'owner': main-contract certificate to the client (all items, contract rates, project retention)
  // otherwise: subcontractor certificate (items assigned to sub, subcontract rate when set)
  function ipc({ project, sub, boq, entries, month, prevIpc, deductions, tolerance, party }) {
    const owner = party === 'owner';
    const end = monthEnd(month), items = owner ? boq : boq.filter(b => b.subId === sub.id);
    const rateOf = b => owner ? num(b.rate) : (num(b.subRate) > 0 ? num(b.subRate) : num(b.rate));
    const prevRows = prevIpc && prevIpc.snapshot ? Object.fromEntries(prevIpc.snapshot.rows.map(r => [r.boqId, r])) : null;
    const startOfMonth = month + '-01', tol = num(tolerance != null ? tolerance : (project && project.tolerance) || 3) / 100;
    const rows = items.map(b => {
      let cumAll = 0, before = 0;
      for (const e of entries) {
        if (e.boqId !== b.id || e.status !== 'approved' || e.type !== 'qty' || !e.date || e.date > end) continue;
        cumAll += num(e.actual); if (e.date < startOfMonth) before += num(e.actual);
      }
      const prev = prevRows ? num(prevRows[b.id] && prevRows[b.id].cumQty) : before;
      const rate = rateOf(b), qty = num(b.qty);
      const cur = cumAll - prev;
      return { boqId: b.id, code: b.code || '', desc: b.desc || '', unit: b.unit || '', contractQty: qty, rate, vo: !!b.voId,
        prevQty: r2(prev), curQty: r2(cur), cumQty: r2(cumAll), prevValue: r2(prev * rate), curValue: r2(cur * rate), cumValue: r2(cumAll * rate),
        pctComplete: qty ? cumAll / qty : 0, over: qty > 0 && cumAll > qty * (1 + tol) };
    });
    const sum = k => r2(rows.reduce((a, r) => a + r[k], 0));
    const grossCum = sum('cumValue'), grossPrev = sum('prevValue'), grossCur = r2(grossCum - grossPrev);
    const has = v => v != null && v !== '';
    const retPct = owner ? num(has(project && project.ownerRetention) ? project.ownerRetention : 10) / 100
      : num(has(sub.retention) ? sub.retention : (project && has(project.retentionDefault) ? project.retentionDefault : 10)) / 100;
    const advPct = owner ? num(project && project.ownerAdvance) / 100 : num(sub.advanceRecovery) / 100;
    const ded = (deductions || []).filter(x => x && num(x.amount)).map(x => ({ desc: String(x.desc || ''), amount: r2(num(x.amount)) }));
    const dedCur = r2(ded.reduce((a, x) => a + x.amount, 0));
    const prevT = prevIpc && prevIpc.snapshot ? prevIpc.snapshot.totals : null;
    const dedPrev = prevT ? num(prevT.deductionsCum) : 0;
    const retCum = r2(grossCum * retPct), advCum = r2(grossCum * advPct), dedCum = r2(dedPrev + dedCur);
    const netCum = r2(grossCum - retCum - advCum - dedCum);
    const netPrev = prevT ? num(prevT.netCum) : r2(grossPrev - grossPrev * retPct - grossPrev * advPct);
    return {
      month, periodEnd: end, rows,
      totals: { contractValue: r2(rows.reduce((a, r) => a + r.contractQty * r.rate, 0)), grossCum, grossPrev, grossCur,
        retentionPct: retPct, retentionCum: retCum, retentionCur: r2(retCum - (prevT ? num(prevT.retentionCum) : grossPrev * retPct)),
        advancePct: advPct, advanceCum: advCum, deductions: ded, deductionsCur: dedCur, deductionsCum: dedCum,
        netCum, netPrev: r2(netPrev), netDue: r2(netCum - netPrev) },
      overItems: rows.filter(r => r.over).length
    };
  }

  // ---------- budget & cost ----------
  const COST_CATS = ['material', 'labor', 'subcontract', 'equipment', 'overhead', 'other'];
  function costSummary({ boq, costs, entries, proc, vos }) {
    const byItem = {}, byCat = Object.fromEntries(COST_CATS.map(c => [c, 0]));
    let actual = 0, unallocated = 0;
    for (const c of costs) { const a = num(c.amount); actual += a; byCat[c.category || 'other'] = (byCat[c.category || 'other'] || 0) + a; if (c.boqId) byItem[c.boqId] = (byItem[c.boqId] || 0) + a; else unallocated += a; }
    let revenue = 0, budget = 0, etc = 0, earned = 0, committed = 0;
    const rows = boq.map(b => {
      const st = itemStats(b, entries, proc), bud = num(b.qty) * num(b.budgetRate), rev = num(b.qty) * num(b.rate);
      const act = byItem[b.id] || 0, prog = Math.min(1, st.actPct);
      const subCommit = b.subId ? num(b.qty) * (num(b.subRate) > 0 ? num(b.subRate) : 0) : 0;
      const itemEtc = bud ? Math.max(0, bud * (1 - prog)) : 0;
      revenue += rev; budget += bud; etc += itemEtc; earned += st.earned; committed += st.poCost + subCommit;
      return { boqId: b.id, code: b.code || '', desc: b.desc || '', revenue: rev, budget: bud, actual: act, progress: prog, earnedBudget: bud * prog,
        variance: bud * prog - act, eac: act + itemEtc, margin: rev - (act + itemEtc), over: bud > 0 && act > bud * prog * 1.05 && act > 0 };
    });
    const approvedVO = (vos || []).filter(v => v.kind !== 'claim' && v.status === 'approved').reduce((a, v) => a + num(v.approvedAmount), 0);
    const pendingVO = (vos || []).filter(v => ['draft', 'submitted'].includes(v.status)).reduce((a, v) => a + num(v.submittedAmount), 0);
    const eac = actual + etc;
    return { rows, byCat, actual, unallocated, revenue, budget, etc, eac, earned, committed, approvedVO, pendingVO,
      margin: revenue - eac, marginPct: revenue ? (revenue - eac) / revenue : null, cpi: actual ? rows.reduce((a, r) => a + r.earnedBudget, 0) / actual : null };
  }

  // ---------- cash flow ----------
  function cashflow(invoices, months) {
    const m = {};
    const slot = k => (m[k] = m[k] || { month: k, inPaid: 0, outPaid: 0, inDue: 0, outDue: 0 });
    for (const v of invoices) {
      if (v.status === 'cancelled') continue;
      const amt = num(v.amount), paid = Math.min(amt, num(v.paid)), rest = amt - paid, dir = v.direction === 'in' ? 'in' : 'out';
      if (paid > 0) slot(monthOf(v.paidDate || v.date || todayISO()))[dir + 'Paid'] += paid;
      if (rest > 0.005) { const due = v.due || v.date || todayISO(); slot(monthOf(due < todayISO() ? todayISO() : due))[dir + 'Due'] += rest; }
    }
    const list = Object.values(m).sort((a, b) => a.month < b.month ? -1 : 1);
    let cum = 0;
    for (const r of list) { r.net = r.inPaid + r.inDue - r.outPaid - r.outDue; cum += r.net; r.cum = cum; }
    const open = d => invoices.filter(v => v.direction === d && v.status !== 'cancelled').reduce((a, v) => a + Math.max(0, num(v.amount) - num(v.paid)), 0);
    const overdue = d => invoices.filter(v => v.direction === d && v.status !== 'cancelled' && v.due && v.due < todayISO()).reduce((a, v) => a + Math.max(0, num(v.amount) - num(v.paid)), 0);
    return { months: months ? list.slice(-months) : list, receivable: open('in'), payable: open('out'), overdueIn: overdue('in'), overdueOut: overdue('out') };
  }

  // ---------- schedule (critical path on calendar days) ----------
  const dnum = d => Math.round(Date.parse(d) / 864e5);
  const dstr = n => new Date(n * 864e5).toISOString().slice(0, 10);
  function parsePreds(s) {
    return String(s || '').split(/[,;\n]+/).map(x => x.trim()).filter(Boolean).map(x => {
      const m = /^(\S+?)(?:\s*[: ]\s*)?(FS|SS|FF|SF)?\s*([+-]\s*\d+)?\s*d?$/i.exec(x);
      return m ? { code: m[1], type: (m[2] || 'FS').toUpperCase(), lag: m[3] ? parseInt(m[3].replace(/\s/g, ''), 10) : 0 } : null;
    }).filter(Boolean);
  }
  function cpm(acts) {
    const A = acts.filter(a => a.start && a.finish).map(a => ({ id: a.id, code: a.code || a.id, s: dnum(a.start), dur: Math.max(0, dnum(a.finish) - dnum(a.start)), preds: parsePreds(a.preds) }));
    const by = Object.fromEntries(A.map(a => [a.code, a]));
    for (const a of A) { a.preds = a.preds.filter(p => by[p.code] && by[p.code] !== a); a.succ = []; }
    for (const a of A) for (const p of a.preds) by[p.code].succ.push({ a, type: p.type, lag: p.lag });
    // topological order (ignore cycles)
    const order = [], seen = {}, temp = {};
    const visit = a => { if (seen[a.code] || temp[a.code]) return; temp[a.code] = 1; for (const p of a.preds) visit(by[p.code]); temp[a.code] = 0; seen[a.code] = 1; order.push(a); };
    A.forEach(visit);
    for (const a of order) {
      let es = a.s; // planned start acts as 'start no earlier than'
      for (const p of a.preds) { const b = by[p.code]; const v = p.type === 'SS' ? b.es + p.lag : p.type === 'FF' ? b.ef + p.lag - a.dur : p.type === 'SF' ? b.es + p.lag - a.dur : b.ef + p.lag; es = Math.max(es, v); }
      a.es = isFinite(es) ? es : a.s; a.ef = a.es + a.dur;
    }
    const finish = A.length ? Math.max(...A.map(a => a.ef)) : null;
    for (const a of order.slice().reverse()) {
      let lf = a.succ.length ? Infinity : finish;
      for (const s of a.succ) { const v = s.type === 'SS' ? s.a.ls - s.lag + a.dur : s.type === 'FF' ? s.a.lf - s.lag : s.type === 'SF' ? s.a.lf - s.lag + a.dur - s.a.dur : s.a.ls - s.lag; lf = Math.min(lf, v); }
      a.lf = isFinite(lf) ? lf : finish; a.ls = a.lf - a.dur; a.tf = a.ls - a.es;
    }
    const out = {};
    for (const a of A) out[a.id] = { es: dstr(a.es), ef: dstr(a.ef), ls: dstr(a.ls), lf: dstr(a.lf), tf: a.tf, critical: a.tf <= 0 };
    return { byId: out, finish: finish != null ? dstr(finish) : null };
  }

  // ---------- stores ----------
  function stockBalance(moves) {
    const m = {};
    for (const x of moves) {
      const k = String(x.material || '').trim().toLowerCase() + '|' + String(x.unit || '').trim().toLowerCase();
      const r = m[k] = m[k] || { material: x.material, unit: x.unit || '', inQty: 0, outQty: 0, balance: 0, last: '' };
      const q = num(x.qty);
      if (x.move === 'in' || x.move === 'return') r.inQty += q; else if (x.move === 'out') r.outQty += q;
      r.balance += x.move === 'out' ? -q : x.move === 'adjust' ? q : q;
      if ((x.date || '') > r.last) r.last = x.date || '';
    }
    return Object.values(m).sort((a, b) => String(a.material).localeCompare(String(b.material)));
  }

  return { num, r2, monthOf, monthEnd, todayISO, plannedPct, itemStats, projectTotals, sCurve, ipc, COST_CATS, costSummary, cashflow, parsePreds, cpm, stockBalance };
});
