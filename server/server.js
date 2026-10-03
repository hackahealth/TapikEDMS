'use strict';
/* =====================================================================
   TAPIK Online — web server (Node.js ≥ 18, zero dependencies)
   Staff app  : /            (roles admin, staff)
   Portal     : /portal/     (role customer)
   Data       : data/db.json, data/users.json, data/sessions.json
   ===================================================================== */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');
const { sendMail } = require('./mailer');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'app'), PORTAL = path.join(ROOT, 'portal');
const DATA = path.resolve(process.env.TAPIK_DATA || path.join(ROOT, 'data'));
const BACKUPS = path.join(DATA, 'backups');
const F = { db: path.join(DATA, 'db.json'), users: path.join(DATA, 'users.json'), sess: path.join(DATA, 'sessions.json'), cfg: path.join(DATA, 'config.json'), log: path.join(DATA, 'server.log'), mail: path.join(DATA, 'mail.log') };
fs.mkdirSync(BACKUPS, { recursive: true });

const log = m => { const line = new Date().toISOString() + '  ' + m + '\n'; try { fs.appendFileSync(F.log, line); } catch {} if (process.env.TAPIK_VERBOSE) process.stdout.write(line); };
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, o) => { const t = f + '.tmp'; fs.writeFileSync(t, typeof o === 'string' ? o : JSON.stringify(o, null, 1)); fs.renameSync(t, f); };

/* ---------------------------------------------------------------- config */
const CFG = Object.assign({ port: 8765, host: '0.0.0.0', archiveRoot: path.join(ROOT, 'Archive'), sessionDays: 14, maxUploadMB: 200 }, readJson(F.cfg, {}));
if (process.env.PORT) CFG.port = +process.env.PORT;
if (process.env.HOST) CFG.host = process.env.HOST;
if (!fs.existsSync(F.cfg)) writeJson(F.cfg, CFG);
fs.mkdirSync(CFG.archiveRoot, { recursive: true });

/* ---------------------------------------------------------------- shared engine (same JS as the browser) */
const ctx = vm.createContext({
  console, setTimeout, clearTimeout, setInterval, clearInterval, URL,
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return {}; }, body: {} },
  window: { addEventListener() {} }, navigator: {}, location: { hash: '', protocol: 'http:' },
});
for (const f of ['core.js', 'kinds.js', 'qc-data.js', 'dcc.js', 'finance.js', 'contracts.js', 'qc.js', 'tests.js', 'design.js', 'tasks.js']) {
  const p = path.join(APP, 'js', f); if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: f });
}
const E = name => vm.runInContext(name, ctx);
const bindDb = d => { ctx.__db = d; vm.runInContext('db = __db; __db = null;', ctx); };

/* ---------------------------------------------------------------- database */
let DB = null, REV = 0, DBSTR = '';
function loadDb() {
  const raw = readJson(F.db, null);
  DB = E('migrate')(raw); REV = (raw && raw._rev) || 0; DB._rev = REV;
  DB.activity = DB.activity || [];
  bindDb(DB); DBSTR = '';
  if (!raw) saveDb();
}
function saveDb() {
  DB._rev = REV; const body = JSON.stringify(Object.assign({ _rev: REV }, DB));
  if (fs.existsSync(F.db)) {
    const daily = path.join(BACKUPS, 'db_' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '.json');
    if (!fs.existsSync(daily)) fs.copyFileSync(F.db, daily);
    fs.copyFileSync(F.db, path.join(DATA, 'db.prev.json'));
  }
  writeJson(F.db, body); DBSTR = body;
  const old = fs.readdirSync(BACKUPS).filter(f => /^db_\d+\.json$/.test(f)).sort().reverse().slice(120);
  old.forEach(f => fs.unlinkSync(path.join(BACKUPS, f)));
}
function commit() { REV++; saveDb(); }
loadDb();

/* ---------------------------------------------------------------- users & sessions */
let USERS = readJson(F.users, []);
const saveUsers = () => writeJson(F.users, USERS);
const hashPw = (pw, salt = crypto.randomBytes(16).toString('hex')) => ({ salt, hash: crypto.scryptSync(String(pw), salt, 64).toString('hex') });
const checkPw = (pw, p) => { if (!p) return false; const h = crypto.scryptSync(String(pw), p.salt, 64); return crypto.timingSafeEqual(h, Buffer.from(p.hash, 'hex')); };
const genPw = () => crypto.randomBytes(9).toString('base64').replace(/[+/=]/g, '').slice(0, 10) + '!7';
if (!USERS.length) {
  const pw = process.env.ADMIN_PASSWORD || genPw();
  USERS.push({ id: crypto.randomUUID(), username: 'admin', name: 'مدیر سیستم', role: 'admin', email: '', phone: '', active: true, pass: hashPw(pw), mustChange: !process.env.ADMIN_PASSWORD, created: new Date().toISOString() });
  saveUsers();
  if (!process.env.ADMIN_PASSWORD) fs.writeFileSync(path.join(DATA, 'INITIAL-ADMIN-PASSWORD.txt'), `username: admin\npassword: ${pw}\n(delete this file after first login)\n`);
  console.log(`\n  First run — admin user created.\n  username: admin\n  password: ${pw}\n  (also saved in data/INITIAL-ADMIN-PASSWORD.txt)\n`);
}
const SESS = new Map(Object.entries(readJson(F.sess, {})));
let sessTimer = null;
const saveSess = () => { clearTimeout(sessTimer); sessTimer = setTimeout(() => writeJson(F.sess, Object.fromEntries(SESS)), 500); };
const pubUser = u => u && ({ id: u.id, username: u.username, name: u.name, role: u.role, customerId: u.customerId || '', contractIds: u.contractIds || [], perms: u.role === 'customer' ? E('userPerms')(u) : undefined, notify: u.notify !== false, email: u.email || '', phone: u.phone || '', active: u.active !== false, mustChange: !!u.mustChange, lastLogin: u.lastLogin || '', created: u.created || '' });
const permsOf = u => E('userPerms')(u);
const LOGIN_FAILS = new Map();

