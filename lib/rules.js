'use strict';
// Roles, permissions and the field schema of every record type.
const { fail } = require('./http');

const ROLES = {
  admin: ['الإدارة (مدير النظام في الشركة)', 'Management (company admin)'],
  pm: ['مدير المشروع', 'Project manager'],
  techoffice: ['المكتب الفني', 'Technical office'],
  planning: ['التخطيط', 'Planning'],
  procurement: ['المشتريات', 'Procurement'],
  site: ['الموقع (مهندس / مشرف)', 'Site (engineer / supervisor)'],
  finance: ['الحسابات', 'Finance'],
  viewer: ['اطلاع فقط', 'View only']
};
const EXTRA = ['vos', 'costs', 'invoices', 'activities', 'stock', 'equipment', 'equiplogs', 'tasks', 'meetings'];
const COLS = ['projects', 'subs', 'boq', 'entries', 'procurement', 'docs', 'ipcs', ...EXTRA];
const PROJECT_SCOPED = ['boq', 'entries', 'procurement', 'docs', 'ipcs', ...EXTRA];
const GENERIC_WRITE = ['projects', 'subs', 'boq', 'entries', 'procurement', 'docs', ...EXTRA]; // ipcs only through /api/ipc
const ALL_WRITERS = ['admin', 'pm', 'techoffice', 'planning', 'procurement', 'site', 'finance'];
// financial records are not visible to every role
const READ = { costs: ['admin', 'pm', 'techoffice', 'procurement', 'finance'], invoices: ['admin', 'pm', 'finance'] };
const canRead = (role, col) => !READ[col] || READ[col].includes(role);

const W = { // who may create / update records of each kind
  projects: ['admin', 'pm'],
  subs: ['admin', 'pm', 'techoffice'],
  boq: ['admin', 'pm', 'techoffice'],
  entries: ['admin', 'pm', 'techoffice', 'planning', 'procurement', 'site'],
  procurement: ['admin', 'pm', 'procurement'],
  docs: ['admin', 'pm', 'techoffice', 'planning'],
  ipcs: ['admin', 'pm', 'techoffice'],
  vos: ['admin', 'pm', 'techoffice'],
  costs: ['admin', 'pm', 'procurement', 'finance'],
  invoices: ['admin', 'pm', 'finance'],
  activities: ['admin', 'pm', 'planning'],
  stock: ['admin', 'pm', 'procurement', 'site'],
  equipment: ['admin', 'pm', 'procurement', 'site'],
  equiplogs: ['admin', 'pm', 'procurement', 'site'],
  tasks: ALL_WRITERS,
  meetings: ['admin', 'pm', 'techoffice', 'planning']
};
const APPROVERS = ['admin', 'pm', 'techoffice'];
const ARCHIVERS = ['admin', 'pm'];
const CERTIFIERS = ['admin', 'pm'];

function perms(role) {
  const has = list => list.includes(role);
  return {
    write: role !== 'viewer',
    approve: has(APPROVERS),
    archive: has(ARCHIVERS),
    manageUsers: role === 'admin',
    manageProjects: has(W.projects),
    subs: has(W.subs), boq: has(W.boq), procurement: has(W.procurement), docs: has(W.docs),
    planDates: has(['admin', 'pm', 'techoffice', 'planning']),
    ipc: has(W.ipcs), certifyIpc: has(CERTIFIERS),
    audit: has(['admin', 'pm']),
    lockPeriod: has(['admin', 'pm']),
    export: role === 'admin',
    company: role === 'admin',
    files: role !== 'viewer',
    archiveFiles: has(ARCHIVERS),
    reports: true,
    vos: has(W.vos), costs: has(W.costs), invoices: has(W.invoices), schedule: has(W.activities), stock: has(W.stock),
    equipment: has(W.equipment), tasks: has(W.tasks), meetings: has(W.meetings),
    seeCosts: canRead(role, 'costs'), seeInvoices: canRead(role, 'invoices')
  };
}

