'use strict';
/* =====================================================================
   QC non-resident contract module — forms F01, F03, F04, F05, F06,
   F07, F08 and checklists CL-01..CL-13, with printing
   ===================================================================== */
const itpRow = no => QC_ITP.find(r => r.no === +no);
const itpOpts = (blank = '— ردیف ITP —') => [['', blank], ...QC_ITP.map(r => [r.no, `${r.no}. ${r.act} (${r.type})`])];
const ncrLabel = n => `${n.serial} – ${(n.desc || '').slice(0, 40)}`;
function qcDoc(c, kind, date, title, formId, extra = {}) {
  return createDoc({ prj: c.prj, typ: QC_FORM_TYPE[kind], date, title, party: ctrName(c), status: extra.status || 'Issued', due: extra.due || '', disc: 'Q', links: { contractId: c.id, formKind: kind, formTab: tabOfKind[kind], formId } });
}
function openQcForm(c, tab, id) {
  if (!c) return;
  if (tab === 'visits') openVisit(c, id); else if (tab === 'rfi') openRfi(c, id); else if (tab === 'ncr') openNcr(c, id);
  else if (tab === 'tests') openTest(c, id); else if (tab === 'ipc') openIpc(c, id);
  else if (tab === 'cl') openChecklist(c, id); else if (tab === 'monthly') { const mr = c.monthly.find(x => x.id === id); if (mr) openMonthly(c, mr.i); }
}
/* attached files of a DCC document (signed scans, photos) inside a form modal */
function docFilesSection(m, boxId, docId, label = 'فایل‌های امضاشده / تصاویر') {
  const box = $('#' + boxId, m); if (!box) return;
  const d = docById(docId);
  if (!d) { box.innerHTML = `<div class="sub">پس از ثبت فرم (صدور شماره) می‌توانید فایل پیوست کنید.</div>`; return; }
  const draw = () => {
    const r = curRev(d);
    box.innerHTML = `<div class="sub">${label} — سند <a href="#" class="ltr mono" data-od>${esc(d.docNo)}</a></div>${r.files.map(f => fileRow(f, { canDelete: true })).join('')}${dropZone(boxId + 'dz', 'فایل را رها کنید یا <u>کلیک کنید</u>')}`;
    $('[data-od]', box).onclick = e => { e.preventDefault(); openDoc(d.id); };
    bindFileRows(box, async p => { r.files = r.files.filter(f => f.path !== p); audit(d, 'حذف فایل', p.split('/').pop()); await persist(); draw(); });
    bindDrop(box, boxId + 'dz', async files => { const up = await uploadMany(docFolder(d) + (r.rev !== '' ? '/R' + r.rev : ''), files, d.docNo); r.files.push(...up); up.forEach(f => audit(d, 'افزودن فایل', f.name)); d.updated = nowIso(); await persist(); draw(); });
  };
  draw();
}
/* generic editable grid */
function gridEditor(el, cols, rows, opts = {}) {
  const cell = (c, v) => {
    if (c.type === 'sel') return `<select data-k="${c.k}">${c.opts.map(o => { const [a, b] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(a)}" ${String(a) === String(v ?? '') ? 'selected' : ''}>${esc(b)}</option>`; }).join('')}</select>`;
    if (c.type === 'chk') return `<input type="checkbox" data-k="${c.k}" ${v ? 'checked' : ''}>`;
    if (c.type === 'jd') return `<input type="text" data-k="${c.k}" class="jd ltr" value="${esc(jStr(v))}" style="width:96px">`;
    return `<input type="text" data-k="${c.k}" class="${c.type === 'ltr' || c.type === 'num' ? 'ltr' : ''}" ${c.type === 'num' ? 'inputmode="decimal"' : ''} value="${esc(v ?? '')}" ${c.w ? `style="width:${c.w}"` : ''}>`;
  };
  const render = data => {
    el.innerHTML = `<div class="tbl-wrap" style="max-height:none"><table class="tbl grid-ed"><thead><tr><th>#</th>${cols.map(c => `<th>${c.label}</th>`).join('')}<th></th></tr></thead><tbody>
      ${data.map((r, i) => `<tr data-id="${esc(r.id || '')}"><td>${i + 1}</td>${cols.map(c => `<td>${cell(c, r[c.k])}</td>`).join('')}<td><button class="btn sm danger g-x" tabindex="-1">✕</button></td></tr>`).join('')}</tbody></table></div>
      <button class="btn sm g-add" style="margin-top:6px">${opts.addLabel || '＋ ردیف'}</button>`;
    $$('.g-x', el).forEach((b, i) => b.onclick = () => { const d = read(); d.splice(i, 1); render(d); });
    $('.g-add', el).onclick = () => render([...read(), { id: uid(), ...(opts.blank ? opts.blank() : {}) }]);
  };
  const read = () => $$('tbody tr', el).map(tr => {
    const o = { id: tr.dataset.id || uid() };
    $$('[data-k]', tr).forEach(inp => { const c = cols.find(x => x.k === inp.dataset.k); o[c.k] = c.type === 'chk' ? inp.checked : c.type === 'jd' ? (jToIso(inp.value) || '') : inp.value.trim(); });
    return o;
  });
  render(rows.length ? rows : (opts.minRows ? Array.from({ length: opts.minRows }, () => ({ id: uid(), ...(opts.blank ? opts.blank() : {}) })) : []));
  return { read, render };
}

/* ================================================================ VISITS (F07 + F03) */
function wsVisits(body, c) {
  const vs = c.visits.slice().sort((a, b) => b.date.localeCompare(a.date));
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="bV">＋ ثبت بازدید</button><span class="sub">هر بازدید = صورت‌جلسه حضور و کارکرد (F07، مبنای پرداخت) + گزارش بازدید (F03، حداکثر ۴۸ ساعت بعد)</span></div>
  ${vs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>#</th><th>تاریخ</th><th>نوع</th><th>بازرس(ان)</th><th>انجام</th><th>قابل پرداخت</th><th>F07</th><th>F03</th><th>NCR</th></tr></thead><tbody>
  ${vs.map(v => { const f07 = docById(v.f07DocId), f03 = docById(v.f03DocId), late03 = v.done && !f03 && addDays(v.date, 2) < todayIso();
    return `<tr data-id="${v.id}"><td>${v.kind === 'periodic' ? v.n || '' : ''}</td><td class="ltr">${jStr(v.date)} <span class="sub">${WEEKDAYS[weekday(v.date)] || ''}</span></td><td>${VISIT_KINDS[v.kind]}</td><td>${esc(v.inspectors)}</td>
    <td>${v.done ? badge('انجام شد', 'done') : badge('انجام نشد: ' + ((NOTDONE_REASONS[v.reason] || [''])[0]), 'bad')}</td><td class="c">${visitBillable(v)}</td>
    <td class="ltr mono sub">${f07 ? esc(f07.docNo) : ''}</td><td class="ltr mono sub ${late03 ? 'overdue' : ''}">${f03 ? esc(f03.docNo) : late03 ? '⚠ صادر نشده' : ''}</td><td class="c">${c.ncrs.filter(n => n.visitId === v.id).length || ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">بازدیدی ثبت نشده است.</div>'}`;
  $('#bV').onclick = () => openVisit(c, null);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openVisit(c, tr.dataset.id));
}
const confirmBanner = (x, what) => x && x.confirm ? `<div class="${x.confirm.agree ? 'infobox' : 'warnbox'}" style="margin-bottom:10px">👤 ${x.confirm.agree ? 'تأیید آنلاین' : 'اعتراض'} ${what} توسط <b>${esc(x.confirm.name)}</b> (پورتال مشتری) — ${stamp(x.confirm.at)}${x.confirm.comment ? ' — «' + esc(x.confirm.comment) + '»' : ''}</div>` : '';
function openVisit(c, id, preset = {}) {
  const isNew = !id; const src = isNew ? null : c.visits.find(v => v.id === id); if (!isNew && !src) return;
  const nInsp = s => Math.max(1, String(s || '').split(/[,،+;؛]|\s+و\s+/).map(x => x.trim()).filter(Boolean).length);
  const v = isNew ? { date: preset.date || todayIso(), kind: preset.kind || 'periodic', reqId: preset.reqId || '', inspectors: c.info.inspectors || '', depart: '', arrive: '', leave: '', repPresent: true, repName: c.info.contact.name || '', facilities: { transport: true, internal: true, office: true, internet: true, catering: true }, done: true, reason: '', billable: nInsp(c.info.inspectors), summary: '', weather: '', activities: [], remarks: '', followups: [], rfiIds: [] } : clone(src);
  const openNcrs = c.ncrs.filter(n => (ncrOpen(n) || (v.followups || []).some(f => f.ncrId === n.id)) && (isNew || n.visitId !== v.id));
  const myNcrs = isNew ? [] : c.ncrs.filter(n => n.visitId === src.id);
  const fu = Object.fromEntries((v.followups || []).map(f => [f.ncrId, f.status]));
  const pendRfi = c.rfis.filter(r => !r.visitId || r.visitId === v.id);
  const periodicN = () => c.visits.filter(x => x.kind === 'periodic' && x.id !== v.id && x.date <= (jOf('vDate', m) || v.date)).length + 1;
  const m = openModal(`${modalHead(isNew ? 'ثبت بازدید' : `بازدید ${jStr(v.date)}`, `${esc(c.no)} — ${isNew ? 'پس از ثبت، شماره F07 صادر می‌شود' : [docById(v.f07DocId) && 'F07: ' + docById(v.f07DocId).docNo, docById(v.f03DocId) && 'F03: ' + docById(v.f03DocId).docNo].filter(Boolean).join(' · ')}`)}
  <div class="modal-body">${confirmBanner(v, 'صورت‌جلسه')}${v.reqId ? `<div class="infobox" style="margin-bottom:10px">در پاسخ به درخواست ${esc(((c.requests || []).find(q => q.id === v.reqId) || {}).serial || '')}</div>` : ''}
    <div class="sec-title">صورت‌جلسه حضور و کارکرد (F07)</div>
    <div class="grid">
      ${fld('تاریخ بازدید <span class="req">*</span>', jdInp('vDate', v.date))}${fld('نوع بازدید', sel('vKind', Object.entries(VISIT_KINDS), v.kind))}
      ${fld('شماره بازدید دوره‌ای', `<input type="text" id="vN" class="ltr" readonly>`)}${fld('بازرس(ان) اعزامی', inp('vInsp', v.inspectors))}
      ${fld('ساعت حرکت از یزد', inpL('vDep', v.depart, 'placeholder="07:00"'))}${fld('ورود به کارگاه', inpL('vArr', v.arrive))}${fld('خروج از کارگاه', inpL('vLeave', v.leave))}${fld('نفر-روز قابل محاسبه', numInp('vBill', v.billable))}
      ${fld('حضور نماینده پیمانکار', chk('vRep', v.repPresent, 'بله'))}${fld('نام نماینده', inp('vRepN', v.repName), 'span3')}
      ${fld('امکانات فراهم‌شده (بند ۸-۲ و ۸-۳)', `<div class="chips">${Object.entries(FACILITIES).map(([k, l]) => chk('fac_' + k, v.facilities[k], l)).join('')}</div>`, 'span4')}
      ${fld('وضعیت انجام بازدید', `<div class="chips"><label class="chk"><input type="radio" name="vDone" value="1" ${v.done ? 'checked' : ''}> انجام شد</label><label class="chk"><input type="radio" name="vDone" value="0" ${!v.done ? 'checked' : ''}> انجام نشد</label>${sel('vReason', [['', '— علت —'], ...Object.entries(NOTDONE_REASONS).map(([k, x]) => [k, x[0]])], v.reason)}</div>`, 'span4')}
      ${fld('خلاصه اقدامات', txt('vSum', v.summary, 2), 'span4')}
      ${fld('RFIهای بازرسی‌شده در این بازدید', `<div class="chips">${pendRfi.map(r => chk('rfi_' + r.id, (v.rfiIds || []).includes(r.id) || r.visitId === v.id, `<span class="ltr">${esc(r.serial)}</span> ${esc(r.activity)}`)).join('') || '<span class="sub">RFI باز وجود ندارد</span>'}</div>`, 'span4')}
    </div>
    <div class="sec-title">گزارش بازدید کارگاهی (F03)</div>
    <div class="grid">${fld('شرایط جوی', inp('vWeather', v.weather), 'span2')}</div>
    <div class="sub" style="margin:8px 0 4px">۱ – فعالیت‌های بازرسی‌شده</div><div id="vAct"></div>
    <div class="sub" style="margin:12px 0 4px">۲ – عدم انطباق‌ها و دستورهای توقف جدید</div>
    <div>${myNcrs.map(n => `<div class="att"><span class="ltr mono">${esc(n.serial)}</span><span class="nm">${esc(n.desc)}</span>${badge(NCR_LEVELS[n.level].fa, n.level === 'minor' ? 'open' : 'bad')}${holdOpen(n) ? badge('توقف', 'bad') : ''}<button class="btn sm" data-ncr="${n.id}">باز کردن</button></div>`).join('') || '<div class="sub">—</div>'}
      ${!isNew ? '<button class="btn sm" id="vNewNcr">＋ NCR در این بازدید</button>' : '<div class="sub">پس از ثبت بازدید می‌توانید NCR اضافه کنید.</div>'}</div>
    <div class="sub" style="margin:12px 0 4px">۳ – پیگیری NCRها و دستورهای توقف قبلی</div>
    <div>${openNcrs.length ? `<table class="tbl mini">${openNcrs.map(n => `<tr><td class="ltr mono">${esc(n.serial)}</td><td>${esc(n.desc)}</td><td>${holdOpen(n) ? badge('توقف باز', 'bad') : ''}</td><td>${sel('fu_' + n.id, [['', 'باز'], ['closed', 'بسته شد'], ['released', 'آزادسازی شد']], fu[n.id] || '')}</td></tr>`).join('')}</table>` : '<div class="sub">NCR بازِ قبلی وجود ندارد.</div>'}</div>
    ${fld('۴ – ملاحظات، توصیه‌ها و برنامه بازدید بعدی', txt('vRem', v.remarks, 3), 'full')}
    <div class="two mt"><div id="vF07Files"></div><div id="vF03Files"></div></div>
  </div>
  <div class="modal-foot"><button class="btn primary" id="vSave">${isNew ? 'ثبت بازدید و صدور F07' : 'ذخیره'}</button>
    ${!isNew && !src.f03DocId && v.done ? '<button class="btn gold" id="vIssue03">صدور گزارش F03</button>' : ''}
    ${!isNew ? '<button class="btn" id="vP07">🖨 F07</button><button class="btn" id="vP03">🖨 F03</button>' : ''}
    <span class="spacer"></span>${!isNew ? '<button class="btn danger" id="vDel">حذف</button>' : ''}<button class="btn" data-close>بستن</button></div>`, { size: 'xl' });
  const act = gridEditor($('#vAct', m), [
    { k: 'itp', label: 'ردیف ITP', type: 'sel', opts: itpOpts() }, { k: 'location', label: 'محل' }, { k: 'type', label: 'نوع', type: 'sel', opts: [['', '—'], 'H', 'W', 'R'] },
    { k: 'result', label: 'نتیجه', type: 'sel', opts: [['', '—'], ['OK', 'پذیرفته'], ['REM', 'با ملاحظات'], ['NOK', 'رد / NCR'], ['HOLD', 'توقف']] }, { k: 'ref', label: 'مرجع (RFI / چک‌لیست)', type: 'ltr' }
  ], v.activities || [], { minRows: 3 });
  const updN = () => { $('#vN', m).value = vOf('vKind', m) === 'periodic' ? `${periodicN()} از ${c.commercial.baseVisits}` : '—'; };
  $('#vDate', m).addEventListener('input', updN); $('#vKind', m).onchange = updN; updN();
  $('#vInsp', m).addEventListener('change', () => { $('#vBill', m).value = nInsp(vOf('vInsp', m)); });
  const readV = () => {
    const date = jOf('vDate', m); if (!date) { toast('تاریخ نامعتبر', 'err'); return null; }
    const done = $('input[name=vDone]:checked', m).value === '1';
    if (!done && !vOf('vReason', m)) { toast('علت انجام نشدن بازدید را انتخاب کنید', 'err'); return null; }
    const acts = act.read().filter(a => a.itp || a.location || a.result).map(a => ({ ...a, type: a.type || (itpRow(a.itp) || {}).type || '' }));
    return { date, kind: vOf('vKind', m), inspectors: vOf('vInsp', m), depart: vOf('vDep', m), arrive: vOf('vArr', m), leave: vOf('vLeave', m), billable: +parseNum(vOf('vBill', m)) || 0,
      repPresent: cOf('vRep', m), repName: vOf('vRepN', m), facilities: Object.fromEntries(Object.keys(FACILITIES).map(k => [k, cOf('fac_' + k, m)])), done, reason: done ? '' : vOf('vReason', m),
      summary: vOf('vSum', m), weather: vOf('vWeather', m), activities: acts, remarks: vOf('vRem', m),
      followups: openNcrs.map(n => ({ ncrId: n.id, status: vOf('fu_' + n.id, m) })).filter(f => f.status), rfiIds: pendRfi.filter(r => cOf('rfi_' + r.id, m)).map(r => r.id) };
  };
  const apply = x => {
    x.followups.forEach(f => { const n = c.ncrs.find(y => y.id === f.ncrId); if (!n) return;
      if (f.status === 'closed') { n.verify = { ...(n.verify || {}), outcome: 'closed', date: x.date, remarks: (n.verify && n.verify.remarks) || 'بسته شد در بازدید ' + jStr(x.date) }; if (n.hold && n.hold.issued && !n.hold.released) n.hold.released = x.date; syncNcrDoc(n); }
      if (f.status === 'released' && n.hold && n.hold.issued) { n.hold.released = x.date; n.verify = { ...(n.verify || {}), outcome: 'released', date: x.date }; syncNcrDoc(n); } });
    c.rfis.forEach(r => { if (x.rfiIds.includes(r.id)) r.visitId = x.id; else if (r.visitId === x.id) r.visitId = ''; });
    c.visits.filter(y => y.kind === 'periodic').sort((a, b) => a.date.localeCompare(b.date)).forEach((y, i) => y.n = i + 1);
  };
  $('#vSave', m).onclick = async () => {
    const x = readV(); if (!x) return;
    if (isNew) {
      x.id = uid(); x.reqId = v.reqId || ''; c.visits.push(x); apply(x);
      if (x.reqId) { const q = (c.requests || []).find(y => y.id === x.reqId); if (q) { q.visitId = x.id; q.status = x.date > todayIso() ? 'scheduled' : 'done'; q.scheduled = x.date; } }
      const d = qcDoc(c, 'F07', x.date, `صورت‌جلسه حضور و کارکرد – بازدید ${VISIT_KINDS[x.kind]} ${jStr(x.date)}`, x.id); x.f07DocId = d.id;
      x.created = nowIso(); await saveCtr(c, 'ثبت بازدید ' + x.date); notifyCustomer(c, 'tech', `صورت‌جلسه بازدید ${jStr(x.date)}`, `صورت‌جلسه بازدید ${jStr(x.date)} (${d.docNo}) ثبت شد و برای تأیید در پورتال قرار دارد.`); toast(`بازدید ثبت شد — F07: ${d.docNo}`, 'ok'); closeModal(); openVisit(c, x.id);
    } else {
      Object.assign(src, x); apply(src); const d = docById(src.f07DocId); if (d) { d.date = x.date; d.title = `صورت‌جلسه حضور و کارکرد – بازدید ${VISIT_KINDS[x.kind]} ${jStr(x.date)}`; d.updated = nowIso(); }
      await saveCtr(c, 'ویرایش بازدید ' + x.date); toast('ذخیره شد', 'ok'); closeModal();
    }
    route();
  };
  if (!isNew) {
    docFilesSection(m, 'vF07Files', src.f07DocId, 'F07 امضاشده');
    docFilesSection(m, 'vF03Files', src.f03DocId, 'F03 و تصاویر بازدید');
    $$('[data-ncr]', m).forEach(b => b.onclick = () => openNcr(c, b.dataset.ncr));
    if ($('#vNewNcr', m)) $('#vNewNcr', m).onclick = () => openNcr(c, null, { visitId: src.id, date: src.date });
    if ($('#vIssue03', m)) $('#vIssue03', m).onclick = async () => { const x = readV(); if (!x) return; Object.assign(src, x); apply(src); const d = qcDoc(c, 'F03', todayIso(), `گزارش بازدید کارگاهی – ${jStr(src.date)}`, src.id); src.f03DocId = d.id; await saveCtr(c, 'صدور F03'); toast('F03 صادر شد: ' + d.docNo, 'ok'); closeModal(); openVisit(c, src.id); };
    $('#vP07', m).onclick = () => printF07(c, src); $('#vP03', m).onclick = () => printF03(c, src);
    $('#vDel', m).onclick = async () => {
      if (!confirm('بازدید حذف شود؟ اسناد F07/F03 مربوط باطل می‌شوند.')) return;
      c.visits = c.visits.filter(x => x.id !== src.id); [src.f07DocId, src.f03DocId].forEach(i => { const d = docById(i); if (d) { d.status = 'Void'; audit(d, 'ابطال', 'حذف بازدید'); } });
      c.rfis.forEach(r => { if (r.visitId === src.id) r.visitId = ''; }); await saveCtr(c, 'حذف بازدید'); closeModal(); route();
    };
  }
}