/* ---------------------------------------------------------------- http helpers */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.zip': 'application/zip', '.dwg': 'application/acad', '.dxf': 'application/dxf', '.ico': 'image/x-icon' };
const mime = f => MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
function send(res, code, body, type = 'application/json; charset=utf-8', headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', ...headers });
  res.end(buf);
}
const json = (res, code, o) => send(res, code, o);
const fail = (res, code, msg) => json(res, code, { error: msg });
function readBody(req, limit = 60 * 1024 * 1024) {
  return new Promise((ok, no) => { const chunks = []; let n = 0; req.on('data', c => { n += c.length; if (n > limit) { no(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); }); req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', no); });
}
const bodyJson = async req => { const b = await readBody(req); try { return JSON.parse(b.toString('utf8') || '{}'); } catch { throw Object.assign(new Error('invalid JSON'), { status: 400 }); } };
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const clientIp = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
const isHttps = req => req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted;
function serveFile(res, full, extra = {}) {
  fs.stat(full, (e, st) => {
    if (e || !st.isFile()) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    res.writeHead(200, { 'Content-Type': mime(full), 'Content-Length': st.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
    fs.createReadStream(full).pipe(res);
  });
}
function staticFrom(dir, rel, res) {
  const full = path.resolve(dir, '.' + path.sep + rel);
  if (!full.startsWith(dir + path.sep) && full !== dir) return send(res, 404, 'Not found', 'text/plain');
  serveFile(res, full);
}
function archivePath(rel) {
  const parts = String(rel || '').split(/[\\/]/).filter(Boolean);
  if (!parts.length || parts.some(p => p === '..' || p === '.' || /[<>:"|?*\x00-\x1f]/.test(p))) throw Object.assign(new Error('invalid path'), { status: 400 });
  const root = path.resolve(CFG.archiveRoot), full = path.resolve(root, ...parts);
  if (!full.startsWith(root + path.sep)) throw Object.assign(new Error('path outside archive'), { status: 400 });
  return full;
}
const sha256File = full => new Promise((ok, no) => { const h = crypto.createHash('sha256'); fs.createReadStream(full).on('data', d => h.update(d)).on('end', () => ok(h.digest('hex').toUpperCase())).on('error', no); });
async function saveUpload(req, rel) {
  const full = archivePath(rel);
  if (fs.existsSync(full)) throw Object.assign(new Error('exists'), { status: 409 });
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const max = CFG.maxUploadMB * 1024 * 1024; let n = 0;
  await new Promise((ok, no) => {
    const ws = fs.createWriteStream(full, { flags: 'wx' });
    req.on('data', c => { n += c.length; if (n > max) { req.destroy(); ws.destroy(); no(Object.assign(new Error('file too large'), { status: 413 })); } });
    req.pipe(ws); ws.on('finish', ok); ws.on('error', no); req.on('error', no);
  }).catch(e => { try { fs.unlinkSync(full); } catch {} throw e; });
  return { size: fs.statSync(full).size, sha256: await sha256File(full) };
}
function uniqueRel(folder, name) {
  const base = E('sanitize')(name); let rel = folder + '/' + base, i = 2;
  while (fs.existsSync(archivePath(rel))) { const dot = base.lastIndexOf('.'); rel = folder + '/' + (dot > 0 ? `${base.slice(0, dot)} (${i})${base.slice(dot)}` : `${base} (${i})`); i++; }
  return rel;
}

/* ---------------------------------------------------------------- portal: visibility & projection */
function userContracts(u) {
  return DB.contracts.filter(c => c.customerId && c.customerId === u.customerId && c.portal !== false && (!(u.contractIds || []).length || u.contractIds.includes(c.id)));
}
function docVisible(d, cids, P) {
  if (!d.links || !cids.has(d.links.contractId)) return false;
  if (E('statusKind')(d.status) === 'void') return false;
  const fk = d.links.formKind;
  if (fk === 'TS' || fk === 'IPC') { if (!d.shared) return false; }
  else if (!(d.shared || fk || d.typ === 'REQ' || d.typ === 'CTR')) return false;
  if (!P) return true;
  if (fk === 'IPC' || d.typ === 'INV' || d.typ === 'PI') return P.fin;
  if (fk === 'REQ' || d.typ === 'REQ') return P.req;
  if (d.typ === 'CTR') return P.contract;
  if (fk) return P.tech;
  return P.docs;
}
const TECH_KEYS = ['visits', 'rfis', 'ncrs', 'checklists', 'itp', 'calib', 'punch', 'monthly', 'tests', 'pmPlan'];
function projectContract(c, P) {
  const x = JSON.parse(JSON.stringify(c)); delete x.audit; delete x.hours;
  (x.obligations || []).forEach(o => delete o.note);
  x.tests = (x.tests || []).filter(t => t.status && t.status !== 'draft');
  x.ipcs = (x.ipcs || []).filter(p => p.status !== 'draft');
  if (!P.tech) { for (const k of TECH_KEYS) x[k] = Array.isArray(x[k]) ? [] : (k === 'calib' ? { docId: '', items: [] } : k === 'punch' ? { docId: '', scope: '', date: '', items: [] } : {}); }
  if (!P.docs && !P.tech) x.mdr = [];
  if (!P.req) x.requests = [];
  if (!P.fin) {
    x.ipcs = []; x.milestones = []; x.commercial = { advancePct: 0, payDays: x.commercial ? x.commercial.payDays : 10 };
    x.design = { pricing: (x.design || {}).pricing, steps: (x.design || {}).steps || [], rates: [], roles: [], cbs: [] };
    (x.mdr || []).forEach(r => { delete r.rate; delete r.weight; delete r.hours; });
    (x.requests || []).forEach(q => { if (q.quote) { delete q.quote.price; } });
  }
  if (!P.contract) { x.obligations = []; x.info = { contact: {}, our: { rep: (x.info.our || {}).rep || '', phone: (x.info.our || {}).phone || '' }, contractor: { reps: [] }, startDate: x.info.startDate, endDate: x.info.endDate, durationMonths: x.info.durationMonths }; if (!P.fin) x.commercial = {}; }
  x.perms = P;
  return x;
}
function buildView(u) {
  const ctrs = userContracts(u), cids = new Set(ctrs.map(c => c.id)), P = permsOf(u);
  const strip = o => { const x = JSON.parse(JSON.stringify(o)); delete x.audit; return x; };
  const docs = DB.docs.filter(d => docVisible(d, cids, P)).map(d => { const x = strip(d); delete x.remarks; return x; });
  const prjs = new Set(ctrs.map(c => c.prj));
  const cust = DB.customers.find(c => c.id === u.customerId);
  const s = JSON.parse(JSON.stringify(DB.settings)); delete s.lanAccess;
  return {
    _rev: REV, version: DB.version, meta: {}, settings: s,
    projects: DB.projects.filter(p => prjs.has(p.code)), types: DB.types, statuses: DB.statuses,
    docs, customers: cust ? [strip(cust)] : [],
    invoices: P.fin ? DB.invoices.filter(v => v.customerId === u.customerId && v.status !== 'cancelled').map(strip) : [],
    receipts: P.fin ? DB.receipts.filter(r => r.customerId === u.customerId).map(strip) : [],
    contracts: ctrs.map(c => projectContract(c, P)),
    activity: (DB.activity || []).filter(a => cids.has(a.contractId) && (!a.perm || P[a.perm])).slice(-150),
    tasks: P.req ? visibleTasks(u).map(strip) : [],
    portal: { user: pubUser(u), perms: P, customerName: cust ? cust.name : '', people: USERS.filter(x => x.active !== false && (x.role !== 'customer' || x.customerId === u.customerId)).map(x => ({ id: x.id, name: x.name, role: x.role === 'customer' ? 'customer' : 'staff', customerId: x.customerId || '', contractIds: x.contractIds || [] })) },
  };
}
const companyUserIds = u => new Set(USERS.filter(x => x.role === 'customer' && x.customerId === u.customerId).map(x => x.id));
function visibleTasks(u) {
  const cids = new Set(userContracts(u).map(c => c.id)), mine = companyUserIds(u);
  return (DB.tasks || []).filter(t => (t.contractId ? cids.has(t.contractId) : true) && (t.contractId || mine.has(t.assignee) || mine.has(t.createdBy)) && (t.shared || mine.has(t.assignee) || mine.has(t.createdBy)));
}
function customerFileAllowed(u, rel) {
  const cids = new Set(userContracts(u).map(c => c.id)), P = permsOf(u);
  for (const d of DB.docs) if (docVisible(d, cids, P)) for (const r of d.revisions) { if (r.files.some(f => f.path === rel)) return true; if (r.review && (r.review.files || []).some(f => f.path === rel)) return true; }
  if (P.req) for (const c of userContracts(u)) for (const q of c.requests || []) for (const m of q.thread || []) if ((m.files || []).some(f => f.path === rel)) return true;
  if (P.fin) for (const r of DB.receipts) if (r.customerId === u.customerId && (r.files || []).some(f => f.path === rel)) return true;
  if (P.req) for (const t of visibleTasks(u)) for (const x of t.thread || []) if ((x.files || []).some(f => f.path === rel)) return true;
  return false;
}
const ACT_PERM = { task: 'req', rfi: 'tech', ncr: 'tech', visit: 'tech', cl: 'tech', monthly: 'tech', punch: 'tech', calib: 'tech', test: 'tech', review: 'docs', req: 'req', drq: 'req', ipc: 'fin' };
function activity(u, c, type, text, ref = {}) {
  DB.activity = DB.activity || [];
  const a = { id: crypto.randomUUID(), t: new Date().toISOString(), user: u.name || u.username, username: u.username, role: u.role, customerId: u.customerId || '', contractId: c ? c.id : '', contractNo: c ? c.no : '', type, perm: ACT_PERM[type] || '', text, ref };
  DB.activity.push(a);
  if (DB.activity.length > 3000) DB.activity = DB.activity.slice(-3000);
  if (u.role === 'customer') mailStaff(`${c ? c.no + ' – ' : ''}${text}`.slice(0, 140), `${u.name} (${(DB.customers.find(x => x.id === u.customerId) || {}).name || ''}) در پورتال:\n\n${text}\n\nقرارداد: ${c ? c.no + ' – ' + c.title : ''}${CFG.publicUrl ? `\n${CFG.publicUrl.replace(/\/$/, '')}/#ctr/${c ? c.id : ''}/${ref.tab || ''}` : ''}`);
}
/* move staged portal uploads into their final folder and return file objects */
function adoptFiles(u, c, files, destFolder) {
  const stage = stagingFolder(c);
  return (files || []).filter(f => f && typeof f.path === 'string' && f.path.startsWith(stage + '/')).map(f => {
    const src = archivePath(f.path); if (!fs.existsSync(src)) return null;
    const rel = uniqueRel(destFolder, f.name.replace(/^\d{13}_/, ''));
    const dst = archivePath(rel); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.renameSync(src, dst);
    return { name: path.basename(rel), orig: f.orig || f.name, path: rel, size: f.size, sha256: f.sha256, added: new Date().toISOString(), by: u.name || u.username, byCustomer: true };
  }).filter(Boolean);
}
const stagingFolder = c => `${E('sanitize')(c.prj)}/_Portal/${E('sanitize')(c.no || c.id)}`;
const today = () => E('todayIso')();
const need = (cond, msg) => { if (!cond) throw Object.assign(new Error(msg), { status: 400 }); };

/* customer actions — every handler receives (user, contract, payload) */
const ACTIONS = {
  'rfi.create'(u, c, p) {
    need(E('kindOf')(c).qc, 'این نوع قرارداد RFI ندارد');
    need(p.activity, 'فعالیت را وارد کنید');
    const r = { id: E('uid')(), rfiNo: p.rfiNo || '', reqDate: today(), propDate: p.propDate || '', propTime: p.propTime || '', itp: p.itp || '', type: ['H', 'W', 'R', 'REL'].includes(p.itype) ? p.itype : 'W', relNcr: p.relNcr || '', activity: p.activity, location: p.location || '',
      refDocs: p.refDocs || '', att: p.att || {}, attOther: p.attOther || '', callout: !!p.callout, visitId: '', result: {}, source: 'portal', by: u.name, created: new Date().toISOString() };
    const d = E('qcDoc')(c, 'F01', r.reqDate, `${r.callout ? 'درخواست بازدید خارج از نوبت' : 'RFI'} – ${r.activity}${r.location ? ' – ' + r.location : ''}`, r.id, { status: 'Received' });
    d.theirRef = r.rfiNo; d.shared = true; r.docId = d.id; r.serial = d.docNo;
    E('curRev')(d).files.push(...adoptFiles(u, c, p.files, E('docFolder')(d) + '/Customer'));
    c.rfis.push(r);
    activity(u, c, 'rfi', `${r.callout ? 'درخواست بازدید خارج از نوبت' : 'درخواست بازرسی'} ${r.serial}: ${r.activity}`, { tab: 'rfi', id: r.id });
    return { id: r.id, serial: r.serial };
  },
  'rfi.cancel'(u, c, p) {
    const r = c.rfis.find(x => x.id === p.id); need(r && r.source === 'portal', 'RFI یافت نشد'); need(!(r.result && r.result.outcome), 'RFI بازرسی شده و قابل لغو نیست');
    r.cancelled = true; const d = E('docById')(r.docId); if (d) { d.status = 'Void'; E('audit')(d, 'لغو توسط پیمانکار', u.name); }
    activity(u, c, 'rfi', `لغو درخواست ${r.serial}`, { tab: 'rfi', id: r.id });
  },
  'ncr.respond'(u, c, p) {
    const n = c.ncrs.find(x => x.id === p.id); need(n, 'NCR یافت نشد'); need(E('ncrOpen')(n), 'NCR بسته شده است');
    need(p.action, 'شرح اقدام اصلاحی را وارد کنید');
    n.contractor = { rootCause: p.rootCause || '', actionType: p.actionType || '', action: p.action, doneDate: p.doneDate || '', by: u.name, at: new Date().toISOString() };
    const d = E('docById')(n.docId); if (d) { E('audit')(d, 'پاسخ پیمانکار (پورتال)', u.name); E('curRev')(d).files.push(...adoptFiles(u, c, p.files, E('docFolder')(d) + '/Customer')); }
    activity(u, c, 'ncr', `پاسخ به NCR ${n.serial}: ${p.action.slice(0, 80)}`, { tab: 'ncr', id: n.id });
  },
  'visit.confirm'(u, c, p) {
    const v = c.visits.find(x => x.id === p.id); need(v, 'بازدید یافت نشد');
    v.confirm = { agree: p.agree !== false, name: p.name || u.name, comment: p.comment || '', by: u.username, at: new Date().toISOString() };
    activity(u, c, 'visit', `${v.confirm.agree ? 'تأیید' : 'اعتراض به'} صورت‌جلسه بازدید ${E('jStr')(v.date)}${p.comment ? ': ' + p.comment : ''}`, { tab: 'visits', id: v.id });
  },
  'form.ack'(u, c, p) {
    const map = { cl: () => c.checklists.find(x => x.id === p.id), monthly: () => c.monthly.find(x => x.id === p.id), punch: () => c.punch, calib: () => c.calib };
    need(map[p.kind], 'نوع فرم نامعتبر'); const x = map[p.kind](); need(x, 'فرم یافت نشد');
    x.confirm = { agree: p.agree !== false, name: p.name || u.name, comment: p.comment || '', by: u.username, at: new Date().toISOString() };
    activity(u, c, p.kind, `${x.confirm.agree ? 'تأیید' : 'اعتراض'} ${x.serial || ({ monthly: 'گزارش ماهانه', punch: 'پانچ‌لیست', calib: 'فهرست کالیبراسیون' }[p.kind]) || ''}${p.comment ? ': ' + p.comment : ''}`, { tab: p.kind === 'cl' ? 'cl' : p.kind, id: p.id });
  },
  'punch.update'(u, c, p) {
    const it = c.punch.items.find(x => x.id === p.id); need(it, 'مورد یافت نشد'); need(!it.verified, 'این مورد تأیید نهایی شده است');
    it.closed = p.closed || today(); it.contractorNote = p.note || ''; it.closedBy = u.name;
    activity(u, c, 'punch', `اعلام رفع مورد پانچ‌لیست: ${it.desc}`, { tab: 'punch' });
  },
  'calib.save'(u, c, p) {
    need(Array.isArray(p.items), 'اطلاعات نامعتبر');
    const old = Object.fromEntries(c.calib.items.map(x => [x.id, x]));
    c.calib.items = p.items.filter(x => x && (x.tool || x.serialNo)).map(x => {
      const o = old[x.id]; const keep = o && o.approved && o.serialNo === x.serialNo && o.cert === x.cert && o.validTo === x.validTo;
      return { id: x.id || E('uid')(), tool: String(x.tool || ''), maker: String(x.maker || ''), serialNo: String(x.serialNo || ''), range: String(x.range || ''), cert: String(x.cert || ''), validTo: String(x.validTo || ''), approved: !!keep };
    });
    activity(u, c, 'calib', 'به‌روزرسانی فهرست ابزار کالیبره (F08)', { tab: 'calib' });
  },
  'doc.review'(u, c, p) {
    const d = E('docById')(p.docId); need(d && docVisible(d, new Set([c.id]), permsOf(u)), 'سند یافت نشد');
    const i = d.revisions.findIndex(r => r.rev === p.rev); need(i >= 0, 'ویرایش یافت نشد');
    const codes = DB.settings.reviewCodes; need(codes.some(x => x.code === p.code), 'کد بررسی نامعتبر');
    const r = d.revisions[i];
    const files = adoptFiles(u, c, p.files, E('docFolder')(d) + (r.rev !== '' ? '/R' + r.rev : '') + '/Review');
    r.review = { code: p.code, date: today(), ref: p.ref || '', note: p.note || '', files: [...((r.review && r.review.files) || []), ...files], by: u.name, byCustomer: true, at: new Date().toISOString() };
    if (i === d.revisions.length - 1) { const st = (codes.find(x => x.code === p.code) || {}).status; if (st) d.status = st; }
    E('audit')(d, 'نتیجه بررسی مشتری (پورتال)', `${E('revLabel')(r.rev)} → ${p.code}`); d.updated = new Date().toISOString();
    activity(u, c, 'review', `کد ${p.code} برای ${d.docNo} ${E('revLabel')(r.rev)}${p.note ? ': ' + p.note.slice(0, 80) : ''}`, { tab: 'docs', docId: d.id });
  },
  'req.create'(u, c, p) {
    need(p.title, 'عنوان درخواست را وارد کنید');
    const q = { id: E('uid')(), rtype: p.rtype || 'درخواست', title: p.title, desc: p.desc || '', priority: p.priority || 'normal', wanted: p.wanted || '', location: p.location || '', status: 'open', source: 'portal', by: u.name, created: new Date().toISOString(), thread: [] };
    if (p.drq && typeof p.drq === 'object') { const D = p.drq; q.rtype = E('DRQ'); q.drq = { docTitle: String(D.docTitle || p.title).slice(0, 300), docType: String(D.docType || 'DWG').slice(0, 10), disc: String(D.disc || '').slice(0, 10), refs: String(D.refs || '').slice(0, 1000), cbs: String(D.cbs || '').slice(0, 30), sheets: +D.sheets || 1 };
      q.offers = []; if (+D.price || +D.hours) q.offers.push({ by: 'client', name: u.name, price: Math.max(0, +D.price || 0), hours: Math.max(0, +D.hours || 0), qty: +D.sheets || 1, due: String(p.wanted || ''), note: 'پیشنهاد اولیه کارفرما', at: new Date().toISOString() }); }
    const d = E('createDoc')({ prj: c.prj, typ: 'REQ', date: today(), title: `${q.rtype} – ${q.title}`, party: E('ctrName')(c), status: 'Received', disc: '', links: { contractId: c.id, formKind: 'REQ', formTab: 'req', formId: q.id } });
    d.shared = true; q.docId = d.id; q.serial = d.docNo;
    const files = adoptFiles(u, c, p.files, E('docFolder')(d) + '/Customer');
    if (files.length || q.desc) q.thread.push({ t: q.created, by: u.name, customer: true, text: q.desc, files });
    E('curRev')(d).files.push(...files);
    (c.requests = c.requests || []).push(q);
    activity(u, c, 'req', `درخواست جدید ${q.serial}: ${q.rtype} – ${q.title}`, { tab: 'req', id: q.id });
    return { id: q.id, serial: q.serial };
  },
  'req.comment'(u, c, p) {
    const q = (c.requests || []).find(x => x.id === p.id); need(q, 'درخواست یافت نشد'); need(p.text || (p.files || []).length, 'متن پیام خالی است');
    const d = E('docById')(q.docId);
    const files = d ? adoptFiles(u, c, p.files, E('docFolder')(d) + '/Customer') : [];
    q.thread.push({ t: new Date().toISOString(), by: u.name, customer: true, text: p.text || '', files });
    if (d) E('curRev')(d).files.push(...files);
    if (q.status === 'answered') q.status = 'open';
    activity(u, c, 'req', `پیام در ${q.serial}: ${(p.text || '').slice(0, 80)}`, { tab: 'req', id: q.id });
  },
  'drq.decide'(u, c, p) {
    const q = (c.requests || []).find(x => x.id === p.id); need(q && q.quote && q.quote.status === 'pending', 'پیشنهادی برای پاسخ وجود ندارد');
    if (p.counter) {
      const o = { by: 'client', name: u.name, price: Math.max(0, +p.counter.price || 0), hours: Math.max(0, +p.counter.hours || 0), qty: q.quote.qty || 1, due: String(p.counter.due || q.quote.due || ''), note: String(p.counter.note || '').slice(0, 500), at: new Date().toISOString() };
      need(o.price || o.hours, 'مبلغ یا ساعت پیشنهادی را وارد کنید');
      (q.offers = q.offers || []).push(o); q.quote.status = 'countered'; q.status = 'open';
      q.thread.push({ t: o.at, by: u.name, customer: true, text: `پیشنهاد متقابل: ${o.price ? o.price.toLocaleString('en') + ' ریال' : ''}${o.hours ? ' · ' + o.hours + ' نفر-ساعت' : ''}${o.note ? ' — ' + o.note : ''}`, files: [] });
      activity(u, c, 'drq', `پیشنهاد متقابل برای ${q.serial}: ${o.price ? o.price.toLocaleString('en') + ' ریال' : o.hours + ' ساعت'}`, { tab: 'req', id: q.id });
      return;
    }
    const ok = p.accept !== false;
    q.quote.status = ok ? 'accepted' : 'rejected'; q.quote.decision = { agree: ok, name: p.name || u.name, comment: String(p.comment || ''), by: u.username, at: new Date().toISOString() };
    q.thread.push({ t: new Date().toISOString(), by: u.name, customer: true, text: `${ok ? '✔ پذیرش' : '✘ عدم پذیرش'} پیشنهاد${p.comment ? ': ' + p.comment : ''}`, files: [] });
    if (ok) { E('drqToMdr')(c, q); q.status = 'progress'; } else q.status = 'open';
    activity(u, c, 'drq', `${ok ? 'پذیرش' : 'رد'} پیشنهاد تهیه سند ${q.serial}${p.comment ? ': ' + p.comment : ''}`, { tab: 'req', id: q.id });
  },
  'test.sign'(u, c, p) {
    const x = (c.tests || []).find(y => y.id === p.id); need(x && x.status === 'issued', 'تست‌شیت برای تأیید ارسال نشده است');
    const ok = p.agree !== false; need(ok || p.comment, 'برای اعتراض، توضیح لازم است');
    x.client = { agree: ok, name: String(p.name || u.name).slice(0, 100), comment: String(p.comment || '').slice(0, 2000), by: u.username, at: new Date().toISOString() };
    x.status = ok ? 'signed' : 'objected';
    const d = E('docById')(x.docId); if (d) { d.status = ok ? 'Approved' : 'Revise & Resubmit'; E('audit')(d, ok ? 'تأیید مشتری (پورتال)' : 'اعتراض مشتری (پورتال)', u.name); }
    activity(u, c, 'test', `${ok ? 'تأیید' : 'اعتراض به'} تست‌شیت ${x.serial}${p.comment ? ': ' + p.comment : ''}`, { tab: 'tests', id: x.id });
  },
  'ipc.decide'(u, c, p) {
    const x = (c.ipcs || []).find(y => y.id === p.id); need(x && x.status === 'submitted', 'صورت وضعیت در انتظار تأیید نیست');
    const ok = p.agree !== false; need(ok || p.comment, 'برای رد، توضیح لازم است');
    x.cust = { agree: ok, name: String(p.name || u.name).slice(0, 100), comment: String(p.comment || '').slice(0, 2000), by: u.username, at: new Date().toISOString() };
    x.status = ok ? 'approved' : 'rejected';
    const d = E('docById')(x.docId); if (d) { d.status = ok ? 'Approved' : 'Rejected'; E('audit')(d, ok ? 'تأیید صورت وضعیت (پورتال)' : 'رد صورت وضعیت (پورتال)', u.name); }
    if (!ok) (c.hours || []).forEach(h => { if (h.ipcId === x.id) delete h.ipcId; });
    activity(u, c, 'ipc', `${ok ? 'تأیید' : 'رد'} صورت وضعیت شماره ${x.seq} (${x.serial})${p.comment ? ': ' + p.comment : ''}`, { tab: 'ipc', id: x.id });
  },
  'task.create'(u, c, p) {
    need(p.title, 'عنوان را وارد کنید'); DB.tasks = DB.tasks || [];
    const people = new Set(USERS.filter(x => x.active !== false && (x.role !== 'customer' || x.customerId === u.customerId)).map(x => x.id));
    const n = Math.max(0, ...DB.tasks.map(t => +String(t.no || '').replace(/\D/g, '') || 0)) + 1, now = new Date().toISOString();
    const to = people.has(p.assignee) ? p.assignee : '';
    const t = { id: E('uid')(), no: 'TSK-' + String(n).padStart(4, '0'), title: String(p.title).slice(0, 300), desc: String(p.desc || '').slice(0, 5000), type: String(p.ttype || 'task'), contractId: c.id, priority: p.priority || 'normal', status: 'todo', due: String(p.due || ''),
      assignee: to, assigneeName: to ? (USERS.find(x => x.id === to) || {}).name : '', shared: true, thread: [], history: [{ at: now, by: u.name, action: 'ایجاد توسط مشتری', detail: to ? 'ارجاع به ' + (USERS.find(x => x.id === to) || {}).name : 'به تاپیک' }], result: '', createdBy: u.id, createdByName: u.name, side: 'client', created: now, updated: now };
    const files = adoptFiles(u, c, p.files, `_Tasks/${t.no}`); if (files.length || t.desc) t.thread.push({ id: E('uid')(), at: now, by: u.name, byId: u.id, customer: true, text: t.desc, files });
    DB.tasks.push(t);
    activity(u, c, 'task', `وظیفه جدید ${t.no}: ${t.title}${to ? ' → ' + t.assigneeName : ''}`, { tab: 'tasks', taskId: t.id });
    if (to) mailUser(to, `ارجاع: ${t.no} ${t.title}`, `${u.name} (مشتری) این مورد را به شما ارجاع داد:\n\n${t.title}\n${t.desc}`, c);
    return { id: t.id, no: t.no };
  },
  'task.update'(u, c, p) {
    const t = visibleTasks(u).find(x => x.id === p.id); need(t && t.contractId === c.id, 'وظیفه یافت نشد');
    const now = new Date().toISOString(), people = new Set(USERS.filter(x => x.active !== false && (x.role !== 'customer' || x.customerId === u.customerId)).map(x => x.id)); t.history = t.history || [];
    if (p.assignee !== undefined && p.assignee !== (t.assignee || '')) { need(p.assignee === '' || people.has(p.assignee), 'مسئول نامعتبر'); const nm = id => id ? (USERS.find(x => x.id === id) || {}).name : 'تاپیک'; t.history.push({ at: now, by: u.name, action: 'ارجاع', detail: `${nm(t.assignee)} → ${nm(p.assignee)}${p.note ? ' — ' + p.note : ''}` }); t.assignee = p.assignee; t.assigneeName = p.assignee ? nm(p.assignee) : ''; if (p.assignee) mailUser(p.assignee, `ارجاع: ${t.no} ${t.title}`, `${u.name} این مورد را به شما ارجاع داد.${p.note ? '\n' + p.note : ''}`, c); }
    if (p.status && p.status !== t.status) { need(['todo', 'doing', 'review', 'done', 'cancelled'].includes(p.status), 'وضعیت نامعتبر'); t.history.push({ at: now, by: u.name, action: 'وضعیت', detail: `${t.status} → ${p.status}` }); t.status = p.status; }
    if (p.result !== undefined) t.result = String(p.result).slice(0, 5000);
    if (p.note) t.thread.push({ id: E('uid')(), at: now, by: u.name, byId: u.id, customer: true, text: String(p.note).slice(0, 5000), files: [] });
    t.updated = now; activity(u, c, 'task', `به‌روزرسانی ${t.no}: ${t.title}${p.status ? ' (' + p.status + ')' : ''}`, { tab: 'tasks', taskId: t.id });
  },
  'task.comment'(u, c, p) {
    const t = visibleTasks(u).find(x => x.id === p.id); need(t && t.contractId === c.id, 'وظیفه یافت نشد'); need(p.text || (p.files || []).length, 'متن خالی است');
    const files = adoptFiles(u, c, p.files, `_Tasks/${t.no}`); t.thread.push({ id: E('uid')(), at: new Date().toISOString(), by: u.name, byId: u.id, customer: true, text: String(p.text || '').slice(0, 5000), files }); t.updated = new Date().toISOString();
    activity(u, c, 'task', `پیام در ${t.no}: ${String(p.text || '').slice(0, 80)}`, { tab: 'tasks', taskId: t.id });
    if (t.assignee && t.assignee !== u.id) mailUser(t.assignee, `پیام جدید: ${t.no} ${t.title}`, `${u.name}: ${p.text || ''}`, c);
  },
  'req.cancel'(u, c, p) {
    const q = (c.requests || []).find(x => x.id === p.id); need(q && q.source === 'portal', 'درخواست یافت نشد'); need(['open', 'answered'].includes(q.status), 'قابل لغو نیست');
    q.status = 'cancelled'; activity(u, c, 'req', `لغو درخواست ${q.serial}`, { tab: 'req', id: q.id });
  },
};

const ACTION_PERMS = { 'rfi.create': ['tech'], 'rfi.cancel': ['tech'], 'ncr.respond': ['tech'], 'visit.confirm': ['tech', 'approve'], 'form.ack': ['tech', 'approve'], 'punch.update': ['tech'], 'calib.save': ['tech'],
  'doc.review': ['docs', 'approve'], 'req.create': ['req'], 'req.comment': ['req'], 'req.cancel': ['req'], 'drq.decide': ['req', 'approve'], 'task.create': ['req'], 'task.update': ['req'], 'task.comment': ['req'], 'test.sign': ['tech', 'approve'], 'ipc.decide': ['fin', 'approve'] };

/* ---------------------------------------------------------------- text extraction (contract analyzer) */
function unzipEntry(buf, want) {
  const zlib = require('zlib'); let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('فایل zip/docx معتبر نیست');
  let p = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8');
    if (name === want) { const ln = buf.readUInt16LE(lo + 26), lx = buf.readUInt16LE(lo + 28), data = buf.slice(lo + 30 + ln + lx, lo + 30 + ln + lx + csize); return method === 0 ? data : zlib.inflateRawSync(data); }
    p += 46 + nl + xl + cl;
  }
  return null;
}
function docxText(buf) {
  const x = unzipEntry(buf, 'word/document.xml'); if (!x) throw new Error('word/document.xml یافت نشد');
  return x.toString('utf8').replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<w:br[^>]*>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n');
}
function extractText(buf, name) {
  const ext = path.extname(name || '').toLowerCase();
  if (ext === '.docx') return docxText(buf);
  if (ext === '.txt') return buf.toString('utf8');
  if (ext === '.pdf') {
    const tmp = path.join(require('os').tmpdir(), 'tapik_' + crypto.randomBytes(6).toString('hex') + '.pdf'); fs.writeFileSync(tmp, buf);
    try { return require('child_process').execFileSync('pdftotext', ['-enc', 'UTF-8', tmp, '-'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8'); }
    catch { throw new Error('استخراج متن PDF ممکن نشد (برنامه pdftotext روی سرور نصب نیست یا PDF اسکن‌شده است)؛ فایل Word قرارداد را بدهید'); }
    finally { try { fs.unlinkSync(tmp); } catch {} }
  }
  throw new Error('فقط docx، pdf یا txt');
}

/* ---------------------------------------------------------------- e-mail (SMTP) */
let mailChain = Promise.resolve();
const mailLog = m => { try { fs.appendFileSync(F.mail, new Date().toISOString() + '  ' + m + '\n'); } catch {} };
const smtpOn = () => !!(CFG.smtp && CFG.smtp.enabled && CFG.smtp.host);
function queueMail(to, subject, text) {
  to = [...new Set((to || []).map(x => String(x || '').trim()).filter(x => /.+@.+\..+/.test(x)))]; if (!to.length || !smtpOn()) return;
  const co = (DB.settings.company || {}), sig = `\n\n—\n${co.nameFa || 'TAPIK'}${CFG.publicUrl ? '\n' + CFG.publicUrl : ''}\n(این پیام به‌صورت خودکار از سامانه TAPIK Online ارسال شده است)`;
  mailChain = mailChain.then(() => sendMail(CFG.smtp, { to, subject: `[${co.short || 'TAPIK'}] ${subject}`, text: text + sig }))
    .then(() => mailLog(`sent  ${to.join(',')}  ${subject}`), e => mailLog(`FAIL  ${to.join(',')}  ${subject}  ${e.message}`));
}
function staffRecipients() {
  const n = CFG.notify || {}; const list = String(n.staffEmails || '').split(/[,;\s]+/);
  if (n.allStaff !== false) USERS.filter(u => u.active !== false && u.role !== 'customer' && u.notify !== false && u.email).forEach(u => list.push(u.email));
  return list;
}
function mailStaff(subject, text) { if ((CFG.notify || {}).toStaff === false) return; queueMail(staffRecipients(), subject, text); }
function customerRecipients(c, perm) {
  return USERS.filter(u => u.role === 'customer' && u.active !== false && u.notify !== false && u.email && u.customerId === c.customerId && c.portal !== false && (!(u.contractIds || []).length || u.contractIds.includes(c.id)) && (!perm || permsOf(u)[perm])).map(u => u.email);
}
function mailUser(userId, subject, text, c) {
  const x = USERS.find(y => y.id === userId); if (!x || x.active === false || x.notify === false || !x.email) return;
  const url = (CFG.publicUrl || '').replace(/\/$/, ''); queueMail([x.email], subject, `${text}${c ? '\n\nقرارداد: ' + c.no + ' – ' + c.title : ''}${url ? '\n' + url + (x.role === 'customer' ? '/portal/#tasks' : '/#tasks') : ''}`);
}
function mailCustomer(c, perm, subject, text) {
  if ((CFG.notify || {}).toCustomers === false) return;
  queueMail(customerRecipients(c, perm), subject, `${text}\n\nقرارداد: ${c.no} – ${c.title}${CFG.publicUrl ? `\nورود به پورتال: ${CFG.publicUrl.replace(/\/$/, '')}/portal/#c/${c.id}` : ''}`);
}

/* ---------------------------------------------------------------- router */
async function handle(req, res) {
  const url = new URL(req.url, 'http://x'); const p = decodeURIComponent(url.pathname); const q = url.searchParams; const m = req.method;
  const ck = cookies(req); let sess = ck.tapik_sid && SESS.get(ck.tapik_sid);
  if (sess && sess.exp < Date.now()) { SESS.delete(ck.tapik_sid); saveSess(); sess = null; }
  const user = sess ? USERS.find(u => u.id === sess.uid && u.active !== false) : null;
  if (user && sess.exp - Date.now() < (CFG.sessionDays - 1) * 864e5) { sess.exp = Date.now() + CFG.sessionDays * 864e5; saveSess(); }
  const staff = user && (user.role === 'admin' || user.role === 'staff'), admin = user && user.role === 'admin', customer = user && user.role === 'customer';
  if (m !== 'GET' && m !== 'HEAD' && req.headers['x-tapik'] !== '1') return fail(res, 403, 'forbidden');

  /* ---- public */
  if (p === '/login' || p === '/login.html') return staticFrom(PORTAL, 'login.html', res);
  if (p === '/favicon.ico') return send(res, 204, '');
  if (p === '/api/ping') return send(res, 200, 'TAPIK-ONLINE', 'text/plain');
  if (p === '/api/login' && m === 'POST') {
    const ip = clientIp(req), fl = LOGIN_FAILS.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - fl.t > 15 * 60e3) { fl.n = 0; fl.t = Date.now(); }
    if (fl.n >= 10) return fail(res, 429, 'تلاش ناموفق زیاد؛ ۱۵ دقیقه بعد دوباره امتحان کنید');
    const b = await bodyJson(req); const u = USERS.find(x => x.username.toLowerCase() === String(b.username || '').trim().toLowerCase() && x.active !== false);
    if (!u || !checkPw(b.password || '', u.pass)) { fl.n++; LOGIN_FAILS.set(ip, fl); log(`login failed ${b.username} ${ip}`); return fail(res, 401, 'نام کاربری یا رمز عبور اشتباه است'); }
    LOGIN_FAILS.delete(ip);
    const tok = crypto.randomBytes(32).toString('hex'); SESS.set(tok, { uid: u.id, exp: Date.now() + CFG.sessionDays * 864e5, ip }); saveSess();
    u.lastLogin = new Date().toISOString(); saveUsers(); log(`login ${u.username} ${ip}`);
    const cookie = `tapik_sid=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${CFG.sessionDays * 86400}${isHttps(req) ? '; Secure' : ''}`;
    return send(res, 200, { ok: true, role: u.role, mustChange: !!u.mustChange, next: u.role === 'customer' ? '/portal/' : '/' }, 'application/json; charset=utf-8', { 'Set-Cookie': cookie });
  }
  if (p === '/api/logout' && m === 'POST') { if (ck.tapik_sid) { SESS.delete(ck.tapik_sid); saveSess(); } return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': 'tapik_sid=; Path=/; HttpOnly; Max-Age=0' }); }

  /* ---- entry pages */
  if (!user) {
    if (p.startsWith('/api/') || p.startsWith('/files/')) return fail(res, 401, 'unauthorized');
    res.writeHead(302, { Location: '/login' }); return res.end();
  }
  if (p === '/api/me') return json(res, 200, pubUser(user));
  if (p === '/api/password' && m === 'POST') {
    const b = await bodyJson(req);
    if (!checkPw(b.old || '', user.pass)) return fail(res, 400, 'رمز فعلی اشتباه است');
    if (String(b.new || '').length < 8) return fail(res, 400, 'رمز جدید حداقل ۸ کاراکتر');
    user.pass = hashPw(b.new); user.mustChange = false; saveUsers();
    for (const [k, s] of SESS) if (s.uid === user.id && k !== ck.tapik_sid) SESS.delete(k); saveSess();
    return json(res, 200, { ok: true });
  }
  if (m === 'GET' && p.startsWith('/js/')) return staticFrom(path.join(APP, 'js'), p.slice(4), res);
  if (m === 'GET' && (p === '/' || p === '/index.html')) {
    if (customer) { res.writeHead(302, { Location: '/portal/' }); return res.end(); }
    return staticFrom(APP, 'index.html', res);
  }
  if (m === 'GET' && p.startsWith('/portal')) {
    if (!customer) { res.writeHead(302, { Location: '/' }); return res.end(); }
    const rel = p.replace(/^\/portal\/?/, '') || 'index.html';
    return staticFrom(PORTAL, rel, res);
  }

  /* ---- files (staff: all; customer: only files of visible documents) */
  if (m === 'GET' && p.startsWith('/files/')) {
    const rel = p.slice(7).split('/').filter(Boolean).join('/');
    const full = archivePath(rel);
    if (!staff && !(customer && customerFileAllowed(user, rel))) return fail(res, 403, 'forbidden');
    const name = path.basename(full);
    return serveFile(res, full, { 'Content-Disposition': `${q.get('dl') === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}` });
  }

  /* ---- customer portal API */
  if (p.startsWith('/api/portal/')) {
    if (!customer) return fail(res, 403, 'forbidden');
    if (p === '/api/portal/rev') return json(res, 200, { rev: REV });
    if (p === '/api/portal/data') return json(res, 200, buildView(user));
    if (p === '/api/portal/upload' && m === 'POST') {
      const c = userContracts(user).find(x => x.id === q.get('contractId')); if (!c) return fail(res, 403, 'forbidden');
      const name = E('sanitize')(q.get('name') || 'file'), rel = uniqueRel(stagingFolder(c), Date.now() + '_' + name);
      const r = await saveUpload(req, rel);
      return json(res, 200, { name, orig: q.get('name') || name, path: rel, size: r.size, sha256: r.sha256 });
    }
    if (p === '/api/portal/action' && m === 'POST') {
      const b = await bodyJson(req); const c = userContracts(user).find(x => x.id === b.contractId);
      if (!c) return fail(res, 403, 'قرارداد در دسترس نیست'); const fn = ACTIONS[b.type]; if (!fn) return fail(res, 400, 'unknown action');
      const P = permsOf(user), miss = (ACTION_PERMS[b.type] || []).filter(k => !P[k]);
      if (miss.length) return fail(res, 403, 'شما مجوز این کار را ندارید (' + miss.map(k => E('PORTAL_PERMS')[k]).join('، ') + ')');
      bindDb(DB); const out = fn(user, c, b) || {}; c.updated = new Date().toISOString(); commit();
      log(`portal ${user.username} ${b.type} ${c.no}`);
      return json(res, 200, { ok: true, ...out, rev: REV });
    }
    return fail(res, 404, 'not found');
  }

  /* ---- staff API */
  if (!staff) return fail(res, 403, 'forbidden');
  if (p === '/api/rev') return json(res, 200, { rev: REV });
  if (p === '/api/db') {
    if (m === 'GET') return send(res, 200, DBSTR || (DBSTR = JSON.stringify(Object.assign({ _rev: REV }, DB))));
    if (m === 'POST') {
      const base = req.headers['x-base-rev'];
      if (base !== undefined && +base !== REV) return json(res, 409, { error: 'conflict', rev: REV });
      const d = await bodyJson(req); if (!d || !Array.isArray(d.docs) || !d.settings) return fail(res, 400, 'invalid data');
      DB = d; DB.activity = DB.activity || []; DB.tasks = DB.tasks || []; bindDb(DB); try { E('applyKindSettings')(DB.settings); } catch {} commit();
      return json(res, 200, { ok: true, rev: REV });
    }
  }
  if (p === '/api/config') {
    if (m === 'POST') {
      if (!admin) return fail(res, 403, 'فقط مدیر');
      const b = await bodyJson(req);
      if (b.archiveRoot) { if (!path.isAbsolute(b.archiveRoot)) return fail(res, 400, 'مسیر باید کامل باشد'); fs.mkdirSync(b.archiveRoot, { recursive: true }); CFG.archiveRoot = b.archiveRoot; }
      if (b.publicUrl !== undefined) CFG.publicUrl = String(b.publicUrl);
      writeJson(F.cfg, CFG);
    }
    return json(res, 200, { archiveRoot: CFG.archiveRoot, dataDir: DATA, port: CFG.port, publicUrl: CFG.publicUrl || '', canOpen: canOpen(req), online: true, smtp: smtpOn(), user: pubUser(user) });
  }
  if (p === '/api/people') return json(res, 200, USERS.filter(x => x.active !== false).map(x => ({ id: x.id, name: x.name, role: x.role, customerId: x.customerId || '', contractIds: x.contractIds || [], email: x.email || '' })));
  if (p === '/api/notify-user' && m === 'POST') { const b = await bodyJson(req); mailUser(b.userId, String(b.subject || '').slice(0, 200), String(b.text || '').slice(0, 5000), DB.contracts.find(x => x.id === b.contractId)); return json(res, 200, { ok: true }); }
  if (p === '/api/extract' && m === 'POST') {
    let buf, name;
    if (q.get('path')) { const full = archivePath(q.get('path')); if (!fs.existsSync(full)) return fail(res, 404, 'فایل یافت نشد'); buf = fs.readFileSync(full); name = full; }
    else { buf = await readBody(req, 50 * 1024 * 1024); name = q.get('name') || 'file.docx'; }
    return json(res, 200, { text: extractText(buf, name) });
  }
  if (p === '/api/notify' && m === 'POST') {
    const b = await bodyJson(req); const c = DB.contracts.find(x => x.id === b.contractId); if (!c) return fail(res, 404, 'قرارداد یافت نشد');
    const to = customerRecipients(c, b.perm || ''); if (smtpOn() && to.length) mailCustomer(c, b.perm || '', String(b.subject || '').slice(0, 200), String(b.text || '').slice(0, 5000));
    return json(res, 200, { ok: true, queued: smtpOn() ? to.length : 0 });
  }
  if (p === '/api/smtp' || p === '/api/smtp/test') {
    if (!admin) return fail(res, 403, 'فقط مدیر سیستم');
    const pub = () => ({ smtp: Object.assign({ enabled: false, host: '', port: 587, secure: false, user: '', from: '', fromName: '', allowSelfSigned: false }, CFG.smtp || {}, { pass: undefined, hasPass: !!(CFG.smtp && CFG.smtp.pass) }), notify: Object.assign({ toStaff: true, allStaff: true, staffEmails: '', toCustomers: true }, CFG.notify || {}),
      log: (() => { try { return fs.readFileSync(F.mail, 'utf8').trim().split('\n').slice(-30).reverse(); } catch { return []; } })() });
    if (m === 'GET') return json(res, 200, pub());
    const b = await bodyJson(req);
    if (p === '/api/smtp/test') {
      const cfg = Object.assign({}, CFG.smtp || {}, b.smtp || {}); if (b.smtp && !b.smtp.pass) cfg.pass = (CFG.smtp || {}).pass;
      try { await sendMail(cfg, { to: b.to || user.email, subject: 'TAPIK Online – ایمیل آزمایشی', text: 'تنظیمات SMTP سامانه TAPIK Online صحیح است. ✓\n' + new Date().toISOString() }); mailLog('test  ' + (b.to || user.email) + '  ok'); return json(res, 200, { ok: true }); }
      catch (e) { mailLog('test  ' + (b.to || user.email) + '  FAIL ' + e.message); return fail(res, 400, 'ارسال ناموفق: ' + e.message); }
    }
    if (b.smtp) { const old = CFG.smtp || {}; CFG.smtp = { enabled: !!b.smtp.enabled, host: String(b.smtp.host || '').trim(), port: +b.smtp.port || 587, secure: !!b.smtp.secure, user: String(b.smtp.user || '').trim(), pass: b.smtp.pass ? String(b.smtp.pass) : (b.smtp.clearPass ? '' : old.pass || ''), from: String(b.smtp.from || '').trim(), fromName: String(b.smtp.fromName || ''), allowSelfSigned: !!b.smtp.allowSelfSigned }; }
    if (b.notify) CFG.notify = { toStaff: b.notify.toStaff !== false, allStaff: b.notify.allStaff !== false, staffEmails: String(b.notify.staffEmails || ''), toCustomers: b.notify.toCustomers !== false };
    writeJson(F.cfg, CFG); log(`smtp settings saved by ${user.username}`);
    return json(res, 200, { ok: true, ...pub() });
  }
  if (p === '/api/upload' && m === 'POST') {
    const rel = q.get('path'); archivePath(rel);
    if (fs.existsSync(archivePath(rel))) return fail(res, 409, 'exists');
    const r = await saveUpload(req, rel); return json(res, 200, { ok: true, ...r });
  }
  if (p === '/api/hash') { const full = archivePath(q.get('path')); if (!fs.existsSync(full)) return json(res, 200, { exists: false }); return json(res, 200, { exists: true, size: fs.statSync(full).size, sha256: await sha256File(full) }); }
  if (p === '/api/exists') return json(res, 200, { exists: fs.existsSync(archivePath(q.get('path'))) });
  if (p === '/api/trash' && m === 'POST') {
    const full = archivePath(q.get('path'));
    if (fs.existsSync(full)) { const t = path.join(CFG.archiveRoot, '_Trash'); fs.mkdirSync(t, { recursive: true }); fs.renameSync(full, path.join(t, new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '_' + path.basename(full))); }
    return json(res, 200, { ok: true });
  }
  if (p === '/api/open' && m === 'POST') {
    if (!canOpen(req)) return fail(res, 400, 'باز کردن مستقیم فقط روی سیستم سرور ویندوزی امکان‌پذیر است؛ از «دانلود» استفاده کنید');
    const mode = q.get('mode'); const full = mode === 'root' ? CFG.archiveRoot : archivePath(q.get('path'));
    const { spawn } = require('child_process');
    if (mode === 'file') spawn('cmd', ['/c', 'start', '', full], { detached: true, stdio: 'ignore' });
    else if (mode === 'select') spawn('explorer.exe', ['/select,' + full], { detached: true, stdio: 'ignore' });
    else { fs.mkdirSync(full, { recursive: true }); spawn('explorer.exe', [full], { detached: true, stdio: 'ignore' }); }
    return json(res, 200, { ok: true });
  }
  if (p === '/api/users') {
    if (!admin) return fail(res, 403, 'فقط مدیر سیستم');
    if (m === 'GET') return json(res, 200, USERS.map(pubUser));
    const b = await bodyJson(req); let u = b.id && USERS.find(x => x.id === b.id), temp = null;
    const uname = String(b.username || '').trim().toLowerCase();
    if (!u) {
      if (!/^[a-z0-9._@-]{3,40}$/.test(uname)) return fail(res, 400, 'نام کاربری: حروف انگلیسی، عدد و . _ - @ (۳ تا ۴۰)');
      if (USERS.some(x => x.username.toLowerCase() === uname)) return fail(res, 400, 'نام کاربری تکراری است');
      u = { id: crypto.randomUUID(), username: uname, created: new Date().toISOString() }; temp = b.password || genPw(); u.pass = hashPw(temp); u.mustChange = !b.password; USERS.push(u);
    }
    if (!['admin', 'staff', 'customer'].includes(b.role)) return fail(res, 400, 'نقش نامعتبر');
    if (b.role === 'customer' && !DB.customers.some(c => c.id === b.customerId)) return fail(res, 400, 'مشتری را انتخاب کنید');
    if (u.id === user.id && (b.role !== 'admin' || b.active === false)) return fail(res, 400, 'نمی‌توانید نقش یا وضعیت خودتان را تغییر دهید');
    Object.assign(u, { name: String(b.name || uname), role: b.role, customerId: b.role === 'customer' ? b.customerId : '', contractIds: b.role === 'customer' ? (b.contractIds || []) : [], email: String(b.email || '').trim(), phone: String(b.phone || ''), active: b.active !== false, notify: b.notify !== false });
    if (b.role === 'customer' && b.perms && typeof b.perms === 'object') u.perms = Object.fromEntries(Object.keys(E('PORTAL_PERMS')).map(k => [k, !!b.perms[k]]));
    if (b.resetPassword) { temp = genPw(); u.pass = hashPw(temp); u.mustChange = true; for (const [k, s] of SESS) if (s.uid === u.id) SESS.delete(k); saveSess(); }
    if (u.active === false) { for (const [k, s] of SESS) if (s.uid === u.id) SESS.delete(k); saveSess(); }
    saveUsers(); log(`user ${u.username} saved by ${user.username}`);
    let mailed = false;
    if (temp && b.sendMail && u.email && smtpOn()) {
      const url = (CFG.publicUrl || '').replace(/\/$/, ''); mailed = true;
      queueMail([u.email], 'اطلاعات ورود به سامانه', `${u.name} گرامی،\n\nحساب کاربری شما در سامانه ${(DB.settings.company || {}).nameFa || 'TAPIK'} ایجاد شد.\n\nآدرس: ${url ? url + '/login' : '(آدرس سامانه)'}\nنام کاربری: ${u.username}\nرمز موقت: ${temp}\n\nدر اولین ورود رمز عبور را تغییر دهید.`);
    }
    return json(res, 200, { ok: true, user: pubUser(u), tempPassword: temp, mailed });
  }
  return fail(res, 404, 'not found');
}
function canOpen(req) { const ip = req.socket.remoteAddress || ''; return process.platform === 'win32' && !req.headers['x-forwarded-for'] && (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'); }

const server = http.createServer((req, res) => {
  handle(req, res).catch(e => { if (!e.status || e.status >= 500) log('ERROR ' + req.method + ' ' + req.url + ' ' + (e.stack || e)); if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : 'server error'); else res.end(); });
});
server.requestTimeout = 0;
server.listen(CFG.port, CFG.host, () => { log(`TAPIK Online listening on ${CFG.host}:${CFG.port}`); console.log(`TAPIK Online: http://localhost:${CFG.port}/`); });
