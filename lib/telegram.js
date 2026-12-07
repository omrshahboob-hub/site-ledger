'use strict';
// Telegram bot: reads messages in linked project groups and turns them into pending entries.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { q, one, exec, DATA, uid, audit, kv, filesInDb } = require('./db');
const { parseEntries } = require('./ai');
const { recs } = require('./store');
const C = require('./calc');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_BASE = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
let me = null, stopped = false;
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
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('file too large');
  return { buf, filePath: f.file_path };
}
const BLOCKED = /\.(exe|bat|cmd|com|msi|scr|ps1|vbs|js|jar|sh|apk|dll|html?|svg)$/i;
async function storeFile(link, buf, name, mime, category, sender, ref) {
  const inDb = filesInDb();
  let stored = 'db';
  if (!inDb) { const dir = path.join(DATA, 'uploads', link.company_id); fs.mkdirSync(dir, { recursive: true }); stored = uid(18); fs.writeFileSync(path.join(dir, stored), buf); }
  const id = uid();
  await exec(`INSERT INTO files(id,company_id,project_id,name,stored,mime,size,sha256,category,ref_col,ref_id,note,uploaded_by,uploaded_by_name)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [id, link.company_id, link.project_id, name.slice(0, 200), stored, mime, buf.length,
    crypto.createHash('sha256').update(buf).digest('hex'), category, ref ? ref.col : null, ref ? ref.id : null, 'من جروب تليجرام', null, 'Telegram: ' + sender]);
  if (inDb) await exec('INSERT INTO file_blobs(file_id,data) VALUES($1,$2)', [id, buf]);
  return id;
}

async function handleLinkCommand(m, code) {
  const v = await kv.take('tg:code:' + code);
  if (!v) return reply(m.chat.id, m.message_id, 'الكود غير صحيح أو انتهت صلاحيته. اطلب كوداً جديداً من النظام.\nThe code is wrong or expired.');
  await exec(`INSERT INTO tg_links(chat_id,company_id,project_id,title,linked_by) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(chat_id) DO UPDATE SET company_id=excluded.company_id, project_id=excluded.project_id, title=excluded.title, linked_by=excluded.linked_by, at=now()`,
    [String(m.chat.id), v.company_id, v.project_id, String(m.chat.title || 'جروب').slice(0, 120), v.by]);
  const p = await one('SELECT data FROM records WHERE id=$1 AND company_id=$2', [v.project_id, v.company_id]);
  await audit({ company_id: v.company_id, user: null, action: 'telegram_linked', col: 'projects', rec_id: v.project_id, after: { group: m.chat.title } });
  reply(m.chat.id, m.message_id, `تم ربط هذا الجروب بمشروع «${p ? p.data.name : ''}».\nأي رسالة فيها كميات أو عمالة أو توريد أو تأخير هتتسجل وتروح للمكتب الفني للاعتماد.\nالملفات (PDF، رسومات) بتتحفظ في أرشيف المشروع.`);
}

async function handleMessage(m) {
  const text = (m.text || m.caption || '').trim();
  const chatId = String(m.chat.id);
  const cmd = text.match(/^\/link(?:@\w+)?\s+(SL-[0-9A-F]{8})/i);
  if (cmd) return handleLinkCommand(m, cmd[1].toUpperCase());
  if (/^\/start|^\/help/.test(text)) return reply(chatId, m.message_id, 'أنا بوت سجل الموقع. أضفني لجروب المشروع كأدمن، ثم أرسل في الجروب:\n/link الكود\n(الكود من النظام: الإدخال والاعتماد ← جروب تليجرام).');
  const link = await one('SELECT * FROM tg_links WHERE chat_id=$1', [chatId]);
  if (!link) return;
  const company = await one('SELECT * FROM companies WHERE id=$1', [link.company_id]);
  if (!company || !company.active) return;
  const sender = ([m.from && m.from.first_name, m.from && m.from.last_name].filter(Boolean).join(' ') + (m.from && m.from.username ? ` (@${m.from.username})` : '')).slice(0, 150);

  if (m.document) {
    const name = m.document.file_name || 'ملف';
    if (BLOCKED.test(name)) return reply(chatId, m.message_id, 'نوع الملف غير مسموح.');
    try {
      const { buf } = await download(m.document.file_id);
      await storeFile(link, buf, name, m.document.mime_type || 'application/octet-stream', 'من تليجرام', sender);
      reply(chatId, m.message_id, '📎 اتحفظ الملف في أرشيف المشروع.');
    } catch (e) { reply(chatId, m.message_id, 'تعذّر حفظ الملف (الحد الأقصى 20 ميجا).'); }
    if (!text) return;
  }
  if (m.voice || m.audio) return reply(chatId, m.message_id, 'الرسائل الصوتية غير مدعومة حالياً. اكتب الكمية نصاً من فضلك.');
  const photo = m.photo && m.photo.length ? m.photo[m.photo.length - 1] : null;
  if (!photo && !/\d/.test(text)) return; // ignore chit-chat without numbers

  let image = null, photoBuf = null;
  if (photo) { try { const d = await download(photo.file_id, 8 * 1024 * 1024); photoBuf = d.buf; image = { buf: d.buf, mime: 'image/jpeg' }; } catch (e) { /* keep going with text */ } }
  const boq = await recs(link.company_id, 'boq', link.project_id);
  const subs = (await recs(link.company_id, 'subs')).filter(s => !s.projectId || s.projectId === link.project_id);
  const today = C.todayISO();
  let list;
  try { list = await parseEntries({ text, image, boq, subs, today, companyId: link.company_id }); }
  catch (e) {
    if (e.code === 'not_granted') list = [{ type: 'note', date: today, note: text || 'صورة من الموقع' }];
    else return reply(chatId, m.message_id, 'تعذّر تحليل الرسالة الآن. هتتسجل يدوياً من المكتب الفني.');
  }
  const project = await one('SELECT data FROM records WHERE id=$1', [link.project_id]);
  const locked = project ? project.data.lockedThrough : null;
  const created = [];
  for (const x of list) {
    let date = x.date || today;
    if (locked && date.slice(0, 7) <= locked) date = today;
    const data = { ...x, projectId: link.project_id, date, source: 'telegram', sender, raw: text.slice(0, 2000), status: 'pending', byName: 'Telegram: ' + sender };
    const id = uid();
    await exec('INSERT INTO records(id,company_id,col,project_id,data,created_by) VALUES($1,$2,$3,$4,$5,$6)', [id, link.company_id, 'entries', link.project_id, JSON.stringify(data), 'telegram']);
    await audit({ company_id: link.company_id, user: { id: 'telegram', name: 'Telegram: ' + sender }, action: 'create', col: 'entries', rec_id: id, after: data });
    created.push({ id, data, b: boq.find(q => q.id === x.boqId) });
  }
  if (photoBuf) await storeFile(link, photoBuf, `صورة الموقع ${today}.jpg`, 'image/jpeg', 'صور الموقع', sender, created[0] ? { col: 'entries', id: created[0].id } : null);
  if (!created.length) return;
  const lines = created.map(({ data: d, b }) => `• ${TYPES[d.type]}${b ? ': ' + (b.code ? b.code + ' ' : '') + b.desc : ''}${d.actual != null ? ` — ${d.actual} ${d.unit}` : ''}${d.planned != null ? ` (المخطط ${d.planned})` : ''}${d.labor != null ? ` — ${d.labor} عامل` : ''}${d.delayHours != null ? ` — ${d.delayHours} ساعة` : ''}`);
  const batch = uid(8);
  await kv.set('tg:batch:' + batch, { ids: created.map(c => c.id), from: m.from && m.from.id, company_id: link.company_id }, 24 * 3600e3);
  reply(chatId, m.message_id, `سجّلت:\n${lines.join('\n')}\n\nبانتظار اعتماد المكتب الفني.`, { reply_markup: { inline_keyboard: [[{ text: '❌ إلغاء (لو فيه خطأ)', callback_data: 'x:' + batch }]] } });
}

async function handleCallback(cb) {
  const m = /^x:([\w-]+)$/.exec(cb.data || '');
  if (!m) return;
  const b = await kv.get('tg:batch:' + m[1]);
  if (!b) return call('answerCallbackQuery', { callback_query_id: cb.id, text: 'انتهت مهلة الإلغاء.' }).catch(() => {});
  if (b.from !== (cb.from && cb.from.id)) return call('answerCallbackQuery', { callback_query_id: cb.id, text: 'صاحب الرسالة فقط يقدر يلغيها.', show_alert: true }).catch(() => {});
  let n = 0;
  for (const id of b.ids) n += await exec("UPDATE records SET archived=TRUE, updated_at=now() WHERE id=$1 AND company_id=$2 AND NOT archived AND data->>'status'='pending'", [id, b.company_id]);
  await audit({ company_id: b.company_id, user: { id: 'telegram', name: 'Telegram' }, action: 'cancel_by_sender', col: 'entries', after: { count: n } });
  await kv.del('tg:batch:' + m[1]);
  await call('answerCallbackQuery', { callback_query_id: cb.id, text: n ? 'اتلغى.' : 'لا يمكن الإلغاء بعد الاعتماد.' }).catch(() => {});
  if (cb.message) call('editMessageText', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: (cb.message.text || '') + '\n\n(أُلغي بواسطة المرسل)' }).catch(() => {});
}

async function loop() {
  let offset = parseInt((await kv.get('tg:offset')) || 0, 10);
  while (!stopped) {
    try {
      const ups = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] });
      for (const u of ups) {
        offset = u.update_id + 1; await kv.set('tg:offset', offset);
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
const stop = () => { stopped = true; };
module.exports = { start, stop, enabled, botName, handleMessage, handleCallback };
