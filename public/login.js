(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  $('f').addEventListener('submit', async e => {
    e.preventDefault();
    $('err').textContent = ''; $('go').disabled = true;
    try {
      const body = { email: $('email').value, password: $('pw').value };
      if (!$('codeRow').hidden) body.code = $('code').value;
      const r = await API.req('POST', '/api/login', body);
      if (r.need2fa) { $('codeRow').hidden = false; $('code').focus(); $('err').textContent = 'اكتب الرمز من تطبيق المصادقة على جوالك.'; return; }
      location.href = r.superadmin ? '/owner.html' : '/';
    } catch (x) { $('err').textContent = x.message; }
    finally { $('go').disabled = false; }
  });
})();
