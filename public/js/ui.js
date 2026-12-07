// Shared browser helpers: API client, DOM builder, formatting, toasts, dialogs.
(function () {
  'use strict';
  const LANG_KEY = 'sl_lang';
  let lang = 'ar';
  try { lang = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ar'; } catch (e) { /* storage blocked */ }

  // ---------- i18n ----------
  function t(ar, vars) {
    let s = lang === 'en' ? ((window.SL_EN && window.SL_EN[ar]) || ar) : ar;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? ''));
    return s;
  }
  function setLang(l, persist) {
    lang = l === 'en' ? 'en' : 'ar';
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* ignore */ }
    document.documentElement.lang = lang; document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    if (persist) req('POST', '/api/me/lang', { lang }).catch(() => {});
  }
  const getLang = () => lang;

  // ---------- API ----------
  async function req(method, url, body) {
    const o = { method, headers: { 'X-Requested-With': 'SL', 'X-Lang': lang }, credentials: 'same-origin' };
    if (body instanceof FormData) o.body = body;
    else if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    let r;
    try { r = await fetch(url, o); } catch (e) { const x = new Error(t('تعذّر الاتصال بالخادم. تأكد من الإنترنت.')); x.code = 'offline'; throw x; }
    let j = null; try { j = await r.json(); } catch (e) { /* no body */ }
    if (r.status === 401 && url !== '/api/login' && location.pathname !== '/login') { location.href = '/login'; }
    if (!r.ok) { const e = new Error((j && j.error) || ('HTTP ' + r.status)); e.code = (j && j.code) || (r.status === 403 ? 'forbidden' : 'error'); e.status = r.status; throw e; }
    return j;
  }
  // file download through fetch so errors show as toasts
  async function download(url, fallbackName) {
    const r = await fetch(url, { headers: { 'X-Lang': lang }, credentials: 'same-origin' });
    if (!r.ok) { let m = 'HTTP ' + r.status; try { m = (await r.json()).error || m; } catch (e) { /* not json */ } throw new Error(m); }
    const ct = r.headers.get('content-type') || '';
    const blob = await r.blob();
    const u = URL.createObjectURL(blob);
    if (ct.startsWith('text/html')) { window.open(u, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(u), 60000); return; }
    const cd = r.headers.get('content-disposition') || '';
    const m = /filename\*=UTF-8''([^;]+)/.exec(cd);
    const a = document.createElement('a'); a.href = u; a.download = m ? decodeURIComponent(m[1]) : (fallbackName || 'download');
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
  }

  // ---------- DOM ----------
  function h(tag, a, ...kids) {
    const e = document.createElement(tag);
    if (a) for (const k in a) {
      const v = a[k]; if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k === 'value') e.value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'hidden' || k === 'multiple' || k === 'required') e[k] = !!v;
      else if (k === 'style') e.style.cssText = v;
      else if (k === 'html') { /* never used: no raw HTML */ }
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(9)) { if (c == null || c === false) continue; e.append(c instanceof Node ? c : document.createTextNode(String(c))); }
    return e;
  }
  const $ = (q, r = document) => r.querySelector(q);
  const ICONS = {
    dash: 'M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z', inbox: 'M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 12h-4a3 3 0 0 1-6 0H5V5h14z',
    plan: 'M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V9h14zM7 11h5v5H7z', tech: 'M3 3h18v4H3zm0 6h18v4H3zm0 6h18v4H3z',
    ipc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm-1 7V3.5L18.5 9zM8 13h8v2H8zm0 4h8v2H8z', exec: 'M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z',
    proc: 'M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM1 2v2h2l3.6 7.6-1.4 2.4A2 2 0 0 0 7 17h12v-2H7.4l1.1-2h7.5c.8 0 1.4-.4 1.7-1l3.6-6.5A1 1 0 0 0 20.4 4H5.2l-.9-2zm16 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    docs: 'M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5z', files: 'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z',
    alerts: 'M1 21h22L12 2zm12-3h-2v-2h2zm0-4h-2v-4h2z', reports: 'M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM9 17H7v-7h2zm4 0h-2V7h2zm4 0h-2v-4h2z',
    setup: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.9c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
    users: 'M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0h-1c1.2.8 2 2 2 3.5V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z',
    audit: 'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2 4.9l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8z',
    account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z', menu: 'M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z',
    logout: 'M10 17l1.4-1.4L8.8 13H20v-2H8.8l2.6-2.6L10 7l-5 5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4z', globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-3a15 15 0 0 0-1.3-3.6A8 8 0 0 1 18.9 8zM12 4c.8 1.2 1.5 2.5 1.9 4h-3.8c.4-1.5 1.1-2.8 1.9-4zM4.3 14a8 8 0 0 1 0-4h3.4a16 16 0 0 0 0 4zm.8 2h3a15 15 0 0 0 1.3 3.6A8 8 0 0 1 5.1 16zm3-8h-3a8 8 0 0 1 4.3-3.6C8.8 5.5 8.4 6.7 8.1 8zM12 20c-.8-1.2-1.5-2.5-1.9-4h3.8c-.4 1.5-1.1 2.8-1.9 4zm2.3-6H9.7a14 14 0 0 1 0-4h4.6a14 14 0 0 1 0 4zm.3 5.6c.6-1.1 1-2.3 1.3-3.6h3a8 8 0 0 1-4.3 3.6zm1.7-5.6a16 16 0 0 0 0-4h3.4a8 8 0 0 1 0 4z',
    pdf: 'M20 2H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-8.5 7.5c0 .8-.7 1.5-1.5 1.5H9v2H7.5V6H10c.8 0 1.5.7 1.5 1.5zm5 2c0 .8-.7 1.5-1.5 1.5h-2.5V6H15c.8 0 1.5.7 1.5 1.5zm4-3.5H19v1h1.5V9H19v2h-1.5V6h3zM9 9.5h1v-2H9zM4 6H2v14a2 2 0 0 0 2 2h14v-2H4zm10 5.5h1v-4h-1z',
    xls: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm-1.2 16L11 15.1 9.2 18H7.4l2.7-4.2L7.5 10h1.8l1.7 2.7 1.7-2.7h1.8l-2.6 3.8 2.7 4.2zM13 9V3.5L18.5 9z',
    plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z', check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z', x: 'M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z',
    edit: 'M3 17.2V21h3.8l11-11-3.7-3.8zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.7z', spark: 'M12 2 9.5 9.5 2 12l7.5 2.5L12 22l2.5-7.5L22 12l-7.5-2.5z',
    upload: 'M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z', archive: 'M20.5 5.2 19.1 3.5C18.9 3.2 18.5 3 18 3H6c-.5 0-.9.2-1.2.5L3.5 5.2C3.2 5.6 3 6 3 6.5V19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.5c0-.5-.2-.9-.5-1.3zM12 17.5 6.5 12H10v-2h4v2h3.5zM5.1 5l.8-1h12l.9 1z',
    lock: 'M18 8h-1V6A5 5 0 0 0 7 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0z'
  };
  function icon(name, size) {
    const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size || 18); s.setAttribute('height', size || 18); s.setAttribute('aria-hidden', 'true'); s.classList.add('ic');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', ICONS[name] || ''); p.setAttribute('fill', 'currentColor'); s.append(p); return s;
  }

  // ---------- formatting ----------
  const num = v => { const n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : 0; };
  const f0 = n => Math.round(num(n)).toLocaleString('en-US');
  const f2 = n => (Math.round(num(n) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const money = n => num(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = n => (Math.round(num(n) * 10) / 10).toLocaleString('en-US') + '%';
  const fmtDT = x => { if (!x) return '—'; const d = new Date(x); return isNaN(d) ? String(x) : d.toLocaleDateString('en-CA') + ' ' + d.toTimeString().slice(0, 5); };
  const fmtSize = n => n > 1048576 ? f2(n / 1048576) + ' MB' : Math.max(1, Math.round(num(n) / 1024)) + ' KB';

  // ---------- toast & dialogs ----------
  function toast(msg, kind) {
    let box = $('#toasts'); if (!box) { box = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
    const e = h('div', { class: 'toast ' + (kind || '') }, msg); box.append(e);
    setTimeout(() => e.classList.add('out'), 3200); setTimeout(() => e.remove(), 3700);
  }
  function modal(title, body, actions, opts) {
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); if (last) last.focus(); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    const last = document.activeElement;
    const box = h('div', { class: 'modal' + (opts && opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'mh' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': t('إغلاق'), onclick: close }, icon('x'))),
      h('div', { class: 'mb' }, body),
      actions && actions.length ? h('div', { class: 'mf' }, actions.map(a => h('button', { class: a.cls || '', type: 'button', onclick: async () => { if (a.run) { const r = await a.run(close); if (r === false) return; } close(); } }, a.label))) : null);
    const ov = h('div', { class: 'overlay', onclick: e => { if (e.target === ov) close(); } }, box);
    document.body.append(ov); document.addEventListener('keydown', onKey);
    setTimeout(() => { const f = box.querySelector('input,select,textarea,button.pri'); if (f) f.focus(); }, 30);
    return close;
  }
  function confirmBox(msg, okLabel, danger) {
    return new Promise(res => {
      let done = false;
      const close = modal(t('تأكيد'), h('p', null, msg), [
        { label: t('إلغاء'), run: () => { done = true; res(false); } },
        { label: okLabel || t('تأكيد'), cls: danger ? 'danger' : 'pri', run: () => { done = true; res(true); } }]);
      const obs = new MutationObserver(() => { if (!document.contains(document.querySelector('.overlay'))) { obs.disconnect(); if (!done) res(false); } });
      obs.observe(document.body, { childList: true });
      return close;
    });
  }

  // ---------- forms ----------
  // fields: [{k, label, type:'text'|'num'|'date'|'month'|'select'|'textarea'|'check'|'email', opts:[[v,l]], span, req, dir, ph}]
  function formGrid(fields, x, onChange) {
    return h('div', { class: 'form' }, fields.filter(Boolean).map(f => {
      if (f.type === 'html') return h('div', { class: f.span === 'full' ? 'full' : '' }, f.node);
      let inp;
      const set = v => { x[f.k] = v; if (onChange) onChange(f.k, v); };
      if (f.type === 'select') inp = h('select', { onchange: e => set(e.target.value), disabled: f.disabled }, f.opts.map(([v, l]) => h('option', { value: v, selected: String(x[f.k] ?? '') === String(v) }, l)));
      else if (f.type === 'textarea') inp = h('textarea', { placeholder: f.ph || '', oninput: e => set(e.target.value), rows: f.rows || 3 }, x[f.k] ?? '');
      else if (f.type === 'check') return h('label', { class: 'chk ' + (f.span === 'full' ? 'full' : '') }, h('input', { type: 'checkbox', checked: !!x[f.k], onchange: e => set(e.target.checked) }), f.label);
      else inp = h('input', { type: f.type === 'num' ? 'text' : (f.type || 'text'), inputmode: f.type === 'num' ? 'decimal' : null, value: x[f.k] ?? '', placeholder: f.ph || '', dir: f.dir || (f.type === 'num' || f.type === 'email' ? 'ltr' : null), required: f.req, disabled: f.disabled, oninput: e => set(e.target.value), onchange: e => set(e.target.value) });
      return h('label', { class: f.span === 'full' ? 'full' : f.span === 2 ? 'span2' : '' }, h('span', null, f.label, f.req ? h('b', { class: 'req' }, ' *') : null), inp, f.hint ? h('small', null, f.hint) : null);
    }));
  }
  function formModal(title, fields, values, onSave, opts) {
    const x = { ...(values || {}) };
    const err = h('div', { class: 'form-err', role: 'alert' });
    modal(title, h('div', null, formGrid(fields, x), err), [
      { label: t('إلغاء') },
      { label: (opts && opts.saveLabel) || t('حفظ'), cls: 'pri', run: async () => { err.textContent = ''; try { await onSave(x); return true; } catch (e) { err.textContent = e.message; return false; } } }
    ], { wide: opts && opts.wide });
  }

  // ---------- tables ----------
  // cols: [{l, v(row)->node|string, n(bool numeric), cls, w}]
  function table(cols, rows, opts) {
    opts = opts || {};
    if (!rows.length) return h('div', { class: 'empty' }, opts.empty || t('لا توجد بيانات.'));
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' + (opts.compact ? ' compact' : '') },
      cols.some(c => c.l) ? h('thead', null, h('tr', null, cols.map(c => h('th', { class: c.n ? 'n' : '', style: c.w ? `min-width:${c.w}px` : null }, c.l)))) : null,
      h('tbody', null, rows.map((r, i) => h('tr', { class: opts.rowClass ? opts.rowClass(r) || '' : '' }, cols.map(c => h('td', { class: (c.n ? 'n ' : '') + (c.cls || '') }, c.v(r, i)))))),
      opts.foot ? h('tfoot', null, h('tr', null, cols.map((c, i) => h('td', { class: c.n ? 'n' : '' }, opts.foot[i] ?? '')))) : null));
  }
  const chip = (txt, cls) => h('span', { class: 'chip ' + (cls || '') }, txt);
  const kpi = (l, v, d, cls) => h('div', { class: 'card kpi ' + (cls || '') }, h('div', { class: 'l' }, l), h('div', { class: 'v' }, v), d ? h('div', { class: 'd' }, d) : null);
  const btn = (label, onclick, cls, ic) => h('button', { type: 'button', class: cls || '', onclick }, ic ? icon(ic, 16) : null, label);

  window.SL = { t, setLang, getLang, req, download, h, $, icon, num, f0, f2, money, pct, fmtDT, fmtSize, toast, modal, confirmBox, formGrid, formModal, table, chip, kpi, btn };
  setLang(lang);
})();
