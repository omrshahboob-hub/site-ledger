'use strict';
// Errors carry both languages; the error handler answers in the caller's language.
class AppError extends Error {
  constructor(status, ar, en, code) { super(en || ar); this.status = status; this.ar = ar; this.en = en || ar; this.code = code; }
}
const fail = (status, ar, en, code) => new AppError(status, ar, en, code || (status === 403 ? 'forbidden' : status === 404 ? 'not_found' : undefined));
const langOf = req => {
  const h = String(req.headers['x-lang'] || '').toLowerCase();
  if (h === 'en' || h === 'ar') return h;
  if (req.user && req.user.lang) return req.user.lang;
  return /^en/i.test(String(req.headers['accept-language'] || '')) ? 'en' : 'ar';
};
const say = (req, ar, en) => (langOf(req) === 'en' ? en : ar);
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { AppError, fail, langOf, say, wrap };