// ---------- field schema ----------
const s = max => ({ t: 's', max });
const n = { t: 'n' }, d = { t: 'd' }, m = { t: 'm' }, b = { t: 'b' }, id = { t: 'id' }, url = { t: 'url' };
const e = (...vals) => ({ t: 'e', vals });
const ENTRY_TYPES = ['qty', 'material', 'labor', 'equip', 'delay', 'note'];
const DOC_KINDS = ['letter_in', 'letter_out', 'drawing', 'shop', 'submittal', 'rfi', 'ncr', 'wir', 'mir', 'mom', 'vo', 'other'];
const DOC_STATUS = ['draft', 'submitted', 'review', 'A', 'B', 'C', 'D', 'answered', 'info', 'closed'];
const FIELDS = {
  projects: { name: s(120), code: s(40), client: s(160), consultant: s(160), contractor: s(160), location: s(200),
    contractValue: n, currency: s(8), start: d, finish: d, tolerance: n, lockedThrough: m, retentionDefault: n, description: s(1000),
    ownerRetention: n, ownerAdvance: n, advancePayment: n, paymentTermsDays: n },
  subs: { name: s(160), trade: s(80), contact: s(120), phone: s(40), email: s(160), retention: n, advanceRecovery: n, crNo: s(60), projectId: id },
  boq: { code: s(40), section: s(120), desc: s(600), unit: s(20), qty: n, rate: n, subRate: n, budgetRate: n, subId: id, start: d, finish: d, voId: id },
  entries: { projectId: id, type: e(...ENTRY_TYPES), date: d, boqId: id, subId: id, planned: n, actual: n, unit: s(20), labor: n,
    equipment: s(200), delayHours: n, note: s(1000), source: e('manual', 'whatsapp', 'email', 'telegram'), sender: s(160), raw: s(4000),
    status: e('pending', 'approved', 'rejected'), rejectReason: s(500) },
  procurement: { projectId: id, poNo: s(40), material: s(200), boqId: id, supplier: s(160), unit: s(20), qtyOrdered: n, qtyDelivered: n,
    unitPrice: n, status: e('ordered', 'partial', 'delivered', 'cancelled'), date: d, eta: d, note: s(500) },
  docs: { projectId: id, kind: e(...DOC_KINDS), ref: s(60), title: s(300), rev: n, discipline: s(60), from: s(160), to: s(160), date: d, due: d,
    status: e(...DOC_STATUS), boqId: id, link: url, needsVO: b, voRef: s(60), note: s(1000), raw: s(4000), repliedAt: d, superseded: b, prevId: id },
  vos: { projectId: id, kind: e('vo', 'claim'), ref: s(60), title: s(300), status: e('draft', 'submitted', 'approved', 'rejected', 'withdrawn'), date: d, approvedDate: d,
    initiatedBy: e('client', 'consultant', 'contractor'), submittedAmount: n, approvedAmount: n, daysRequested: n, daysApproved: n, docId: id, reason: s(2000) },
  costs: { projectId: id, date: d, category: e('material', 'labor', 'subcontract', 'equipment', 'overhead', 'other'), boqId: id, amount: n, party: s(160), ref: s(60), note: s(500) },
  invoices: { projectId: id, direction: e('in', 'out'), number: s(60), party: s(160), partyType: e('client', 'sub', 'supplier', 'other'), subId: id, date: d, due: d,
    amount: n, paid: n, paidDate: d, status: e('open', 'partial', 'paid', 'cancelled'), note: s(500) },
  activities: { projectId: id, code: s(60), name: s(300), wbs: s(200), start: d, finish: d, blStart: d, blFinish: d, actStart: d, actFinish: d, progress: n,
    preds: s(2000), boqId: id, responsible: s(160), isMilestone: b, totalFloat: n },
  stock: { projectId: id, date: d, material: s(200), unit: s(20), qty: n, move: e('in', 'out', 'return', 'adjust'), boqId: id, location: s(120), ref: s(60), party: s(160), note: s(500) },
  equipment: { projectId: id, code: s(40), name: s(200), type: s(80), ownership: e('own', 'rented'), supplier: s(160), rateDay: n, rateHour: n,
    status: e('active', 'idle', 'down', 'offsite'), arrival: d, departure: d },
  equiplogs: { projectId: id, date: d, equipmentId: id, hours: n, idleHours: n, downHours: n, operator: s(120), activity: s(200), note: s(500) },
  tasks: { projectId: id, title: s(300), assigneeId: id, assigneeName: s(120), due: d, status: e('open', 'doing', 'done', 'cancelled'), priority: e('low', 'normal', 'high'),
    meetingId: id, note: s(1000), doneAt: d },
  meetings: { projectId: id, date: d, title: s(300), type: s(80), location: s(160), attendees: s(1000), minutes: s(8000), nextDate: d }
};

