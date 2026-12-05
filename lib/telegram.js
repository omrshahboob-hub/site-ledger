'use strict';
// Telegram bot: reads messages in linked project groups, turns them into pending entries.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db, DATA, uid, now, audit, kv } = require('./db');
const { aiJSON } = require('./ai');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_BASE = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
let me = null;
const enabled = () => !!TOKEN;
const botName = () => (me && me.username) || null;
const TYPES = { qty: 'كمية منفّذة', material: 'توريد مواد', labor: 'عمالة', equip: 'معدات', delay: 'تأخير / توقف', note: 'ملاحظة' };

async function call(method, body) {
  const r = await fetch(`${TG_BASE}/bot${TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`telegram ${method}: ${j.description || r.status}`);
  return j.result;
}
const reply = (chatId, msgId, text, extra) => call('sendMessage', { chat_id: chatId, text, reply_to_message_id: msgId, allow_sending_without_reply: true, ...(extra || {}) }).catch(e => console.error(e.message));

async function download(fileId, maxBytes = 20 * 1024 * 1024) {
  const f = await call('getFile', { file_id: fileId });
  if (f.file_size && f.file_size > maxBytes) throw new Error('file too large');
  const r = await fetch(`${TG_BASE}/file/bot${TOKEN}/${f.file_path}`);
  if (!r.ok) throw new Error('download failed');
  return { buf: Buffer.from(await r.arrayBuffer()), filePath: f.file_path };
}
function storeFile(link, buf, name, mime, category, sender, ref) {
  const dir = path.join(DATA, 'uploads', link.company_id); fs.mkdirSync(dir, { recursive: true });
  const stored = uid(18); fs.writeFileSync(path.join(dir, stored), buf);
  const id = uid();
  db.prepare(`INSERT INTO files(id,company_id,project_id,name,stored,mime,size,sha256,category,ref_col,ref_id,note,uploaded_by,uploaded_by_name,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, link.company_id, link.project_id, name.slice(0, 200), stored, mime, buf.length,
    crypto.createHash('sha256').update(buf).digest('hex'), category, ref ? ref.col : null, ref ? ref.id : null, 'من جروب تليجرام', null, 'Telegram: ' + sender, now());
  return id;
}
const recs = (link, col) => db.prepare('SELECT id, data FROM records WHERE company_id=? AND col=? AND project_id IS ? AND archived=0').all(link.company_id, col, col === 'subs' ? null : link.project_id).map(r => ({ id: r.id, ...JSON.parse(r.data) }));

async function handleLinkCommand(m, code) {
  const v = kv.get('tg:code:' + code);
  if (!v) return reply(m.chat.id, m.message_id, 'الكود غير صحيح أو انتهت صلاحيته. اطلب كوداً جديداً من النظام.');
  kv.del('tg:code:' + code);
  db.prepare('INSERT INTO tg_links(chat_id,company_id,project_id,title,linked_by,at) VALUES(?,?,?,?,?,?) ON CONFLICT(chat_id) DO UPDATE SET company_id=excluded.company_id, project_id=excluded.project_id, title=excluded.title, linked_by=excluded.linked_by, at=excluded.at')
    .run(String(m.chat.id), v.company_id, v.project_id, String(m.chat.title || 'جروب'), v.by, now());
  const p = db.prepare('SELECT data FROM records WHERE id=?').get(v.project_id);
  audit({ company_id: v.company_id, user: null, action: 'telegram_linked', col: 'projects', rec_id: v.project_id, after: { group: m.chat.title } });
  reply(m.chat.id, m.message_id, `تم ربط هذا الجروب بمشروع «${p ? JSON.parse(p.data).name : ''}».\nأي رسالة فيها كميات أو عمالة أو توريد أو تأخير هتتسجل وتروح للمكتب الفني للاعتماد.\nالملفات (PDF، رسومات) بتتحفظ في أرشيف المشروع.`);
}

async function handleMessage(m) {
  const text = (m.text || m.caption || '').trim();
  const chatId = String(m.chat.id);
  const cmd = text.match(/^\/link(?:@\w+)?\s+(SL-[0-9A-F]{8})/i);
  if (cmd) return handleLinkCommand(m, cmd[1].toUpperCase());
  if (/^\/start|^\/help/.test(text)) return reply(chatId, m.message_id, 'أنا بوت سجل الموقع. أضفني لجروب المشروع كأدمن، ثم أرسل في الجروب:\n/link الكود\n(الكود من النظام: الإدخال والاعتماد ← جروب تليجرام).');
  const link = db.prepare('SELECT * FROM tg_links WHERE chat_id=?').get(chatId);
  if (!link) return;
  const company = db.prepare('SELECT * FROM companies WHERE id=?').get(link.company_id);
  if (!company || !company.active) return;
  const sender = [m.from && m.from.first_name, m.from && m.from.last_name].filter(Boolean).join(' ') + (m.from && m.from.username ? ` (@${m.from.username})` : '');

  if (m.document) {
    try {
      const { buf } = await download(m.document.file_id);
      storeFile(link, buf, m.document.file_name || 'ملف', m.document.mime_type || 'application/octet-stream', 'من تليجرام', sender);
      reply(chatId, m.message_id, '📎 اتحفظ الملف في أرشيف المشروع.');
    } catch (e) { reply(chatId, m.message_id, 'تعذّر حفظ الملف (الحد الأقصى 20 ميجا).'); }
    if (!text) return;
  }
  if (m.voice || m.audio) return reply(chatId, m.message_id, 'الرسائل الصوتية غير مدعومة حالياً. اكتب الكمية نصاً من فضلك.');
  const photo = m.photo && m.photo.length ? m.photo[m.photo.length - 1] : null;
  if (!photo && !/\d/.test(text)) return; // ignore chit-chat without numbers

  let image = null, photoBuf = null;
  if (photo) { try { const d = await download(photo.file_id, 8 * 1024 * 1024); photoBuf = d.buf; image = { buf: d.buf, mime: 'image/jpeg' }; } catch (e) { /* keep going with text */ } }
  const boq = recs(link, 'boq'), subs = db.prepare("SELECT id, data FROM records WHERE company_id=? AND col='subs' AND archived=0").all(link.company_id).map(r => ({ id: r.id, ...JSON.parse(r.data) }));
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const prompt = `أنت مساعد مكتب فني في مشروع إنشاءات. حوّل رسالة الموقع التالية إلى إدخالات منظمة.
القواعد: استخدم فقط ما ورد في الرسالة أو الصورة ولا تخترع أرقاماً. إذا لم تكن الرسالة تقريراً عن أعمال الموقع أرجع entries فارغة. اربط كل إدخال ببند BOQ ومقاول من القوائم (id) إن أمكن وإلا null. التاريخ YYYY-MM-DD (اليوم ${today} إذا لم يُذكر). الأنواع: qty كمية منفّذة، material توريد مواد للموقع، labor عمالة (العدد في labor)، equip معدات، delay تأخير أو توقف (الساعات في delayHours)، note ملاحظة.
planned = المخطط إذا ذُكر، actual = الفعلي.
القوائم: ${JSON.stringify({ boq: boq.slice(0, 250).map(b => ({ id: b.id, code: b.code, desc: b.desc, unit: b.unit })), subs: subs.map(s => ({ id: s.id, name: s.name, trade: s.trade })) })}
الشكل: {"entries":[{"type":"qty","date":"YYYY-MM-DD","boqId":null,"subId":null,"planned":null,"actual":null,"unit":"","labor":null,"delayHours":null,"note":"وصف قصير بالعربي"}]}
الرسالة: <<<${text.slice(0, 6000)}>>>`;
  let out;
  try { out = await aiJSON(prompt, image, link.company_id); }
  catch (e) {
    if (e.code === 'not_granted') { out = { entries: [{ type: 'note', note: text || 'صورة من الموقع' }] }; }
    else return reply(chatId, m.message_id, 'تعذّر تحليل الرسالة الآن. هتتسجل يدوياً من المكتب الفني.');
  }
  const project = db.prepare('SELECT data FROM records WHERE id=?').get(link.project_id);
  const locked = project ? JSON.parse(project.data).lockedThrough : null;
  const num = v => (v === null || v === undefined || v === '' || !isFinite(+v)) ? null : +v;
  const created = [];
  for (const x of (out && out.entries) || []) {
    const type = TYPES[x.type] ? x.type : 'note';
    let date = /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? x.date : today;
    if (locked && date.slice(0, 7) <= locked) date = today;
    const b = boq.find(q => q.id === x.boqId), s = subs.find(q => q.id === x.subId);
    const data = { projectId: link.project_id, type, date, boqId: b ? b.id : null, subId: s ? s.id : (b && b.subId) || null,
      planned: num(x.planned), actual: num(x.actual), unit: String(x.unit || (b && b.unit) || ''), labor: num(x.labor), delayHours: num(x.delayHours),
      note: String(x.note || '').slice(0, 500), source: 'telegram', sender, raw: text.slice(0, 2000), status: 'pending', byName: 'Telegram: ' + sender };
    const id = uid(), t = now();
    db.prepare('INSERT INTO records(id,company_id,col,project_id,data,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(id, link.company_id, 'entries', link.project_id, JSON.stringify(data), 'telegram', t, t);
    audit({ company_id: link.company_id, user: { id: 'telegram', name: 'Telegram: ' + sender }, action: 'create', col: 'entries', rec_id: id, after: data });
    created.push({ id, data, b });
  }
  if (photoBuf) storeFile(link, photoBuf, `صورة الموقع ${today}.jpg`, 'image/jpeg', 'صور الموقع', sender, created[0] ? { col: 'entries', id: created[0].id } : null);
  if (!created.length) return;
  const lines = created.map(({ data: d, b }) => `• ${TYPES[d.type]}${b ? ': ' + (b.code ? b.code + ' ' : '') + b.desc : ''}${d.actual != null ? ` — ${d.actual} ${d.unit}` : ''}${d.planned != null ? ` (المخطط ${d.planned})` : ''}${d.labor != null ? ` — ${d.labor} عامل` : ''}${d.delayHours != null ? ` — ${d.delayHours} ساعة` : ''}`);
  const batch = uid(8);
  kv.set('tg:batch:' + batch, { ids: created.map(c => c.id), from: m.from && m.from.id, company_id: link.company_id }, 24 * 3600e3);
  reply(chatId, m.message_id, `سجّلت:\n${lines.join('\n')}\n\nبانتظار اعتماد المكتب الفني.`, { reply_markup: { inline_keyboard: [[{ text: '❌ إلغاء (لو فيه خطأ)', callback_data: 'x:' + batch }]] } });
}

async function handleCallback(q) {
  const m = /^x:(\w+)$/.exec(q.data || '');
  if (!m) return;
  const b = kv.get('tg:batch:' + m[1]);
  if (!b) return call('answerCallbackQuery', { callback_query_id: q.id, text: 'انتهت مهلة الإلغاء.' }).catch(() => {});
  if (b.from !== (q.from && q.from.id)) return call('answerCallbackQuery', { callback_query_id: q.id, text: 'صاحب الرسالة فقط يقدر يلغيها.', show_alert: true }).catch(() => {});
  let n = 0;
  for (const id of b.ids) {
    const r = db.prepare("SELECT data FROM records WHERE id=? AND company_id=? AND archived=0").get(id, b.company_id);
    if (r && JSON.parse(r.data).status === 'pending') { db.prepare('UPDATE records SET archived=1, updated_at=? WHERE id=?').run(now(), id); n++; }
  }
  audit({ company_id: b.company_id, user: { id: 'telegram', name: 'Telegram' }, action: 'cancel_by_sender', col: 'entries', after: { count: n } });
  kv.del('tg:batch:' + m[1]);
  await call('answerCallbackQuery', { callback_query_id: q.id, text: n ? 'اتلغى.' : 'لا يمكن الإلغاء بعد الاعتماد.' }).catch(() => {});
  if (q.message) call('editMessageText', { chat_id: q.message.chat.id, message_id: q.message.message_id, text: (q.message.text || '') + '\n\n(أُلغي بواسطة المرسل)' }).catch(() => {});
}

async function loop() {
  let offset = parseInt((kv.get('tg:offset') || 0), 10);
  for (;;) {
    try {
      const ups = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] });
      for (const u of ups) {
        offset = u.update_id + 1; kv.set('tg:offset', offset);
        try { if (u.message) await handleMessage(u.message); else if (u.callback_query) await handleCallback(u.callback_query); }
        catch (e) { console.error('telegram handler', e.message); }
      }
    } catch (e) { console.error(e.message); await new Promise(r => setTimeout(r, 5000)); }
  }
}

async function start() {
  if (!TOKEN) { console.log('[Site Ledger] Telegram bot disabled (no TELEGRAM_BOT_TOKEN).'); return; }
  try { me = await call('getMe'); console.log(`[Site Ledger] Telegram bot @${me.username} running.`); loop(); }
  catch (e) { console.error('[Site Ledger] Telegram start failed:', e.message); }
}
module.exports = { start, enabled, botName, handleMessage, handleCallback };
