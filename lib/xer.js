'use strict';
// Minimal Primavera P6 XER reader: activities, WBS names and relationships.
function parseTables(text) {
  const T = {}; let cur = null, fields = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\r$/, '');
    if (line.startsWith('%T')) { cur = line.split('\t')[1]; T[cur] = []; fields = null; }
    else if (line.startsWith('%F') && cur) fields = line.split('\t').slice(1);
    else if (line.startsWith('%R') && cur && fields) { const v = line.split('\t').slice(1); const o = {}; fields.forEach((f, i) => { o[f] = v[i] ?? ''; }); T[cur].push(o); }
  }
  return T;
}
const day = v => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v || '')); return m ? m[1] : null; };
const PRED = { PR_FS: 'FS', PR_SS: 'SS', PR_FF: 'FF', PR_SF: 'SF' };

// returns { project, activities: [{code,name,wbs,start,finish,actStart,actFinish,progress,preds,isMilestone,totalFloat}] }
function readXer(text) {
  const T = parseTables(text);
  if (!T.TASK || !T.TASK.length) throw new Error('No activities (TASK table) in this file');
  const wbs = {}; for (const w of T.PROJWBS || []) wbs[w.wbs_id] = w;
  const wbsPath = id => { const parts = []; let w = wbs[id], guard = 0; while (w && guard++ < 20) { if (w.proj_node_flag === 'Y') break; parts.unshift(w.wbs_name || w.wbs_short_name); w = wbs[w.parent_wbs_id]; } return parts.join(' / '); };
  const code = {}; for (const t of T.TASK) code[t.task_id] = t.task_code;
  const preds = {};
  for (const p of T.TASKPRED || []) {
    if (!code[p.pred_task_id]) continue;
    const lagDays = Math.round((parseFloat(p.lag_hr_cnt) || 0) / 8);
    (preds[p.task_id] = preds[p.task_id] || []).push(`${code[p.pred_task_id]} ${PRED[p.pred_type] || 'FS'}${lagDays ? (lagDays > 0 ? '+' : '') + lagDays : ''}`);
  }
  const acts = T.TASK.slice(0, 5000).map(t => {
    const start = day(t.act_start_date) || day(t.restart_date) || day(t.target_start_date) || day(t.early_start_date);
    const finish = day(t.act_end_date) || day(t.reend_date) || day(t.target_end_date) || day(t.early_end_date) || start;
    const tf = t.total_float_hr_cnt !== undefined && t.total_float_hr_cnt !== '' ? Math.round(parseFloat(t.total_float_hr_cnt) / 8) : null;
    return {
      code: String(t.task_code || '').slice(0, 60), name: String(t.task_name || '').slice(0, 300), wbs: wbsPath(t.wbs_id).slice(0, 200),
      start, finish, blStart: day(t.target_start_date) || start, blFinish: day(t.target_end_date) || finish,
      actStart: day(t.act_start_date), actFinish: day(t.act_end_date),
      progress: Math.max(0, Math.min(100, parseFloat(t.phys_complete_pct) || (t.status_code === 'TK_Complete' ? 100 : 0))),
      preds: (preds[t.task_id] || []).join(', ').slice(0, 2000),
      isMilestone: /Mile/i.test(t.task_type || ''), totalFloat: tf
    };
  }).filter(a => a.code && a.start);
  const proj = (T.PROJECT || [])[0] || {};
  return { project: { code: proj.proj_short_name || '', dataDate: day(proj.last_recalc_date) || null }, activities: acts };
}

module.exports = { readXer, parseTables };
