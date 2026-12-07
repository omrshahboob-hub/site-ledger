'use strict';
// Report models (one structure) rendered to PDF (via HTML) and Excel.
const ExcelJS = require('exceljs');
const C = require('./calc');
const { embeddedFonts } = require('./pdf');

const T = {
  ar: {
    project: 'المشروع', client: 'المالك', consultant: 'الاستشاري', contractor: 'المقاول', sub: 'المقاول الباطن', period: 'الفترة', ipcNo: 'رقم المستخلص',
    status: 'الحالة', draft: 'مسودة', certified: 'معتمد', date: 'التاريخ', generated: 'تاريخ الإصدار', currency: 'العملة',
    code: 'الكود', desc: 'الوصف', unit: 'الوحدة', contractQty: 'كمية العقد', rate: 'السعر', prevQty: 'السابق', curQty: 'الحالي', cumQty: 'التراكمي',
    prevValue: 'قيمة السابق', curValue: 'قيمة الحالي', cumValue: 'قيمة التراكمي', pct: 'نسبة الإنجاز', total: 'الإجمالي',
    ipcTitle: 'مستخلص مقاول باطن', ipcSummary: 'ملخص المستخلص', grossCum: 'إجمالي الأعمال المنفّذة (تراكمي)', grossPrev: 'ناقص: الأعمال السابقة',
    grossCur: 'قيمة أعمال الفترة', retention: 'المحتجزات', advance: 'استرداد الدفعة المقدمة', deductions: 'الخصومات', deductionsCum: 'الخصومات (تراكمي)',
    netCum: 'صافي المستحق (تراكمي)', netPrev: 'ناقص: المستخلصات السابقة', netDue: 'صافي المستحق لهذه الفترة', cumulative: 'تراكمي',
    preparedBy: 'إعداد: المكتب الفني', checkedBy: 'مراجعة: مدير المشروع', approvedBy: 'اعتماد: الإدارة', name: 'الاسم', signature: 'التوقيع',
    over: 'تجاوز كمية العقد', dailyTitle: 'التقرير اليومي للموقع', monthlyTitle: 'تقرير التقدّم الشهري', delaysTitle: 'سجل التأخيرات والتوقفات',
    docsTitle: 'سجل المستندات والمراسلات', boqTitle: 'جدول الكميات والتقدّم', procTitle: 'سجل المشتريات والتوريد',
    quantities: 'الكميات المنفّذة', materials: 'المواد الموردة للموقع', labor: 'العمالة', equipment: 'المعدات', delays: 'التأخيرات والتوقفات', notes: 'ملاحظات',
    item: 'البند', planned: 'المخطط', actual: 'الفعلي', count: 'العدد', hours: 'الساعات', source: 'المصدر', by: 'بواسطة', none: 'لا يوجد',
    pending: 'بانتظار الاعتماد', approved: 'معتمد', rejected: 'مرفوض', kpis: 'المؤشرات الرئيسية', contractValue: 'قيمة العقد', earned: 'المنفّذ المعتمد',
    plannedValue: 'المخطط حتى تاريخه', spi: 'مؤشر الأداء الزمني SPI', progress: 'نسبة الإنجاز الفعلية', plannedProgress: 'نسبة الإنجاز المخططة',
    entriesMonth: 'إدخالات الشهر', laborAvg: 'متوسط العمالة اليومية', delayHours: 'ساعات التوقف', openDocs: 'مستندات مفتوحة', lateDocs: 'متأخرة الرد',
    ref: 'الرقم', kind: 'النوع', rev: 'المراجعة', title: 'العنوان', from: 'من', to: 'إلى', due: 'مهلة الرد', repliedAt: 'تاريخ الرد', voRef: 'أمر التغيير',
    poNo: 'رقم أمر الشراء', material: 'المادة', supplier: 'المورد', ordered: 'المطلوب', delivered: 'المورَّد', unitPrice: 'سعر الوحدة', value: 'القيمة',
    exec: 'المنفّذ', remaining: 'المتبقي', start: 'البداية', finish: 'النهاية', section: 'القسم', progressByItem: 'التقدّم حسب البند',
    docsSummary: 'المستندات والمراسلات', procSummary: 'المشتريات', subsSummary: 'الأعمال حسب المقاول الباطن', note: 'ملاحظة', reason: 'السبب / الوصف',
    ownerIpcTitle: 'مستخلص المقاول الرئيسي (المالك)', vosTitle: 'سجل أوامر التغيير والمطالبات', costTitle: 'تقرير الميزانية والتكلفة', cashTitle: 'التدفق النقدي والفواتير',
    scheduleTitle: 'الجدول الزمني', stockTitle: 'رصيد المخازن', tasksTitle: 'سجل المهام', vo: 'أمر تغيير', claim: 'مطالبة', submitted: 'المقدم', approvedAmt: 'المعتمد',
    daysReq: 'أيام مطلوبة', daysAppr: 'أيام معتمدة', initiatedBy: 'بطلب من', budget: 'الميزانية', actual: 'الفعلي', revenue: 'الإيراد (قيمة العقد)', eac: 'التكلفة المتوقعة عند الانتهاء',
    margin: 'الربح المتوقع', earnedBudget: 'الميزانية المستحقة', costVar: 'فرق التكلفة', category: 'البند المحاسبي', inPaid: 'محصّل', outPaid: 'مدفوع', inDue: 'متوقع تحصيله',
    outDue: 'متوقع دفعه', net: 'الصافي', cum: 'التراكمي', receivable: 'مستحقات لنا', payable: 'مستحقات علينا', activity: 'النشاط', wbs: 'WBS', duration: 'المدة (يوم)',
    blFinish: 'نهاية خط الأساس', tf: 'الفائض الكلي', critical: 'حرج', inQty: 'وارد', outQty: 'منصرف', balance: 'الرصيد', assignee: 'المسؤول', priority: 'الأولوية',
    revisedContract: 'قيمة العقد المعدّلة', approvedVO: 'أوامر تغيير معتمدة', pendingVO: 'أوامر تغيير قيد الاعتماد', projectFinish: 'تاريخ الانتهاء المتوقع'
  },
  en: {
    project: 'Project', client: 'Client', consultant: 'Consultant', contractor: 'Contractor', sub: 'Subcontractor', period: 'Period', ipcNo: 'IPC No.',
    status: 'Status', draft: 'Draft', certified: 'Certified', date: 'Date', generated: 'Issued', currency: 'Currency',
    code: 'Code', desc: 'Description', unit: 'Unit', contractQty: 'Contract qty', rate: 'Rate', prevQty: 'Previous', curQty: 'This period', cumQty: 'Cumulative',
    prevValue: 'Previous value', curValue: 'This period value', cumValue: 'Cumulative value', pct: '% complete', total: 'Total',
    ipcTitle: 'Subcontractor Interim Payment Certificate', ipcSummary: 'Certificate summary', grossCum: 'Gross value of work done (cumulative)', grossPrev: 'Less: previous work',
    grossCur: 'Value of work this period', retention: 'Retention', advance: 'Advance payment recovery', deductions: 'Deductions', deductionsCum: 'Deductions (cumulative)',
    netCum: 'Net amount (cumulative)', netPrev: 'Less: previous certificates', netDue: 'Net amount due this period', cumulative: 'cumulative',
    preparedBy: 'Prepared by: Technical Office', checkedBy: 'Checked by: Project Manager', approvedBy: 'Approved by: Management', name: 'Name', signature: 'Signature',
    over: 'Exceeds contract qty', dailyTitle: 'Daily Site Report', monthlyTitle: 'Monthly Progress Report', delaysTitle: 'Delay & Disruption Register',
    docsTitle: 'Document & Correspondence Register', boqTitle: 'Bill of Quantities & Progress', procTitle: 'Procurement & Delivery Register',
    quantities: 'Quantities executed', materials: 'Materials delivered to site', labor: 'Manpower', equipment: 'Equipment', delays: 'Delays & stoppages', notes: 'Notes',
    item: 'Item', planned: 'Planned', actual: 'Actual', count: 'Count', hours: 'Hours', source: 'Source', by: 'By', none: 'None',
    pending: 'Pending', approved: 'Approved', rejected: 'Rejected', kpis: 'Key indicators', contractValue: 'Contract value', earned: 'Earned (approved)',
    plannedValue: 'Planned to date', spi: 'Schedule performance index (SPI)', progress: 'Actual progress', plannedProgress: 'Planned progress',
    entriesMonth: 'Entries this month', laborAvg: 'Average daily manpower', delayHours: 'Stoppage hours', openDocs: 'Open documents', lateDocs: 'Overdue replies',
    ref: 'Ref', kind: 'Type', rev: 'Rev', title: 'Title', from: 'From', to: 'To', due: 'Reply due', repliedAt: 'Replied', voRef: 'Variation',
    poNo: 'PO No.', material: 'Material', supplier: 'Supplier', ordered: 'Ordered', delivered: 'Delivered', unitPrice: 'Unit price', value: 'Value',
    exec: 'Executed', remaining: 'Remaining', start: 'Start', finish: 'Finish', section: 'Section', progressByItem: 'Progress by item',
    docsSummary: 'Documents & correspondence', procSummary: 'Procurement', subsSummary: 'Work by subcontractor', note: 'Note', reason: 'Reason / description',
    ownerIpcTitle: 'Main Contract Interim Payment Certificate', vosTitle: 'Variations & Claims Register', costTitle: 'Budget & Cost Report', cashTitle: 'Cash Flow & Invoices',
    scheduleTitle: 'Project Schedule', stockTitle: 'Stock Balance', tasksTitle: 'Task Register', vo: 'Variation', claim: 'Claim', submitted: 'Submitted', approvedAmt: 'Approved',
    daysReq: 'Days requested', daysAppr: 'Days approved', initiatedBy: 'Initiated by', budget: 'Budget', actual: 'Actual', revenue: 'Revenue (contract value)', eac: 'Estimate at completion',
    margin: 'Forecast margin', earnedBudget: 'Earned budget', costVar: 'Cost variance', category: 'Cost category', inPaid: 'Received', outPaid: 'Paid', inDue: 'To receive',
    outDue: 'To pay', net: 'Net', cum: 'Cumulative', receivable: 'Receivable', payable: 'Payable', activity: 'Activity', wbs: 'WBS', duration: 'Duration (d)',
    blFinish: 'Baseline finish', tf: 'Total float', critical: 'Critical', inQty: 'In', outQty: 'Out', balance: 'Balance', assignee: 'Assignee', priority: 'Priority',
    revisedContract: 'Revised contract value', approvedVO: 'Approved variations', pendingVO: 'Pending variations', projectFinish: 'Forecast finish'
  }
};
const TYPE = { ar: { qty: 'كمية منفّذة', material: 'توريد مواد', labor: 'عمالة', equip: 'معدات', delay: 'تأخير / توقف', note: 'ملاحظة' },
  en: { qty: 'Quantity', material: 'Material delivery', labor: 'Manpower', equip: 'Equipment', delay: 'Delay / stoppage', note: 'Note' } };
