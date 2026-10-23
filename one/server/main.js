'use strict';
// SPDX-License-Identifier: Apache-2.0
// TAPIK One core server: identity, companies, people, roles, audit. Node built-ins only.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { open } = require('./db'), A = require('./auth'), audit = require('./audit'), kernel = require('./kernel');
const WEB = path.join(__dirname, '..', 'web'), MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };

const ROLES = [['admin', 'مدیر سامانه', ['*']], ['manager', 'مدیر', ['org.read', 'people.read', 'audit.read']], ['staff', 'کارمند', ['org.read']]];

function bootstrap(db, dataDir) {
  if (db.prepare('SELECT COUNT(*) n FROM role').get().n) return null;
  for (const [k, n, p] of ROLES) db.prepare('INSERT INTO role(key,name,perms) VALUES(?,?,?)').run(k, n, JSON.stringify(p));
  const co = db.prepare('INSERT INTO company(code,name) VALUES(?,?)').run('HOLD', 'هلدینگ').lastInsertRowid;
  const pe = db.prepare('INSERT INTO person(name) VALUES(?)').run('مدیر سامانه').lastInsertRowid;
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url') + '1a';
  db.prepare('INSERT INTO user(person_id,username,pass_hash,must_change) VALUES(?,?,?,?)').run(pe, 'admin', A.hashPw(pw), process.env.ADMIN_PASSWORD ? 0 : 1);
  db.prepare('INSERT INTO assignment(person_id,company_id,role_id) VALUES(?,?,(SELECT id FROM role WHERE key=?))').run(pe, co, 'admin');
  audit.log(db, 'system', 'bootstrap', 'company:' + co);
  if (!process.env.ADMIN_PASSWORD && dataDir) fs.writeFileSync(path.join(dataDir, 'INITIAL-ADMIN-PASSWORD.txt'), pw + '\n', { mode: 0o600 });
  return pw;
}

const cookie = (req, n) => (/(?:^|; )tapik_one=([^;]+)/.exec(req.headers.cookie || '') || [])[1];
const body = req => new Promise((res, rej) => { let b = ''; req.on('data', c => { b += c; if (b.length > 40e6) { rej(Object.assign(new Error('big'), { code: 413 })); req.destroy(); } }); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch (e) { rej(Object.assign(e, { code: 400 })); } }); });
const str = (v, max = 200) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw Object.assign(new Error('invalid'), { code: 400 }); return v.trim(); };

