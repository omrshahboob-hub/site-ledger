'use strict';
// Lists Arabic UI strings that have no English translation yet: node scripts/i18n-check.js
const fs = require('fs'), path = require('path');
const pub = path.join(__dirname, '..', 'public');
global.window = {}; require(path.join(pub, 'js', 'i18n.js'));
const keys = new Set();
for (const f of ['js/app.js', 'js/owner.js', 'js/ui.js', 'js/login.js']) {
  const s = fs.readFileSync(path.join(pub, f), 'utf8'); const re = /\bt\(\s*'((?:[^'\\]|\\.)*)'/g; let m;
  while ((m = re.exec(s))) keys.add(m[1].replace(/\\n/g, '\n').replace(/\\'/g, "'"));
}
for (const m of fs.readFileSync(path.join(pub, 'login.html'), 'utf8').matchAll(/data-t="([^"]+)"/g)) keys.add(m[1]);
const missing = [...keys].filter(k => /[؀-ۿ]/.test(k) && !window.SL_EN[k]);
if (missing.length) { console.log('Missing English for:\n' + missing.join('\n')); process.exitCode = 1; } else console.log('All', keys.size, 'UI strings translated.');
