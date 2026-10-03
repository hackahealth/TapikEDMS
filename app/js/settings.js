'use strict';
/* =====================================================================
   Dashboard + Settings (coding, lists, company, storage, LAN, backup)
   ===================================================================== */
const STATUS_KINDS = { normal: 'عادی', open: 'باز (پیگیری مهلت)', done: 'انجام‌شده', info: 'اطلاع', bad: 'منفی', void: 'باطل (خط‌خورده)' };
const SCOPES = {
  PRJ_TYP: 'پیوسته برای هر «پروژه + نوع سند» (پیش‌فرض)', PRJ: 'پیوسته برای هر پروژه (همه انواع)', TYP: 'پیوسته برای هر نوع سند (همه پروژه‌ها)',
  GLOBAL: 'یک شمارنده برای کل آرشیو', PRJ_TYP_YEAR: 'هر «پروژه + نوع»، از نو در هر سال', PRJ_TYP_MONTH: 'هر «پروژه + نوع»، از نو در هر ماه',
  PRJ_TYP_DISC: 'هر «پروژه + نوع + دیسیپلین»', PRJ_DISC: 'هر «پروژه + دیسیپلین» (همه انواع)', PRJ_DISC_TYP_YEAR: 'هر «پروژه + دیسیپلین + نوع»، از نو در هر سال',
};
const TOKENS = [['PREFIX', 'پیشوند'], ['PRJ', 'کد پروژه'], ['TYP', 'نوع سند'], ['DISC', 'دیسیپلین'], ['YYMM', 'سال+ماه میلادی'], ['YYYY', 'سال میلادی'], ['YY', 'سال ۲ رقمی'], ['MM', 'ماه میلادی'], ['JYYMM', 'سال+ماه شمسی'], ['JYYYY', 'سال شمسی'], ['JYY', 'سال شمسی ۲ رقمی'], ['JMM', 'ماه شمسی'], ['SEQ', 'شماره ترتیبی']];

/* ---------------------------------------------------------------- dashboard */
function renderDash(main) {
  const t = todayIso(), jn = isoToJ(t), in14 = addDays(t, 14);
  const live = db.docs.filter(d => statusKind(d.status) !== 'void');
  const openDocs = live.filter(d => statusKind(d.status) === 'open' && (d.due || d.status !== 'Issued')), overDocs = live.filter(isOverdue);
  const thisMonth = db.docs.filter(d => { const j = isoToJ(d.date); return j && j.jy === jn.jy && j.jm === jn.jm; }).length;
  const inv = db.invoices.filter(v => v.kind === 'invoice' && v.status !== 'cancelled').map(invPayments);
  const chq = db.receipts.filter(r => r.method === 'cheque' && r.cheque && ['pending', 'deposited'].includes(r.cheque.status) && r.cheque.dueDate <= in14);
  const items = [];
  db.contracts.filter(c => c.status !== 'closed').forEach(c => ctrDeadlines(c).filter(x => x.date <= in14).forEach(x => items.push({ ...x, src: c.no, href: `ctr/${c.id}/${x.go === 'info' ? 'overview' : x.go}` })));
  overDocs.forEach(d => items.push({ date: d.due, title: `پاسخ ${d.docNo} – ${d.title}`, overdue: true, src: 'DCC', doc: d.id }));
  chq.forEach(r => items.push({ date: r.cheque.dueDate, title: `سررسید چک ${r.cheque.no} – ${fmtMoney(r.amount)} (${(custById(r.customerId) || {}).name || ''})`, overdue: r.cheque.dueDate < t, src: 'مالی', href: 'fin/chq' }));
  items.sort((a, b) => a.date.localeCompare(b.date));
  const recent = db.docs.slice().sort((a, b) => (b.created || '').localeCompare(a.created || '')).slice(0, 10);
  main.innerHTML = `
  <div class="tiles">
    <div class="tile"><div class="v">${db.docs.length}</div><div class="l">کل اسناد · ${thisMonth} سند در ${JMONTHS[jn.jm - 1]}</div></div>
    <div class="tile warn"><div class="v">${openDocs.length}</div><div class="l">اسناد باز / در انتظار پاسخ</div></div>
    <div class="tile bad"><div class="v">${items.filter(x => x.overdue).length}</div><div class="l">موارد سررسید گذشته</div></div>
    <div class="tile"><div class="v">${db.contracts.filter(c => c.status === 'active').length}</div><div class="l">قرارداد در حال اجرا</div></div>
    <div class="tile bad"><div class="v ltr">${fmtMoney(sum(inv, x => Math.max(0, x.balance)))}</div><div class="l">مانده مطالبات (${unit()})</div></div>
    <div class="tile warn"><div class="v">${chq.length}</div><div class="l">چک با سررسید تا ۱۴ روز</div></div>
  </div>
  ${myTasksCard()}
  ${(db.activity || []).length ? `<div class="card"><h3>فعالیت مشتریان در پورتال <span class="hint">موارد جدید با 🔔</span><button class="btn sm" id="actSeen" style="float:left">علامت خوانده‌شده</button></h3><div id="actBox">${activityHtml(db.activity, 12)}</div></div>` : ''}
  <div class="two">
    <div class="card"><h3>سررسیدها — گذشته و ۱۴ روز آینده</h3>${items.length ? `<table class="tbl mini">${items.slice(0, 40).map((x, i) => `<tr data-i="${i}" style="cursor:pointer"><td class="ltr ${x.overdue ? 'overdue' : ''}">${jStr(x.date)}</td><td>${x.overdue ? '⚠ ' : ''}${esc(x.title)}</td><td class="sub ltr" style="white-space:nowrap">${esc(x.src)}</td></tr>`).join('')}</table>` : '<div class="sub">موردی نیست ✓</div>'}</div>
    <div class="card"><h3>آخرین اسناد ثبت‌شده</h3>${recent.length ? `<table class="tbl mini">${recent.map(d => `<tr data-doc="${d.id}" style="cursor:pointer"><td class="docno-cell ltr mono">${esc(d.docNo)}</td><td>${esc(d.title)}</td><td class="ltr">${jStr(d.date)}</td></tr>`).join('')}</table>` : '<div class="sub">—</div>'}</div>
  </div>
  <div class="card"><h3>قراردادها</h3>${db.contracts.length ? `<table class="tbl mini">${db.contracts.map(c => { const s = ctrStats(c); return `<tr data-ctr="${c.id}" style="cursor:pointer"><td class="ltr mono">${esc(c.no)}</td><td>${esc(c.title)}</td><td>${badge(CTR_STATUS[c.status][0], CTR_STATUS[c.status][1])}</td><td class="sub">${kindOf(c).qc ? `بازدید ${s.billable}/${s.base} · NCR باز ${s.ncrOpen.length}` : ''}</td><td class="num">${fmtMoney(s.received)}</td></tr>`; }).join('')}</table>` : '<div class="sub">—</div>'}</div>`;
  $$('[data-i]', main).forEach(tr => tr.onclick = () => { const x = items[+tr.dataset.i]; if (x.doc) openDoc(x.doc); else go(x.href); });
  $$('[data-doc]', main).forEach(tr => tr.onclick = () => openDoc(tr.dataset.doc));
  if ($('#actBox')) { bindActivity($('#actBox'), db.activity); $('#actSeen').onclick = () => { lsSet('actSeen', nowIso()); route(); }; }
  $$('[data-ctr]', main).forEach(tr => tr.onclick = () => go('ctr/' + tr.dataset.ctr));
  bindMyTasks(main);
}

