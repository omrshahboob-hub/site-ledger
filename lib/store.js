'use strict';
// Reads company records as plain objects for calculations and reports.
const { q, one } = require('./db');
const { fail } = require('./http');

const flat = r => ({ id: r.id, ...r.data, createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at, by: r.created_by });

async function recs(companyId, col, projectId) {
  const rows = projectId === undefined
    ? await q('SELECT * FROM records WHERE company_id=$1 AND col=$2 AND NOT archived ORDER BY created_at', [companyId, col])
    : await q('SELECT * FROM records WHERE company_id=$1 AND col=$2 AND project_id=$3 AND NOT archived ORDER BY created_at', [companyId, col, projectId]);
  return rows.map(flat);
}
async function projectBundle(companyId, projectId) {
  const p = await one("SELECT * FROM records WHERE id=$1 AND company_id=$2 AND col='projects' AND NOT archived", [projectId, companyId]);
  if (!p) throw fail(404, 'المشروع غير موجود.', 'Project not found.');
  const [subs, boq, entries, proc, docs, ipcs] = await Promise.all([
    recs(companyId, 'subs'), recs(companyId, 'boq', projectId), recs(companyId, 'entries', projectId),
    recs(companyId, 'procurement', projectId), recs(companyId, 'docs', projectId), recs(companyId, 'ipcs', projectId)]);
  return { project: flat(p), subs: subs.filter(s => !s.projectId || s.projectId === projectId), boq, entries, proc, docs, ipcs };
}

module.exports = { flat, recs, projectBundle };