const bad = (ar, en) => { throw fail(400, ar, en, 'invalid'); };
function coerce(spec, v, key) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return spec.t === 's' ? '' : spec.t === 'b' ? false : null;
  switch (spec.t) {
    case 's': return String(v).slice(0, spec.max);
    case 'n': { const x = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, '')); if (!isFinite(x) || Math.abs(x) > 1e13) bad(`قيمة رقمية غير صحيحة في «${key}».`, `Invalid number in "${key}".`); return Math.round(x * 1e6) / 1e6; }
    case 'd': { const x = String(v).slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(x) || isNaN(Date.parse(x))) bad(`تاريخ غير صحيح في «${key}».`, `Invalid date in "${key}".`); return x; }
    case 'm': { const x = String(v).slice(0, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(x)) bad(`شهر غير صحيح في «${key}».`, `Invalid month in "${key}".`); return x; }
    case 'b': return v === true || v === 'true' || v === 1;
    case 'id': { const x = String(v); if (!/^[A-Za-z0-9_-]{1,40}$/.test(x)) bad('معرّف غير صحيح.', 'Invalid reference.'); return x; }
    case 'url': { const x = String(v).trim().slice(0, 500); if (!/^https?:\/\/[^\s<>"]+$/i.test(x)) bad('الرابط لازم يبدأ بـ https://', 'Links must start with https://'); return x; }
    case 'e': { const x = String(v); if (!spec.vals.includes(x)) bad(`قيمة غير مسموحة في «${key}».`, `Value not allowed in "${key}".`); return x; }
  }
  return undefined;
}
// Keeps only known fields with valid values. Unknown keys are dropped silently.
function clean(col, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) bad('بيانات غير صالحة.', 'Invalid data.');
  const F = FIELDS[col]; const out = {};
  for (const k of Object.keys(F)) { const v = coerce(F[k], body[k], k); if (v !== undefined) out[k] = v; }
  return out;
}

