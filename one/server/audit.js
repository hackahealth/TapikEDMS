'use strict';
// SPDX-License-Identifier: Apache-2.0
// Append-only audit log; each row hashes the previous one, so edits or deletions are detectable.
const crypto = require('crypto');
const h = s => crypto.createHash('sha256').update(s).digest('hex');
function log(db, actor, action, entity, detail) {
  const last = db.prepare('SELECT hash FROM audit ORDER BY seq DESC LIMIT 1').get();
  const prev = last ? last.hash : '0'.repeat(64), ts = Date.now(), d = detail == null ? '' : JSON.stringify(detail);
  const hash = h([prev, ts, actor || '', action, entity || '', d].join('|'));
  db.prepare('INSERT INTO audit(ts,actor,action,entity,detail,prev,hash) VALUES(?,?,?,?,?,?,?)').run(ts, actor || null, action, entity || null, d, prev, hash);
}
function verify(db) {
  let prev = '0'.repeat(64);
  for (const r of db.prepare('SELECT * FROM audit ORDER BY seq').all()) {
    if (r.prev !== prev || r.hash !== h([prev, r.ts, r.actor || '', r.action, r.entity || '', r.detail].join('|'))) return { ok: false, seq: r.seq };
    prev = r.hash;
  }
  return { ok: true };
}
module.exports = { log, verify };
