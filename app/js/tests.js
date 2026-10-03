'use strict';
/* =====================================================================
   Test sheets (inspection / test / commissioning / PM) — generic engine
   templates: TS_TPL (ts-data.js) · instances: contract.tests[]
   ===================================================================== */
if (typeof TS_LIBS !== 'undefined') TS_LIBS.USER = { fa: 'الگوهای تعریف‌شده / ویرایش‌شده توسط شما', short: 'الگوهای من' };
if (typeof TS_GROUPS !== 'undefined') TS_GROUPS.USER = 'الگوهای من';
const userTpls = () => (typeof db !== 'undefined' && db && db.settings && db.settings.tsUser) || [];
function allTpl() { const u = userTpls(), ids = new Set(u.map(t => t.id)); return [...u, ...(typeof TS_TPL !== 'undefined' ? TS_TPL : []).filter(t => !ids.has(t.id))]; }
const tplById = id => allTpl().find(t => t.id === id);
const kindLibs = c => [...new Set([...(kindOf(c).libs || Object.keys(TS_LIBS).filter(k => k !== 'USER')), 'USER'])];
const TS_RES = { P: ['قبول', 'done', '✓'], F: ['مردود', 'bad', '✗'], NA: ['N/A', 'void', '—'] };
const TS_STATUS = { draft: ['در حال تکمیل', 'normal'], issued: ['ارسال برای تأیید مشتری', 'open'], signed: ['تأیید مشتری', 'done'], objected: ['اعتراض مشتری', 'bad'] };
const TS_OUTCOME = { accepted: 'قبول (Accepted)', remarks: 'قبول مشروط (Accepted with comments)', rejected: 'مردود (Rejected)' };
const tsTitle = (t, x) => `${t ? t.code : ''} – ${t ? (t.fa || t.en) : ''}${x && x.tag ? ' – ' + x.tag : ''}`;
function tsItems(t, x) {
  const out = []; if (!t || !t.secs) return out;
  const sel = x && x.sel && x.sel.length ? new Set(x.sel.map(Number)) : null;
  t.secs.forEach((s, si) => { if (sel && !sel.has(si)) return; s.it.forEach((it, ii) => out.push({ key: si + '.' + ii, si, sec: s, it })); });
  return out;
}
function tsStats(x) {
  const t = tplById(x.tpl), items = tsItems(t, x), r = k => (x.res[k] || {}).r || '';
  const st = { total: items.length, P: 0, F: 0, NA: 0, open: 0, hold: items.filter(o => o.it.ip === 'H').length };
  items.forEach(o => { const v = r(o.key); if (v) st[v]++; else st.open++; });
  if (t && t.type === 'log') { st.total = (x.rows || []).filter(rw => rw.some(v => v)).length; }
  return st;
}
const tsDone = x => x.status === 'signed' || x.status === 'issued';

/* ---------------------------------------------------------------- list (staff) */
function wsTests(body, c) {
  const K = kindOf(c), list = (c.tests || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || '').localeCompare(a.created || ''));
  const byLib = {}; list.forEach(x => { const t = tplById(x.tpl); const k = t ? t.lib : '?'; byLib[k] = (byLib[k] || 0) + 1; });
  const tot = { n: list.length, f: sum(list, x => tsStats(x).F), signed: list.filter(x => x.status === 'signed').length, open: list.filter(x => x.status === 'draft').length };
  body.innerHTML = `<div class="tiles"><div class="tile"><div class="v">${tot.n}</div><div class="l">تست‌شیت ثبت‌شده</div></div><div class="tile warn"><div class="v">${tot.open}</div><div class="l">در حال تکمیل</div></div>
    <div class="tile"><div class="v" style="color:var(--ok)">${tot.signed}</div><div class="l">تأییدشده توسط مشتری</div></div><div class="tile ${tot.f ? 'bad' : ''}"><div class="v">${tot.f}</div><div class="l">آیتم مردود (Fail)</div></div></div>
  <div class="toolbar"><button class="btn primary" id="tsNew">＋ تست‌شیت جدید از کتابخانه</button><button class="btn" id="tsLib">📚 مشاهده کتابخانه</button>
    <span class="sub">کتابخانه‌های این نوع قرارداد: ${kindLibs(c).map(l => esc((TS_LIBS[l] || {}).short || l)).join('، ')} · ویرایش الگوها: تنظیمات › الگوها و چک‌لیست‌ها</span></div>
  ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>تاریخ</th><th>کد الگو</th><th>عنوان</th><th>تجهیز / محدوده</th><th>پیشرفت</th><th>قبول/مردود/NA</th><th>نتیجه</th><th>وضعیت</th></tr></thead><tbody>
  ${list.map(x => { const t = tplById(x.tpl), s = tsStats(x), pct = s.total ? Math.round((s.total - s.open) / s.total * 100) : 0;
    return `<tr data-id="${x.id}"><td class="ltr mono">${esc(x.serial || '—')}</td><td class="ltr">${jStr(x.date)}</td><td class="ltr mono">${esc(t ? t.code : x.tpl)}</td><td class="wide">${esc(t ? (t.fa || t.en) : '')}</td><td>${esc(x.tag || '')}</td>
    <td style="min-width:90px">${t && t.type === 'check' ? `<div class="bar"><div style="width:${pct}%"></div></div><span class="sub">${pct}٪</span>` : t && t.type === 'log' ? `<span class="sub">${s.total} ردیف</span>` : ''}</td>
    <td class="c ltr">${t && t.type === 'check' ? `${s.P} / <b style="color:var(--bad)">${s.F}</b> / ${s.NA}` : ''}</td><td>${x.outcome ? badge(TS_OUTCOME[x.outcome].split(' (')[0], x.outcome === 'rejected' ? 'bad' : x.outcome === 'remarks' ? 'open' : 'done') : ''}</td>
    <td class="keep">${badge(...TS_STATUS[x.status || 'draft'])}${x.client ? ' ' + badge('👤 ' + (x.client.agree ? 'تأیید' : 'اعتراض'), x.client.agree ? 'done' : 'bad') : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">تست‌شیتی ثبت نشده است. از «تست‌شیت جدید» یک الگو انتخاب کنید.</div>'}`;
  $('#tsNew').onclick = () => pickTest(c);
  $('#tsLib').onclick = () => pickTest(c, { browse: true });
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openTest(c, tr.dataset.id));
}