const SRC = { ar: { manual: 'يدوي', whatsapp: 'واتساب', email: 'إيميل', telegram: 'تليجرام' }, en: { manual: 'Manual', whatsapp: 'WhatsApp', email: 'Email', telegram: 'Telegram' } };
const DOCK = { ar: { letter_in: 'خطاب وارد', letter_out: 'خطاب صادر', drawing: 'رسم عقد / تصميم', shop: 'رسم تنفيذي', submittal: 'اعتماد مواد', rfi: 'استفسار فني RFI', ncr: 'عدم مطابقة NCR', wir: 'طلب استلام أعمال WIR', mir: 'طلب استلام مواد MIR', mom: 'محضر اجتماع', vo: 'أمر تغيير', other: 'أخرى' },
  en: { letter_in: 'Incoming letter', letter_out: 'Outgoing letter', drawing: 'Contract drawing', shop: 'Shop drawing', submittal: 'Material submittal', rfi: 'RFI', ncr: 'NCR', wir: 'WIR', mir: 'MIR', mom: 'Minutes of meeting', vo: 'Variation order', other: 'Other' } };
const DST = { ar: { draft: 'مسودة', submitted: 'مُقدَّم', review: 'تحت المراجعة', A: 'معتمد A', B: 'معتمد بملاحظات B', C: 'يعاد التقديم C', D: 'مرفوض D', answered: 'تم الرد', info: 'للعلم', closed: 'مغلق' },
  en: { draft: 'Draft', submitted: 'Submitted', review: 'Under review', A: 'Approved A', B: 'Approved as noted B', C: 'Revise & resubmit C', D: 'Rejected D', answered: 'Answered', info: 'For information', closed: 'Closed' } };
