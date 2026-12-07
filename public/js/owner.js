(function () {
  'use strict';
  const { t, h, $, icon, f0, fmtDT, fmtSize, toast, modal, confirmBox, formGrid, formModal, table, chip, kpi, btn, req, download, getLang, setLang } = SL;
  const S = { me: null, list: null, backups: null, tab: 'companies', totp: null };
  const PLANS = () => ({ pilot: t('تجربة'), basic: t('أساسي'), pro: t('مؤسسات'), custom: t('خاص') });

  async function load() {
    try { [S.list, S.backups] = await Promise.all([req('GET', '/api/sa/companies'), req('GET', '/api/sa/backups')]); } catch (e) { toast(e.message, 'bad'); }
    render();
  }
  function chrome() {
    const tabs = [['companies', t('الشركات المشتركة'), 'users'], ['backups', t('النسخ الاحتياطية'), 'archive'], ['account', t('حسابي'), 'account']];
    $('#side').replaceChildren(h('div', { class: 'brand' }, h('div', { class: 'mk' }, 'S'), h('div', null, h('b', null, t('سجل الموقع')), h('small', null, t('لوحة مالك المنصة')))),
      h('nav', { class: 'nav' }, tabs.map(([k, l, ic]) => h('a', { href: '#' + k, class: S.tab === k ? 'on' : '', onclick: () => document.body.classList.remove('nav-open') }, icon(ic), h('span', null, l)))));
    $('#top').replaceChildren(h('button', { class: 'icon-btn menu-btn', 'aria-label': t('القائمة'), onclick: () => document.body.classList.toggle('nav-open') }, icon('menu', 22)),
      h('strong', null, t('لوحة مالك المنصة')), h('div', { class: 'sp' }),
      h('button', { class: 'ghost sm', onclick: () => { setLang(getLang() === 'en' ? 'ar' : 'en', true); render(); } }, icon('globe', 16), getLang() === 'en' ? 'العربية' : 'English'),
      h('span', { class: 'sub', dir: 'ltr' }, S.me.email),
      h('button', { class: 'icon-btn', title: t('خروج'), onclick: async () => { try { await req('POST', '/api/logout'); } catch (e) { /* ignore */ } location.href = '/login'; } }, icon('logout', 20)));
  }
  function render() {
    S.tab = ['companies', 'backups', 'account'].includes((location.hash || '').slice(1)) ? location.hash.slice(1) : 'companies';
    if (S.me.mustChange) S.tab = 'account';
    chrome();
    const v = $('#view');
    v.replaceChildren(S.tab === 'account' ? vAccount() : S.tab === 'backups' ? vBackups() : vCompanies());
  }
  window.addEventListener('hashchange', render);
  const head = (title, sub, ...acts) => h('div', { class: 'ph' }, h('div', null, h('h1', null, title), sub ? h('p', { class: 'sub' }, sub) : null), h('div', { class: 'sp' }), h('div', { class: 'acts' }, acts));

  function showCreated(r, name) {
    modal(t('تم إنشاء حساب {x} — البيانات تظهر مرة واحدة', { x: name }), h('div', null, h('p', null, t('سلّمها لمدير الشركة بنفسك. سيُطلب منه تغيير كلمة المرور عند أول دخول، وبعدها هو يضيف موظفي شركته.')),
      h('div', { class: 'grid' }, h('div', null, h('div', { class: 'sub' }, t('رابط الدخول')), h('span', { class: 'code' }, location.origin + '/login')),
        h('div', null, h('div', { class: 'sub' }, t('البريد')), h('span', { class: 'code' }, r.adminEmail)), h('div', null, h('div', { class: 'sub' }, t('كلمة المرور المؤقتة')), h('span', { class: 'code' }, r.tempPassword)))), [{ label: t('تم'), cls: 'pri' }]);
  }
  function vCompanies() {
    const w = h('div'), L = S.list || [];
    w.append(head(t('الشركات المشتركة'), t('من هنا تنشئ حساب كل شركة وتسلّم مديرها بيانات الدخول. لا تظهر لك بيانات الشركات نفسها.'),
      btn(t('شركة جديدة'), () => formModal(t('إضافة شركة جديدة'), [
        { k: 'name', label: t('اسم الشركة'), req: true, span: 2 }, { k: 'plan', label: t('الباقة'), type: 'select', opts: Object.entries(PLANS()) },
        { k: 'maxProjects', label: t('أقصى عدد مشاريع'), type: 'num' }, { k: 'maxUsers', label: t('أقصى عدد مستخدمين'), type: 'num' },
        { k: 'adminName', label: t('اسم مدير النظام في الشركة') }, { k: 'adminEmail', label: t('بريده الإلكتروني'), type: 'email', req: true, span: 2 }],
        { plan: 'pilot', maxProjects: 1, maxUsers: 15 }, async x => { const r = await req('POST', '/api/sa/companies', x); await load(); showCreated(r, x.name); }, { wide: true, saveLabel: t('إنشاء الحساب') }), 'pri', 'plus')));
    if (!S.me.totp) w.append(h('div', { class: 'note bad' }, t('حسابك يتحكم في كل الشركات. فعّل التحقق بخطوتين من «حسابي» قبل إضافة أي عميل.'), ' ', h('a', { href: '#account' }, t('فعّل الآن'))));
    w.append(h('div', { class: 'grid g4 mt' }, kpi(t('الشركات النشطة'), String(L.filter(c => c.active).length)), kpi(t('المستخدمون'), f0(L.reduce((a, c) => a + c.users, 0))), kpi(t('المشاريع'), f0(L.reduce((a, c) => a + c.projects, 0))), kpi(t('إدخالات الموقع'), f0(L.reduce((a, c) => a + c.entries, 0)))));
    const patch = async (c, body, msg) => { try { await req('PATCH', '/api/sa/companies/' + c.id, body); toast(msg, 'good'); load(); } catch (x) { toast(x.message, 'bad'); } };
    w.append(h('div', { class: 'card mt' }, !S.list ? h('div', { class: 'empty' }, t('جارٍ التحميل…')) : table([
      { l: t('الشركة'), v: c => h('div', null, h('strong', null, c.name), h('div', { class: 'sub', dir: 'ltr' }, (c.admins || []).join(', ')), h('div', { class: 'sub' }, t('منذ {d}', { d: String(c.created_at).slice(0, 10) }))) },
      { l: t('الباقة'), v: c => h('select', { onchange: e => patch(c, { plan: e.target.value }, t('اتغيرت الباقة')) }, Object.entries(PLANS()).map(([k, l]) => h('option', { value: k, selected: c.plan === k }, l))) },
      { l: t('مشاريع'), v: c => h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' }, c.projects + ' / ', h('input', { style: 'width:64px', value: c.max_projects, dir: 'ltr', onchange: e => patch(c, { maxProjects: e.target.value }, t('اتحدث الحد')) })) },
      { l: t('مستخدمون'), v: c => h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' }, c.users + ' / ', h('input', { style: 'width:64px', value: c.max_users, dir: 'ltr', onchange: e => patch(c, { maxUsers: e.target.value }, t('اتحدث الحد')) })) },
      { l: t('إدخالات'), v: c => f0(c.entries), n: true }, { l: t('ملفات'), v: c => c.files_n + ' · ' + fmtSize(c.files_size), n: true },
      { l: t('آخر دخول'), v: c => c.last_login ? fmtDT(c.last_login) : '—', n: true },
      { l: t('الحالة'), v: c => chip(c.active ? t('نشط') : t('موقوف'), c.active ? 'c-grn' : 'c-red') },
      { l: '', v: c => h('div', { class: 'acts' },
        btn(c.active ? t('إيقاف') : t('تفعيل'), async () => { if (await confirmBox(c.active ? t('إيقاف حساب {x}؟ كل مستخدميها هيخرجوا ومش هيقدروا يدخلوا، والبيانات محفوظة.', { x: c.name }) : t('تفعيل حساب {x}؟', { x: c.name }), null, c.active)) patch(c, { active: !c.active }, c.active ? t('اتوقف الحساب') : t('اتفعل الحساب')); }, c.active ? 'no sm' : 'sm'),
        btn(t('استرجاع دخول المدير'), async () => {
          const admins = c.admins || []; const x = { email: admins[0] || '' };
          formModal(t('استرجاع دخول مدير {x}', { x: c.name }), [{ k: 'email', label: t('بريد مدير الشركة'), type: admins.length > 1 ? 'select' : 'email', opts: admins.map(a => [a, a]) }], x, async v => {
            const r = await req('POST', `/api/sa/companies/${c.id}/reset-admin`, { email: v.email }); showCreated({ adminEmail: v.email, tempPassword: r.tempPassword }, c.name); }, { saveLabel: t('إصدار كلمة مرور مؤقتة') });
        }, 'sm')) }
    ], L, { empty: t('لا توجد شركات بعد.') })));
    return w;
  }
  function vBackups() {
    const w = h('div');
    w.append(head(t('النسخ الاحتياطية'), t('نسخة كاملة من قاعدة البيانات تُحفظ تلقائياً كل 24 ساعة على وحدة التخزين (آخر 14 نسخة). نزّل نسخة دورياً واحفظها خارج الخادم.'),
      btn(t('نسخة الآن'), async () => { try { const r = await req('POST', '/api/sa/backups'); toast(t('اتعملت النسخة {x}', { x: r.name }), 'good'); load(); } catch (e) { toast(e.message, 'bad'); } }, 'pri', 'archive')));
    w.append(h('div', { class: 'card' }, table([{ l: t('الملف'), v: b => h('span', { dir: 'ltr' }, b.name) }, { l: t('الحجم'), v: b => fmtSize(b.size), n: true }, { l: t('التاريخ'), v: b => fmtDT(b.at), n: true },
      { l: '', v: b => btn(t('تنزيل'), () => download('/api/sa/backups/' + encodeURIComponent(b.name), b.name).catch(e => toast(e.message, 'bad')), 'sm') }], S.backups || [], { empty: t('لا توجد نسخ بعد. أول نسخة تتعمل تلقائياً بعد دقيقة من تشغيل الخادم.') })));
    w.append(h('div', { class: 'note info mt' }, t('الاسترجاع: على الخادم شغّل npm run restore -- اسم_الملف --force. الملفات المرفوعة نفسها محفوظة على وحدة التخزين /data/uploads.')));
    return w;
  }
  function vAccount() {
    const w = h('div'), me = S.me;
    w.append(head(t('حسابي'), me.email));
    if (me.mustChange) w.append(h('div', { class: 'note' }, t('لازم تغيّر كلمة المرور المؤقتة قبل ما تبدأ.')));
    const x = { cur: '', nw: '', nw2: '' }, msg = h('div', { class: 'form-err', role: 'alert' });
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('تغيير كلمة المرور')), formGrid([{ k: 'cur', label: t('كلمة المرور الحالية'), type: 'password' }, { k: 'nw', label: t('الجديدة (10 حروف على الأقل، حروف وأرقام)'), type: 'password' }, { k: 'nw2', label: t('تأكيد الجديدة'), type: 'password' }], x),
      h('div', { class: 'row mt' }, btn(t('حفظ'), async () => { msg.textContent = ''; if (x.nw !== x.nw2) { msg.textContent = t('كلمتا المرور غير متطابقتين.'); return; } try { await req('POST', '/api/me/password', { current: x.cur, next: x.nw }); location.reload(); } catch (e) { msg.textContent = e.message; } }, 'pri')), msg));
    if (me.mustChange) return w;
    const code = h('input', { inputmode: 'numeric', maxlength: 6, dir: 'ltr', placeholder: '123456', style: 'max-width:160px' });
    w.append(h('div', { class: 'card mt' }, h('h2', null, t('التحقق بخطوتين')),
      me.totp ? h('p', null, chip(t('مفعّل'), 'c-grn'), ' ', t('عند الدخول يُطلب رمز من تطبيق المصادقة على جوالك.'))
        : S.totp ? h('div', null, h('p', null, t('أضف هذا المفتاح في Google Authenticator أو Microsoft Authenticator ثم اكتب الرمز:')), h('div', { class: 'row' }, h('span', { class: 'code' }, S.totp.secret.replace(/(.{4})/g, '$1 ').trim()), h('a', { href: S.totp.uri }, t('فتح في تطبيق المصادقة'))),
          h('div', { class: 'row mt' }, code, btn(t('تفعيل'), async () => { try { await req('POST', '/api/me/totp/enable', { code: code.value }); S.me.totp = true; S.totp = null; toast(t('اتفعّل التحقق بخطوتين'), 'good'); render(); } catch (e) { toast(e.message, 'bad'); } }, 'pri')))
          : btn(t('ابدأ التفعيل'), async () => { S.totp = await req('POST', '/api/me/totp/setup'); render(); }, 'pri')));
    return w;
  }

  (async () => {
    try { S.me = await req('GET', '/api/me'); } catch (e) { return; }
    if (S.me.role !== 'superadmin') { location.href = '/'; return; }
    if (S.me.lang && S.me.lang !== getLang()) setLang(S.me.lang);
    render();
    if (!S.me.mustChange) load();
  })();
})();