/* ---------------------------------------------------------------- library picker */
function pickTest(c, preset = {}) {
  const K = kindOf(c), libs = kindLibs(c);
  const m = openModal(`${modalHead(preset.browse ? 'کتابخانه تست‌شیت‌ها' : 'تست‌شیت جدید — انتخاب الگو', esc(c.no))}
  <div class="modal-body"><div class="grid">${fld('کتابخانه', sel('tlLib', [['', 'همه کتابخانه‌های این قرارداد'], ...libs.map(l => [l, TS_LIBS[l].fa])], lsGet('tsLib', '')), 'span2')}
    ${fld('گروه', sel('tlGrp', [['', 'همه'], ...Object.entries(TS_GROUPS)], ''))}${fld('جستجو', inp('tlQ', '', 'placeholder="کد، عنوان فارسی یا انگلیسی…"'))}</div>
  <div id="tlList" class="mt"></div></div><div class="modal-foot"><span class="sub" id="tlCnt"></span><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'xl' });
  const draw = () => {
    const lib = vOf('tlLib', m), grp = vOf('tlGrp', m), q = vOf('tlQ', m).toLowerCase(); lsSet('tsLib', lib);
    const list = allTpl().filter(t => libs.includes(t.lib) && (!lib || t.lib === lib) && (!grp || t.grp === grp) && (!q || (t.code + ' ' + t.fa + ' ' + t.en).toLowerCase().includes(q)));
    $('#tlCnt', m).textContent = list.length + ' الگو';
    $('#tlList', m).innerHTML = `<table class="tbl"><thead><tr><th>کد</th><th>عنوان</th><th>نوع</th><th>آیتم</th><th>H</th><th></th></tr></thead><tbody>${list.map(t => { const n = sum(t.secs || [], s => s.it.length);
      return `<tr><td class="ltr mono">${esc(t.code)}</td><td><div>${esc(t.fa || t.en)}</div>${t.fa && t.en ? `<div class="sub ltr" style="text-align:right">${esc(t.en)}</div>` : ''}</td><td>${badge({ check: 'تست‌شیت', log: 'جدول ثبت', ref: 'مرجع' }[t.type], t.type === 'ref' ? 'void' : 'info')} <span class="sub">${esc(TS_GROUPS[t.grp] || '')}</span></td>
      <td class="c">${n || (t.cols ? t.cols.length + ' ستون' : '')}</td><td class="c">${sum(t.secs || [], s => s.it.filter(i => i.ip === 'H').length) || ''}</td>
      <td class="keep">${t.type === 'ref' ? `<button class="btn sm" data-view="${t.id}">👁 مشاهده</button>` : `<button class="btn sm" data-view="${t.id}">👁</button> ${preset.browse ? '' : `<button class="btn sm primary" data-use="${t.id}">انتخاب</button>`}`}</td></tr>`; }).join('')}</tbody></table>`;
    $$('[data-use]', m).forEach(b => b.onclick = () => { closeModal(); openTest(c, null, { ...preset, tpl: b.dataset.use }); });
    $$('[data-view]', m).forEach(b => b.onclick = () => printTemplate(tplById(b.dataset.view)));
  };
  ['tlLib', 'tlGrp'].forEach(id => $('#' + id, m).onchange = draw); $('#tlQ', m).oninput = debounce(draw, 200); draw();
}

/* ---------------------------------------------------------------- editor (staff) */
function openTest(c, id, preset = {}) {
  const isNew = !id, src = isNew ? null : (c.tests || []).find(x => x.id === id); if (!isNew && !src) return;
  const x = isNew ? { id: uid(), tpl: preset.tpl, date: preset.date || todayIso(), tag: preset.tag || '', location: '', instruments: '', ambient: '', hdr: {}, res: {}, meas: {}, rows: [], sel: preset.sel || [], pmId: preset.pmId || '', outcome: '', comments: '', sign: { exec: '', tapik: serverCfg.user ? serverCfg.user.name : S().defaultPreparer, consult: '' }, status: 'draft', created: nowIso() } : clone(src);
  const t = tplById(x.tpl); if (!t) return toast('الگوی تست‌شیت یافت نشد: ' + x.tpl, 'err');
  x.hdr = x.hdr || {}; x.res = x.res || {}; x.meas = x.meas || {}; x.rows = x.rows || []; x.sign = x.sign || {};
  const locked = x.status === 'signed';
  const items = tsItems(t, x);
  const itemRow = o => { const v = x.res[o.key] || {}, it = o.it;
    return `<tr data-k="${o.key}" class="${v.r === 'F' ? 'od' : ''}"><td class="c">${esc(it.n || '')}</td><td style="min-width:240px"><div>${esc(it.fa || it.en || '')}</div>${it.fa && it.en ? `<div class="sub ltr" style="text-align:left">${esc(it.en)}</div>` : ''}</td>
      <td class="sub" style="min-width:160px;max-width:260px">${it.ref ? `<div class="ltr" style="text-align:left">${esc(it.ref)}</div>` : ''}${it.crit ? `<div>${esc(it.crit)}</div>` : ''}${it.per ? `<div>⏱ ${esc(it.per)}</div>` : ''}</td>
      <td class="c keep">${it.meth ? `<span class="ltr">${esc(it.meth)}</span>` : ''}${it.ip ? ' ' + badge(it.ip, it.ip === 'H' ? 'bad' : it.ip === 'W' ? 'open' : '') : ''}${it.imp ? `<div>${badge(it.imp, it.imp.startsWith('الزامی') ? 'bad' : '')}</div>` : ''}${it.inst ? `<div class="sub">${esc(it.inst)}</div>` : ''}</td>
      <td><input type="text" data-v dir="auto" value="${esc(v.v || '')}" style="width:120px" ${locked ? 'disabled' : ''}></td>
      <td class="keep"><span class="seg" data-r="${v.r || ''}">${Object.entries(TS_RES).map(([k, a]) => `<button type="button" data-s="${k}" class="${v.r === k ? 'on ' + a[1] : ''}" title="${a[0]}" ${locked ? 'disabled' : ''}>${k === 'NA' ? 'N/A' : a[2]}</button>`).join('')}</span></td>
      <td><input type="text" data-rm dir="auto" value="${esc(v.rm || '')}" style="width:140px" ${locked ? 'disabled' : ''}></td></tr>`; };
  const measHtml = () => (t.meas || []).map((mt, mi) => { const cols = mt.cols, auto = /^(ردیف|No\.?)$/.test(cols[0]); const labels = mt.labels || null;
    const data = x.meas[mi] && x.meas[mi].length ? x.meas[mi] : Array.from({ length: labels ? labels.length : Math.min(mt.rows || 3, 12) }, (_, i) => labels ? [labels[i]] : []);
    return `<div class="sec-title">${esc(mt.t || 'جدول اندازه‌گیری ' + (mi + 1))}</div><div class="tbl-wrap" style="max-height:none"><table class="tbl grid-ed" data-mi="${mi}"><thead><tr>${cols.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
      ${data.map((r, ri) => `<tr>${cols.map((h, ci) => ci === 0 && auto && !labels ? `<td class="c">${ri + 1}</td>` : `<td><input type="text" dir="auto" data-c="${ci}" value="${esc(r[ci] || '')}" style="width:${ci === 0 && labels ? 180 : 90}px" ${locked || (ci === 0 && labels) ? 'readonly' : ''}></td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${!labels && !locked ? `<button class="btn sm" data-addrow="${mi}">＋ ردیف</button>` : ''}`; }).join('');
  const logHtml = () => { const cols = t.cols || [], rows = x.rows.length ? x.rows : Array.from({ length: Math.min(t.rows || 8, 10) }, () => []);
    return `<div class="tbl-wrap" style="max-height:none"><table class="tbl grid-ed" id="tsLog"><thead><tr>${cols.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
      ${rows.map((r, ri) => `<tr>${cols.map((h, ci) => ci === 0 && /^No/.test(h) ? `<td class="c">${ri + 1}</td>` : `<td><input type="text" dir="auto" data-c="${ci}" value="${esc(r[ci] || '')}" style="width:${h.length > 25 ? 200 : 90}px" ${locked ? 'readonly' : ''}></td>`).join('')}</tr>`).join('')}</tbody></table></div>${locked ? '' : '<button class="btn sm" id="tsLogAdd">＋ ردیف</button>'}`; };
  const secsSel = t.type === 'check' && t.secs.length > 1 ? `<details class="mt"><summary class="sub">محدوده آیتم‌ها (${x.sel && x.sel.length ? x.sel.length + ' بخش از ' + t.secs.length : 'همه بخش‌ها'})</summary>${t.secs.map((s, i) => chk('tsSec' + i, !x.sel.length || x.sel.includes(i), esc(s.t || 'بخش ' + (i + 1)), locked ? 'disabled' : '')).join('<br>')}<div><button class="btn sm mt" id="tsSecApply">اعمال محدوده</button></div></details>` : '';
  const m = openModal(`${modalHead(`${esc(t.code)} ${x.serial ? `<span class="ltr mono sub">${esc(x.serial)}</span>` : ''}`, `${esc(t.fa || '')}${t.en ? ` · <span class="ltr">${esc(t.en)}</span>` : ''}`, badge(...TS_STATUS[x.status || 'draft']))}
  <div class="modal-body">
    ${x.client ? `<div class="${x.client.agree ? 'infobox' : 'warnbox'}">👤 ${x.client.agree ? 'تأیید' : 'اعتراض'} مشتری: ${esc(x.client.name)} · ${stamp(x.client.at)}${x.client.comment ? ' — ' + esc(x.client.comment) : ''}</div>` : ''}
    <div class="grid">${fld('تاریخ آزمون', jdInp('tsDate', x.date, locked ? 'disabled' : ''))}${fld('کد تجهیز / محدوده / Tag', inp('tsTag', x.tag, locked ? 'disabled' : ''), 'span2')}${fld('موقعیت', inp('tsLoc', x.location, locked ? 'disabled' : ''))}
      ${fld('دما و رطوبت محیط', inp('tsAmb', x.ambient, locked ? 'disabled' : ''))}${fld('دستگاه‌های آزمون (مدل / سریال / اعتبار کالیبراسیون)', inp('tsInst', x.instruments, locked ? 'disabled' : ''), 'span3')}
      ${(t.hdr || []).filter(h => !/Instruments|Ambient|Test Date/.test(h)).map((h, i) => fld(esc(h), inp('tsH' + i, x.hdr[h] || '', locked ? 'disabled' : ''))).join('')}</div>
    ${t.note ? `<div class="infobox mt" style="white-space:pre-wrap">📏 ${esc(t.note)}</div>` : ''}${secsSel}
    ${t.type === 'check' ? `<div class="row mt"><span class="sub">اعمال سریع:</span><button class="btn sm" id="tsAllP" ${locked ? 'disabled' : ''}>✓ همه موارد خالی = قبول</button><span class="spacer"></span><span class="sub" id="tsSum"></span></div>
    <div class="tbl-wrap" style="max-height:none"><table class="tbl ts-tbl"><thead><tr><th>#</th><th>شرح بازرسی / آزمون</th><th>مرجع / معیار پذیرش</th><th>روش / نقطه</th><th>مقدار ثبت‌شده</th><th>نتیجه</th><th>ملاحظات</th></tr></thead><tbody>
    ${t.secs.map((s, si) => { const its = items.filter(o => o.si === si); return its.length ? `<tr class="secrow"><td colspan="7"><b>${esc(s.t || '')}</b></td></tr>${its.map(itemRow).join('')}` : ''; }).join('')}</tbody></table></div>` : ''}
    ${t.type === 'log' ? logHtml() : ''}${measHtml()}
    <div class="sec-title">نتیجه و امضاها</div><div class="grid">
      ${fld('نتیجه کلی', sel('tsOut', [['', '—'], ...Object.entries(TS_OUTCOME)], x.outcome, locked ? 'disabled' : ''), 'span2')}${fld('مجری (پیمانکار)', inp('tsSx', x.sign.exec, locked ? 'disabled' : ''))}${fld('بازرس تاپیک', inp('tsSt', x.sign.tapik, locked ? 'disabled' : ''))}
      ${fld('مشاور', inp('tsSc', x.sign.consult, locked ? 'disabled' : ''))}${fld('ملاحظات / نواقص', txt('tsCom', x.comments, 2, locked ? 'disabled' : ''), 'span3')}</div>
    <div id="tsFiles" class="mt"></div>
  </div>
  <div class="modal-foot">${locked ? '' : `<button class="btn primary" id="tsSave">ذخیره</button><button class="btn gold" id="tsIssue">📨 ذخیره و ارسال برای تأیید مشتری</button>`}
    <button class="btn" id="tsPrint">🖨 چاپ</button>${t.type === 'check' && !locked ? '<button class="btn" id="tsPunch">📌 مردودها → پانچ‌لیست</button>' : ''}${kindOf(c).qc && !isNew ? '<button class="btn" id="tsNcr">⚠ NCR</button>' : ''}
    ${!isNew && !locked ? '<button class="btn danger" id="tsDel">حذف</button>' : ''}${locked ? '<button class="btn" id="tsReopen">↺ بازگشایی</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'xl' });
  if (x.docId) docFilesSection(m, 'tsFiles', x.docId, 'فایل‌های امضاشده / تصاویر');
  const sumEl = () => { if (!$('#tsSum', m)) return; readRes(); const s = tsStats(x); $('#tsSum', m).innerHTML = `کل: ${s.total} · ✓ ${s.P} · <b style="color:var(--bad)">✗ ${s.F}</b> · N/A ${s.NA} · باقی‌مانده ${s.open}${s.hold ? ` · نقاط توقف (H): ${s.hold}` : ''}`; };
  $$('.seg', m).forEach(seg => $$('button', seg).forEach(b => b.onclick = () => { const on = seg.dataset.r === b.dataset.s; seg.dataset.r = on ? '' : b.dataset.s; $$('button', seg).forEach(y => y.className = !on && y === b ? 'on ' + TS_RES[y.dataset.s][1] : ''); b.closest('tr').classList.toggle('od', seg.dataset.r === 'F'); sumEl(); }));
  const readRes = () => $$('tr[data-k]', m).forEach(tr => { const k = tr.dataset.k, r = $('.seg', tr).dataset.r, v = $('[data-v]', tr).value.trim(), rm = $('[data-rm]', tr).value.trim(); if (r || v || rm) x.res[k] = { r, v, rm }; else delete x.res[k]; });
  const readMeas = () => { (t.meas || []).forEach((mt, mi) => { const tb = $(`table[data-mi="${mi}"]`, m); if (!tb) return; x.meas[mi] = $$('tbody tr', tb).map(tr => { const r = []; $$('input[data-c]', tr).forEach(i => r[+i.dataset.c] = i.value.trim()); return r; }).filter(r => r.some(Boolean)); if (mt.labels) x.meas[mi] = $$('tbody tr', tb).map(tr => { const r = []; $$('input[data-c]', tr).forEach(i => r[+i.dataset.c] = i.value.trim()); return r; }); });
    if (t.type === 'log') x.rows = $$('#tsLog tbody tr', m).map(tr => { const r = []; $$('input[data-c]', tr).forEach(i => r[+i.dataset.c] = i.value.trim()); return r; }).filter(r => r.some(Boolean)); };
  $$('[data-addrow]', m).forEach(b => b.onclick = () => { const tb = $(`table[data-mi="${b.dataset.addrow}"] tbody`, m); const tr = tb.lastElementChild.cloneNode(true); $$('input', tr).forEach(i => i.value = ''); const f = tr.firstElementChild; if (!f.querySelector('input')) f.textContent = tb.children.length + 1; tb.appendChild(tr); });
  if ($('#tsLogAdd', m)) $('#tsLogAdd', m).onclick = () => { const tb = $('#tsLog tbody', m); const tr = tb.lastElementChild.cloneNode(true); $$('input', tr).forEach(i => i.value = ''); const f = tr.firstElementChild; if (!f.querySelector('input')) f.textContent = tb.children.length + 1; tb.appendChild(tr); };
  if ($('#tsAllP', m)) $('#tsAllP', m).onclick = () => { $$('.seg', m).forEach(seg => { if (!seg.dataset.r) { seg.dataset.r = 'P'; $$('button', seg).forEach(y => y.className = y.dataset.s === 'P' ? 'on done' : ''); } }); sumEl(); };
  if ($('#tsSecApply', m)) $('#tsSecApply', m).onclick = async () => { collect(); x.sel = t.secs.map((s, i) => cOf('tsSec' + i, m) ? i : -1).filter(i => i >= 0); if (x.sel.length === t.secs.length) x.sel = []; await save(false, true); closeModal(); openTest(c, x.id); };
  sumEl();
  const collect = () => {
    readRes(); readMeas();
    Object.assign(x, { tag: vOf('tsTag', m), location: vOf('tsLoc', m), ambient: vOf('tsAmb', m), instruments: vOf('tsInst', m), outcome: vOf('tsOut', m), comments: vOf('tsCom', m), sign: { exec: vOf('tsSx', m), tapik: vOf('tsSt', m), consult: vOf('tsSc', m) } });
    (t.hdr || []).filter(h => !/Instruments|Ambient|Test Date/.test(h)).forEach((h, i) => { const v = vOf('tsH' + i, m); if (v) x.hdr[h] = v; else delete x.hdr[h]; });
  };
  const save = async (issue, silent) => {
    if (!locked) { const dt = jOf('tsDate', m); if (dt === null) { toast('تاریخ نامعتبر', 'err'); return false; } collect(); x.date = dt || todayIso(); }
    if (!x.docId) { const d = createDoc({ prj: c.prj, typ: 'TST', date: x.date, title: tsTitle(t, x), party: ctrName(c), status: 'Draft', disc: 'Q', links: { contractId: c.id, formKind: 'TS', formTab: 'tests', formId: x.id } }); x.docId = d.id; x.serial = d.docNo; }
    const d = docById(x.docId); if (d) { d.title = tsTitle(t, x); d.date = x.date; }
    if (issue) { x.status = 'issued'; x.issued = nowIso(); delete x.client; if (d) { d.status = 'Issued'; d.shared = true; } }
    x.updated = nowIso();
    const i = c.tests.findIndex(y => y.id === x.id); if (i >= 0) c.tests[i] = x; else c.tests.push(x);
    if (x.pmId) { const p = (c.pmPlan || []).find(y => y.id === x.pmId); if (p && (!p.last || x.date > p.last)) p.last = x.date; }
    await saveCtr(c, (issue ? 'ارسال تست‌شیت ' : 'ذخیره تست‌شیت ') + (x.serial || t.code));
    if (issue) notifyCustomer(c, 'tech', `تست‌شیت ${x.serial} برای تأیید`, `تست‌شیت ${tsTitle(t, x)} (${x.serial}) در پورتال برای بررسی و تأیید شما قرار گرفت.`);
    if (!silent) toast(issue ? 'ارسال شد؛ مشتری در پورتال تأیید می‌کند' : 'ذخیره شد', 'ok');
    return true;
  };
  if ($('#tsSave', m)) $('#tsSave', m).onclick = async () => { if (await save(false)) { closeModal(); route(); openTest(c, x.id); } };
  if ($('#tsIssue', m)) $('#tsIssue', m).onclick = async () => { if (await save(true)) { closeModal(); route(); } };
  $('#tsPrint', m).onclick = async () => { if (!locked) { if (!(await save(false, true))) return; } printTest(c, x); };
  if ($('#tsPunch', m)) $('#tsPunch', m).onclick = async () => {
    if (!(await save(false, true))) return; const fails = tsItems(t, x).filter(o => (x.res[o.key] || {}).r === 'F');
    if (!fails.length) return toast('آیتم مردودی وجود ندارد', 'err');
    const P = c.punch; let n = 0;
    fails.forEach(o => { const src = x.id + ':' + o.key; if (P.items.some(y => y.src === src)) return; const v = x.res[o.key];
      P.items.push({ id: uid(), src, loc: x.tag || x.location || '', desc: `[${x.serial || t.code} #${o.it.n}] ${o.it.fa || o.it.en}${v.v ? ' — مقدار: ' + v.v : ''}${v.rm ? ' — ' + v.rm : ''}`, cat: o.it.ip === 'H' || /الزامی/.test(o.it.imp || '') ? 'A' : 'B', resp: 'پیمانکار', due: addDays(todayIso(), 7), closed: '', contractorNote: '', verified: false }); n++; });
    if (!P.docId && n) { const nd = qcDoc(c, 'F06', todayIso(), 'پانچ‌لیست' + (P.scope ? ' – ' + P.scope : ''), 'punch'); P.docId = nd.id; }
    await saveCtr(c, 'انتقال موارد مردود به پانچ‌لیست'); toast(n ? n + ' مورد به پانچ‌لیست اضافه شد' : 'قبلاً منتقل شده‌اند', 'ok');
  };
  if ($('#tsNcr', m)) $('#tsNcr', m).onclick = () => { closeModal(); openNcr(c, null, { date: x.date, location: x.tag || x.location }); };
  if ($('#tsDel', m)) $('#tsDel', m).onclick = async () => { if (!confirm('این تست‌شیت حذف شود؟ (سند DCC آن باطل می‌شود)')) return; c.tests = c.tests.filter(y => y.id !== x.id); const d = docById(x.docId); if (d) { d.status = 'Void'; audit(d, 'ابطال تست‌شیت'); } await saveCtr(c, 'حذف تست‌شیت'); closeModal(); route(); };
  if ($('#tsReopen', m)) $('#tsReopen', m).onclick = async () => { if (!confirm('تست‌شیت تأییدشده بازگشایی شود؟ تأیید مشتری حذف می‌شود.')) return; const y = c.tests.find(z => z.id === x.id); y.status = 'draft'; y.reopened = nowIso(); delete y.client; await saveCtr(c, 'بازگشایی تست‌شیت'); closeModal(); openTest(c, x.id); };
}

/* ---------------------------------------------------------------- print / read-only view */
function tsBodyHtml(c, x, forPrint = true) {
  const t = tplById(x.tpl); if (!t) return '';
  const s = tsStats(x), items = tsItems(t, x);
  const hd = [['Contract / قرارداد', c ? c.no : ''], ['Project / پروژه', c ? ((proj(c.prj) || {}).nameFa || c.prj) : ''], ['Client / کارفرما', c ? (c.info.employer || '') : ''], ['Contractor / پیمانکار', c ? ctrName(c) : ''],
    ['Equipment / Tag', x.tag], ['Location / موقعیت', x.location], ['Test Date / تاریخ', jStr(x.date)], ['Ambient / دما و رطوبت', x.ambient], ...Object.entries(x.hdr || {}), ['Test Instruments / دستگاه‌ها', x.instruments]].filter(r => r[1]);
  let h = `<h1>${esc(t.fa || t.en)}${t.fa && t.en ? `<div class="ltr" style="font-size:10.5pt;color:#444">${esc(t.en)}</div>` : ''}</h1>
  <table class="kv">${Array.from({ length: Math.ceil(hd.length / 2) }, (_, i) => `<tr>${[hd[2 * i], hd[2 * i + 1]].map(r => r ? `<td class="k">${esc(r[0])}</td><td>${esc(r[1])}</td>` : '<td></td><td></td>').join('')}</tr>`).join('')}</table>
  ${t.note ? `<div class="box" style="margin-top:6px;font-size:9pt">${esc(t.note)}</div>` : ''}`;
  if (t.type === 'check') {
    h += `<table class="g" style="margin-top:8px"><thead><tr><th>#</th><th>Inspection / Test Item — شرح</th><th>Reference / Criteria</th><th>Meth</th><th>I.P.</th><th>Measured</th><th>Result</th><th>Remarks</th></tr></thead><tbody>`;
    t.secs.forEach((sc, si) => { const its = items.filter(o => o.si === si); if (!its.length) return; h += `<tr><td colspan="8" style="background:#eef2f7"><b>${esc(sc.t || '')}</b></td></tr>`;
      its.forEach(o => { const v = x.res[o.key] || {}, it = o.it; h += `<tr><td class="c">${esc(it.n || '')}</td><td>${esc(it.fa || '')}${it.fa && it.en ? '<br>' : ''}<span class="ltr" style="font-size:8.5pt;color:#444">${esc(it.en || '')}</span></td>
        <td style="font-size:8.5pt">${it.ref ? `<span class="ltr">${esc(it.ref)}</span><br>` : ''}${esc(it.crit || '')}${it.per ? '<br>⏱ ' + esc(it.per) : ''}${it.imp ? '<br>' + esc(it.imp) : ''}</td><td class="c">${esc(it.meth || '')}</td><td class="c"><b>${esc(it.ip || '')}</b></td>
        <td>${esc(v.v || '')}</td><td class="c" style="${v.r === 'F' ? 'color:#b00;font-weight:700' : ''}">${v.r ? (v.r === 'NA' ? 'N/A' : v.r === 'P' ? '✓ Pass' : '✗ Fail') : ''}</td><td>${esc(v.rm || '')}</td></tr>`; }); });
    h += `</tbody></table><table class="g" style="margin-top:6px"><tr><th>Total</th><th>Hold points</th><th>Pass</th><th>Fail</th><th>N/A</th><th>Open</th></tr><tr><td class="c">${s.total}</td><td class="c">${s.hold}</td><td class="c">${s.P}</td><td class="c"><b>${s.F}</b></td><td class="c">${s.NA}</td><td class="c">${s.open}</td></tr></table>`;
  }
  if (t.type === 'log') { const cols = t.cols || []; h += `<table class="g" style="margin-top:8px"><thead><tr>${cols.map(c2 => `<th style="font-size:8.5pt">${esc(c2)}</th>`).join('')}</tr></thead><tbody>${(x.rows || []).map((r, ri) => `<tr>${cols.map((h2, ci) => `<td style="font-size:9pt">${ci === 0 && /^No/.test(h2) ? ri + 1 : esc(r[ci] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`; }
  if (t.type === 'ref') h += `<table class="g" style="margin-top:8px"><thead><tr>${t.cols.map(c2 => `<th>${esc(c2)}</th>`).join('')}</tr></thead><tbody>${t.data.map(r => `<tr>${r.map(v => `<td style="font-size:9pt">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  (t.meas || []).forEach((mt, mi) => { const rows = (x.meas || {})[mi] || []; if (!rows.length && forPrint === 'view') return; const auto = /^(ردیف|No\.?)$/.test(mt.cols[0]) && !mt.labels;
    const data = rows.length ? rows : Array.from({ length: mt.labels ? mt.labels.length : 4 }, (_, i) => mt.labels ? [mt.labels[i]] : []);
    h += `<h2>${esc(mt.t || 'اندازه‌گیری‌ها')}</h2><table class="g"><thead><tr>${mt.cols.map(c2 => `<th style="font-size:8.5pt">${esc(c2)}</th>`).join('')}</tr></thead><tbody>${data.map((r, ri) => `<tr>${mt.cols.map((_, ci) => `<td style="font-size:9pt">${ci === 0 && auto ? ri + 1 : esc(r[ci] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`; });
  if (t.type !== 'ref') {
    h += `<table class="kv" style="margin-top:8px"><tr><td class="k">نتیجه کلی / Result</td><td>${x.outcome ? Object.entries(TS_OUTCOME).map(([k, v]) => `${cbx(x.outcome === k)} ${v}`).join('&nbsp;&nbsp; ') : '—'}</td></tr>${x.comments ? `<tr><td class="k">ملاحظات / نواقص</td><td style="white-space:pre-wrap">${esc(x.comments)}</td></tr>` : ''}</table>
    <table class="g sig"><tr><th>Executed by (Contractor) / مجری</th><th>Witnessed by TAPIK / بازرس تاپیک</th><th>Reviewed by Consultant / مشاور</th><th>Approved by Client / کارفرما</th></tr>
    <tr style="height:70px"><td>${esc((x.sign || {}).exec || '')}</td><td>${esc((x.sign || {}).tapik || '')}</td><td>${esc((x.sign || {}).consult || '')}</td><td>${x.client ? `${esc(x.client.name)}<br><span class="stamp">${x.client.agree ? 'تأیید آنلاین' : 'اعتراض آنلاین'}</span><br><span style="font-size:8.5pt">${stamp(x.client.at)}</span>${x.client.comment ? '<br>' + esc(x.client.comment) : ''}` : ''}</td></tr></table>`;
  }
  return h;
}
function printTest(c, x) { const t = tplById(x.tpl); printPage(tsTitle(t, x), tsBodyHtml(c, x), { code: x.serial || t.code, landscape: true }); }
function printTemplate(t) { if (!t) return; printPage(t.code, tsBodyHtml(null, { tpl: t.id, res: {}, hdr: {}, meas: {}, rows: [], sign: {} }), { code: t.code, landscape: true }); }

/* ---------------------------------------------------------------- PM plan (periodic maintenance) */
const PM_INTERVALS = [[7, 'هفتگی'], [30, 'ماهانه'], [90, 'سه‌ماهه'], [180, 'شش‌ماهه'], [365, 'سالانه'], [730, 'دوساله'], [1095, 'سه‌ساله'], [1825, 'پنج‌ساله'], [0, 'رویدادمحور / به درخواست']];
const pmIntervalGuess = s => /روزانه|هفتگی/.test(s) ? 7 : /ماهانه|سه‌ماهه/.test(s) ? 90 : /۵ تا ۶|پنج|Overhaul/.test(s) ? 1825 : /۲ تا ۳/.test(s) ? 730 : /سالانه/.test(s) ? 365 : 0;
const pmDue = (c, p) => !+p.interval ? '' : p.last ? addDays(p.last, +p.interval) : (p.start || c.info.startDate || todayIso());
function wsPm(body, c) {
  const t = todayIso(), plan = (c.pmPlan || []).map(p => ({ p, due: pmDue(c, p), tpl: tplById(p.tpl) }));
  plan.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const od = plan.filter(o => o.due && o.due < t).length, soon = plan.filter(o => o.due && o.due >= t && daysBetween(t, o.due) <= 30).length;
  body.innerHTML = `<div class="tiles"><div class="tile"><div class="v">${plan.length}</div><div class="l">ردیف برنامه PM</div></div><div class="tile bad"><div class="v">${od}</div><div class="l">سررسید گذشته</div></div><div class="tile warn"><div class="v">${soon}</div><div class="l">۳۰ روز آینده</div></div></div>
  <div class="toolbar"><button class="btn primary" id="pmGen">⚙ تولید برنامه از الگو</button><button class="btn" id="pmAdd">＋ ردیف دستی</button><span class="sub">هر ردیف = یک تجهیز × یک دوره تست؛ «اجرا» تست‌شیت همان دوره را باز می‌کند و تاریخ آخرین انجام به‌روز می‌شود.</span></div>
  ${plan.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>تجهیز / Tag</th><th>الگو</th><th>بخش / دوره</th><th>تناوب</th><th>آخرین انجام</th><th>سررسید بعدی</th><th>تست‌ها</th><th></th></tr></thead><tbody>
  ${plan.map(({ p, due, tpl }) => `<tr data-id="${p.id}"><td><b>${esc(p.equip)}</b></td><td class="ltr mono">${esc(tpl ? tpl.code : p.tpl)}</td><td>${esc(p.sec !== '' && p.sec != null && tpl && tpl.secs[p.sec] ? tpl.secs[p.sec].t : 'همه بخش‌ها')}</td>
    <td>${esc((PM_INTERVALS.find(i => i[0] === +p.interval) || [0, p.interval + ' روز'])[1])}</td><td class="ltr">${jStr(p.last) || '—'}</td><td class="ltr ${due && due < t ? 'overdue' : ''}">${jStr(due) || '—'}${due && due < t ? ' ⚠' : ''}</td>
    <td class="c">${(c.tests || []).filter(x => x.pmId === p.id).length || ''}</td><td class="keep"><button class="btn sm gold" data-run="${p.id}">▶ اجرا</button> <button class="btn sm" data-ed="${p.id}">✎</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">برنامه‌ای تعریف نشده است. «تولید برنامه از الگو» را بزنید.</div>'}`;
  $('#pmGen').onclick = () => pmGenerate(c);
  $('#pmAdd').onclick = () => pmEdit(c, null);
  $$('[data-ed]', body).forEach(b => b.onclick = e => { e.stopPropagation(); pmEdit(c, b.dataset.ed); });
  $$('[data-run]', body).forEach(b => b.onclick = e => { e.stopPropagation(); const p = c.pmPlan.find(y => y.id === b.dataset.run); openTest(c, null, { tpl: p.tpl, tag: p.equip, sel: p.sec !== '' && p.sec != null ? [+p.sec] : [], pmId: p.id }); });
}
function pmTplOpts(c) { const libs = kindLibs(c); return allTpl().filter(t => t.type === 'check' && libs.includes(t.lib)).map(t => [t.id, `${t.code} – ${t.fa || t.en}`]); }
function pmGenerate(c) {
  const m = openModal(`${modalHead('تولید برنامه PM از الگو')}<div class="modal-body"><div class="grid">
    ${fld('الگوی تست دوره‌ای', sel('pgT', pmTplOpts(c), 'MV-PER'), 'span4')}
    ${fld('تجهیزات (هر خط یک Tag، مثلاً: MV-SWG-01 / Feeder 3)', txt('pgE', '', 4), 'span4')}
    ${fld('تاریخ شروع برنامه', jdInp('pgS', c.info.startDate || todayIso()))}${fld('روش', sel('pgM', [['sec', 'یک ردیف برای هر بخش/دوره الگو (تناوب از عنوان بخش)'], ['all', 'یک ردیف برای کل الگو']], 'sec'), 'span3')}</div>
    <div class="sub mt">در الگوی «تست‌های دوره‌ای تابلو MV» بخش‌ها بر اساس دوره (هفتگی، سه‌ماهه، سالانه، ۲–۳ سال، ۵–۶ سال، رویدادمحور) تفکیک شده‌اند.</div></div>
  <div class="modal-foot"><button class="btn primary" id="pgGo">تولید</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`);
  $('#pgGo', m).onclick = async () => {
    const t = tplById(vOf('pgT', m)), eq = vOf('pgE', m).split('\n').map(s => s.trim()).filter(Boolean), st = jOf('pgS', m);
    if (!eq.length) return toast('حداقل یک تجهیز وارد کنید', 'err'); if (st === null) return toast('تاریخ نامعتبر', 'err');
    eq.forEach(e => { if (vOf('pgM', m) === 'all') c.pmPlan.push({ id: uid(), equip: e, tpl: t.id, sec: '', interval: 365, start: st, last: '' });
      else t.secs.forEach((s, i) => c.pmPlan.push({ id: uid(), equip: e, tpl: t.id, sec: i, interval: pmIntervalGuess(s.t), start: st, last: '' })); });
    await saveCtr(c, 'تولید برنامه PM'); toast('برنامه ایجاد شد', 'ok'); closeModal(); route();
  };
}
function pmEdit(c, id) {
  const p = id ? c.pmPlan.find(y => y.id === id) : { equip: '', tpl: 'MV-PER', sec: '', interval: 365, start: c.info.startDate || todayIso(), last: '' };
  const secOpts = tid => { const t = tplById(tid); return [['', 'همه بخش‌ها'], ...((t && t.secs) || []).map((s, i) => [i, s.t || 'بخش ' + (i + 1)])]; };
  const m = openModal(`${modalHead(id ? 'ویرایش ردیف PM' : 'ردیف PM جدید')}<div class="modal-body"><div class="grid">
    ${fld('تجهیز / Tag', inp('peE', p.equip), 'span2')}${fld('تناوب', sel('peI', PM_INTERVALS.map(([d, l]) => [d, l]), +p.interval))}${fld('آخرین انجام', jdInp('peL', p.last))}
    ${fld('الگو', sel('peT', pmTplOpts(c), p.tpl), 'span4')}${fld('بخش / دوره الگو', sel('peS', secOpts(p.tpl), p.sec), 'span3')}${fld('شروع برنامه', jdInp('peSt', p.start))}</div></div>
  <div class="modal-foot"><button class="btn primary" id="peSave">ذخیره</button>${id ? '<button class="btn danger" id="peDel">حذف</button>' : ''}<span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`);
  $('#peT', m).onchange = () => { $('#peS', m).outerHTML = sel('peS', secOpts(vOf('peT', m)), ''); };
  $('#peSave', m).onclick = async () => { const l = jOf('peL', m), s = jOf('peSt', m); if (l === null || s === null) return toast('تاریخ نامعتبر', 'err'); if (!vOf('peE', m)) return toast('تجهیز را وارد کنید', 'err');
    Object.assign(p, { equip: vOf('peE', m), interval: +vOf('peI', m), last: l, tpl: vOf('peT', m), sec: vOf('peS', m) === '' ? '' : +vOf('peS', m), start: s }); if (!id) { p.id = uid(); c.pmPlan.push(p); }
    await saveCtr(c, 'برنامه PM'); closeModal(); route(); };
  if ($('#peDel', m)) $('#peDel', m).onclick = async () => { c.pmPlan = c.pmPlan.filter(y => y.id !== id); await saveCtr(c, 'حذف ردیف PM'); closeModal(); route(); };
}
