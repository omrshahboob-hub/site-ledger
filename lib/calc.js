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
  function ipc({ project, sub, boq, entries, month, prevIpc, deductions, tolerance }) {
    const end = monthEnd(month), items = boq.filter(b => b.subId === sub.id);
    const prevRows = prevIpc && prevIpc.snapshot ? Object.fromEntries(prevIpc.snapshot.rows.map(r => [r.boqId, r])) : null;
    const startOfMonth = month + '-01', tol = num(tolerance != null ? tolerance : (project && project.tolerance) || 3) / 100;
    const rows = items.map(b => {
      let cumAll = 0, before = 0;
      for (const e of entries) {
        if (e.boqId !== b.id || e.status !== 'approved' || e.type !== 'qty' || !e.date || e.date > end) continue;
        cumAll += num(e.actual); if (e.date < startOfMonth) before += num(e.actual);
      }
      const prev = prevRows ? num(prevRows[b.id] && prevRows[b.id].cumQty) : before;
      const rate = num(b.rate), qty = num(b.qty);
      const cur = cumAll - prev;
      return { boqId: b.id, code: b.code || '', desc: b.desc || '', unit: b.unit || '', contractQty: qty, rate,
        prevQty: r2(prev), curQty: r2(cur), cumQty: r2(cumAll), prevValue: r2(prev * rate), curValue: r2(cur * rate), cumValue: r2(cumAll * rate),
        pctComplete: qty ? cumAll / qty : 0, over: qty > 0 && cumAll > qty * (1 + tol) };
    });
    const sum = k => r2(rows.reduce((a, r) => a + r[k], 0));
    const grossCum = sum('cumValue'), grossPrev = sum('prevValue'), grossCur = r2(grossCum - grossPrev);
    const retPct = num(sub.retention != null && sub.retention !== '' ? sub.retention : (project && project.retentionDefault != null && project.retentionDefault !== '' ? project.retentionDefault : 10)) / 100;
    const advPct = num(sub.advanceRecovery) / 100;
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

  return { num, r2, monthOf, monthEnd, todayISO, plannedPct, itemStats, projectTotals, sCurve, ipc };
});
