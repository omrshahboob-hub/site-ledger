(function () {
  'use strict';
  const { t, setLang, getLang, req } = SL;
  const $ = id => document.getElementById(id);
  function paint() {
    for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
    $('lang').textContent = getLang() === 'en' ? 'العربية' : 'English';
    document.title = t('سجل الموقع') + ' · Site Ledger';
  }
  $('lang').addEventListener('click', () => { setLang(getLang() === 'en' ? 'ar' : 'en'); paint(); });
  paint();
  $('f').addEventListener('submit', async e => {
    e.preventDefault();
    $('err').textContent = ''; $('go').disabled = true;
    try {
      const body = { email: $('email').value, password: $('pw').value };
      if (!$('codeRow').hidden) body.code = $('code').value;
      const r = await req('POST', '/api/login', body);
      if (r.need2fa) { $('codeRow').hidden = false; $('code').focus(); $('err').textContent = t('اكتب الرمز من تطبيق المصادقة على جوالك.'); return; }
      location.href = r.superadmin ? '/owner' : '/';
    } catch (x) { $('err').textContent = x.message; }
    finally { $('go').disabled = false; }
  });
})();
