// Thin client for the Site Ledger server. Exposes window.API and a small data layer
// (collections with live refresh) that the app screens use.
(function () {
  'use strict';
  const H = { 'X-Requested-With': 'SL' };
  async function req(method, url, body) {
    const o = { method, headers: { ...H }, credentials: 'same-origin' };
    if (body instanceof FormData) o.body = body;
    else if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    const r = await fetch(url, o);
    let j = null; try { j = await r.json(); } catch (e) { /* no body */ }
    if (r.status === 401 && url !== '/api/login' && location.pathname !== '/login.html') { location.href = '/login.html'; }
    if (!r.ok) { const e = new Error((j && j.error) || ('HTTP ' + r.status)); e.code = (j && j.code) || (r.status === 403 ? 'forbidden' : 'error'); e.status = r.status; throw e; }
    return j;
  }
  const subs = new Set();
  const refresh = () => { for (const s of subs) s.poll(); };
  const snap = rows => ({ docs: rows.map(r => ({ id: r.id, data: () => r.data })), size: rows.length, empty: !rows.length });
  function coll(col, filters) {
    return {
      where: (f, op, v) => coll(col, filters.concat([[f, v]])),
      orderBy() { return this; }, limit() { return this; },
      onSnapshot(next, err) {
        const q = new URLSearchParams();
        for (const [f, v] of filters) if (f === 'projectId') q.set('projectId', v);
        const url = (col === 'files' ? '/api/files' : '/api/c/' + col) + '?' + q;
        let last = '';
        const s = { async poll() { try { const rows = await req('GET', url); const k = JSON.stringify(rows); if (k !== last) { last = k; next(snap(rows)); } } catch (e) { if (err) err(e); } } };
        subs.add(s); s.poll();
        const t = setInterval(() => { if (!document.hidden) s.poll(); }, 6000);
        return () => { clearInterval(t); subs.delete(s); };
      },
      async add(data) { const r = await req('POST', '/api/c/' + col, data); setTimeout(refresh, 30); return { id: r.id }; }
    };
  }
  function doc(path) {
    const [col, id] = path.split('/');
    const base = (col === 'files' ? '/api/files/' : '/api/c/' + col + '/') + encodeURIComponent(id);
    return {
      async update(d) { await req('PATCH', base, d); setTimeout(refresh, 30); },
      async delete() { await req('DELETE', base); setTimeout(refresh, 30); }
    };
  }
  const db = { collection: c => coll(c, []), doc };
  const user = {
    id: async () => API.me.id,
    can: async a => a === 'data.write' ? API.me.role !== 'viewer' : !!(API.me.perms || {})[a],
    me: async () => ({ name: API.me.name })
  };
  const sample = Object.assign(async (p, o) => ({ text: JSON.stringify(await sample.json(p, o)) }), {
    json: async (prompt, opts = {}) => {
      const fd = new FormData(); fd.append('prompt', prompt);
      if (opts.images && opts.images[0]) fd.append('image', opts.images[0]);
      return (await req('POST', '/api/ai/json', fd)).result;
    },
    limits: async () => ({ images: true })
  });
  const downloads = {
    save: async ({ filename, data }) => {
      const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
      const a = document.createElement('a'); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 3000);
    }
  };
  window.API = { req, refresh, me: null };
  window.claude = { use: async n => { if (!API.me) API.me = await req('GET', '/api/me'); return ({ db, user, sample, mcp: null, downloads })[n] || null; } };
})();
