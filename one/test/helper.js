'use strict';
// SPDX-License-Identifier: Apache-2.0
// Test helper: fresh server on a temp DB, logged-in clients. Usage: const T = await start(); const admin = await T.login();
const os = require('os'), fs = require('fs'), path = require('path');
process.env.ADMIN_PASSWORD = 'Admin#12345';
const { createApp } = require('../server/main');
async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'one-'));
  const app = createApp({ file: path.join(dir, 't.db'), dataDir: dir });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  function client(company = 1) {
    let cookie = '', csrf = '';
    const c = async (m, p, b, extra = {}) => {
      const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-TAPIK': '1', 'X-CSRF': csrf, 'X-Company': String(c.company), Cookie: cookie, ...extra }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const ct = r.headers.get('content-type') || '', j = ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
      if (j && j.csrf) csrf = j.csrf; return { s: r.status, j };
    };
    c.company = company; return c;
  }
  async function login(u = 'admin', p = 'Admin#12345') { const c = client(); const r = await c('POST', '/api/login', { username: u, password: p }); if (r.s !== 200) throw new Error('login ' + r.s); return c; }
  // Creates a person + user with the given role keys in company 1, password already changed.
  async function user(admin, username, roleKeys, perms) {
    const pid = (await admin('POST', '/api/people', { name: username })).j.id;
    await admin('POST', '/api/users', { personId: pid, username, password: 'Start#12345' });
    const roles = (await admin('GET', '/api/roles')).j;
    if (perms) { const rk = 'r_' + username; const id = (await admin('POST', '/api/roles', { key: rk, name: rk, perms })).j.id; await admin('POST', '/api/assignments', { personId: pid, companyId: admin.company, roleId: id }); }
    for (const key of roleKeys || []) await admin('POST', '/api/assignments', { personId: pid, companyId: admin.company, roleId: roles.find(r => r.key === key).id });
    const c = await login(username, 'Start#12345'); await c('POST', '/api/password', { old: 'Start#12345', new: 'Changed#12345' }); c.personId = pid; return c;
  }
  return { app, base, client, login, user, close: () => app.server.close() };
}
module.exports = { start };
