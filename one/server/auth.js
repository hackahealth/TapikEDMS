'use strict';
// SPDX-License-Identifier: Apache-2.0
const crypto = require('crypto');
const SESSION_MS = 8 * 3600e3, MAX_FAILS = 5, LOCK_MS = 15 * 60e3;
const hashPw = pw => { const s = crypto.randomBytes(16); return 'scrypt$' + s.toString('hex') + '$' + crypto.scryptSync(pw, s, 64).toString('hex'); };
const checkPw = (pw, st) => { const [, s, k] = String(st).split('$'); if (!k) return false; const a = Buffer.from(k, 'hex'), b = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const policyOk = pw => typeof pw === 'string' && pw.length >= 10 && /[a-z]/i.test(pw) && /\d/.test(pw);
function login(db, username, password) {
  const u = db.prepare('SELECT * FROM user WHERE username=? AND active=1').get(String(username || ''));
  if (!u) { checkPw(password || '', 'scrypt$00$00'); return null; }
  if (u.locked_until > Date.now()) return { locked: true };
  if (!checkPw(String(password || ''), u.pass_hash)) {
    const f = u.failed + 1;
    db.prepare('UPDATE user SET failed=?, locked_until=? WHERE id=?').run(f >= MAX_FAILS ? 0 : f, f >= MAX_FAILS ? Date.now() + LOCK_MS : 0, u.id);
    return null;
  }
  db.prepare('UPDATE user SET failed=0, locked_until=0 WHERE id=?').run(u.id);
  const sid = crypto.randomBytes(32).toString('hex'), csrf = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO session(id,user_id,csrf,expires) VALUES(?,?,?,?)').run(crypto.createHash('sha256').update(sid).digest('hex'), u.id, csrf, Date.now() + SESSION_MS);
  return { sid, csrf, user: u };
}
function session(db, sid) {
  if (!sid) return null;
  const s = db.prepare('SELECT s.*, u.username, u.person_id, u.must_change FROM session s JOIN user u ON u.id=s.user_id WHERE s.id=? AND u.active=1').get(crypto.createHash('sha256').update(sid).digest('hex'));
  if (!s || s.expires < Date.now()) return null;
  return s;
}
const logout = (db, sid) => db.prepare('DELETE FROM session WHERE id=?').run(crypto.createHash('sha256').update(sid || '').digest('hex'));
// Permissions of a person inside a company; "*" is everything, "area.*" is a whole area.
function perms(db, personId, companyId) {
  const set = new Set();
  for (const r of db.prepare('SELECT r.perms FROM assignment a JOIN role r ON r.id=a.role_id WHERE a.person_id=? AND a.company_id=?').all(personId, companyId)) JSON.parse(r.perms).forEach(p => set.add(p));
  return set;
}
const can = (set, p) => set.has('*') || set.has(p) || set.has(p.split('.')[0] + '.*');
module.exports = { hashPw, checkPw, policyOk, login, session, logout, perms, can };
