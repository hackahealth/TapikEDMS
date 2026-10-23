'use strict';
// SPDX-License-Identifier: Apache-2.0
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
process.env.ADMIN_PASSWORD = 'Admin#12345';
const { createApp } = require('../server/main');
const audit = require('../server/audit');

let base, srv, db;
test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'one-'));
  ({ server: srv, db } = createApp({ file: path.join(dir, 't.db'), dataDir: dir }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => srv.close());

function client() {
  let cookie = '', csrf = '';
  return async (m, p, b, extra = {}) => {
    const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-TAPIK': '1', 'X-CSRF': csrf, Cookie: cookie, ...extra }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await r.json(); if (j.csrf) csrf = j.csrf; return { s: r.status, j };
  };
}
const login = async (u, p) => { const c = client(); const r = await c('POST', '/api/login', { username: u, password: p }); return { c, r }; };

test('login, CSRF header and bad credentials', async () => {
  assert.equal((await login('admin', 'wrong')).r.s, 401);
  const raw = await fetch(base + '/api/login', { method: 'POST', body: '{}' });
  assert.equal(raw.status, 403);
  const { c, r } = await login('admin', 'Admin#12345');
  assert.equal(r.s, 200);
  const me = await c('GET', '/api/me');
  assert.equal(me.j.username, 'admin');
  assert.equal(me.j.companies.length, 1);
});

test('lockout after repeated failures', async () => {
  const a = await login('admin', 'Admin#12345'); const c = a.c;
  await c('POST', '/api/people', { name: 'قفل' });
  const p = (await c('GET', '/api/people', null, { 'X-Company': 1 })).j.at(-1).id;
  await c('POST', '/api/users', { personId: p, username: 'locky', password: 'Secret#12345' }, { 'X-Company': 1 });
  for (let i = 0; i < 5; i++) await login('locky', 'nope');
  assert.equal((await login('locky', 'Secret#12345')).r.s, 429);
});

test('multi-company, multi-role person and permission scoping', async () => {
  const { c } = await login('admin', 'Admin#12345'), H = { 'X-Company': 1 };
  const co2 = (await c('POST', '/api/companies', { code: 'TAP', name: 'تاپیک' }, H)).j.id;
  const p = (await c('POST', '/api/people', { name: 'علی' }, H)).j.id;
  await c('POST', '/api/users', { personId: p, username: 'ali', password: 'Secret#12345' }, H);
  const roles = (await c('GET', '/api/roles', null, H)).j, mgr = roles.find(r => r.key === 'manager').id, stf = roles.find(r => r.key === 'staff').id;
  assert.equal((await c('POST', '/api/assignments', { personId: p, companyId: 1, roleId: stf }, H)).s, 200);
  assert.equal((await c('POST', '/api/assignments', { personId: p, companyId: co2, roleId: mgr }, H)).s, 200);
  assert.equal((await c('POST', '/api/assignments', { personId: p, companyId: co2, roleId: mgr }, H)).s, 409);
  const { c: u, r } = await login('ali', 'Secret#12345');
  assert.equal(r.j.mustChange, true);
  assert.equal((await u('GET', '/api/people', null, { 'X-Company': co2 })).s, 403, 'must change password first');
  assert.equal((await u('POST', '/api/password', { old: 'Secret#12345', new: 'short' })).s, 400);
  assert.equal((await u('POST', '/api/password', { old: 'Secret#12345', new: 'Another#12345' })).s, 200);
  assert.equal((await u('GET', '/api/people', null, { 'X-Company': co2 })).s, 200, 'manager in company 2');
  assert.equal((await u('GET', '/api/people', null, { 'X-Company': 1 })).s, 403, 'only staff in company 1');
  assert.equal((await u('POST', '/api/companies', { code: 'X', name: 'x' }, { 'X-Company': co2 })).s, 403);
  assert.equal((await u('GET', '/api/me', null, { 'X-Company': co2 })).j.companies.length, 2);
});

test('org units stay inside their company', async () => {
  const { c } = await login('admin', 'Admin#12345');
  const root = (await c('POST', '/api/units', { name: 'مدیریت' }, { 'X-Company': 1 })).j.id;
  assert.ok(root);
  const co = (await c('POST', '/api/companies', { code: 'Z9', name: 'z' }, { 'X-Company': 1 })).j.id;
  assert.equal((await c('POST', '/api/units', { name: 'x', parentId: root }, { 'X-Company': co })).s, 400);
});

test('audit chain verifies and detects tampering', async () => {
  const { c } = await login('admin', 'Admin#12345');
  assert.equal((await c('GET', '/api/audit/verify', null, { 'X-Company': 1 })).j.ok, true);
  db.prepare("UPDATE audit SET action='x' WHERE seq=1").run();
  assert.equal(audit.verify(db).ok, false);
});