function createApp({ file, dataDir, modulesDir }) {
  const db = open(file);
  bootstrap(db, dataDir);
  const R = []; const route = (m, p, perm, fn) => R.push({ m, p, perm, fn, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$') });
  const co = ctx => { const c = Number(ctx.company); if (!c || !db.prepare('SELECT 1 FROM company WHERE id=? AND active=1').get(c)) throw Object.assign(new Error('company'), { code: 400 }); return c; };

  route('GET', '/api/me', null, ctx => {
    const cos = db.prepare('SELECT DISTINCT c.id,c.code,c.name FROM assignment a JOIN company c ON c.id=a.company_id WHERE a.person_id=? AND c.active=1').all(ctx.s.person_id);
    return { csrf: ctx.s.csrf, username: ctx.s.username, personId: ctx.s.person_id, mustChange: !!ctx.s.must_change, companies: cos, perms: ctx.company ? [...A.perms(db, ctx.s.person_id, Number(ctx.company))] : [] };
  });
  route('POST', '/api/password', null, ctx => {
    const u = db.prepare('SELECT * FROM user WHERE id=?').get(ctx.s.user_id);
    if (!A.checkPw(String(ctx.b.old || ''), u.pass_hash) || !A.policyOk(ctx.b.new)) throw Object.assign(new Error('password'), { code: 400 });
    db.prepare('UPDATE user SET pass_hash=?, must_change=0 WHERE id=?').run(A.hashPw(ctx.b.new), u.id);
    db.prepare('DELETE FROM session WHERE user_id=? AND id<>?').run(u.id, crypto.createHash('sha256').update(ctx.sid).digest('hex'));
    audit.log(db, u.username, 'password.change', 'user:' + u.id);
    return { ok: true };
  });
  route('GET', '/api/companies', 'org.read', () => db.prepare('SELECT * FROM company ORDER BY id').all());
  route('POST', '/api/companies', 'org.write', ctx => { const r = db.prepare('INSERT INTO company(code,name) VALUES(?,?)').run(str(ctx.b.code, 20), str(ctx.b.name)); db.prepare("INSERT INTO assignment(person_id,company_id,role_id) VALUES(?,?,(SELECT id FROM role WHERE key='admin'))").run(ctx.s.person_id, r.lastInsertRowid); audit.log(db, ctx.s.username, 'company.create', 'company:' + r.lastInsertRowid, ctx.b); return { id: Number(r.lastInsertRowid) }; });
  route('GET', '/api/units', 'org.read', ctx => db.prepare('SELECT * FROM org_unit WHERE company_id=? ORDER BY id').all(co(ctx)));
  route('POST', '/api/units', 'org.write', ctx => {
    const c = co(ctx), p = ctx.b.parentId == null ? null : Number(ctx.b.parentId);
    if (p && !db.prepare('SELECT 1 FROM org_unit WHERE id=? AND company_id=?').get(p, c)) throw Object.assign(new Error('parent'), { code: 400 });
    const r = db.prepare('INSERT INTO org_unit(company_id,parent_id,name) VALUES(?,?,?)').run(c, p, str(ctx.b.name)); audit.log(db, ctx.s.username, 'unit.create', 'unit:' + r.lastInsertRowid, ctx.b); return { id: Number(r.lastInsertRowid) };
  });
  route('GET', '/api/people', 'people.read', () => db.prepare('SELECT id,name,email,mobile,active FROM person ORDER BY id').all());
  route('POST', '/api/people', 'people.write', ctx => { const r = db.prepare('INSERT INTO person(name,email,mobile) VALUES(?,?,?)').run(str(ctx.b.name), ctx.b.email ? str(ctx.b.email) : null, ctx.b.mobile ? str(ctx.b.mobile, 20) : null); audit.log(db, ctx.s.username, 'person.create', 'person:' + r.lastInsertRowid); return { id: Number(r.lastInsertRowid) }; });
  route('POST', '/api/users', 'people.write', ctx => {
    if (!A.policyOk(ctx.b.password)) throw Object.assign(new Error('password'), { code: 400 });
    const r = db.prepare('INSERT INTO user(person_id,username,pass_hash,must_change) VALUES(?,?,?,1)').run(Number(ctx.b.personId), str(ctx.b.username, 60), A.hashPw(ctx.b.password)); audit.log(db, ctx.s.username, 'user.create', 'user:' + r.lastInsertRowid); return { id: Number(r.lastInsertRowid) };
  });
  route('GET', '/api/roles', 'org.read', () => db.prepare('SELECT * FROM role ORDER BY id').all().map(r => ({ ...r, perms: JSON.parse(r.perms) })));
  route('POST', '/api/roles', 'roles.write', ctx => {
    if (!Array.isArray(ctx.b.perms) || ctx.b.perms.some(p => typeof p !== 'string' || !/^(\*|[a-z]+\.(\*|[a-z]+))$/.test(p))) throw Object.assign(new Error('perms'), { code: 400 });
    const r = db.prepare('INSERT INTO role(key,name,perms) VALUES(?,?,?)').run(str(ctx.b.key, 40), str(ctx.b.name), JSON.stringify(ctx.b.perms)); audit.log(db, ctx.s.username, 'role.create', 'role:' + r.lastInsertRowid, ctx.b); return { id: Number(r.lastInsertRowid) };
  });
  // One person may hold several roles in several companies.
  route('POST', '/api/assignments', 'roles.write', ctx => {
    const r = db.prepare('INSERT INTO assignment(person_id,company_id,role_id,unit_id) VALUES(?,?,?,?)').run(Number(ctx.b.personId), co({ company: ctx.b.companyId }), Number(ctx.b.roleId), ctx.b.unitId == null ? null : Number(ctx.b.unitId)); audit.log(db, ctx.s.username, 'assignment.create', 'assignment:' + r.lastInsertRowid, ctx.b); return { id: Number(r.lastInsertRowid) };
  });
  route('GET', '/api/audit', 'audit.read', () => db.prepare('SELECT seq,ts,actor,action,entity,detail FROM audit ORDER BY seq DESC LIMIT 500').all());
  route('GET', '/api/audit/verify', 'audit.read', () => audit.verify(db));
  route('GET', '/api/inbox', null, ctx => db.prepare("SELECT * FROM inbox WHERE person_id=? AND status=? AND (? IS NULL OR company_id=?) ORDER BY priority, COALESCE(due,'9999'), id DESC LIMIT 500").all(ctx.s.person_id, ctx.query.status || 'open', ctx.company ? Number(ctx.company) : null, ctx.company ? Number(ctx.company) : null));
  route('GET', '/api/notifications', null, ctx => db.prepare('SELECT * FROM notification WHERE person_id=? ORDER BY id DESC LIMIT 200').all(ctx.s.person_id));
  route('POST', '/api/notifications/read', null, ctx => db.prepare('UPDATE notification SET read=? WHERE person_id=? AND read IS NULL').run(Date.now(), ctx.s.person_id) && { ok: true });
  const { k, modules } = kernel.load(db, route, { dataDir: dataDir || path.dirname(file), modulesDir });
  route('GET', '/api/modules', null, () => modules.map(m => ({ key: m.key, name: m.name, perms: m.perms || {}, ui: fs.existsSync(path.join(WEB, 'modules', m.key + '.js')) })));
  route('GET', '/api/files/:id', null, ctx => { const f = k.getFile(k.company(ctx), Number(ctx.params.id)); if (f.owner !== ctx.s.person_id && !A.can(A.perms(db, ctx.s.person_id, f.company_id), 'files.read') && !k.fileGuards.some(g => g(ctx, f))) kernel.fail(403, 'forbidden'); return { $file: f }; });
  route('POST', '/api/files', null, ctx => ({ id: k.putFile(k.company(ctx), ctx.s.person_id, kernel.V.str(ctx.b.name), Buffer.from(String(ctx.b.data || ''), 'base64'), ctx.b.mime) }));

  const send = (res, code, obj, hdr = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...hdr }); res.end(JSON.stringify(obj)); };
  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x'), m = req.method;
      if (!url.pathname.startsWith('/api/')) {
        const f = path.normalize(path.join(WEB, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
        if (!f.startsWith(WEB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'", 'X-Frame-Options': 'DENY' }); return fs.createReadStream(f).pipe(res);
      }
      if (m !== 'GET' && req.headers['x-tapik'] !== '1') return send(res, 403, { error: 'csrf' });
      if (m === 'POST' && url.pathname === '/api/login') {
        const b = await body(req), r = A.login(db, b.username, b.password);
        if (!r || r.locked) { audit.log(db, String(b.username || '').slice(0, 60), r ? 'login.locked' : 'login.fail'); return send(res, r ? 429 : 401, { error: r ? 'locked' : 'bad_credentials' }); }
        audit.log(db, r.user.username, 'login');
        return send(res, 200, { ok: true, mustChange: !!r.user.must_change, csrf: r.csrf }, { 'Set-Cookie': `tapik_one=${r.sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800` + (process.env.TAPIK_SECURE ? '; Secure' : '') });
      }
      const sid = cookie(req), s = A.session(db, sid);
      if (!s) return send(res, 401, { error: 'auth' });
      if (m === 'POST' && url.pathname === '/api/logout') { A.logout(db, sid); return send(res, 200, { ok: true }, { 'Set-Cookie': 'tapik_one=; Max-Age=0; Path=/' }); }
      if (m !== 'GET' && req.headers['x-csrf'] !== s.csrf) return send(res, 403, { error: 'csrf' });
      let rt, mm; for (const x of R) if (x.m === m && (mm = x.re.exec(url.pathname))) { rt = x; break; }
      if (!rt) return send(res, 404, { error: 'not_found' });
      const ctx = { s, sid, b: m === 'GET' ? {} : await body(req), company: req.headers['x-company'] || url.searchParams.get('company') || null, params: mm.groups || {}, query: Object.fromEntries(url.searchParams) };
      if (s.must_change && url.pathname !== '/api/password' && url.pathname !== '/api/me') return send(res, 403, { error: 'must_change_password' });
      if (rt.perm) {
        // org/people/role reads and writes are checked in the active company; company creation needs the right in any company.
        const cid = ctx.company ? Number(ctx.company) : null;
        const ok = cid ? A.can(A.perms(db, s.person_id, cid), rt.perm) : db.prepare('SELECT DISTINCT company_id c FROM assignment WHERE person_id=?').all(s.person_id).some(x => A.can(A.perms(db, s.person_id, x.c), rt.perm));
        if (!ok) return send(res, 403, { error: 'forbidden' });
      }
      const out = await rt.fn(ctx);
      if (out && out.$file) { const f = out.$file; res.writeHead(200, { 'Content-Type': f.mime || 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(f.name), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }); return res.end(f.data); }
      if (out && out.$raw) { res.writeHead(200, { 'Content-Type': out.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(out.name ? { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(out.name) } : {}) }); return res.end(out.$raw); }
      send(res, 200, out === undefined ? { ok: true } : out);
    } catch (e) {
      const code = [400, 403, 404, 409, 413, 422].includes(e.code) ? e.code : /UNIQUE|FOREIGN KEY|constraint/i.test(e.message) ? 409 : 500;
      if (code === 500) console.error(e);
      send(res, code, { error: code === 500 ? 'server' : e.message });
    }
  };
  return { db, k, modules, server: http.createServer(handler) };
}

if (require.main === module) {
  const dataDir = process.env.TAPIK_DATA || path.join(__dirname, '..', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const { server } = createApp({ file: path.join(dataDir, 'one.db'), dataDir });
  const port = Number(process.env.PORT || 8770);
  server.listen(port, process.env.HOST || '127.0.0.1', () => console.log('TAPIK One on :' + port));
}
module.exports = { createApp };