const PST = { ar: { ordered: 'مطلوب', partial: 'توريد جزئي', delivered: 'تم التوريد', cancelled: 'ملغي' }, en: { ordered: 'Ordered', partial: 'Partly delivered', delivered: 'Delivered', cancelled: 'Cancelled' } };

const num = C.num;
const boqLabel = b => b ? (b.code ? b.code + ' · ' : '') + (b.desc || '') : '—';

function header(L, ctx, extra) {
  const p = ctx.project;
  return [[L.project, p.name + (p.code ? ` (${p.code})` : '')], p.client && [L.client, p.client], p.consultant && [L.consultant, p.consultant], ...(extra || [])].filter(Boolean);
}

// ---------- models ----------
function ipcModel(ctx, ipcRec, calc, lang) {
  const L = T[lang], t = calc.totals, cur = ctx.project.currency || 'QAR', owner = ctx.party === 'owner';
  return {
    title: owner ? L.ownerIpcTitle : L.ipcTitle, landscape: true, lang, company: ctx.company, currency: cur,
    meta: header(L, ctx, [owner ? [L.contractor, ctx.project.contractor || (ctx.company && ctx.company.name) || ''] : [L.sub, ctx.sub.name], [L.ipcNo, ipcRec ? String(ipcRec.no).padStart(3, '0') : '—'], [L.period, `${calc.month} (${L.to.toLowerCase()} ${calc.periodEnd})`],
      [L.status, ipcRec && ipcRec.status === 'certified' ? L.certified : L.draft]]),
    sections: [{
      table: { cols: [
        { k: 'code', l: L.code, w: 8 }, { k: 'desc', l: L.desc, w: 30 }, { k: 'unit', l: L.unit, w: 6 }, { k: 'contractQty', l: L.contractQty, t: 'qty' },
        { k: 'rate', l: L.rate, t: 'money' }, { k: 'prevQty', l: L.prevQty, t: 'qty' }, { k: 'curQty', l: L.curQty, t: 'qty' }, { k: 'cumQty', l: L.cumQty, t: 'qty' },
        { k: 'pctComplete', l: L.pct, t: 'pct' }, { k: 'prevValue', l: L.prevValue, t: 'money' }, { k: 'curValue', l: L.curValue, t: 'money' }, { k: 'cumValue', l: L.cumValue, t: 'money' }],
        rows: calc.rows.map(r => ({ ...r, _flag: r.over ? L.over : null })),
        totals: { desc: L.total, prevValue: t.grossPrev, curValue: t.grossCur, cumValue: t.grossCum } }
    }, {
      heading: L.ipcSummary,
      summary: [
        [L.grossCum, t.grossCum], [L.grossPrev, -t.grossPrev], [L.grossCur, t.grossCur, 'sub'],
        [`${L.retention} ${(t.retentionPct * 100).toFixed(1)}% (${L.cumulative})`, -t.retentionCum],
        t.advancePct ? [`${L.advance} ${(t.advancePct * 100).toFixed(1)}% (${L.cumulative})`, -t.advanceCum] : null,
        ...t.deductions.map(d => [`${L.deductions}: ${d.desc}`, -d.amount]),
        t.deductionsCum - t.deductionsCur ? [`${L.deductionsCum} — ${lang === 'en' ? 'previous' : 'السابقة'}`, -(t.deductionsCum - t.deductionsCur)] : null,
        [L.netCum, t.netCum, 'sub'], [L.netPrev, -t.netPrev], [L.netDue, t.netDue, 'grand']
      ].filter(Boolean)
    }],
    signatures: [L.preparedBy, L.checkedBy, L.approvedBy], L
  };
}

function dailyModel(ctx, day, lang) {
  const L = T[lang], b = id => ctx.boq.find(x => x.id === id), s = id => ctx.subs.find(x => x.id === id);
  const list = ctx.entries.filter(e => e.date === day && e.status !== 'rejected');
  const st = e => L[e.status || 'pending'];
  const of = type => list.filter(e => e.type === type);
  const sec = (heading, rows, cols) => ({ heading, table: rows.length ? { cols, rows } : null, empty: L.none });
  return {
    title: L.dailyTitle, lang, company: ctx.company, meta: header(L, ctx, [[L.date, day]]),
    sections: [
      sec(L.quantities, of('qty').map(e => ({ item: boqLabel(b(e.boqId)), sub: (s(e.subId) || {}).name || '', planned: e.planned, actual: e.actual, unit: e.unit || (b(e.boqId) || {}).unit || '', status: st(e), note: e.note || '' })),
        [{ k: 'item', l: L.item, w: 30 }, { k: 'sub', l: L.sub }, { k: 'planned', l: L.planned, t: 'qty' }, { k: 'actual', l: L.actual, t: 'qty' }, { k: 'unit', l: L.unit }, { k: 'status', l: L.status }, { k: 'note', l: L.note, w: 24 }]),
      sec(L.materials, of('material').map(e => ({ item: boqLabel(b(e.boqId)), actual: e.actual, unit: e.unit || '', status: st(e), note: e.note || '' })),
        [{ k: 'item', l: L.item, w: 30 }, { k: 'actual', l: L.actual, t: 'qty' }, { k: 'unit', l: L.unit }, { k: 'status', l: L.status }, { k: 'note', l: L.note, w: 30 }]),
      sec(L.labor, of('labor').map(e => ({ sub: (s(e.subId) || {}).name || '—', count: e.labor, status: st(e), note: e.note || '' })),
        [{ k: 'sub', l: L.sub, w: 26 }, { k: 'count', l: L.count, t: 'qty' }, { k: 'status', l: L.status }, { k: 'note', l: L.note, w: 36 }]),
      sec(L.equipment, of('equip').map(e => ({ item: e.equipment || e.note || '', sub: (s(e.subId) || {}).name || '', status: st(e), note: e.note || '' })),
        [{ k: 'item', l: L.equipment, w: 26 }, { k: 'sub', l: L.sub }, { k: 'status', l: L.status }, { k: 'note', l: L.note, w: 30 }]),
      sec(L.delays, of('delay').map(e => ({ sub: (s(e.subId) || {}).name || '—', item: boqLabel(b(e.boqId)), hours: e.delayHours, status: st(e), note: e.note || '' })),
        [{ k: 'sub', l: L.sub }, { k: 'item', l: L.item, w: 24 }, { k: 'hours', l: L.hours, t: 'qty' }, { k: 'status', l: L.status }, { k: 'note', l: L.reason, w: 30 }]),
      sec(L.notes, of('note').map(e => ({ note: e.note || '', by: e.sender || e.byName || '', source: SRC[lang][e.source] || '' })),
        [{ k: 'note', l: L.note, w: 60 }, { k: 'by', l: L.by }, { k: 'source', l: L.source }])
    ],
    signatures: [lang === 'en' ? 'Site Engineer' : 'مهندس الموقع', lang === 'en' ? 'Project Manager' : 'مدير المشروع'], L
  };
}

