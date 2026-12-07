(function () {
  'use strict';
  const { t, h, $, icon, num, f0, f2, money, pct, fmtDT, fmtSize, toast, modal, confirmBox, formGrid, formModal, table, chip, kpi, btn, req, download, getLang, setLang } = SL;
  const C = window.SLCalc;
  const S = { me: null, projects: [], subs: [], pid: null, boq: [], entries: [], proc: [], docs: [], ipcs: [], files: [], tab: 'dash', ready: false, parsed: [], ui: {} };
  const can = k => !!(S.me && S.me.perms && S.me.perms[k]);
  const P = () => S.projects.find(p => p.id === S.pid);
  const today = () => C.todayISO();
  const monthOf = d => String(d || '').slice(0, 7);
  const cur = () => (S.me && S.me.company && S.me.company.currency) || 'QAR';
  const tol = () => num(P() && P().tolerance != null && P().tolerance !== '' ? P().tolerance : 3) / 100;
  const boqOf = id => S.boq.find(b => b.id === id);
  const subOf = id => S.subs.find(s => s.id === id);
  const boqLabel = b => b ? (b.code ? b.code + ' · ' : '') + (b.desc || '') : '—';
  const enc = encodeURIComponent;

  // ---------- labels ----------
  const TYPES = () => ({ qty: t('كمية منفّذة'), material: t('توريد مواد'), labor: t('عمالة'), equip: t('معدات'), delay: t('تأخير / توقف'), note: t('ملاحظة') });
  const SRC = () => ({ manual: t('يدوي'), whatsapp: t('واتساب'), email: t('إيميل'), telegram: t('تليجرام') });
  const DOCK = () => ({ letter_in: t('خطاب وارد'), letter_out: t('خطاب صادر'), drawing: t('رسم عقد / تصميم'), shop: t('رسم تنفيذي (Shop Drawing)'), submittal: t('اعتماد مواد (Submittal)'), rfi: t('استفسار فني (RFI)'), ncr: t('عدم مطابقة (NCR)'), wir: t('طلب استلام أعمال (WIR)'), mir: t('طلب استلام مواد (MIR)'), mom: t('محضر اجتماع'), vo: t('أمر تغيير'), other: t('مستند آخر') });
  const DST = () => ({ draft: t('مسودة'), submitted: t('مُقدَّم / مُرسل'), review: t('تحت المراجعة / يحتاج رد'), A: t('معتمد (A)'), B: t('معتمد بملاحظات (B)'), C: t('يُعاد التقديم (C)'), D: t('مرفوض (D)'), answered: t('تم الرد'), info: t('للعلم'), closed: t('مغلق') });
  const PST = () => ({ ordered: t('مطلوب'), partial: t('توريد جزئي'), delivered: t('تم التوريد'), cancelled: t('ملغي') });
  const FCATS = () => [['contracts', t('عقود')], ['drawings', t('رسومات')], ['letters', t('خطابات')], ['submittals', t('اعتمادات مواد')], ['rfi', t('استفسارات فنية')], ['ipc', t('مستخلصات')], ['invoices', t('فواتير وأوامر شراء')], ['mom', t('محاضر اجتماعات')], ['qa', t('جودة واستلامات')], ['photos', t('صور الموقع')], ['schedules', t('جداول زمنية')], ['telegram', t('من تليجرام')], ['other', t('أخرى')]];
  const catLabel = c => (FCATS().find(x => x[0] === c) || [c, c === 'من تليجرام' ? t('من تليجرام') : c === 'صور الموقع' ? t('صور الموقع') : c])[1];
  const REVK = ['drawing', 'shop', 'submittal'];
  const dOpen = d => ['draft', 'submitted', 'review'].includes(d.status || 'submitted');
  const dLive = () => S.docs.filter(d => !d.superseded);
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const docCat = k => ({ letter_in: 'letters', letter_out: 'letters', drawing: 'drawings', shop: 'drawings', submittal: 'submittals', rfi: 'rfi', ncr: 'qa', wir: 'qa', mir: 'qa', mom: 'mom', vo: 'contracts' })[k] || 'other';
  const opts = (o, blank) => (blank ? [['', blank]] : []).concat(Object.entries(o));
  const boqOpts = () => [['', t('— بند BOQ —')]].concat(S.boq.map(b => [b.id, boqLabel(b)]));
  const subOpts = () => [['', t('— مقاول باطن —')]].concat(S.subs.map(s => [s.id, s.name]));
  const statusChip = s => chip(({ approved: t('معتمد'), pending: t('بانتظار الاعتماد'), rejected: t('مرفوض') })[s || 'pending'], ({ approved: 'c-grn', pending: 'c-amb', rejected: 'c-red' })[s || 'pending']);

  // ---------- data ----------
  const rows = list => list.map(r => ({ id: r.id, ...r.data }));
  async function loadBase() {
    const [p, s] = await Promise.all([req('GET', '/api/c/projects'), req('GET', '/api/c/subs')]);
    S.projects = rows(p); S.subs = rows(s);
    if (!S.pid || !P()) { let saved = null; try { saved = localStorage.getItem('sl_pid'); } catch (e) { /* ignore */ } S.pid = (S.projects.find(x => x.id === saved) || S.projects[0] || {}).id || null; }
  }
  async function loadProject() {
    if (!S.pid) { S.boq = S.entries = S.proc = S.docs = S.ipcs = S.files = []; return; }
    const qs = '?projectId=' + enc(S.pid);
    const [b, e, pr, d, i, f] = await Promise.all(['boq', 'entries', 'procurement', 'docs', 'ipcs'].map(c => req('GET', '/api/c/' + c + qs)).concat([req('GET', '/api/files' + qs)]));
    S.boq = rows(b); S.entries = rows(e).sort((a, c) => (c.date || '').localeCompare(a.date || '') || (c.createdAt || '').localeCompare(a.createdAt || ''));
    S.proc = rows(pr); S.docs = rows(d); S.ipcs = rows(i); S.files = rows(f);
    S.subs = S.subs.filter(s => !s.projectId || s.projectId === S.pid);
  }
  let loading = null;
  async function refresh(quiet) {
    if (loading) return loading;
    loading = (async () => {
      try { await loadBase(); await loadProject(); S.ready = true; }
      catch (e) { if (!quiet) toast(e.message, 'bad'); }
      finally { loading = null; }
      const a = document.activeElement;
      if (quiet && a && $('#view').contains(a) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName)) { S.dirty = true; renderChrome(); return; }
      render();
    })();
    return loading;
  }
  async function act(fn, okMsg) {
    try { const r = await fn(); if (okMsg) toast(okMsg, 'good'); await refresh(); return r; }
    catch (e) { toast(e.message, 'bad'); return null; }
  }
  const add = (col, data, scoped = true) => act(() => req('POST', '/api/c/' + col, scoped ? { ...data, projectId: S.pid } : data));
  const upd = (col, id, data, msg) => act(() => req('PATCH', `/api/c/${col}/${enc(id)}`, data), msg);
  async function arch(col, id, label) {
    if (!(await confirmBox(t('أرشفة «{x}»؟ تبقى محفوظة في سجل التعديلات ولا تُحذف نهائياً.', { x: label || '' }), t('أرشفة'), true))) return;
    await act(() => req('DELETE', `/api/c/${col}/${enc(id)}`), t('تمت الأرشفة'));
  }
  async function getFile(url, name) { try { await download(url, name); } catch (e) { toast(e.message, 'bad'); } }
  const ro = () => !can('write');

  // ---------- alerts (cross-checks between departments) ----------
  function alerts() {
    const A = [], T = tol(), now = Date.now(), m = monthOf(today()), td = today();
    const add_ = (sev, dept, title, detail, go) => A.push({ sev, dept, title, detail, go });
    const st_ = b => C.itemStats(b, S.entries, S.proc);
    for (const b of S.boq) {
      const st = st_(b), L = boqLabel(b), u = b.unit || '';
      if (st.qty && st.exec > st.qty * (1 + T)) add_('high', t('المكتب الفني'), t('تجاوز كمية العقد: {x}', { x: L }), t('المنفّذ {a} {u} مقابل {b} في العقد (+{p}). يحتاج أمر تغيير قبل إدراجه في المستخلص.', { a: f2(st.exec), u, b: f2(st.qty), p: pct((st.exec / st.qty - 1) * 100) }), 'tech');
      if (st.exec > 0 && st.delivered > st.exec * (1 + T)) add_('high', t('المشتريات / التنفيذ'), t('هالك مواد أعلى من المسموح: {x}', { x: L }), t('المورَّد {a} والمنفّذ {b} ← هالك {p} والحد {l}.', { a: f2(st.delivered), b: f2(st.exec), p: pct((st.delivered / st.exec - 1) * 100), l: pct(T * 100) }), 'proc');
      if (st.delivered > 0 && st.exec > st.delivered * (1 + T)) add_('med', t('المشتريات / التنفيذ'), t('منفّذ أكثر من المورَّد: {x}', { x: L }), t('المنفّذ {a} والمورَّد المسجّل {b}. إما توريد غير مسجّل أو كمية منفّذة مبالغ فيها.', { a: f2(st.exec), b: f2(st.delivered) }), 'proc');
      if (st.avgBuy != null && st.rate && st.avgBuy > st.rate) add_('high', t('المشتريات'), t('سعر الشراء أعلى من سعر البند: {x}', { x: L }), t('متوسط سعر الشراء {a} مقابل سعر العقد {b} للوحدة. البند يخسر قبل التنفيذ.', { a: f2(st.avgBuy), b: f2(st.rate) }), 'proc');
      if (st.plPct != null && st.qty) {
        if (st.plPct >= 1 && st.actPct < 0.999) add_('high', t('التخطيط'), t('بند متأخر عن موعد انتهائه: {x}', { x: L }), t('كان مفروض ينتهي {d}، والمنفّذ {p} فقط.', { d: b.finish, p: pct(st.actPct * 100) }), 'plan');
        else if (st.plPct - st.actPct > 0.1) add_('med', t('التخطيط'), t('بند متأخر عن الخطة: {x}', { x: L }), t('المخطط حتى اليوم {a} والمنفّذ {b}.', { a: pct(st.plPct * 100), b: pct(st.actPct * 100) }), 'plan');
      }
      if (!b.subId) add_('low', t('المكتب الفني'), t('بند بدون مقاول باطن: {x}', { x: L }), t('لن يظهر في أي مستخلص حتى تحدد المقاول.'), 'tech');
      if (!b.start || !b.finish) add_('low', t('التخطيط'), t('بند بدون تواريخ: {x}', { x: L }), t('أضف تاريخ البداية والنهاية ليدخل في متابعة الجدول.'), 'plan');
    }
    for (const e of S.entries) {
      const b = boqOf(e.boqId);
      if (e.status === 'approved' && e.type === 'qty' && e.planned != null && e.planned !== '' && num(e.planned) > 0) {
        const d = (num(e.actual) - num(e.planned)) / num(e.planned);
        if (Math.abs(d) > T) add_(d > 0 ? 'high' : 'med', t('التنفيذ'), (d > 0 ? t('استهلاك أعلى من المخطط: {x}', { x: boqLabel(b) }) : t('كمية أقل من المخطط: {x}', { x: boqLabel(b) })), t('{d}: المخطط {a} والمنفّذ {b} ({p}).', { d: e.date, a: f2(e.planned), b: f2(e.actual), p: (d > 0 ? '+' : '') + pct(d * 100) }), 'exec');
      }
      if (e.status === 'approved' && e.type === 'qty' && !b) add_('med', t('المكتب الفني'), t('كمية معتمدة بدون بند BOQ'), `${e.date}: ${e.note || ''}`, 'exec');
      if (e.status === 'pending' && now - Date.parse(e.createdAt || e.date) > 2 * 864e5) add_('med', t('المكتب الفني'), t('إدخال ينتظر الاعتماد أكثر من يومين'), `${e.date} · ${TYPES()[e.type] || ''} · ${boqLabel(b)}`, 'inbox');
    }
    for (const p of S.proc) if (p.status !== 'cancelled' && num(p.qtyOrdered) && num(p.qtyDelivered) > num(p.qtyOrdered) * (1 + T)) add_('med', t('المشتريات'), t('توريد أكثر من أمر الشراء: {x}', { x: p.material || '' }), t('المطلوب {a} والمورَّد {b} · {s}', { a: f2(p.qtyOrdered), b: f2(p.qtyDelivered), s: p.supplier || '' }), 'proc');
    const delays = {};
    for (const e of S.entries) if (e.status === 'approved' && e.type === 'delay' && monthOf(e.date) === m) { const k = e.subId || '—'; delays[k] = (delays[k] || 0) + num(e.delayHours); }
    for (const k in delays) if (delays[k] > 0) add_('low', t('التخطيط'), t('سجلات تأخير هذا الشهر: {x}', { x: (subOf(k) || {}).name || t('غير محدد') }), t('{h} ساعة توقف مسجّلة بتاريخها. تُستخدم كسجلات معاصرة في مطالبات التمديد.', { h: f2(delays[k]) }), 'plan');
    const live = dLive();
    for (const d of live) {
      const L = (d.ref || '') + ' · ' + (d.title || '');
      if (dOpen(d) && d.due && d.due < td) { const n = dayDiff(d.due, td); add_(n > 7 ? 'high' : 'med', t('المستندات والمراسلات'), t('متأخر الرد: {x}', { x: L }), t('{k} · المهلة {d} · متأخر {n} يوم', { k: DOCK()[d.kind] || '', d: d.due, n }), 'docs'); }
      if (d.needsVO && !d.voRef && d.status !== 'closed') add_('med', t('المكتب الفني'), t('تعليمات لها أثر تكلفة أو مدة بدون أمر تغيير: {x}', { x: L }), t('سجّل أمر تغيير أو إشعار مطالبة واربطه بالمستند قبل ما تفوت المهلة التعاقدية.'), 'docs');
    }
    const okd = x => x.some(d => d.status === 'A' || d.status === 'B');
    for (const b of S.boq) {
      const st = st_(b), L = boqLabel(b);
      const ms = live.filter(d => d.kind === 'submittal' && d.boqId === b.id), sd = live.filter(d => d.kind === 'shop' && d.boqId === b.id);
      if (st.delivered > 0 && !okd(ms)) add_(ms.length ? 'high' : 'med', t('المشتريات / المكتب الفني'), t('توريد مواد قبل اعتماد العينة: {x}', { x: L }), ms.length ? t('اعتماد المواد بحالة «{s}» والمورَّد {a}.', { s: DST()[ms[0].status] || '', a: f2(st.delivered) }) : t('اتورد {a} {u} ولا يوجد اعتماد مواد مسجّل لهذا البند.', { a: f2(st.delivered), u: b.unit || '' }), 'docs');
      if (st.exec > 0 && sd.length && !okd(sd)) add_('high', t('التنفيذ / المكتب الفني'), t('تنفيذ قبل اعتماد الرسم التنفيذي: {x}', { x: L }), t('المنفّذ {a} والرسم {r} بحالة «{s}».', { a: f2(st.exec), r: sd[0].ref || '', s: DST()[sd[0].status] || '' }), 'docs');
    }
    const o = { high: 0, med: 1, low: 2 };
    return A.sort((a, b) => o[a.sev] - o[b.sev]);
  }
  const chipSev = s => chip(({ high: t('عالي'), med: t('متوسط'), low: t('معلومة') })[s], ({ high: 'c-red', med: 'c-amb', low: 'c-blu' })[s]);
  const alertRow = a => h('div', { class: 'alert ' + a.sev }, chipSev(a.sev), h('div', null, h('strong', null, a.title), h('div', { class: 'sub' }, a.detail), h('div', { class: 'sub' }, t('القسم: {d}', { d: a.dept }))), h('a', { href: '#' + a.go }, t('افتح')));

  // ---------- shell ----------
  const NAV = () => [
    [t('نظرة عامة'), [['dash', t('لوحة المتابعة')], ['alerts', t('الأخطاء والتنبيهات')]]],
    [t('الموقع'), [['inbox', t('الإدخال والاعتماد')], ['exec', t('السجل اليومي')], ['plan', t('التخطيط والجدول')]]],
    [t('التجاري'), [['tech', t('جدول الكميات BOQ')], ['ipc', t('المستخلصات')], ['proc', t('المشتريات')]]],
    [t('المستندات'), [['docs', t('المستندات والمراسلات')], ['files', t('الملفات والأرشيف')], ['reports', t('التقارير')]]],
    [t('الإدارة'), [['setup', t('إعدادات المشروع')], ['users', t('المستخدمون والصلاحيات'), 'manageUsers'], ['audit', t('سجل التعديلات'), 'audit']]]
  ];
  const TABS = ['dash', 'alerts', 'inbox', 'exec', 'plan', 'tech', 'ipc', 'proc', 'docs', 'files', 'reports', 'setup', 'users', 'audit', 'account'];
  let A_ = [];
  function renderChrome() {
    const counts = { alerts: A_.filter(x => x.sev === 'high').length, inbox: S.entries.filter(e => e.status === 'pending').length, docs: dLive().filter(d => dOpen(d) && d.due && d.due < today()).length };
    const co = S.me.company || {};
    $('#side').replaceChildren(
      h('div', { class: 'brand' }, h('div', { class: 'mk' }, 'S'), h('div', null, h('b', null, t('سجل الموقع')), h('small', null, 'SITE LEDGER'))),
      h('div', { class: 'co-name', title: co.name || '' }, co.logo ? h('img', { src: co.logo, alt: '' }) : null, h('span', { dir: 'auto' }, co.name || '')),
      h('nav', { class: 'nav', 'aria-label': t('الأقسام') }, NAV().map(([g, items]) => [h('div', { class: 'grp' }, g), items.filter(i => !i[2] || can(i[2])).map(([k, l]) =>
        h('a', { href: '#' + k, class: S.tab === k ? 'on' : '', onclick: () => document.body.classList.remove('nav-open') }, icon(k), h('span', null, l), counts[k] ? h('span', { class: 'n' }, counts[k]) : null))])),
      h('div', { class: 'foot' }, 'v2.0 · ', h('a', { href: '#account', style: 'color:inherit' }, t('حسابي'))));
    const sel = h('select', { 'aria-label': t('المشروع'), onchange: e => { S.pid = e.target.value; try { localStorage.setItem('sl_pid', S.pid); } catch (x) { /* ignore */ } S.ui = {}; S.parsed = []; refresh(); } },
      S.projects.length ? S.projects.map(p => h('option', { value: p.id, selected: p.id === S.pid }, (p.code ? p.code + ' · ' : '') + (p.name || t('مشروع')))) : h('option', { value: '' }, t('لا يوجد مشروع')));
    const me = S.me;
    $('#top').replaceChildren(
      h('button', { class: 'icon-btn menu-btn', 'aria-label': t('القائمة'), onclick: () => document.body.classList.toggle('nav-open') }, icon('menu', 22)),
      h('div', { class: 'proj' }, sel, can('manageProjects') ? h('button', { class: 'sm', title: t('مشروع جديد'), onclick: newProject }, icon('plus', 16), h('span', { class: 'txt' }, t('مشروع'))) : null),
      h('div', { class: 'sp' }),
      h('button', { class: 'ghost sm', title: 'Language', onclick: () => { setLang(getLang() === 'en' ? 'ar' : 'en', true); render(); } }, icon('globe', 16), getLang() === 'en' ? 'العربية' : 'English'),
      h('a', { class: 'who', href: '#account', style: 'text-decoration:none' }, h('div', { class: 'av' }, (me.name || me.email || '?').trim().charAt(0).toUpperCase()), h('div', { class: 'txt' }, me.name || me.email, h('small', null, me.roleLabel))),
      h('button', { class: 'icon-btn', title: t('خروج'), 'aria-label': t('خروج'), onclick: async () => { try { await req('POST', '/api/logout'); } catch (e) { /* ignore */ } location.href = '/login'; } }, icon('logout', 20)));
  }
  function render() {
    if (!S.me) return;
    S.dirty = false;
    const hash = (location.hash || '#dash').slice(1);
    S.tab = TABS.includes(hash) && !(hash === 'users' && !can('manageUsers')) && !(hash === 'audit' && !can('audit')) ? hash : 'dash';
    A_ = S.pid ? alerts() : [];
    renderChrome();
    document.title = t('سجل الموقع') + ' · Site Ledger';
    const v = $('#view');
    if (S.me.mustChange) { v.replaceChildren(vAccount()); return; }
    if (!S.ready) return;
    if (!S.pid && !['setup', 'users', 'audit', 'account'].includes(S.tab)) { v.replaceChildren(welcome()); return; }
    const fn = { dash: vDash, alerts: vAlerts, inbox: vInbox, exec: vExec, plan: vPlan, tech: vTech, ipc: vIpc, proc: vProc, docs: vDocs, files: vFiles, reports: vReports, setup: vSetup, users: vUsers, audit: vAudit, account: vAccount }[S.tab];
    try { v.replaceChildren(fn()); } catch (e) { console.error(e); v.replaceChildren(h('div', { class: 'card empty' }, t('حدث خطأ في عرض الصفحة. حدّث الصفحة.'))); }
  }
  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
  const head = (title, sub, ...acts) => h('div', { class: 'ph' }, h('div', null, h('h1', null, title), sub ? h('p', { class: 'sub' }, sub) : null), h('div', { class: 'sp' }), h('div', { class: 'acts' }, acts));
  const welcome = () => h('div', { class: 'card accent', style: 'max-width:640px;margin:40px auto' }, h('h1', null, t('ابدأ أول مشروع')), h('p', { class: 'sub mt' }, t('أنشئ مشروعاً، ثم أضف بنود الـ BOQ والمقاولين الباطن، وبعدها كل إدخال من الموقع يتربط بهم.')),
    can('manageProjects') ? h('div', { class: 'mt' }, btn(t('إنشاء مشروع'), newProject, 'pri', 'plus')) : h('p', { class: 'note mt' }, t('اطلب من الإدارة أو مدير المشروع إنشاء المشروع وإعطاءك صلاحية عليه.')));
  const exportBtns = (url, name) => [btn('PDF', () => getFile(url + (url.includes('?') ? '&' : '?') + 'format=pdf', name + '.pdf'), 'sm', 'pdf'), btn('Excel', () => getFile(url + (url.includes('?') ? '&' : '?') + 'format=xlsx', name + '.xlsx'), 'sm', 'xls')];

  // ---------- project form ----------
  const projectFields = () => [
    { k: 'name', label: t('اسم المشروع'), req: true, span: 2 }, { k: 'code', label: t('كود المشروع'), dir: 'ltr' },
    { k: 'client', label: t('المالك / العميل') }, { k: 'consultant', label: t('الاستشاري') }, { k: 'contractor', label: t('المقاول الرئيسي') },
    { k: 'location', label: t('موقع المشروع') }, { k: 'contractValue', label: t('قيمة العقد'), type: 'num' }, { k: 'currency', label: t('العملة'), dir: 'ltr', ph: 'QAR' },
    { k: 'start', label: t('تاريخ البدء'), type: 'date' }, { k: 'finish', label: t('تاريخ الانتهاء التعاقدي'), type: 'date' },
    { k: 'tolerance', label: t('الحد المسموح للفروقات %'), type: 'num', hint: t('فرق المخطط والفعلي والهالك المقبول قبل التنبيه') },
    { k: 'retentionDefault', label: t('نسبة المحتجزات الافتراضية %'), type: 'num' },
    { k: 'description', label: t('وصف مختصر'), type: 'textarea', span: 'full' }];
  function newProject() {
    formModal(t('مشروع جديد'), projectFields(), { tolerance: 3, retentionDefault: 10, currency: cur() }, async x => {
      const r = await req('POST', '/api/c/projects', x);
      S.pid = r.id; try { localStorage.setItem('sl_pid', r.id); } catch (e) { /* ignore */ }
      toast(t('اتعمل المشروع'), 'good'); location.hash = '#setup'; await refresh();
    }, { wide: true });
  }

  // ---------- S-curve ----------
  function drawCurve(box) {
    const sc = C.sCurve(S.boq, S.entries, 48);
    if (!sc) { box.replaceChildren(h('div', { class: 'empty' }, t('أضف تواريخ للبنود لرسم المنحنى.'))); return; }
    const W = box.clientWidth || 640, H = box.clientHeight || 280, pts = sc.points;
    const max = Math.max(1, ...pts.map(q => Math.max(q.planned, q.actual || 0)));
    const L = 58, R = 14, Tp = 14, B = 30, rtl = getLang() !== 'en';
    const X = tm => L + (W - L - R) * (tm - sc.t0) / Math.max(1, sc.t1 - sc.t0), Y = v => Tp + (H - Tp - B) * (1 - v / max);
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('المنحنى التراكمي: المخطط مقابل المنفّذ')); svg.style.direction = 'ltr';
    const mk = (n, a, txt) => { const e = document.createElementNS(ns, n); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; svg.append(e); return e; };
    for (let k = 0; k <= 4; k++) { const v = max * k / 4; mk('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: '#dfe5eb' }); mk('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#7a8794' }, v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.round(v / 1e3) + 'K'); }
    const nowX = X(Math.min(Date.now(), sc.t1));
    mk('line', { x1: nowX, x2: nowX, y1: Tp, y2: H - B, stroke: '#c0392b', 'stroke-dasharray': '4 4' }); mk('text', { x: nowX + 4, y: Tp + 10, 'font-size': 11, fill: '#c0392b' }, t('اليوم'));
    const area = pts.map((q, i) => (i ? 'L' : 'M') + X(q.t) + ' ' + Y(q.planned)).join('') + `L${X(pts[pts.length - 1].t)} ${Y(0)}L${X(pts[0].t)} ${Y(0)}Z`;
    mk('path', { d: area, fill: '#c8962e', 'fill-opacity': .10 });
    mk('path', { d: pts.map((q, i) => (i ? 'L' : 'M') + X(q.t) + ' ' + Y(q.planned)).join(''), fill: 'none', stroke: '#c8962e', 'stroke-width': 2 });
    const ac = pts.filter(q => q.actual != null);
    if (ac.length) mk('path', { d: ac.map((q, i) => (i ? 'L' : 'M') + X(q.t) + ' ' + Y(q.actual)).join(''), fill: 'none', stroke: '#0f3d5e', 'stroke-width': 3, 'stroke-linejoin': 'round' });
    mk('text', { x: L, y: H - 8, 'font-size': 11, fill: '#7a8794' }, new Date(sc.t0).toISOString().slice(0, 10));
    mk('text', { x: W - R, y: H - 8, 'font-size': 11, 'text-anchor': 'end', fill: '#7a8794' }, new Date(sc.t1).toISOString().slice(0, 10));
    box.replaceChildren(svg);
    void rtl;
  }
  const curveCard = () => {
    const box = h('div', { class: 'fig' });
    setTimeout(() => drawCurve(box), 0);
    return h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('المنحنى التراكمي: المخطط مقابل المنفّذ ({c})', { c: cur() })), h('div', { class: 'sp' }),
      h('div', { class: 'legend' }, h('span', null, h('i', { style: 'background:#c8962e' }), t('المخطط')), h('span', null, h('i', { style: 'background:#0f3d5e' }), t('المنفّذ المعتمد')))), box);
  };
  window.addEventListener('resize', () => { clearTimeout(drawCurve.t); drawCurve.t = setTimeout(() => { const b = document.querySelector('.fig'); if (b) drawCurve(b); }, 150); });

  // ---------- dashboard ----------
  function vDash() {
    const T = C.projectTotals(S.boq, S.entries, S.proc), p = P(), A = A_;
    const op = dLive().filter(dOpen), lt = op.filter(d => d.due && d.due < today()).length;
    const lastIpc = S.ipcs.filter(i => i.status === 'certified').sort((a, b) => a.month < b.month ? 1 : -1)[0];
    const w = h('div');
    w.append(head(p.name || t('المشروع'), [p.client && t('المالك: {x}', { x: p.client }), p.consultant && t('الاستشاري: {x}', { x: p.consultant }), t('الحد المسموح للفروقات: {x}', { x: pct(tol() * 100) })].filter(Boolean).join(' · '),
      ...exportBtns(`/api/reports/monthly?projectId=${enc(S.pid)}&month=${monthOf(today())}`, 'Monthly_Report')));
    w.append(h('div', { class: 'grid g4' },
      kpi(t('قيمة العقد ({c})', { c: cur() }), f0(T.value), t('{n} بنداً', { n: S.boq.length })),
      kpi(t('المنفّذ المعتمد ({c})', { c: cur() }), f0(T.earned), T.value ? t('{p} من العقد', { p: pct(T.earned / T.value * 100) }) : ''),
      kpi(t('المخطط حتى اليوم ({c})', { c: cur() }), T.hasPlan ? f0(T.planned) : '—', T.spi != null ? t('مؤشر الأداء الزمني SPI {x}', { x: f2(T.spi) }) : t('أضف تواريخ البنود'), T.spi != null && T.spi < 0.9 ? 'bad' : ''),
      kpi(t('فرق الكميات هذا الشهر ({c})', { c: cur() }), (T.monthVar < 0 ? '−' : '+') + f0(Math.abs(T.monthVar)), T.monthVar < 0 ? t('استهلاك أعلى من المخطط') : t('ضمن المخطط أو أقل'), T.monthVar < 0 ? 'bad' : ''),
      kpi(t('بانتظار الاعتماد'), String(T.pending), t('إدخالات من الموقع'), T.pending ? '' : 'good'),
      kpi(t('مراسلات ومستندات مفتوحة'), String(op.length), lt ? t('{n} متأخرة الرد', { n: lt }) : t('لا يوجد تأخير'), lt ? 'bad' : ''),
      kpi(t('تنبيهات مهمة'), String(A.filter(a => a.sev === 'high').length), t('{n} متوسطة', { n: A.filter(a => a.sev === 'med').length }), A.some(a => a.sev === 'high') ? 'bad' : 'good'),
      kpi(t('آخر مستخلص معتمد'), lastIpc ? money(lastIpc.netDue) : '—', lastIpc ? `${(subOf(lastIpc.subId) || {}).name || ''} · ${lastIpc.month}` : t('لا يوجد بعد'))));
    const top = A.filter(a => a.sev !== 'low').slice(0, 5);
    w.append(h('div', { class: 'grid g2 mt' }, curveCard(),
      h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('أهم التنبيهات')), h('div', { class: 'sp' }), h('a', { href: '#alerts' }, t('كل التنبيهات'))),
        h('div', { class: 'grid mt' }, top.length ? top.map(alertRow) : h('div', { class: 'empty' }, t('لا توجد أخطاء أو تجاوزات حالياً.'))))));
    const items = S.boq.map(b => ({ b, st: C.itemStats(b, S.entries, S.proc) })).sort((a, c) => c.st.value - a.st.value).slice(0, 12);
    w.append(h('div', { class: 'grid g2 mt' },
      h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('التقدّم حسب البند')), h('div', { class: 'sp' }), h('a', { href: '#tech' }, t('كل البنود'))), h('div', { class: 'mt' }, progressTable(items))),
      h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('آخر الإدخالات')), h('div', { class: 'sp' }), h('a', { href: '#exec' }, t('السجل اليومي'))),
        h('div', { class: 'mt' }, table([
          { l: t('التاريخ'), v: e => e.date, n: true }, { l: t('النوع'), v: e => TYPES()[e.type] || '' }, { l: t('البند'), v: e => boqLabel(boqOf(e.boqId)) },
          { l: t('المصدر'), v: e => chip(SRC()[e.source] || t('يدوي')) }, { l: t('الحالة'), v: e => statusChip(e.status) }], S.entries.slice(0, 8), { empty: t('لا توجد إدخالات بعد.'), compact: true })))));
    return w;
  }
  function progressTable(items) {
    return table([
      { l: t('البند'), v: x => boqLabel(x.b), w: 180 },
      { l: t('العقد'), v: x => f2(x.st.qty) + ' ' + (x.b.unit || ''), n: true },
      { l: t('المنفّذ'), v: x => f2(x.st.exec), n: true },
      { l: t('التقدّم'), w: 130, v: x => h('div', null, h('div', { class: 'bar' + (x.st.over > 0 ? ' over' : ''), title: t('الخط الأحمر = المخطط حتى اليوم') }, h('i', { style: 'width:' + Math.min(100, x.st.actPct * 100) + '%' }), x.st.plPct != null ? h('b', { style: 'inset-inline-start:' + Math.min(100, x.st.plPct * 100) + '%' }) : null),
        h('div', { class: 'sub' }, pct(x.st.actPct * 100) + (x.st.plPct != null ? ' / ' + t('مخطط {p}', { p: pct(x.st.plPct * 100) }) : ''))) },
      { l: '', v: x => x.st.over > 0 ? chip(t('تجاوز'), 'c-red') : x.st.plPct != null && x.st.plPct - x.st.actPct > 0.1 ? chip(t('متأخر'), 'c-amb') : chip(t('سليم'), 'c-grn') }
    ], items, { empty: t('لا توجد بنود. أضفها من جدول الكميات.'), compact: true });
  }

  // ---------- alerts ----------
  function vAlerts() {
    const A = A_, w = h('div');
    w.append(head(t('الأخطاء والتنبيهات'), t('النظام يراجع الأقسام على بعض: التخطيط مع التنفيذ، والتنفيذ مع المشتريات، والكل مع العقد.')));
    w.append(h('div', { class: 'grid g3' }, kpi(t('عالي الخطورة'), String(A.filter(a => a.sev === 'high').length), null, A.some(a => a.sev === 'high') ? 'bad' : 'good'), kpi(t('متوسط'), String(A.filter(a => a.sev === 'med').length)), kpi(t('معلومات'), String(A.filter(a => a.sev === 'low').length))));
    if (!A.length) w.append(h('div', { class: 'card mt empty' }, t('لا توجد أخطاء. كل الأقسام متطابقة ضمن الحد المسموح.')));
    const by = {}; for (const a of A) (by[a.dept] = by[a.dept] || []).push(a);
    for (const d in by) w.append(h('div', { class: 'card mt' }, h('h2', null, `${d} (${by[d].length})`), h('div', { class: 'grid' }, by[d].map(alertRow))));
    w.append(h('details', { class: 'card mt' }, h('summary', null, h('strong', null, t('إيه اللي النظام بيراجعه؟'))), h('ul', { class: 'sub' },
      [t('المنفّذ أكبر من كمية العقد ← يحتاج أمر تغيير.'), t('الفرق بين المخطط والفعلي في أي إدخال أكبر من الحد المسموح.'), t('المورَّد أكبر من المنفّذ (هالك) أو أقل منه (توريد غير مسجّل).'), t('سعر الشراء أعلى من سعر البند في العقد.'), t('بند متأخر عن الخطة أو عدّى تاريخ نهايته.'), t('إدخالات متأخرة في الاعتماد.'), t('مراسلات متأخرة الرد أو تعليمات بدون أمر تغيير.'), t('توريد قبل اعتماد العينة، أو تنفيذ قبل اعتماد الرسم التنفيذي.')].map(x => h('li', null, x)))));
    return w;
  }

  // ---------- inbox ----------
  function vInbox() {
    const w = h('div');
    w.append(head(t('الإدخال والاعتماد'), t('أي رسالة من الموقع أو إيميل أو إدخال يدوي يتحول لأرقام، وما يدخلش الحسابات غير بعد اعتماد المكتب الفني.')));
    if (ro()) w.append(h('div', { class: 'note' }, t('صلاحيتك اطلاع فقط.')));
    if (!S.boq.length) w.append(h('div', { class: 'note info mt' }, t('أضف بنود الـ BOQ أولاً من جدول الكميات، عشان التحليل يربط الرسائل بالبنود الصحيحة.')));
    if (!ro()) {
      const txt = h('textarea', { rows: 5, placeholder: t('الصق هنا رسالة الواتساب أو نص الإيميل، مثلاً:\nصبينا سقف الدور الأول 98 م³ والمخطط 100، 12 عامل، المضخة اتأخرت ساعتين') });
      const sender = h('input', { placeholder: t('مثلاً م. أحمد – الموقع') });
      const src = h('select', null, Object.entries(SRC()).filter(([k]) => k !== 'telegram').map(([k, l]) => h('option', { value: k, selected: k === 'whatsapp' }, l)));
      const img = h('input', { type: 'file', accept: 'image/*' });
      const st = h('span', { class: 'sub', role: 'status' });
      const go = h('button', { class: 'pri', disabled: !S.me.ai, onclick: async () => {
        if (!txt.value.trim() && !img.files[0]) { st.textContent = t('الصق الرسالة الأول.'); return; }
        go.disabled = true; st.textContent = t('جارٍ التحليل…');
        try {
          const fd = new FormData(); fd.append('projectId', S.pid); fd.append('text', txt.value); if (img.files[0]) fd.append('image', img.files[0]);
          const r = await req('POST', '/api/ai/entries', fd);
          S.parsed = r.entries.map(x => ({ ...x, boqId: x.boqId || '', subId: x.subId || '', source: src.value, sender: sender.value, raw: txt.value.slice(0, 2000) }));
          st.textContent = S.parsed.length ? t('اتطلع {n} إدخال. راجعهم واحفظ.', { n: S.parsed.length }) : t('ما لقيتش أرقام واضحة في الرسالة.');
          render();
        } catch (e) { st.textContent = e.message; } finally { go.disabled = !S.me.ai; }
      } }, icon('spark', 16), t('حلّل الرسالة'));
      w.append(h('div', { class: 'grid g2 mt' },
        h('div', { class: 'card ai' }, h('h2', null, t('1 · الصق رسالة من الموقع')), txt,
          h('div', { class: 'form mt' }, h('label', null, t('المرسل'), sender), h('label', null, t('المصدر'), src), h('label', null, t('صورة شاشة (اختياري)'), img)),
          h('div', { class: 'row mt' }, go, st), !S.me.ai ? h('p', { class: 'note mt' }, t('التحليل الذكي غير مفعّل على الخادم بعد. استخدم الإدخال اليدوي.')) : null),
        h('div', { class: 'card' }, h('h2', null, t('2 · من جروب تليجرام (تلقائي)')), tgBox())));
    }
    if (S.parsed.length) w.append(parsedBox());
    if (!ro()) { const man = h('div', { class: 'card mt' }, h('h2', null, t('3 · إدخال يدوي')), manualForm()); if (S.me.ai) w.append(man); else w.insertBefore(man, w.children[1] || null); }
    const pend = S.entries.filter(e => e.status === 'pending');
    S.ui.sel = S.ui.sel || new Set();
    for (const id of [...S.ui.sel]) if (!pend.some(e => e.id === id)) S.ui.sel.delete(id);
    const decide = async (ids, status) => {
      let reason = '';
      if (status === 'rejected') { reason = await askText(t('سبب الرفض'), t('اكتب سبب الرفض (يظهر لمن سجّل الإدخال).')); if (reason === null) return; }
      const r = await act(() => req('POST', '/api/entries/decide', { ids, status, reason }));
      if (r) { toast(t('تم: {d} · تم تخطي: {s}', { d: r.done, s: r.skipped }), r.skipped ? '' : 'good'); S.ui.sel.clear(); render(); }
    };
    const mine = e => e.by === S.me.id;
    w.append(h('div', { class: 'card mt' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('بانتظار الاعتماد ({n})', { n: pend.length })), h('div', { class: 'sp' }),
      can('approve') && pend.length ? [btn(t('اعتماد المحدد ({n})', { n: S.ui.sel.size }), () => decide([...S.ui.sel], 'approved'), 'ok sm', 'check'), btn(t('رفض المحدد'), () => decide([...S.ui.sel], 'rejected'), 'no sm', 'x')] : null),
      h('div', { class: 'mt' }, entryTable(pend, {
        select: can('approve') ? { set: S.ui.sel, ok: e => !mine(e) } : null,
        actions: e => can('approve') && !mine(e) ? [btn(t('اعتماد'), () => decide([e.id], 'approved'), 'ok sm'), btn(t('رفض'), () => decide([e.id], 'rejected'), 'no sm')]
          : [mine(e) ? h('span', { class: 'sub' }, t('سجّلته أنت')) : null, (mine(e) || can('archive')) ? btn(t('إلغاء'), () => arch('entries', e.id, TYPES()[e.type]), 'ghost sm') : null],
        empty: t('لا يوجد شيء بانتظار الاعتماد.') }))));
    const rej = S.entries.filter(e => e.status === 'rejected' && e.by === S.me.id).slice(0, 10);
    if (rej.length) w.append(h('div', { class: 'card mt' }, h('h2', null, t('إدخالاتك المرفوضة')), entryTable(rej, { reason: true })));
    return w;
  }
  function askText(title, label) {
    return new Promise(res => {
      const x = { v: '' }; let done = false;
      modal(title, formGrid([{ k: 'v', label, type: 'textarea', span: 'full' }], x), [{ label: t('إلغاء'), run: () => { done = true; res(null); } }, { label: t('تأكيد'), cls: 'pri', run: () => { done = true; res(x.v || ''); } }]);
      const iv = setInterval(() => { if (!document.querySelector('.overlay')) { clearInterval(iv); if (!done) res(null); } }, 300);
    });
  }
  function entryTable(list, o) {
    o = o || {};
    const cols = [];
    if (o.select) cols.push({ l: h('input', { type: 'checkbox', 'aria-label': t('تحديد الكل'), checked: list.length && list.filter(o.select.ok).every(e => o.select.set.has(e.id)), onchange: ev => { for (const e of list.filter(o.select.ok)) ev.target.checked ? o.select.set.add(e.id) : o.select.set.delete(e.id); render(); } }),
      v: e => o.select.ok(e) ? h('input', { type: 'checkbox', checked: o.select.set.has(e.id), onchange: ev => { ev.target.checked ? o.select.set.add(e.id) : o.select.set.delete(e.id); render(); } }) : '' });
    cols.push({ l: t('التاريخ'), v: e => e.date, n: true }, { l: t('النوع'), v: e => TYPES()[e.type] || '' },
      { l: t('البند / الوصف'), w: 200, v: e => h('div', null, e.boqId ? boqLabel(boqOf(e.boqId)) : '', e.note ? h('div', { class: 'sub' }, e.note) : null, e.equipment ? h('div', { class: 'sub' }, e.equipment) : null,
        e.raw && o.actions ? h('details', null, h('summary', { class: 'sub' }, t('النص الأصلي')), h('div', { class: 'raw' }, e.raw)) : null,
        S.files.filter(f => f.refCol === 'entries' && f.refId === e.id).map(f => h('div', null, h('a', { href: '#', onclick: ev => { ev.preventDefault(); getFile(f.url, f.name); } }, '📷 ' + f.name))),
        o.reason && e.rejectReason ? h('div', { class: 'note bad', style: 'margin-top:4px' }, e.rejectReason) : null) },
      { l: t('المقاول'), v: e => (subOf(e.subId) || {}).name || '' },
      { l: t('مخطط'), v: e => e.planned != null && e.planned !== '' ? f2(e.planned) : '', n: true }, { l: t('فعلي'), v: e => e.actual != null && e.actual !== '' ? f2(e.actual) + ' ' + (e.unit || '') : '', n: true },
      { l: t('عمالة'), v: e => e.labor != null && e.labor !== '' ? f0(e.labor) : '', n: true }, { l: t('تأخير (س)'), v: e => e.delayHours != null && e.delayHours !== '' ? f2(e.delayHours) : '', n: true },
      { l: t('المصدر'), v: e => h('div', null, chip(SRC()[e.source] || t('يدوي')), h('div', { class: 'sub' }, e.sender || e.byName || '')) },
      { l: t('الحالة'), v: e => h('div', null, statusChip(e.status), e.approvedByName && e.status !== 'pending' ? h('div', { class: 'sub' }, e.approvedByName) : null) });
    if (o.actions) cols.push({ l: '', v: e => h('div', { class: 'acts' }, o.actions(e)) });
    return table(cols, list, { empty: o.empty || t('لا توجد إدخالات.'), rowClass: e => e.status === 'rejected' ? 'muted' : '' });
  }
  function parsedBox() {
    const L = S.parsed;
    const cell = (x, k, w) => h('input', { value: x[k] ?? '', inputmode: 'decimal', dir: 'ltr', style: `width:${w || 80}px`, oninput: e => x[k] = e.target.value });
    return h('div', { class: 'card mt ai' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('نتيجة التحليل — راجع قبل الإرسال')), h('div', { class: 'sp' }),
      btn(t('إلغاء'), () => { S.parsed = []; render(); }, 'sm'), btn(t('إرسال للاعتماد'), saveParsed, 'pri sm', 'check')),
      h('div', { class: 'mt' }, table([
        { l: t('النوع'), v: x => h('select', { onchange: e => x.type = e.target.value }, Object.entries(TYPES()).map(([k, l]) => h('option', { value: k, selected: x.type === k }, l))) },
        { l: t('التاريخ'), v: x => h('input', { type: 'date', value: x.date, onchange: e => x.date = e.target.value }) },
        { l: t('البند'), w: 200, v: x => h('select', { onchange: e => { x.boqId = e.target.value; const b = boqOf(x.boqId); if (b && !x.subId) x.subId = b.subId || ''; } }, boqOpts().map(([v, l]) => h('option', { value: v, selected: x.boqId === v }, l))) },
        { l: t('المقاول'), w: 150, v: x => h('select', { onchange: e => x.subId = e.target.value }, subOpts().map(([v, l]) => h('option', { value: v, selected: x.subId === v }, l))) },
        { l: t('مخطط'), v: x => cell(x, 'planned') }, { l: t('فعلي'), v: x => cell(x, 'actual') }, { l: t('عمالة'), v: x => cell(x, 'labor', 60) }, { l: t('تأخير (س)'), v: x => cell(x, 'delayHours', 60) },
        { l: t('ملاحظة'), w: 180, v: x => h('input', { value: x.note || '', oninput: e => x.note = e.target.value }) },
        { l: '', v: (x, i) => h('button', { class: 'icon-btn', 'aria-label': t('حذف'), onclick: () => { S.parsed.splice(i, 1); render(); } }, icon('x')) }], L)),
      L[0] && L[0].raw ? h('details', { class: 'mt' }, h('summary', { class: 'sub' }, t('النص الأصلي')), h('div', { class: 'raw' }, L[0].raw)) : null);
  }
  const cleanEntry = x => ({ type: x.type, date: x.date || today(), boqId: x.boqId || null, subId: x.subId || (boqOf(x.boqId) || {}).subId || null,
    planned: x.planned === '' || x.planned == null ? null : x.planned, actual: x.actual === '' || x.actual == null ? null : x.actual, unit: x.unit || (boqOf(x.boqId) || {}).unit || '',
    labor: x.labor === '' || x.labor == null ? null : x.labor, delayHours: x.delayHours === '' || x.delayHours == null ? null : x.delayHours, equipment: x.equipment || '',
    note: x.note || '', source: x.source || 'manual', sender: x.sender || '', raw: x.raw || '' });
  async function saveParsed() {
    const items = S.parsed.map(cleanEntry);
    const r = await act(() => req('POST', '/api/c/entries/bulk', { projectId: S.pid, items }));
    if (r) { toast(t('اتبعت {n} إدخال للاعتماد', { n: items.length }), 'good'); S.parsed = []; render(); }
  }
  function manualForm() {
    const x = S.ui.manual || (S.ui.manual = { type: 'qty', date: today(), source: 'manual' });
    const f = () => {
      const ty = x.type;
      return [{ k: 'type', label: t('النوع'), type: 'select', opts: Object.entries(TYPES()) }, { k: 'date', label: t('التاريخ'), type: 'date' },
        ['qty', 'material', 'delay', 'labor', 'equip'].includes(ty) ? { k: 'boqId', label: t('البند'), type: 'select', opts: boqOpts(), span: 2 } : null,
        { k: 'subId', label: t('المقاول الباطن'), type: 'select', opts: subOpts() },
        ty === 'qty' ? { k: 'planned', label: t('الكمية المخططة'), type: 'num' } : null,
        ['qty', 'material'].includes(ty) ? { k: 'actual', label: ty === 'material' ? t('الكمية الموردة') : t('الكمية الفعلية'), type: 'num' } : null,
        ty === 'labor' ? { k: 'labor', label: t('عدد العمالة'), type: 'num' } : null,
        ty === 'equip' ? { k: 'equipment', label: t('المعدات'), span: 2 } : null,
        ty === 'delay' ? { k: 'delayHours', label: t('ساعات التأخير'), type: 'num' } : null,
        { k: 'note', label: ty === 'delay' ? t('سبب التأخير') : t('ملاحظة'), span: 'full' }];
    };
    const box = h('div');
    const draw = () => box.replaceChildren(formGrid(f(), x, k => { if (k === 'type') draw(); if (k === 'boqId') { const b = boqOf(x.boqId); if (b && !x.subId) { x.subId = b.subId || ''; draw(); } } }),
      h('div', { class: 'row mt' }, btn(t('تسجيل'), async () => { const r = await add('entries', cleanEntry(x)); if (r) { toast(t('اتسجل وبانتظار الاعتماد'), 'good'); S.ui.manual = { type: x.type, date: x.date, source: 'manual', subId: x.subId }; render(); } }, 'pri', 'check')));
    draw();
    return box;
  }
  function tgBox() {
    if (S.ui.tgFor !== S.pid) { S.ui.tgFor = S.pid; S.ui.tg = null; S.ui.tgCode = null; req('GET', '/api/tg/info?projectId=' + enc(S.pid)).then(r => { S.ui.tg = r; render(); }).catch(() => {}); }
    const g = S.ui.tg;
    if (!g) return h('p', { class: 'sub' }, t('جارٍ التحميل…'));
    if (!g.enabled) return h('div', null, h('p', { class: 'sub' }, t('مهندسو الموقع يكتبون في جروب المشروع كالمعتاد، والبوت يحوّل الرسائل والصور إلى إدخالات تنتظر الاعتماد هنا، ويحفظ الملفات في الأرشيف.')), h('p', { class: 'note' }, t('بوت تليجرام غير مفعّل على الخادم بعد (TELEGRAM_BOT_TOKEN).')));
    return h('div', null,
      h('p', { class: 'sub' }, t('مهندسو الموقع يكتبون في جروب المشروع كالمعتاد، والبوت يحوّل الرسائل والصور إلى إدخالات تنتظر الاعتماد هنا، ويحفظ الملفات في الأرشيف.')),
      h('ol', { class: 'sub' }, h('li', null, t('أضف البوت {b} إلى جروب المشروع واجعله مشرفاً (Admin).', { b: '@' + g.bot })), h('li', null, t('أنشئ كود ربط من هنا وأرسله في الجروب.')), h('li', null, t('من بعدها أي رسالة فيها أرقام أو صورة تتسجل تلقائياً.'))),
      can('manageProjects') ? h('div', { class: 'row' }, btn(t('إنشاء كود الربط'), async () => { try { const r = await req('POST', '/api/tg/code', { projectId: S.pid }); S.ui.tgCode = r.code; render(); } catch (e) { toast(e.message, 'bad'); } }), S.ui.tgCode ? h('span', { class: 'code' }, '/link ' + S.ui.tgCode) : null, S.ui.tgCode ? h('span', { class: 'sub' }, t('صالح 24 ساعة ولمرة واحدة')) : null) : null,
      h('div', { class: 'mt' }, g.links.length ? g.links.map(l => h('div', null, chip(t('مربوط'), 'c-grn'), ' ', l.title, h('span', { class: 'sub' }, ' · ' + String(l.at).slice(0, 10)))) : h('span', { class: 'sub' }, t('لا يوجد جروب مربوط بهذا المشروع بعد.'))));
  }

  // ---------- daily log ----------
  function vExec() {
    const w = h('div'); const F = S.ui.fx || (S.ui.fx = { type: '', status: '', month: '', day: today() });
    w.append(head(t('السجل اليومي'), t('كل ما يحدث في الموقع: كميات، عمالة، معدات، توريدات، توقفات.')));
    const m = monthOf(today()), appr = S.entries.filter(e => e.status === 'approved' && monthOf(e.date) === m);
    const L = appr.filter(e => e.type === 'labor'), days = new Set(L.map(e => e.date)).size;
    w.append(h('div', { class: 'grid g4' }, kpi(t('إدخالات معتمدة هذا الشهر'), String(appr.length)), kpi(t('متوسط العمالة اليومية'), days ? f0(L.reduce((a, e) => a + num(e.labor), 0) / days) : '—'),
      kpi(t('ساعات توقف هذا الشهر'), f2(appr.filter(e => e.type === 'delay').reduce((a, e) => a + num(e.delayHours), 0))), kpi(t('أيام عليها إدخالات'), String(new Set(appr.map(e => e.date)).size))));
    const dayIn = h('input', { type: 'date', value: F.day, style: 'width:auto', onchange: e => { F.day = e.target.value; render(); } });
    w.append(h('div', { class: 'card mt accent' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('التقرير اليومي للموقع')), h('div', { class: 'sp' }), dayIn, ...exportBtns(`/api/reports/daily?projectId=${enc(S.pid)}&date=${F.day}`, 'Daily_Report_' + F.day)),
      h('p', { class: 'sub mt' }, t('يجمع كل إدخالات اليوم (الكميات، المواد، العمالة، المعدات، التأخيرات) في تقرير جاهز للتوقيع.'))));
    const list = S.entries.filter(e => (!F.type || e.type === F.type) && (!F.status || e.status === F.status) && (!F.month || monthOf(e.date) === F.month));
    w.append(h('div', { class: 'card mt' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('السجل ({n})', { n: list.length })), h('div', { class: 'sp' }),
      h('select', { style: 'width:auto', 'aria-label': t('النوع'), onchange: e => { F.type = e.target.value; render(); } }, h('option', { value: '' }, t('كل الأنواع')), Object.entries(TYPES()).map(([k, l]) => h('option', { value: k, selected: F.type === k }, l))),
      h('select', { style: 'width:auto', 'aria-label': t('الحالة'), onchange: e => { F.status = e.target.value; render(); } }, [['', t('كل الحالات')], ['approved', t('معتمد')], ['pending', t('بانتظار الاعتماد')], ['rejected', t('مرفوض')]].map(([k, l]) => h('option', { value: k, selected: F.status === k }, l))),
      h('input', { type: 'month', style: 'width:auto', value: F.month, 'aria-label': t('الشهر'), onchange: e => { F.month = e.target.value; render(); } })),
      h('div', { class: 'mt' }, entryTable(list.slice(0, 400), { empty: t('لا توجد إدخالات مطابقة.'), reason: true }))));
    return w;
  }

  // ---------- planning ----------
  function vPlan() {
    const w = h('div');
    w.append(head(t('التخطيط والجدول'), t('تواريخ كل بند هي خط الأساس. النظام يقارن المنفّذ المعتمد بالمخطط حتى اليوم، ويطلّع البنود المتأخرة وسجلات التأخير.')));
    const T = C.projectTotals(S.boq, S.entries, S.proc);
    w.append(h('div', { class: 'grid g4' }, kpi(t('نسبة الإنجاز الفعلية'), pct(T.progress * 100)), kpi(t('نسبة الإنجاز المخططة'), T.plannedProgress != null ? pct(T.plannedProgress * 100) : '—'),
      kpi(t('مؤشر الأداء الزمني SPI'), T.spi != null ? f2(T.spi) : '—', T.spi != null ? (T.spi >= 1 ? t('متقدم أو على الخطة') : t('متأخر عن الخطة')) : '', T.spi != null && T.spi < 0.9 ? 'bad' : ''),
      kpi(t('بنود بدون تواريخ'), String(S.boq.filter(b => !b.start || !b.finish).length))));
    w.append(h('div', { class: 'mt' }, curveCard()));
    const editable = can('planDates');
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('جدول البنود')), table([
      { l: t('البند'), v: b => boqLabel(b), w: 200 },
      { l: t('البداية'), v: b => editable ? h('input', { type: 'date', value: b.start || '', style: 'width:150px', onchange: e => upd('boq', b.id, { start: e.target.value }, t('اتحفظ')) }) : (b.start || '—') },
      { l: t('النهاية'), v: b => editable ? h('input', { type: 'date', value: b.finish || '', style: 'width:150px', onchange: e => upd('boq', b.id, { finish: e.target.value }, t('اتحفظ')) }) : (b.finish || '—') },
      { l: t('مخطط اليوم'), v: b => { const s = C.itemStats(b, S.entries, S.proc); return s.plPct == null ? '—' : pct(s.plPct * 100); }, n: true },
      { l: t('منفّذ'), v: b => pct(C.itemStats(b, S.entries, S.proc).actPct * 100), n: true },
      { l: t('الفرق'), n: true, v: b => { const s = C.itemStats(b, S.entries, S.proc); if (s.plPct == null) return '—'; const g = s.actPct - s.plPct; return h('span', { style: g < -0.1 ? 'color:var(--red);font-weight:600' : '' }, (g >= 0 ? '+' : '') + pct(g * 100)); } }
    ], S.boq, { empty: t('لا توجد بنود.') })));
    const del_ = S.entries.filter(e => e.type === 'delay' && e.status === 'approved');
    w.append(h('div', { class: 'card mt' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('سجل التأخير والتوقفات (للمطالبات)')), h('div', { class: 'sp' }), ...exportBtns(`/api/reports/delays?projectId=${enc(S.pid)}`, 'Delay_Register')),
      h('div', { class: 'mt' }, entryTable(del_, { empty: t('لا توجد سجلات تأخير معتمدة.') }))));
    return w;
  }

  // ---------- BOQ ----------
  const boqFields = () => [{ k: 'code', label: t('الكود'), dir: 'ltr' }, { k: 'section', label: t('القسم') }, { k: 'desc', label: t('الوصف'), req: true, span: 'full' },
    { k: 'unit', label: t('الوحدة'), ph: t('م³') }, { k: 'qty', label: t('الكمية'), type: 'num', disabled: !can('boq') }, { k: 'rate', label: t('سعر الوحدة'), type: 'num', disabled: !can('boq') },
    { k: 'subId', label: t('المقاول الباطن'), type: 'select', opts: subOpts() }, { k: 'start', label: t('البداية'), type: 'date' }, { k: 'finish', label: t('النهاية'), type: 'date' }];
  function vTech() {
    const w = h('div'); const T = C.projectTotals(S.boq, S.entries, S.proc);
    w.append(head(t('جدول الكميات BOQ'), t('بنود الـ BOQ هي العمود الفقري: كل إدخال وكل أمر شراء وكل مستخلص مربوط بيها.'),
      can('boq') ? btn(t('بند جديد'), () => formModal(t('بند جديد'), boqFields(), {}, async x => { await req('POST', '/api/c/boq', { ...x, projectId: S.pid }); toast(t('اتضاف البند'), 'good'); await refresh(); }, { wide: true }), 'pri', 'plus') : null,
      ...exportBtns(`/api/reports/boq?projectId=${enc(S.pid)}`, 'BOQ')));
    w.append(h('div', { class: 'grid g4' }, kpi(t('عدد البنود'), String(S.boq.length)), kpi(t('قيمة العقد ({c})', { c: cur() }), f0(T.value)), kpi(t('المنفّذ المعتمد ({c})', { c: cur() }), f0(T.earned)), kpi(t('بنود متجاوزة'), String(S.boq.filter(b => C.itemStats(b, S.entries, S.proc).over > 0).length))));
    if (can('boq')) {
      const bulk = h('textarea', { rows: 6, dir: 'auto', placeholder: t('كل سطر بند: الكود | الوصف | الوحدة | الكمية | السعر\nمثال:\nC-01 | خرسانة مسلحة للأسقف C40 | م³ | 420 | 520') });
      w.append(h('details', { class: 'card mt' }, h('summary', null, h('strong', null, t('لصق بنود كثيرة من Excel'))),
        h('p', { class: 'sub mt' }, t('انسخ الأعمدة من Excel والصقها (تقبل الفاصل | أو Tab). الترتيب: الكود، الوصف، الوحدة، الكمية، السعر.')), bulk,
        h('div', { class: 'row mt' }, btn(t('إضافة البنود'), async () => {
          const items = bulk.value.split('\n').map(l => l.split(/\t|\|/).map(s => s.trim())).filter(a => a.length >= 2 && a.some(Boolean))
            .map(([code, desc, unit, qty, rate]) => ({ code, desc, unit, qty: String(qty || '').replace(/,/g, ''), rate: String(rate || '').replace(/,/g, '') }));
          if (!items.length) return toast(t('ما فيش سطور صالحة.'), 'bad');
          const r = await act(() => req('POST', '/api/c/boq/bulk', { projectId: S.pid, items }));
          if (r) { toast(t('اتضاف {n} بند', { n: r.ids.length }), 'good'); bulk.value = ''; }
        }, 'pri'))));
    }
    w.append(h('div', { class: 'card mt' }, table([
      { l: t('الكود'), v: b => b.code || '' }, { l: t('الوصف'), v: b => h('div', null, b.desc, b.section ? h('div', { class: 'sub' }, b.section) : null), w: 220 }, { l: t('الوحدة'), v: b => b.unit || '' },
      { l: t('الكمية'), v: b => f2(b.qty), n: true }, { l: t('السعر'), v: b => money(b.rate), n: true }, { l: t('القيمة'), v: b => money(num(b.qty) * num(b.rate)), n: true },
      { l: t('المنفّذ'), v: b => { const s = C.itemStats(b, S.entries, S.proc); return h('div', null, f2(s.exec), h('div', { class: 'sub' }, pct(s.actPct * 100))); }, n: true },
      { l: t('المقاول'), v: b => (subOf(b.subId) || {}).name || h('span', { class: 'sub' }, '—') },
      { l: '', v: b => h('div', { class: 'acts' }, (can('boq') || can('planDates')) ? h('button', { class: 'icon-btn', title: t('تعديل'), onclick: () => formModal(t('تعديل بند'), can('boq') ? boqFields() : boqFields().filter(f => ['start', 'finish'].includes(f.k)), b, async x => {
        const patch = {}; for (const f of boqFields()) if ((x[f.k] ?? '') !== (b[f.k] ?? '')) patch[f.k] = x[f.k];
        await req('PATCH', '/api/c/boq/' + enc(b.id), patch); toast(t('اتحفظ'), 'good'); await refresh(); }, { wide: true }) }, icon('edit', 16)) : null,
        can('archive') ? h('button', { class: 'icon-btn', title: t('أرشفة'), onclick: () => arch('boq', b.id, boqLabel(b)) }, icon('archive', 16)) : null) }
    ], S.boq, { empty: t('لا توجد بنود بعد.'), rowClass: b => C.itemStats(b, S.entries, S.proc).over > 0 ? 'flag' : '',
      foot: ['', t('الإجمالي'), '', '', '', money(T.value), '', '', ''] })));
    return w;
  }

  // ---------- IPC ----------
  function vIpc() {
    const w = h('div'), I = S.ui.ipc || (S.ui.ipc = { sub: '', month: monthOf(today()), data: null, key: '' });
    if (!I.sub && S.subs[0]) I.sub = (S.subs.find(s => S.boq.some(b => b.subId === s.id)) || S.subs[0]).id;
    if (!I.touched) { const dr = S.ipcs.filter(x => x.subId === I.sub && x.status === 'draft').sort((a, b) => a.month < b.month ? -1 : 1)[0]; if (dr) I.month = dr.month; }
    w.append(head(t('المستخلصات'), t('مستخلص كل مقاول باطن يُحسب من الكميات المعتمدة فقط، ويُثبَّت عند الاعتماد حتى لا يتغير بعدها.')));
    if (!S.subs.length) { w.append(h('div', { class: 'card empty' }, t('أضف مقاولاً باطناً من إعدادات المشروع.'))); return w; }
    const key = `${S.pid}|${I.sub}|${I.month}|${S.entries.length}|${S.ipcs.map(x => x.id + x.status + (x.v || '')).join()}`;
    if (I.key !== key) { I.key = key; I.data = null; req('GET', `/api/ipc/preview?projectId=${enc(S.pid)}&subId=${enc(I.sub)}&month=${I.month}`).then(d => { if (I.key === key) { I.data = d; I.ded = (d.ipc && d.ipc.deductions || []).map(x => ({ ...x })); render(); } }).catch(e => { I.data = { error: e.message }; render(); }); }
    w.append(h('div', { class: 'card' }, h('div', { class: 'form' },
      h('label', null, t('المقاول الباطن'), h('select', { onchange: e => { I.sub = e.target.value; I.touched = false; I.month = monthOf(today()); render(); } }, S.subs.map(s => h('option', { value: s.id, selected: s.id === I.sub }, s.name)))),
      h('label', null, t('الشهر'), h('input', { type: 'month', value: I.month, onchange: e => { if (e.target.value) { I.month = e.target.value; I.touched = true; render(); } } })))));
    const d = I.data;
    if (!d) { w.append(h('div', { class: 'card mt empty' }, t('جارٍ الحساب…'))); }
    else if (d.error) w.append(h('div', { class: 'card mt note bad' }, d.error));
    else {
      const ipc = d.ipc, c = d.calc, T = c.totals, certified = ipc && ipc.status === 'certified';
      const stat = !ipc ? chip(t('معاينة — لم يُنشأ بعد'), 'c-blu') : certified ? chip(t('معتمد ومثبَّت'), 'c-grn') : chip(t('مسودة'), 'c-amb');
      const actions = [];
      if (!ipc && can('ipc')) actions.push(btn(t('إنشاء مسودة المستخلص'), async () => { const r = await act(() => req('POST', '/api/ipc', { projectId: S.pid, subId: I.sub, month: I.month })); if (r) toast(t('اتعملت المسودة'), 'good'); }, 'pri', 'plus'));
      if (ipc && !certified && can('certifyIpc')) actions.push(btn(t('اعتماد وتثبيت'), async () => {
        if (!(await confirmBox(t('اعتماد المستخلص رقم {n} لـ {s} عن {m}؟ بعد الاعتماد تتثبت الأرقام ولا تتغير.', { n: ipc.no, s: (subOf(I.sub) || {}).name, m: I.month }), t('اعتماد')))) return;
        if (await act(() => req('POST', `/api/ipc/${enc(ipc.id)}/certify`))) toast(t('اتعتمد المستخلص'), 'good');
      }, 'gold', 'check'));
      if (ipc && !certified && can('ipc')) actions.push(btn(t('حذف المسودة'), async () => { if (await confirmBox(t('حذف مسودة المستخلص؟'), t('حذف'), true)) await act(() => req('DELETE', '/api/ipc/' + enc(ipc.id)), t('اتحذفت')); }, 'no'));
      if (ipc) actions.push(...exportBtns(`/api/ipc/${enc(ipc.id)}/export`, `IPC_${ipc.no}`));
      w.append(h('div', { class: 'card mt accent' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, ipc ? t('مستخلص رقم {n}', { n: String(ipc.no).padStart(3, '0') }) : t('معاينة المستخلص')), stat,
        certified ? h('span', { class: 'sub' }, t('اعتمده {x} في {d}', { x: ipc.certifiedByName, d: fmtDT(ipc.certifiedAt) })) : null, h('div', { class: 'sp' }), actions),
        d.pending && !certified ? h('div', { class: 'note mt' }, t('فيه {n} إدخال كميات لنفس المقاول لسه بانتظار الاعتماد، ومش داخلين في المستخلص.', { n: d.pending })) : null,
        d.later && !certified ? h('div', { class: 'note bad mt' }, t('فيه مستخلص معتمد لشهر لاحق لنفس المقاول.')) : null,
        d.openEarlier && d.openEarlier.length && !certified ? h('div', { class: 'note bad mt' }, t('مستخلص شهر {m} لسه مسودة. اعتمده الأول، وإلا أعماله هتتحسب هنا.', { m: d.openEarlier.map(x => x.month).join('، ') })) : null,
        d.prev ? h('p', { class: 'sub mt' }, t('الأعمال السابقة مأخوذة من المستخلص المعتمد رقم {n} ({m}).', { n: d.prev.no, m: d.prev.month })) : h('p', { class: 'sub mt' }, t('لا يوجد مستخلص معتمد سابق؛ السابق = كل الكميات المعتمدة قبل هذا الشهر.')),
        h('div', { class: 'mt' }, table([
          { l: t('البند'), v: r => h('div', null, (r.code ? r.code + ' · ' : '') + r.desc, r.over ? h('span', { class: 'chip c-red', style: 'margin-inline-start:6px' }, t('تجاوز')) : null), w: 220 },
          { l: t('الوحدة'), v: r => r.unit }, { l: t('كمية العقد'), v: r => f2(r.contractQty), n: true }, { l: t('السعر'), v: r => money(r.rate), n: true },
          { l: t('السابق'), v: r => f2(r.prevQty), n: true }, { l: t('الحالي'), v: r => h('b', null, f2(r.curQty)), n: true }, { l: t('التراكمي'), v: r => f2(r.cumQty), n: true },
          { l: t('الإنجاز'), v: r => pct(r.pctComplete * 100), n: true }, { l: t('قيمة الحالي'), v: r => money(r.curValue), n: true }, { l: t('قيمة التراكمي'), v: r => money(r.cumValue), n: true }
        ], c.rows, { empty: t('لا توجد بنود مسندة لهذا المقاول. حدّد المقاول في بنود الـ BOQ.'), rowClass: r => r.over ? 'flag' : '',
          foot: [t('الإجمالي'), '', '', '', '', '', '', '', money(T.grossCur), money(T.grossCum)] }))));
      // deductions + summary
      const ded = I.ded || [];
      const dedBox = h('div', { class: 'card' }, h('h2', null, t('الخصومات (هذا المستخلص)')),
        certified || !ipc || !can('ipc') ? (T.deductions.length ? table([{ l: t('البيان'), v: x => x.desc }, { l: t('المبلغ'), v: x => money(x.amount), n: true }], T.deductions) : h('div', { class: 'sub' }, ipc ? t('لا توجد خصومات.') : t('أنشئ المسودة أولاً لإضافة خصومات (مواد موردة من المقاول الرئيسي، غرامات، إلخ).')))
          : h('div', null, ded.map((x, i) => h('div', { class: 'row', style: 'margin-bottom:6px' }, h('input', { value: x.desc, placeholder: t('البيان'), style: 'flex:2', oninput: e => x.desc = e.target.value }), h('input', { value: x.amount, dir: 'ltr', inputmode: 'decimal', placeholder: '0.00', style: 'flex:1', oninput: e => x.amount = e.target.value }), h('button', { class: 'icon-btn', 'aria-label': t('حذف'), onclick: () => { ded.splice(i, 1); render(); } }, icon('x')))),
            h('div', { class: 'row' }, btn(t('إضافة خصم'), () => { ded.push({ desc: '', amount: '' }); I.ded = ded; render(); }, 'sm', 'plus'), btn(t('حفظ الخصومات'), async () => { if (await act(() => req('PATCH', '/api/ipc/' + enc(ipc.id), { deductions: ded }))) { toast(t('اتحفظ'), 'good'); I.key = ''; render(); } }, 'pri sm'))));
      const line = (l, v, cls) => h('tr', { class: cls || '' }, h('td', null, l), h('td', { class: 'n' }, money(v)));
      const sum = h('div', { class: 'card' }, h('h2', null, t('ملخص المستخلص ({c})', { c: cur() })), h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('tbody', null,
        line(t('إجمالي الأعمال المنفّذة (تراكمي)'), T.grossCum), line(t('ناقص: الأعمال السابقة'), -T.grossPrev), line(t('قيمة أعمال الفترة'), T.grossCur, 'flag'),
        line(t('المحتجزات {p} (تراكمي)', { p: pct(T.retentionPct * 100) }), -T.retentionCum), T.advancePct ? line(t('استرداد الدفعة المقدمة {p} (تراكمي)', { p: pct(T.advancePct * 100) }), -T.advanceCum) : null,
        line(t('الخصومات (تراكمي)'), -T.deductionsCum), line(t('صافي المستحق (تراكمي)'), T.netCum), line(t('ناقص: المستخلصات السابقة'), -T.netPrev),
        h('tr', null, h('td', null, h('b', null, t('صافي المستحق لهذه الفترة'))), h('td', { class: 'n' }, h('b', { style: 'font-size:17px;color:var(--navy)' }, money(T.netDue))))))));
      w.append(h('div', { class: 'grid g2 mt' }, sum, dedBox));
    }
    const hist = S.ipcs.slice().sort((a, b) => (a.subId + a.month < b.subId + b.month ? 1 : -1));
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('سجل المستخلصات')), table([
      { l: t('الرقم'), v: x => String(x.no).padStart(3, '0'), n: true }, { l: t('المقاول'), v: x => (subOf(x.subId) || {}).name || '' }, { l: t('الشهر'), v: x => x.month },
      { l: t('الحالة'), v: x => x.status === 'certified' ? chip(t('معتمد'), 'c-grn') : chip(t('مسودة'), 'c-amb') },
      { l: t('صافي المستحق'), v: x => x.status === 'certified' ? money(x.netDue) : '—', n: true }, { l: t('اعتمده'), v: x => x.certifiedByName ? h('div', null, x.certifiedByName, h('div', { class: 'sub' }, fmtDT(x.certifiedAt))) : '' },
      { l: '', v: x => h('div', { class: 'acts' }, btn(t('فتح'), () => { I.sub = x.subId; I.month = x.month; I.touched = true; render(); window.scrollTo(0, 0); }, 'sm'), ...exportBtns(`/api/ipc/${enc(x.id)}/export`, `IPC_${x.no}`)) }
    ], hist, { empty: t('لا توجد مستخلصات بعد.') })));
    return w;
  }

  // ---------- procurement ----------
  const poFields = () => [{ k: 'poNo', label: t('رقم أمر الشراء'), dir: 'ltr' }, { k: 'date', label: t('التاريخ'), type: 'date' }, { k: 'material', label: t('المادة'), req: true, span: 2, ph: t('خرسانة جاهزة C40') },
    { k: 'boqId', label: t('البند المرتبط'), type: 'select', opts: boqOpts(), span: 2 }, { k: 'supplier', label: t('المورد') }, { k: 'unit', label: t('الوحدة') },
    { k: 'qtyOrdered', label: t('الكمية المطلوبة'), type: 'num' }, { k: 'unitPrice', label: t('سعر الوحدة'), type: 'num' }, { k: 'qtyDelivered', label: t('الكمية الموردة'), type: 'num' },
    { k: 'eta', label: t('موعد التوريد المتوقع'), type: 'date' }, { k: 'status', label: t('الحالة'), type: 'select', opts: Object.entries(PST()) }, { k: 'note', label: t('ملاحظة'), span: 'full' }];
  function vProc() {
    const w = h('div');
    w.append(head(t('المشتريات'), t('كل أمر شراء مربوط ببند. النظام يقارن المورَّد بالمنفّذ (الهالك)، وسعر الشراء بسعر البند.'),
      can('procurement') ? btn(t('أمر شراء جديد'), () => formModal(t('أمر شراء جديد'), poFields(), { date: today(), status: 'ordered', qtyDelivered: 0 }, async x => { if (!x.unit) x.unit = (boqOf(x.boqId) || {}).unit || ''; await req('POST', '/api/c/procurement', { ...x, projectId: S.pid }); toast(t('اتسجل أمر الشراء'), 'good'); await refresh(); }, { wide: true }), 'pri', 'plus') : null,
      ...exportBtns(`/api/reports/procurement?projectId=${enc(S.pid)}`, 'Procurement')));
    const live = S.proc.filter(p => p.status !== 'cancelled');
    w.append(h('div', { class: 'grid g4' }, kpi(t('أوامر الشراء'), String(S.proc.length)), kpi(t('قيمة المشتريات ({c})', { c: cur() }), f0(live.reduce((a, p) => a + num(p.qtyOrdered) * num(p.unitPrice), 0))),
      kpi(t('بانتظار التوريد'), String(live.filter(p => p.status !== 'delivered').length)), kpi(t('متأخرة التوريد'), String(live.filter(p => p.status !== 'delivered' && p.eta && p.eta < today()).length), null, live.some(p => p.status !== 'delivered' && p.eta && p.eta < today()) ? 'bad' : '')));
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('أوامر الشراء والتوريد')), table([
      { l: t('الرقم'), v: p => p.poNo || '—' }, { l: t('المادة'), v: p => h('div', null, p.material, h('div', { class: 'sub' }, boqLabel(boqOf(p.boqId)))), w: 200 }, { l: t('المورد'), v: p => p.supplier || '' },
      { l: t('مطلوب'), v: p => f2(p.qtyOrdered) + ' ' + (p.unit || ''), n: true }, { l: t('مورَّد'), v: p => f2(p.qtyDelivered), n: true }, { l: t('سعر الوحدة'), v: p => money(p.unitPrice), n: true },
      { l: t('القيمة'), v: p => money(num(p.qtyOrdered) * num(p.unitPrice)), n: true },
      { l: t('الحالة'), v: p => h('div', null, chip(PST()[p.status] || PST().ordered, { delivered: 'c-grn', partial: 'c-amb', cancelled: 'c-red' }[p.status] || 'c-blu'), p.eta && p.status !== 'delivered' && p.eta < today() ? h('div', { class: 'sub', style: 'color:var(--red)' }, t('متأخر من {d}', { d: p.eta })) : null) },
      { l: '', v: p => can('procurement') ? h('div', { class: 'acts' }, btn(t('تسجيل توريد'), () => formModal(t('تسجيل توريد: {x}', { x: p.material }), [{ k: 'add', label: t('الكمية الموردة الآن'), type: 'num', req: true }, { k: 'date', label: t('التاريخ'), type: 'date' }], { date: today() }, async x => {
        const q = num(p.qtyDelivered) + num(x.add); await req('PATCH', '/api/c/procurement/' + enc(p.id), { qtyDelivered: q, status: q >= num(p.qtyOrdered) ? 'delivered' : 'partial' }); toast(t('اتسجل التوريد'), 'good'); await refresh(); }), 'sm'),
        h('button', { class: 'icon-btn', title: t('تعديل'), onclick: () => formModal(t('تعديل أمر الشراء'), poFields(), p, async x => { const patch = {}; for (const f of poFields()) if ((x[f.k] ?? '') !== (p[f.k] ?? '')) patch[f.k] = x[f.k]; await req('PATCH', '/api/c/procurement/' + enc(p.id), patch); toast(t('اتحفظ'), 'good'); await refresh(); }, { wide: true }) }, icon('edit', 16)),
        can('archive') ? h('button', { class: 'icon-btn', title: t('أرشفة'), onclick: () => arch('procurement', p.id, p.material) }, icon('archive', 16)) : null) : '' }
    ], S.proc, { empty: t('لا توجد أوامر شراء.') })));
    const recon = S.boq.map(b => ({ b, st: C.itemStats(b, S.entries, S.proc) })).filter(x => x.st.delivered || x.st.ordered);
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('مطابقة المشتريات بالتنفيذ')), table([
      { l: t('البند'), v: x => boqLabel(x.b), w: 200 }, { l: t('العقد'), v: x => f2(x.st.qty), n: true }, { l: t('مطلوب'), v: x => f2(x.st.ordered), n: true }, { l: t('مورَّد'), v: x => f2(x.st.delivered), n: true }, { l: t('منفّذ'), v: x => f2(x.st.exec), n: true },
      { l: t('الهالك'), n: true, v: x => { if (!x.st.exec) return '—'; const wst = x.st.delivered / x.st.exec - 1; return h('span', { style: wst > tol() ? 'color:var(--red);font-weight:600' : '' }, pct(wst * 100)); } },
      { l: t('سعر الشراء / سعر البند'), n: true, v: x => x.st.avgBuy == null ? '—' : h('span', { style: x.st.avgBuy > x.st.rate ? 'color:var(--red);font-weight:600' : '' }, f2(x.st.avgBuy) + ' / ' + f2(x.st.rate)) }
    ], recon, { empty: t('لا توجد مشتريات مربوطة ببنود بعد.') })));
    return w;
  }

  // ---------- documents ----------
  const docFields = x => [{ k: 'kind', label: t('النوع'), type: 'select', opts: Object.entries(DOCK()) }, { k: 'ref', label: t('الرقم المرجعي'), dir: 'ltr', ph: t('تلقائي لو تركته فاضي') },
    { k: 'title', label: t('العنوان / الموضوع'), req: true, span: 2 }, REVK.includes(x.kind) ? { k: 'rev', label: t('رقم المراجعة'), type: 'num' } : null,
    { k: 'discipline', label: t('التخصص'), ph: t('معماري، إنشائي، كهرباء…') }, { k: 'from', label: t('من') }, { k: 'to', label: t('إلى') },
    { k: 'date', label: t('التاريخ'), type: 'date' }, { k: 'due', label: t('مهلة الرد'), type: 'date' }, { k: 'status', label: t('الحالة'), type: 'select', opts: Object.entries(DST()) },
    { k: 'boqId', label: t('البند المرتبط'), type: 'select', opts: boqOpts(), span: 2 }, { k: 'link', label: t('رابط خارجي (اختياري)'), dir: 'ltr', ph: 'https://', span: 2 },
    { k: 'needsVO', label: t('له أثر على التكلفة أو المدة (يحتاج أمر تغيير أو إشعار مطالبة)'), type: 'check', span: 'full' }, x.needsVO ? { k: 'voRef', label: t('رقم أمر التغيير') } : null,
    { k: 'note', label: t('ملاحظات / المطلوب'), type: 'textarea', span: 'full' }];
  function docModal(init, title) {
    const x = { kind: 'letter_in', status: 'review', date: today(), rev: 0, ...init };
    const err = h('div', { class: 'form-err', role: 'alert' }), fileIn = h('input', { type: 'file' });
    const body = h('div'); const draw = () => body.replaceChildren(formGrid(docFields(x), x, k => { if (k === 'kind' || k === 'needsVO') draw(); }), h('label', { class: 'mt', style: 'display:flex;flex-direction:column;gap:4px;font-size:12.5px' }, t('إرفاق الملف (PDF، رسم، صورة)'), fileIn), err, x.raw ? h('details', { class: 'mt' }, h('summary', { class: 'sub' }, t('النص الأصلي')), h('div', { class: 'raw' }, x.raw)) : null);
    draw();
    modal(title || t('تسجيل مستند أو خطاب'), body, [{ label: t('إلغاء') }, { label: t('حفظ'), cls: 'pri', run: async () => {
      err.textContent = '';
      try {
        const op = ['draft', 'submitted', 'review'].includes(x.status);
        const data = { ...x, repliedAt: op ? null : (x.repliedAt || today()), link: x.link || null, projectId: S.pid };
        delete data.fromAI;
        const r = await req('POST', '/api/c/docs', data);
        if (fileIn.files[0]) await uploadFiles([fileIn.files[0]], { category: docCat(x.kind), refCol: 'docs', refId: r.id }, true);
        toast(t('اتسجل المستند'), 'good'); await refresh(); return true;
      } catch (e) { err.textContent = e.message; return false; }
    } }], { wide: true });
  }
  function vDocs() {
    const w = h('div'), live = dLive(), td = today(); const F = S.ui.dfx || (S.ui.dfx = { kind: '', view: 'open', q: '' });
    w.append(head(t('المستندات والمراسلات'), t('سجل واحد للرسومات والاعتمادات والخطابات والاستفسارات: كل مستند برقم ومراجعة وحالة ومهلة رد، ومربوط بالبند.'),
      can('docs') ? btn(t('مستند جديد'), () => docModal({}), 'pri', 'plus') : null, ...exportBtns(`/api/reports/docs?projectId=${enc(S.pid)}`, 'Document_Register')));
    const open = live.filter(dOpen), late = open.filter(d => d.due && d.due < td), done = live.filter(d => d.repliedAt && d.date);
    const avg = done.length ? done.reduce((a, d) => a + Math.max(0, dayDiff(d.date, d.repliedAt)), 0) / done.length : null;
    w.append(h('div', { class: 'grid g4' }, kpi(t('مفتوحة'), String(open.length)), kpi(t('متأخرة الرد'), String(late.length), late.length ? t('تجاوزت المهلة') : t('لا يوجد'), late.length ? 'bad' : 'good'),
      kpi(t('متوسط مدة الرد (يوم)'), avg == null ? '—' : f2(avg)), kpi(t('رسومات ومواد معتمدة'), String(live.filter(d => d.status === 'A' || d.status === 'B').length))));
    if (can('docs')) {
      const txt = h('textarea', { rows: 4, dir: 'auto', placeholder: t('الصق نص الخطاب أو الإيميل أو بيانات الرسم، مثلاً:\nRef: CONS/LTR/045 — Instruction to change lobby tiles to 60x120, reply within 7 days') });
      const img = h('input', { type: 'file', accept: 'image/*' }), st = h('span', { class: 'sub', role: 'status' });
      const go = h('button', { class: 'pri', disabled: !S.me.ai, onclick: async () => {
        if (!txt.value.trim() && !img.files[0]) { st.textContent = t('الصق النص أو ارفع صورة الأول.'); return; }
        go.disabled = true; st.textContent = t('جارٍ استخراج البيانات…');
        try { const fd = new FormData(); fd.append('projectId', S.pid); fd.append('text', txt.value); if (img.files[0]) fd.append('image', img.files[0]);
          const r = await req('POST', '/api/ai/doc', fd); st.textContent = ''; docModal({ ...r.doc, boqId: r.doc.boqId || '', raw: txt.value.slice(0, 2000) }, t('راجع البيانات المستخرجة واحفظ')); }
        catch (e) { st.textContent = e.message; } finally { go.disabled = !S.me.ai; }
      } }, icon('spark', 16), t('استخراج البيانات'));
      w.append(h('div', { class: 'card ai mt' }, h('h2', null, t('تسجيل سريع بالذكاء الاصطناعي')), h('p', { class: 'sub' }, t('الصق نص خطاب أو إيميل، أو ارفع صورة الخطاب أو ختم الاستشاري على الرسم، والنظام يطلّع الرقم والتاريخ والمرسل والمهلة والحالة.')),
        txt, h('div', { class: 'row mt' }, h('label', { class: 'sub' }, t('صورة (اختياري)'), ' ', img), go, st), !S.me.ai ? h('p', { class: 'note mt' }, t('التحليل الذكي غير مفعّل على الخادم بعد. سجّل المستند يدوياً.')) : null));
    }
    const q = (F.q || '').toLowerCase();
    const list = live.filter(d => (!F.kind || d.kind === F.kind) && (F.view === 'all' || (F.view === 'open' ? dOpen(d) : dOpen(d) && d.due && d.due < td)) && (!q || [d.ref, d.title, d.from, d.to, d.note].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    w.append(h('div', { class: 'card mt' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('السجل ({n})', { n: list.length })), h('div', { class: 'sp' }),
      h('select', { style: 'width:auto', 'aria-label': t('النوع'), onchange: e => { F.kind = e.target.value; render(); } }, h('option', { value: '' }, t('كل الأنواع')), Object.entries(DOCK()).map(([k, l]) => h('option', { value: k, selected: F.kind === k }, l))),
      h('div', { class: 'seg' }, [['open', t('المفتوحة')], ['late', t('المتأخرة الرد')], ['all', t('الكل')]].map(([k, l]) => h('button', { class: F.view === k ? 'on' : '', onclick: () => { F.view = k; render(); } }, l))),
      h('input', { placeholder: t('بحث بالرقم أو العنوان'), value: F.q, style: 'width:200px', 'aria-label': t('بحث'), onchange: e => { F.q = e.target.value; render(); } })),
      h('div', { class: 'mt' }, docTable(list))));
    return w;
  }
  function docTable(list) {
    const td = today();
    return table([
      { l: t('الرقم'), v: d => h('div', { dir: 'ltr' }, d.ref || '—', REVK.includes(d.kind) ? h('div', { class: 'sub' }, 'Rev ' + (d.rev ?? 0)) : null) },
      { l: t('النوع'), v: d => chip(DOCK()[d.kind] || d.kind) },
      { l: t('العنوان والبند'), w: 220, v: d => h('div', null, h('strong', null, d.title || ''), d.discipline ? h('div', { class: 'sub' }, d.discipline) : null, d.boqId ? h('div', { class: 'sub' }, t('البند: {x}', { x: boqLabel(boqOf(d.boqId)) })) : null, d.note ? h('div', { class: 'sub' }, d.note) : null) },
      { l: t('من ← إلى'), v: d => (d.from || '—') + ' ← ' + (d.to || '—') },
      { l: t('التاريخ'), v: d => d.date || '', n: true },
      { l: t('مهلة الرد'), n: true, v: d => { const n = dOpen(d) && d.due && d.due < td ? dayDiff(d.due, td) : 0; return h('div', null, d.due || '—', n ? h('div', null, chip(t('متأخر {n} يوم', { n }), 'c-red')) : null); } },
      { l: t('الحالة'), w: 150, v: d => h('select', { disabled: !can('docs'), 'aria-label': t('الحالة'), onchange: e => { const v = e.target.value, op = ['draft', 'submitted', 'review'].includes(v); upd('docs', d.id, { status: v, repliedAt: op ? null : (d.repliedAt || today()) }, t('اتحفظ')); } }, Object.entries(DST()).map(([k, l]) => h('option', { value: k, selected: (d.status || 'submitted') === k }, l))) },
      { l: t('الملفات'), v: d => h('div', null, d.link ? h('div', null, h('a', { href: d.link, target: '_blank', rel: 'noopener noreferrer' }, t('رابط خارجي'))) : null,
        S.files.filter(f => f.refCol === 'docs' && f.refId === d.id).map(f => h('div', null, h('a', { href: '#', onclick: ev => { ev.preventDefault(); getFile(f.url, f.name); } }, '📎 ' + f.name))),
        can('files') ? h('label', { class: 'sub', style: 'cursor:pointer;color:var(--blu)' }, t('+ إرفاق'), h('input', { type: 'file', hidden: true, onchange: e => uploadFiles([...e.target.files], { category: docCat(d.kind), refCol: 'docs', refId: d.id }) })) : null) },
      { l: t('أمر تغيير'), v: d => d.needsVO ? (can('docs') ? h('input', { value: d.voRef || '', placeholder: t('رقم أمر التغيير'), style: 'width:120px', onchange: e => upd('docs', d.id, { voRef: e.target.value }, t('اتحفظ')) }) : (d.voRef || chip(t('لم يُسجَّل'), 'c-amb'))) : '—' },
      { l: '', v: d => can('docs') ? h('div', { class: 'acts' }, REVK.includes(d.kind) ? btn(t('مراجعة جديدة'), () => newRev(d), 'sm') : null, can('archive') ? h('button', { class: 'icon-btn', title: t('أرشفة'), onclick: () => arch('docs', d.id, d.ref) }, icon('archive', 16)) : null) : '' }
    ], list, { empty: t('لا توجد مستندات مطابقة.') });
  }
  async function newRev(d) {
    const keep = ['kind', 'ref', 'title', 'discipline', 'from', 'to', 'boqId', 'needsVO', 'voRef', 'note'];
    const data = { projectId: S.pid, rev: num(d.rev) + 1, status: 'submitted', date: today(), prevId: d.id };
    for (const k of keep) if (d[k] != null) data[k] = d[k];
    const r = await act(async () => { const x = await req('POST', '/api/c/docs', data); await req('PATCH', '/api/c/docs/' + enc(d.id), { superseded: true }); return x; });
    if (r) toast(t('اتعملت المراجعة {n} والقديمة محفوظة', { n: num(d.rev) + 1 }), 'good');
  }

  // ---------- files ----------
  async function uploadFiles(files, o, silent) {
    if (!files || !files.length) return;
    const fd = new FormData(); fd.append('projectId', S.pid); fd.append('category', o.category || 'other'); if (o.note) fd.append('note', o.note); if (o.refCol) { fd.append('refCol', o.refCol); fd.append('refId', o.refId); }
    for (const f of files) fd.append('file', f);
    try { const r = await req('POST', '/api/files', fd); if (!silent) { toast(t('اترفع {n} ملف', { n: r.ids.length }), 'good'); await refresh(); } }
    catch (e) { toast(e.message, 'bad'); if (silent) throw e; }
  }
  function vFiles() {
    const w = h('div'); const F = S.ui.ffx || (S.ui.ffx = { cat: '', q: '' });
    w.append(head(t('الملفات والأرشيف'), t('كل أوراق المشروع في مكان واحد: عقود، رسومات، خطابات، اعتمادات، مستخلصات، صور. كل ملف محفوظ باسم من رفعه وتاريخه.')));
    const total = S.files.reduce((a, f) => a + num(f.size), 0);
    w.append(h('div', { class: 'grid g4' }, kpi(t('عدد الملفات'), String(S.files.length)), kpi(t('الحجم'), fmtSize(total)), kpi(t('مرفقات المستندات'), String(S.files.filter(f => f.refCol === 'docs').length)), kpi(t('من تليجرام'), String(S.files.filter(f => /تليجرام|telegram|صور الموقع/.test(f.category || '')).length))));
    if (can('files')) {
      const inp = h('input', { type: 'file', multiple: true }), cat = h('select', null, FCATS().map(([k, l]) => h('option', { value: k }, l))), note = h('input', { placeholder: t('ملاحظة (اختياري)') });
      w.append(h('div', { class: 'card mt' }, h('h2', null, t('رفع ملفات')), h('div', { class: 'form' }, h('label', { class: 'span2' }, t('الملفات (حتى 10 مرة واحدة)'), inp), h('label', null, t('التصنيف'), cat), h('label', { class: 'span2' }, t('ملاحظة'), note),
        h('div', null, btn(t('رفع'), async () => { await uploadFiles([...inp.files], { category: cat.value, note: note.value }); inp.value = ''; note.value = ''; }, 'pri', 'upload'))),
        h('p', { class: 'sub mt' }, t('المسموح: PDF، DWG، DXF، صور، Excel، Word، XER، ZIP وغيرها. الملفات التنفيذية مرفوضة لحماية النظام.'))));
    }
    const q = F.q.toLowerCase(); const list = S.files.filter(f => (!F.cat || f.category === F.cat) && (!q || (f.name + ' ' + (f.note || '')).toLowerCase().includes(q)));
    const refLabel = f => f.refCol === 'docs' ? ((S.docs.find(d => d.id === f.refId) || {}).ref || t('مستند')) : f.refCol === 'entries' ? t('إدخال من الموقع') : '—';
    w.append(h('div', { class: 'card mt' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('الأرشيف ({n})', { n: list.length })), h('div', { class: 'sp' }),
      h('select', { style: 'width:auto', 'aria-label': t('التصنيف'), onchange: e => { F.cat = e.target.value; render(); } }, h('option', { value: '' }, t('كل التصنيفات')), FCATS().map(([k, l]) => h('option', { value: k, selected: F.cat === k }, l))),
      h('input', { style: 'width:200px', placeholder: t('بحث باسم الملف'), value: F.q, 'aria-label': t('بحث'), onchange: e => { F.q = e.target.value; render(); } })),
      h('div', { class: 'mt' }, table([
        { l: t('الملف'), w: 220, v: f => h('div', null, h('a', { href: '#', onclick: e => { e.preventDefault(); getFile(f.url, f.name); } }, f.name), f.note ? h('div', { class: 'sub' }, f.note) : null) },
        { l: t('التصنيف'), v: f => chip(catLabel(f.category)) }, { l: t('مرتبط بـ'), v: refLabel }, { l: t('الحجم'), v: f => fmtSize(f.size), n: true },
        { l: t('رفعه'), v: f => f.byName || '' }, { l: t('التاريخ'), v: f => String(f.createdAt || '').slice(0, 10), n: true },
        { l: '', v: f => can('archiveFiles') ? h('button', { class: 'icon-btn', title: t('أرشفة'), onclick: async () => { if (await confirmBox(t('أرشفة الملف «{x}»؟', { x: f.name }), t('أرشفة'), true)) await act(() => req('DELETE', '/api/files/' + enc(f.id)), t('تمت الأرشفة')); } }, icon('archive', 16)) : '' }
      ], list, { empty: t('لا توجد ملفات.') }))));
    return w;
  }

  // ---------- reports ----------
  function vReports() {
    const w = h('div'); const R = S.ui.rep || (S.ui.rep = { day: today(), month: monthOf(today()), lang: getLang() });
    w.append(head(t('التقارير'), t('كل تقرير يطلع PDF جاهز للطباعة والتوقيع بشعار شركتك، أو Excel للتعديل.')));
    const langSel = h('div', { class: 'seg' }, [['ar', 'عربي'], ['en', 'English']].map(([k, l]) => h('button', { class: R.lang === k ? 'on' : '', onclick: () => { R.lang = k; render(); } }, l)));
    w.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('strong', null, t('لغة التقرير')), langSel, h('span', { class: 'sub' }, S.me.pdf ? '' : t('ملاحظة: تحويل PDF غير متاح على هذا الخادم؛ التقرير هيفتح كصفحة للطباعة.')))));
    const base = (k, extra) => `/api/reports/${k}?projectId=${enc(S.pid)}&lang=${R.lang}${extra || ''}`;
    const card = (title, desc, ctrl, url, name) => h('div', { class: 'card' }, h('div', { class: 'rep' }, h('h3', null, title), h('p', { class: 'sub' }, desc), h('div', { class: 'ri' }, ctrl, ...exportBtns(url, name))));
    w.append(h('div', { class: 'grid g2 mt' },
      card(t('التقرير اليومي للموقع'), t('الكميات والمواد والعمالة والمعدات والتأخيرات ليوم محدد.'), h('input', { type: 'date', value: R.day, style: 'width:auto', onchange: e => { R.day = e.target.value; render(); } }), base('daily', '&date=' + R.day), 'Daily_' + R.day),
      card(t('تقرير التقدّم الشهري'), t('المؤشرات (SPI، الإنجاز)، التقدّم حسب البند والمقاول، التأخيرات، المراسلات المتأخرة.'), h('input', { type: 'month', value: R.month, style: 'width:auto', onchange: e => { R.month = e.target.value; render(); } }), base('monthly', '&month=' + R.month), 'Monthly_' + R.month),
      card(t('جدول الكميات والتقدّم'), t('كل بنود العقد بالكميات والأسعار والمنفّذ والمتبقي.'), null, base('boq'), 'BOQ'),
      card(t('سجل التأخيرات والتوقفات'), t('سجلات معاصرة معتمدة تُستخدم في مطالبات التمديد.'), null, base('delays'), 'Delays'),
      card(t('سجل المستندات والمراسلات'), t('كل الخطابات والرسومات والاعتمادات بحالتها ومهلة الرد.'), null, base('docs'), 'Documents'),
      card(t('سجل المشتريات والتوريد'), t('أوامر الشراء والكميات الموردة والقيم.'), null, base('procurement'), 'Procurement'),
      h('div', { class: 'card' }, h('div', { class: 'rep' }, h('h3', null, t('المستخلصات')), h('p', { class: 'sub' }, t('تُصدَّر من صفحة المستخلصات لكل مقاول وشهر.')), h('div', { class: 'ri' }, h('a', { href: '#ipc' }, t('افتح المستخلصات')))))));
    return w;
  }

  // ---------- setup ----------
  const subFields = () => [{ k: 'name', label: t('اسم المقاول'), req: true, span: 2 }, { k: 'trade', label: t('التخصص'), ph: t('خرسانة، كهرباء، تشطيبات…') }, { k: 'crNo', label: t('السجل التجاري'), dir: 'ltr' },
    { k: 'contact', label: t('المسؤول') }, { k: 'phone', label: t('الهاتف'), dir: 'ltr' }, { k: 'email', label: t('البريد'), type: 'email' },
    { k: 'retention', label: t('المحتجزات %'), type: 'num' }, { k: 'advanceRecovery', label: t('استرداد الدفعة المقدمة %'), type: 'num' }];
  function vSetup() {
    const w = h('div'), p = P();
    w.append(head(t('إعدادات المشروع'), t('بيانات المشروع، المقاولون الباطن، قفل الفترات، وبيانات الشركة التي تظهر في التقارير.')));
    if (p) {
      const x = { ...p };
      w.append(h('div', { class: 'card accent' }, h('h2', null, t('بيانات المشروع')), formGrid(projectFields().map(f => ({ ...f, disabled: !can('manageProjects') })), x),
        can('manageProjects') ? h('div', { class: 'row mt' }, btn(t('حفظ'), async () => { const patch = {}; for (const f of projectFields()) if ((x[f.k] ?? '') !== (p[f.k] ?? '')) patch[f.k] = x[f.k]; if (!Object.keys(patch).length) return toast(t('لا يوجد تغيير')); await upd('projects', p.id, patch, t('اتحفظ')); }, 'pri'),
          h('div', { class: 'sp' }), can('archive') ? btn(t('أرشفة المشروع'), () => arch('projects', p.id, p.name), 'no sm', 'archive') : null) : null));
      if (can('lockPeriod')) {
        const lm = { m: p.lockedThrough || '' };
        w.append(h('div', { class: 'card mt' }, h('h2', null, t('قفل الفترات')), h('p', { class: 'sub' }, t('بعد إصدار المستخلصات اقفل الشهر: لا يمكن إضافة أو تعديل إدخالات بتاريخ داخل فترة مقفولة.')),
          h('div', { class: 'row' }, h('input', { type: 'month', value: lm.m, style: 'width:auto', onchange: e => lm.m = e.target.value }), btn(t('قفل حتى هذا الشهر'), () => upd('projects', p.id, { lockedThrough: lm.m || null }, t('اتحفظ')), 'pri', 'lock'),
            p.lockedThrough ? h('span', { class: 'chip c-gold' }, t('مقفول حتى {m}', { m: p.lockedThrough })) : h('span', { class: 'sub' }, t('لا توجد فترة مقفولة.')))));
      }
    }
    w.append(h('div', { class: 'card mt' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('المقاولون الباطن ({n})', { n: S.subs.length })), h('div', { class: 'sp' }),
      can('subs') ? btn(t('مقاول جديد'), () => formModal(t('مقاول باطن جديد'), subFields(), { retention: P() ? P().retentionDefault ?? 10 : 10 }, async x => { await req('POST', '/api/c/subs', x); toast(t('اتضاف المقاول'), 'good'); await refresh(); }, { wide: true }), 'pri sm', 'plus') : null),
      h('div', { class: 'mt' }, table([
        { l: t('الاسم'), v: s => h('div', null, h('strong', null, s.name), s.crNo ? h('div', { class: 'sub' }, 'CR ' + s.crNo) : null) }, { l: t('التخصص'), v: s => s.trade || '' },
        { l: t('التواصل'), v: s => h('div', null, s.contact || '', h('div', { class: 'sub', dir: 'ltr' }, [s.phone, s.email].filter(Boolean).join(' · '))) },
        { l: t('المحتجزات'), v: s => s.retention != null && s.retention !== '' ? pct(s.retention) : '—', n: true }, { l: t('بنود مسندة'), v: s => String(S.boq.filter(b => b.subId === s.id).length), n: true },
        { l: '', v: s => can('subs') ? h('div', { class: 'acts' }, h('button', { class: 'icon-btn', title: t('تعديل'), onclick: () => formModal(t('تعديل المقاول'), subFields(), s, async x => { const patch = {}; for (const f of subFields()) if ((x[f.k] ?? '') !== (s[f.k] ?? '')) patch[f.k] = x[f.k]; await req('PATCH', '/api/c/subs/' + enc(s.id), patch); toast(t('اتحفظ'), 'good'); await refresh(); }, { wide: true }) }, icon('edit', 16)),
          can('archive') ? h('button', { class: 'icon-btn', title: t('أرشفة'), onclick: () => arch('subs', s.id, s.name) }, icon('archive', 16)) : null) : '' }
      ], S.subs, { empty: t('لا يوجد مقاولون بعد.') }))));
    if (S.pid) w.append(h('div', { class: 'card mt' }, h('h2', null, t('جروب تليجرام للمشروع')), tgBox()));
    if (can('company')) w.append(companyCard());
    if (can('export')) w.append(h('div', { class: 'card mt' }, h('h2', null, t('نسخة كاملة من بيانات شركتك')), h('p', { class: 'sub' }, t('ملف JSON بكل المشاريع والبنود والإدخالات والمستندات (بدون محتوى الملفات). احتفظ به كنسخة احتياطية خاصة بك.')),
      btn(t('تنزيل النسخة'), () => getFile('/api/export', 'SiteLedger_Export.json'), '', 'archive')));
    return w;
  }
  function companyCard() {
    const box = h('div', { class: 'card mt' }, h('h2', null, t('بيانات الشركة في التقارير')), h('div', { class: 'sub' }, t('جارٍ التحميل…')));
    req('GET', '/api/company').then(c => {
      const x = { displayName: c.displayName || c.name, address: c.address, currency: c.currency, logo: c.logo };
      const prev = h('div'); const drawPrev = () => prev.replaceChildren(x.logo ? h('img', { src: x.logo, alt: '', style: 'max-height:56px;border:1px solid var(--line);border-radius:6px;padding:4px;background:#fff' }) : h('span', { class: 'sub' }, t('لا يوجد شعار')));
      drawPrev();
      const logoIn = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', onchange: e => { const f = e.target.files[0]; if (!f) return; if (f.size > 300 * 1024) { toast(t('الشعار لازم يكون أصغر من 300 كيلو.'), 'bad'); return; } const r = new FileReader(); r.onload = () => { x.logo = r.result; drawPrev(); }; r.readAsDataURL(f); } });
      box.replaceChildren(h('h2', null, t('بيانات الشركة في التقارير')), formGrid([{ k: 'displayName', label: t('اسم الشركة كما يظهر في التقارير'), span: 2 }, { k: 'currency', label: t('العملة'), dir: 'ltr' }, { k: 'address', label: t('العنوان / بيانات التواصل'), span: 'full' }], x),
        h('div', { class: 'row mt' }, h('label', { class: 'sub' }, t('الشعار (PNG أو JPG)'), ' ', logoIn), prev, x.logo ? btn(t('إزالة الشعار'), () => { x.logo = null; drawPrev(); }, 'sm ghost') : null),
        h('div', { class: 'row mt' }, btn(t('حفظ'), async () => { try { await req('PATCH', '/api/company', x); toast(t('اتحفظ'), 'good'); S.me = await req('GET', '/api/me'); render(); } catch (e) { toast(e.message, 'bad'); } }, 'pri')));
    }).catch(e => box.append(h('p', { class: 'note bad' }, e.message)));
    return box;
  }

  // ---------- users ----------
  function vUsers() {
    const w = h('div'); const U = S.ui.users || (S.ui.users = {});
    if (!U.loaded) { U.loaded = true; Promise.all([req('GET', '/api/users'), req('GET', '/api/roles')]).then(([u, r]) => { U.list = u; U.roles = r; render(); }).catch(e => toast(e.message, 'bad')); }
    const reload = () => { U.loaded = false; render(); };
    w.append(head(t('المستخدمون والصلاحيات'), t('كل قسم له حساب. الدور يحدد ماذا يرى وماذا يعدّل، ويمكن قصر المستخدم على مشاريع معينة.'),
      U.roles ? btn(t('مستخدم جديد'), () => userModal(), 'pri', 'plus') : null));
    if (!U.list) { w.append(h('div', { class: 'card empty' }, t('جارٍ التحميل…'))); return w; }
    const showTemp = (email, temp) => modal(t('كلمة مرور مؤقتة — تظهر مرة واحدة'), h('div', null, h('p', null, t('سلّم هذه البيانات للموظف بنفسك، وسيُطلب منه تغييرها عند أول دخول:')),
      h('div', { class: 'grid' }, h('div', null, h('div', { class: 'sub' }, t('رابط الدخول')), h('span', { class: 'code' }, location.origin + '/login')), h('div', null, h('div', { class: 'sub' }, t('البريد')), h('span', { class: 'code' }, email)), h('div', null, h('div', { class: 'sub' }, t('كلمة المرور المؤقتة')), h('span', { class: 'code' }, temp)))), [{ label: t('تم'), cls: 'pri' }]);
    function userModal() {
      const x = { name: '', email: '', role: 'site', projects: [] };
      const chks = h('div', { class: 'chks' }, S.projects.map(p => h('label', { class: 'chk' }, h('input', { type: 'checkbox', onchange: e => { if (e.target.checked) x.projects.push(p.id); else x.projects = x.projects.filter(i => i !== p.id); } }), p.name)));
      formModal(t('مستخدم جديد'), [{ k: 'name', label: t('الاسم'), req: true }, { k: 'email', label: t('البريد الإلكتروني (اسم الدخول)'), type: 'email', req: true },
        { k: 'role', label: t('الدور / القسم'), type: 'select', opts: U.roles.map(r => [r.key, r.label]) }, { type: 'html', span: 'full', node: h('fieldset', { style: 'border:1px solid var(--line);border-radius:8px' }, h('legend', { class: 'sub' }, t('المشاريع المسموحة (بدون اختيار = كل المشاريع)')), chks) }],
      x, async v => { const r = await req('POST', '/api/users', { ...v, projects: x.projects }); reload(); showTemp(v.email, r.tempPassword); }, { saveLabel: t('إضافة') });
    }
    const pname = ids => !ids ? t('كل المشاريع') : ids.map(id => (S.projects.find(p => p.id === id) || {}).name || '—').join('، ');
    const actU = async (u, body, msg) => { try { const r = await req('PATCH', '/api/users/' + enc(u.id), body); toast(msg, 'good'); reload(); if (r.tempPassword) showTemp(u.email, r.tempPassword); } catch (x) { toast(x.message, 'bad'); } };
    const projModal = u => { const sel = new Set(u.projects || []); modal(t('المشاريع المسموحة لـ {x}', { x: u.name || u.email }), h('div', null, h('p', { class: 'sub' }, t('بدون اختيار = كل المشاريع')), h('div', { class: 'chks' }, S.projects.map(p => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: sel.has(p.id), onchange: e => e.target.checked ? sel.add(p.id) : sel.delete(p.id) }), p.name)))),
      [{ label: t('إلغاء') }, { label: t('حفظ'), cls: 'pri', run: () => actU(u, { projects: [...sel] }, t('اتحفظ')) }]); };
    w.append(h('div', { class: 'card' }, table([
      { l: t('الاسم'), v: u => h('div', null, h('strong', null, u.name || ''), h('div', { class: 'sub', dir: 'ltr' }, u.email)) },
      { l: t('الدور'), v: u => h('select', { disabled: u.id === S.me.id, onchange: e => actU(u, { role: e.target.value }, t('اتغير الدور')) }, U.roles.map(r => h('option', { value: r.key, selected: r.key === u.role }, r.label))) },
      { l: t('المشاريع'), v: u => h('a', { href: '#', onclick: e => { e.preventDefault(); projModal(u); } }, pname(u.projects)) },
      { l: t('الحالة'), v: u => h('div', { class: 'row', style: 'gap:4px' }, chip(u.active ? t('نشط') : t('موقوف'), u.active ? 'c-grn' : 'c-red'), u.totp ? chip(t('تحقق بخطوتين'), 'c-blu') : null, u.mustChange ? chip(t('لم يغيّر المؤقتة'), 'c-amb') : null) },
      { l: t('آخر دخول'), v: u => fmtDT(u.lastLogin), n: true },
      { l: '', v: u => u.id === S.me.id ? '' : h('div', { class: 'acts' },
        btn(t('كلمة مرور جديدة'), async () => { if (await confirmBox(t('إصدار كلمة مرور مؤقتة جديدة لـ {x}؟ سيخرج من كل الأجهزة.', { x: u.email }))) actU(u, { resetPassword: true }, t('اتعملت كلمة مرور مؤقتة')); }, 'sm'),
        btn(u.active ? t('إيقاف') : t('تفعيل'), async () => { if (await confirmBox(t('{a} حساب {x}؟', { a: u.active ? t('إيقاف') : t('تفعيل'), x: u.email }), null, u.active)) actU(u, { active: !u.active }, u.active ? t('اتوقف الحساب') : t('اتفعل الحساب')); }, u.active ? 'no sm' : 'sm'),
        u.totp ? btn(t('إلغاء 2FA'), async () => { if (await confirmBox(t('إلغاء التحقق بخطوتين لهذا المستخدم (لو فقد جواله)؟'))) actU(u, { reset2fa: true }, t('اتلغى التحقق بخطوتين')); }, 'sm') : null) }
    ], U.list)));
    const PP = [['approve', t('اعتماد الإدخالات')], ['boq', 'BOQ'], ['ipc', t('إعداد المستخلصات')], ['certifyIpc', t('اعتماد المستخلصات')], ['procurement', t('المشتريات')], ['docs', t('المستندات')], ['planDates', t('تواريخ الجدول')], ['archive', t('الأرشفة')], ['lockPeriod', t('قفل الفترات')], ['audit', t('سجل التعديلات')], ['manageUsers', t('المستخدمون')]];
    w.append(h('details', { class: 'card mt' }, h('summary', null, h('strong', null, t('جدول الصلاحيات لكل دور'))), h('div', { class: 'mt' }, table([{ l: t('الدور'), v: r => r.label }].concat(PP.map(([k, l]) => ({ l, v: r => r.perms[k] ? '✓' : '—' }))), U.roles || [], { compact: true })),
      h('p', { class: 'sub mt' }, t('قاعدة ثابتة: لا أحد يعتمد إدخالاً سجّله بنفسه، ولا مستخلصاً أعدّه بنفسه، والإدخال بعد اعتماده لا يُعدَّل إلا من الإدارة، وكل تعديل يُسجَّل.'))));
    return w;
  }

  // ---------- audit ----------
  const ACT = () => ({ create: t('إضافة'), update: t('تعديل'), approve: t('اعتماد'), reject: t('رفض'), archive: t('أرشفة'), login: t('دخول'), login_failed: t('محاولة دخول فاشلة'), logout: t('خروج'), file_upload: t('رفع ملف'), file_archive: t('أرشفة ملف'), user_created: t('إضافة مستخدم'), user_updated: t('تعديل مستخدم'), password_changed: t('تغيير كلمة المرور'), '2fa_enabled': t('تفعيل التحقق بخطوتين'), '2fa_disabled': t('إلغاء التحقق بخطوتين'), export: t('تنزيل نسخة البيانات'), telegram_linked: t('ربط جروب تليجرام'), cancel_by_sender: t('إلغاء من تليجرام'), company_created: t('إنشاء حساب الشركة'), company_updated: t('تعديل الباقة'), admin_reset_by_platform: t('إعادة تعيين من المنصة'), ipc_created: t('إنشاء مستخلص'), ipc_certified: t('اعتماد مستخلص'), report: t('إصدار تقرير'), company_profile: t('تعديل بيانات الشركة') });
  const COLL = () => ({ projects: t('مشروع'), boq: t('بند'), entries: t('إدخال'), procurement: t('أمر شراء'), docs: t('مستند'), subs: t('مقاول باطن'), users: t('مستخدم'), files: t('ملف'), ipcs: t('مستخلص') });
  function vAudit() {
    const w = h('div'); const U = S.ui.audit || (S.ui.audit = {});
    const load = more => { const before = more && U.list && U.list.length ? U.list[U.list.length - 1].id : null; req('GET', '/api/audit?limit=200' + (before ? '&before=' + before : '')).then(r => { U.list = more ? U.list.concat(r) : r; U.end = r.length < 200; render(); }).catch(e => toast(e.message, 'bad')); };
    if (!U.loaded) { U.loaded = true; load(false); }
    w.append(head(t('سجل التعديلات'), t('كل إضافة وتعديل واعتماد وأرشفة ودخول، باسم من قام به ووقته. لا يمكن تعديل هذا السجل.'), btn(t('تحديث'), () => { U.loaded = false; render(); }, 'sm')));
    if (!U.list) { w.append(h('div', { class: 'card empty' }, t('جارٍ التحميل…'))); return w; }
    const short = v => v == null ? '—' : typeof v === 'object' ? JSON.stringify(v).slice(0, 60) : String(v).slice(0, 60);
    const sum = a => { const af = a.after || {}, bf = a.before || {};
      if (a.action === 'update') return Object.keys(af).filter(k => !['approvedBy', 'approvedAt', 'approvedByName'].includes(k)).map(k => `${k}: ${short(bf[k])} → ${short(af[k])}`).join(' · ');
      const d = a.action === 'archive' ? bf : af; return [d.ref, d.code, d.desc, d.name, d.title, d.material, d.note, d.email, d.kind, d.format].filter(Boolean).slice(0, 2).map(short).join(' · '); };
    w.append(h('div', { class: 'card' }, table([{ l: t('الوقت'), v: a => fmtDT(a.at), n: true }, { l: t('المستخدم'), v: a => a.user_name || '' },
      { l: t('الإجراء'), v: a => chip(ACT()[a.action] || a.action, a.action === 'login_failed' || a.action === 'archive' || a.action === 'reject' ? 'c-red' : a.action === 'update' ? 'c-amb' : a.action === 'approve' || a.action === 'ipc_certified' ? 'c-grn' : '') },
      { l: t('النوع'), v: a => COLL()[a.col] || '' }, { l: t('التفاصيل'), v: a => h('span', { class: 'sub' }, sum(a)), w: 260 }], U.list, { compact: true }),
      !U.end ? h('div', { class: 'row mt' }, btn(t('تحميل المزيد'), () => load(true), 'sm')) : null));
    return w;
  }

  // ---------- account ----------
  function vAccount() {
    const me = S.me, w = h('div');
    w.append(head(t('حسابي'), (me.name || '') + ' · ' + me.email + ' · ' + me.roleLabel));
    if (me.mustChange) w.append(h('div', { class: 'note' }, t('لازم تغيّر كلمة المرور المؤقتة قبل ما تبدأ.')));
    const x = { cur: '', nw: '', nw2: '' }, msg = h('div', { class: 'form-err', role: 'alert' });
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('تغيير كلمة المرور')),
      formGrid([{ k: 'cur', label: t('كلمة المرور الحالية'), type: 'password' }, { k: 'nw', label: t('الجديدة (10 حروف على الأقل، حروف وأرقام)'), type: 'password' }, { k: 'nw2', label: t('تأكيد الجديدة'), type: 'password' }], x),
      h('div', { class: 'row mt' }, btn(t('حفظ'), async () => { msg.textContent = ''; if (x.nw !== x.nw2) { msg.textContent = t('كلمتا المرور غير متطابقتين.'); return; }
        try { await req('POST', '/api/me/password', { current: x.cur, next: x.nw }); if (me.mustChange) { location.href = '/'; return; } toast(t('اتغيرت كلمة المرور، وخرجت من الأجهزة الأخرى.'), 'good'); render(); } catch (e) { msg.textContent = e.message; } }, 'pri')), msg));
    if (me.mustChange) return w;
    const code = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, dir: 'ltr', placeholder: '123456', style: 'max-width:160px' }), pw = h('input', { type: 'password', style: 'max-width:240px' });
    const T2 = S.ui.totp;
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('التحقق بخطوتين (موصى به للإدارة والمكتب الفني)')),
      me.totp ? h('div', null, h('p', null, chip(t('مفعّل'), 'c-grn'), ' ', t('عند الدخول يُطلب رمز من تطبيق المصادقة على جوالك.')), h('div', { class: 'row' }, h('label', { class: 'sub' }, t('كلمة المرور لإلغائه')), pw, btn(t('إلغاء التفعيل'), async () => { try { await req('POST', '/api/me/totp/disable', { password: pw.value }); S.me.totp = false; toast(t('اتلغى التحقق بخطوتين')); render(); } catch (e) { toast(e.message, 'bad'); } }, 'no')))
        : T2 ? h('div', null, h('ol', null, h('li', null, t('افتح تطبيق Google Authenticator أو Microsoft Authenticator.')), h('li', null, t('من الجوال اضغط على الرابط ده، أو اختر إضافة حساب ← إدخال مفتاح يدوياً واكتب المفتاح:')), h('li', null, t('اكتب الرمز المكوّن من 6 أرقام اللي ظهر في التطبيق.'))),
          h('div', { class: 'row' }, h('span', { class: 'code' }, T2.secret.replace(/(.{4})/g, '$1 ').trim()), h('a', { href: T2.uri }, t('فتح في تطبيق المصادقة'))),
          h('div', { class: 'row mt' }, code, btn(t('تفعيل'), async () => { try { await req('POST', '/api/me/totp/enable', { code: code.value }); S.me.totp = true; S.ui.totp = null; toast(t('اتفعّل التحقق بخطوتين'), 'good'); render(); } catch (e) { toast(e.message, 'bad'); } }, 'pri')))
          : h('div', null, h('p', { class: 'sub' }, t('حتى لو حد عرف كلمة المرور، مش هيقدر يدخل من غير جوالك.')), btn(t('ابدأ التفعيل'), async () => { try { S.ui.totp = await req('POST', '/api/me/totp/setup'); render(); } catch (e) { toast(e.message, 'bad'); } }, 'pri'))));
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('اللغة')), h('div', { class: 'seg' }, [['ar', 'العربية'], ['en', 'English']].map(([k, l]) => h('button', { class: getLang() === k ? 'on' : '', onclick: () => { setLang(k, true); render(); } }, l)))));
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('الأجهزة')), h('p', { class: 'sub' }, t('لو نسيت حسابك مفتوح على جهاز تاني، اخرج من كل الأجهزة مرة واحدة.')),
      btn(t('الخروج من كل الأجهزة'), async () => { if (!(await confirmBox(t('الخروج من كل الأجهزة بما فيها هذا الجهاز؟'), null, true))) return; await req('POST', '/api/me/logout-all'); location.href = '/login'; }, 'no')));
    return w;
  }

  // ---------- start ----------
  (async function start() {
    try { S.me = await req('GET', '/api/me'); } catch (e) { return; }
    if (S.me.role === 'superadmin') { location.href = '/owner'; return; }
    if (S.me.lang && S.me.lang !== getLang()) setLang(S.me.lang);
    if (S.me.mustChange) { S.ready = true; location.hash = '#account'; render(); return; }
    render();
    await refresh();
    setInterval(() => { if (!document.hidden && !document.querySelector('.overlay')) refresh(true); }, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });
    document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (S.dirty && !(a && $('#view').contains(a) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName))) render(); }, 200));
  })();
})();
