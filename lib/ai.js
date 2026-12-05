'use strict';
const { db } = require('./db');

function parseJSON(t) {
  t = String(t || '').replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw Object.assign(new Error('AI returned no JSON'), { code: 'bad_output' });
  return JSON.parse(t.slice(a, b + 1));
}

function underLimit(companyId) {
  const limit = parseInt(process.env.AI_DAILY_LIMIT || '400', 10);
  const day = new Date().toISOString().slice(0, 10);
  const r = db.prepare('SELECT n FROM ai_usage WHERE company_id=? AND day=?').get(companyId, day);
  if (r && r.n >= limit) return false;
  db.prepare('INSERT INTO ai_usage(company_id,day,n) VALUES(?,?,1) ON CONFLICT(company_id,day) DO UPDATE SET n=n+1').run(companyId, day);
  return true;
}

// image: { buf: Buffer, mime: 'image/jpeg' }
async function aiJSON(prompt, image, companyId) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw Object.assign(new Error('AI is not configured'), { code: 'not_granted', status: 503 });
  if (companyId && !underLimit(companyId)) throw Object.assign(new Error('Daily AI limit reached'), { code: 'rate_limited', status: 429 });
  const content = [];
  if (image && /^image\/(jpeg|png|gif|webp)$/.test(image.mime)) content.push({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.buf.toString('base64') } });
  content.push({ type: 'text', text: String(prompt).slice(0, 30000) + '\n\nأرجع JSON صالحاً فقط، بدون أي شرح.' });
  const r = await fetch((process.env.AI_BASE_URL || 'https://api.anthropic.com') + '/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-sonnet-5-5', max_tokens: 2500, messages: [{ role: 'user', content }] })
  });
  if (!r.ok) {
    const txt = await r.text().catch(() => '');
    console.error('AI error', r.status, txt.slice(0, 300));
    throw Object.assign(new Error('AI request failed'), { code: r.status === 429 ? 'rate_limited' : 'ai_error', status: 502 });
  }
  const j = await r.json();
  return parseJSON((j.content || []).filter(c => c.type === 'text').map(c => c.text).join(''));
}

module.exports = { aiJSON };