/* ---------------------------------------------------------------- settings */
function renderSettings(main, args) {
  const tab = args[0] || 'coding';
  const tabs = [['coding', '🔢 کدینگ اسناد'], ['lists', '📚 پروژه‌ها و فهرست‌ها'], ['kinds', '📑 انواع قرارداد و تعهدات'], ['tpl', '🧪 الگوها و چک‌لیست‌ها'], ['company', '🏢 مشخصات شرکت و مالی'], ...(isAdmin() ? [['users', '👥 کاربران و دسترسی']] : []), ['system', '💾 ذخیره‌سازی و پشتیبان'], ['account', '🔑 حساب من']];
  main.innerHTML = `<div class="subtabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" data-t="${k}">${l}</button>`).join('')}</div><div id="setBody"></div>`;
  $$('.subtabs button', main).forEach(b => b.onclick = () => go('set/' + b.dataset.t));
  const body = $('#setBody');
  ({ kinds: setKinds, tpl: setTemplates, coding: setCoding, lists: setLists, company: setCompany, system: setSystem, users: setUsers, account: setAccount }[tab] || setCoding)(body);
}
function setCoding(body) {
  const s = S();
  body.innerHTML = `<div class="card"><h3>قالب شماره‌گذاری <span class="hint">تغییرات فقط روی اسناد جدید اعمال می‌شود؛ شماره اسناد قبلی ثابت می‌ماند</span></h3>
    <div class="grid">${fld('پیشوند {PREFIX}', inpL('sPrefix', s.prefix))}${fld('الگوی شماره', inpL('sPattern', s.pattern, 'class="ltr mono"'), 'span3')}</div>
    <div class="tokens">${TOKENS.map(([k, l]) => `<span class="tok" data-t="{${k}}">{${k}}<small>${l}</small></span>`).join('')}</div>
    <div class="grid">${fld('تعداد رقم شماره ترتیبی', sel('sDigits', [2, 3, 4, 5], s.seqDigits))}${fld('شمارنده ترتیبی', sel('sScope', Object.entries(SCOPES), s.seqScope), 'span2')}
      ${fld('دیسیپلین پیش‌فرض (سند بدون دیسیپلین)', inpL('sDiscDef', s.discDefault || 'G'))}
      ${fld('نمایش ویرایش', `<div class="row nowrap">${inpL('sRevLabel', s.revLabel, 'style="width:80px"')}${sel('sRevDigits', [1, 2, 3], s.revDigits)}<span class="sub">رقم</span></div>`)}${fld('تهیه‌کننده پیش‌فرض', inp('sPrep', s.defaultPreparer || ''), 'span2')}</div>
    <div class="preview-no mt"><span class="sub">نمونه:</span><span class="n ltr mono" id="sPrev"></span></div><div id="sWarn"></div>
    <div class="row"><button class="btn primary" id="sSave">ذخیره قالب</button><button class="btn" id="sReset">بازگشت به قالب پیش‌فرض</button></div></div>`;
  const readS = () => ({ discDefault: vOf('sDiscDef') || 'G', prefix: vOf('sPrefix'), pattern: vOf('sPattern'), seqDigits: +vOf('sDigits'), seqScope: vOf('sScope'), revLabel: $('#sRevLabel').value, revDigits: +vOf('sRevDigits'), defaultPreparer: vOf('sPrep') });
  const prev = () => {
    const ns = readS(); const p = db.projects[0] || { code: 'PRJ' }, tp = db.types[0] || { code: 'TYP' };
    $('#sPrev').textContent = renderNo(p.code, tp.code, todayIso(), 7, ns, 'E') + '  ' + ns.revLabel + '1'.padStart(ns.revDigits, '0');
    const w = [];
    if (!/\{SEQ\}/.test(ns.pattern)) w.push('الگو باید {SEQ} داشته باشد.');
    if (/\{[A-Z]+\}/.test(ns.pattern.replace(/\{(PREFIX|PRJ|TYP|DISC|YYYY|YY|MM|YYMM|JYYYY|JYY|JMM|JYYMM|SEQ)\}/g, ''))) w.push('توکن ناشناخته در الگو وجود دارد.');
    if (/[<>:"/\\|?*]/.test(ns.pattern.replace(/\{[A-Z]+\}/g, ''))) w.push('کاراکترهای < > : " / \\ | ? * در نام فایل ویندوز مجاز نیستند.');
    if (['PRJ', 'PRJ_TYP', 'PRJ_TYP_YEAR', 'PRJ_TYP_MONTH'].includes(ns.seqScope) && !/\{PRJ\}/.test(ns.pattern)) w.push('شمارنده به تفکیک پروژه است ولی {PRJ} در الگو نیست.');
    if (['TYP', 'PRJ_TYP', 'PRJ_TYP_YEAR', 'PRJ_TYP_MONTH'].includes(ns.seqScope) && !/\{TYP\}/.test(ns.pattern)) w.push('شمارنده به تفکیک نوع سند است ولی {TYP} در الگو نیست.');
    if (['PRJ_TYP_DISC', 'PRJ_DISC', 'PRJ_DISC_TYP_YEAR'].includes(ns.seqScope) && !/\{DISC\}/.test(ns.pattern)) w.push('شمارنده به تفکیک دیسیپلین است ولی {DISC} در الگو نیست.');
    $('#sWarn').innerHTML = w.map(x => `<div class="warnbox">⚠ ${x}</div>`).join('');
    $('#sSave').disabled = !/\{SEQ\}/.test(ns.pattern);
  };
  ['sPrefix', 'sPattern', 'sRevLabel', 'sPrep', 'sDiscDef'].forEach(i => $('#' + i).oninput = prev); ['sDigits', 'sScope', 'sRevDigits'].forEach(i => $('#' + i).onchange = prev);
  $$('.tok').forEach(t => t.onclick = () => { const el = $('#sPattern'); const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a; el.value = el.value.slice(0, a) + t.dataset.t + el.value.slice(b); el.focus(); prev(); });
  prev();
  $('#sSave').onclick = async () => { Object.assign(db.settings, readS()); await persist(); toast('قالب شماره‌گذاری ذخیره شد', 'ok'); };
  clientSchemeCard(body);
  $('#sReset').onclick = () => { const d = defaultSettings(); $('#sPrefix').value = d.prefix; $('#sPattern').value = d.pattern; $('#sDigits').value = d.seqDigits; $('#sScope').value = d.seqScope; $('#sRevLabel').value = d.revLabel; $('#sRevDigits').value = d.revDigits; prev(); };
}
function clientSchemeCard(body) {
  const box = document.createElement('div'); box.className = 'card'; body.appendChild(box);
  let prj = lsGet('csPrj', (db.projects[0] || {}).code || '');
  const draw = () => {
    const all = S().clientSchemes = S().clientSchemes || {}; const x = all[prj] || { enabled: false, prefix: '', projCode: '', pattern: '{CPREFIX}-{PRJ}-{DISC}-{TYP}-{SEQ}', digits: 3, scope: 'PRJ_TYP', discDefault: 'G', typMap: {}, discMap: {} };
    box.innerHTML = `<h3>قالب شماره کارفرما <span class="hint">هر سند علاوه بر شماره یکتای تاپیک، شماره‌ای مطابق سیستم کدینگ کارفرمای هر پروژه می‌گیرد (قابل تنظیم دستی در هر سند)</span></h3>
    <div class="grid">${fld('پروژه', sel('csPrj', db.projects.map(p => [p.code, p.code + ' – ' + (p.nameFa || p.client || '')]), prj), 'span2')}${fld('فعال', chk('csOn', x.enabled, 'شماره کارفرما برای اسناد جدید این پروژه صادر شود'), 'span2')}
      ${fld('پیشوند کارفرما {CPREFIX}', inpL('csPre', x.prefix, 'placeholder="YZM"'))}${fld('کد پروژه نزد کارفرما {PRJ}', inpL('csPc', x.projCode, 'placeholder="خالی = کد پروژه"'))}${fld('الگو', inpL('csPat', x.pattern, 'class="ltr mono"'), 'span2')}
      ${fld('تعداد رقم', sel('csDig', [2, 3, 4, 5], x.digits))}${fld('شمارنده', sel('csSc', Object.entries(SCOPES).filter(([k]) => k !== 'GLOBAL'), x.scope), 'span2')}${fld('دیسیپلین پیش‌فرض', inpL('csDd', x.discDefault || 'G'))}</div>
    <div class="tokens">${[['CPREFIX', 'پیشوند کارفرما'], ['PRJ', 'کد پروژه'], ['DISC', 'دیسیپلین (با معادل کارفرما)'], ['TYP', 'نوع (با معادل کارفرما)'], ['JYY', 'سال شمسی'], ['YYYY', 'سال میلادی'], ['SEQ', 'ترتیبی']].map(([k, l]) => `<span class="tok cs" data-t="{${k}}">{${k}}<small>${l}</small></span>`).join('')}</div>
    <div class="two"><div><div class="sec-title">معادل کد نوع سند نزد کارفرما</div><table class="tbl mini">${db.types.filter(t => t.active !== false).map(t => `<tr><td class="ltr">${esc(t.code)}</td><td>${esc(t.nameFa)}</td><td><input type="text" class="ltr" data-tm="${esc(t.code)}" value="${esc((x.typMap || {})[t.code] || '')}" placeholder="${esc(t.code)}" style="width:90px"></td></tr>`).join('')}</table></div>
      <div><div class="sec-title">معادل کد دیسیپلین نزد کارفرما</div><table class="tbl mini">${S().disciplines.map(d => `<tr><td class="ltr">${esc(d.code)}</td><td>${esc(d.fa)}</td><td><input type="text" class="ltr" data-dm="${esc(d.code)}" value="${esc((x.discMap || {})[d.code] || '')}" placeholder="${esc(d.code)}" style="width:90px"></td></tr>`).join('')}</table></div></div>
    <div class="preview-no mt"><span class="sub">نمونه:</span><span class="n ltr mono" id="csPrev"></span></div>
    <div class="row"><button class="btn primary" id="csSave">ذخیره قالب کارفرما</button><button class="btn" id="csFill">تخصیص شماره کارفرما به اسناد قبلی این پروژه (بدون شماره)</button></div>`;
    const read = () => ({ enabled: cOf('csOn', box), prefix: vOf('csPre', box), projCode: vOf('csPc', box), pattern: vOf('csPat', box), digits: +vOf('csDig', box), scope: vOf('csSc', box), discDefault: vOf('csDd', box) || 'G',
      typMap: Object.fromEntries($$('[data-tm]', box).map(i => [i.dataset.tm, i.value.trim()]).filter(a => a[1])), discMap: Object.fromEntries($$('[data-dm]', box).map(i => [i.dataset.dm, i.value.trim()]).filter(a => a[1])) });
    const pv = () => { const y = read(); $('#csPrev', box).textContent = y.pattern ? renderClientNo(prj, 'DWG', todayIso(), 12, 'E', y) : '—'; };
    $$('input,select', box).forEach(i => i.addEventListener('input', pv)); pv();
    $$('.tok.cs', box).forEach(t => t.onclick = () => { const el = $('#csPat', box); el.value += t.dataset.t; pv(); });
    $('#csPrj', box).onchange = () => { prj = vOf('csPrj', box); lsSet('csPrj', prj); draw(); };
    $('#csSave', box).onclick = async () => { const y = read(); if (y.enabled && !/\{SEQ\}/.test(y.pattern)) return toast('الگو باید {SEQ} داشته باشد', 'err'); all[prj] = y; await persist(); toast('ذخیره شد', 'ok'); };
    $('#csFill', box).onclick = async () => { all[prj] = read(); if (!clientScheme(prj)) return toast('ابتدا قالب را فعال کنید', 'err'); const list = db.docs.filter(d => d.prj === prj && !d.clientNo && statusKind(d.status) !== 'void').sort((a, b) => (a.date + a.created).localeCompare(b.date + b.created));
      if (!confirm(list.length + ' سند شماره کارفرما می‌گیرد. ادامه؟')) return; list.forEach(d => { assignClientNo(d, ''); audit(d, 'شماره کارفرما', d.clientNo); }); await persist(); toast('انجام شد', 'ok'); };
  };
  draw();
}
function listTable(id, title, hint, arr, cols, inUse, blank) {
  return `<div class="card"><h3>${title} <span class="hint">${hint}</span></h3><div class="tbl-wrap" style="max-height:none"><table class="set-tbl"><thead><tr>${cols.map(c => `<th ${c.w ? `style="width:${c.w}"` : ''}>${c.label}</th>`).join('')}<th style="width:40px"></th></tr></thead><tbody id="${id}">
  ${arr.map((o, i) => `<tr>${cols.map(c => { const v = o[c.k], used = c.k === 'code' && inUse.has(o.code);
    if (c.type === 'chk') return `<td class="c"><input type="checkbox" data-i="${i}" data-f="${c.k}" ${v ? 'checked' : ''} ${c.lockUsed && inUse.has(o.code) ? 'disabled' : ''}></td>`;
    if (c.type === 'sel') return `<td>${sel('', c.opts, v, `data-i="${i}" data-f="${c.k}"`)}</td>`;
    return `<td><input type="text" data-i="${i}" data-f="${c.k}" class="${c.k === 'code' ? 'ltr mono' : c.ltr ? 'ltr' : ''}" dir="auto" value="${esc(v)}" ${used ? 'readonly title="در اسناد استفاده شده"' : ''}></td>`; }).join('')}
    <td class="c">${inUse.has(o.code) ? '' : `<button class="btn sm danger" data-del="${i}">✕</button>`}</td></tr>`).join('')}
  </tbody></table></div><button class="btn sm mt" data-add="${id}">＋ افزودن</button></div>`;
}
function setLists(body) {
  const useP = new Set(db.docs.map(d => d.prj)), useT = new Set(db.docs.map(d => d.typ)), useS = new Set(db.docs.map(d => d.status));
  const useD = new Set(db.docs.map(d => d.disc)), useU = new Set(db.docs.flatMap(d => d.revisions.map(r => r.purpose))), useR = new Set(db.docs.flatMap(d => d.revisions.map(r => r.review && r.review.code)));
  const L = [
    ['pBody', 'کد پروژه‌ها', 'کد پروژه‌ای که سند دارد قفل است؛ به‌جای حذف، وضعیت را Closed کنید', db.projects, [{ k: 'code', label: 'کد', w: '80px', ltr: 1 }, { k: 'nameEn', label: 'نام انگلیسی', ltr: 1 }, { k: 'nameFa', label: 'نام فارسی' }, { k: 'capacity', label: 'ظرفیت', w: '90px' }, { k: 'location', label: 'محل' }, { k: 'client', label: 'کارفرما' }, { k: 'status', label: 'وضعیت', type: 'sel', opts: ['Active', 'On Hold', 'Closed'], w: '100px' }, { k: 'notes', label: 'یادداشت' }], useP, () => ({ code: '', nameEn: '', nameFa: '', capacity: '', location: '', client: '', status: 'Active', notes: '' })],
    ['tBody', 'کد انواع سند', '«مهندسی» = سند DCC با هدف ارسال و کد بررسی', db.types, [{ k: 'code', label: 'کد', w: '80px', ltr: 1 }, { k: 'nameEn', label: 'نام انگلیسی', ltr: 1 }, { k: 'nameFa', label: 'نام فارسی' }, { k: 'revisable', label: 'ویرایش‌پذیر', type: 'chk', lockUsed: 1 }, { k: 'eng', label: 'مهندسی', type: 'chk' }, { k: 'active', label: 'فعال', type: 'chk' }], useT, () => ({ code: '', nameEn: '', nameFa: '', revisable: true, eng: false, active: true })],
    ['dBody', 'دیسیپلین‌ها', '', S().disciplines, [{ k: 'code', label: 'کد', w: '80px', ltr: 1 }, { k: 'fa', label: 'عنوان' }], useD, () => ({ code: '', fa: '' })],
    ['uBody', 'هدف ارسال (Purpose of Issue)', '', S().purposes, [{ k: 'code', label: 'کد', w: '80px', ltr: 1 }, { k: 'fa', label: 'عنوان' }], useU, () => ({ code: '', fa: '' })],
    ['rBody', 'کدهای بررسی (Review Codes)', 'وضعیت سند پس از ثبت هر کد', S().reviewCodes, [{ k: 'code', label: 'کد', w: '80px', ltr: 1 }, { k: 'fa', label: 'عنوان' }, { k: 'status', label: 'وضعیت سند', type: 'sel', opts: db.statuses.map(s => [s.code, s.fa]) }], useR, () => ({ code: '', fa: '', status: 'Closed' })],
    ['sBody', 'وضعیت‌ها', 'نوع «باز» یعنی مهلت پاسخ پیگیری می‌شود', db.statuses, [{ k: 'code', label: 'کد (انگلیسی)', w: '200px', ltr: 1 }, { k: 'fa', label: 'عنوان فارسی' }, { k: 'kind', label: 'نوع', type: 'sel', opts: Object.entries(STATUS_KINDS), w: '200px' }], useS, () => ({ code: '', fa: '', kind: 'normal' })],
  ];
  body.innerHTML = L.map(x => listTable(...x.slice(0, 6))).join('') + `<div class="row sticky-save"><button class="btn primary" id="lSave">ذخیره فهرست‌ها</button><span class="sub">کدها فقط حروف انگلیسی بزرگ، عدد و & (برای وضعیت‌ها آزاد)</span></div>`;
  L.forEach(([id, , , arr, cols, , blank]) => {
    $$(`[data-add="${id}"]`).forEach(b => b.onclick = () => { arr.push(blank()); renderSettings($('#main'), ['lists']); });
    $$(`#${id} [data-del]`).forEach(b => b.onclick = async () => { const o = arr[+b.dataset.del]; if (o.code && !confirm(`«${o.code}» حذف شود؟`)) return; arr.splice(+b.dataset.del, 1); await persist(); renderSettings($('#main'), ['lists']); });
  });
  $('#lSave').onclick = async () => {
    for (const [id, title, , arr, cols] of L) {
      $$(`#${id} [data-f]`).forEach(el => { const o = arr[+el.dataset.i], f = el.dataset.f; o[f] = el.type === 'checkbox' ? el.checked : el.value.trim(); if (f === 'code' && id !== 'sBody' && !el.readOnly) o.code = o.code.toUpperCase().replace(/[^A-Z0-9&]/g, ''); });
      const codes = arr.map(o => o.code); if (codes.some(c => !c)) return toast(`${title}: کد خالی وجود دارد`, 'err');
      if (new Set(codes).size !== codes.length) return toast(`${title}: کد تکراری وجود دارد`, 'err');
    }
    await persist(); toast('ذخیره شد', 'ok'); renderSettings($('#main'), ['lists']);
  };
}
function setCompany(body) {
  const c = S().company, f = S().finance;
  body.innerHTML = `<div class="card"><h3>مشخصات شرکت <span class="hint">در سربرگ فرم‌ها، فاکتورها و رسیدها چاپ می‌شود</span></h3><div class="grid">
    ${fld('نام فارسی', inp('coFa', c.nameFa), 'span2')}${fld('نام انگلیسی', inpL('coEn', c.nameEn), 'span2')}${fld('نام کوتاه', inpL('coShort', c.short))}
    ${fld('شعار (انگلیسی)', inpL('coTag', c.tagline), 'span3')}${fld('شعار (فارسی)', inp('coTagFa', c.taglineFa), 'span4')}
    ${fld('شناسه ملی', inpL('coNid', c.nationalId))}${fld('کد اقتصادی', inpL('coEco', c.economicCode))}${fld('شماره ثبت', inpL('coReg', c.regNo))}${fld('کد پستی', inpL('coPostal', c.postal))}
    ${fld('نشانی', inp('coAddr', c.address), 'span4')}${fld('تلفن', inpL('coPhone', c.phone))}${fld('ایمیل', inpL('coEmail', c.email))}${fld('ایمیل ۲', inpL('coEmail2', c.email2), 'span2')}
    ${fld('بانک', inp('coBank', c.bankName))}${fld('شماره حساب', inpL('coAcc', c.bankAccount))}${fld('شبا', inpL('coSheba', c.sheba, 'placeholder="IR…"'), 'span2')}
    ${fld('لوگو (PNG/JPG)', `<div class="row nowrap">${c.logo ? `<img src="${c.logo}" style="height:48px">` : '<span class="sub">ندارد</span>'}<input type="file" id="coLogo" accept="image/*">${c.logo ? '<button class="btn sm danger" id="coLogoDel">حذف</button>' : ''}</div>`, 'span4')}
  </div></div>
  <div class="card"><h3>تنظیمات مالی</h3><div class="grid">${fld('نرخ پیش‌فرض مالیات بر ارزش افزوده (%)', numInp('fVat', f.vatRate))}${fld('واحد پول', sel('fUnit', ['ریال', 'تومان'], f.unit))}${fld('پیشوند رسید دریافت', inpL('fRc', f.receiptPrefix))}</div>
  <div class="sub">نرخ قانونی مالیات بر ارزش افزوده را بر اساس قانون بودجه سال جاری وارد کنید؛ هر فاکتور نرخ خود را نگه می‌دارد.</div></div>
  <div class="row sticky-save"><button class="btn primary" id="coSave">ذخیره</button></div>`;
  let logo = c.logo;
  $('#coLogo').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    const img = new Image(); img.src = URL.createObjectURL(file); await img.decode();
    const k = Math.min(1, 240 / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); logo = cv.toDataURL('image/png'); toast('لوگو آماده است؛ «ذخیره» را بزنید');
  };
  if ($('#coLogoDel')) $('#coLogoDel').onclick = () => { logo = ''; toast('لوگو حذف می‌شود؛ «ذخیره» را بزنید'); };
  $('#coSave').onclick = async () => {
    Object.assign(c, { nameFa: vOf('coFa'), nameEn: vOf('coEn'), short: vOf('coShort'), tagline: vOf('coTag'), taglineFa: vOf('coTagFa'), nationalId: vOf('coNid'), economicCode: vOf('coEco'), regNo: vOf('coReg'), postal: vOf('coPostal'), address: vOf('coAddr'), phone: vOf('coPhone'), email: vOf('coEmail'), email2: vOf('coEmail2'), bankName: vOf('coBank'), bankAccount: vOf('coAcc'), sheba: vOf('coSheba'), logo });
    Object.assign(f, { vatRate: +parseNum(vOf('fVat')) || 0, unit: vOf('fUnit'), receiptPrefix: vOf('fRc') || 'RC' });
    await persist(); toast('ذخیره شد', 'ok'); renderSettings($('#main'), ['company']);
  };
}
function setSystem(body) {
  const cfg = serverCfg;
  body.innerHTML = `<div class="card"><h3>محل ذخیره فایل‌ها</h3>
    <div class="row"><label>پوشه آرشیو:</label><input type="text" id="cRoot" class="ltr" style="flex:1;min-width:300px" value="${esc(cfg.archiveRoot || '')}"><button class="btn" id="cSave">ذخیره مسیر</button><button class="btn" id="cOpen">📁 باز کردن</button></div>
    <div class="sub mt">ساختار: آرشیو \\ کد پروژه \\ نوع سند \\ شماره سند \\ R00, R01… (هر ویرایش پوشه جدا؛ فایل‌ها هرگز بازنویسی نمی‌شوند و حذف‌شده‌ها به _Trash می‌روند). با تغییر مسیر، فایل‌های قبلی را دستی منتقل کنید.</div>
    <div class="infobox mt">اطلاعات در <span class="ltr mono">${esc(cfg.dataDir || '')}\\db.json</span> ذخیره می‌شود؛ هر روز نسخه پشتیبان در پوشه <span class="ltr mono">backups</span> (۹۰ روز اخیر).</div></div>
  <div class="card"><h3>دسترسی آنلاین</h3>
    <div class="grid">${fld('آدرس عمومی سامانه (برای ارسال به مشتری)', inpL('cPub', cfg.publicUrl || '', 'placeholder="https://dcc.tapik.ir"'), 'span3')}<div class="f"><label>&nbsp;</label><button class="btn" id="pubSave">ذخیره</button></div></div>
    <div class="sub mt">کاربران مشتری با همین آدرس وارد پورتال می‌شوند. مدیریت کاربران در زبانه «کاربران و دسترسی».</div></div>
  ${isAdmin() ? '<div class="card" id="smtpCard"><h3>ایمیل (SMTP) و اعلان‌ها</h3><div class="sub">در حال بارگذاری…</div></div>' : ''}
  <div class="card"><h3>پشتیبان‌گیری و بازیابی</h3><div class="row">
    <button class="btn" id="bBackup">⬇ دانلود پشتیبان کامل (JSON)</button><button class="btn" id="bRestore">⬆ بازیابی از پشتیبان</button><input type="file" id="restoreIn" accept=".json" style="display:none"><button class="btn" id="bCsv">⬇ فهرست اسناد (CSV)</button></div>
    <div class="sub mt">پشتیبان کامل شامل اطلاعات است؛ فایل‌های پیوست در پوشه آرشیو هستند — برای پشتیبان کامل، کل پوشه برنامه و آرشیو را کپی کنید.</div></div>
  <div class="card"><h3>بررسی سلامت آرشیو (SHA-256)</h3><div class="sub">وجود و عدم تغییر همه فایل‌های پیوست را با اثرانگشت ثبت‌شده هنگام بارگذاری مقایسه می‌کند.</div><button class="btn mt" id="bInteg">▶ اجرای بررسی</button><div id="integOut" class="mt"></div></div>`;
  $('#cSave').onclick = async () => { try { serverCfg = await api('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archiveRoot: vOf('cRoot') }) }); toast('مسیر آرشیو ذخیره شد', 'ok'); route(); } catch (e) { toast(e.message, 'err'); } };
  $('#cOpen').onclick = () => api('/api/open?mode=root', { method: 'POST', body: '' }).catch(e => toast(e.message, 'err'));
  $('#pubSave').onclick = async () => { try { serverCfg = await api('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ publicUrl: vOf('cPub') }) }); toast('ذخیره شد', 'ok'); } catch (e) { toast(e.message, 'err'); } };
  $('#bBackup').onclick = () => download(`TAPIK_DCC_backup_${todayIso()}.json`, JSON.stringify(db, null, 1), 'application/json');
  $('#bCsv').onclick = () => { const f = dfilt; dfilt = { q: '', prj: '', typ: '', disc: '', st: '', yr: '', rc: '', sort: 'date', dir: 1 }; exportDocsCsv(); dfilt = f; };
  $('#bRestore').onclick = () => $('#restoreIn').click();
  $('#restoreIn').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.docs) || !Array.isArray(data.projects) || !data.settings) throw new Error('فایل پشتیبان معتبر نیست');
      if (!confirm(`بازیابی ${data.docs.length} سند؟ اطلاعات فعلی (${db.docs.length} سند) جایگزین می‌شود.\n(نسخه فعلی در پوشه backups نگه داشته می‌شود)`)) return;
      db = migrate(data); await persist(); toast('بازیابی انجام شد', 'ok'); route();
    } catch (err) { toast(err.message, 'err'); }
    e.target.value = '';
  };
  $('#bInteg').onclick = () => integrityCheck($('#integOut'));
  if ($('#smtpCard')) smtpCard($('#smtpCard'));
}
async function smtpCard(el) {
  let d; try { d = await api('/api/smtp'); } catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  const S2 = d.smtp, N = d.notify;
  el.innerHTML = `<h3>ایمیل (SMTP) و اعلان‌ها <span class="hint">${S2.enabled ? badge('فعال', 'done') : badge('غیرفعال', 'void')}</span></h3>
  <div class="grid">${fld('وضعیت', chk('smOn', S2.enabled, 'ارسال ایمیل فعال باشد'))}${fld('سرور SMTP', inpL('smHost', S2.host, 'placeholder="smtp.gmail.com / mail.tapik.ir"'), 'span2')}${fld('پورت', numInp('smPort', S2.port))}
    ${fld('رمزنگاری', sel('smSec', [['0', 'STARTTLS (پورت 587 / 25)'], ['1', 'SSL/TLS (پورت 465)']], S2.secure ? '1' : '0'), 'span2')}${fld('نام کاربری', inpL('smUser', S2.user))}${fld('رمز عبور / App Password', `<input type="password" id="smPass" class="ltr" placeholder="${S2.hasPass ? '•••••• (بدون تغییر)' : ''}">`)}
    ${fld('ایمیل فرستنده (From)', inpL('smFrom', S2.from, 'placeholder="info@tapik.ir"'), 'span2')}${fld('نام فرستنده', inp('smFromN', S2.fromName || 'TAPIK'))}${fld('', chk('smSelf', S2.allowSelfSigned, 'پذیرش گواهی خودامضا (سرور داخلی)'))}</div>
  <div class="sec-title">اعلان‌ها</div>
  <div class="grid">${fld('', chk('nStaff', N.toStaff, 'فعالیت مشتریان در پورتال → ایمیل به کارکنان تاپیک'), 'span2')}${fld('', chk('nAll', N.allStaff, 'ارسال به همه کاربران مدیر/کارشناس دارای ایمیل'), 'span2')}
    ${fld('ایمیل‌های اضافه کارکنان (با کاما جدا)', inpL('nMails', N.staffEmails), 'span4')}${fld('', chk('nCust', N.toCustomers, 'رویدادهای تاپیک (ارسال سند، NCR، صورت‌جلسه، پاسخ درخواست، تست‌شیت، صورت وضعیت، فاکتور) → ایمیل به کاربران مشتری با دسترسی مرتبط'), 'span4')}</div>
  <div class="row mt"><button class="btn primary" id="smSave">ذخیره</button>${inpL('smTo', serverCfg.user.email || '', 'placeholder="ایمیل گیرنده آزمایشی" style="width:240px"')}<button class="btn" id="smTest">✉ ارسال ایمیل آزمایشی</button></div>
  <div class="sub mt">Gmail: سرور smtp.gmail.com، پورت 587، App Password از تنظیمات امنیتی حساب گوگل. ایمیل سازمانی: اطلاعات SMTP از پنل هاست.</div>
  ${d.log.length ? `<details class="mt"><summary class="sub">آخرین ارسال‌ها</summary><pre class="ltr" style="font-size:11px;white-space:pre-wrap">${esc(d.log.join('\n'))}</pre></details>` : ''}`;
  const body = () => ({ smtp: { enabled: cOf('smOn', el), host: vOf('smHost', el), port: +vOf('smPort', el) || 587, secure: vOf('smSec', el) === '1', user: vOf('smUser', el), pass: $('#smPass', el).value, from: vOf('smFrom', el), fromName: vOf('smFromN', el), allowSelfSigned: cOf('smSelf', el) },
    notify: { toStaff: cOf('nStaff', el), allStaff: cOf('nAll', el), staffEmails: vOf('nMails', el), toCustomers: cOf('nCust', el) } });
  $('#smSec', el).onchange = () => { $('#smPort', el).value = vOf('smSec', el) === '1' ? 465 : 587; };
  $('#smSave', el).onclick = async () => { try { await api('/api/smtp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) }); serverCfg = await api('/api/config'); toast('ذخیره شد', 'ok'); smtpCard(el); } catch (e) { toast(e.message, 'err'); } };
  $('#smTest', el).onclick = async e => { const b = e.target; b.disabled = true; b.textContent = '⏳ در حال ارسال…';
    try { await api('/api/smtp/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body(), to: vOf('smTo', el) }) }); toast('ایمیل آزمایشی ارسال شد ✓', 'ok'); } catch (err) { toast(err.message, 'err'); } finally { b.disabled = false; b.textContent = '✉ ارسال ایمیل آزمایشی'; } };
}

/* ---------------------------------------------------------------- users & account */
const isAdmin = () => serverCfg.user && serverCfg.user.role === 'admin';
const ROLE_FA = { admin: 'مدیر سیستم', staff: 'کارشناس تاپیک', customer: 'مشتری (پورتال)' };
async function setUsers(body) {
  let users = [];
  try { users = await api('/api/users'); } catch (e) { body.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  body.innerHTML = `<div class="card"><h3>کاربران <span class="hint">کاربر مشتری فقط قراردادهای همان مشتری (یا قراردادهای انتخاب‌شده) را در پورتال می‌بیند</span></h3>
  <div class="toolbar"><button class="btn primary" id="uNew">＋ کاربر جدید</button></div>
  <div class="tbl-wrap" style="max-height:none"><table class="tbl"><thead><tr><th>نام کاربری</th><th>نام</th><th>نقش</th><th>مشتری / قراردادها</th><th>ایمیل / تلفن</th><th>آخرین ورود</th><th>وضعیت</th></tr></thead><tbody>
  ${users.map(u => `<tr data-id="${u.id}" class="${u.active ? '' : 'void'}"><td class="ltr mono">${esc(u.username)}</td><td>${esc(u.name)}</td><td>${badge(ROLE_FA[u.role], u.role === 'customer' ? 'info' : u.role === 'admin' ? 'bad' : '')}</td>
    <td>${u.role === 'customer' ? esc((custById(u.customerId) || {}).name || '?') + ' <span class="sub">' + (u.contractIds.length ? u.contractIds.map(i => (ctrById(i) || {}).no).filter(Boolean).join('، ') : 'همه قراردادها') + '</span><div>' + Object.keys(PORTAL_PERMS).filter(k => userPerms(u)[k]).map(k => badge({ tech: 'فنی', docs: 'اسناد', req: 'درخواست', contract: 'قرارداد', fin: 'مالی', approve: 'تأیید' }[k], k === 'fin' ? 'open' : k === 'approve' ? 'done' : '')).join(' ') + '</div>' : ''}</td>
    <td class="ltr sub">${esc([u.email, u.phone].filter(Boolean).join(' · '))}</td><td class="ltr sub">${u.lastLogin ? stamp(u.lastLogin) : '—'}</td><td class="keep">${u.active ? badge('فعال', 'done') : badge('غیرفعال', 'void')}${u.mustChange ? ' ' + badge('رمز موقت', 'open') : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
  $('#uNew').onclick = () => openUser(null, users);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openUser(users.find(u => u.id === tr.dataset.id), users));
}
function openUser(u, users) {
  const isNew = !u; u = u || { username: '', name: '', role: 'customer', customerId: '', contractIds: [], email: '', phone: '', active: true };
  const m = openModal(`${modalHead(isNew ? 'کاربر جدید' : 'ویرایش کاربر: <span class="ltr">' + esc(u.username) + '</span>')}
  <div class="modal-body"><div class="grid">
    ${fld('نام کاربری (انگلیسی) <span class="req">*</span>', inpL('uName', u.username, isNew ? '' : 'readonly'))}${fld('نام و نام خانوادگی / سمت', inp('uFull', u.name), 'span2')}${fld('نقش', sel('uRole', Object.entries(ROLE_FA), u.role))}
    ${fld('ایمیل', inpL('uEmail', u.email))}${fld('تلفن / بله', inpL('uPhone', u.phone))}${fld('وضعیت', chk('uActive', u.active, 'فعال'))}
    ${isNew ? fld('رمز عبور (خالی = تولید خودکار رمز موقت)', inpL('uPw', '')) : fld('', chk('uReset', false, 'تولید رمز موقت جدید'))}
  </div>
  <div id="uCustBox" class="mt"><div class="grid">${fld('مشتری <span class="req">*</span>', sel('uCust', custOptions(), u.customerId), 'span2')}</div>
    <div class="sub mt">قراردادهای قابل دسترس (هیچ‌کدام انتخاب نشود = همه قراردادهای این مشتری):</div><div id="uCtrs" class="chips mt"></div>
    <div class="sec-title">نقش و سطح دسترسی در پورتال</div><div class="row">${Object.entries(PERM_PRESETS).map(([k, v]) => `<button class="btn sm" data-preset="${k}" type="button">${esc(v[0])}</button>`).join('')}</div>
    <div class="mt">${Object.entries(PORTAL_PERMS).map(([k, l]) => chk('up_' + k, userPerms(u)[k], esc(l))).join('<br>')}</div></div>
  <div class="mt">${chk('uNotify', u.notify !== false, 'ارسال اعلان‌ها به ایمیل این کاربر')}${isNew ? '<br>' + chk('uMail', !!serverCfg.smtp, 'ارسال اطلاعات ورود با ایمیل' + (serverCfg.smtp ? '' : ' (SMTP فعال نیست)'), serverCfg.smtp ? '' : 'disabled') : ''}</div>
  <div id="uPwOut"></div></div>
  <div class="modal-foot"><button class="btn primary" id="uSave">ذخیره</button><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { onClose: () => route() });
  const drawCtrs = () => { const cid = vOf('uCust', m); $('#uCtrs', m).innerHTML = db.contracts.filter(c => c.customerId === cid).map(c => chk('uc_' + c.id, (u.contractIds || []).includes(c.id), `<span class="ltr">${esc(c.no)}</span> ${esc(kindOf(c).short)}`)).join('') || '<span class="sub">این مشتری قراردادی ندارد.</span>'; };
  const tog = () => { $('#uCustBox', m).style.display = vOf('uRole', m) === 'customer' ? '' : 'none'; };
  $('#uRole', m).onchange = tog; $('#uCust', m).onchange = drawCtrs; tog(); drawCtrs();
  $$('[data-preset]', m).forEach(b => b.onclick = () => { const p = PERM_PRESETS[b.dataset.preset][1]; Object.keys(PORTAL_PERMS).forEach(k => { $('#up_' + k, m).checked = !!p[k]; }); });
  $('#uSave', m).onclick = async () => {
    const cid = vOf('uCust', m);
    const b = { id: u.id, username: vOf('uName', m), name: vOf('uFull', m), role: vOf('uRole', m), customerId: cid, contractIds: db.contracts.filter(c => c.customerId === cid && cOf('uc_' + c.id, m)).map(c => c.id),
      email: vOf('uEmail', m), phone: vOf('uPhone', m), active: cOf('uActive', m), password: isNew ? vOf('uPw', m) : undefined, resetPassword: !isNew && cOf('uReset', m),
      perms: Object.fromEntries(Object.keys(PORTAL_PERMS).map(k => [k, cOf('up_' + k, m)])), notify: cOf('uNotify', m), sendMail: isNew && cOf('uMail', m) };
    try {
      const r = await api('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      toast('ذخیره شد', 'ok');
      if (r.tempPassword) {
        const url = serverCfg.publicUrl || location.origin;
        const msg = `نشانی سامانه: ${url}\nنام کاربری: ${r.user.username}\nرمز موقت: ${r.tempPassword}\n(در اولین ورود رمز را تغییر دهید)`;
        $('#uPwOut', m).innerHTML = `<div class="infobox mt">${r.mailed ? '📧 اطلاعات ورود به ایمیل کاربر ارسال شد.<br>' : ''}<b>اطلاعات ورود (فقط همین یک‌بار نمایش داده می‌شود):</b><pre class="ltr" style="white-space:pre-wrap;margin:6px 0">${esc(msg.replace(/\\n/g, '\n'))}</pre><button class="btn sm" id="uCopy">⧉ کپی برای ارسال به کاربر</button></div>`;
        $('#uCopy', m).onclick = () => copyText(msg.replace(/\\n/g, '\n'));
        $('#uSave', m).style.display = 'none';
      } else closeModal();
    } catch (e) { toast(e.message, 'err'); }
  };
}
function setAccount(body) {
  const u = serverCfg.user || {};
  body.innerHTML = `<div class="card"><h3>حساب من</h3><table class="kvt"><tr><td>نام کاربری</td><td class="ltr">${esc(u.username)}</td></tr><tr><td>نام</td><td>${esc(u.name)}</td></tr><tr><td>نقش</td><td>${esc(ROLE_FA[u.role] || '')}</td></tr></table></div>
  <div class="card"><h3>تغییر رمز عبور</h3><div class="grid">${fld('رمز فعلی', '<input type="password" id="pOld" class="ltr">')}${fld('رمز جدید (حداقل ۸ کاراکتر)', '<input type="password" id="pNew" class="ltr">')}${fld('تکرار رمز جدید', '<input type="password" id="pNew2" class="ltr">')}</div>
  <button class="btn primary mt" id="pSave">تغییر رمز</button></div>`;
  $('#pSave').onclick = async () => {
    if (vOf('pNew') !== vOf('pNew2')) return toast('تکرار رمز یکسان نیست', 'err');
    try { await api('/api/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ old: $('#pOld').value, new: $('#pNew').value }) }); toast('رمز عبور تغییر کرد', 'ok'); $('#pOld').value = $('#pNew').value = $('#pNew2').value = ''; } catch (e) { toast(e.message, 'err'); }
  };
}