function monthlyModel(ctx, month, lang) {
  const L = T[lang], end = C.monthEnd(month), day = end < C.todayISO() ? end : C.todayISO();
  const asOf = ctx.entries.filter(e => e.date && e.date <= end);
  const tot = C.projectTotals(ctx.boq, asOf, ctx.proc, day);
  const inMonth = ctx.entries.filter(e => C.monthOf(e.date) === month && e.status === 'approved');
  const labor = inMonth.filter(e => e.type === 'labor'), days = new Set(labor.map(e => e.date)).size;
  const delayH = inMonth.filter(e => e.type === 'delay').reduce((a, e) => a + num(e.delayHours), 0);
  const live = ctx.docs.filter(d => !d.superseded), open = live.filter(d => ['draft', 'submitted', 'review'].includes(d.status || 'submitted'));
  const late = open.filter(d => d.due && d.due < day);
  const money = ctx.project.currency || 'QAR';
  const bySub = ctx.subs.map(s => { const items = ctx.boq.filter(b => b.subId === s.id); let v = 0, e = 0; for (const b of items) { const st = C.itemStats(b, asOf, ctx.proc, day); v += st.value; e += st.earned; } return { sub: s.name, value: v, earned: e, pct: v ? e / v : 0 }; }).filter(x => x.value);
  return {
    title: L.monthlyTitle, landscape: true, lang, company: ctx.company, currency: money, meta: header(L, ctx, [[L.period, `${month} (${L.to.toLowerCase()} ${end})`]]),
    sections: [
      { heading: L.kpis, kpis: [[L.contractValue, tot.value, 'money'], [L.earned, tot.earned, 'money'], [L.plannedValue, tot.hasPlan ? tot.planned : null, 'money'],
        [L.progress, tot.progress, 'pct'], [L.plannedProgress, tot.plannedProgress, 'pct'], [L.spi, tot.spi, 'ratio'],
        [L.entriesMonth, inMonth.length, 'int'], [L.laborAvg, days ? labor.reduce((a, e) => a + num(e.labor), 0) / days : null, 'int'], [L.delayHours, delayH, 'qty'],
        [L.openDocs, open.length, 'int'], [L.lateDocs, late.length, 'int']] },
      { heading: L.progressByItem, table: { cols: [{ k: 'code', l: L.code }, { k: 'desc', l: L.desc, w: 30 }, { k: 'unit', l: L.unit }, { k: 'qty', l: L.contractQty, t: 'qty' },
        { k: 'exec', l: L.exec, t: 'qty' }, { k: 'actPct', l: L.progress, t: 'pct' }, { k: 'plPct', l: L.plannedProgress, t: 'pct' }, { k: 'value', l: L.contractValue, t: 'money' }, { k: 'earned', l: L.earned, t: 'money' }],
        rows: ctx.boq.map(b => { const st = C.itemStats(b, asOf, ctx.proc, day); return { code: b.code, desc: b.desc, unit: b.unit, qty: st.qty, exec: st.exec, actPct: st.actPct, plPct: st.plPct, value: st.value, earned: st.earned, _flag: st.over > 0 ? L.over : null }; }),
        totals: { desc: L.total, value: tot.value, earned: tot.earned } }, empty: L.none },
      bySub.length ? { heading: L.subsSummary, table: { cols: [{ k: 'sub', l: L.sub, w: 30 }, { k: 'value', l: L.contractValue, t: 'money' }, { k: 'earned', l: L.earned, t: 'money' }, { k: 'pct', l: L.progress, t: 'pct' }], rows: bySub } } : null,
      { heading: L.delays, table: inMonth.filter(e => e.type === 'delay').length ? { cols: [{ k: 'date', l: L.date }, { k: 'sub', l: L.sub }, { k: 'hours', l: L.hours, t: 'qty' }, { k: 'note', l: L.reason, w: 40 }],
        rows: inMonth.filter(e => e.type === 'delay').map(e => ({ date: e.date, sub: (ctx.subs.find(s => s.id === e.subId) || {}).name || '—', hours: e.delayHours, note: e.note })) } : null, empty: L.none },
      { heading: L.lateDocs, table: late.length ? { cols: [{ k: 'ref', l: L.ref }, { k: 'title', l: L.title, w: 34 }, { k: 'from', l: L.from }, { k: 'due', l: L.due }], rows: late.map(d => ({ ref: d.ref, title: d.title, from: d.from, due: d.due })) } : null, empty: L.none }
    ].filter(Boolean),
    signatures: [lang === 'en' ? 'Planning' : 'التخطيط', lang === 'en' ? 'Project Manager' : 'مدير المشروع'], L
  };
}

