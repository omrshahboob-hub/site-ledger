'use strict';
// AI extraction (site messages, letters, screenshots). Prompts live on the server only.
const { one } = require('./db');
const { fail } = require('./http');

function parseJSON(t) {
  t = String(t || '').replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw fail(502, 'تعذّر قراءة نتيجة التحليل.', 'Could not read the analysis result.', 'bad_output');
  return JSON.parse(t.slice(a, b + 1));
}

async function underLimit(companyId) {
  const limit = parseInt(process.env.AI_DAILY_LIMIT || '400', 10);
  const day = new Date().toISOString().slice(0, 10);
  const r = await one(`INSERT INTO ai_usage(company_id,day,n) VALUES($1,$2,1)
    ON CONFLICT(company_id,day) DO UPDATE SET n=ai_usage.n+1 RETURNING n`, [companyId, day]);
  return r.n <= limit;
}

const enabled = () => !!process.env.ANTHROPIC_API_KEY;

// image: { buf: Buffer, mime: 'image/jpeg' }
async function aiJSON(prompt, image, companyId) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw fail(503, 'التحليل الذكي غير مفعّل على الخادم بعد.', 'Smart analysis is not enabled on the server yet.', 'not_granted');
  if (companyId && !(await underLimit(companyId))) throw fail(429, 'وصلت شركتك للحد اليومي للتحليل الذكي. حاول بكرة.', 'Your company reached today\'s analysis limit. Try again tomorrow.', 'rate_limited');
  const content = [];
  if (image && /^image\/(jpeg|png|gif|webp)$/.test(image.mime)) content.push({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.buf.toString('base64') } });
  content.push({ type: 'text', text: String(prompt).slice(0, 40000) + '\n\nأرجع JSON صالحاً فقط، بدون أي شرح.' });
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 60000);
  let r;
  try {
    r = await fetch((process.env.AI_BASE_URL || 'https://api.anthropic.com') + '/v1/messages', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-sonnet-5-5', max_tokens: 3000, messages: [{ role: 'user', content }] })
    });
  } catch (e) { throw fail(502, 'خدمة التحليل لم ترد. حاول مرة أخرى.', 'The analysis service did not respond. Try again.', 'ai_error'); }
  finally { clearTimeout(timer); }
  if (!r.ok) {
    const txt = await r.text().catch(() => '');
    console.error('AI error', r.status, txt.slice(0, 300));
    throw fail(502, 'تعذّر التحليل الآن. حاول بعد دقيقة.', 'Analysis failed. Try again in a minute.', r.status === 429 ? 'rate_limited' : 'ai_error');
  }
  const j = await r.json();
  return parseJSON((j.content || []).filter(c => c.type === 'text').map(c => c.text).join(''));
}

const iso = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '';
const numOrNull = v => (v === null || v === undefined || v === '' || !isFinite(+v)) ? null : +v;
const TYPES = ['qty', 'material', 'labor', 'equip', 'delay', 'note'];

