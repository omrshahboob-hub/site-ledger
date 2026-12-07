'use strict';
// HTML -> PDF with headless Chromium. One browser is kept warm and reused.
const fs = require('fs');
const path = require('path');

let browserP = null;
function chromePath() {
  const c = [process.env.CHROME_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'];
  return c.find(p => p && fs.existsSync(p)) || null;
}
const available = () => !!chromePath();

async function browser() {
  if (!browserP) {
    const puppeteer = require('puppeteer-core');
    browserP = puppeteer.launch({ executablePath: chromePath(), headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--font-render-hinting=none'] })
      .then(b => { b.on('disconnected', () => { browserP = null; }); return b; })
      .catch(e => { browserP = null; throw e; });
  }
  return browserP;
}

async function htmlToPdf(html, { landscape } = {}) {
  const b = await browser();
  const page = await b.newPage();
  try {
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', r => (r.url().startsWith('data:') || r.url() === 'about:blank') ? r.continue() : r.abort()); // nothing leaves the server
    await page.setContent(html, { waitUntil: 'load', timeout: 30000 });
    await page.evaluateHandle('document.fonts.ready').catch(() => {});
    return Buffer.from(await page.pdf({ format: 'A4', landscape: !!landscape, printBackground: true,
      margin: { top: '14mm', bottom: '16mm', left: '12mm', right: '12mm' }, displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#888;font-family:sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' }));
  } finally { await page.close().catch(() => {}); }
}

// fonts embedded in every report, so PDFs look the same everywhere
let fontCss = null;
function embeddedFonts() {
  if (fontCss != null) return fontCss;
  const dir = path.join(path.dirname(require.resolve('@fontsource/ibm-plex-sans-arabic/package.json')), 'files');
  const parts = [];
  for (const w of [400, 600, 700]) for (const sub of ['arabic', 'latin']) {
    const f = path.join(dir, `ibm-plex-sans-arabic-${sub}-${w}-normal.woff2`);
    if (fs.existsSync(f)) parts.push(`@font-face{font-family:'Plex';font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(f).toString('base64')}) format('woff2');}`);
  }
  fontCss = parts.join('\n');
  return fontCss;
}

async function close() { if (browserP) { const b = await browserP.catch(() => null); browserP = null; if (b) await b.close().catch(() => {}); } }

module.exports = { htmlToPdf, available, embeddedFonts, close };