function delaysModel(ctx, lang) {
  const L = T[lang];
  const list = ctx.entries.filter(e => e.type === 'delay' && e.status === 'approved').sort((a, b) => a.date < b.date ? -1 : 1);
  return { title: L.delaysTitle, lang, company: ctx.company, meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ table: list.length ? { cols: [{ k: 'date', l: L.date }, { k: 'sub', l: L.sub }, { k: 'item', l: L.item, w: 26 }, { k: 'hours', l: L.hours, t: 'qty' }, { k: 'note', l: L.reason, w: 34 }, { k: 'source', l: L.source }, { k: 'by', l: L.by }],
      rows: list.map(e => ({ date: e.date, sub: (ctx.subs.find(s => s.id === e.subId) || {}).name || '—', item: boqLabel(ctx.boq.find(b => b.id === e.boqId)), hours: e.delayHours, note: e.note, source: SRC[lang][e.source] || '', by: e.sender || e.byName || '' })),
      totals: { item: L.total, hours: list.reduce((a, e) => a + num(e.delayHours), 0) } } : null, empty: L.none }], L };
}

function docsModel(ctx, lang) {
  const L = T[lang];
  const list = ctx.docs.filter(d => !d.superseded).sort((a, b) => (a.date || '') < (b.date || '') ? 1 : -1);
  return { title: L.docsTitle, landscape: true, lang, company: ctx.company, meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ table: list.length ? { cols: [{ k: 'ref', l: L.ref }, { k: 'kind', l: L.kind }, { k: 'rev', l: L.rev, t: 'int' }, { k: 'title', l: L.title, w: 30 }, { k: 'from', l: L.from }, { k: 'to', l: L.to },
      { k: 'date', l: L.date }, { k: 'due', l: L.due }, { k: 'status', l: L.status }, { k: 'repliedAt', l: L.repliedAt }, { k: 'voRef', l: L.voRef }],
      rows: list.map(d => ({ ...d, kind: DOCK[lang][d.kind] || d.kind, status: DST[lang][d.status] || d.status, _flag: ['draft', 'submitted', 'review'].includes(d.status) && d.due && d.due < C.todayISO() ? (lang === 'en' ? 'Overdue' : 'متأخر الرد') : null })) } : null, empty: L.none }], L };
}

function boqModel(ctx, lang) {
  const L = T[lang], tot = C.projectTotals(ctx.boq, ctx.entries, ctx.proc);
  return { title: L.boqTitle, landscape: true, lang, company: ctx.company, meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ table: { cols: [{ k: 'code', l: L.code }, { k: 'section', l: L.section }, { k: 'desc', l: L.desc, w: 32 }, { k: 'unit', l: L.unit }, { k: 'qty', l: L.contractQty, t: 'qty' }, { k: 'rate', l: L.rate, t: 'money' },
      { k: 'value', l: L.contractValue, t: 'money' }, { k: 'exec', l: L.exec, t: 'qty' }, { k: 'remaining', l: L.remaining, t: 'qty' }, { k: 'actPct', l: L.progress, t: 'pct' }, { k: 'sub', l: L.sub }, { k: 'start', l: L.start }, { k: 'finish', l: L.finish }],
      rows: ctx.boq.map(b => { const st = C.itemStats(b, ctx.entries, ctx.proc); return { ...b, value: st.value, exec: st.exec, remaining: Math.max(0, st.qty - st.exec), actPct: st.actPct, sub: (ctx.subs.find(s => s.id === b.subId) || {}).name || '', _flag: st.over > 0 ? L.over : null }; }),
      totals: { desc: L.total, value: tot.value } }, empty: L.none }], L };
}

function procModel(ctx, lang) {
  const L = T[lang];
  return { title: L.procTitle, landscape: true, lang, company: ctx.company, meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ table: ctx.proc.length ? { cols: [{ k: 'poNo', l: L.poNo }, { k: 'date', l: L.date }, { k: 'material', l: L.material, w: 24 }, { k: 'item', l: L.item, w: 22 }, { k: 'supplier', l: L.supplier },
      { k: 'unit', l: L.unit }, { k: 'qtyOrdered', l: L.ordered, t: 'qty' }, { k: 'qtyDelivered', l: L.delivered, t: 'qty' }, { k: 'unitPrice', l: L.unitPrice, t: 'money' }, { k: 'value', l: L.value, t: 'money' }, { k: 'status', l: L.status }],
      rows: ctx.proc.map(p => ({ ...p, item: boqLabel(ctx.boq.find(b => b.id === p.boqId)), value: num(p.qtyOrdered) * num(p.unitPrice), status: PST[lang][p.status] || p.status || '' })),
      totals: { material: L.total, value: ctx.proc.filter(p => p.status !== 'cancelled').reduce((a, p) => a + num(p.qtyOrdered) * num(p.unitPrice), 0) } } : null, empty: L.none }], L };
}