/* ================================================================ RFI (F01) */
function wsRfi(body, c) {
  const rs = c.rfis.slice().sort((a, b) => (b.propDate || '').localeCompare(a.propDate || ''));
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="bR">＋ ثبت RFI</button><span class="sub">پیمانکار نقاط H و W را حداقل ۴۸ ساعت قبل با F01 اعلام می‌کند (بند ۴-۳)</span></div>
  ${rs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>سریال</th><th>شماره پیمانکار</th><th>تاریخ درخواست</th><th>تاریخ پیشنهادی</th><th>ITP</th><th>فعالیت</th><th>محل</th><th>نوع</th><th>نتیجه</th></tr></thead><tbody>
  ${rs.map(r => { const short = r.reqDate && r.propDate && daysBetween(r.reqDate, r.propDate) < 2 && ['H', 'W'].includes(r.type);
    return `<tr data-id="${r.id}"><td class="ltr mono">${esc(r.serial)}${r.source === 'portal' ? ' ' + badge('👤', 'info') : ''}${r.callout ? ' ' + badge('خارج از نوبت', 'open') : ''}${r.cancelled ? ' ' + badge('لغو', 'void') : ''}</td><td class="ltr">${esc(r.rfiNo)}</td><td class="ltr">${jStr(r.reqDate)}</td><td class="ltr">${jStr(r.propDate)} ${esc(r.propTime || '')}${short ? ' <span class="overdue" title="کمتر از ۴۸ ساعت">⚠</span>' : ''}</td><td class="c">${esc(r.itp)}</td><td>${esc(r.activity)}</td><td>${esc(r.location)}</td><td>${esc(r.type)}</td>
    <td>${r.result && r.result.outcome ? badge(RFI_OUTCOMES[r.result.outcome], { accepted: 'done', remarks: 'done', rejected: 'bad', hold: 'bad' }[r.result.outcome]) : badge('در انتظار', 'open')}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">RFI ثبت نشده است.</div>'}`;
  $('#bR').onclick = () => openRfi(c, null);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openRfi(c, tr.dataset.id));
}
function openRfi(c, id) {
  const isNew = !id; const src = isNew ? null : c.rfis.find(r => r.id === id); if (!isNew && !src) return;
  const r = isNew ? { rfiNo: '', reqDate: todayIso(), propDate: '', propTime: '', itp: '', activity: '', location: '', type: 'W', relNcr: '', refDocs: '', att: {}, attOther: '', result: {}, visitId: '' } : clone(src);
  r.result = r.result || {}; r.att = r.att || {};
  const m = openModal(`${modalHead(isNew ? 'درخواست بازرسی (F01)' : `RFI <span class="ltr mono">${esc(src.serial)}</span>`, esc(c.no))}
  <div class="modal-body">${!isNew && src.source === 'portal' ? `<div class="infobox" style="margin-bottom:10px">👤 ثبت‌شده در پورتال توسط ${esc(src.by)} — ${jStr((src.created || '').slice(0, 10))}${src.callout ? ' — <b>درخواست بازدید خارج از نوبت</b>' : ''}${src.cancelled ? ' — <b>لغو شده</b>' : ''}</div>` : ''}<div class="sec-title">بخش ۱ – درخواست پیمانکار</div><div class="grid">
    ${fld('شماره RFI پیمانکار', inpL('rNo', r.rfiNo))}${fld('تاریخ درخواست', jdInp('rReq', r.reqDate))}${fld('تاریخ پیشنهادی بازرسی', jdInp('rProp', r.propDate))}${fld('ساعت', inpL('rTime', r.propTime))}
    ${fld('ردیف ITP', sel('rItp', itpOpts(), r.itp), 'span2')}${fld('نوع بازرسی', sel('rType', Object.entries(RFI_TYPES), r.type))}${fld('NCR مربوط (برای آزادسازی)', sel('rRel', [['', '—'], ...c.ncrs.map(n => [n.id, ncrLabel(n)])], r.relNcr))}
    ${fld('فعالیت / آیتم بازرسی', inp('rAct', r.activity), 'span2')}${fld('محل (بلوک / ردیف / اینورتر / تابلو)', inp('rLoc', r.location), 'span2')}
    ${fld('مدارک مرجع (شماره نقشه / ویرایش)', inpL('rRefs', r.refDocs), 'span2')}
    ${fld('مدارک پیوست', `<div class="chips">${[['qc', 'چک‌لیست QC داخلی'], ['test', 'گزارش آزمون'], ['cal', 'گواهی کالیبراسیون'], ['dwg', 'نقشه']].map(([k, l]) => chk('att_' + k, r.att[k], l)).join('')}${inp('rAttO', r.attOther, 'placeholder="سایر" style="width:120px"')}</div>`, 'span2')}
  </div><div id="rWarn"></div>
  <div class="sec-title">بخش ۲ – نتیجه بازرسی (توسط بازرس)</div><div class="grid">
    ${fld('تاریخ بازرسی', jdInp('rInsp', r.result.date))}${fld('ساعت ورود', inpL('rIn', r.result.in))}${fld('ساعت خروج', inpL('rOut', r.result.out))}${fld('حضور نماینده پیمانکار', chk('rRepP', r.result.repPresent !== false, 'بله'))}
    ${fld('نتیجه', sel('rOutc', [['', '— در انتظار بازرسی —'], ...Object.entries(RFI_OUTCOMES)], r.result.outcome), 'span2')}${fld('NCR', sel('rNcr', [['', '—'], ...c.ncrs.map(n => [n.id, ncrLabel(n)])], r.result.ncrId))}${fld('بازدید', sel('rVisit', [['', '—'], ...c.visits.map(v => [v.id, jStr(v.date) + ' ' + VISIT_KINDS[v.kind]])], r.visitId))}
    ${fld('ملاحظات بازرس', txt('rRem', r.result.remarks, 2), 'span4')}
  </div><div id="rFiles" class="mt"></div></div>
  <div class="modal-foot"><button class="btn primary" id="rSave">${isNew ? 'ثبت و صدور سریال' : 'ذخیره'}</button>${!isNew ? '<button class="btn" id="rNcrNew">＋ صدور NCR</button><button class="btn" id="rPrint">🖨 F01</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  const warn = () => { const a = jOf('rReq', m), b = jOf('rProp', m); $('#rWarn', m).innerHTML = a && b && daysBetween(a, b) < 2 && ['H', 'W'].includes(vOf('rType', m)) ? '<div class="warnbox">⚠ اعلام کمتر از ۴۸ ساعت قبل از موعد (بند ۴-۳ و ۸-۱ ب)</div>' : ''; };
  ['rReq', 'rProp'].forEach(i => $('#' + i, m).addEventListener('input', warn)); $('#rType', m).onchange = warn; warn();
  $('#rItp', m).onchange = () => { const it = itpRow(vOf('rItp', m)); if (it) { if (!vOf('rAct', m)) $('#rAct', m).value = it.act; if (['H', 'W', 'R'].includes(it.type)) $('#rType', m).value = it.type; warn(); } };
  if (!isNew) {
    docFilesSection(m, 'rFiles', src.docId, 'F01 امضاشده و پیوست‌ها');
    $('#rPrint', m).onclick = () => printF01(c, src);
    $('#rNcrNew', m).onclick = () => openNcr(c, null, { itp: src.itp, location: src.location, rfiId: src.id, visitId: src.visitId, date: src.result.date || todayIso() });
  }
  $('#rSave', m).onclick = async () => {
    const ds = ['rReq', 'rProp', 'rInsp'].map(i => jOf(i, m)); if (ds.includes(null)) return toast('تاریخ نامعتبر', 'err');
    if (!vOf('rAct', m)) return toast('فعالیت را وارد کنید', 'err');
    const x = { rfiNo: vOf('rNo', m), reqDate: ds[0], propDate: ds[1], propTime: vOf('rTime', m), itp: vOf('rItp', m), type: vOf('rType', m), relNcr: vOf('rRel', m), activity: vOf('rAct', m), location: vOf('rLoc', m), refDocs: vOf('rRefs', m),
      att: { qc: cOf('att_qc', m), test: cOf('att_test', m), cal: cOf('att_cal', m), dwg: cOf('att_dwg', m) }, attOther: vOf('rAttO', m), visitId: vOf('rVisit', m),
      result: { date: ds[2], in: vOf('rIn', m), out: vOf('rOut', m), repPresent: cOf('rRepP', m), outcome: vOf('rOutc', m), ncrId: vOf('rNcr', m), remarks: vOf('rRem', m) } };
    let tgt;
    if (isNew) { tgt = { ...x, id: uid(), created: nowIso() }; const d = qcDoc(c, 'F01', x.reqDate || todayIso(), `RFI – ${x.activity}${x.location ? ' – ' + x.location : ''}`, tgt.id, { status: 'Received' }); tgt.docId = d.id; tgt.serial = d.docNo; c.rfis.push(tgt); }
    else { tgt = src; Object.assign(tgt, x); }
    const d = docById(tgt.docId); if (d) { d.title = `RFI – ${x.activity}${x.location ? ' – ' + x.location : ''}`; d.theirRef = x.rfiNo; d.status = x.result.outcome ? 'Closed' : 'Received'; d.updated = nowIso(); }
    if (x.result.outcome === 'hold' || x.result.outcome === 'rejected') toast('برای نتیجه «رد/توقف»، NCR صادر کنید', 'err');
    if (x.type === 'REL' && x.relNcr && ['accepted', 'remarks'].includes(x.result.outcome)) { const n = c.ncrs.find(y => y.id === x.relNcr); if (n) { n.verify = { outcome: 'closed', date: x.result.date || todayIso(), remarks: 'بسته شد با RFI ' + tgt.serial }; if (n.hold && n.hold.issued && !n.hold.released) n.hold.released = x.result.date || todayIso(); syncNcrDoc(n); } }
    await saveCtr(c, isNew ? 'ثبت RFI' : 'ویرایش RFI'); toast(isNew ? 'RFI ثبت شد: ' + tgt.serial : 'ذخیره شد', 'ok'); closeModal(); if (isNew) openRfi(c, tgt.id); route();
  };
}

/* ================================================================ NCR (F04) & holds */
function syncNcrDoc(n) { const d = docById(n.docId); if (!d) return; d.status = ncrOpen(n) ? 'Awaiting Reply' : 'Closed'; d.due = ncrOpen(n) ? (n.dueDate || '') : ''; d.updated = nowIso(); }
function wsNcr(body, c) {
  const ns = c.ncrs.slice().sort((a, b) => b.date.localeCompare(a.date));
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="bN">＋ صدور NCR</button><span class="sub">بحرانی: توقف + طرح اصلاحی ۲۴ ساعت · عمده: ۳ روز · جزئی: رفع ظرف ۷ روز (ماده ۱۲)</span></div>
  ${ns.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>تاریخ</th><th>سطح</th><th>ITP</th><th>محل</th><th>شرح</th><th>دستور توقف</th><th>مهلت پیمانکار</th><th>وضعیت</th></tr></thead><tbody>
  ${ns.map(n => { const late = ncrOpen(n) && n.dueDate && n.dueDate < todayIso();
    return `<tr data-id="${n.id}"><td class="ltr mono">${esc(n.serial)}</td><td class="ltr">${jStr(n.date)}</td><td>${badge(NCR_LEVELS[n.level].fa, n.level === 'minor' ? 'open' : 'bad')}</td><td class="c">${esc(n.itp)}</td><td>${esc(n.location)}</td><td class="wide">${esc(n.desc)}</td>
    <td>${n.hold && n.hold.issued ? (n.hold.released ? badge('آزاد شد ' + jStr(n.hold.released), 'done') : badge('توقف باز', 'bad')) : ''}</td><td class="ltr ${late ? 'overdue' : ''}">${jStr(n.dueDate)}${late ? ' ⚠' : ''}</td>
    <td>${ncrOpen(n) ? badge(n.contractor && n.contractor.action ? 'اقدام پیمانکار ثبت شد' : 'باز', 'open') : badge('بسته شد', 'done')}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">NCR صادر نشده است.</div>'}`;
  $('#bN').onclick = () => openNcr(c, null);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openNcr(c, tr.dataset.id));
}
function openNcr(c, id, preset = {}) {
  const isNew = !id; const src = isNew ? null : c.ncrs.find(n => n.id === id); if (!isNew && !src) return;
  const n = isNew ? { date: preset.date || todayIso(), itp: preset.itp || '', location: preset.location || '', level: 'major', reqRef: '', desc: '', evidence: '', hold: { issued: false, scope: '', released: '' }, dueDate: '', contractor: {}, verify: {}, visitId: preset.visitId || '', rfiId: preset.rfiId || '', clId: preset.clId || '' } : clone(src);
  n.hold = n.hold || {}; n.contractor = n.contractor || {}; n.verify = n.verify || {};
  const m = openModal(`${modalHead(isNew ? 'گزارش عدم انطباق (F04)' : `NCR <span class="ltr mono">${esc(src.serial)}</span>`, esc(c.no))}
  <div class="modal-body"><div class="sec-title">بخش ۱ – شرح عدم انطباق (توسط بازرس)</div><div class="grid">
    ${fld('تاریخ صدور', jdInp('nDate', n.date))}${fld('سطح', sel('nLevel', Object.entries(NCR_LEVELS).map(([k, x]) => [k, `${x.fa} – ${x.rule}`]), n.level), 'span2')}${fld('مهلت اقدام پیمانکار', jdInp('nDue', n.dueDate))}
    ${fld('فعالیت / ردیف ITP', sel('nItp', itpOpts(), n.itp), 'span2')}${fld('محل', inp('nLoc', n.location), 'span2')}
    ${fld('مرجع الزام (نقشه / مشخصات / استاندارد – شماره و بند)', inp('nReq', n.reqRef), 'span4')}
    ${fld('شرح عدم انطباق <span class="req">*</span>', txt('nDesc', n.desc, 3), 'span4')}
    ${fld('شواهد (تصاویر شماره… / گزارش / RFI شماره…)', inp('nEv', n.evidence), 'span2')}${fld('بازدید', sel('nVisit', [['', '—'], ...c.visits.map(v => [v.id, jStr(v.date) + ' ' + VISIT_KINDS[v.kind]])], n.visitId))}${fld('RFI', sel('nRfi', [['', '—'], ...c.rfis.map(r => [r.id, r.serial])], n.rfiId))}
    ${fld('دستور توقف (Hold)', chk('nHold', n.hold.issued, 'صادر می‌شود'))}${fld('دامنه توقف (فعالیت / محل)', inp('nScope', n.hold.scope), 'span2')}${fld('تاریخ آزادسازی توقف', jdInp('nRel', n.hold.released))}
  </div>
  <div class="sec-title">بخش ۲ – علت و اقدام اصلاحی (توسط پیمانکار)</div>${n.contractor.by ? `<div class="infobox" style="margin-bottom:8px">👤 پاسخ پیمانکار در پورتال توسط ${esc(n.contractor.by)} — ${stamp(n.contractor.at)}</div>` : ''}<div class="grid">
    ${fld('علت ریشه‌ای', txt('nRoot', n.contractor.rootCause, 2), 'span4')}${fld('نوع اقدام', sel('nAType', [['', '—'], ...Object.entries(ACTION_TYPES)], n.contractor.actionType), 'span2')}${fld('تاریخ انجام', jdInp('nADone', n.contractor.doneDate))}
    ${fld('شرح اقدام اصلاحی و پیشگیرانه', txt('nAct', n.contractor.action, 2), 'span4')}
  </div>
  <div class="sec-title">بخش ۳ – راستی‌آزمایی و بستن (توسط بازرس)</div><div class="grid">
    ${fld('نتیجه', sel('nVer', [['', '— در انتظار —'], ['closed', 'بسته شد'], ['open', 'باز می‌ماند'], ['released', 'دستور توقف آزاد شد']], n.verify.outcome), 'span2')}${fld('تاریخ', jdInp('nVDate', n.verify.date))}
    ${fld('ملاحظات', txt('nVRem', n.verify.remarks, 2), 'span4')}
  </div><div id="nFiles" class="mt"></div></div>
  <div class="modal-foot"><button class="btn primary" id="nSave">${isNew ? 'صدور NCR' : 'ذخیره'}</button>${!isNew ? '<button class="btn" id="nPrint">🖨 F04</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  const autoDue = () => { const d = jOf('nDate', m); if (d && (!vOf('nDue', m) || $('#nDue', m).dataset.auto)) { $('#nDue', m).value = jStr(addDays(d, NCR_LEVELS[vOf('nLevel', m)].days)); $('#nDue', m).dataset.auto = '1'; } if (vOf('nLevel', m) === 'critical' && !cOf('nHold', m)) $('#nHold', m).checked = true; };
  if (isNew) { $('#nDue', m).dataset.auto = '1'; autoDue(); }
  $('#nLevel', m).onchange = autoDue; $('#nDate', m).addEventListener('input', autoDue); $('#nDue', m).addEventListener('input', () => delete $('#nDue', m).dataset.auto);
  if (!isNew) { docFilesSection(m, 'nFiles', src.docId, 'F04 امضاشده، تصاویر و شواهد'); $('#nPrint', m).onclick = () => printF04(c, src); }
  $('#nSave', m).onclick = async () => {
    const ds = ['nDate', 'nDue', 'nRel', 'nADone', 'nVDate'].map(i => jOf(i, m)); if (ds.includes(null) || !ds[0]) return toast('تاریخ نامعتبر', 'err');
    if (!vOf('nDesc', m)) return toast('شرح عدم انطباق را وارد کنید', 'err');
    const ver = vOf('nVer', m);
    const x = { date: ds[0], dueDate: ds[1], level: vOf('nLevel', m), itp: vOf('nItp', m), location: vOf('nLoc', m), reqRef: vOf('nReq', m), desc: vOf('nDesc', m), evidence: vOf('nEv', m), visitId: vOf('nVisit', m), rfiId: vOf('nRfi', m),
      hold: { issued: cOf('nHold', m), scope: vOf('nScope', m), released: ds[2] || ((ver === 'released' || ver === 'closed') && cOf('nHold', m) ? (ds[4] || todayIso()) : '') },
      contractor: { ...n.contractor, rootCause: vOf('nRoot', m), actionType: vOf('nAType', m), action: vOf('nAct', m), doneDate: ds[3] }, verify: { outcome: ver, date: ds[4] || (ver ? todayIso() : ''), remarks: vOf('nVRem', m) } };
    let tgt;
    if (isNew) { tgt = { ...x, id: uid(), clId: n.clId || '', created: nowIso() }; const d = qcDoc(c, 'F04', x.date, `NCR (${NCR_LEVELS[x.level].fa}) – ${x.desc.slice(0, 60)}`, tgt.id, { status: 'Awaiting Reply', due: x.dueDate }); tgt.docId = d.id; tgt.serial = d.docNo; c.ncrs.push(tgt);
      if (x.rfiId) { const r = c.rfis.find(y => y.id === x.rfiId); if (r) { r.result = r.result || {}; if (!r.result.ncrId) r.result.ncrId = tgt.id; } }
      if (tgt.clId) { const cl = c.checklists.find(y => y.id === tgt.clId); if (cl && !cl.ncrId) cl.ncrId = tgt.id; } }
    else { tgt = src; Object.assign(tgt, x); const d = docById(tgt.docId); if (d) d.title = `NCR (${NCR_LEVELS[x.level].fa}) – ${x.desc.slice(0, 60)}`; }
    syncNcrDoc(tgt);
    await saveCtr(c, isNew ? 'صدور NCR' : 'ویرایش NCR'); if (isNew) notifyCustomer(c, 'tech', `NCR ${tgt.serial}`, `گزارش عدم انطباق ${tgt.serial} (${(NCR_LEVELS[tgt.level] || {}).fa || ''}) صادر شد: ${tgt.desc}\nمهلت اقدام: ${jStr(tgt.dueDate)}`); toast(isNew ? 'NCR صادر شد: ' + tgt.serial : 'ذخیره شد', 'ok'); closeModal(); if (isNew) openNcr(c, tgt.id); route();
  };
}

/* ================================================================ CHECKLISTS (CL-01..CL-13) */
function wsCl(body, c) {
  const cls = c.checklists.slice().sort((a, b) => b.date.localeCompare(a.date));
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="bC">＋ چک‌لیست جدید</button><span class="sub">هر بازرسی یک نسخه چک‌لیست تکمیل، امضا و به‌صورت PDF ارسال می‌شود (پیوست ۴)</span></div>
  ${cls.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>سریال</th><th>کد</th><th>عنوان</th><th>تاریخ</th><th>محل</th><th>ITP</th><th>پیشرفت</th><th>نتیجه</th></tr></thead><tbody>
  ${cls.map(x => { const p = clProgress(x); return `<tr data-id="${x.id}"><td class="ltr mono">${esc(x.serial)}</td><td class="ltr">${esc(x.code)}</td><td>${esc(QC_CL_TITLES[x.code])}</td><td class="ltr">${jStr(x.date)}</td><td>${esc(x.location)}</td><td class="c">${esc(x.itp || '')}</td>
    <td class="sub">${p.done}/${p.total}${p.nok ? ` · <span class="overdue">NOK ${p.nok}</span>` : ''}</td><td>${x.outcome ? badge(CL_OUTCOMES[x.outcome], { ok: 'done', remarks: 'done', nok: 'bad', hold: 'bad' }[x.outcome]) : badge('ناقص', 'open')}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">چک‌لیستی تکمیل نشده است.</div>'}
  <div class="card mt"><h3>چک‌لیست‌های پیوست ۴</h3><div class="cards small">${Object.keys(QC_CL_TITLES).map(k => `<div class="card clpick" data-code="${k}"><b class="ltr">${k}</b><div>${esc(QC_CL_TITLES[k])}</div><div class="sub">${k === 'CL-07' ? 'ثبت آزمون رشته‌ها' : (QC_CL[k] || []).length + ' آیتم'} · ${c.checklists.filter(x => x.code === k).length} نسخه</div></div>`).join('')}</div></div>`;
  $('#bC').onclick = () => pickChecklist(c);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openChecklist(c, tr.dataset.id));
  $$('.clpick', body).forEach(el => el.onclick = () => openChecklist(c, null, el.dataset.code));
}
function clProgress(x) {
  if (x.code === 'CL-07') { const rows = (x.rows || []).filter(r => r.sid); return { total: rows.length, done: rows.filter(r => r.res).length, nok: rows.filter(r => r.res === 'NOK').length }; }
  const it = x.items || []; return { total: it.length, done: it.filter(i => i.s).length, nok: it.filter(i => i.s === 'NOK').length };
}
function pickChecklist(c, preset = {}) {
  const m = openModal(`${modalHead('انتخاب چک‌لیست')}<div class="modal-body"><div class="cards small">${Object.keys(QC_CL_TITLES).map(k => `<div class="card clpick" data-code="${k}"><b class="ltr">${k}</b><div>${esc(QC_CL_TITLES[k])}</div></div>`).join('')}</div></div>`);
  $$('.clpick', m).forEach(el => el.onclick = () => { closeModal(); openChecklist(c, null, el.dataset.code, preset); });
}
function openChecklist(c, id, code, preset = {}) {
  const isNew = !id; const src = isNew ? null : c.checklists.find(x => x.id === id); if (!isNew && !src) return;
  code = isNew ? code : src.code; const is07 = code === 'CL-07';
  const tpl = (!isNew && src.tplItems) || QC_CL[code] || [];
  const x = isNew ? { code, date: todayIso(), location: '', itp: preset.itp || (QC_ITP.find(r => r.cl.includes(code)) || {}).no || '', rfiId: preset.rfiId || '', refDoc: '', visitId: preset.visitId || '', items: tpl.map(() => ({ s: '', v: '' })), rows: [], head: {}, outcome: '', ncrId: '', remarks: '' } : clone(src);
  x.head = x.head || {};
  const segBtn = (i, s) => `<button type="button" class="seg ${x.items[i].s === s ? 'on ' + s : ''}" data-i="${i}" data-s="${s}">${s === 'NA' ? 'N/A' : s}</button>`;
  const m = openModal(`${modalHead(`<span class="ltr">${code}</span> – ${esc(QC_CL_TITLES[code])}`, `${esc(c.no)}${!isNew ? ' · <span class="ltr mono">' + esc(src.serial) + '</span>' : ''}`)}
  <div class="modal-body">${confirmBanner(x, 'چک‌لیست')}<div class="grid">
    ${is07 ? fld('اینورتر / جعبه‌تقسیم', inp('kLoc', x.location), 'span2') + fld('تاریخ آزمون', jdInp('kDate', x.date)) + fld('ساعت', inpL('kTime', x.head.time)) +
      fld('تابش (W/m²)', numInp('kIrr', x.head.irr)) + fld('دمای ماژول (°C)', numInp('kTmp', x.head.tmp)) + fld('Voc مورد انتظار (V)', numInp('kVoc', x.head.voc)) + fld('Isc مورد انتظار (A)', numInp('kIsc', x.head.isc)) +
      fld('ابزار / شماره گواهی', inp('kInst', x.head.inst), 'span2')
    : fld('محل / محدوده', inp('kLoc', x.location), 'span2') + fld('تاریخ بازرسی', jdInp('kDate', x.date)) + fld('نقشه / مدرک مرجع', inpL('kRef', x.refDoc))}
    ${fld('ردیف ITP', sel('kItp', itpOpts(), x.itp), 'span2')}${fld('RFI', sel('kRfi', [['', '—'], ...c.rfis.map(r => [r.id, r.serial + ' ' + r.activity])], x.rfiId))}${fld('بازدید', sel('kVisit', [['', '—'], ...c.visits.map(v => [v.id, jStr(v.date)])], x.visitId))}
  </div>
  ${is07 ? `<div class="infobox mt">معیار پذیرش (IEC 62446-1): پلاریته صحیح؛ اختلاف Voc حداکثر ±۵٪ با مقدار مورد انتظار اصلاح‌شده دمایی و رشته‌های مشابه؛ Isc متناسب با تابش؛ مقاومت عایقی ≥ ۱ MΩ با ولتاژ آزمون ۱۰۰۰ V. <button class="btn sm" id="k07auto">ارزیابی خودکار</button></div><div id="k07"></div>`
    : `<div class="row mt"><span class="sub" id="kProg"></span><span class="spacer"></span><button class="btn sm" id="kAllOk">همه موارد خالی = OK</button></div>
    <div class="cl-items">${tpl.map((t, i) => `<div class="cl-item"><div class="cl-q"><b>${i + 1}.</b> ${esc(t[0])}<div class="sub">${esc(t[1])}</div></div>
      <div class="cl-a"><div class="segs">${segBtn(i, 'OK')}${segBtn(i, 'NOK')}${segBtn(i, 'NA')}</div><input type="text" class="cl-v" data-i="${i}" value="${esc(x.items[i].v)}" placeholder="ملاحظات / مقدار"></div></div>`).join('')}</div>`}
  <div class="grid mt">
    ${fld('نتیجه کلی', sel('kOut', [['', '—'], ...Object.entries(CL_OUTCOMES)], x.outcome), 'span2')}${fld('NCR', sel('kNcr', [['', '—'], ...c.ncrs.map(n => [n.id, ncrLabel(n)])], x.ncrId), 'span2')}
    ${fld('ملاحظات', txt('kRem', x.remarks, 2), 'span4')}
  </div><div id="kFiles" class="mt"></div></div>
  <div class="modal-foot"><button class="btn primary" id="kSave">${isNew ? 'ثبت و صدور سریال' : 'ذخیره'}</button>${!isNew ? `<button class="btn" id="kNcrNew">＋ NCR</button><button class="btn" id="kPrint">🖨 چاپ ${code}</button>` : ''}<span class="spacer"></span>${!isNew ? '<button class="btn danger" id="kDel">حذف</button>' : ''}<button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  let g07 = null;
  if (is07) {
    g07 = gridEditor($('#k07', m), [{ k: 'sid', label: 'شناسه رشته', type: 'ltr' }, { k: 'pol', label: 'پلاریته', type: 'chk' }, { k: 'voc', label: 'Voc (V)', type: 'num', w: '80px' }, { k: 'isc', label: 'Isc (A)', type: 'num', w: '70px' },
      { k: 'rp', label: 'R+ (MΩ)', type: 'num', w: '70px' }, { k: 'rn', label: 'R− (MΩ)', type: 'num', w: '70px' }, { k: 'res', label: 'نتیجه', type: 'sel', opts: [['', '—'], 'OK', 'NOK'] }], x.rows || [], { minRows: 20, blank: () => ({ pol: true }) });
    $('#k07auto', m).onclick = () => {
      const voc = parseNum(vOf('kVoc', m)); const rows = g07.read();
      rows.forEach(r => { if (!r.sid) return; const v = parseNum(r.voc), rp = parseNum(r.rp), rn = parseNum(r.rn); let ok = r.pol;
        if (voc && v !== '') ok = ok && Math.abs(v - voc) / voc <= 0.05; if (rp !== '') ok = ok && rp >= 1; if (rn !== '') ok = ok && rn >= 1; r.res = ok ? 'OK' : 'NOK'; });
      g07.render(rows); toast('ارزیابی انجام شد (Isc را با توجه به تابش بررسی کنید)');
    };
  } else {
    const prog = () => { const d = x.items.filter(i => i.s).length, nok = x.items.filter(i => i.s === 'NOK').length; $('#kProg', m).innerHTML = `${d} از ${x.items.length} آیتم${nok ? ` · <span class="overdue">NOK: ${nok}</span>` : ''}`; };
    $$('.seg', m).forEach(b => b.onclick = () => { const i = +b.dataset.i, s = b.dataset.s; x.items[i].s = x.items[i].s === s ? '' : s; $$(`.seg[data-i="${i}"]`, m).forEach(o => o.className = 'seg' + (x.items[i].s === o.dataset.s ? ' on ' + o.dataset.s : '')); prog(); });
    $('#kAllOk', m).onclick = () => { x.items.forEach((it, i) => { if (!it.s) { it.s = 'OK'; $$(`.seg[data-i="${i}"]`, m).forEach(o => o.className = 'seg' + (o.dataset.s === 'OK' ? ' on OK' : '')); } }); prog(); };
    prog();
  }
  if (!isNew) {
    docFilesSection(m, 'kFiles', src.docId, 'چک‌لیست امضاشده و تصاویر');
    $('#kPrint', m).onclick = () => printChecklist(c, src);
    $('#kNcrNew', m).onclick = () => openNcr(c, null, { itp: src.itp, location: src.location, visitId: src.visitId, rfiId: src.rfiId, clId: src.id, date: src.date });
    $('#kDel', m).onclick = async () => { if (!confirm('چک‌لیست حذف شود؟ سند مربوط باطل می‌شود.')) return; c.checklists = c.checklists.filter(y => y.id !== src.id); const d = docById(src.docId); if (d) { d.status = 'Void'; audit(d, 'ابطال', 'حذف چک‌لیست'); } await saveCtr(c, 'حذف چک‌لیست'); closeModal(); route(); };
  }
  $('#kSave', m).onclick = async () => {
    const date = jOf('kDate', m); if (!date) return toast('تاریخ نامعتبر', 'err');
    if (!is07) $$('.cl-v', m).forEach(e => { x.items[+e.dataset.i].v = e.value.trim(); });
    const y = { date, location: vOf('kLoc', m), itp: vOf('kItp', m), rfiId: vOf('kRfi', m), visitId: vOf('kVisit', m), outcome: vOf('kOut', m), ncrId: vOf('kNcr', m), remarks: vOf('kRem', m),
      refDoc: is07 ? '' : vOf('kRef', m), items: is07 ? [] : x.items, rows: is07 ? g07.read().filter(r => r.sid || r.voc) : [],
      head: is07 ? { time: vOf('kTime', m), irr: vOf('kIrr', m), tmp: vOf('kTmp', m), voc: vOf('kVoc', m), isc: vOf('kIsc', m), inst: vOf('kInst', m) } : {} };
    const p = clProgress({ code, ...y });
    if (!y.outcome && p.done === p.total && p.total) y.outcome = p.nok ? 'nok' : 'ok';
    let tgt;
    if (isNew) { tgt = { ...y, code, id: uid(), created: nowIso(), tplItems: clone(tpl) }; const d = qcDoc(c, 'CL', date, `${code} – ${QC_CL_TITLES[code]}${y.location ? ' – ' + y.location : ''}`, tgt.id); tgt.docId = d.id; tgt.serial = d.docNo; c.checklists.push(tgt); }
    else { tgt = src; Object.assign(tgt, y); const d = docById(tgt.docId); if (d) { d.title = `${code} – ${QC_CL_TITLES[code]}${y.location ? ' – ' + y.location : ''}`; d.date = date; } }
    await saveCtr(c, isNew ? 'ثبت چک‌لیست ' + code : 'ویرایش چک‌لیست ' + code); toast(isNew ? `ثبت شد: ${tgt.serial}` : 'ذخیره شد', 'ok');
    if (p.nok && !y.ncrId && isNew) toast('آیتم نامنطبق دارد — در صورت نیاز NCR صادر کنید', 'err');
    closeModal(); if (isNew) openChecklist(c, tgt.id); route();
  };
}

/* ================================================================ ITP */
function wsItp(body, c) {
  const ITP_ST = [['', '—'], ['ns', 'شروع نشده'], ['ip', 'در حال اجرا'], ['done', 'تکمیل'], ['na', 'موضوعیت ندارد']];
  let sec = '';
  body.innerHTML = `<div class="card"><h3>ماتریس بازرسی و آزمون (پیوست ۱) <span class="hint">H = نقطه توقف · W = نقطه مشاهده · R = بازبینی مدارک — شمارش‌ها خودکار از RFI، بازدید، چک‌لیست و NCR</span></h3>
  <div class="tbl-wrap" style="max-height:none"><table class="tbl itp"><thead><tr><th>#</th><th>فعالیت / آیتم بازرسی</th><th>معیار پذیرش</th><th>نوع</th><th>حجم</th><th>چک‌لیست</th><th>RFI</th><th>بازرسی</th><th>CL</th><th>NCR باز</th><th>وضعیت</th><th>یادداشت</th></tr></thead><tbody>
  ${QC_ITP.map(r => { const st = c.itp[r.no] || {}; const rf = c.rfis.filter(x => +x.itp === r.no).length, ac = sum(c.visits, v => (v.activities || []).filter(a => +a.itp === r.no).length), cl = c.checklists.filter(x => +x.itp === r.no).length, nc = c.ncrs.filter(x => +x.itp === r.no && ncrOpen(x)).length;
    const h = r.sec !== sec ? (sec = r.sec, `<tr class="sechead"><td colspan="12">${esc(r.sec)}</td></tr>`) : '';
    return h + `<tr class="${st.s === 'done' ? 'okrow' : ''}"><td>${r.no}</td><td>${esc(r.act)}</td><td class="sub">${esc(r.crit)}</td><td class="c"><b class="${r.type === 'H' ? 'overdue' : ''}">${r.type}</b></td><td class="sub">${esc(r.vol)}</td><td class="ltr sub">${esc(r.cl)}</td>
      <td class="c">${rf || ''}</td><td class="c">${ac || ''}</td><td class="c">${cl || ''}</td><td class="c ${nc ? 'overdue' : ''}">${nc || ''}</td>
      <td>${sel('', ITP_ST, st.s || '', `class="itp-s" data-no="${r.no}"`)}</td><td><input type="text" class="itp-n" data-no="${r.no}" value="${esc(st.n || '')}"></td></tr>`; }).join('')}
  </tbody></table></div><div class="row mt"><button class="btn primary" id="itpSave">ذخیره</button><button class="btn" id="itpPrint">🖨 چاپ وضعیت ITP</button></div></div>`;
  $('#itpSave').onclick = async () => { $$('.itp-s', body).forEach(s => { const no = s.dataset.no; c.itp[no] = { s: s.value, n: $(`.itp-n[data-no="${no}"]`, body).value.trim() }; }); await saveCtr(c, 'به‌روزرسانی ITP'); toast('ذخیره شد', 'ok'); route(); };
  $('#itpPrint').onclick = () => printItp(c);
}

/* ================================================================ F08 calibration */
function wsCalib(body, c) {
  const d = docById(c.calib.docId), t = todayIso();
  body.innerHTML = `<div class="card"><h3>فهرست ابزار و تجهیزات اندازه‌گیری کالیبره (F08) ${d ? `<span class="hint ltr">${esc(d.docNo)}</span>` : ''}</h3>
  <div class="warnbox" style="margin-bottom:8px">ابزار فاقد گواهی کالیبراسیون معتبر، مجاز به استفاده در بازرسی‌ها و آزمون‌ها نیست و نتایج حاصل از آن پذیرفته نمی‌شود.</div>
  <div id="calGrid"></div><div class="row mt"><button class="btn primary" id="calSave">${d ? 'ذخیره' : 'ذخیره و صدور سریال F08'}</button><button class="btn" id="calPrint">🖨 F08</button></div><div id="calFiles" class="mt"></div></div>`;
  const g = gridEditor($('#calGrid'), [{ k: 'tool', label: 'نام ابزار / دستگاه' }, { k: 'maker', label: 'سازنده / مدل' }, { k: 'serialNo', label: 'شماره سریال', type: 'ltr' }, { k: 'range', label: 'محدوده / دقت', type: 'ltr' },
    { k: 'cert', label: 'شماره گواهی و مرجع', type: 'ltr' }, { k: 'validTo', label: 'تاریخ اعتبار', type: 'jd' }, { k: 'approved', label: 'تأیید بازرس', type: 'chk' }], c.calib.items);
  $$('#calGrid tbody tr').forEach((tr, i) => { const it = c.calib.items[i]; if (it && it.validTo && it.validTo < t) tr.classList.add('od'); });
  docFilesSection(body, 'calFiles', c.calib.docId, 'F08 امضاشده و گواهی‌های کالیبراسیون');
  $('#calSave').onclick = async () => {
    c.calib.items = g.read().filter(x => x.tool || x.serialNo);
    if (!c.calib.docId) { const nd = qcDoc(c, 'F08', todayIso(), 'فهرست ابزار و تجهیزات اندازه‌گیری کالیبره', 'calib'); c.calib.docId = nd.id; }
    await saveCtr(c, 'به‌روزرسانی F08'); toast('ذخیره شد', 'ok'); route();
  };
  $('#calPrint').onclick = () => printF08(c);
}

/* ================================================================ F06 punch list */
function wsPunch(body, c) {
  const d = docById(c.punch.docId), P = c.punch;
  body.innerHTML = `<div class="card"><h3>پانچ‌لیست کیفی (F06) ${d ? `<span class="hint ltr">${esc(d.docNo)}</span>` : ''}</h3>
  <div class="infobox">دسته A: مانع راه‌اندازی / تحویل – باید پیش از راه‌اندازی رفع شود. دسته B: غیرمانع – طبق برنامه توافق‌شده رفع شود.</div>
  <div class="grid mt">${fld('محدوده / سیستم', inp('pScope', P.scope), 'span2')}${fld('تاریخ بازرسی', jdInp('pDate', P.date))}</div>
  <div id="pGrid" class="mt"></div><div class="row mt"><button class="btn primary" id="pSave">${d ? 'ذخیره' : 'ذخیره و صدور سریال F06'}</button><button class="btn" id="pPrint">🖨 F06</button>
  <span class="sub">A باز: ${P.items.filter(x => x.cat === 'A' && !x.verified).length} · B باز: ${P.items.filter(x => x.cat === 'B' && !x.verified).length} · تأییدشده: ${P.items.filter(x => x.verified).length}</span></div><div id="pFiles" class="mt"></div></div>`;
  const g = gridEditor($('#pGrid'), [{ k: 'loc', label: 'محل / تجهیز' }, { k: 'desc', label: 'شرح مورد' }, { k: 'cat', label: 'دسته', type: 'sel', opts: ['A', 'B'] }, { k: 'resp', label: 'مسئول' },
    { k: 'due', label: 'مهلت', type: 'jd' }, { k: 'closed', label: 'تاریخ رفع', type: 'jd' }, { k: 'contractorNote', label: 'توضیح پیمانکار' }, { k: 'verified', label: 'تأیید بازرس', type: 'chk' }], P.items, { minRows: 5, blank: () => ({ cat: 'A' }) });
  docFilesSection(body, 'pFiles', P.docId, 'F06 امضاشده');
  $('#pSave').onclick = async () => {
    const date = jOf('pDate'); if (date === null) return toast('تاریخ نامعتبر', 'err');
    P.scope = vOf('pScope'); P.date = date; P.items = g.read().filter(x => x.desc || x.loc);
    if (!P.docId && P.items.length) { const nd = qcDoc(c, 'F06', date || todayIso(), 'پانچ‌لیست کیفی' + (P.scope ? ' – ' + P.scope : ''), 'punch'); P.docId = nd.id; }
    await saveCtr(c, 'به‌روزرسانی پانچ‌لیست'); toast('ذخیره شد', 'ok'); route();
  };
  $('#pPrint').onclick = () => printF06(c);
}

/* ================================================================ F05 monthly */
function periodKpis(c, a, b) {
  const s = c.info.startDate || '0000';
  const K = (x, y) => {
    const vis = c.visits.filter(v => inRange(v.date, x, y));
    const rf = c.rfis.filter(r => inRange(r.reqDate, x, y));
    const ncrNew = c.ncrs.filter(n => inRange(n.date, x, y));
    return {
      visits: vis, billable: sum(vis, visitBillable), rfi: rf.length, rfiOk: rf.filter(r => r.result && ['accepted', 'remarks'].includes(r.result.outcome)).length,
      cl: c.checklists.filter(k => inRange(k.date, x, y)).length,
      ncr: { critical: ncrNew.filter(n => n.level === 'critical').length, major: ncrNew.filter(n => n.level === 'major').length, minor: ncrNew.filter(n => n.level === 'minor').length },
      closed: c.ncrs.filter(n => n.verify && n.verify.outcome === 'closed' && inRange(n.verify.date, x, y)).length,
      openAtEnd: c.ncrs.filter(n => n.date <= y && !(n.verify && n.verify.outcome === 'closed' && n.verify.date <= y)).length,
      holdsIssued: c.ncrs.filter(n => n.hold && n.hold.issued && inRange(n.date, x, y)).length, holdsReleased: c.ncrs.filter(n => n.hold && inRange(n.hold.released, x, y)).length,
      notDone: vis.filter(v => !v.done && v.reason && (NOTDONE_REASONS[v.reason] || [0, false])[1]).length,
    };
  };
  return { m: K(a, b), cum: K(s, b) };
}
function wsMonthly(body, c) {
  const ps = ctrPeriods(c), t = todayIso();
  body.innerHTML = !ps.length ? '<div class="warnbox">ابتدا تاریخ صورت‌جلسه شروع خدمات را در «اطلاعات و طرفین» ثبت کنید.</div>' : `<div class="card"><h3>گزارش ماهانه وضعیت کیفیت (F05) و صورتحساب ماهانه <span class="hint">هر دو تا روز پنجم ماه بعد (بند ۴-۶ ج و ۶-۲)</span></h3>
  <div class="tbl-wrap" style="max-height:none"><table class="tbl"><thead><tr><th>ماه</th><th>دوره</th><th>بازدید قابل پرداخت</th><th>مبلغ کارکرد</th><th>NCR جدید</th><th>F05</th><th>صورتحساب</th><th>سررسید</th></tr></thead><tbody>
  ${ps.map(p => { const k = periodKpis(c, p.from, p.to).m, mr = c.monthly.find(x => x.i === p.i) || {}, d = docById(mr.docId), inv = invById(mr.invoiceId), ip = inv ? invPayments(inv) : null, late = p.to < t && p.due < t && (!d || !inv);
    return `<tr data-i="${p.i}" class="${p.from > t ? 'future' : ''}"><td><b>${p.i}</b> ${p.label ? `<span class="sub">${esc(p.label)}</span>` : ''}</td><td class="ltr sub">${jStr(p.from)} – ${jStr(p.to)}</td><td class="c">${k.billable}</td><td class="num">${fmtMoney(k.billable * (+c.commercial.ratePerVisit || 0))}</td>
      <td class="c">${k.ncr.critical + k.ncr.major + k.ncr.minor || ''}</td><td class="ltr mono sub">${d ? esc(d.docNo) : ''}</td><td>${inv ? `<span class="ltr mono sub">${esc(inv.no)}</span> ${badge(PAY_ST[ip.st][0], PAY_ST[ip.st][1])}` : ''}</td><td class="ltr ${late ? 'overdue' : ''}">${jStr(p.due)}${late ? ' ⚠' : ''}</td></tr>`; }).join('')}
  </tbody></table></div></div>`;
  $$('tbody tr[data-i]', body).forEach(tr => tr.onclick = () => openMonthly(c, +tr.dataset.i));
}
function openMonthly(c, i) {
  const p = ctrPeriods(c).find(x => x.i === i); if (!p) return;
  let mr = c.monthly.find(x => x.i === i); const isNew = !mr; if (!mr) mr = { id: uid(), i, trends: '', recs: '', docId: '', invoiceId: '' };
  const { m: k, cum } = periodKpis(c, p.from, p.to), rate = +c.commercial.ratePerVisit || 0;
  const row = (l, a, b) => `<tr><td>${l}</td><td class="c">${a}</td><td class="c">${b}</td></tr>`;
  const md = openModal(`${modalHead(`گزارش ماهانه – ماه ${i}${p.label ? ' (' + esc(p.label) + ')' : ''}`, `${jStr(p.from)} تا ${jStr(p.to)} · ${esc(c.no)}${docById(mr.docId) ? ' · <span class="ltr">' + esc(docById(mr.docId).docNo) + '</span>' : ''}`)}
  <div class="modal-body">${confirmBanner(mr, 'گزارش ماهانه')}<div class="sec-title">۱ – بازدیدهای انجام‌شده در ماه</div>
  ${k.visits.length ? `<table class="tbl mini"><tr><th>تاریخ</th><th>نوع</th><th>بازرس</th><th>F03 / F07</th><th>قابل پرداخت</th></tr>${k.visits.map(v => `<tr><td class="ltr">${jStr(v.date)}</td><td>${VISIT_KINDS[v.kind]}${!v.done ? ' – انجام نشد' : ''}</td><td>${esc(v.inspectors)}</td><td class="ltr sub">${[docById(v.f03DocId), docById(v.f07DocId)].filter(Boolean).map(d => d.docNo).join(' / ')}</td><td class="c">${visitBillable(v)}</td></tr>`).join('')}</table>` : '<div class="sub">بازدیدی ثبت نشده.</div>'}
  <div class="sec-title">۲ – شاخص‌های کیفی (محاسبه خودکار)</div>
  <table class="tbl mini"><tr><th>شاخص</th><th>این ماه</th><th>تجمعی</th></tr>
    ${row('تعداد RFI دریافتی / پذیرفته در بار اول', `${k.rfi} / ${k.rfiOk}`, `${cum.rfi} / ${cum.rfiOk}`)}${row('تعداد چک‌لیست‌های تکمیل‌شده', k.cl, cum.cl)}
    ${row('NCR جدید (بحرانی / عمده / جزئی)', `${k.ncr.critical} / ${k.ncr.major} / ${k.ncr.minor}`, `${cum.ncr.critical} / ${cum.ncr.major} / ${cum.ncr.minor}`)}${row('NCR بسته‌شده', k.closed, cum.closed)}
    ${row('NCR باز انباشته', k.openAtEnd, cum.openAtEnd)}${row('دستورهای توقف صادرشده / آزادشده', `${k.holdsIssued} / ${k.holdsReleased}`, `${cum.holdsIssued} / ${cum.holdsReleased}`)}${row('بازدیدهای انجام‌نشده به دلیل پیمانکار', k.notDone, cum.notDone)}</table>
  ${fld('۳ – عدم انطباق‌های مهم، روندها و ریسک‌های کیفی', txt('mT', mr.trends, 3), 'full')}${fld('۴ – توصیه‌ها و برنامه ماه آینده', txt('mR', mr.recs, 3), 'full')}
  <div class="sec-title">۵ – کارکرد قابل پرداخت</div><table class="tbl mini"><tr><th>تعداد بازدید</th><th>نرخ هر بازدید</th><th>مبلغ (${unit()})</th></tr><tr><td class="c">${k.billable}</td><td class="num">${fmtMoney(rate)}</td><td class="num"><b>${fmtMoney(k.billable * rate)}</b></td></tr></table>
  <div id="mFiles" class="mt"></div></div>
  <div class="modal-foot"><button class="btn primary" id="mSave">${mr.docId ? 'ذخیره' : 'ذخیره و صدور سریال F05'}</button><button class="btn" id="mPrint">🖨 F05</button>
    ${mr.invoiceId && invById(mr.invoiceId) ? '<button class="btn" id="mInvO">🧾 صورتحساب این ماه</button>' : '<button class="btn gold" id="mInv">🧾 صدور صورتحساب این ماه</button>'}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  docFilesSection(md, 'mFiles', mr.docId, 'F05 امضاشده');
  const save = async () => {
    mr.trends = vOf('mT', md); mr.recs = vOf('mR', md);
    if (isNew && !c.monthly.includes(mr)) c.monthly.push(mr);
    if (!mr.docId) { const d = qcDoc(c, 'F05', p.to <= todayIso() ? todayIso() : p.to, `گزارش ماهانه وضعیت کیفیت – ماه ${i}${p.label ? ' (' + p.label + ')' : ''}`, mr.id); mr.docId = d.id; }
    await saveCtr(c, 'گزارش ماهانه ' + i);
  };
  $('#mSave', md).onclick = async () => { await save(); toast('ذخیره شد', 'ok'); closeModal(); openMonthly(c, i); route(); };
  $('#mPrint', md).onclick = () => { mr.trends = vOf('mT', md); mr.recs = vOf('mR', md); printF05(c, p, mr); };
  if ($('#mInvO', md)) $('#mInvO', md).onclick = () => openInvoice(mr.invoiceId);
  if ($('#mInv', md)) $('#mInv', md).onclick = async () => {
    if (!c.monthly.includes(mr)) { mr.trends = vOf('mT', md); mr.recs = vOf('mR', md); c.monthly.push(mr); await persist(); }
    if (!k.billable) return toast('در این دوره بازدید قابل پرداخت ثبت نشده است', 'err');
    const a = advanceStatus(c), sub = k.billable * rate, adv = Math.max(0, Math.min(a.remaining, Math.round(sub * (+c.commercial.advancePct || 0) / 100)));
    const vat = c.commercial.vatRate != null && c.commercial.vatRate !== '' ? c.commercial.vatRate : S().finance.vatRate;
    closeModal();
    openInvoice(null, { kind: 'invoice', contractId: c.id, due: addWorkdays(todayIso(), +c.commercial.payDays || 10), vatRate: vat,
      items: [{ desc: `خدمات کنترل کیفیت غیرمقیم – ماه ${i}${p.label ? ' (' + p.label + ')' : ''} از ${jStr(p.from)} تا ${jStr(p.to)} – مستند به صورت‌جلسات F07`, unit: 'بازدید', qty: k.billable, price: rate }],
      deductions: adv ? [{ label: `استهلاک پیش‌پرداخت (${c.commercial.advancePct}٪)`, kind: 'advance', amount: adv }] : [],
      notes: `بر اساس قرارداد ${c.no} – بند ۵-۳ و ۶-۲. مهلت پرداخت ${c.commercial.payDays || 10} روز کاری.`,
      onCreate: inv => { mr.invoiceId = inv.id; inv.month = i; } });
  };
}

/* ================================================================ contract finance tab */
function wsFin(body, c) {
  const a = advanceStatus(c), inv = db.invoices.filter(v => v.contractId === c.id).sort((x, y) => y.date.localeCompare(x.date)), rc = db.receipts.filter(r => r.contractId === c.id).sort((x, y) => y.date.localeCompare(x.date));
  const ms = kindOf(c).qc ? '' : milestonesCard(c);
  body.innerHTML = ms + `<div class="card"><h3>پیش‌پرداخت</h3>
    <div class="tiles"><div class="tile"><div class="v ltr">${fmtMoney(a.target)}</div><div class="l">پیش‌پرداخت قراردادی (${c.commercial.advancePct}٪)</div></div>
    <div class="tile"><div class="v ltr" style="color:var(--ok)">${fmtMoney(a.received)}</div><div class="l">دریافت‌شده${a.pendingAdv ? ' · چک در جریان ' + fmtMoney(a.pendingAdv) : ''}</div></div>
    <div class="tile"><div class="v ltr">${fmtMoney(a.recovered)}</div><div class="l">مستهلک‌شده از صورتحساب‌ها</div></div><div class="tile"><div class="v ltr">${fmtMoney(a.remaining)}</div><div class="l">مانده پیش‌پرداخت</div></div></div>
    <div class="row"><button class="btn" id="fAdvPi">📄 پیش‌فاکتور پیش‌پرداخت</button><button class="btn gold" id="fAdvR">💰 ثبت دریافت پیش‌پرداخت</button><button class="btn primary" id="fInv">＋ فاکتور</button><button class="btn" id="fRc">＋ دریافت</button><button class="btn" id="fSt">🖨 صورت‌حساب مشتری</button></div></div>
  <div class="two"><div class="card"><h3>فاکتورها و پیش‌فاکتورها</h3>${inv.length ? `<table class="tbl mini">${inv.map(v => { const p = invPayments(v); return `<tr data-inv="${v.id}" style="cursor:pointer"><td class="ltr mono">${esc(v.no)}</td><td class="ltr">${jStr(v.date)}</td><td class="num">${fmtMoney(p.payable)}</td><td>${badge(PAY_ST[p.st][0], PAY_ST[p.st][1])}</td></tr>`; }).join('')}</table>` : '<div class="sub">—</div>'}</div>
  <div class="card"><h3>دریافت‌ها</h3>${rc.length ? `<table class="tbl mini">${rc.map(r => `<tr data-rc="${r.id}" style="cursor:pointer"><td class="ltr mono">${esc(r.no)}</td><td class="ltr">${jStr(r.date)}</td><td>${METHODS[r.method]}${r.isAdvance ? ' (پیش‌پرداخت)' : ''}${r.method === 'cheque' ? ' – ' + CHEQUE_ST[r.cheque.status] : ''}</td><td class="num">${fmtMoney(r.amount)}</td></tr>`).join('')}</table>` : '<div class="sub">—</div>'}</div></div>`;
  if (ms) bindMilestones(body, c);
  $('#fAdvPi').onclick = () => openInvoice(null, { kind: 'proforma', contractId: c.id, vatRate: 0, items: [{ desc: `پیش‌پرداخت ${c.commercial.advancePct}٪ مبلغ کل برآوردی قرارداد ${c.no} (بند ۶-۱)`, unit: 'مقطوع', qty: 1, price: a.target }], notes: 'پیش‌پرداخت به‌تناسب از صورتحساب‌های ماهانه کسر می‌شود.' });
  $('#fAdvR').onclick = () => openReceipt(null, { customerId: c.customerId, contractId: c.id, isAdvance: true, amount: Math.max(0, a.target - a.received - a.pendingAdv), note: 'پیش‌پرداخت قرارداد ' + c.no });
  $('#fInv').onclick = () => openInvoice(null, { kind: 'invoice', contractId: c.id });
  $('#fRc').onclick = () => openReceipt(null, { customerId: c.customerId, contractId: c.id });
  $('#fSt').onclick = () => c.customerId && printStatement(c.customerId);
  $$('[data-inv]', body).forEach(tr => tr.onclick = () => openInvoice(tr.dataset.inv));
  $$('[data-rc]', body).forEach(tr => tr.onclick = () => openReceipt(tr.dataset.rc));
}
