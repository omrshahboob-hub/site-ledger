'use strict';
// Roles inside a company. Each department gets its own account(s) with one of these roles.
const ROLES = {
  admin: 'الإدارة (مدير النظام في الشركة)',
  pm: 'مدير المشروع',
  techoffice: 'المكتب الفني',
  planning: 'التخطيط',
  procurement: 'المشتريات',
  site: 'الموقع (مهندس / مشرف)',
  viewer: 'اطلاع فقط'
};
const COLS = ['projects', 'subs', 'boq', 'entries', 'procurement', 'docs'];
const PROJECT_SCOPED = ['boq', 'entries', 'procurement', 'docs'];

const W = { // who may create / update records of each kind
  projects: ['admin', 'pm'],
  subs: ['admin', 'pm', 'techoffice'],
  boq: ['admin', 'pm', 'techoffice'],
  entries: ['admin', 'pm', 'techoffice', 'planning', 'procurement', 'site'],
  procurement: ['admin', 'pm', 'procurement'],
  docs: ['admin', 'pm', 'techoffice', 'planning']
};
const APPROVERS = ['admin', 'pm', 'techoffice'];
const ARCHIVERS = ['admin', 'pm'];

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
    audit: has(['admin', 'pm']),
    lockPeriod: has(['admin', 'pm']),
    export: role === 'admin',
    files: role !== 'viewer',
    archiveFiles: has(ARCHIVERS)
  };
}

const deny = msg => { const e = new Error(msg); e.status = 403; e.code = 'forbidden'; throw e; };

// Throws a 403 with an Arabic message when the action is not allowed.
function checkCreate(user, col, data) {
  if (!COLS.includes(col)) deny('نوع بيانات غير معروف.');
  if (!W[col].includes(user.role)) deny('صلاحيتك لا تسمح بإضافة هذا النوع من البيانات.');
  if (col === 'entries' && data.status && data.status !== 'pending') deny('الإدخال الجديد لازم يبدأ «بانتظار الاعتماد».');
}
function checkUpdate(user, col, rec, patch) {
  const role = user.role, keys = Object.keys(patch);
  if (role === 'viewer') deny('صلاحيتك اطلاع فقط.');
  if (col === 'entries') {
    if ('status' in patch) {
      if (!APPROVERS.includes(role)) deny('الاعتماد من صلاحية المكتب الفني أو مدير المشروع.');
      if (rec.created_by === user.id) deny('لا يمكنك اعتماد أو رفض إدخال سجّلته بنفسك. لازم شخص آخر يعتمده.');
      if (rec.data.status !== 'pending' && role !== 'admin') deny('هذا الإدخال تم البت فيه بالفعل. التعديل بعد الاعتماد للإدارة فقط.');
      return;
    }
    if (rec.data.status !== 'pending' && role !== 'admin') deny('لا يمكن تعديل إدخال بعد اعتماده أو رفضه.');
    if (rec.created_by !== user.id && !APPROVERS.includes(role)) deny('يمكنك تعديل إدخالاتك أنت فقط.');
    return;
  }
  if (col === 'boq' && role === 'planning') {
    if (keys.every(k => ['start', 'finish'].includes(k))) return;
    deny('التخطيط يعدّل تواريخ البنود فقط.');
  }
  if (!W[col].includes(role)) deny('صلاحيتك لا تسمح بتعديل هذا النوع من البيانات.');
  if (col === 'boq' && ('qty' in patch || 'rate' in patch) && !['admin', 'pm', 'techoffice'].includes(role)) deny('تعديل كمية أو سعر العقد للمكتب الفني ومدير المشروع.');
  if (col === 'projects' && 'lockedThrough' in patch && !['admin', 'pm'].includes(role)) deny('قفل الفترة من صلاحية الإدارة ومدير المشروع.');
}
function checkArchive(user, col, rec) {
  if (ARCHIVERS.includes(user.role)) return;
  if (col === 'entries' && rec.created_by === user.id && rec.data.status === 'pending') return; // cancel own pending entry
  deny('الأرشفة من صلاحية الإدارة ومدير المشروع.');
}

// Keep stored documents small and plain.
function clean(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) { const e = new Error('بيانات غير صالحة.'); e.status = 400; throw e; }
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)) continue;
    if (['id', 'by', 'byName', 'createdAt', 'archived', 'companyId'].includes(k)) continue;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = v.slice(0, 8000);
  }
  if (JSON.stringify(out).length > 60000) { const e = new Error('البيانات أكبر من المسموح.'); e.status = 400; throw e; }
  return out;
}

module.exports = { ROLES, COLS, PROJECT_SCOPED, perms, checkCreate, checkUpdate, checkArchive, clean };