const VST = { ar: { draft: 'مسودة', submitted: 'مقدم', approved: 'معتمد', rejected: 'مرفوض', withdrawn: 'مسحوب' }, en: { draft: 'Draft', submitted: 'Submitted', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' } };
const CAT = { ar: { material: 'مواد', labor: 'عمالة', subcontract: 'مقاولي باطن', equipment: 'معدات', overhead: 'مصاريف عامة', other: 'أخرى' }, en: { material: 'Materials', labor: 'Labour', subcontract: 'Subcontract', equipment: 'Equipment', overhead: 'Overheads', other: 'Other' } };
const TST = { ar: { open: 'مفتوحة', doing: 'جارية', done: 'منتهية', cancelled: 'ملغاة' }, en: { open: 'Open', doing: 'In progress', done: 'Done', cancelled: 'Cancelled' } };
const PRI = { ar: { low: 'منخفضة', normal: 'عادية', high: 'عالية' }, en: { low: 'Low', normal: 'Normal', high: 'High' } };
const BY = { ar: { client: 'المالك', consultant: 'الاستشاري', contractor: 'المقاول' }, en: { client: 'Client', consultant: 'Consultant', contractor: 'Contractor' } };

function vosModel(ctx, lang) {
  const L = T[lang], list = ctx.vos.slice().sort((a, b) => (a.ref || '') < (b.ref || '') ? -1 : 1);
  const contract = ctx.boq.filter(b => !b.voId).reduce((a, b) => a + num(b.qty) * num(b.rate), 0);
  const appr = list.filter(v => v.kind !== 'claim' && v.status === 'approved').reduce((a, v) => a + num(v.approvedAmount), 0);
  return { title: L.vosTitle, landscape: true, lang, company: ctx.company, currency: ctx.project.currency || 'QAR', meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ heading: L.kpis, kpis: [[L.contractValue, contract, 'money'], [L.approvedVO, appr, 'money'], [L.revisedContract, contract + appr, 'money'],
      [L.pendingVO, list.filter(v => ['draft', 'submitted'].includes(v.status)).reduce((a, v) => a + num(v.submittedAmount), 0), 'money'],
      [L.daysAppr, list.reduce((a, v) => a + num(v.daysApproved), 0), 'int']] },
    { table: list.length ? { cols: [{ k: 'ref', l: L.ref }, { k: 'kind', l: L.kind }, { k: 'title', l: L.title, w: 30 }, { k: 'initiatedBy', l: L.initiatedBy }, { k: 'date', l: L.date },
      { k: 'status', l: L.status }, { k: 'submittedAmount', l: L.submitted, t: 'money' }, { k: 'approvedAmount', l: L.approvedAmt, t: 'money' }, { k: 'daysRequested', l: L.daysReq, t: 'int' }, { k: 'daysApproved', l: L.daysAppr, t: 'int' }],
      rows: list.map(v => ({ ...v, kind: v.kind === 'claim' ? L.claim : L.vo, status: VST[lang][v.status] || v.status, initiatedBy: BY[lang][v.initiatedBy] || '' })),
      totals: { title: L.total, submittedAmount: list.reduce((a, v) => a + num(v.submittedAmount), 0), approvedAmount: list.reduce((a, v) => a + num(v.approvedAmount), 0) } } : null, empty: L.none }], L };
}
function costModel(ctx, lang) {
  const L = T[lang], cs = C.costSummary({ boq: ctx.boq, costs: ctx.costs, entries: ctx.entries, proc: ctx.proc, vos: ctx.vos });
  return { title: L.costTitle, landscape: true, lang, company: ctx.company, currency: ctx.project.currency || 'QAR', meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ heading: L.kpis, kpis: [[L.revenue, cs.revenue, 'money'], [L.budget, cs.budget, 'money'], [L.actual, cs.actual, 'money'], [L.eac, cs.eac, 'money'], [L.margin, cs.margin, 'money'], [L.margin + ' %', cs.marginPct, 'pct']] },
      { heading: L.category, table: { cols: [{ k: 'cat', l: L.category, w: 30 }, { k: 'amount', l: L.actual, t: 'money' }], rows: C.COST_CATS.map(c => ({ cat: CAT[lang][c], amount: cs.byCat[c] || 0 })), totals: { cat: L.total, amount: cs.actual } } },
      { heading: L.progressByItem, table: { cols: [{ k: 'code', l: L.code }, { k: 'desc', l: L.desc, w: 28 }, { k: 'revenue', l: L.revenue, t: 'money' }, { k: 'budget', l: L.budget, t: 'money' },
        { k: 'progress', l: L.progress, t: 'pct' }, { k: 'earnedBudget', l: L.earnedBudget, t: 'money' }, { k: 'actual', l: L.actual, t: 'money' }, { k: 'variance', l: L.costVar, t: 'money' }, { k: 'eac', l: L.eac, t: 'money' }, { k: 'margin', l: L.margin, t: 'money' }],
        rows: cs.rows.map(r => ({ ...r, _flag: r.over ? (lang === 'en' ? 'Over budget' : 'فوق الميزانية') : null })), totals: { desc: L.total, revenue: cs.revenue, budget: cs.budget, actual: cs.actual, eac: cs.eac, margin: cs.margin } } }], L };
}
function cashModel(ctx, lang) {
  const L = T[lang], cf = C.cashflow(ctx.invoices);
  return { title: L.cashTitle, landscape: true, lang, company: ctx.company, currency: ctx.project.currency || 'QAR', meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ heading: L.kpis, kpis: [[L.receivable, cf.receivable, 'money'], [L.payable, cf.payable, 'money'], [L.receivable + ' — ' + (lang === 'en' ? 'overdue' : 'متأخر'), cf.overdueIn, 'money'], [L.payable + ' — ' + (lang === 'en' ? 'overdue' : 'متأخر'), cf.overdueOut, 'money']] },
      { heading: L.cashTitle, table: cf.months.length ? { cols: [{ k: 'month', l: L.period }, { k: 'inPaid', l: L.inPaid, t: 'money' }, { k: 'inDue', l: L.inDue, t: 'money' }, { k: 'outPaid', l: L.outPaid, t: 'money' }, { k: 'outDue', l: L.outDue, t: 'money' }, { k: 'net', l: L.net, t: 'money' }, { k: 'cum', l: L.cum, t: 'money' }], rows: cf.months } : null, empty: L.none },
      { heading: lang === 'en' ? 'Invoices' : 'الفواتير', table: ctx.invoices.length ? { cols: [{ k: 'number', l: L.ref }, { k: 'dir', l: L.kind }, { k: 'party', l: L.from + ' / ' + L.to, w: 24 }, { k: 'date', l: L.date }, { k: 'due', l: L.due }, { k: 'amount', l: L.value, t: 'money' }, { k: 'paid', l: L.inPaid + ' / ' + L.outPaid, t: 'money' }, { k: 'status', l: L.status }],
        rows: ctx.invoices.map(v => ({ ...v, dir: v.direction === 'in' ? L.receivable : L.payable, status: ({ open: lang === 'en' ? 'Open' : 'مفتوحة', partial: lang === 'en' ? 'Partly paid' : 'مدفوعة جزئياً', paid: lang === 'en' ? 'Paid' : 'مدفوعة', cancelled: lang === 'en' ? 'Cancelled' : 'ملغاة' })[v.status] || v.status })) } : null, empty: L.none }], L };
}
function scheduleModel(ctx, lang) {
  const L = T[lang], acts = ctx.activities.slice().sort((a, b) => (a.start || '') < (b.start || '') ? -1 : 1), cp = C.cpm(acts);
  return { title: L.scheduleTitle, landscape: true, lang, company: ctx.company, meta: header(L, ctx, [[L.generated, C.todayISO()], [L.projectFinish, cp.finish || '—']]),
    sections: [{ table: acts.length ? { cols: [{ k: 'code', l: L.code }, { k: 'name', l: L.activity, w: 34 }, { k: 'wbs', l: L.wbs, w: 18 }, { k: 'start', l: L.start }, { k: 'finish', l: L.finish }, { k: 'dur', l: L.duration, t: 'int' },
      { k: 'blFinish', l: L.blFinish }, { k: 'progress', l: L.progress, t: 'pct' }, { k: 'tf', l: L.tf, t: 'int' }],
      rows: acts.map(a => ({ ...a, dur: a.start && a.finish ? Math.round((Date.parse(a.finish) - Date.parse(a.start)) / 864e5) : null, progress: num(a.progress) / 100, tf: cp.byId[a.id] ? cp.byId[a.id].tf : null, _flag: cp.byId[a.id] && cp.byId[a.id].critical ? L.critical : null })) } : null, empty: L.none }], L };
}
function stockModel(ctx, lang) {
  const L = T[lang], bal = C.stockBalance(ctx.stock);
  return { title: L.stockTitle, lang, company: ctx.company, meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ table: bal.length ? { cols: [{ k: 'material', l: L.material, w: 34 }, { k: 'unit', l: L.unit }, { k: 'inQty', l: L.inQty, t: 'qty' }, { k: 'outQty', l: L.outQty, t: 'qty' }, { k: 'balance', l: L.balance, t: 'qty' }, { k: 'last', l: L.date }],
      rows: bal.map(b => ({ ...b, _flag: b.balance < 0 ? (lang === 'en' ? 'Negative' : 'بالسالب') : null })) } : null, empty: L.none }], L };
}
function tasksModel(ctx, lang) {
  const L = T[lang], list = ctx.tasks.slice().sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : 1);
  return { title: L.tasksTitle, landscape: true, lang, company: ctx.company, meta: header(L, ctx, [[L.generated, C.todayISO()]]),
    sections: [{ table: list.length ? { cols: [{ k: 'title', l: L.title, w: 36 }, { k: 'assigneeName', l: L.assignee }, { k: 'due', l: L.due }, { k: 'priority', l: L.priority }, { k: 'status', l: L.status }, { k: 'note', l: L.note, w: 24 }],
      rows: list.map(x => ({ ...x, priority: PRI[lang][x.priority || 'normal'], status: TST[lang][x.status || 'open'], _flag: !['done', 'cancelled'].includes(x.status) && x.due && x.due < C.todayISO() ? (lang === 'en' ? 'Overdue' : 'متأخرة') : null })) } : null, empty: L.none }], L };
}

