'use strict';
// SPDX-License-Identifier: Apache-2.0
// Module kernel: loads server/modules/*.js and gives each one shared services.
// A module exports { key, name, deps?, perms?: {perm: label}, migrations?: [sql], setup(k) }.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const audit = require('./audit'), Jalali = require('../web/lib/jalali');

const fail = (code, msg) => { throw Object.assign(new Error(msg || 'invalid'), { code }); };
const V = {
  str: (v, max = 200, opt) => { if (opt && (v == null || v === '')) return null; if (typeof v !== 'string' || !v.trim() || v.length > max) fail(400, 'invalid'); return v.trim(); },
  text: (v, max = 20000) => { if (v == null || v === '') return null; if (typeof v !== 'string' || v.length > max) fail(400, 'invalid'); return v; },
  int: (v, opt) => { if (opt && (v == null || v === '')) return null; const n = Number(v); if (!Number.isSafeInteger(n)) fail(400, 'invalid'); return n; },
  money: v => { const n = Number(v); if (!Number.isSafeInteger(n)) fail(400, 'invalid'); return n; }, // integer Rial
  num: (v, opt) => { if (opt && (v == null || v === '')) return null; const n = Number(v); if (!Number.isFinite(n)) fail(400, 'invalid'); return n; },
  date: (v, opt) => { if (opt && (v == null || v === '')) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || isNaN(Date.parse(v))) fail(400, 'invalid'); return v; },
  oneOf: (v, list) => { if (!list.includes(v)) fail(400, 'invalid'); return v; },
  bool: v => v ? 1 : 0,
};

