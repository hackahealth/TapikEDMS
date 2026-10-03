'use strict';
/* =====================================================================
   DCC / EDMS — document register, revisions with retained files,
   review codes, transmittals, audit trail
   ===================================================================== */
let dfilt = Object.assign({ q: '', prj: '', typ: '', disc: '', st: '', yr: '', rc: '', sort: 'date', dir: -1 }, lsGet('dfilt', {}));
const purposeFa = c => ((S().purposes.find(p => p.code === c) || {}).fa || c || '');
const reviewFa = c => ((S().reviewCodes.find(p => p.code === c) || {}).fa || c || '');
const reviewCls = c => ({ A: 'done', B: 'done', C: 'open', D: 'bad', I: 'info' }[c] || '');

function filteredDocs() {
  const q = faDigits(dfilt.q).trim().toLowerCase();
  const list = db.docs.filter(d => {
    if (dfilt.prj && d.prj !== dfilt.prj) return false;
    if (dfilt.typ === '__eng' && !isEng(d.typ)) return false;
    if (dfilt.typ && dfilt.typ !== '__eng' && d.typ !== dfilt.typ) return false;
    if (dfilt.disc && d.disc !== dfilt.disc) return false;
    if (dfilt.st === '__open' && statusKind(d.status) !== 'open') return false;
    if (dfilt.st === '__overdue' && !isOverdue(d)) return false;
    if (dfilt.st && !dfilt.st.startsWith('__') && d.status !== dfilt.st) return false;
    if (dfilt.rc) { const r = curRev(d).review; if (dfilt.rc === '__none' ? r : (!r || r.code !== dfilt.rc)) return false; }
    if (dfilt.yr && String((isoToJ(d.date) || {}).jy) !== dfilt.yr) return false;
    if (q) {
      const p = proj(d.prj) || {};
      const hay = [d.docNo, d.clientNo, d.title, d.party, d.theirRef, d.refDoc, d.remarks, d.preparedBy, p.client, p.nameFa, p.nameEn, ...d.revisions.flatMap(r => r.files.map(f => f.name))].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const k = dfilt.sort, dir = dfilt.dir;
  const val = d => k === 'date' ? d.date + (d.created || '') : k === 'att' ? sum(d.revisions, r => r.files.length) : k === 'due' ? (d.due || '') : String(d[k] ?? '').toLowerCase();
  list.sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * dir; });
  return list;
}

function renderDocs(main) {
  const years = [...new Set(db.docs.map(d => (isoToJ(d.date) || {}).jy).filter(Boolean))].sort((a, b) => b - a);
  const o = (v, l, cur) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`;
  main.innerHTML = `
  <div class="toolbar">
    <button class="btn primary" id="btnNew">＋ سند جدید</button>
    <button class="btn" id="btnTrn">📨 ترانسمیتال جدید</button>
    <input type="search" id="fq" placeholder="جستجو: شماره، عنوان، گیرنده، نام فایل…" value="${esc(dfilt.q)}">
    <select id="fprj"><option value="">همه پروژه‌ها</option>${db.projects.map(p => o(p.code, `${p.code} — ${p.nameFa || p.nameEn}`, dfilt.prj)).join('')}</select>
    <select id="ftyp"><option value="">همه انواع</option>${o('__eng', '⚙ فقط اسناد مهندسی', dfilt.typ)}${db.types.map(t => o(t.code, `${t.code} — ${t.nameFa}`, dfilt.typ)).join('')}</select>
    <select id="fdisc"><option value="">همه دیسیپلین‌ها</option>${S().disciplines.map(x => o(x.code, `${x.code} — ${x.fa}`, dfilt.disc)).join('')}</select>
    <select id="fst"><option value="">همه وضعیت‌ها</option>${o('__open', '◔ باز / در انتظار', dfilt.st)}${o('__overdue', '⚠ مهلت گذشته', dfilt.st)}${db.statuses.map(s => o(s.code, s.fa, dfilt.st)).join('')}</select>
    <select id="frc"><option value="">همه کدهای بررسی</option>${o('__none', 'بدون نتیجه بررسی', dfilt.rc)}${S().reviewCodes.map(r => o(r.code, r.fa, dfilt.rc)).join('')}</select>
    <select id="fyr"><option value="">همه سال‌ها</option>${years.map(y => o(String(y), String(y), dfilt.yr)).join('')}</select>
    <button class="btn" id="btnClear" title="پاک کردن فیلترها">✕</button>
    <button class="btn" id="btnCsv">⬇ CSV</button>
  </div>
  <div id="docTable"></div>`;
  $('#btnNew').onclick = () => openDoc(null);
  $('#btnTrn').onclick = () => openTransmittal(null, { prj: dfilt.prj });
  const upd = () => { lsSet('dfilt', dfilt); drawDocTable(); };
  $('#fq').oninput = e => { dfilt.q = e.target.value; upd(); };
  for (const [id, k] of [['fprj', 'prj'], ['ftyp', 'typ'], ['fdisc', 'disc'], ['fst', 'st'], ['frc', 'rc'], ['fyr', 'yr']]) $('#' + id).onchange = e => { dfilt[k] = e.target.value; upd(); };
  $('#btnClear').onclick = () => { dfilt = { q: '', prj: '', typ: '', disc: '', st: '', yr: '', rc: '', sort: dfilt.sort, dir: dfilt.dir }; lsSet('dfilt', dfilt); renderDocs(main); };
  $('#btnCsv').onclick = exportDocsCsv;
  drawDocTable();
}
function drawDocTable() {
  const el = $('#docTable'); if (!el) return;
  const list = filteredDocs();
  const cols = [['docNo', 'شماره سند'], ['date', 'تاریخ'], ['prj', 'پروژه'], ['typ', 'نوع'], ['title', 'عنوان'], ['party', 'گیرنده / فرستنده'], ['rc', 'هدف / بررسی'], ['status', 'وضعیت'], ['due', 'مهلت'], ['att', '📎']];
  const arrow = k => dfilt.sort === k ? `<span class="arr">${dfilt.dir > 0 ? '▲' : '▼'}</span>` : '';
  if (!db.docs.length) { el.innerHTML = `<div class="card empty">هنوز سندی ثبت نشده است.</div>`; return; }
  el.innerHTML = `<div class="count">${list.length} از ${db.docs.length} سند</div>
  <div class="tbl-wrap"><table class="tbl"><thead><tr>${cols.map(([k, l]) => `<th data-k="${k}">${l} ${arrow(k)}</th>`).join('')}</tr></thead><tbody>
  ${list.slice(0, 1500).map(d => {
    const vd = statusKind(d.status) === 'void', od = isOverdue(d), r = curRev(d);
    return `<tr data-id="${d.id}" class="${vd ? 'void' : ''}">
      <td class="docno-cell"><span class="ltr mono">${esc(d.docNo)}</span>${d.rev !== '' ? `<span class="rev ltr">${esc(revLabel(d.rev))}</span>` : ''}${d.clientNo ? `<div class="sub ltr mono" title="شماره کارفرما">${esc(d.clientNo)}</div>` : ''}</td>
      <td><span class="ltr">${jStr(d.date)}</span></td>
      <td><b class="ltr">${esc(d.prj)}</b></td>
      <td><span class="ltr">${esc(d.typ)}</span>${d.disc ? `<span class="sub ltr"> ·${esc(d.disc)}</span>` : ''}</td>
      <td class="wide">${d.links && d.links.contractId && docShared(d) ? '<span title="قابل مشاهده در پورتال مشتری">👁 </span>' : ''}${esc(d.title)}${d.refDoc ? `<div class="sub">مرجع: <span class="ltr mono">${esc(d.refDoc)}</span></div>` : ''}</td>
      <td>${esc(d.party)}</td>
      <td class="keep">${r.purpose ? `<span class="badge ltr">${esc(r.purpose)}</span>` : ''} ${r.review ? `<span class="badge ${reviewCls(r.review.code)} ltr">${esc(r.review.code)}</span>` : ''}</td>
      <td class="keep">${statusBadge(d.status)}</td>
      <td class="${od ? 'overdue' : ''}">${d.due ? `<span class="ltr">${jStr(d.due)}</span>${od ? ' ⚠' : ''}` : ''}</td>
      <td class="keep">${sum(d.revisions, x => x.files.length) || ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
  $$('th[data-k]', el).forEach(th => th.onclick = () => { const k = th.dataset.k; if (dfilt.sort === k) dfilt.dir *= -1; else { dfilt.sort = k; dfilt.dir = k === 'date' ? -1 : 1; } lsSet('dfilt', dfilt); drawDocTable(); });
  $$('tbody tr', el).forEach(tr => tr.onclick = () => openDoc(tr.dataset.id));
}
function exportDocsCsv() {
  const list = filteredDocs().slice().sort((a, b) => (a.date + a.created > b.date + b.created ? 1 : -1));
  const head = ['Document No.', 'Client Doc No.', 'Rev', 'Issue Date', 'تاریخ شمسی', 'Project', 'Client', 'Type', 'Discipline', 'Title', 'To / From', 'Their Ref.', 'TAPIK Ref.', 'Purpose', 'Review Code', 'Review Date', 'Transmittal', 'Status', 'Response Due', 'Prepared By', 'Revisions', 'Files', 'Remarks'];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const rows = list.map(d => { const p = proj(d.prj) || {}, r = curRev(d);
    return [d.docNo, d.clientNo || '', revLabel(d.rev), d.date, jStr(d.date), d.prj, p.client, d.typ, d.disc, d.title, d.party, d.theirRef, d.refDoc, r.purpose, r.review ? r.review.code : '', r.review ? jStr(r.review.date) : '', r.trn, (status(d.status) || {}).fa || d.status, jStr(d.due), d.preparedBy, d.revisions.map(x => revLabel(x.rev)).filter(Boolean).join(' '), sum(d.revisions, x => x.files.length), d.remarks].map(q).join(','); });
  download(`TAPIK_MDR_${todayIso()}.csv`, '﻿' + [head.map(q).join(','), ...rows].join('\r\n'), 'text/csv;charset=utf-8');
}

/* ---------------------------------------------------------------- document modal */
function openDoc(id, preset = {}) {
  const isNew = !id; const src = isNew ? null : docById(id);
  if (!isNew && !src) return;
  const d = isNew ? { prj: preset.prj || lsGet('lastPrj', ''), typ: preset.typ || '', disc: preset.disc || '', date: todayIso(), title: preset.title || '', party: preset.party || '', theirRef: '', refDoc: preset.refDoc || '', status: 'Issued', due: '', preparedBy: S().defaultPreparer || '', remarks: '', revisions: [], links: {} } : src;
  let pending = [];
  const parties = [...new Set([...db.docs.map(x => x.party), ...db.projects.map(p => p.client), ...db.customers.map(c => c.name)].filter(Boolean))];
  const lock = !isNew;
  const m = openModal(`
  ${modalHead(isNew ? 'سند جدید' : `<span class="ltr mono">${esc(d.docNo)}</span>${d.rev !== '' ? ` <span class="rev">${esc(revLabel(d.rev))}</span>` : ''}`,
    isNew ? 'شماره پس از ثبت قطعی می‌شود و هرگز دوباره استفاده نمی‌شود' : `${d.clientNo ? `کارفرما: <span class="ltr mono">${esc(d.clientNo)}</span> · ` : ''}ثبت: ${jStr((d.created || '').slice(0, 10))} · آخرین تغییر: ${stamp((d.updated || ''))}${d.manual ? ' · شماره دستی' : ''}`,
    !isNew ? `<button class="btn sm" id="bCopy">⧉ کپی شماره</button>` : '')}
  <div class="modal-body">
    ${isNew ? `<div class="preview-no"><span class="sub">شماره سند:</span><span class="n ltr mono" id="pvNo">—</span><span class="spacer"></span>
      ${chk('fManual', false, 'شماره دستی (اسناد قدیمی)')}<input type="text" id="fManualNo" class="ltr mono" placeholder="TAPIK-MOM-2609-01" style="display:none;width:240px"></div>
      <div class="preview-no" style="margin-top:6px"><span class="sub">شماره کارفرما:</span><span class="n ltr mono" id="pvCNo">—</span><span class="spacer"></span>
      ${chk('fCManual', false, 'شماره کارفرما دستی')}<input type="text" id="fCNo" class="ltr mono" placeholder="شماره سند در سیستم کارفرما" style="display:none;width:240px"></div>` : ''}
    <div class="grid">
      ${fld('پروژه <span class="req">*</span>', sel('fPrj', projOptions(d.prj), d.prj, lock ? 'disabled' : ''), 'span2')}
      ${fld('نوع سند <span class="req">*</span>', sel('fTyp', [['', '— نوع —'], ...db.types.filter(t => t.active !== false || t.code === d.typ).map(t => [t.code, `${t.code} — ${t.nameFa}`])], d.typ, lock ? 'disabled' : ''), 'span2')}
      ${fld('تاریخ صدور / دریافت <span class="req">*</span>', jdInp('fDate', d.date))}
      ${fld('دیسیپلین', sel('fDisc', [['', '—'], ...S().disciplines.map(x => [x.code, `${x.code} — ${x.fa}`])], d.disc))}
      ${fld('وضعیت', sel('fSt', db.statuses.map(s => [s.code, s.fa]), d.status))}
      ${!isNew ? fld('شماره کارفرما', `<div class="row nowrap">${inpL('fCNo', d.clientNo || '', 'class="ltr mono"')}${clientScheme(d.prj) && !d.clientNo ? '<button class="btn sm" id="bCAuto" type="button">تخصیص خودکار</button>' : ''}</div>`, 'span2') : ''}
      ${isNew ? fld('هدف ارسال (ویرایش اول)', sel('fPurpose', [['', '—'], ...S().purposes.map(p => [p.code, p.fa])], ''), 'revOnly') : fld('ویرایش جاری', `<input type="text" class="ltr" readonly value="${esc(revLabel(d.rev) || '—')}">`)}
      ${fld('عنوان / موضوع <span class="req">*</span>', inp('fTitle', d.title), 'span4')}
      ${fld('گیرنده / فرستنده', inp('fParty', d.party, 'list="dlParty"') + `<datalist id="dlParty">${parties.map(p => `<option value="${esc(p)}">`).join('')}</datalist>`, 'span2')}
      ${fld('شماره نامه طرف مقابل', inpL('fTheir', d.theirRef))}
      ${fld('تهیه‌کننده', inp('fPrep', d.preparedBy))}
      ${fld('سند مرجع (پاسخ به / در ادامه‌ی)', inpL('fRef', d.refDoc, 'list="dlRef"') + `<datalist id="dlRef">${db.docs.filter(x => x.id !== d.id).slice(-400).map(x => `<option value="${esc(x.docNo)}">${esc(x.title)}</option>`).join('')}</datalist>`, 'span2')}
      ${fld('مهلت پاسخ', jdInp('fDue', d.due))}
      ${fld('قرارداد مرتبط', sel('fCtr', [['', '—'], ...db.contracts.map(c => [c.id, c.no + ' – ' + (proj(c.prj) || {}).code])], (d.links || {}).contractId || preset.contractId || '', d.links && d.links.formKind ? 'disabled' : ''))}
      ${fld('پورتال مشتری', (d.links && (d.links.formKind || d.typ === 'REQ' || d.typ === 'CTR')) ? '<span class="sub">👁 همیشه نمایش داده می‌شود</span>' : chk('fShared', isNew ? !!preset.shared : !!d.shared, '👁 نمایش و دانلود برای مشتری'))}
      ${fld('توضیحات', txt('fRem', d.remarks, 2), 'span4')}
    </div>
    ${lock ? `<div class="sub" style="margin-top:6px">پروژه و نوع سند پس از صدور شماره قفل است؛ در صورت اشتباه، سند را «باطل» و سند جدید ثبت کنید.</div>` : ''}
    ${!isNew ? linksHtml(d) : ''}
    <div class="sec-title">${isNew ? 'فایل‌ها' : 'ویرایش‌ها و فایل‌ها'}</div>
    <div id="revBox"></div>
    ${!isNew && d.typ === 'TRN' && d.trn ? `<div class="sec-title">اقلام ترانسمیتال</div>${trnItemsHtml(d)}` : ''}
    ${!isNew ? `<details class="audit"><summary>سابقه تغییرات (${(d.audit || []).length})</summary><table class="tbl mini">${(d.audit || []).slice().reverse().map(a => `<tr><td class="ltr sub">${stamp(a.t)}</td><td>${esc(a.a)}</td><td class="sub">${esc(a.d)}</td></tr>`).join('')}</table></details>` : ''}
  </div>
  <div class="modal-foot">
    <button class="btn primary" id="bSave">${isNew ? 'ثبت و صدور شماره' : 'ذخیره تغییرات'}</button>
    ${!isNew && isRevisable(d.typ) && statusKind(d.status) !== 'void' ? `<button class="btn gold" id="bRev">＋ ویرایش جدید (${esc(revLabel(revStr((+d.rev || 0) + 1)))})</button>` : ''}
    ${!isNew && statusKind(d.status) !== 'void' ? `<button class="btn" id="bReview">✔ ثبت نتیجه بررسی</button>` : ''}
    ${!isNew && d.typ !== 'TRN' ? `<button class="btn" id="bSendTrn">📨 ارسال با ترانسمیتال</button>` : ''}
    ${!isNew && d.typ === 'TRN' ? `<button class="btn" id="bPrintTrn">🖨 چاپ ترانسمیتال</button>` : ''}
    ${!isNew ? `<button class="btn" id="bReply">↩ پاسخ / سند مرتبط</button><button class="btn" id="bFolder">📁 پوشه</button>` : ''}
    <span class="spacer"></span>
    ${!isNew && statusKind(d.status) !== 'void' ? `<button class="btn danger" id="bVoid">باطل کردن</button>` : ''}
    <button class="btn" data-close>بستن</button>
  </div>`, { size: 'lg' });
  $$('[data-close]', m).forEach(b => b.onclick = () => closeModal());

  const preview = () => {
    if (!isNew) return;
    const manual = cOf('fManual', m); $('#fManualNo', m).style.display = manual ? '' : 'none';
    const prj = vOf('fPrj', m), tp = vOf('fTyp', m), dt = jOf('fDate', m);
    $('#pvNo', m).textContent = manual ? (vOf('fManualNo', m) || '—') : (prj && tp && dt ? nextNumber(prj, tp, dt, vOf('fDisc', m)).docNo : '—');
    const cm = cOf('fCManual', m); $('#fCNo', m).style.display = cm ? '' : 'none';
    const cn = prj && tp && dt ? nextClientNumber(prj, tp, dt, vOf('fDisc', m)) : null;
    $('#pvCNo', m).textContent = cm ? (vOf('fCNo', m) || '—') : cn ? cn.clientNo : (prj && !clientScheme(prj) ? 'قالب کارفرما برای این پروژه تعریف نشده (تنظیمات › کدینگ)' : '—');
    $$('.revOnly', m).forEach(e => e.style.visibility = tp && !isRevisable(tp) ? 'hidden' : 'visible');
  };
  if (isNew) {
    ['fPrj', 'fTyp', 'fManual', 'fDisc', 'fCManual'].forEach(i => $('#' + i, m).addEventListener('change', preview));
    ['fManualNo', 'fDate', 'fCNo'].forEach(i => $('#' + i, m).addEventListener('input', preview));
    $('#fTyp', m).addEventListener('change', () => { const tp = vOf('fTyp', m); if (tp === 'IN' && vOf('fSt', m) === 'Issued') $('#fSt', m).value = 'Received'; if (tp !== 'IN' && vOf('fSt', m) === 'Received') $('#fSt', m).value = 'Issued'; });
    preview();
  }
  const drawRevs = () => {
    const box = $('#revBox', m);
    if (isNew) {
      box.innerHTML = pending.map((f, i) => `<div class="att" style="border-style:dashed"><span>⏳</span><span class="nm">${esc(f.name)}</span><span class="sub ltr">${fmtSize(f.size)}</span><button class="btn sm danger" data-p="${i}">✕</button></div>`).join('') + dropZone('dz', 'فایل‌ها را اینجا رها کنید یا <u>کلیک کنید</u> (پس از ثبت بارگذاری می‌شوند)');
      $$('[data-p]', box).forEach(b => b.onclick = () => { pending.splice(+b.dataset.p, 1); drawRevs(); });
      bindDrop(box, 'dz', files => { pending.push(...files); drawRevs(); });
      return;
    }
    const n = d.revisions.length;
    box.innerHTML = d.revisions.map((r, i) => i).reverse().map(i => {
      const r = d.revisions[i], current = i === n - 1;
      return `<div class="revcard ${current ? 'cur' : 'old'}">
        <div class="revhead">
          ${r.rev !== '' ? `<b class="ltr">${esc(revLabel(r.rev))}</b>` : '<b>نسخه</b>'}
          <span class="ltr sub">${jStr(r.date)}</span>
          ${r.purpose ? `<span class="badge info ltr" title="${esc(purposeFa(r.purpose))}">${esc(r.purpose)}</span>` : ''}
          ${r.review ? `<span class="badge ${reviewCls(r.review.code)}" title="${esc(r.review.note || '')}">${r.review.byCustomer ? '👤 ' + esc(r.review.by || 'مشتری') + ': ' : ''}${esc(reviewFa(r.review.code))} · ${jStr(r.review.date)}${r.review.ref ? ' · ' + esc(r.review.ref) : ''}</span>` : ''}
          ${r.trn ? `<span class="badge ltr" title="ترانسمیتال">📨 ${esc(r.trn)}</span>` : ''}
          ${current ? '<span class="badge done">جاری</span>' : '<span class="badge void">🔒 جایگزین‌شده – فقط خواندنی</span>'}
          <span class="spacer"></span>${statusKind(d.status) !== 'void' ? `<button class="btn sm" data-review="${i}">ثبت/ویرایش نتیجه بررسی</button>` : ''}
        </div>
        ${r.note ? `<div class="sub">${esc(r.note)}</div>` : ''}${r.review && r.review.note ? `<div class="sub">💬 نظر ${r.review.byCustomer ? 'مشتری' : 'بررسی'}: ${esc(r.review.note)}</div>` : ''}
        <div class="rfiles" data-i="${i}">${r.files.map(f => fileRow(f, { canDelete: current, locked: !current })).join('') || '<div class="sub">فایلی ندارد.</div>'}</div>
        ${r.review && r.review.files && r.review.files.length ? `<div class="sub" style="margin-top:4px">پیوست پاسخ/کامنت:</div><div class="rvfiles">${r.review.files.map(f => fileRow(f)).join('')}</div>` : ''}
        ${current && statusKind(d.status) !== 'void' ? dropZone('dz' + i, 'افزودن فایل به این ویرایش — رها کنید یا <u>کلیک کنید</u>') : ''}
      </div>`;
    }).join('');
    $$('.rfiles', box).forEach(el => { const i = +el.dataset.i; bindFileRows(el, async p => { const r = d.revisions[i]; r.files = r.files.filter(f => f.path !== p); audit(d, 'حذف فایل', p.split('/').pop()); d.updated = nowIso(); await persist(); drawRevs(); refreshBehind(); }); });
    $$('.rvfiles', box).forEach(el => bindFileRows(el));
    $$('[data-review]', box).forEach(b => b.onclick = () => openReview(d, +b.dataset.review, () => { closeModal(); openDoc(d.id); }));
    const ci = n - 1;
    bindDrop(box, 'dz' + ci, async files => {
      const r = d.revisions[ci];
      const up = await uploadMany(docFolder(d) + (r.rev !== '' ? '/R' + r.rev : ''), files, d.docNo + (r.rev !== '' ? '_R' + r.rev : ''));
      r.files.push(...up); up.forEach(f => audit(d, 'افزودن فایل', `${revLabel(r.rev)} ${f.name}`)); d.updated = nowIso();
      await persist(); drawRevs(); refreshBehind();
    });
  };
  drawRevs();
  if (!isNew) bindLinks(m, d);

  if ($('#bCAuto', m)) $('#bCAuto', m).onclick = () => { const n = nextClientNumber(d.prj, d.typ, d.date, vOf('fDisc', m)); if (n) $('#fCNo', m).value = n.clientNo; };
  if ($('#bCopy', m)) $('#bCopy', m).onclick = () => copyText(d.docNo + (d.rev !== '' ? ' ' + revLabel(d.rev) : ''));
  if ($('#bFolder', m)) $('#bFolder', m).onclick = () => openFolder(docFolder(d));
  if ($('#bReply', m)) $('#bReply', m).onclick = () => { closeModal(); openDoc(null, { prj: d.prj, typ: d.typ === 'IN' ? 'LTR' : '', refDoc: d.docNo, party: d.party, title: d.typ === 'IN' ? 'پاسخ: ' + d.title : '' }); };
  if ($('#bSendTrn', m)) $('#bSendTrn', m).onclick = () => { closeModal(); openTransmittal(null, { prj: d.prj, docIds: [d.id], to: d.party }); };
  if ($('#bPrintTrn', m)) $('#bPrintTrn', m).onclick = () => printTransmittal(d);
  if ($('#bReview', m)) $('#bReview', m).onclick = () => openReview(d, d.revisions.length - 1, () => { closeModal(); openDoc(d.id); });
  if ($('#bVoid', m)) $('#bVoid', m).onclick = async () => {
    if (!confirm(`سند ${d.docNo} باطل شود؟\nشماره آن آزاد نمی‌شود و فایل‌ها حفظ می‌شوند.`)) return;
    const why = prompt('علت ابطال (اختیاری):', '');
    d.status = 'Void'; if (why) d.remarks = (d.remarks ? d.remarks + '\n' : '') + `[باطل ${jStr(todayIso())}] ${why}`;
    audit(d, 'ابطال', why || ''); d.updated = nowIso(); await persist(); toast('سند باطل شد'); closeModal(); refreshBehind();
  };
  if ($('#bRev', m)) $('#bRev', m).onclick = () => openNewRevision(d, () => { closeModal(); openDoc(d.id); });
  $('#bSave', m).onclick = async () => {
    const title = vOf('fTitle', m), date = jOf('fDate', m), due = jOf('fDue', m);
    if (!date) return toast('تاریخ معتبر (شمسی) وارد کنید', 'err');
    if (due === null) return toast('مهلت پاسخ نامعتبر است', 'err');
    if (!title) return toast('عنوان سند را وارد کنید', 'err');
    const fields = { date, title, disc: vOf('fDisc', m), status: vOf('fSt', m), party: vOf('fParty', m), theirRef: vOf('fTheir', m), preparedBy: vOf('fPrep', m), refDoc: vOf('fRef', m), due, remarks: vOf('fRem', m) };
    const ctrSel = vOf('fCtr', m), shared = cOf('fShared', m);
    if (isNew) {
      const prj = vOf('fPrj', m), tp = vOf('fTyp', m);
      if (!prj || !tp) return toast('پروژه و نوع سند را انتخاب کنید', 'err');
      if (cOf('fManual', m) && !vOf('fManualNo', m)) return toast('شماره دستی را وارد کنید', 'err');
      let nd;
      if (cOf('fCManual', m) && !vOf('fCNo', m)) return toast('شماره کارفرما را وارد کنید', 'err');
      try { nd = createDoc({ ...fields, prj, typ: tp, purpose: vOf('fPurpose', m), manualNo: cOf('fManual', m) ? vOf('fManualNo', m) : null, clientNo: cOf('fCManual', m) ? vOf('fCNo', m) : '' }); }
      catch (e) { return toast(e.message, 'err'); }
      lsSet('lastPrj', prj); if (ctrSel) nd.links.contractId = ctrSel; nd.shared = shared;
      await persist();
      if (pending.length) { const r = curRev(nd); const up = await uploadMany(docFolder(nd) + (r.rev !== '' ? '/R' + r.rev : ''), pending, nd.docNo + (r.rev !== '' ? '_R' + r.rev : '')); r.files.push(...up); await persist(); }
      copyText(nd.docNo, true); toast(`ثبت شد: ${nd.docNo}`, 'ok');
      closeModal(); openDoc(nd.id); refreshBehind();
    } else {
      const cno = vOf('fCNo', m);
      if (cno !== (d.clientNo || '')) { try { if (cno) assignClientNo(d, cno); else { d.clientNo = ''; d.cseq = 0; d.cmanual = false; } audit(d, 'شماره کارفرما', cno || '—'); } catch (e) { return toast(e.message, 'err'); } }
      const changed = Object.keys(fields).filter(k => String(d[k] ?? '') !== String(fields[k] ?? ''));
      Object.assign(d, fields); if (changed.length) audit(d, 'ویرایش مشخصات', changed.join(', '));
      if (!(d.links && d.links.formKind)) { d.links = d.links || {}; if ((d.links.contractId || '') !== ctrSel) { d.links.contractId = ctrSel || undefined; audit(d, 'قرارداد مرتبط', ctrSel ? (ctrById(ctrSel) || {}).no : '—'); } if (!!d.shared !== shared && $('#fShared', m)) { d.shared = shared; audit(d, shared ? 'نمایش به مشتری' : 'عدم نمایش به مشتری', ''); } }
      d.updated = nowIso(); await persist(); toast('ذخیره شد', 'ok'); closeModal(); refreshBehind();
    }
  };
}
function refreshBehind() { if (!modals.length) route(); else if ($('#docTable')) drawDocTable(); }
function linksHtml(d) {
  const L = d.links || {}, out = [];
  if (L.contractId && ctrById(L.contractId)) out.push(`<button class="btn sm" data-link="ctr">📑 قرارداد ${esc(ctrById(L.contractId).no)}</button>`);
  if (L.invoiceId && invById(L.invoiceId)) out.push(`<button class="btn sm" data-link="inv">🧾 ${invById(L.invoiceId).kind === 'proforma' ? 'پیش‌فاکتور' : 'فاکتور'}</button>`);
  if (L.formKind) out.push(`<button class="btn sm" data-link="form">📋 فرم ${esc(L.formKind)}</button>`);
  const refs = db.docs.filter(x => x.refDoc === d.docNo);
  if (d.refDoc && docByNo(d.refDoc)) out.push(`<button class="btn sm" data-open="${docByNo(d.refDoc).id}">↪ مرجع: <span class="ltr">${esc(d.refDoc)}</span></button>`);
  refs.forEach(x => out.push(`<button class="btn sm" data-open="${x.id}">↩ <span class="ltr">${esc(x.docNo)}</span></button>`));
  return out.length ? `<div class="row links" style="margin-top:10px"><span class="sub">ارتباط‌ها:</span>${out.join('')}</div>` : '';
}
function bindLinks(m, d) {
  const L = d.links || {};
  $$('[data-link]', m).forEach(b => b.onclick = () => {
    const k = b.dataset.link; while (modals.length) closeModal();
    if (k === 'ctr') go('ctr/' + L.contractId);
    else if (k === 'inv') { go('fin/inv'); setTimeout(() => openInvoice(L.invoiceId), 50); }
    else if (k === 'form') { go(`ctr/${L.contractId}/${L.formTab || ''}`); if (L.formId) setTimeout(() => openQcForm(ctrById(L.contractId), L.formTab, L.formId), 60); }
  });
  $$('[data-open]', m).forEach(b => b.onclick = () => { closeModal(); openDoc(b.dataset.open); });
}

/* ---------------------------------------------------------------- revisions & reviews */
function openNewRevision(d, after) {
  const nr = revStr((+d.rev || 0) + 1); let pending = [];
  const m = openModal(`${modalHead(`ویرایش جدید <span class="ltr">${esc(revLabel(nr))}</span>`, `<span class="ltr mono">${esc(d.docNo)}</span> — ویرایش قبلی قفل و به‌عنوان «جایگزین‌شده» نگهداری می‌شود`)}
  <div class="modal-body"><div class="grid">
    ${fld('تاریخ ویرایش', jdInp('rDate', todayIso()))}
    ${fld('هدف ارسال', sel('rPurpose', [['', '—'], ...S().purposes.map(p => [p.code, p.fa])], curRev(d).purpose))}
    ${fld('شرح تغییرات', inp('rNote', 'Revised as per comments'), 'span2')}
  </div><div class="sec-title">فایل‌های ویرایش جدید</div><div id="rp"></div>${dropZone('rdz')}</div>
  <div class="modal-foot"><button class="btn gold" id="rSave">ثبت ${esc(revLabel(nr))}</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`);
  const drawP = () => { $('#rp', m).innerHTML = pending.map((f, i) => `<div class="att"><span>⏳</span><span class="nm">${esc(f.name)}</span><button class="btn sm danger" data-p="${i}">✕</button></div>`).join(''); $$('[data-p]', m).forEach(b => b.onclick = () => { pending.splice(+b.dataset.p, 1); drawP(); }); };
  bindDrop(m, 'rdz', f => { pending.push(...f); drawP(); });
  $('#rSave', m).onclick = async () => {
    const date = jOf('rDate', m); if (!date) return toast('تاریخ نامعتبر', 'err');
    const r = { rev: nr, date, purpose: vOf('rPurpose', m), note: vOf('rNote', m), files: [], review: null, trn: '' };
    d.revisions.push(r); d.rev = nr;
    if (['done', 'bad'].includes(statusKind(d.status)) || d.status === 'Revise & Resubmit') d.status = 'Issued';
    audit(d, 'ویرایش جدید', `${revLabel(nr)} ${r.purpose} ${r.note}`); d.updated = nowIso();
    await persist();
    if (pending.length) { r.files.push(...await uploadMany(docFolder(d) + '/R' + nr, pending, d.docNo + '_R' + nr)); await persist(); }
    if (d.shared && d.links && d.links.contractId && r.purpose) notifyCustomer(ctrById(d.links.contractId), 'docs', `${d.docNo} ${revLabel(nr)}`, `ویرایش ${revLabel(nr)} سند ${d.docNo} (${d.title}) با هدف ${r.purpose} در پورتال قرار گرفت.`);
    toast(`${d.docNo} ${revLabel(nr)} ثبت شد`, 'ok'); closeModal(); after && after();
  };
}
function openReview(d, i, after) {
  const r = d.revisions[i], rv = r.review || {}; let pending = [];
  const m = openModal(`${modalHead('ثبت نتیجه بررسی / پاسخ', `<span class="ltr mono">${esc(d.docNo)} ${esc(revLabel(r.rev))}</span>`)}
  <div class="modal-body"><div class="grid">
    ${fld('کد بررسی', sel('vCode', S().reviewCodes.map(x => [x.code, x.fa]), rv.code || 'A'), 'span2')}
    ${fld('تاریخ پاسخ', jdInp('vDate', rv.date || todayIso()))}
    ${fld('شماره نامه/کامنت‌شیت', inpL('vRef', rv.ref || ''))}
    ${fld('شرح', txt('vNote', rv.note || '', 2), 'span4')}
  </div>${chk('vStatus', true, 'وضعیت سند مطابق کد بررسی به‌روز شود')}
  <div class="sec-title">پیوست پاسخ (کامنت‌شیت / نامه)</div><div id="vp"></div>${dropZone('vdz')}</div>
  <div class="modal-foot"><button class="btn primary" id="vSave">ثبت</button>${r.review ? '<button class="btn danger" id="vDel">حذف نتیجه</button>' : ''}<span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`);
  const drawP = () => { $('#vp', m).innerHTML = pending.map(f => `<div class="att"><span>⏳</span><span class="nm">${esc(f.name)}</span></div>`).join(''); };
  bindDrop(m, 'vdz', f => { pending.push(...f); drawP(); });
  if ($('#vDel', m)) $('#vDel', m).onclick = async () => { r.review = null; audit(d, 'حذف نتیجه بررسی', revLabel(r.rev)); await persist(); closeModal(); after && after(); };
  $('#vSave', m).onclick = async () => {
    const date = jOf('vDate', m); if (!date) return toast('تاریخ نامعتبر', 'err');
    const code = vOf('vCode', m);
    r.review = { code, date, ref: vOf('vRef', m), note: vOf('vNote', m), files: (rv.files || []) };
    if (pending.length) r.review.files.push(...await uploadMany(docFolder(d) + (r.rev !== '' ? '/R' + r.rev : '') + '/Review', pending, d.docNo + (r.rev !== '' ? '_R' + r.rev : '') + '_CMT'));
    if (cOf('vStatus', m) && i === d.revisions.length - 1) { const st = (S().reviewCodes.find(x => x.code === code) || {}).status; if (st && status(st)) d.status = st; }
    audit(d, 'نتیجه بررسی', `${revLabel(r.rev)} → ${code} ${r.review.ref}`); d.updated = nowIso();
    await persist(); toast('نتیجه بررسی ثبت شد', 'ok'); closeModal(); after && after();
  };
}

/* ---------------------------------------------------------------- transmittals */
function trnItemsHtml(t) {
  return `<table class="tbl mini"><thead><tr><th>#</th><th>شماره سند</th><th>Rev</th><th>عنوان</th><th>هدف</th><th>نتیجه بررسی</th></tr></thead><tbody>
  ${t.trn.items.map((it, i) => { const d = docById(it.docId); const r = d && d.revisions.find(x => x.rev === it.rev);
    return `<tr data-open="${it.docId}" style="cursor:pointer"><td>${i + 1}</td><td class="ltr mono">${esc(it.docNo)}</td><td class="ltr">${esc(revLabel(it.rev))}</td><td>${esc(it.title)}</td><td class="ltr">${esc(it.purpose)}</td><td>${r && r.review ? badge(reviewFa(r.review.code), reviewCls(r.review.code)) : ''}</td></tr>`; }).join('')}</tbody></table>`;
}
function openTransmittal(_, preset = {}) {
  const chosen = new Set(preset.docIds || []);
  const m = openModal(`${modalHead('ترانسمیتال جدید', 'ارسال رسمی مجموعه‌ای از اسناد با ویرایش جاری آن‌ها')}
  <div class="modal-body"><div class="grid">
    ${fld('پروژه <span class="req">*</span>', sel('tPrj', projOptions(preset.prj), preset.prj || ''), 'span2')}
    ${fld('تاریخ', jdInp('tDate', todayIso()))}
    ${fld('روش ارسال', sel('tMethod', ['Email (Gmail)', 'پیام‌رسان بله', 'تحویل حضوری', 'پست'], 'Email (Gmail)'))}
    ${fld('گیرنده <span class="req">*</span>', inp('tTo', preset.to || ''), 'span2')}
    ${fld('هدف ارسال', sel('tPurpose', S().purposes.map(p => [p.code, p.fa]), 'IFA'))}
    ${fld('مهلت پاسخ', jdInp('tDue', ''))}
    ${fld('موضوع', inp('tTitle', 'ارسال مدارک'), 'span4')}
    ${fld('توضیحات', txt('tNote', '', 2), 'span4')}
  </div>
  <div class="sec-title">انتخاب اسناد</div>
  <input type="search" id="tQ" placeholder="جستجو در اسناد پروژه…" style="width:100%;margin-bottom:6px"><div id="tList" class="pick"></div></div>
  <div class="modal-foot"><button class="btn primary" id="tSave">صدور ترانسمیتال</button><span class="count" id="tCount"></span><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'lg' });
  const draw = () => {
    const prj = vOf('tPrj', m), q = vOf('tQ', m).toLowerCase();
    const list = db.docs.filter(d => (!prj || d.prj === prj) && d.typ !== 'TRN' && statusKind(d.status) !== 'void' && (!q || (d.docNo + ' ' + d.title).toLowerCase().includes(q)));
    $('#tList', m).innerHTML = list.map(d => `<label class="pickrow"><input type="checkbox" data-id="${d.id}" ${chosen.has(d.id) ? 'checked' : ''}><span class="ltr mono">${esc(d.docNo)}</span><span class="rev ltr">${esc(revLabel(d.rev))}</span><span class="nm">${esc(d.title)}</span><span class="sub">📎${curRev(d).files.length}</span>${curRev(d).trn ? `<span class="sub ltr">📨${esc(curRev(d).trn)}</span>` : ''}</label>`).join('') || '<div class="sub">سندی نیست.</div>';
    $$('input[data-id]', m).forEach(c => c.onchange = () => { c.checked ? chosen.add(c.dataset.id) : chosen.delete(c.dataset.id); $('#tCount', m).textContent = `${chosen.size} سند`; });
    $('#tCount', m).textContent = `${chosen.size} سند`;
  };
  $('#tPrj', m).onchange = draw; $('#tQ', m).oninput = draw; draw();
  $('#tSave', m).onclick = async () => {
    const prj = vOf('tPrj', m), to = vOf('tTo', m), date = jOf('tDate', m), due = jOf('tDue', m);
    if (!prj || !to || !date || due === null) return toast('پروژه، گیرنده و تاریخ معتبر لازم است', 'err');
    if (!chosen.size) return toast('حداقل یک سند انتخاب کنید', 'err');
    const purpose = vOf('tPurpose', m);
    const items = [...chosen].map(docById).filter(Boolean).map(d => ({ docId: d.id, docNo: d.docNo, rev: d.rev, title: d.title, purpose }));
    const t = createDoc({ prj, typ: 'TRN', date, title: vOf('tTitle', m) || 'Transmittal', party: to, due, status: ['IFA', 'IFR'].includes(purpose) ? 'Awaiting Reply' : 'Issued', remarks: vOf('tNote', m) });
    t.trn = { items, method: vOf('tMethod', m), purpose };
    const tc = preset.contractId || ''; if (tc) { t.links.contractId = tc; t.shared = true; items.forEach(it => { const d = docById(it.docId); if (d && (!d.links.contractId || d.links.contractId === tc)) { d.links.contractId = tc; d.shared = true; } }); }
    items.forEach(it => { const d = docById(it.docId); const r = curRev(d); if (!r.trn) r.trn = t.docNo; if (!r.purpose) r.purpose = purpose; if (['IFA', 'IFR'].includes(purpose) && ['Issued', 'Draft'].includes(d.status)) { d.status = 'Awaiting Reply'; if (due && !d.due) d.due = due; } audit(d, 'ارسال با ترانسمیتال', `${t.docNo} ${purpose}`); d.updated = nowIso(); });
    await persist(); if (tc) notifyCustomer(ctrById(tc), 'docs', `ترانسمیتال ${t.docNo}`, `ترانسمیتال ${t.docNo} (${purpose || ''}) شامل ${items.length} سند در پورتال برای شما ارسال شد:\n${items.map(it => '- ' + it.docNo + ' ' + revLabel(it.rev) + ' ' + it.title).join('\n')}`);
    toast(`ترانسمیتال ${t.docNo} صادر شد`, 'ok'); closeModal(); printTransmittal(t); openDoc(t.id); refreshBehind();
  };
}
function printTransmittal(t) {
  const p = proj(t.prj) || {};
  printPage('Transmittal', `<h1>ترانسمیتال ارسال مدارک — TRANSMITTAL</h1>
  <table class="kv"><tr><td class="k">شماره</td><td class="ltr">${esc(t.docNo)}</td><td class="k">تاریخ</td><td>${jStr(t.date)} <span class="muted ltr">(${t.date})</span></td></tr>
  <tr><td class="k">پروژه</td><td>${esc(p.nameFa || t.prj)}</td><td class="k">گیرنده</td><td>${esc(t.party)}</td></tr>
  <tr><td class="k">روش ارسال</td><td>${esc(t.trn.method)}</td><td class="k">هدف</td><td>${esc(purposeFa(t.trn.purpose))}</td></tr>
  <tr><td class="k">موضوع</td><td colspan="3">${esc(t.title)}</td></tr>${t.due ? `<tr><td class="k">مهلت پاسخ</td><td colspan="3">${jStr(t.due)}</td></tr>` : ''}</table>
  <h2>فهرست مدارک</h2><table class="g"><tr><th>#</th><th>شماره مدرک</th><th>Rev</th><th>عنوان</th><th>هدف</th><th>تعداد فایل</th></tr>
  ${t.trn.items.map((it, i) => { const d = docById(it.docId); const r = d && d.revisions.find(x => x.rev === it.rev); return `<tr><td class="c">${i + 1}</td><td class="ltr">${esc(it.docNo)}${d && d.clientNo ? `<br><span style="font-size:8.5pt">${esc(d.clientNo)}</span>` : ''}</td><td class="c ltr">${esc(revLabel(it.rev))}</td><td>${esc(it.title)}</td><td class="c">${esc(it.purpose)}</td><td class="c">${r ? r.files.length : ''}</td></tr>`; }).join('')}</table>
  ${t.remarks ? `<h2>توضیحات</h2><div class="box">${esc(t.remarks)}</div>` : ''}
  <table class="sig"><tr><td>ارسال‌کننده — ${esc(S().company.nameFa)}<br>نام: ${esc(t.preparedBy)}<br>امضا:</td><td>رسید گیرنده<br>نام:<br>تاریخ:<br>امضا:</td></tr></table>`, { code: t.docNo, title: 'Transmittal' });
}

/* ---------------------------------------------------------------- integrity check */
async function integrityCheck(out) {
  const all = db.docs.flatMap(d => d.revisions.flatMap(r => [...r.files, ...((r.review && r.review.files) || [])].map(f => ({ d, f }))));
  const extra = [...db.receipts.flatMap(x => (x.files || []).map(f => ({ d: { docNo: x.no }, f }))), ...db.contracts.flatMap(c => (c.files || []).map(f => ({ d: { docNo: c.no }, f })))];
  const list = [...all, ...extra]; let ok = 0; const bad = [];
  out.innerHTML = `<div class="sub">در حال بررسی ${list.length} فایل…</div>`;
  for (let i = 0; i < list.length; i++) {
    const { d, f } = list[i];
    try {
      const r = await api('/api/hash?path=' + encodeURIComponent(f.path));
      if (!r.exists) bad.push([d.docNo, f.name, 'فایل پیدا نشد']);
      else if (f.sha256 && r.sha256 !== f.sha256) bad.push([d.docNo, f.name, 'محتوای فایل تغییر کرده است']);
      else { if (!f.sha256) f.sha256 = r.sha256; ok++; }
    } catch (e) { bad.push([d.docNo, f.name, e.message]); }
    if (i % 20 === 0) out.querySelector('.sub').textContent = `در حال بررسی… ${i + 1}/${list.length}`;
  }
  await persist();
  out.innerHTML = `<div class="${bad.length ? 'warnbox' : 'infobox'}">${ok} فایل سالم${bad.length ? ` · ${bad.length} مورد مشکل` : ' — همه فایل‌ها سالم هستند ✓'}</div>
  ${bad.length ? `<table class="tbl mini">${bad.map(b => `<tr><td class="ltr mono">${esc(b[0])}</td><td class="ltr">${esc(b[1])}</td><td class="overdue">${esc(b[2])}</td></tr>`).join('')}</table>` : ''}`;
}