const deny = (ar, en) => { throw fail(403, ar, en, 'forbidden'); };
function checkCreate(user, col, data) {
  if (!GENERIC_WRITE.includes(col)) deny('نوع بيانات غير معروف.', 'Unknown data type.');
  if (!W[col].includes(user.role)) deny('صلاحيتك لا تسمح بإضافة هذا النوع من البيانات.', 'Your role cannot add this kind of record.');
  if (col === 'entries' && data.status && data.status !== 'pending') deny('الإدخال الجديد لازم يبدأ «بانتظار الاعتماد».', 'New entries must start as "pending approval".');
  if (col === 'projects' && !data.name) bad('اكتب اسم المشروع.', 'Enter the project name.');
  if (col === 'subs' && !data.name) bad('اكتب اسم المقاول.', 'Enter the subcontractor name.');
  if (col === 'boq' && !data.desc) bad('اكتب وصف البند.', 'Enter the item description.');
  if (col === 'docs' && !data.title) bad('اكتب عنوان المستند.', 'Enter the document title.');
  if (col === 'procurement' && !data.material) bad('اكتب اسم المادة.', 'Enter the material.');
  if (col === 'entries' && !data.type) bad('اختر نوع الإدخال.', 'Choose the entry type.');
  const need = { vos: ['title', 'اكتب عنوان أمر التغيير أو المطالبة.', 'Enter the variation or claim title.'], costs: ['amount', 'اكتب المبلغ.', 'Enter the amount.'],
    invoices: ['amount', 'اكتب قيمة الفاتورة.', 'Enter the invoice amount.'], activities: ['name', 'اكتب اسم النشاط.', 'Enter the activity name.'],
    stock: ['material', 'اكتب اسم المادة.', 'Enter the material.'], equipment: ['name', 'اكتب اسم المعدة.', 'Enter the equipment name.'],
    equiplogs: ['equipmentId', 'اختر المعدة.', 'Choose the equipment.'], tasks: ['title', 'اكتب المهمة.', 'Enter the task.'], meetings: ['title', 'اكتب عنوان الاجتماع.', 'Enter the meeting title.'] }[col];
  if (need && (data[need[0]] === undefined || data[need[0]] === null || data[need[0]] === '')) bad(need[1], need[2]);
}
function checkUpdate(user, col, rec, patch) {
  const role = user.role, keys = Object.keys(patch);
  if (role === 'viewer') deny('صلاحيتك اطلاع فقط.', 'Your access is view-only.');
  if (!GENERIC_WRITE.includes(col)) deny('غير مسموح.', 'Not allowed.');
  if (col === 'entries') {
    if ('status' in patch) {
      if (!APPROVERS.includes(role)) deny('الاعتماد من صلاحية المكتب الفني أو مدير المشروع.', 'Approval is for the technical office or project manager.');
      if (rec.created_by === user.id) deny('لا يمكنك اعتماد أو رفض إدخال سجّلته بنفسك. لازم شخص آخر يعتمده.', 'You cannot approve or reject your own entry. Someone else must review it.');
      if (rec.data.status !== 'pending' && role !== 'admin') deny('هذا الإدخال تم البت فيه بالفعل. التعديل بعد الاعتماد للإدارة فقط.', 'This entry was already decided. Only management can change it now.');
      if (keys.some(k => !['status', 'rejectReason'].includes(k))) deny('الاعتماد يغيّر الحالة فقط.', 'Approval changes the status only.');
      return;
    }
    if (rec.data.status !== 'pending' && role !== 'admin') deny('لا يمكن تعديل إدخال بعد اعتماده أو رفضه.', 'An entry cannot be edited after it was approved or rejected.');
    if (rec.created_by !== user.id && !APPROVERS.includes(role)) deny('يمكنك تعديل إدخالاتك أنت فقط.', 'You can only edit your own entries.');
    return;
  }
  if (col === 'boq' && role === 'planning') {
    if (keys.every(k => ['start', 'finish'].includes(k))) return;
    deny('التخطيط يعدّل تواريخ البنود فقط.', 'Planning can only change item dates.');
  }
  if (rec.data.auto && role !== 'admin') deny('هذا السجل اتعمل تلقائياً من النظام. التعديل للإدارة فقط.', 'This record was created automatically. Only management can change it.');
  if (col === 'tasks' && rec.data.assigneeId === user.id && keys.every(k => ['status', 'note', 'doneAt'].includes(k))) return; // assignee updates own task
  if (!W[col].includes(role)) deny('صلاحيتك لا تسمح بتعديل هذا النوع من البيانات.', 'Your role cannot edit this kind of record.');
  if (col === 'boq' && ('qty' in patch || 'rate' in patch || 'subRate' in patch || 'budgetRate' in patch) && !['admin', 'pm', 'techoffice'].includes(role)) deny('تعديل كمية أو سعر العقد للمكتب الفني ومدير المشروع.', 'Contract quantities and rates are for the technical office and PM.');
  if (col === 'projects' && 'lockedThrough' in patch && !['admin', 'pm'].includes(role)) deny('قفل الفترة من صلاحية الإدارة ومدير المشروع.', 'Locking periods is for management and the PM.');
}
function checkArchive(user, col, rec) {
  if (!GENERIC_WRITE.includes(col)) deny('غير مسموح.', 'Not allowed.');
  if (ARCHIVERS.includes(user.role)) return;
  if (col === 'entries' && rec.created_by === user.id && rec.data.status === 'pending') return; // cancel own pending entry
  if (EXTRA.includes(col) && !rec.data.auto && rec.created_by === user.id && W[col].includes(user.role)) return; // own register rows
  deny('الأرشفة من صلاحية الإدارة ومدير المشروع.', 'Archiving is for management and the project manager.');
}

const roleLabel = (role, lang) => role === 'superadmin' ? (lang === 'en' ? 'Platform owner' : 'مالك المنصة') : (ROLES[role] ? ROLES[role][lang === 'en' ? 1 : 0] : role);

module.exports = { ROLES, COLS, PROJECT_SCOPED, GENERIC_WRITE, EXTRA, canRead, FIELDS, ENTRY_TYPES, DOC_KINDS, DOC_STATUS, APPROVERS, CERTIFIERS,
  perms, clean, checkCreate, checkUpdate, checkArchive, roleLabel };
