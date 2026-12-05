(function () {
  'use strict';
  const $ = q => document.querySelector(q);
  function h(tag, a, ...kids) { const e = document.createElement(tag); if (a) for (const k in a) { const v = a[k]; if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'value') e.value = v; else if (k === 'checked' || k === 'selected' || k === 'disabled') e[k] = !!v; else e.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat(9)) { if (c == null || c === false) continue; e.append(c instanceof Node ? c : document.createTextNode(String(c))); } return e; }
  function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2800); }
  const S = { list: null, created: null, totp: null };
  const PLANS = { pilot: 'تجربة', basic: 'أساسي (حتى 3 مشاريع)', pro: 'مؤسسات (حتى 10 مشاريع)', custom: 'خاص' };
  const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';

  async function load() { try { S.list = await API.req('GET', '/api/sa/companies'); } catch (e) { toast(e.message); } render(); }

  function passwordCard(force) {
    const cur = h('input', { type: 'password', autocomplete: 'current-password' }), nw = h('input', { type: 'password', autocomplete: 'new-password' }), msg = h('div', { class: 'sub', role: 'alert' });
    return h('div', { class: 'card mt' }, h('h2', null, force ? 'غيّر كلمة المرور المؤقتة أولاً' : 'تغيير كلمة المرور'),
      h('form', { class: 'form', onsubmit: async e => { e.preventDefault(); try { await API.req('POST', '/api/me/password', { current: cur.value, next: nw.value }); location.reload(); } catch (x) { msg.textContent = x.message; } } },
        h('label', null, 'الحالية', cur), h('label', null, 'الجديدة (10 حروف على الأقل، حروف وأرقام)', nw), h('div', null, h('button', { class: 'pri', type: 'submit' }, 'حفظ'))), msg);
  }
  function totpCard() {
    const code = h('input', { inputmode: 'numeric', maxlength: 6, dir: 'ltr', placeholder: '123456' });
    if (API.me.totp) return h('div', { class: 'card mt' }, h('h2', null, 'التحقق بخطوتين'), h('span', { class: 'chip c-grn' }, 'مفعّل على حساب مالك المنصة'));
    return h('div', { class: 'card mt', style: 'border-color:var(--red)' }, h('h2', null, 'فعّل التحقق بخطوتين على حسابك'), h('p', { class: 'sub' }, 'حسابك يتحكم في كل الشركات. فعّل التحقق بخطوتين قبل إضافة أي عميل.'),
      S.totp ? h('div', null, h('p', null, 'أضف هذا المفتاح يدوياً في Google Authenticator أو Microsoft Authenticator ثم اكتب الرمز:'), h('div', { class: 'code' }, S.totp.secret.replace(/(.{4})/g, '$1 ').trim()),
        h('div', { class: 'form mt' }, h('label', null, 'الرمز', code), h('div', null, h('button', { class: 'pri', onclick: async () => { try { await API.req('POST', '/api/me/totp/enable', { code: code.value }); API.me.totp = true; S.totp = null; toast('اتفعّل'); render(); } catch (x) { toast(x.message); } } }, 'تفعيل'))))
        : h('button', { class: 'pri', onclick: async () => { S.totp = await API.req('POST', '/api/me/totp/setup'); render(); } }, 'ابدأ التفعيل'));
  }

  function render() {
    const v = $('#view'), w = h('div');
    if (API.me.mustChange) { v.replaceChildren(passwordCard(true)); return; }
    w.append(h('div', { class: 'row', style: 'margin-bottom:14px' }, h('div', null, h('h1', null, 'الشركات المشتركة'), h('p', { class: 'sub' }, 'من هنا تنشئ حساب كل شركة وتسلّم مديرها بيانات الدخول. لا تظهر لك بيانات الشركات نفسها، فقط الاستخدام.'))));
    if (S.created) w.append(h('div', { class: 'card', style: 'border-color:var(--red)' }, h('h2', null, 'تم إنشاء حساب ' + S.created.name + ' — البيانات تظهر مرة واحدة'),
      h('p', null, 'سلّمها لمدير الشركة بنفسك. سيُطلب منه تغيير كلمة المرور عند أول دخول، وبعدها هو يضيف موظفي شركته.'),
      h('div', { class: 'row' }, h('span', { class: 'code' }, location.origin), h('span', { class: 'code' }, S.created.adminEmail), h('span', { class: 'code' }, S.created.tempPassword)),
      h('div', { class: 'row mt' }, h('button', { onclick: () => { S.created = null; render(); } }, 'تم، إخفاء'))));
    const n = { name: '', plan: 'pilot', maxProjects: 1, maxUsers: 15, adminName: '', adminEmail: '' };
    w.append(h('div', { class: 'card' }, h('h2', null, 'إضافة شركة جديدة'), h('form', { class: 'form', onsubmit: async e => { e.preventDefault(); try { const r = await API.req('POST', '/api/sa/companies', n); S.created = { ...r, name: n.name }; await load(); } catch (x) { toast(x.message); } } },
      h('label', { style: 'grid-column:span 2' }, 'اسم الشركة', h('input', { required: true, oninput: e => n.name = e.target.value })),
      h('label', null, 'الباقة', h('select', { onchange: e => { n.plan = e.target.value; } }, Object.entries(PLANS).map(([k, l]) => h('option', { value: k }, l)))),
      h('label', null, 'أقصى عدد مشاريع', h('input', { inputmode: 'numeric', value: 1, oninput: e => n.maxProjects = e.target.value })),
      h('label', null, 'أقصى عدد مستخدمين', h('input', { inputmode: 'numeric', value: 15, oninput: e => n.maxUsers = e.target.value })),
      h('label', null, 'اسم مدير النظام في الشركة', h('input', { oninput: e => n.adminName = e.target.value })),
      h('label', { style: 'grid-column:span 2' }, 'بريده الإلكتروني', h('input', { type: 'email', dir: 'ltr', required: true, oninput: e => n.adminEmail = e.target.value })),
      h('div', null, h('button', { class: 'pri', type: 'submit' }, 'إنشاء الحساب')))));
    const L = S.list || [];
    w.append(h('div', { class: 'grid g4 mt' }, kpi('الشركات النشطة', L.filter(c => c.active).length), kpi('المستخدمون', L.reduce((a, c) => a + c.users, 0)), kpi('المشاريع', L.reduce((a, c) => a + c.projects, 0)), kpi('إدخالات الموقع', L.reduce((a, c) => a + c.entries, 0))));
    const patch = async (c, body, msg) => { try { await API.req('PATCH', '/api/sa/companies/' + c.id, body); toast(msg); load(); } catch (x) { toast(x.message); } };
    w.append(h('div', { class: 'card mt' }, h('h2', null, 'الحسابات'), !S.list ? h('div', { class: 'empty' }, 'جارٍ التحميل…') : !L.length ? h('div', { class: 'empty' }, 'لا توجد شركات بعد.') :
      h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, ['الشركة', 'الباقة', 'مشاريع', 'مستخدمون', 'إدخالات', 'ملفات', 'آخر دخول', 'الحالة', ''].map(t => h('th', null, t)))),
        h('tbody', null, L.map(c => h('tr', null,
          h('td', null, h('strong', null, c.name), h('div', { class: 'sub', dir: 'ltr' }, c.admins.join(', ')), h('div', { class: 'sub' }, 'منذ ' + String(c.created_at).slice(0, 10))),
          h('td', null, h('select', { onchange: e => patch(c, { plan: e.target.value }, 'اتغيرت الباقة') }, Object.entries(PLANS).map(([k, l]) => h('option', { value: k, selected: c.plan === k }, l)))),
          h('td', null, c.projects + ' / ', h('input', { style: 'width:60px', value: c.max_projects, 'aria-label': 'حد المشاريع', onchange: e => patch(c, { maxProjects: e.target.value }, 'اتحدث الحد') })),
          h('td', null, c.users + ' / ', h('input', { style: 'width:60px', value: c.max_users, 'aria-label': 'حد المستخدمين', onchange: e => patch(c, { maxUsers: e.target.value }, 'اتحدث الحد') })),
          h('td', { class: 'n' }, c.entries), h('td', { class: 'n' }, c.files.n + ' · ' + size(c.files.s)),
          h('td', { class: 'n' }, c.lastLogin ? new Date(c.lastLogin).toLocaleDateString('en-CA') : '—'),
          h('td', null, h('span', { class: 'chip ' + (c.active ? 'c-grn' : 'c-red') }, c.active ? 'نشط' : 'موقوف')),
          h('td', { style: 'white-space:nowrap' },
            h('button', { class: c.active ? 'no' : '', onclick: () => { if (confirm((c.active ? 'إيقاف' : 'تفعيل') + ' حساب ' + c.name + '؟ ' + (c.active ? 'كل مستخدميها هيخرجوا ومش هيقدروا يدخلوا، والبيانات محفوظة.' : ''))) patch(c, { active: !c.active }, c.active ? 'اتوقف الحساب' : 'اتفعّل الحساب'); } }, c.active ? 'إيقاف' : 'تفعيل'), ' ',
            h('button', { onclick: async () => { const em = c.admins.length === 1 ? c.admins[0] : prompt('بريد مدير الشركة:', c.admins[0] || ''); if (!em || !confirm('إصدار كلمة مرور مؤقتة جديدة لـ ' + em + '؟')) return; try { const r = await API.req('POST', '/api/sa/companies/' + c.id + '/reset-admin', { email: em }); S.created = { name: c.name, adminEmail: em, tempPassword: r.tempPassword }; render(); } catch (x) { toast(x.message); } } }, 'استرجاع دخول المدير')))))))));
    w.append(totpCard(), passwordCard(false));
    v.replaceChildren(w);
  }
  function kpi(l, v) { return h('div', { class: 'card kpi' }, h('div', { class: 'l' }, l), h('div', { class: 'v' }, String(v))); }

  (async () => {
    API.me = await API.req('GET', '/api/me');
    if (API.me.role !== 'superadmin') { location.href = '/'; return; }
    $('#who').textContent = API.me.email;
    $('#logout').addEventListener('click', async () => { await API.req('POST', '/api/logout'); location.href = '/login.html'; });
    if (API.me.mustChange) return render();
    load();
  })();
})();
