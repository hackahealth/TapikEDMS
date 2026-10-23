'use strict';
// SPDX-License-Identifier: Apache-2.0
const test = require('node:test'), assert = require('node:assert'), { start } = require('./helper');
let T; test.before(async () => { T = await start(); }); test.after(() => T.close());

test('meeting, resolution to inbox, owner closes it', async () => {
  const admin = await T.login(), owner = await T.user(admin, 'owner', ['staff']);
  const m = (await admin('POST', '/api/a4/meetings', { title: 'جلسه هیئت‌مدیره', date: '2026-10-25', attendees: [owner.personId] })).j;
  assert.equal(m.no, 1);
  assert.equal((await owner('GET', '/api/notifications')).j.length, 1);
  const r = (await admin('POST', '/api/a4/meetings/' + m.id + '/resolutions', { text: 'تهیه بودجه', owner: owner.personId, due: '2026-11-01' })).j;
  const inbox = (await owner('GET', '/api/inbox')).j;
  assert.equal(inbox.length, 1); assert.equal(inbox[0].ref, 'a4:' + m.id + ':' + r.id);
  assert.equal((await owner('GET', '/api/a4/meetings')).s, 403, 'staff cannot list meetings');
  assert.equal((await owner('POST', '/api/a4/resolutions/' + r.id + '/close', { result: 'انجام شد' })).s, 200);
  assert.equal((await owner('GET', '/api/inbox')).j.length, 0);
  assert.equal((await admin('GET', '/api/a4/meetings/' + m.id)).j.resolutions[0].status, 'done');
});
