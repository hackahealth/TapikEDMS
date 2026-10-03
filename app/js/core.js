'use strict';
/* =====================================================================
   TAPIK DCC — core: utilities, Jalali calendar, money, server I/O,
   data model + migration, numbering, UI helpers, router, printing
   ===================================================================== */

/* ---------------------------------------------------------------- utils */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n, w = 2) => String(n).padStart(w, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const faDigits = s => String(s ?? '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const toFaDigits = s => String(s ?? '').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const nowIso = () => new Date().toISOString();
const clone = o => JSON.parse(JSON.stringify(o));
function todayIso() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function fmtSize(b) { if (b == null) return ''; if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(0) + ' KB'; return (b / 1048576).toFixed(1) + ' MB'; }
function toast(msg, kind = '') { const t = document.createElement('div'); t.className = 't ' + kind; t.textContent = msg; $('#toast').appendChild(t); setTimeout(() => t.remove(), kind === 'err' ? 6500 : 2800); }
function lsGet(k, d) { try { const v = localStorage.getItem('tapik2.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem('tapik2.' + k, JSON.stringify(v)); } catch {} }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
const sum = (arr, f = x => x) => arr.reduce((s, x) => s + (+f(x) || 0), 0);
function download(name, content, type) { const b = new Blob([content], { type }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function copyText(t, silent) {
  const done = () => { if (!silent) toast('کپی شد: ' + t); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(done, () => {});
  else { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch {} ta.remove(); }
}
function sanitize(name) { return String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 150) || 'file'; }

/* ---------------------------------------------------------------- Jalali (jalaali algorithm) */
const _div = (a, b) => ~~(a / b), _mod = (a, b) => a - ~~(a / b) * b;
const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
function jalCal(jy) {
  let gy = jy + 621, leapJ = -14, jp = BREAKS[0], jm, jump = 0, leap, leapG, march, n, i;
  for (i = 1; i < BREAKS.length; i++) { jm = BREAKS[i]; jump = jm - jp; if (jy < jm) break; leapJ = leapJ + _div(jump, 33) * 8 + _div(_mod(jump, 33), 4); jp = jm; }
  n = jy - jp;
  leapJ = leapJ + _div(n, 33) * 8 + _div(_mod(n, 33) + 3, 4);
  if (_mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  leapG = _div(gy, 4) - _div((_div(gy, 100) + 1) * 3, 4) - 150;
  march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + _div(jump + 4, 33) * 33;
  leap = _mod(_mod(n + 1, 33) - 1, 4); if (leap === -1) leap = 4;
  return { leap, gy, march };
}
function g2d(gy, gm, gd) { let d = _div((gy + _div(gm - 8, 6) + 100100) * 1461, 4) + _div(153 * _mod(gm + 9, 12) + 2, 5) + gd - 34840408; return d - _div(_div(gy + 100100 + _div(gm - 8, 6), 100) * 3, 4) + 752; }
function d2g(jdn) { let j = 4 * jdn + 139361631; j = j + _div(_div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908; const i = _div(_mod(j, 1461), 4) * 5 + 308; const gd = _div(_mod(i, 153), 5) + 1; const gm = _mod(_div(i, 153), 12) + 1; const gy = _div(j, 1461) - 100100 + _div(8 - gm, 6); return { gy, gm, gd }; }
function j2d(jy, jm, jd) { const r = jalCal(jy); return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - _div(jm, 7) * (jm - 7) + jd - 1; }
function d2j(jdn) {
  const gy = d2g(jdn).gy; let jy = gy - 621; const r = jalCal(jy); const jdn1f = g2d(gy, 3, r.march); let jd, jm, k = jdn - jdn1f;
  if (k >= 0) { if (k <= 185) { jm = 1 + _div(k, 31); jd = _mod(k, 31) + 1; return { jy, jm, jd }; } else k -= 186; }
  else { jy -= 1; k += 179; if (r.leap === 1) k += 1; }
  jm = 7 + _div(k, 30); jd = _mod(k, 30) + 1; return { jy, jm, jd };
}
const jMonthLen = (jy, jm) => jm <= 6 ? 31 : jm <= 11 ? 30 : (jalCal(jy).leap === 0 ? 30 : 29);
function isoParts(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; }
const isoToJdn = iso => { const p = isoParts(iso); return p ? g2d(p.y, p.m, p.d) : null; };
const jdnToIso = n => { const g = d2g(n); return `${g.gy}-${pad(g.gm)}-${pad(g.gd)}`; };
function isoToJ(iso) { const n = isoToJdn(iso); return n == null ? null : d2j(n); }
function jStr(iso) { const j = isoToJ(iso); return j ? `${j.jy}/${pad(j.jm)}/${pad(j.jd)}` : ''; }
function jToIso(str) {
  const m = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/.exec(faDigits(String(str || '').trim()));
  if (!m) return null; const jy = +m[1], jm = +m[2], jd = +m[3];
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > jMonthLen(jy, jm)) return null;
  return jdnToIso(j2d(jy, jm, jd));
}
const JMONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
function addDays(iso, n) { const d = isoToJdn(iso); return d == null ? '' : jdnToIso(d + n); }
function weekday(iso) { const d = isoToJdn(iso); return d == null ? -1 : (d + 1) % 7; } // 0=Sunday … 5=Friday, 6=Saturday
/* working days: Saturday–Wednesday (Thursday and Friday off) */
function addWorkdays(iso, n) { let d = isoToJdn(iso); if (d == null) return ''; let k = 0; while (k < n) { d++; const w = (d + 1) % 7; if (w !== 4 && w !== 5) k++; } return jdnToIso(d); }
function addJMonths(iso, n) {
  const j = isoToJ(iso); if (!j) return '';
  let m = j.jm - 1 + n, y = j.jy + Math.floor(m / 12); m = ((m % 12) + 12) % 12 + 1;
  return jdnToIso(j2d(y, m, Math.min(j.jd, jMonthLen(y, m))));
}
const daysBetween = (a, b) => isoToJdn(b) - isoToJdn(a);
function stamp(iso) { const d = new Date(iso); if (!iso || isNaN(d)) return ''; return jStr(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function jLong(iso) { const j = isoToJ(iso); return j ? `${j.jd} ${JMONTHS[j.jm - 1]} ${j.jy}` : ''; }

/* ---------------------------------------------------------------- money */
function fmtMoney(n) { if (n === '' || n == null || isNaN(n)) return ''; const neg = n < 0; const s = Math.round(Math.abs(+n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (neg ? '-' : '') + s; }
function parseMoney(s) { const t = faDigits(String(s ?? '')).replace(/[,٬،\s]/g, ''); if (t === '' || t === '-') return 0; const v = Number(t); return isNaN(v) ? 0 : v; }
function parseNum(s) { const t = faDigits(String(s ?? '')).replace(/[,٬،\s]/g, '').replace('/', '.'); if (t === '') return ''; const v = Number(t); return isNaN(v) ? '' : v; }
const FA_ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const FA_TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const FA_TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const FA_HUNDREDS = ['', 'یکصد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const FA_SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'هزار میلیارد', 'میلیون میلیارد'];
function words3(n) {
  const h = Math.floor(n / 100), r = n % 100, parts = [];
  if (h) parts.push(FA_HUNDREDS[h]);
  if (r >= 10 && r < 20) parts.push(FA_TEENS[r - 10]);
  else { const t = Math.floor(r / 10), o = r % 10; if (t) parts.push(FA_TENS[t]); if (o) parts.push(FA_ONES[o]); }
  return parts.join(' و ');
}
function numToFa(n) {
  n = Math.round(Math.abs(+n || 0)); if (n === 0) return 'صفر';
  const parts = []; let i = 0;
  while (n > 0) { const g = n % 1000; if (g) parts.unshift(words3(g) + (FA_SCALES[i] ? ' ' + FA_SCALES[i] : '')); n = Math.floor(n / 1000); i++; }
  return parts.join(' و ');
}
const rialWords = n => numToFa(n) + ' ریال';

/* ---------------------------------------------------------------- server I/O */
let db = null, dbRev = 0, serverCfg = {}, saveChain = Promise.resolve(), saving = 0;
async function api(path, opts = {}) {
  let r;
  opts = Object.assign({}, opts, { headers: Object.assign({ 'X-TAPIK': '1' }, opts.headers || {}), credentials: 'same-origin' });
  try { r = await fetch(path, opts); } catch (e) { serverDown(); throw new Error('ارتباط با سرور قطع است'); }
  if (r.status === 401) { location.href = '/login'; throw new Error('نشست منقضی شد'); }
  const t = await r.text(); let data = null;
  try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  if (!r.ok) { const e = new Error((data && data.error) || ('HTTP ' + r.status)); e.status = r.status; e.data = data; throw e; }
  return data;
}
function setSaveInd(t) { const el = $('#saveInd'); if (el) el.textContent = t; }
/* e-mail the customer users of a contract (only those holding `perm`); silently ignored when SMTP is off */
function notifyCustomer(c, perm, subject, text) {
  if (!c || !serverCfg.online) return;
  saveChain.then(() => api('/api/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contractId: c.id, perm, subject, text }) })).catch(() => {});
}
function persist() {
  saving++; setSaveInd('در حال ذخیره…');
  const p = saveChain.then(async () => {
    db.meta.updated = nowIso();
    const next = dbRev + 1;
    const body = JSON.stringify(Object.assign({ _rev: next }, db, { _rev: next }));
    try {
      const r = await api('/api/db', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Base-Rev': String(dbRev) }, body });
      dbRev = r.rev || next; db._rev = dbRev;
      setSaveInd('✓ ذخیره شد ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
      return true;
    } catch (e) {
      if (e.status === 409) {
        setSaveInd('⚠ تداخل');
        toast('اطلاعات هم‌زمان در دستگاه دیگری تغییر کرده بود. آخرین نسخه بارگذاری شد؛ آخرین تغییر خود را دوباره انجام دهید.', 'err');
        await reloadDb(true);
      } else { setSaveInd('⚠ ذخیره نشد'); toast('خطا در ذخیره: ' + e.message, 'err'); }
      const err = new Error('SAVE_FAILED'); err.silent = true; throw err;
    } finally { saving--; }
  });
  saveChain = p.catch(() => {});
  return p;
}
window.addEventListener('unhandledrejection', e => { if (e.reason && e.reason.silent) e.preventDefault(); });
async function reloadDb(rerender) {
  const data = await api('/api/db');
  db = migrate(data); dbRev = db._rev || 0;
  if (rerender) { while (modals.length) closeModal(); route(); }
}
async function pollRev() {
  if (saving || modals.length || document.hidden) return;
  try { const r = await api('/api/rev'); if (r && r.rev !== dbRev) { await reloadDb(true); toast('به‌روزرسانی از دستگاه دیگر دریافت شد'); } } catch {}
}
function fatal(html) { $('#fatalBox').innerHTML = html; $('#fatal').classList.add('show'); }
function serverDown() {
  fatal(`<h2 style="color:var(--navy);margin-top:0">ارتباط با سرور برقرار نیست</h2>
  <p>اتصال اینترنت یا وضعیت سرور را بررسی کنید.</p>
  <button class="btn primary" onclick="location.reload()">تلاش دوباره</button>`);
}
const filesUrl = (path, dl) => '/files/' + path.split('/').map(encodeURIComponent).join('/') + (dl ? '?dl=1' : '');
async function uploadTo(folder, file, prefix = '') {
  const base = sanitize((prefix ? prefix + '_' : '') + file.name);
  let name = base, i = 2;
  for (;;) {
    try {
      const r = await api('/api/upload?path=' + encodeURIComponent(folder + '/' + name), { method: 'POST', body: file });
      return { name, orig: file.name, path: folder + '/' + name, size: r.size, sha256: r.sha256, added: nowIso() };
    } catch (e) {
      if (e.status !== 409 || i > 60) throw e;
      const dot = base.lastIndexOf('.'); name = dot > 0 ? `${base.slice(0, dot)} (${i})${base.slice(dot)}` : `${base} (${i})`; i++;
    }
  }
}
async function uploadMany(folder, files, prefix) {
  const out = [];
  for (const f of files) { try { out.push(await uploadTo(folder, f, prefix)); } catch (e) { toast(`بارگذاری «${f.name}» ناموفق: ${e.message}`, 'err'); } }
  if (out.length) toast(`${out.length} فایل بارگذاری شد`, 'ok');
  return out;
}
const openFile = p => api('/api/open?mode=file&path=' + encodeURIComponent(p), { method: 'POST', body: '' }).catch(e => toast(e.message, 'err'));
const showInFolder = p => api('/api/open?mode=select&path=' + encodeURIComponent(p), { method: 'POST', body: '' }).catch(e => toast(e.message, 'err'));
const openFolder = p => api('/api/open?mode=folder&path=' + encodeURIComponent(p), { method: 'POST', body: '' }).catch(e => toast(e.message, 'err'));
const trashFile = p => api('/api/trash?path=' + encodeURIComponent(p), { method: 'POST', body: '' });

/* ---------------------------------------------------------------- defaults & migration */
function defaultProjects() {
  const P = (code, nameEn, nameFa, capacity, location, client, notes = '') => ({ code, nameEn, nameFa, capacity, location, client, status: 'Active', notes });
  return [
    P('NZR', 'Neyzar 10 MW Solar Power Plant', 'نیروگاه خورشیدی ۱۰ مگاواتی نیزار', '10 MW', '', ''),
    P('KSH', 'Kermanshah 10 MW Solar Power Plant', 'نیروگاه خورشیدی ۱۰ مگاواتی کرمانشاه', '10 MW', 'Kermanshah', ''),
    P('TF2', 'SIMTAN FANAVAR 13 MW Solar Power Plant (Taft 2)', 'نیروگاه خورشیدی ۱۳ مگاواتی تفت ۲', '13 MW', 'Taft, Yazd', 'SIMTAN FANAVAR'),
    P('YZM', 'Yazdmehr 14 MW Solar Power Plant (Helia)', 'نیروگاه خورشیدی ۱۴ مگاواتی یزدمهر (هلیا)', '14 MW', 'Yazd', 'جهان‌سایه‌گستر هلیا'),
    P('SYZ', 'Saryazd 15 MW Solar Power Plant (Helia)', 'نیروگاه خورشیدی ۱۵ مگاواتی سریزد (هلیا)', '15 MW', 'Saryazd, Yazd', 'جهان‌سایه‌گستر هلیا'),
    P('SHD', 'Sheidun 1 MW Solar Power Plant', 'نیروگاه خورشیدی ۱ مگاواتی شیدون', '1 MW', 'Mehriz, Yazd', 'Younes Mirjalili (Owner)', 'EPC: Niroo Pars'),
    P('P21', '21 MW Solar Project', 'پروژه خورشیدی ۲۱ مگاواتی', '21 MW', '', ''),
    P('P3K', '3.125 MW Solar Project', 'پروژه خورشیدی ۳.۱۲۵ مگاواتی', '3.125 MW', '', ''),
    P('PKN', 'Petro Kimia Nikan 25 MW Solar Power Plant', 'نیروگاه خورشیدی ۲۵ مگاواتی پتروکیمیا نیکان', '25 MW', '', 'Petro Kimia Nikan', 'Reports addressed to Dr. Afsari'),
    P('SAV', 'Saveh 5 MW Solar Power Plant', 'نیروگاه خورشیدی ۵ مگاواتی ساوه', '5 MW', 'Saveh, Markazi', ''),
    P('MLD', 'Qarah Jali Malard 80 MW Solar Power Plant', 'نیروگاه خورشیدی ۸۰ مگاواتی قره‌جلی ملارد', '80 MW', 'Malard, Tehran', 'شرکت توسعه انرژی پالایشگاه تهران'),
    P('BHS', 'Bahavar Shimi Plant', 'نیروگاه بهاور شیمی', '', '', ''),
    P('HL4', 'Helia – 4 Solar Plants Consulting Proposal', 'پیشنهاد خدمات مشاوره چهار نیروگاه هلیا', '49 MW', 'Qom & Yazd', 'جهان‌سایه‌گستر هلیا'),
    P('GLL', 'Golal Ilam WTP – Control System Tender', 'مناقصه سیستم کنترل تصفیه‌خانه آب گلال ایلام', '', 'Ilam', ''),
    P('WTP', 'WTP Control System – Drawings vs Tender Review', 'بررسی تطابق نقشه‌های مصوب با اسناد مناقصه – سیستم کنترل تصفیه‌خانه', '', '', '', 'Addressee: معاونت مهندسی – دکتر مظفری'),
    P('BSH', 'Bishomar Holding – Tokenization RFP Review', 'بررسی RFP توکنایزیشن هلدینگ بیشمار', '', '', 'هلدینگ بیشمار'),
    P('SMC', 'Smart City – System Engineering Tender', 'مناقصه شهر هوشمند – مهندسی سیستم', '', '', ''),
    P('BES', 'BESS R&D', 'تحقیق و توسعه ذخیره‌ساز باتری', '', '', ''),
    P('GEN', 'TAPIK – General / Administrative', 'عمومی و اداری تاپیک', '', 'Tehran', 'TAPIK (internal)', 'Documents not tied to a project'),
  ];
}
function defaultTypes() {
  const T = (code, nameEn, nameFa, revisable, eng = false) => ({ code, nameEn, nameFa, revisable, eng, active: true });
  return [
    T('LTR', 'Letter (outgoing)', 'نامه صادره', false), T('IN', 'Incoming document / letter', 'سند / نامه وارده', false),
    T('RPT', 'Report (technical / progress)', 'گزارش فنی / پیشرفت', true, true), T('INS', 'Inspection / site visit report', 'گزارش بازرسی / بازدید سایت', true, true),
    T('NCR', 'Non-conformance report', 'گزارش عدم انطباق', true, true), T('MOM', 'Minutes of meeting', 'صورتجلسه', true),
    T('TRN', 'Transmittal', 'ترانسمیتال', false), T('CMT', 'Comment sheet / document review', 'کامنت‌شیت / بررسی مدارک', true, true),
    T('CAL', 'Calculation', 'محاسبات', true, true), T('DBR', 'Design basis report', 'گزارش مبانی طراحی', true, true),
    T('SPC', 'Technical specification', 'مشخصات فنی', true, true), T('DWG', 'Drawing', 'نقشه', true, true),
    T('ITP', 'ITP / QC checklist', 'ITP / چک‌لیست کنترل کیفیت', true, true), T('COM', 'Commissioning document', 'مدارک راه‌اندازی', true, true),
    T('PRP', 'Proposal / techno-commercial offer', 'پروپوزال / پیشنهاد فنی‌مالی', true), T('INV', 'Invoice / payment statement', 'صورت‌حساب / صورت‌وضعیت', false),
    ...extraTypes(),
  ];
}
function extraTypes() {
  const T = (code, nameEn, nameFa, revisable, eng = false) => ({ code, nameEn, nameFa, revisable, eng, active: true });
  return [
    T('CTR', 'Contract / addendum', 'قرارداد / الحاقیه', true), T('PI', 'Proforma invoice', 'پیش‌فاکتور', false),
    T('RFI', 'Request for inspection (F01)', 'درخواست بازرسی (F01)', false, true), T('VCR', 'Visit attendance record (F07)', 'صورت‌جلسه حضور و کارکرد (F07)', false),
    T('CHK', 'Inspection checklist', 'چک‌لیست بازرسی', false, true), T('PCH', 'Punch list (F06)', 'پانچ‌لیست کیفی (F06)', true, true),
    T('CLB', 'Calibrated instruments list (F08)', 'فهرست ابزار کالیبره (F08)', true, true),
    T('REQ', 'Customer request / ticket', 'درخواست مشتری / تیکت', false),
    T('TST', 'Test sheet / test record', 'تست‌شیت / ثبت نتایج آزمون', false, true), T('IPC', 'Interim payment certificate (progress statement)', 'صورت وضعیت موقت', false),
  ];
}
function defaultStatuses() {
  return [
    { code: 'Draft', fa: 'پیش‌نویس', kind: 'normal' }, { code: 'Issued', fa: 'صادرشده', kind: 'open' },
    { code: 'Awaiting Reply', fa: 'در انتظار پاسخ', kind: 'open' }, { code: 'Replied', fa: 'پاسخ داده شد', kind: 'done' },
    { code: 'Received', fa: 'دریافت شد (وارده)', kind: 'info' }, { code: 'Approved', fa: 'تأیید', kind: 'done' },
    { code: 'Approved w/ Comments', fa: 'تأیید با کامنت', kind: 'done' }, { code: 'Revise & Resubmit', fa: 'اصلاح و ارسال مجدد', kind: 'open' },
    { code: 'Rejected', fa: 'رد', kind: 'bad' }, { code: 'Superseded', fa: 'جایگزین‌شده', kind: 'void' },
    { code: 'Void', fa: 'باطل', kind: 'void' }, { code: 'Closed', fa: 'بسته شد', kind: 'done' },
  ];
}
function defaultSettings() {
  return {
    prefix: 'TAPIK', pattern: '{PREFIX}-{PRJ}-{TYP}-{YYMM}-{SEQ}', seqDigits: 3, seqScope: 'PRJ_TYP', revLabel: 'Rev.', revDigits: 2, defaultPreparer: 'Y. Tayyebi',
    company: {
      nameFa: 'شرکت توسعه انرژی پایدار یاران کهربا', nameEn: "TOSE'E ENERGY PAYDAR YARAN KAHROBA", short: 'TAPIK',
      tagline: 'Third Party Engineering · Inspection · Quality Control · Commissioning', taglineFa: 'خدمات مهندسی، بازرسی شخص ثالث، کنترل کیفیت و راه‌اندازی',
      nationalId: '', economicCode: '', regNo: '', address: 'یزد', postal: '', phone: '+98 916 999 7787', email: 'info@tapik.ir', email2: 'yaghoobtayyebi@gmail.com',
      bankName: '', bankAccount: '', sheba: '', logo: ''
    },
    finance: { vatRate: 10, receiptPrefix: 'RC', unit: 'ریال' },
    purposes: [
      { code: 'IFR', fa: 'برای بررسی (IFR)' }, { code: 'IFA', fa: 'برای تأیید (IFA)' }, { code: 'IFC', fa: 'برای ساخت (IFC)' },
      { code: 'IFI', fa: 'برای اطلاع (IFI)' }, { code: 'IFT', fa: 'برای مناقصه (IFT)' }, { code: 'AB', fa: 'چون‌ساخت (As-Built)' },
    ],
    reviewCodes: [
      { code: 'A', fa: 'A – تأیید', status: 'Approved' }, { code: 'B', fa: 'B – تأیید با کامنت', status: 'Approved w/ Comments' },
      { code: 'C', fa: 'C – اصلاح و ارسال مجدد', status: 'Revise & Resubmit' }, { code: 'D', fa: 'D – رد', status: 'Rejected' },
      { code: 'I', fa: 'I – برای اطلاع (بدون بررسی)', status: 'Closed' },
    ],
    disciplines: [
      { code: 'G', fa: 'عمومی' }, { code: 'E', fa: 'برق' }, { code: 'C', fa: 'سیویل و سازه' }, { code: 'M', fa: 'مکانیک' },
      { code: 'I', fa: 'ابزار دقیق و کنترل' }, { code: 'Q', fa: 'کنترل کیفیت' }, { code: 'F', fa: 'مالی و قراردادی' },
    ],
    lanAccess: false,
  };
}
function defaultDb() {
  return {
    _rev: 0, version: 2, meta: { created: nowIso(), updated: null },
    settings: defaultSettings(), projects: defaultProjects(), types: defaultTypes(), statuses: defaultStatuses(),
    docs: [], customers: [], invoices: [], receipts: [], contracts: [],
  };
}
function migrate(d) {
  if (!d || typeof d !== 'object') d = defaultDb();
  const def = defaultDb();
  d.settings = Object.assign({}, def.settings, d.settings || {});
  d.settings.company = Object.assign({}, def.settings.company, d.settings.company || {});
  d.settings.finance = Object.assign({}, def.settings.finance, d.settings.finance || {});
  for (const k of ['purposes', 'reviewCodes', 'disciplines']) if (!Array.isArray(d.settings[k])) d.settings[k] = def.settings[k];
  d.projects = d.projects || def.projects; d.types = d.types || def.types; d.statuses = d.statuses || def.statuses;
  for (const t of extraTypes()) if (!d.types.some(x => x.code === t.code)) d.types.push(t);
  const engCodes = ['RPT', 'INS', 'NCR', 'CMT', 'CAL', 'DBR', 'SPC', 'DWG', 'ITP', 'COM'];
  d.types.forEach(t => { if (t.eng === undefined) t.eng = engCodes.includes(t.code); });
  if (!d.statuses.some(s => s.code === 'Revise & Resubmit')) d.statuses.splice(Math.max(0, d.statuses.findIndex(s => s.code === 'Rejected')), 0, { code: 'Revise & Resubmit', fa: 'اصلاح و ارسال مجدد', kind: 'open' });
  d.meta = d.meta || { created: nowIso() };
  for (const k of ['docs', 'customers', 'invoices', 'receipts', 'contracts']) d[k] = d[k] || [];
  // v1 → v2 documents: revHistory + attachments  →  revisions[{rev, files}]
  d.docs.forEach(x => {
    if (!Array.isArray(x.revisions)) {
      const atts = x.attachments || [], hist = x.revHistory || [];
      const revisable = (d.types.find(t => t.code === x.typ) || { revisable: true }).revisable;
      let revs;
      if (revisable && hist.length) revs = hist.map(h => ({ rev: h.rev, date: h.date, purpose: '', note: h.note || '', files: atts.filter(a => (a.rev || '') === h.rev), review: null, trn: '' }));
      else revs = [{ rev: x.rev || '', date: x.date, purpose: '', note: '', files: [], review: null, trn: '' }];
      const placed = new Set(revs.flatMap(r => r.files));
      atts.filter(a => !placed.has(a)).forEach(a => revs[revs.length - 1].files.push(a));
      revs.forEach(r => r.files.forEach(f => { delete f.rev; }));
      x.revisions = revs; delete x.attachments; delete x.revHistory;
    }
    x.links = x.links || {}; x.audit = x.audit || []; x.disc = x.disc || '';
    x.rev = x.revisions.length ? x.revisions[x.revisions.length - 1].rev : (x.rev || '');
  });
  d.version = 2;
  d.settings.clientSchemes = d.settings.clientSchemes || {}; d.settings.kinds = d.settings.kinds || {}; d.settings.qcCl = d.settings.qcCl || {}; d.settings.tsUser = d.settings.tsUser || []; d.tasks = d.tasks || [];
  if (typeof applyKindSettings === 'function') applyKindSettings(d.settings);
  if (typeof seedContracts === 'function') seedContracts(d);
  d.activity = d.activity || [];
  d.contracts.forEach(c => { c.requests = c.requests || []; c.mdr = c.mdr || []; c.milestones = c.milestones || []; if (c.portal === undefined) c.portal = true;
    c.tests = c.tests || []; c.pmPlan = c.pmPlan || []; c.ipcs = c.ipcs || []; c.hours = c.hours || []; c.punch = c.punch || { docId: '', scope: '', date: '', items: [] };
    c.design = Object.assign({ pricing: 'unit', steps: DESIGN_STEPS.map(([k, , p]) => ({ k, pct: p })), rates: [], roles: [], cbs: [], retentionPct: 0 }, c.design || {}); });
  return d;
}

/* ---------------------------------------------------------------- lookups & numbering */
const S = () => db.settings;
const proj = code => db.projects.find(p => p.code === code);
const typ = code => db.types.find(t => t.code === code);
const status = code => db.statuses.find(s => s.code === code);
const statusKind = code => (status(code) || {}).kind || 'normal';
const isRevisable = code => { const t = typ(code); return t ? !!t.revisable : true; };
const isEng = code => { const t = typ(code); return !!(t && t.eng); };
const docById = id => db.docs.find(d => d.id === id);
const docByNo = no => db.docs.find(d => d.docNo === no);
const custById = id => db.customers.find(c => c.id === id);
const invById = id => db.invoices.find(x => x.id === id);
const ctrById = id => db.contracts.find(x => x.id === id);
const curRev = d => d.revisions[d.revisions.length - 1];
const usesJalali = () => /\{J/.test(S().pattern);
function dateParts(iso) { const p = isoParts(iso) || isoParts(todayIso()); const j = d2j(g2d(p.y, p.m, p.d)); return { y: p.y, m: p.m, jy: j.jy, jm: j.jm }; }
function scopeKey(prj, tp, iso, disc = '', scope = S().seqScope, J = usesJalali()) {
  const p = dateParts(iso), yr = J ? p.jy : p.y, mo = J ? p.jm : p.m;
  switch (scope) {
    case 'PRJ': return prj; case 'TYP': return tp; case 'GLOBAL': return '*';
    case 'PRJ_TYP_YEAR': return `${prj}|${tp}|${yr}`; case 'PRJ_TYP_MONTH': return `${prj}|${tp}|${yr}-${mo}`;
    case 'PRJ_TYP_DISC': return `${prj}|${tp}|${disc}`; case 'PRJ_DISC': return `${prj}|${disc}`; case 'PRJ_DISC_TYP_YEAR': return `${prj}|${disc}|${tp}|${yr}`;
    default: return `${prj}|${tp}`;
  }
}
const discCode = (disc, s = S()) => disc || s.discDefault || 'G';
function renderNo(prj, tp, iso, seq, s = S(), disc = '') {
  const p = dateParts(iso), yy = String(p.y).slice(-2), jyy = String(p.jy).slice(-2);
  const map = { PREFIX: s.prefix, PRJ: prj, TYP: tp, DISC: discCode(disc, s), YYYY: p.y, YY: yy, MM: pad(p.m), YYMM: yy + pad(p.m), JYYYY: p.jy, JYY: jyy, JMM: pad(p.jm), JYYMM: jyy + pad(p.jm), SEQ: String(seq).padStart(+s.seqDigits || 1, '0') };
  return s.pattern.replace(/\{([A-Z]+)\}/g, (m, k) => (k in map ? map[k] : m));
}
function nextNumber(prj, tp, iso, disc = '') {
  const key = scopeKey(prj, tp, iso, disc); let max = 0;
  for (const d of db.docs) { if (d.manual || !d.seq) continue; if (scopeKey(d.prj, d.typ, d.date, d.disc) === key) max = Math.max(max, d.seq); }
  const used = new Set(db.docs.map(d => d.docNo.toUpperCase()));
  let seq = max + 1, no = renderNo(prj, tp, iso, seq, S(), disc);
  while (used.has(no.toUpperCase())) { seq++; no = renderNo(prj, tp, iso, seq, S(), disc); }
  return { seq, docNo: no };
}
/* client (employer) numbering scheme — one per project */
const clientScheme = prj => { const x = (S().clientSchemes || {})[prj]; return x && x.enabled && x.pattern ? x : null; };
function renderClientNo(prj, tp, iso, seq, disc, x) {
  const p = dateParts(iso), yy = String(p.y).slice(-2), jyy = String(p.jy).slice(-2), tm = x.typMap || {}, dm = x.discMap || {};
  const map = { CPREFIX: x.prefix || '', PRJ: x.projCode || prj, TYP: tm[tp] || tp, DISC: dm[disc] || disc || x.discDefault || 'G', YYYY: p.y, YY: yy, MM: pad(p.m), YYMM: yy + pad(p.m), JYYYY: p.jy, JYY: jyy, JMM: pad(p.jm), JYYMM: jyy + pad(p.jm), SEQ: String(seq).padStart(+x.digits || 3, '0') };
  return x.pattern.replace(/\{([A-Z]+)\}/g, (m, k) => (k in map ? map[k] : m));
}
function nextClientNumber(prj, tp, iso, disc = '') {
  const x = clientScheme(prj); if (!x) return null;
  const J = /\{J/.test(x.pattern), key = scopeKey(prj, (x.typMap || {})[tp] || tp, iso, disc, x.scope || 'PRJ_TYP', J); let max = 0;
  for (const d of db.docs) { if (d.prj !== prj || d.cmanual || !d.cseq) continue; if (scopeKey(d.prj, (x.typMap || {})[d.typ] || d.typ, d.date, d.disc, x.scope || 'PRJ_TYP', J) === key) max = Math.max(max, d.cseq); }
  const used = new Set(db.docs.map(d => (d.clientNo || '').toUpperCase()));
  let seq = max + 1, no = renderClientNo(prj, tp, iso, seq, disc, x);
  while (used.has(no.toUpperCase())) { seq++; no = renderClientNo(prj, tp, iso, seq, disc, x); }
  return { cseq: seq, clientNo: no };
}
function assignClientNo(d, manual) {
  if (manual) { if (db.docs.some(x => x !== d && (x.clientNo || '').toUpperCase() === manual.toUpperCase())) throw new Error('شماره کارفرما تکراری است: ' + manual); d.clientNo = manual; d.cmanual = true; d.cseq = 0; return; }
  const n = nextClientNumber(d.prj, d.typ, d.date, d.disc); if (n) { d.clientNo = n.clientNo; d.cseq = n.cseq; d.cmanual = false; }
}
const revStr = n => String(n).padStart(+S().revDigits || 2, '0');
const revLabel = r => r === '' || r == null ? '' : S().revLabel + r;
const isOverdue = d => d.due && d.due < todayIso() && statusKind(d.status) === 'open';
const docFolder = d => [sanitize(d.prj), sanitize(d.typ), sanitize(d.docNo)].join('/');
function audit(obj, a, d = '') { obj.audit = obj.audit || []; obj.audit.push({ t: nowIso(), a, d, by: S().defaultPreparer || '' }); }
/* Register a new document in the DCC and return it (used by all modules) */
function createDoc(o) {
  const date = o.date || todayIso();
  let docNo, seq = 0, manual = false;
  if (o.manualNo) { docNo = o.manualNo; manual = true; if (docByNo(docNo)) throw new Error('شماره تکراری است: ' + docNo); }
  else ({ docNo, seq } = nextNumber(o.prj, o.typ, date, o.disc || ''));
  const rv = isRevisable(o.typ) ? (o.rev != null ? o.rev : revStr(0)) : '';
  const d = {
    id: uid(), docNo, seq, manual, prj: o.prj, typ: o.typ, disc: o.disc || '', date, title: o.title || '', party: o.party || '', theirRef: o.theirRef || '',
    refDoc: o.refDoc || '', status: o.status || 'Issued', due: o.due || '', preparedBy: o.preparedBy ?? (S().defaultPreparer || ''), remarks: o.remarks || '',
    rev: rv, revisions: [{ rev: rv, date, purpose: o.purpose || '', note: rv !== '' ? (o.revNote || 'First issue') : '', files: [], review: null, trn: '' }],
    links: o.links || {}, audit: [], created: nowIso(), updated: nowIso(), clientNo: '', cseq: 0, cmanual: false
  };
  if (o.clientNo !== false) assignClientNo(d, o.clientNo || '');
  audit(d, 'ثبت سند', docNo + (d.clientNo ? ' / ' + d.clientNo : ''));
  db.docs.push(d);
  return d;
}
function statusBadge(code) {
  const s = status(code); const k = s ? s.kind : 'normal';
  const cls = { open: 'open', done: 'done', void: 'void', bad: 'bad', info: 'info' }[k] || '';
  return `<span class="badge ${cls}">${esc(s ? s.fa : code || '—')}</span>`;
}
const badge = (txt, cls = '') => `<span class="badge ${cls}">${esc(txt)}</span>`;

/* ---------------------------------------------------------------- UI helpers */
const modals = [];
function openModal(html, opts = {}) {
  const ov = document.createElement('div');
  ov.className = 'overlay show'; ov.style.zIndex = 50 + modals.length * 2;
  ov.innerHTML = `<div class="modal ${opts.size || ''}">${html}</div>`;
  document.body.appendChild(ov);
  modals.push({ ov, onClose: opts.onClose });
  const m = ov.firstElementChild;
  $$('[data-close]', m).forEach(b => b.onclick = () => closeModal());
  return m;
}
function closeModal() { const m = modals.pop(); if (!m) return; m.ov.remove(); if (m.onClose) m.onClose(); }
function modalHead(title, sub = '', extra = '') { return `<div class="modal-head"><div><div class="big">${title}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${extra}<button class="x" data-close title="بستن">×</button></div>`; }
const fld = (label, inner, cls = '') => `<div class="f ${cls}"><label>${label}</label>${inner}</div>`;
const inp = (id, v = '', a = '') => `<input type="text" id="${id}" dir="auto" value="${esc(v)}" ${a}>`;
const inpL = (id, v = '', a = '') => `<input type="text" id="${id}" class="ltr" value="${esc(v)}" ${a}>`;
const moneyInp = (id, v = 0, a = '') => `<input type="text" inputmode="numeric" id="${id}" class="money ltr" value="${esc(fmtMoney(v))}" ${a}>`;
const numInp = (id, v = '', a = '') => `<input type="text" inputmode="decimal" id="${id}" class="ltr" value="${esc(v)}" ${a}>`;
const jdInp = (id, iso = '', a = '') => `<input type="text" id="${id}" class="jd ltr" placeholder="____/__/__" value="${esc(jStr(iso))}" ${a}>`;
const txt = (id, v = '', rows = 3, a = '') => `<textarea id="${id}" rows="${rows}" ${a}>${esc(v)}</textarea>`;
const sel = (id, opts, v = '', a = '') => `<select id="${id}" ${a}>${opts.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
const chk = (id, on, label, a = '') => `<label class="chk"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${a}> ${label}</label>`;
const vOf = (id, root = document) => { const el = root.querySelector('#' + id); return el ? el.value.trim() : ''; };
const mOf = (id, root = document) => parseMoney(vOf(id, root));
const cOf = (id, root = document) => { const el = root.querySelector('#' + id); return !!(el && el.checked); };
/* reads a Jalali input; returns ISO, '' when empty, or null when invalid (and marks the field) */
function jOf(id, root = document) {
  const el = root.querySelector('#' + id); if (!el) return '';
  const v = el.value.trim(); if (!v) { el.classList.remove('bad'); return ''; }
  const iso = jToIso(v); el.classList.toggle('bad', !iso); return iso;
}
function projOptions(cur, all = false) { return [['', '— پروژه —'], ...db.projects.filter(p => all || p.status !== 'Closed' || p.code === cur).map(p => [p.code, `${p.code} — ${p.nameFa || p.nameEn}`])]; }
function custOptions(cur) { return [['', '— مشتری —'], ...db.customers.map(c => [c.id, c.name])]; }
function fileRow(f, { canDelete = false, locked = false } = {}) {
  return `<div class="att" data-path="${esc(f.path)}">
    <span>📄</span><span class="nm ltr" title="${esc(f.path)}${f.sha256 ? '\nSHA-256: ' + f.sha256 : ''}">${esc(f.name)}</span>
    <span class="sub ltr">${fmtSize(f.size)}</span>${f.sha256 ? '<span class="sub" title="دارای اثرانگشت SHA-256">🔒</span>' : ''}
    ${serverCfg.canOpen ? `<button class="btn sm" data-fa="open" title="باز کردن با برنامه ویندوز">باز کردن</button>` : ''}
    <button class="btn sm" data-fa="view" title="نمایش در مرورگر">نمایش</button>
    <button class="btn sm" data-fa="dl" title="دانلود">⬇</button>
    ${serverCfg.canOpen ? `<button class="btn sm" data-fa="sel" title="نمایش در پوشه">📁</button>` : ''}${f.byCustomer ? `<span class="badge info" title="بارگذاری توسط مشتری: ${esc(f.by || '')}">👤 مشتری</span>` : ''}
    ${canDelete && !locked ? `<button class="btn sm danger" data-fa="del" title="حذف (انتقال به _Trash)">✕</button>` : ''}</div>`;
}
/* wires file row buttons inside container; onDelete(path) is called after confirm */
function bindFileRows(box, onDelete) {
  $$('.att[data-path]', box).forEach(row => {
    const p = row.dataset.path;
    $$('[data-fa]', row).forEach(b => b.onclick = async () => {
      const a = b.dataset.fa;
      if (a === 'open') openFile(p); else if (a === 'sel') showInFolder(p);
      else if (a === 'view') window.open(filesUrl(p), '_blank'); else if (a === 'dl') window.open(filesUrl(p, true), '_blank');
      else if (a === 'del' && onDelete) { if (!confirm('فایل حذف شود؟ (به پوشه _Trash منتقل می‌شود)')) return; try { await trashFile(p); await onDelete(p); } catch (e) { toast(e.message, 'err'); } }
    });
  });
}
function dropZone(id, label = 'فایل‌ها را اینجا رها کنید یا <u>کلیک کنید</u>') { return `<div class="drop" id="${id}">${label}</div><input type="file" id="${id}In" multiple style="display:none">`; }
function bindDrop(root, id, onFiles) {
  const drop = $('#' + id, root), fin = $('#' + id + 'In', root); if (!drop) return;
  drop.onclick = () => fin.click();
  fin.onchange = e => { const f = Array.from(e.target.files); e.target.value = ''; if (f.length) onFiles(f); };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('hover'); };
  drop.ondragleave = () => drop.classList.remove('hover');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('hover'); const f = Array.from(e.dataTransfer.files); if (f.length) onFiles(f); };
}
/* global input behaviours: money formatting, Jalali validation, double-click = today */
document.addEventListener('focusout', e => { if (e.target.classList && e.target.classList.contains('money')) e.target.value = fmtMoney(parseMoney(e.target.value)); });
document.addEventListener('input', e => { const t = e.target; if (t.classList && t.classList.contains('jd')) { const v = t.value.trim(); t.classList.toggle('bad', !!v && !jToIso(v)); t.title = jToIso(v) ? jLong(jToIso(v)) : ''; } });
document.addEventListener('dblclick', e => { const t = e.target; if (t.classList && t.classList.contains('jd') && !t.value && !t.readOnly) { t.value = jStr(todayIso()); t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); } });

/* ---------------------------------------------------------------- router */
const VIEWS = [];
function addView(key, label, render, opts = {}) { VIEWS.push({ key, label, render, ...opts }); }
function go(hash) { if (location.hash === '#' + hash) route(); else location.hash = hash; }
function route() {
  if (!db) return;
  const parts = location.hash.replace(/^#/, '').split('/').map(decodeURIComponent);
  const v = VIEWS.find(x => x.key === parts[0]) || VIEWS[0];
  $$('nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v.key));
  lsSet('lastHash', location.hash);
  v.render($('#main'), parts.slice(1));
}
window.addEventListener('hashchange', () => { while (modals.length) closeModal(); route(); });

/* ---------------------------------------------------------------- printing */
function printHeaderHtml(code = '', title = '') {
  const c = S().company;
  return `<table class="ph"><tr>
    <td class="ph-logo">${c.logo ? `<img src="${c.logo}">` : `<div class="ph-mark">${esc(c.short || 'TAPIK')}</div>`}</td>
    <td class="ph-co"><div class="en">${esc(c.nameEn)}${c.short ? ` (${esc(c.short)})` : ''}</div><div class="fa">${esc(c.nameFa)}</div><div class="tg">${esc(c.tagline)}</div></td>
    <td class="ph-code">${code ? `<div class="ltr"><b>${esc(code)}</b></div>` : ''}${title ? `<div>${esc(title)}</div>` : ''}</td></tr></table>`;
}
function printFooterHtml() { const c = S().company; return `<div class="pf">${esc(c.nameFa)} — ${esc(c.taglineFa)}<br><span class="ltr">${esc([c.address, c.phone, c.email, c.email2].filter(Boolean).join(' | '))}</span></div>`; }
function printPage(title, bodyHtml, { code = '', landscape = false } = {}) {
  const w = window.open('', '_blank');
  if (!w) { toast('پنجره چاپ مسدود شد؛ اجازه Pop-up را بدهید', 'err'); return; }
  w.document.write(`<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(code || title)}</title>
  <style>
    @page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:12mm 11mm 14mm}
    *{box-sizing:border-box} body{font:11pt/1.55 "B Nazanin","Vazirmatn",Tahoma,"Segoe UI",Arial,sans-serif;color:#111;margin:0}
    .ltr{direction:ltr;unicode-bidi:plaintext} table{border-collapse:collapse;width:100%}
    .ph{border-bottom:2.5px solid #1F4E78;margin-bottom:10px} .ph td{vertical-align:middle;padding:4px}
    .ph-logo{width:70px}.ph-logo img{max-width:64px;max-height:64px}.ph-mark{width:58px;height:58px;border-radius:50%;border:3px solid #C9A227;display:flex;align-items:center;justify-content:center;font:700 10pt Arial;color:#1F4E78}
    .ph-co .en{font:700 11pt Arial;color:#1F4E78;direction:ltr;text-align:right}.ph-co .fa{font-weight:700}.ph-co .tg{font:8pt Arial;color:#555;direction:ltr;text-align:right}
    .ph-code{width:200px;text-align:left;font-size:9.5pt;border:1px solid #1F4E78;padding:6px!important;border-radius:4px}
    h1{font-size:14pt;text-align:center;margin:6px 0 10px;color:#1F4E78} h2{font-size:11.5pt;margin:12px 0 5px;color:#1F4E78;border-bottom:1px solid #ccd}
    .g{border:1px solid #555} .g th,.g td{border:1px solid #777;padding:4px 6px;vertical-align:top;font-size:10pt} .g th{background:#e8eef5;font-weight:700}
    .kv td{border:1px solid #777;padding:4px 7px;font-size:10pt} .kv td.k{background:#f1f4f8;font-weight:700;width:22%;white-space:nowrap}
    .c{text-align:center} .num{direction:ltr;text-align:left;font-family:Arial} .muted{color:#666} .big{font-size:12pt;font-weight:700}
    .sig{margin-top:18px} .sig td{border:1px solid #777;height:80px;vertical-align:top;padding:6px;width:50%;font-size:10pt}
    .box{border:1px solid #777;padding:6px 8px;min-height:40px;white-space:pre-wrap;font-size:10pt}
    .cb{font-family:Arial} .pf{margin-top:16px;border-top:1px solid #1F4E78;padding-top:4px;font-size:8.5pt;color:#444;text-align:center}
    .tot td{font-weight:700;background:#f4f6f9} .stamp{display:inline-block;border:2px solid #1F4E78;color:#1F4E78;padding:2px 10px;border-radius:4px;font-weight:700}
    .noprint{position:fixed;bottom:10px;left:10px} @media print{.noprint{display:none}}
    tr{page-break-inside:avoid}
  </style></head><body>
  <div class="noprint"><button onclick="print()" style="font:12pt Tahoma;padding:6px 16px">🖨 چاپ / ذخیره PDF</button></div>
  ${printHeaderHtml(code, title)}${bodyHtml}${printFooterHtml()}
  <script>setTimeout(function(){window.print()},400)<\/script></body></html>`);
  w.document.close();
}
const cbx = on => `<span class="cb">${on ? '☑' : '☐'}</span>`;
