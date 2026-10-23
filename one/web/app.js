// SPDX-License-Identifier: Apache-2.0
// Staff shell: login, company switch, navigation, and the UI helper API that module scripts use (window.UI).
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fa = v => String(v).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  const S = { csrf: sessionStorage.getItem('csrf') || '', company: localStorage.getItem('company') || '', me: null, mods: [] };
  const views = {};
  async function api(method, path, body) {
    const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-TAPIK': '1', 'X-CSRF': S.csrf, 'X-Company': S.company }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status === 401) { show('login'); throw new Error('auth'); }
    const ct = r.headers.get('content-type') || '';
    const j = ct.includes('json') ? await r.json() : await r.blob();
    if (!r.ok) throw new Error(j.error || r.status);
    return j;
  }
  const can = p => S.me && (S.me.perms.includes('*') || S.me.perms.includes(p) || S.me.perms.includes(p.split('.')[0] + '.*'));
  const UI = window.UI = {
    esc, fa, api, can, state: S,
    money: n => fa(Number(n || 0).toLocaleString('en-US')),
    jd: iso => iso ? fa(Jalali.fmt(iso)) : '',
    jparse: s => Jalali.parse(s),
    view(key, label, render, o = {}) { views[key] = { key, label, render, group: o.group || 'سایر', perm: o.perm }; },
    toast(msg, bad) { let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); } t.textContent = msg; t.style.background = bad ? '#b91c1c' : '#111'; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, 3500); },
    table(cols, rows, onRow) {
      const t = document.createElement('table');
      t.innerHTML = '<thead><tr>' + cols.map(c => '<th>' + esc(c[1]) + '</th>').join('') + '</tr></thead><tbody>' + (rows.length ? rows.map((r, i) => '<tr data-i="' + i + '"' + (onRow ? ' style="cursor:pointer"' : '') + '>' + cols.map(c => '<td' + (c[2] === 'num' || c[2] === 'money' ? ' class="num"' : '') + '>' + (c[2] === 'html' ? (typeof c[3] === 'function' ? c[3](r) : r[c[0]]) : c[2] === 'money' ? UI.money(r[c[0]]) : c[2] === 'date' ? UI.jd(r[c[0]]) : typeof c[3] === 'function' ? esc(c[3](r)) : esc(r[c[0]])) + '</td>').join('') + '</tr>').join('') : '<tr><td colspan="' + cols.length + '" style="color:#6b7280">موردی نیست</td></tr>') + '</tbody>';
      if (onRow) t.onclick = e => { const tr = e.target.closest('tr[data-i]'); if (tr) onRow(rows[tr.dataset.i]); };
      return t;
    },
    // fields: [name, label, type('text'|'number'|'money'|'date'|'textarea'|'select'|'check'), options?, value?]
    form(title, fields, onSubmit, values = {}) {
      const d = document.createElement('dialog');
      d.innerHTML = '<form method="dialog"><h3>' + esc(title) + '</h3>' + fields.map(([n, l, t = 'text', opts]) => {
        const v = values[n] == null ? '' : values[n];
        const inp = t === 'textarea' ? '<textarea name="' + n + '" rows="4">' + esc(v) + '</textarea>' : t === 'select' ? '<select name="' + n + '">' + (opts || []).map(o => '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>' : t === 'check' ? '<input type="checkbox" name="' + n + '"' + (v ? ' checked' : '') + '>' : '<input name="' + n + '" value="' + esc(t === 'date' ? UI.jd(v) : v) + '"' + (t === 'date' ? ' placeholder="۱۴۰۵/۰۱/۰۱"' : '') + (t === 'number' || t === 'money' ? ' inputmode="numeric" class="num"' : '') + '>';
        return '<label>' + esc(l) + inp + '</label>';
      }).join('') + '<p class="err"></p><div class="row"><button value="ok">ثبت</button><button value="" class="sec" formnovalidate>انصراف</button></div></form>';
      document.body.appendChild(d); d.showModal();
      d.querySelector('form').onsubmit = async e => {
        if (e.submitter && !e.submitter.value) return d.remove();
        e.preventDefault(); const f = e.target, out = {};
        try {
          for (const [n, l, t] of fields) { const el = f.elements[n]; let v = t === 'check' ? el.checked : el.value.trim().replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)); if (t === 'date' && v) { v = Jalali.parse(v); if (!v) throw new Error('تاریخ نامعتبر: ' + l); } if ((t === 'number' || t === 'money') && v !== '') v = Number(v.replace(/,/g, '')); out[n] = v === '' ? null : v; }
          await onSubmit(out); d.remove();
        } catch (er) { f.querySelector('.err').textContent = er.message; }
      };
      d.onclose = () => d.remove();
    },
    download(path, name) { api('GET', path).then(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name || 'file'; a.click(); }); },
    async upload(file) { const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(file); }); return (await api('POST', '/files', { name: file.name, mime: file.type, data })).id; },
  };
  function show(id) { $('#login').hidden = id !== 'login'; $('#shell').hidden = id !== 'shell'; }
  $('#lf').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try { const r = await api('POST', '/login', { username: f.username.value, password: f.password.value }); S.csrf = r.csrf; sessionStorage.setItem('csrf', r.csrf); await boot(); }
    catch (er) { $('#lerr').textContent = er.message === 'locked' ? 'حساب موقتاً قفل است' : 'نام کاربری یا رمز نادرست است'; }
  };
  $('#out').onclick = async () => { await api('POST', '/logout', {}); sessionStorage.clear(); show('login'); };
  $('#co').onchange = e => { S.company = e.target.value; localStorage.setItem('company', S.company); boot(); };
  views.inbox = { key: 'inbox', label: 'کارتابل', group: 'کار من', render: async el => { const rows = await api('GET', '/inbox'); el.append(UI.table([['title', 'عنوان'], ['kind', 'نوع'], ['due', 'مهلت', 'date'], ['created', 'تاریخ', 'html', r => UI.jd(new Date(r.created).toISOString())]], rows, r => { const v = r.ref.split(':'); location.hash = '#/' + v[0] + '/' + (v[1] || ''); })); } };
  views.notifications = { key: 'notifications', label: 'اعلان‌ها', group: 'کار من', render: async el => { const rows = await api('GET', '/notifications'); el.append(UI.table([['title', 'عنوان'], ['body', 'شرح'], ['created', 'زمان', 'html', r => UI.jd(new Date(r.created).toISOString())]], rows, r => { if (r.link) location.hash = r.link; })); api('POST', '/notifications/read', {}); } };
  views.password = { key: 'password', label: 'تغییر رمز', group: 'کار من', render: el => { el.innerHTML = '<p>رمز جدید باید دست‌کم ۱۰ نویسه و شامل حرف و عدد باشد.</p>'; UI.form('تغییر رمز', [['old', 'رمز فعلی'], ['new', 'رمز جدید']], async v => { await api('POST', '/password', v); UI.toast('رمز تغییر کرد'); boot(); }); } };
  async function route() {
    const [key, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
    const v = views[S.me.mustChange ? 'password' : key] || views.inbox, m = $('#main');
    m.innerHTML = '<h2>' + esc(v.label) + '</h2>'; const box = document.createElement('div'); m.appendChild(box);
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#/' + v.key));
    try { await v.render(box, rest.map(decodeURIComponent)); } catch (e) { if (e.message !== 'auth') box.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
  }
  async function boot() {
    try { S.me = await api('GET', '/me'); S.csrf = S.me.csrf; } catch { return show('login'); }
    if (!S.company || !S.me.companies.some(c => String(c.id) === S.company)) { S.company = String((S.me.companies[0] || {}).id || ''); localStorage.setItem('company', S.company); S.me = await api('GET', '/me'); }
    $('#co').innerHTML = S.me.companies.map(c => '<option value="' + c.id + '"' + (String(c.id) === S.company ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');
    $('#who').textContent = S.me.username;
    S.mods = await api('GET', '/modules');
    await Promise.all(S.mods.filter(m => m.ui && !document.getElementById('m-' + m.key)).map(m => new Promise(r => { const s = document.createElement('script'); s.id = 'm-' + m.key; s.src = 'modules/' + m.key + '.js'; s.onload = s.onerror = r; document.body.appendChild(s); })));
    const groups = {}; for (const v of Object.values(views)) if (!v.perm || can(v.perm)) (groups[v.group] = groups[v.group] || []).push(v);
    $('#nav').innerHTML = Object.entries(groups).map(([g, vs]) => '<h4>' + esc(g) + '</h4>' + vs.map(v => '<a href="#/' + v.key + '">' + esc(v.label) + '</a>').join('')).join('');
    api('GET', '/inbox').then(r => $('#ic').textContent = r.length ? fa(r.length) : '');
    api('GET', '/notifications').then(r => { const n = r.filter(x => !x.read).length; $('#nc').textContent = n ? fa(n) : ''; });
    show('shell'); route();
  }
  window.addEventListener('hashchange', () => S.me && route());
  boot();
})();