// ---------- renderers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const bdi = s => `<bdi>${esc(s)}</bdi>`; // keeps mixed Arabic/English text in the right order
function fmt(v, t) {
  if (v === null || v === undefined || v === '') return '';
  if (t === 'money') return num(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (t === 'qty') return (Math.round(num(v) * 1000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
  if (t === 'pct') return (num(v) * 100).toFixed(1) + '%';
  if (t === 'ratio') return num(v).toFixed(2);
  if (t === 'int') return Math.round(num(v)).toLocaleString('en-US');
  return String(v);
}

function toHTML(m) {
  const rtl = m.lang !== 'en', co = m.company || {};
  const logo = co.logo ? `<img class="logo" src="${co.logo}" alt="">` : '';
  const table = (tb) => {
    const isNum = c => ['money', 'qty', 'pct', 'ratio', 'int'].includes(c.t);
    const head = tb.cols.map(c => `<th class="${isNum(c) ? 'n' : ''}">${esc(c.l)}</th>`).join('');
    const body = tb.rows.map(r => `<tr${r._flag ? ' class="flag"' : ''}>${tb.cols.map((c, i) => `<td class="${isNum(c) ? 'n' : ''}">${isNum(c) ? esc(fmt(r[c.k], c.t)) : bdi(fmt(r[c.k], c.t))}${i === 1 && r._flag ? ` <span class="tag">${esc(r._flag)}</span>` : ''}</td>`).join('')}</tr>`).join('');
    const foot = tb.totals ? `<tfoot><tr>${tb.cols.map(c => `<td class="${isNum(c) ? 'n' : ''}">${esc(fmt(tb.totals[c.k], typeof tb.totals[c.k] === 'number' ? c.t : null))}</td>`).join('')}</tr></tfoot>` : '';
    return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>`;
  };
  const sections = m.sections.map(s => {
    let inner = '';
    if (s.kpis) inner = `<div class="kpis">${s.kpis.map(([l, v, t]) => `<div class="kpi"><div class="l">${esc(l)}</div><div class="v">${v == null ? '—' : esc(fmt(v, t))}</div></div>`).join('')}</div>`;
    else if (s.summary) inner = `<table class="sum">${s.summary.map(([l, v, cls]) => `<tr class="${cls || ''}"><td>${bdi(l)}</td><td class="n">${esc(fmt(v, 'money'))}</td></tr>`).join('')}</table>`;
    else if (s.table) inner = table(s.table);
    else inner = `<p class="empty">${esc(s.empty || '')}</p>`;
    return `<section>${s.heading ? `<h2>${esc(s.heading)}</h2>` : ''}${inner}</section>`;
  }).join('');
  const sig = m.signatures ? `<div class="sigs">${m.signatures.map(x => `<div class="sig"><div class="r">${esc(x)}</div><div class="line">${esc(m.L.name)}:</div><div class="line">${esc(m.L.signature)}:</div><div class="line">${esc(m.L.date)}:</div></div>`).join('')}</div>` : '';
  return `<!DOCTYPE html><html lang="${m.lang}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(m.title)}</title><style>
${embeddedFonts()}
*{box-sizing:border-box}body{font-family:'Plex',Tahoma,Arial,sans-serif;color:#1b2430;font-size:10.5px;margin:0;line-height:1.45}
.top{display:flex;align-items:center;gap:14px;border-bottom:3px solid #0f3d5e;padding-bottom:10px;margin-bottom:12px}
.top .co{font-size:15px;font-weight:700;color:#0f3d5e}.top .sp{flex:1}.logo{max-height:46px;max-width:160px}
h1{font-size:17px;margin:0 0 8px;color:#0f3d5e}h2{font-size:12.5px;margin:16px 0 6px;color:#0f3d5e;border-${rtl ? 'right' : 'left'}:3px solid #c8962e;padding-${rtl ? 'right' : 'left'}:7px}
.meta{display:grid;grid-template-columns:repeat(3,1fr);gap:4px 18px;background:#f3f6f9;border:1px solid #dbe3ea;border-radius:4px;padding:8px 10px;margin-bottom:6px}
.meta b{color:#53606d;font-weight:600}
table{border-collapse:collapse;width:100%;page-break-inside:auto}tr{page-break-inside:avoid}
th{background:#0f3d5e;color:#fff;font-weight:600;padding:5px 6px;text-align:${rtl ? 'right' : 'left'};font-size:9.5px}
td{border-bottom:1px solid #e1e7ed;padding:4px 6px;vertical-align:top}tbody tr:nth-child(even) td{background:#f8fafc}
td.n,th.n{text-align:${rtl ? 'left' : 'right'};direction:ltr;font-variant-numeric:tabular-nums;white-space:nowrap}
tfoot td{font-weight:700;border-top:2px solid #0f3d5e;background:#eef3f7}
tr.flag td{background:#fff4f2!important}.tag{display:inline-block;background:#c0392b;color:#fff;border-radius:3px;padding:0 4px;font-size:8.5px}
.sum{width:62%;margin-${rtl ? 'right' : 'left'}:0}.sum td{padding:5px 8px}.sum tr.sub td{font-weight:700;border-top:1px solid #9fb0bf}
.sum tr.grand td{font-weight:700;font-size:12.5px;background:#0f3d5e;color:#fff}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.kpi{border:1px solid #dbe3ea;border-radius:4px;padding:7px 9px}.kpi .l{color:#53606d;font-size:9.5px}.kpi .v{font-size:14px;font-weight:700;direction:ltr;text-align:${rtl ? 'right' : 'left'}}
.empty{color:#7a8794}.sigs{display:flex;gap:18px;margin-top:18px;page-break-inside:avoid}.sig{flex:1;border:1px solid #dbe3ea;border-radius:4px;padding:8px 10px}.sig .r{font-weight:700;margin-bottom:12px}.sig .line{border-bottom:1px dotted #9fb0bf;padding:9px 0 2px;color:#53606d}
.cur{color:#53606d;font-size:9.5px}
</style></head><body>
<div class="top">${logo}<div><div class="co">${bdi(co.name || '')}</div>${co.address ? `<div class="cur">${bdi(co.address)}</div>` : ''}</div><div class="sp"></div><div class="cur">${esc(m.L.generated)}: ${C.todayISO()}${m.currency ? ` · ${esc(m.L.currency)}: ${esc(m.currency)}` : ''}</div></div>
<h1>${esc(m.title)}</h1>
<div class="meta">${m.meta.map(([k, v]) => `<div><b>${esc(k)}:</b> ${bdi(v)}</div>`).join('')}</div>
${sections}${sig}</body></html>`;
}

async function toXLSX(m) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Site Ledger'; wb.created = new Date();
  const ws = wb.addWorksheet(m.title.slice(0, 31), { views: [{ rightToLeft: m.lang !== 'en', state: 'frozen', ySplit: 0 }], pageSetup: { paperSize: 9, orientation: m.landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const navy = 'FF0F3D5E';
  const width = Math.max(4, ...m.sections.map(s => s.table ? s.table.cols.length : 2));
  ws.addRow([(m.company && m.company.name) || '']).font = { bold: true, size: 14, color: { argb: navy } };
  ws.addRow([m.title]).font = { bold: true, size: 13 };
  for (const [k, v] of m.meta) ws.addRow([k, v]).getCell(1).font = { bold: true };
  ws.addRow([]);
  const fmtCode = t => t === 'money' ? '#,##0.00' : t === 'qty' ? '#,##0.###' : t === 'pct' ? '0.0%' : t === 'ratio' ? '0.00' : t === 'int' ? '#,##0' : null;
  for (const s of m.sections) {
    if (s.heading) { const r = ws.addRow([s.heading]); r.font = { bold: true, size: 12, color: { argb: navy } }; }
    if (s.kpis) { for (const [l, v, t] of s.kpis) { const r = ws.addRow([l, v == null ? '—' : v]); if (fmtCode(t) && v != null) r.getCell(2).numFmt = fmtCode(t); } }
    else if (s.summary) { for (const [l, v, cls] of s.summary) { const r = ws.addRow([l, v]); r.getCell(2).numFmt = '#,##0.00'; if (cls) r.font = { bold: true }; } }
    else if (s.table) {
      const tb = s.table;
      const hr = ws.addRow(tb.cols.map(c => c.l));
      hr.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: navy } }; c.alignment = { vertical: 'middle', wrapText: true }; });
      for (const r of tb.rows) {
        const row = ws.addRow(tb.cols.map(c => { const v = r[c.k]; return ['money', 'qty', 'pct', 'ratio', 'int'].includes(c.t) ? (v === null || v === undefined || v === '' ? null : num(v)) : (v ?? ''); }));
        tb.cols.forEach((c, i) => { if (fmtCode(c.t)) row.getCell(i + 1).numFmt = fmtCode(c.t); });
        if (r._flag) row.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEDEA' } }; });
      }
      if (tb.totals) { const tr = ws.addRow(tb.cols.map(c => tb.totals[c.k] ?? null)); tr.font = { bold: true }; tb.cols.forEach((c, i) => { if (fmtCode(c.t)) tr.getCell(i + 1).numFmt = fmtCode(c.t); }); tr.eachCell(c => { c.border = { top: { style: 'medium', color: { argb: navy } } }; }); }
    } else ws.addRow([s.empty || '']);
    ws.addRow([]);
  }
  // column widths from the widest table
  const main = m.sections.find(s => s.table) ;
  for (let i = 1; i <= width; i++) ws.getColumn(i).width = 14;
  if (main) main.table.cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.w ? Math.max(14, c.w * 1.3) : (i === 0 ? 22 : 14); });
  else ws.getColumn(1).width = 42;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = { ipcModel, dailyModel, monthlyModel, delaysModel, docsModel, boqModel, procModel, vosModel, costModel, cashModel, scheduleModel, stockModel, tasksModel, toHTML, toXLSX, T };