// Site message -> entries
async function parseEntries({ text, image, boq, subs, today, companyId }) {
  const prompt = `أنت مساعد مكتب فني في مشروع إنشاءات. حوّل رسالة الموقع التالية إلى إدخالات منظمة. الرسالة قد تكون بالعربي أو الإنجليزي أو مختلطة.
القواعد: استخدم فقط ما ورد في الرسالة أو الصورة ولا تخترع أرقاماً. إذا لم تكن الرسالة تقريراً عن أعمال الموقع أرجع entries فارغة.
اربط كل إدخال ببند BOQ ومقاول من القوائم (id) إن أمكن وإلا null. التاريخ YYYY-MM-DD (اليوم ${today} إذا لم يُذكر؛ "امبارح" = أمس).
الأنواع: qty كمية منفّذة، material توريد مواد للموقع، labor عمالة (العدد في labor)، equip معدات (الوصف في equipment)، delay تأخير أو توقف (الساعات في delayHours)، note ملاحظة.
planned = المخطط إذا ذُكر، actual = الفعلي.
القوائم: ${JSON.stringify({ boq: boq.slice(0, 300).map(b => ({ id: b.id, code: b.code, desc: b.desc, unit: b.unit })), subs: subs.map(s => ({ id: s.id, name: s.name, trade: s.trade })) })}
الشكل: {"entries":[{"type":"qty","date":"YYYY-MM-DD","boqId":null,"subId":null,"planned":null,"actual":null,"unit":"","labor":null,"equipment":"","delayHours":null,"note":"وصف قصير"}]}
الرسالة: <<<${String(text || '').slice(0, 8000)}>>>`;
  const out = await aiJSON(prompt, image, companyId);
  const ids = new Set(boq.map(b => b.id)), sids = new Set(subs.map(s => s.id));
  return ((out && out.entries) || []).slice(0, 40).map(x => {
    const b = ids.has(x.boqId) ? boq.find(q => q.id === x.boqId) : null;
    return { type: TYPES.includes(x.type) ? x.type : 'note', date: iso(x.date) || today, boqId: b ? b.id : null,
      subId: sids.has(x.subId) ? x.subId : (b && b.subId) || null, planned: numOrNull(x.planned), actual: numOrNull(x.actual),
      unit: String(x.unit || (b && b.unit) || '').slice(0, 20), labor: numOrNull(x.labor), equipment: String(x.equipment || '').slice(0, 200),
      delayHours: numOrNull(x.delayHours), note: String(x.note || '').slice(0, 500) };
  });
}

// Letter / drawing stamp / email -> document register fields
async function parseDoc({ text, image, project, boq, today, companyId, kinds, statuses }) {
  const prompt = `أنت مسؤول التحكم في المستندات (Document Controller) لدى المقاول في مشروع "${project.name || ''}" (المالك: ${project.client || 'غير محدد'}، الاستشاري: ${project.consultant || 'غير محدد'}). استخرج بيانات المستند التالي.
القواعد: لا تخترع معلومات غير موجودة. التواريخ YYYY-MM-DD (اليوم ${today}). إذا طُلب الرد خلال عدد أيام احسب due من تاريخ المستند.
kind واحد من: ${kinds.join(', ')} (letter_in = خطاب وارد إلينا، letter_out = صادر منا، mom = محضر اجتماع، vo = أمر تغيير).
status واحد من: ${statuses.join(', ')} (أكواد الاستشاري: A معتمد، B معتمد بملاحظات، C يعاد التقديم، D مرفوض؛ خطاب وارد يحتاج رداً = review).
needsVO = true إذا كان المستند تعليمات أو تغيير قد يرتب تكلفة أو مدة إضافية.
boqId من القائمة إن أمكن وإلا null: ${JSON.stringify(boq.slice(0, 300).map(b => ({ id: b.id, code: b.code, desc: b.desc })))}
أرجع JSON فقط: {"kind":"","ref":"","title":"","rev":0,"discipline":"","from":"","to":"","date":"","due":"","status":"","boqId":null,"needsVO":false,"note":"المطلوب باختصار"}
المستند: <<<${String(text || '').slice(0, 10000)}>>>`;
  const o = (await aiJSON(prompt, image, companyId)) || {};
  const kind = kinds.includes(o.kind) ? o.kind : 'letter_in';
  return { kind, ref: String(o.ref || '').slice(0, 60), title: String(o.title || '').slice(0, 300), rev: numOrNull(o.rev) || 0,
    discipline: String(o.discipline || '').slice(0, 60), from: String(o.from || '').slice(0, 160), to: String(o.to || '').slice(0, 160),
    date: iso(o.date) || today, due: iso(o.due), status: statuses.includes(o.status) ? o.status : 'review',
    boqId: boq.some(b => b.id === o.boqId) ? o.boqId : null, needsVO: !!o.needsVO, note: String(o.note || '').slice(0, 1000) };
}

module.exports = { aiJSON, parseEntries, parseDoc, enabled };