function load(db, route, { dataDir, modulesDir = path.join(__dirname, 'modules') }) {
  const filesRoot = path.join(dataDir || '.', 'files');
  const listeners = {}, mods = [];
  let depth = 0; // savepoints make tx() nestable; fn must be synchronous
  const tx = fn => { const sp = 'sp' + depth++; db.exec('SAVEPOINT ' + sp); try { const r = fn(); db.exec('RELEASE ' + sp); return r; } catch (e) { db.exec('ROLLBACK TO ' + sp); db.exec('RELEASE ' + sp); throw e; } finally { depth--; } };
  const k = {
    db, V, fail, Jalali, tx,
    route: (m, p, perm, fn) => route(m, p, perm, fn),
    audit: (ctx, action, entity, detail) => audit.log(db, ctx && ctx.s ? ctx.s.username : String(ctx || 'system'), action, entity, detail),
    on: (ev, fn) => (listeners[ev] = listeners[ev] || []).push(fn),
    emit: (ev, data) => { for (const fn of listeners[ev] || []) { try { fn(data); } catch (e) { console.error('event', ev, e); } } },
    company: ctx => { const c = Number(ctx.company); if (!c || !db.prepare('SELECT 1 FROM company WHERE id=? AND active=1').get(c)) fail(400, 'company'); return c; },
    now: () => Date.now(),
    today: () => new Date().toISOString().slice(0, 10),
    setting: (companyId, key, def) => { const r = db.prepare('SELECT value FROM setting WHERE company_id=? AND key=?').get(companyId || 0, key); return r ? JSON.parse(r.value) : def; },
    setSetting: (companyId, key, value) => db.prepare('INSERT INTO setting(company_id,key,value) VALUES(?,?,?) ON CONFLICT(company_id,key) DO UPDATE SET value=excluded.value').run(companyId || 0, key, JSON.stringify(value)),
    // Gap-free per-company counter (letters, invoices, vouchers...).
    next: (companyId, key) => tx(() => { db.prepare('INSERT INTO sequence(company_id,key,value) VALUES(?,?,0) ON CONFLICT DO NOTHING').run(companyId, key); db.prepare('UPDATE sequence SET value=value+1 WHERE company_id=? AND key=?').run(companyId, key); return db.prepare('SELECT value FROM sequence WHERE company_id=? AND key=?').get(companyId, key).value; }),
    // Unified inbox (cartable): every module puts work items here.
    inbox: (companyId, personId, kind, ref, title, o = {}) => { const id = Number(db.prepare('INSERT INTO inbox(company_id,person_id,kind,ref,title,due,priority,created,from_person) VALUES(?,?,?,?,?,?,?,?,?)').run(companyId, personId, kind, ref, title, o.due || null, o.priority || 2, Date.now(), o.from || null).lastInsertRowid); k.emit('inbox.created', { id, companyId, personId, kind, ref, title }); return id; },
    closeInbox: (kind, ref, personId) => db.prepare(`UPDATE inbox SET status='done', done=? WHERE kind=? AND ref=? AND status='open'` + (personId ? ' AND person_id=' + Number(personId) : '')).run(Date.now(), kind, ref),
    notify: (companyId, personId, title, o = {}) => { const id = Number(db.prepare('INSERT INTO notification(company_id,person_id,title,body,link,level,created) VALUES(?,?,?,?,?,?,?)').run(companyId || null, personId, title, o.body || null, o.link || null, o.level || 'info', Date.now()).lastInsertRowid); k.emit('notification', { id, companyId, personId, title, ...o }); return id; },
    // Content-addressed file store; files are never overwritten, deletes are soft.
    putFile: (companyId, ownerPersonId, name, buf, mime) => {
      const sha = crypto.createHash('sha256').update(buf).digest('hex'), rel = path.join(String(companyId), sha.slice(0, 2), sha);
      const abs = path.join(filesRoot, rel); if (!fs.existsSync(abs)) { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, buf); }
      return Number(db.prepare('INSERT INTO file(company_id,sha256,name,mime,size,path,owner,created) VALUES(?,?,?,?,?,?,?,?)').run(companyId, sha, String(name).slice(0, 200), mime || null, buf.length, rel, ownerPersonId || null, Date.now()).lastInsertRowid);
    },
    getFile: (companyId, id) => { const f = db.prepare('SELECT * FROM file WHERE id=? AND company_id=? AND deleted IS NULL').get(id, companyId); if (!f) fail(404, 'file'); return { ...f, data: fs.readFileSync(path.join(filesRoot, f.path)) }; },
    personsWithPerm: (companyId, perm) => db.prepare('SELECT DISTINCT a.person_id p, r.perms FROM assignment a JOIN role r ON r.id=a.role_id WHERE a.company_id=?').all(companyId).filter(r => JSON.parse(r.perms).some(x => x === '*' || x === perm || x === perm.split('.')[0] + '.*')).map(r => r.p),
    module: key => mods.find(m => m.key === key),
    // Modules that attach files to their records register a guard: (ctx, file) => true when the caller may read it.
    fileGuards: [],
  };
  const files = fs.existsSync(modulesDir) ? fs.readdirSync(modulesDir).filter(f => f.endsWith('.js')).sort() : [];
  const all = files.map(f => require(path.join(modulesDir, f)));
  const done = new Set(['core']), order = [];
  while (order.length < all.length) {
    const ready = all.filter(m => !done.has(m.key) && (m.deps || []).every(d => done.has(d)));
    if (!ready.length) throw new Error('module deps unresolved: ' + all.filter(m => !done.has(m.key)).map(m => m.key).join(','));
    for (const m of ready) { done.add(m.key); order.push(m); }
  }
  for (const m of order) {
    const v = (db.prepare('SELECT version FROM module_migration WHERE key=?').get(m.key) || { version: 0 }).version;
    for (let i = v; i < (m.migrations || []).length; i++) tx(() => { db.exec(m.migrations[i]); db.prepare('INSERT INTO module_migration(key,version) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET version=excluded.version').run(m.key, i + 1); });
    m.setup && m.setup(k);
    mods.push(m);
  }
  return { k, modules: mods };
}
module.exports = { load, V, fail };
