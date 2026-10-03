'use strict';
/* =====================================================================
   TAPIK customer portal — uses the shared engine with a filtered
   copy of the data; every change goes through /api/portal/action
   ===================================================================== */
const P = () => db.portal || {};
const PP = () => (db.portal && db.portal.perms) || { tech: true, docs: true, req: true, contract: true, fin: true, approve: true };
const myCtr = id => db.contracts.find(c => c.id === id);
async function loadView() { const d = await api('/api/portal/data'); db = d; dbRev = d._rev; return d; }
async function act(type, contractId, payload = {}) {
  const r = await api('/api/portal/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, type, contractId }) });
  await loadView(); return r;
}
async function stage(c, files) {
  const out = [];
  for (const f of files) {
    try { out.push(await api(`/api/portal/upload?contractId=${encodeURIComponent(c.id)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f })); }
    catch (e) { toast(`بارگذاری «${f.name}» ناموفق: ${e.message}`, 'err'); }
  }
  return out;
}
const pendingList = (m, id, arr) => { $('#' + id, m).innerHTML = arr.map((f, i) => `<div class="att"><span>📎</span><span class="nm">${esc(f.name)}</span><span class="sub ltr">${fmtSize(f.size)}</span><button class="btn sm danger" data-rm="${i}">✕</button></div>`).join(''); $$(`#${id} [data-rm]`, m).forEach(b => b.onclick = () => { arr.splice(+b.dataset.rm, 1); pendingList(m, id, arr); }); };
const ro = (label, val, cls = '') => fld(label, `<div class="rov">${val || '<span class="sub">—</span>'}</div>`, cls);
const busy = (btn, on) => { if (btn) { btn.disabled = on; btn.dataset.t = btn.dataset.t || btn.textContent; btn.textContent = on ? '⏳ در حال ارسال…' : btn.dataset.t; } };
async function run(btn, fn) { busy(btn, true); try { await fn(); } catch (e) { toast(e.message, 'err'); } finally { busy(btn, false); } }

/* ---------------------------------------------------------------- to-do for the customer */
function todos() {
  const out = [];
  for (const c of db.contracts) {
    const pp = PP();
    if (pp.tech) {
    for (const n of c.ncrs || []) if (ncrOpen(n) && !(n.contractor && n.contractor.action)) out.push({ ic: '⚠', t: `پاسخ به NCR ${n.serial} (${NCR_LEVELS[n.level].fa}) — مهلت ${jStr(n.dueDate)}`, late: n.dueDate && n.dueDate < todayIso(), go: () => { go(`c/${c.id}/ncr`); setTimeout(() => pNcr(c, n.id), 60); } });
    for (const v of c.visits || []) if (pp.approve && v.f07DocId && !v.confirm) out.push({ ic: '✍', t: `تأیید صورت‌جلسه بازدید ${jStr(v.date)}`, go: () => { go(`c/${c.id}/visits`); setTimeout(() => pVisit(c, v.id), 60); } });
    for (const x of c.tests || []) if (pp.approve && x.status === 'issued') out.push({ ic: '🧪', t: `تأیید تست‌شیت ${x.serial}: ${tsTitle(tplById(x.tpl), x)}`, go: () => { go(`c/${c.id}/tests`); setTimeout(() => pTest(c, x.id), 60); } });
    for (const x of c.punch && c.punch.items || []) if (!x.closed && !x.verified) out.push({ ic: '📌', t: `رفع مورد پانچ‌لیست: ${x.desc}`, go: () => go(`c/${c.id}/punch`) });
    }
    if (pp.fin && pp.approve) for (const x of c.ipcs || []) if (x.status === 'submitted') out.push({ ic: '🧾', t: `بررسی و تأیید صورت وضعیت شماره ${x.seq} (${x.serial})`, go: () => { go(`c/${c.id}/ipc`); setTimeout(() => pIpc(c, x.id), 60); } });
    if (pp.req && pp.approve) for (const q of c.requests || []) if (q.quote && q.quote.status === 'pending') out.push({ ic: '💼', t: `پاسخ به پیشنهاد تهیه سند ${q.serial}: ${q.title}`, go: () => { go(`c/${c.id}/req`); setTimeout(() => pReq(c, q.id), 60); } });
    if (pp.docs && pp.approve) for (const d of db.docs) if (d.links.contractId === c.id && isRevisable(d.typ) && d.typ !== 'CTR' && ['IFA', 'IFR'].includes(curRev(d).purpose) && !curRev(d).review) out.push({ ic: '📄', t: `بررسی و اعلام نظر: ${d.docNo} ${revLabel(d.rev)} – ${d.title}`, late: d.due && d.due < todayIso(), go: () => pDoc(d.id) });
    for (const q of c.requests || []) if (q.status === 'answered' && !(q.quote && q.quote.status === 'pending')) out.push({ ic: '💬', t: `پاسخ تاپیک به درخواست ${q.serial}`, go: () => { go(`c/${c.id}/req`); setTimeout(() => pReq(c, q.id), 60); } });
  }
  for (const t of db.tasks || []) if (taskOpen(t) && t.assignee === P().user.id) out.push({ ic: '✅', t: `وظیفه ${t.no}: ${t.title}${t.due ? ' — مهلت ' + jStr(t.due) : ''}`, late: t.due && t.due < todayIso(), go: () => pTask(t.id) });
  for (const v of db.invoices.filter(v => v.kind === 'invoice')) { const p = invPayments(v); if (p.balance > 0) out.push({ ic: '🧾', t: `پرداخت فاکتور ${v.no} — مانده ${fmtMoney(p.balance)} ${unit()}`, late: p.overdue, go: () => pInvoice(v.id) }); }
  return out;
}

/* ---------------------------------------------------------------- home */
function pHome(main) {
  const td = todos(); const act = (db.activity || []).slice(-15).reverse();
  main.innerHTML = `<div class="card"><h3>خوش آمدید، ${esc(P().user.name)} <span class="hint">${esc(P().customerName)}</span></h3>
  ${td.length ? `<div class="sub" style="margin-bottom:8px">موارد نیازمند اقدام شما:</div>${td.map((x, i) => `<div class="todo" data-i="${i}"><span class="ic">${x.ic}</span><span class="tt">${esc(x.t)}</span>${x.late ? badge('سررسید گذشته', 'bad') : ''}<span class="sub">›</span></div>`).join('')}` : '<div class="infobox">مورد باز برای اقدام شما وجود ندارد ✓</div>'}</div>
  <div class="cards">${db.contracts.map(c => { const K = kindOf(c), openReq = (c.requests || []).filter(reqOpen).length;
    return `<div class="card ctr" data-id="${c.id}"><div class="row"><b class="ltr mono">${esc(c.no)}</b>${badge(K.short, 'info')}${badge(CTR_STATUS[c.status][0], CTR_STATUS[c.status][1])}</div><div class="ctitle">${esc(c.title)}</div>
    <div class="sub">${esc((proj(c.prj) || {}).nameFa || c.prj)}</div>
    <div class="sub">${K.qc && PP().tech ? `بازدید: ${c.visits.length} · NCR باز: ${c.ncrs.filter(ncrOpen).length} · ` : ''}${K.tests && PP().tech ? `تست‌شیت: ${(c.tests || []).length} · ` : ''}${PP().req ? `درخواست باز: ${openReq} · ` : ''}اسناد: ${db.docs.filter(d => d.links.contractId === c.id).length}</div></div>`; }).join('') || '<div class="card empty">قراردادی برای شما فعال نشده است.</div>'}</div>
  ${act.length ? `<div class="card mt"><h3>آخرین فعالیت‌ها</h3><table class="tbl mini">${act.map(a => `<tr><td class="ltr sub" style="white-space:nowrap">${stamp(a.t)}</td><td>${esc(a.text)}</td><td class="sub">${esc(a.user)}</td></tr>`).join('')}</table></div>` : ''}`;
  $$('.todo', main).forEach(el => el.onclick = () => td[+el.dataset.i].go());
  $$('.card.ctr', main).forEach(el => el.onclick = () => go('c/' + el.dataset.id));
}

/* ---------------------------------------------------------------- contract workspace */
function pContract(main, args) {
  const c = myCtr(args[0]); if (!c) return pHome(main);
  const K = kindOf(c), tab = args[1] || 'overview';
  const pp = PP();
  const tabs = [['overview', '📊 خلاصه'], ...(K.qc && pp.tech ? [['visits', '🚗 بازدیدها'], ['rfi', '📨 درخواست بازرسی (RFI)'], ['ncr', '⚠ NCR'], ['cl', '✅ چک‌لیست‌ها'], ['calib', '🔧 ابزار کالیبره (F08)'], ['punch', '📌 پانچ‌لیست'], ['monthly', '📅 گزارش ماهانه']] : []),
    ...(K.tests && pp.tech ? [['tests', '🧪 تست‌شیت‌ها'], ...(K.qc ? [] : [['punch', '📌 پانچ‌لیست']])] : []),
    ...(K.mdr && (pp.docs || pp.tech) ? [['mdr', '🗂 فهرست مدارک']] : []), ...(pp.docs || pp.tech || pp.contract ? [['docs', '📄 اسناد']] : []), ...(pp.req ? [['req', '🎫 درخواست‌ها']] : []),
    ...(K.ipc && pp.fin ? [['ipc', '🧾 صورت وضعیت']] : []), ...(pp.fin ? [['fin', '💰 مالی']] : [])];
  main.innerHTML = `<div class="ws-head"><a href="#home" class="sub">خانه</a> › <b class="ltr mono">${esc(c.no)}</b> ${badge(K.short, 'info')} <span class="ctitle">${esc(c.title)}</span></div>
  <div class="subtabs scroll">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" data-t="${k}">${l}</button>`).join('')}</div><div id="wsBody"></div>`;
  $$('.subtabs button', main).forEach(b => b.onclick = () => go(`c/${c.id}/${b.dataset.t}`));
  const body = $('#wsBody');
  ({ overview: pOverview, visits: pVisits, rfi: pRfis, ncr: pNcrs, cl: pCls, calib: pCalib, punch: pPunch, monthly: pMonthlies, mdr: pMdr, docs: pDocs, req: pReqs, fin: pFin, tests: pTests, ipc: pIpcs }[tab] || pOverview)(body, c);
}
function pOverview(body, c) {
  const K = kindOf(c), e = ctrEnd(c);
  body.innerHTML = `<div class="two"><div class="card"><h3>مشخصات قرارداد</h3><table class="kvt">
    <tr><td>نوع</td><td>${esc(K.fa)}</td></tr><tr><td>پروژه</td><td>${esc((proj(c.prj) || {}).nameFa || c.prj)}</td></tr><tr><td>کارفرمای اصلی</td><td>${esc(c.info.employer || '—')}</td></tr>
    <tr><td>تاریخ امضا</td><td>${jStr(c.info.signDate) || '—'}</td></tr><tr><td>شروع خدمات</td><td>${jStr(c.info.startDate) || '—'}</td></tr><tr><td>پایان</td><td>${jStr(e) || '—'}</td></tr>
    <tr><td>رابط شما</td><td>${esc((c.info.contact || {}).name || '—')}</td></tr><tr><td>نماینده تاپیک</td><td>${esc((c.info.our || {}).rep || c.info.inspectors || '—')} ${(c.info.our || {}).phone ? `<span class="ltr">${esc(c.info.our.phone)}</span>` : ''}</td></tr></table>
    ${PP().contract && (c.obligations || []).length ? `<div class="sub mt">تعهدات قرارداد: ${c.obligations.length} مورد</div>` : ''}</div>
  <div class="card"><h3>اقدام سریع</h3><div class="row" style="flex-direction:column;align-items:stretch">
    ${K.qc && PP().tech ? '<button class="btn primary" id="xCall">🚨 درخواست بازدید خارج از نوبت</button><button class="btn" id="xRfi">📨 درخواست بازرسی (RFI – نقطه توقف/مشاهده)</button>' : ''}
    ${K.design && PP().req ? '<button class="btn primary" id="xDrq">📄 درخواست تهیه سند (DRQ)</button>' : ''}
    ${PP().req ? '<button class="btn" id="xTask">✅ وظیفه / کار جدید برای تاپیک</button>' : ''}${PP().contract ? '<button class="btn" id="xPrint">🖨 چاپ قرارداد</button>' : ''}
    ${PP().req ? `<button class="btn ${K.qc || K.design ? '' : 'primary'}" id="xReq">🎫 ثبت درخواست / ${esc(K.reqTypes.filter(t => t !== DRQ)[0])}</button>` : ''}</div>
    ${K.qc && PP().tech ? `<div class="sub mt">بازدیدهای انجام‌شده: ${c.visits.filter(v => v.done).length} · NCR باز: ${c.ncrs.filter(ncrOpen).length} · دستور توقف باز: ${c.ncrs.filter(holdOpen).length}</div>` : ''}</div></div>
  ${c.docId && docById(c.docId) ? `<div class="card"><h3>سند قرارداد</h3>${curRev(docById(c.docId)).files.map(f => fileRow(f)).join('') || '<div class="sub">—</div>'}</div>` : ''}`;
  bindFileRows(body);
  if ($('#xCall')) $('#xCall').onclick = () => pNewRfi(c, true);
  if ($('#xRfi')) $('#xRfi').onclick = () => pNewRfi(c, false);
  if ($('#xReq')) $('#xReq').onclick = () => pNewReq(c);
  if ($('#xDrq')) $('#xDrq').onclick = () => pNewDrq(c);
  if ($('#xTask')) $('#xTask').onclick = () => pNewTask(c.id); if ($('#xPrint')) $('#xPrint').onclick = () => printContract(c);
}

/* ---- visits */
function pVisits(body, c) {
  const vs = c.visits.slice().sort((a, b) => b.date.localeCompare(a.date));
  body.innerHTML = vs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>تاریخ</th><th>نوع</th><th>بازرس</th><th>وضعیت</th><th>قابل محاسبه</th><th>گزارش</th><th>تأیید شما</th></tr></thead><tbody>
  ${vs.map(v => `<tr data-id="${v.id}"><td class="ltr">${jStr(v.date)}</td><td>${VISIT_KINDS[v.kind]}</td><td>${esc(v.inspectors)}</td><td>${v.done ? badge('انجام شد', 'done') : badge('انجام نشد', 'bad')}</td><td class="c">${visitBillable(v)}</td>
    <td class="ltr sub">${[docById(v.f07DocId), docById(v.f03DocId)].filter(Boolean).map(d => d.docNo).join('<br>')}</td><td>${v.confirm ? badge(v.confirm.agree ? 'تأیید شد' : 'اعتراض', v.confirm.agree ? 'done' : 'bad') : badge('در انتظار', 'open')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">بازدیدی ثبت نشده است.</div>';
  $$('tbody tr', body).forEach(tr => tr.onclick = () => pVisit(c, tr.dataset.id));
}
function pVisit(c, id) {
  const v = c.visits.find(x => x.id === id); if (!v) return;
  const RES = { OK: 'پذیرفته', REM: 'با ملاحظات', NOK: 'رد / NCR', HOLD: 'توقف' };
  const m = openModal(`${modalHead(`بازدید ${jStr(v.date)} – ${VISIT_KINDS[v.kind]}`, esc(c.no))}
  <div class="modal-body ro"><div class="grid">${ro('بازرس(ان)', esc(v.inspectors))}${ro('ورود / خروج', `<span class="ltr">${esc(v.arrive || '—')} / ${esc(v.leave || '—')}</span>`)}${ro('نماینده حاضر', esc(v.repPresent ? v.repName : '—'))}${ro('وضعیت', v.done ? 'انجام شد' : 'انجام نشد – ' + esc((NOTDONE_REASONS[v.reason] || [''])[0]))}
    ${ro('امکانات فراهم‌شده', Object.entries(FACILITIES).filter(([k]) => v.facilities && v.facilities[k]).map(([, l]) => l).join('، '), 'span4')}${ro('خلاصه اقدامات', esc(v.summary), 'span4')}</div>
  ${(v.activities || []).length ? `<div class="sec-title">فعالیت‌های بازرسی‌شده</div><table class="tbl mini">${v.activities.map(a => `<tr><td>${esc(a.itp ? a.itp + '. ' + ((itpRow(a.itp) || {}).act || '') : '')}</td><td>${esc(a.location)}</td><td>${esc(a.type)}</td><td>${esc(RES[a.result] || '')}</td></tr>`).join('')}</table>` : ''}
  ${v.remarks ? `<div class="sec-title">ملاحظات و برنامه بعدی</div><div class="box">${esc(v.remarks)}</div>` : ''}
  <div class="sec-title">فایل‌ها</div>${[docById(v.f07DocId), docById(v.f03DocId)].filter(Boolean).flatMap(d => curRev(d).files).map(f => fileRow(f)).join('') || '<div class="sub">—</div>'}
  <div class="sec-title">تأیید صورت‌جلسه (به‌جای امضا)</div>
  ${!PP().approve && !v.confirm ? '<div class="sub">در انتظار تأیید نماینده مجاز شرکت شما.</div>' : ''}${v.confirm ? `<div class="${v.confirm.agree ? 'infobox' : 'warnbox'}">${v.confirm.agree ? 'تأیید شد' : 'اعتراض ثبت شد'} توسط ${esc(v.confirm.name)} — ${stamp(v.confirm.at)}${v.confirm.comment ? ' — «' + esc(v.confirm.comment) + '»' : ''}</div>` : ''}
  ${PP().approve ? `<div class="grid mt">${fld('نام تأییدکننده', inp('cfName', P().user.name))}${fld('توضیح / اعتراض (اختیاری)', inp('cfCm', ''), 'span3')}</div>` : ''}</div>
  <div class="modal-foot">${PP().approve ? '<button class="btn primary" id="cfOk">✔ تأیید صورت‌جلسه</button><button class="btn danger" id="cfNo">✘ ثبت اعتراض</button>' : ''}<button class="btn" id="cfP7">🖨 F07</button>${v.f03DocId ? '<button class="btn" id="cfP3">🖨 F03</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  bindFileRows(m);
  const send = (agree, btn) => run(btn, async () => { if (!agree && !vOf('cfCm', m)) throw new Error('متن اعتراض را بنویسید'); await act('visit.confirm', c.id, { id: v.id, agree, name: vOf('cfName', m), comment: vOf('cfCm', m) }); toast(agree ? 'تأیید ثبت شد' : 'اعتراض ثبت شد', 'ok'); closeModal(); route(); });
  if ($('#cfOk', m)) { $('#cfOk', m).onclick = e => send(true, e.target); $('#cfNo', m).onclick = e => send(false, e.target); }
  $('#cfP7', m).onclick = () => printF07(c, v); if ($('#cfP3', m)) $('#cfP3', m).onclick = () => printF03(c, v);
}

/* ---- RFI */
function pRfis(body, c) {
  const rs = c.rfis.slice().sort((a, b) => (b.reqDate || '').localeCompare(a.reqDate || ''));
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="nR">＋ درخواست بازرسی (RFI)</button><button class="btn" id="nC">🚨 درخواست بازدید خارج از نوبت</button><span class="sub">نقاط توقف (H) و مشاهده (W) را حداقل ۴۸ ساعت قبل اعلام کنید.</span></div>
  ${rs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>سریال</th><th>شماره شما</th><th>درخواست</th><th>تاریخ پیشنهادی</th><th>فعالیت</th><th>محل</th><th>نوع</th><th>نتیجه</th></tr></thead><tbody>
  ${rs.map(r => `<tr data-id="${r.id}" class="${r.cancelled ? 'void' : ''}"><td class="ltr mono">${esc(r.serial)}${r.callout ? ' ' + badge('خارج از نوبت', 'open') : ''}</td><td class="ltr">${esc(r.rfiNo)}</td><td class="ltr">${jStr(r.reqDate)}</td><td class="ltr">${jStr(r.propDate)} ${esc(r.propTime || '')}</td><td>${esc(r.activity)}</td><td>${esc(r.location)}</td><td>${esc(r.type)}</td>
    <td class="keep">${r.cancelled ? badge('لغو', 'void') : r.result && r.result.outcome ? badge(RFI_OUTCOMES[r.result.outcome], { accepted: 'done', remarks: 'done', rejected: 'bad', hold: 'bad' }[r.result.outcome]) : badge('در انتظار بازرسی', 'open')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">درخواستی ثبت نشده است.</div>'}`;
  $('#nR').onclick = () => pNewRfi(c, false); $('#nC').onclick = () => pNewRfi(c, true);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => pRfiView(c, tr.dataset.id));
}
function pNewRfi(c, callout) {
  const files = [];
  const m = openModal(`${modalHead(callout ? '🚨 درخواست بازدید خارج از نوبت' : 'درخواست بازرسی (F01)', esc(c.no) + (callout ? ' — حضور خارج از بازدیدهای دوره‌ای، یک بازدید مستقل محسوب می‌شود (بند ۴-۳)' : ''))}
  <div class="modal-body"><div class="grid">
    ${fld('شماره RFI شما', inpL('rNo', ''))}${fld('تاریخ پیشنهادی بازرسی <span class="req">*</span>', jdInp('rProp', ''))}${fld('ساعت', inpL('rTime', '', 'placeholder="09:00"'))}${fld('نوع بازرسی', sel('rType', Object.entries(RFI_TYPES), callout ? 'W' : 'H'))}
    ${fld('ردیف ITP', sel('rItp', itpOpts(), ''), 'span2')}${fld('NCR مربوط (برای آزادسازی / بستن)', sel('rRel', [['', '—'], ...c.ncrs.filter(ncrOpen).map(n => [n.id, ncrLabel(n)])], ''), 'span2')}
    ${fld('فعالیت / آیتم بازرسی <span class="req">*</span>', inp('rAct', ''), 'span2')}${fld('محل (بلوک / ردیف / اینورتر / تابلو)', inp('rLoc', ''), 'span2')}
    ${fld('مدارک مرجع (شماره نقشه / ویرایش)', inpL('rRefs', ''), 'span2')}
    ${fld('مدارک پیوست', `<div class="chips">${[['qc', 'چک‌لیست QC داخلی'], ['test', 'گزارش آزمون'], ['cal', 'گواهی کالیبراسیون'], ['dwg', 'نقشه']].map(([k, l]) => chk('att_' + k, false, l)).join('')}</div>`, 'span2')}
  </div><div id="rWarn"></div>
  <div class="infobox mt">با ارسال، اعلام می‌کنید کار موضوع درخواست توسط QC داخلی شما کنترل شده و آماده بازرسی است.</div>
  <div class="sec-title">پیوست‌ها (چک‌لیست داخلی، گزارش آزمون، نقشه)</div><div id="rF"></div>${dropZone('rdz')}</div>
  <div class="modal-foot"><button class="btn primary" id="rSend">ارسال درخواست</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'lg' });
  bindDrop(m, 'rdz', f => { files.push(...f); pendingList(m, 'rF', files); });
  const warn = () => { const b = jOf('rProp', m); $('#rWarn', m).innerHTML = b && daysBetween(todayIso(), b) < 2 && ['H', 'W'].includes(vOf('rType', m)) ? '<div class="warnbox">⚠ کمتر از ۴۸ ساعت تا موعد پیشنهادی (بند ۴-۳ و ۸-۱ ب)</div>' : ''; };
  $('#rProp', m).addEventListener('input', warn); $('#rType', m).onchange = warn;
  $('#rItp', m).onchange = () => { const it = itpRow(vOf('rItp', m)); if (it) { if (!vOf('rAct', m)) $('#rAct', m).value = it.act; if (['H', 'W', 'R'].includes(it.type)) $('#rType', m).value = it.type; warn(); } };
  $('#rSend', m).onclick = e => run(e.target, async () => {
    const prop = jOf('rProp', m); if (!prop) throw new Error('تاریخ پیشنهادی را وارد کنید'); if (!vOf('rAct', m)) throw new Error('فعالیت را وارد کنید');
    const up = await stage(c, files);
    const r = await act('rfi.create', c.id, { callout, rfiNo: vOf('rNo', m), propDate: prop, propTime: vOf('rTime', m), itype: vOf('rType', m), itp: vOf('rItp', m), relNcr: vOf('rRel', m), activity: vOf('rAct', m), location: vOf('rLoc', m), refDocs: vOf('rRefs', m),
      att: { qc: cOf('att_qc', m), test: cOf('att_test', m), cal: cOf('att_cal', m), dwg: cOf('att_dwg', m) }, files: up });
    toast('درخواست ثبت شد: ' + r.serial, 'ok'); closeModal(); go(`c/${c.id}/rfi`);
  });
}
function pRfiView(c, id) {
  const r = c.rfis.find(x => x.id === id); if (!r) return; const res = r.result || {}, d = docById(r.docId);
  const m = openModal(`${modalHead(`${r.callout ? 'درخواست بازدید خارج از نوبت' : 'RFI'} <span class="ltr mono">${esc(r.serial)}</span>`, esc(c.no))}
  <div class="modal-body ro"><div class="grid">${ro('شماره شما', esc(r.rfiNo))}${ro('تاریخ درخواست', jStr(r.reqDate))}${ro('تاریخ پیشنهادی', jStr(r.propDate) + ' ' + esc(r.propTime || ''))}${ro('نوع', esc(RFI_TYPES[r.type] || r.type))}
    ${ro('فعالیت', esc(r.activity), 'span2')}${ro('محل', esc(r.location), 'span2')}</div>
  <div class="sec-title">نتیجه بازرسی</div>${res.outcome ? `<div class="grid">${ro('تاریخ بازرسی', jStr(res.date))}${ro('نتیجه', esc(RFI_OUTCOMES[res.outcome]), 'span2')}${ro('NCR', esc((c.ncrs.find(n => n.id === res.ncrId) || {}).serial || '—'))}${ro('ملاحظات بازرس', esc(res.remarks), 'span4')}</div>` : '<div class="sub">هنوز بازرسی انجام نشده است.</div>'}
  <div class="sec-title">فایل‌ها</div>${d ? curRev(d).files.map(f => fileRow(f)).join('') || '<div class="sub">—</div>' : ''}</div>
  <div class="modal-foot"><button class="btn" id="rP">🖨 F01</button>${!res.outcome && !r.cancelled && r.source === 'portal' ? '<button class="btn danger" id="rC">لغو درخواست</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  bindFileRows(m); $('#rP', m).onclick = () => printF01(c, r);
  if ($('#rC', m)) $('#rC', m).onclick = e => { if (confirm('درخواست لغو شود؟')) run(e.target, async () => { await act('rfi.cancel', c.id, { id: r.id }); toast('لغو شد'); closeModal(); route(); }); };
}

/* ---- NCR */
function pNcrs(body, c) {
  const ns = c.ncrs.slice().sort((a, b) => b.date.localeCompare(a.date));
  body.innerHTML = ns.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>تاریخ</th><th>سطح</th><th>محل</th><th>شرح</th><th>توقف</th><th>مهلت اقدام شما</th><th>وضعیت</th></tr></thead><tbody>
  ${ns.map(n => { const late = ncrOpen(n) && n.dueDate && n.dueDate < todayIso(); return `<tr data-id="${n.id}"><td class="ltr mono">${esc(n.serial)}</td><td class="ltr">${jStr(n.date)}</td><td>${badge(NCR_LEVELS[n.level].fa, n.level === 'minor' ? 'open' : 'bad')}</td><td>${esc(n.location)}</td><td class="wide">${esc(n.desc)}</td>
    <td>${holdOpen(n) ? badge('توقف باز', 'bad') : n.hold && n.hold.issued ? badge('آزاد شد', 'done') : ''}</td><td class="ltr ${late ? 'overdue' : ''}">${jStr(n.dueDate)}</td>
    <td>${!ncrOpen(n) ? badge('بسته شد', 'done') : n.contractor && n.contractor.action ? badge('پاسخ داده شد – در انتظار راستی‌آزمایی', 'info') : badge('در انتظار پاسخ شما', 'open')}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">NCR صادر نشده است.</div>';
  $$('tbody tr', body).forEach(tr => tr.onclick = () => pNcr(c, tr.dataset.id));
}
function pNcr(c, id) {
  const n = c.ncrs.find(x => x.id === id); if (!n) return; const C = n.contractor || {}, V = n.verify || {}, open = ncrOpen(n), d = docById(n.docId); const files = [];
  const m = openModal(`${modalHead(`NCR <span class="ltr mono">${esc(n.serial)}</span>`, `${esc(c.no)} — سطح ${NCR_LEVELS[n.level].fa}: ${NCR_LEVELS[n.level].rule}`)}
  <div class="modal-body"><div class="sec-title">بخش ۱ – شرح عدم انطباق (بازرس)</div><div class="grid ro">
    ${ro('تاریخ صدور', jStr(n.date))}${ro('مهلت اقدام', jStr(n.dueDate))}${ro('ردیف ITP', esc(n.itp ? n.itp + '. ' + ((itpRow(n.itp) || {}).act || '') : ''), 'span2')}${ro('محل', esc(n.location), 'span2')}${ro('مرجع الزام', esc(n.reqRef), 'span2')}
    ${ro('شرح', esc(n.desc), 'span4')}${ro('دستور توقف', n.hold && n.hold.issued ? `صادر شده – دامنه: ${esc(n.hold.scope)}${n.hold.released ? ' — آزاد شد ' + jStr(n.hold.released) : ''}` : 'ندارد', 'span4')}</div>
  <div class="sec-title">بخش ۲ – علت و اقدام اصلاحی (شما)</div>
  ${C.by ? `<div class="infobox" style="margin-bottom:8px">آخرین پاسخ: ${esc(C.by)} — ${jStr((C.at || '').slice(0, 10))}</div>` : ''}
  <div class="grid">${fld('علت ریشه‌ای', txt('nRoot', C.rootCause || '', 2, open ? '' : 'readonly'), 'span4')}${fld('نوع اقدام', sel('nAType', [['', '—'], ...Object.entries(ACTION_TYPES)], C.actionType || '', open ? '' : 'disabled'), 'span2')}${fld('تاریخ انجام', jdInp('nDone', C.doneDate || '', open ? '' : 'readonly'))}
    ${fld('شرح اقدام اصلاحی و پیشگیرانه <span class="req">*</span>', txt('nAct', C.action || '', 3, open ? '' : 'readonly'), 'span4')}</div>
  ${open ? `<div class="sub mt">مستندات اقدام اصلاحی (تصویر، گزارش آزمون):</div><div id="nF"></div>${dropZone('ndz')}` : ''}
  <div class="sec-title">بخش ۳ – راستی‌آزمایی و بستن (بازرس)</div>${V.outcome ? `<div class="grid ro">${ro('نتیجه', { closed: 'بسته شد', open: 'باز می‌ماند', released: 'دستور توقف آزاد شد' }[V.outcome])}${ro('تاریخ', jStr(V.date))}${ro('ملاحظات', esc(V.remarks), 'span2')}</div>` : '<div class="sub">در انتظار راستی‌آزمایی بازرس (در بازدید بعدی یا به‌صورت دفتری).</div>'}
  <div class="sec-title">فایل‌ها</div><div id="nFiles">${d ? curRev(d).files.map(f => fileRow(f)).join('') || '<div class="sub">—</div>' : ''}</div></div>
  <div class="modal-foot">${open ? '<button class="btn primary" id="nSend">ارسال پاسخ</button>' : ''}<button class="btn" id="nP">🖨 F04</button><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  bindFileRows($('#nFiles', m));
  if (open) bindDrop(m, 'ndz', f => { files.push(...f); pendingList(m, 'nF', files); });
  $('#nP', m).onclick = () => printF04(c, n);
  if ($('#nSend', m)) $('#nSend', m).onclick = e => run(e.target, async () => {
    const done = jOf('nDone', m); if (done === null) throw new Error('تاریخ نامعتبر'); if (!vOf('nAct', m)) throw new Error('شرح اقدام اصلاحی را وارد کنید');
    const up = await stage(c, files);
    await act('ncr.respond', c.id, { id: n.id, rootCause: vOf('nRoot', m), actionType: vOf('nAType', m), action: vOf('nAct', m), doneDate: done, files: up });
    toast('پاسخ ارسال شد', 'ok'); closeModal(); route();
  });
}

/* ---- checklists, monthly, calib, punch */
function pAckBlock(x, label) {
  return `<div class="sec-title">تأیید ${label}</div>${x.confirm ? `<div class="${x.confirm.agree ? 'infobox' : 'warnbox'}">${x.confirm.agree ? 'تأیید شد' : 'اعتراض ثبت شد'} توسط ${esc(x.confirm.name)} — ${stamp(x.confirm.at)}${x.confirm.comment ? ' — «' + esc(x.confirm.comment) + '»' : ''}</div>` : ''}
  ${PP().approve ? `<div class="grid mt">${fld('نام', inp('akName', P().user.name))}${fld('توضیح / اعتراض', inp('akCm', ''), 'span3')}</div>` : ''}`;
}
function bindAck(m, c, kind, id) {
  const send = (agree, btn) => run(btn, async () => { if (!agree && !vOf('akCm', m)) throw new Error('متن اعتراض را بنویسید'); await act('form.ack', c.id, { kind, id, agree, name: vOf('akName', m), comment: vOf('akCm', m) }); toast('ثبت شد', 'ok'); closeModal(); route(); });
  if (!$('#akOk', m)) return; $('#akOk', m).onclick = e => send(true, e.target); $('#akNo', m).onclick = e => send(false, e.target);
}
const ackBtns = { toString: () => PP().approve ? '<button class="btn primary" id="akOk">✔ تأیید</button><button class="btn danger" id="akNo">✘ اعتراض</button>' : '' };
function pCls(body, c) {
  const cls = c.checklists.slice().sort((a, b) => b.date.localeCompare(a.date));
  body.innerHTML = cls.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>سریال</th><th>چک‌لیست</th><th>تاریخ</th><th>محل</th><th>نتیجه</th><th>تأیید شما</th></tr></thead><tbody>
  ${cls.map(x => `<tr data-id="${x.id}"><td class="ltr mono">${esc(x.serial)}</td><td><span class="ltr">${esc(x.code)}</span> ${esc(QC_CL_TITLES[x.code])}</td><td class="ltr">${jStr(x.date)}</td><td>${esc(x.location)}</td><td>${x.outcome ? badge(CL_OUTCOMES[x.outcome], { ok: 'done', remarks: 'done', nok: 'bad', hold: 'bad' }[x.outcome]) : ''}</td><td>${x.confirm ? badge(x.confirm.agree ? 'تأیید' : 'اعتراض', x.confirm.agree ? 'done' : 'bad') : badge('در انتظار', 'open')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">چک‌لیستی ثبت نشده است.</div>';
  $$('tbody tr', body).forEach(tr => tr.onclick = () => {
    const x = c.checklists.find(y => y.id === tr.dataset.id); const d = docById(x.docId);
    const items = x.code === 'CL-07' ? `<table class="tbl mini"><tr><th>رشته</th><th>Voc</th><th>Isc</th><th>R+</th><th>R−</th><th>نتیجه</th></tr>${(x.rows || []).map(r => `<tr><td class="ltr">${esc(r.sid)}</td><td class="num">${esc(r.voc)}</td><td class="num">${esc(r.isc)}</td><td class="num">${esc(r.rp)}</td><td class="num">${esc(r.rn)}</td><td>${esc(r.res)}</td></tr>`).join('')}</table>`
      : `<table class="tbl mini">${(x.tplItems || QC_CL[x.code] || []).map((t, i) => { const a = x.items[i] || {}; return `<tr><td>${i + 1}. ${esc(t[0])}</td><td>${a.s ? badge(a.s === 'NA' ? 'N/A' : a.s, a.s === 'OK' ? 'done' : a.s === 'NOK' ? 'bad' : '') : ''}</td><td class="sub">${esc(a.v || '')}</td></tr>`; }).join('')}</table>`;
    const m = openModal(`${modalHead(`<span class="ltr">${esc(x.code)}</span> – ${esc(QC_CL_TITLES[x.code])}`, `<span class="ltr">${esc(x.serial)}</span> · ${jStr(x.date)} · ${esc(x.location)}`)}
      <div class="modal-body">${items}${x.remarks ? `<div class="box mt">${esc(x.remarks)}</div>` : ''}<div class="sec-title">فایل‌ها</div>${d ? curRev(d).files.map(f => fileRow(f)).join('') || '<div class="sub">—</div>' : ''}${pAckBlock(x, 'چک‌لیست')}</div>
      <div class="modal-foot">${ackBtns}<button class="btn" id="clP">🖨 چاپ</button><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
    bindFileRows(m); bindAck(m, c, 'cl', x.id); $('#clP', m).onclick = () => printChecklist(c, x);
  });
}
function pMonthlies(body, c) {
  const ps = ctrPeriods(c); const rows = c.monthly.filter(x => x.docId).map(x => ({ x, p: ps.find(p => p.i === x.i) })).filter(o => o.p);
  body.innerHTML = rows.length ? `<table class="tbl"><thead><tr><th>ماه</th><th>دوره</th><th>بازدید قابل پرداخت</th><th>گزارش</th><th>تأیید شما</th></tr></thead><tbody>
  ${rows.map(({ x, p }) => `<tr data-i="${x.i}"><td>${p.i} ${esc(p.label || '')}</td><td class="ltr sub">${jStr(p.from)} – ${jStr(p.to)}</td><td class="c">${periodKpis(c, p.from, p.to).m.billable}</td><td class="ltr sub">${esc((docById(x.docId) || {}).docNo || '')}</td><td>${x.confirm ? badge(x.confirm.agree ? 'تأیید' : 'اعتراض', x.confirm.agree ? 'done' : 'bad') : badge('در انتظار', 'open')}</td></tr>`).join('')}</tbody></table>` : '<div class="card empty">گزارش ماهانه‌ای صادر نشده است.</div>';
  $$('tbody tr', body).forEach(tr => tr.onclick = () => {
    const x = c.monthly.find(y => y.i === +tr.dataset.i), p = ps.find(q => q.i === x.i), k = periodKpis(c, p.from, p.to).m, d = docById(x.docId);
    const m = openModal(`${modalHead(`گزارش ماهانه – ماه ${p.i} ${esc(p.label || '')}`, `${jStr(p.from)} تا ${jStr(p.to)}`)}
      <div class="modal-body"><table class="kvt"><tr><td>بازدیدهای قابل پرداخت</td><td>${k.billable}</td></tr><tr><td>NCR جدید (بحرانی/عمده/جزئی)</td><td>${k.ncr.critical}/${k.ncr.major}/${k.ncr.minor}</td></tr><tr><td>NCR بسته‌شده</td><td>${k.closed}</td></tr><tr><td>NCR باز انباشته</td><td>${k.openAtEnd}</td></tr></table>
      ${x.trends ? `<div class="sec-title">روندها و ریسک‌ها</div><div class="box">${esc(x.trends)}</div>` : ''}${x.recs ? `<div class="sec-title">توصیه‌ها</div><div class="box">${esc(x.recs)}</div>` : ''}
      <div class="sec-title">فایل‌ها</div>${d ? curRev(d).files.map(f => fileRow(f)).join('') || '<div class="sub">—</div>' : ''}${pAckBlock(x, 'گزارش ماهانه')}</div>
      <div class="modal-foot">${ackBtns}<button class="btn" id="mP">🖨 F05</button><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
    bindFileRows(m); bindAck(m, c, 'monthly', x.id); $('#mP', m).onclick = () => printF05(c, p, x);
  });
}
function pCalib(body, c) {
  body.innerHTML = `<div class="card"><h3>فهرست ابزار و تجهیزات اندازه‌گیری کالیبره (F08) <span class="hint">اطلاعات ابزار و گواهی‌ها را وارد کنید؛ ستون «تأیید» توسط بازرس تکمیل می‌شود</span></h3>
  <div class="warnbox">ابزار فاقد گواهی کالیبراسیون معتبر، مجاز به استفاده در بازرسی‌ها و آزمون‌ها نیست.</div><div id="cg"></div>
  <div class="row mt"><button class="btn primary" id="cSave">ارسال / ذخیره</button><button class="btn" id="cP">🖨 F08</button></div>
  <div class="sub mt">تصویر گواهی‌ها را از زبانه «درخواست‌ها» یا مکاتبه ارسال کنید.</div></div>`;
  const g = gridEditor($('#cg'), [{ k: 'tool', label: 'نام ابزار / دستگاه' }, { k: 'maker', label: 'سازنده / مدل' }, { k: 'serialNo', label: 'شماره سریال', type: 'ltr' }, { k: 'range', label: 'محدوده / دقت', type: 'ltr' }, { k: 'cert', label: 'شماره گواهی و مرجع', type: 'ltr' }, { k: 'validTo', label: 'تاریخ اعتبار', type: 'jd' }, { k: 'approved', label: 'تأیید بازرس', type: 'chk' }], c.calib.items);
  $$('#cg input[data-k=approved]').forEach(x => x.disabled = true);
  $('#cSave').onclick = e => run(e.target, async () => { await act('calib.save', c.id, { items: g.read() }); toast('ذخیره شد', 'ok'); route(); });
  $('#cP').onclick = () => printF08(c);
}
function pPunch(body, c) {
  const P2 = c.punch;
  body.innerHTML = P2.items.length ? `<div class="card"><h3>پانچ‌لیست کیفی ${esc(P2.scope || '')}</h3><table class="tbl"><thead><tr><th>محل</th><th>شرح</th><th>دسته</th><th>مسئول</th><th>مهلت</th><th>رفع</th><th>تأیید بازرس</th><th></th></tr></thead><tbody>
  ${P2.items.map(x => `<tr><td>${esc(x.loc)}</td><td>${esc(x.desc)}</td><td>${badge(x.cat, x.cat === 'A' ? 'bad' : 'open')}</td><td>${esc(x.resp)}</td><td class="ltr">${jStr(x.due)}</td><td class="ltr">${jStr(x.closed)}${x.contractorNote ? `<div class="sub">${esc(x.contractorNote)}</div>` : ''}</td><td>${x.verified ? badge('✔', 'done') : ''}</td>
    <td>${!x.verified ? `<button class="btn sm" data-p="${x.id}">اعلام رفع</button>` : ''}</td></tr>`).join('')}</tbody></table><button class="btn mt" id="pP">🖨 F06</button></div>` : '<div class="card empty">پانچ‌لیستی ثبت نشده است.</div>';
  if ($('#pP')) $('#pP').onclick = () => printF06(c);
  $$('[data-p]', body).forEach(b => b.onclick = () => {
    const m = openModal(`${modalHead('اعلام رفع مورد پانچ‌لیست')}<div class="modal-body"><div class="grid">${fld('تاریخ رفع', jdInp('pc', todayIso()))}${fld('توضیح', inp('pn', ''), 'span3')}</div></div>
      <div class="modal-foot"><button class="btn primary" id="ps">ارسال</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`);
    $('#ps', m).onclick = e => run(e.target, async () => { const d = jOf('pc', m); if (!d) throw new Error('تاریخ نامعتبر'); await act('punch.update', c.id, { id: b.dataset.p, closed: d, note: vOf('pn', m) }); toast('ثبت شد', 'ok'); closeModal(); route(); });
  });
}

/* ---- documents, MDR, review */
function pDocs(body, c) {
  const list = db.docs.filter(d => d.links.contractId === c.id).sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created));
  body.innerHTML = list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره سند</th><th>تاریخ</th><th>عنوان</th><th>هدف</th><th>نظر شما</th><th>وضعیت</th><th>📎</th></tr></thead><tbody>
  ${list.map(d => { const r = curRev(d), need = isRevisable(d.typ) && ['IFA', 'IFR'].includes(r.purpose) && !r.review;
    return `<tr data-id="${d.id}"><td class="docno-cell"><span class="ltr mono">${esc(d.docNo)}</span>${d.clientNo ? `<div class="sub ltr mono">${esc(d.clientNo)}</div>` : ''}${d.rev !== '' ? `<span class="rev ltr">${esc(revLabel(d.rev))}</span>` : ''}</td><td class="ltr">${jStr(d.date)}</td><td class="wide">${esc(d.title)}</td>
    <td>${r.purpose ? badge(r.purpose, 'info') : ''}</td><td>${r.review ? badge(reviewFa(r.review.code), reviewCls(r.review.code)) : need ? badge('منتظر نظر شما', 'open') : ''}</td><td>${statusBadge(d.status)}</td><td>${sum(d.revisions, x => x.files.length) || ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">سندی به اشتراک گذاشته نشده است.</div>';
  $$('tbody tr', body).forEach(tr => tr.onclick = () => {
    const d = docById(tr.dataset.id), L = d.links || {};
    if (L.formKind === 'REQ') return pReq(c, L.formId); if (L.formKind === 'F01') return pRfiView(c, L.formId);
    if (L.formKind === 'F04') return pNcr(c, L.formId); if (L.formKind === 'TS') return pTest(c, L.formId); if (L.formKind === 'IPC') return pIpc(c, L.formId); if (L.formKind === 'F07' || L.formKind === 'F03') return pVisit(c, L.formId);
    pDoc(d.id);
  });
}
function pMdr(body, c) {
  const rows = (c.mdr || []).map(x => ({ x, d: docById(x.docId) }));
  body.innerHTML = rows.length ? `<table class="tbl"><thead><tr><th>کد</th><th>عنوان مدرک</th><th>برنامه</th><th>شماره سند</th><th>ویرایش</th><th>هدف</th><th>نظر شما</th></tr></thead><tbody>
  ${rows.map(({ x, d }) => { const r = d && curRev(d); return `<tr ${d ? `data-id="${d.id}"` : ''}><td class="ltr">${esc(x.code)}</td><td>${esc(x.title)}</td><td class="ltr">${jStr(x.planned)}</td><td class="ltr mono">${d ? esc(d.docNo) : '<span class="sub">در دست تهیه</span>'}</td><td class="ltr">${d ? esc(revLabel(d.rev)) : ''}</td><td>${r && r.purpose ? badge(r.purpose, 'info') : ''}</td><td>${r && r.review ? badge(reviewFa(r.review.code), reviewCls(r.review.code)) : ''}</td></tr>`; }).join('')}</tbody></table>` : '<div class="card empty">فهرست مدارک هنوز تعریف نشده است.</div>';
  $$('tbody tr[data-id]', body).forEach(tr => tr.onclick = () => pDoc(tr.dataset.id));
}
function pDoc(id) {
  const d = docById(id); if (!d) return; const c = myCtr(d.links.contractId); const files = [];
  const cur = curRev(d), canReview = isRevisable(d.typ) && statusKind(d.status) !== 'void' && PP().approve && PP().docs && !(d.links && d.links.formKind);
  const m = openModal(`${modalHead(`<span class="ltr mono">${esc(d.docNo)}</span> ${d.rev !== '' ? `<span class="rev">${esc(revLabel(d.rev))}</span>` : ''}`, esc(d.title))}
  <div class="modal-body">${d.revisions.map((r, i) => i).reverse().map(i => { const r = d.revisions[i];
    return `<div class="revcard ${i === d.revisions.length - 1 ? 'cur' : 'old'}"><div class="revhead">${r.rev !== '' ? `<b class="ltr">${esc(revLabel(r.rev))}</b>` : ''}<span class="sub ltr">${jStr(r.date)}</span>${r.purpose ? badge(purposeFa(r.purpose), 'info') : ''}${r.review ? badge(reviewFa(r.review.code), reviewCls(r.review.code)) : ''}${i < d.revisions.length - 1 ? badge('جایگزین‌شده', 'void') : ''}</div>
      ${r.note ? `<div class="sub">${esc(r.note)}</div>` : ''}${r.review && r.review.note ? `<div class="sub">💬 ${esc(r.review.note)}</div>` : ''}
      ${r.files.map(f => fileRow(f)).join('') || '<div class="sub">فایلی ندارد.</div>'}${r.review && (r.review.files || []).length ? `<div class="sub">پیوست نظر:</div>${r.review.files.map(f => fileRow(f)).join('')}` : ''}</div>`; }).join('')}
  ${canReview ? `<div class="sec-title">ثبت نظر / کد بررسی برای ${esc(revLabel(cur.rev))}</div><div class="grid">
    ${fld('کد بررسی', sel('vCode', S().reviewCodes.map(x => [x.code, x.fa]), (cur.review || {}).code || 'A'), 'span2')}${fld('شماره نامه / کامنت‌شیت شما', inpL('vRef', (cur.review || {}).ref || ''), 'span2')}
    ${fld('نظرات', txt('vNote', '', 3), 'span4')}</div><div class="sub mt">کامنت‌شیت یا فایل علامت‌گذاری‌شده:</div><div id="vF"></div>${dropZone('vdz')}` : ''}</div>
  <div class="modal-foot">${canReview ? '<button class="btn primary" id="vSend">ارسال نظر</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  bindFileRows(m);
  if (canReview) {
    bindDrop(m, 'vdz', f => { files.push(...f); pendingList(m, 'vF', files); });
    $('#vSend', m).onclick = e => run(e.target, async () => {
      const code = vOf('vCode', m); if (['C', 'D'].includes(code) && !vOf('vNote', m) && !files.length) throw new Error('برای کد C یا D، نظرات یا کامنت‌شیت لازم است');
      const up = await stage(c, files);
      await act('doc.review', c.id, { docId: d.id, rev: cur.rev, code, ref: vOf('vRef', m), note: vOf('vNote', m), files: up });
      toast('نظر شما ثبت شد', 'ok'); closeModal(); route();
    });
  }
}

/* ---- requests */
function pReqs(body, c) {
  const rs = (c.requests || []).slice().sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="nq">＋ درخواست جدید</button>${kindOf(c).design ? '<button class="btn gold" id="nd">📄 درخواست تهیه سند (DRQ)</button>' : ''}</div>
  ${rs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>تاریخ</th><th>نوع</th><th>عنوان</th><th>اولویت</th><th>برنامه</th><th>وضعیت</th></tr></thead><tbody>
  ${rs.map(q => `<tr data-id="${q.id}" class="${q.status === 'cancelled' ? 'void' : ''}"><td class="ltr mono">${esc(q.serial)}</td><td class="ltr">${jStr((q.created || '').slice(0, 10))}</td><td>${esc(q.rtype)}</td><td class="wide">${esc(q.title)}</td><td>${esc(REQ_PRIORITY[q.priority] || '')}</td><td class="ltr">${jStr(q.scheduled)}</td><td class="keep">${badge(...REQ_STATUS[q.status])}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">درخواستی ثبت نشده است.</div>'}`;
  $('#nq').onclick = () => pNewReq(c); if ($('#nd')) $('#nd').onclick = () => pNewDrq(c);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => pReq(c, tr.dataset.id));
}
function pNewReq(c) {
  const files = [], K = kindOf(c);
  const m = openModal(`${modalHead('درخواست جدید', esc(c.no))}<div class="modal-body"><div class="grid">
    ${fld('نوع درخواست', sel('qT', K.reqTypes.filter(t => t !== DRQ), K.reqTypes.filter(t => t !== DRQ)[0]), 'span2')}${fld('اولویت', sel('qP', Object.entries(REQ_PRIORITY), 'normal'))}${fld('زمان مورد نیاز', jdInp('qW', ''))}
    ${fld('عنوان <span class="req">*</span>', inp('qTi', ''), 'span3')}${fld('محل / تجهیز', inp('qL', ''))}${fld('شرح', txt('qD', '', 4), 'span4')}</div>
    <div class="sec-title">پیوست</div><div id="qF"></div>${dropZone('qdz')}</div>
  <div class="modal-foot"><button class="btn primary" id="qS">ثبت و ارسال</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'lg' });
  bindDrop(m, 'qdz', f => { files.push(...f); pendingList(m, 'qF', files); });
  $('#qS', m).onclick = e => run(e.target, async () => {
    const w = jOf('qW', m); if (w === null) throw new Error('تاریخ نامعتبر'); if (!vOf('qTi', m)) throw new Error('عنوان را وارد کنید');
    const up = await stage(c, files);
    const r = await act('req.create', c.id, { rtype: vOf('qT', m), priority: vOf('qP', m), wanted: w, title: vOf('qTi', m), location: vOf('qL', m), desc: vOf('qD', m), files: up });
    toast('درخواست ثبت شد: ' + r.serial, 'ok'); closeModal(); go(`c/${c.id}/req`);
  });
}
function pReq(c, id) {
  const q = (c.requests || []).find(x => x.id === id); if (!q) return; const files = [];
  const live = !['closed', 'cancelled'].includes(q.status);
  const m = openModal(`${modalHead(`${esc(q.rtype)} – ${esc(q.title)}`, `<span class="ltr mono">${esc(q.serial)}</span> · ${badge(...REQ_STATUS[q.status])}${q.scheduled ? ' · برنامه: ' + jStr(q.scheduled) : ''}`)}
  <div class="modal-body">${pDrqBlock(c, q)}<div class="thread">${(q.thread || []).map(t => `<div class="msg ${t.customer ? 'us' : 'cust'}"><div class="sub">${esc(t.by)} · ${stamp(t.t)}</div><div>${esc(t.text).replace(/\n/g, '<br>')}</div>${(t.files || []).map(f => fileRow(f)).join('')}</div>`).join('') || '<div class="sub">—</div>'}</div>
  ${live ? fld('پیام جدید', txt('qM', '', 3), 'full') + `<div id="qF"></div>${dropZone('qdz')}` : ''}</div>
  <div class="modal-foot">${live ? '<button class="btn primary" id="qS">ارسال پیام</button>' : ''}${['open', 'answered'].includes(q.status) && q.source === 'portal' ? '<button class="btn danger" id="qC">لغو درخواست</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  bindFileRows(m);
  if (live) {
    bindDrop(m, 'qdz', f => { files.push(...f); pendingList(m, 'qF', files); });
    $('#qS', m).onclick = e => run(e.target, async () => { const up = await stage(c, files); await act('req.comment', c.id, { id: q.id, text: vOf('qM', m), files: up }); toast('ارسال شد', 'ok'); closeModal(); pReq(myCtr(c.id), q.id); });
  }
  if ($('#qC', m)) $('#qC', m).onclick = e => { if (confirm('درخواست لغو شود؟')) run(e.target, async () => { await act('req.cancel', c.id, { id: q.id }); closeModal(); route(); }); };
  const dq = (accept, btn) => run(btn, async () => { if (!accept && !vOf('dqC', m)) throw new Error('دلیل عدم پذیرش را بنویسید'); await act('drq.decide', c.id, { id: q.id, accept, comment: vOf('dqC', m) }); toast(accept ? 'پیشنهاد پذیرفته شد و به فهرست مدارک اضافه شد' : 'ثبت شد', 'ok'); closeModal(); route(); });
  if ($('#dqOk', m)) { $('#dqOk', m).onclick = e => dq(true, e.target); $('#dqNo', m).onclick = e => dq(false, e.target); }
  if ($('#dqCt', m)) $('#dqCt', m).onclick = e => run(e.target, async () => { const d = jOf('dqD', m); if (d === null) throw new Error('تاریخ نامعتبر'); await act('drq.decide', c.id, { id: q.id, counter: { price: mOf('dqP', m), hours: +parseNum(vOf('dqH', m)) || 0, due: d, note: vOf('dqN', m) } }); toast('پیشنهاد متقابل ارسال شد', 'ok'); closeModal(); route(); });
}

/* ---------------------------------------------------------------- finance */
function pFin(body, c) {
  const inv = db.invoices.filter(v => !c || v.contractId === c.id).sort((a, b) => b.date.localeCompare(a.date));
  const rc = db.receipts.filter(r => !c || r.contractId === c.id).sort((a, b) => b.date.localeCompare(a.date));
  const cust = db.customers[0], b = cust ? customerBalance(cust.id) : { balance: 0, pending: 0 };
  const cas = db.contracts.filter(x => (!c || x.id === c.id) && ctrRecognised(x));
  body.innerHTML = `${cas.length ? `<div class="card"><h3>حساب قراردادها</h3><table class="tbl mini"><thead><tr><th>قرارداد</th><th>مبلغ قرارداد</th><th>صورت‌حساب‌شده</th><th>صورت‌حساب‌نشده</th><th>پرداختی شما</th><th>فاکتورهای پرداخت‌نشده</th></tr></thead><tbody>${cas.map(x => { const a = contractAccount(x); return `<tr><td class="ltr">${esc(x.no)}</td><td class="num">${fmtMoney(a.A)}</td><td class="num">${fmtMoney(a.billedNet)}</td><td class="num">${fmtMoney(a.unbilled)}</td><td class="num">${fmtMoney(a.received)}</td><td class="num">${fmtMoney(a.unpaid)}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
  <div class="tiles"><div class="tile bad"><div class="v ltr">${fmtMoney(-b.balance)}</div><div class="l">تراز حساب شما (منفی = بدهکار) – ${unit()}</div></div><div class="tile warn"><div class="v ltr">${fmtMoney(b.pending)}</div><div class="l">چک‌های در جریان</div></div></div>
  <div class="two"><div class="card"><h3>فاکتورها و پیش‌فاکتورها</h3>${inv.length ? `<table class="tbl mini">${inv.map(v => { const p = invPayments(v); return `<tr data-inv="${v.id}" style="cursor:pointer"><td class="ltr mono">${esc(v.no)}</td><td class="ltr">${jStr(v.date)}</td><td class="num">${fmtMoney(p.payable)}</td><td class="num">${v.kind === 'invoice' ? fmtMoney(p.balance) : ''}</td><td>${badge(PAY_ST[p.st][0], PAY_ST[p.st][1])}</td></tr>`; }).join('')}</table>` : '<div class="sub">—</div>'}</div>
  <div class="card"><h3>پرداخت‌های شما</h3>${rc.length ? `<table class="tbl mini">${rc.map(r => `<tr><td class="ltr mono">${esc(r.no)}</td><td class="ltr">${jStr(r.date)}</td><td>${METHODS[r.method]}${r.method === 'cheque' ? ' – ' + CHEQUE_ST[r.cheque.status] : ''}</td><td class="num">${fmtMoney(r.amount)}</td></tr>`).join('')}</table>` : '<div class="sub">—</div>'}</div></div>
  <div class="row"><button class="btn" id="stP">🖨 صورت‌حساب کامل</button>${S().company.sheba ? `<span class="sub">پرداخت به شبا <span class="ltr">${esc(S().company.sheba)}</span> ${esc(S().company.bankName)} به نام ${esc(S().company.nameFa)}</span>` : ''}</div>`;
  $$('[data-inv]', body).forEach(tr => tr.onclick = () => pInvoice(tr.dataset.inv));
  $('#stP').onclick = () => cust && printStatement(cust.id);
}
function pInvoice(id) { const v = invById(id); if (v) printInvoice(v); }
function pFinAll(main) { main.innerHTML = '<div id="fb"></div>'; pFin($('#fb'), null); }


/* ---------------------------------------------------------------- test sheets */
function pTests(body, c) {
  const list = (c.tests || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  body.innerHTML = list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>تاریخ</th><th>کد</th><th>عنوان</th><th>تجهیز / محدوده</th><th>قبول / مردود / NA</th><th>نتیجه</th><th>تأیید شما</th></tr></thead><tbody>
  ${list.map(x => { const t = tplById(x.tpl), s = tsStats(x); return `<tr data-id="${x.id}"><td class="ltr mono">${esc(x.serial)}</td><td class="ltr">${jStr(x.date)}</td><td class="ltr">${esc(t ? t.code : '')}</td><td class="wide">${esc(t ? (t.fa || t.en) : '')}</td><td>${esc(x.tag || '')}</td>
    <td class="c ltr">${t && t.type === 'check' ? `${s.P} / <b style="color:var(--bad)">${s.F}</b> / ${s.NA}` : ''}</td><td>${x.outcome ? esc(TS_OUTCOME[x.outcome].split(' (')[0]) : ''}</td>
    <td>${x.client ? badge(x.client.agree ? 'تأیید شد' : 'اعتراض', x.client.agree ? 'done' : 'bad') : badge('در انتظار', 'open')}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">تست‌شیتی برای شما ارسال نشده است.</div>';
  $$('tbody tr', body).forEach(tr => tr.onclick = () => pTest(c, tr.dataset.id));
}
function pTest(c, id) {
  const x = (c.tests || []).find(y => y.id === id); if (!x) return; const t = tplById(x.tpl), d = docById(x.docId), can = x.status === 'issued' && PP().approve;
  const m = openModal(`${modalHead(`${esc(t ? t.code : '')} <span class="ltr mono sub">${esc(x.serial)}</span>`, esc(tsTitle(t, x)), badge(...TS_STATUS[x.status]))}
  <div class="modal-body"><div class="tsview">${tsBodyHtml(c, x, 'view')}</div>
  ${d && curRev(d).files.length ? `<div class="sec-title">فایل‌ها</div>${curRev(d).files.map(f => fileRow(f)).join('')}` : ''}
  ${can ? `<div class="sec-title">تأیید تست‌شیت (Approved by Client)</div><div class="grid">${fld('نام تأییدکننده', inp('tsN', P().user.name))}${fld('توضیح / دلیل اعتراض', inp('tsC', ''), 'span3')}</div>` : ''}</div>
  <div class="modal-foot">${can ? '<button class="btn primary" id="tsOk">✔ تأیید</button><button class="btn danger" id="tsNo">✘ اعتراض</button>' : ''}<button class="btn" id="tsPr">🖨 چاپ</button><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'xl' });
  bindFileRows(m); $('#tsPr', m).onclick = () => printTest(c, x);
  const send = (agree, btn) => run(btn, async () => { if (!agree && !vOf('tsC', m)) throw new Error('دلیل اعتراض را بنویسید'); await act('test.sign', c.id, { id: x.id, agree, name: vOf('tsN', m), comment: vOf('tsC', m) }); toast('ثبت شد', 'ok'); closeModal(); route(); });
  if ($('#tsOk', m)) { $('#tsOk', m).onclick = e => send(true, e.target); $('#tsNo', m).onclick = e => send(false, e.target); }
}

/* ---------------------------------------------------------------- interim payment statements */
function pIpcs(body, c) {
  const list = (c.ipcs || []).slice().sort((a, b) => b.seq - a.seq);
  body.innerHTML = list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>ردیف</th><th>تاریخ</th><th>تا تاریخ</th><th>کارکرد تجمعی</th><th>این دوره</th><th>خالص قابل پرداخت</th><th>وضعیت</th></tr></thead><tbody>
  ${list.map(p => { const T = ipcTotals(c, p); return `<tr data-id="${p.id}"><td class="ltr mono">${esc(p.serial)}</td><td class="c">${p.seq}</td><td class="ltr">${jStr(p.date)}</td><td class="ltr">${jStr(p.to)}</td><td class="num">${fmtMoney(T.cum)}</td><td class="num"><b>${fmtMoney(T.cur)}</b></td><td class="num">${fmtMoney(T.net)}</td><td>${badge(...IPC_STATUS[p.status])}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">صورت وضعیتی ارسال نشده است.</div>';
  $$('tbody tr', body).forEach(tr => tr.onclick = () => pIpc(c, tr.dataset.id));
}
function pIpc(c, id) {
  const x = (c.ipcs || []).find(y => y.id === id); if (!x) return; const can = x.status === 'submitted' && PP().approve;
  const m = openModal(`${modalHead(`صورت وضعیت موقت شماره ${x.seq} <span class="ltr mono sub">${esc(x.serial)}</span>`, esc(c.no), badge(...IPC_STATUS[x.status]))}
  <div class="modal-body"><div class="tsview">${ipcHtml(c, x)}</div>
  ${can ? `<div class="sec-title">تأیید صورت وضعیت</div><div class="grid">${fld('نام تأییدکننده', inp('ipN', P().user.name))}${fld('توضیح / دلیل رد', inp('ipC', ''), 'span3')}</div>` : ''}</div>
  <div class="modal-foot">${can ? '<button class="btn primary" id="ipOk">✔ تأیید</button><button class="btn danger" id="ipNo">✘ رد / درخواست اصلاح</button>' : ''}<button class="btn" id="ipX">📊 اکسل</button><button class="btn" id="ipP">🖨 چاپ</button><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'xl' });
  $('#ipP', m).onclick = () => printIpc(c, x); $('#ipX', m).onclick = () => ipcExcel(c, x).catch(e => toast(e.message, 'err'));
  const send = (agree, btn) => run(btn, async () => { if (!agree && !vOf('ipC', m)) throw new Error('دلیل رد را بنویسید'); await act('ipc.decide', c.id, { id: x.id, agree, name: vOf('ipN', m), comment: vOf('ipC', m) }); toast('ثبت شد', 'ok'); closeModal(); route(); });
  if ($('#ipOk', m)) { $('#ipOk', m).onclick = e => send(true, e.target); $('#ipNo', m).onclick = e => send(false, e.target); }
}

/* ---------------------------------------------------------------- document request (DRQ) */
function pNewDrq(c) {
  const files = [];
  const m = openModal(`${modalHead('📄 درخواست تهیه سند (DRQ)', esc(c.no) + ' — تاپیک برای درخواست شما پیشنهاد زمان و هزینه ارسال می‌کند')}
  <div class="modal-body"><div class="grid">
    ${fld('عنوان سند مورد نیاز <span class="req">*</span>', inp('dTi', ''), 'span4')}
    ${fld('نوع سند', sel('dTy', ENG_TYPES().map(t => [t.code, t.code + ' – ' + t.nameFa]), 'DWG'), 'span2')}${fld('دیسیپلین', sel('dDi', [['', '—'], ...S().disciplines.map(x => [x.code, x.code + ' – ' + x.fa])], ''))}${fld('تعداد برگ تقریبی', numInp('dSh', 1))}
    ${fld('زمان مورد نیاز', jdInp('dW', ''))}${fld('اولویت', sel('dP', Object.entries(REQ_PRIORITY), 'normal'))}${fld('مدارک مرجع / ورودی‌ها', inp('dR', ''), 'span2')}
    ${fld('قیمت پیشنهادی شما (' + unit() + ') – اختیاری', moneyInp('dPr', 0), 'span2')}${fld('نفر-ساعت پیشنهادی – اختیاری', numInp('dHr', ''))}
    ${fld('شرح و دامنه کار', txt('dD', '', 4), 'span4')}</div>
    <div class="sec-title">پیوست (اطلاعات ورودی، نقشه‌های مرجع)</div><div id="dF"></div>${dropZone('ddz')}</div>
  <div class="modal-foot"><button class="btn primary" id="dS">ثبت درخواست</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'lg' });
  bindDrop(m, 'ddz', f => { files.push(...f); pendingList(m, 'dF', files); });
  $('#dS', m).onclick = e => run(e.target, async () => {
    const w = jOf('dW', m); if (w === null) throw new Error('تاریخ نامعتبر'); const title = vOf('dTi', m); if (!title) throw new Error('عنوان سند را وارد کنید');
    const up = await stage(c, files);
    const r = await act('req.create', c.id, { rtype: DRQ, title, priority: vOf('dP', m), wanted: w, desc: vOf('dD', m), files: up, drq: { docTitle: title, docType: vOf('dTy', m), disc: vOf('dDi', m), refs: vOf('dR', m), sheets: +parseNum(vOf('dSh', m)) || 1, price: mOf('dPr', m), hours: +parseNum(vOf('dHr', m)) || 0 } });
    toast('درخواست ثبت شد: ' + r.serial, 'ok'); closeModal(); go(`c/${c.id}/req`);
  });
}
function pDrqBlock(c, q) {
  if (!q.drq) return '';
  const D = q.drq, Q = q.quote, can = Q && Q.status === 'pending' && PP().approve, offers = q.offers || [];
  return `<div class="card" style="margin:0 0 10px"><h3>درخواست تهیه سند</h3><table class="kvt"><tr><td>عنوان سند</td><td>${esc(D.docTitle)}</td></tr><tr><td>نوع / دیسیپلین</td><td>${esc(D.docType)} ${esc(D.disc || '')} · ${D.sheets || 1} برگ</td></tr><tr><td>زمان مورد نیاز</td><td>${jStr(q.wanted) || '—'}</td></tr></table>
  ${offers.length ? `<div class="sec-title">روند پیشنهاد قیمت</div><table class="tbl mini">${offers.map(o => `<tr><td>${o.by === 'client' ? '👤 شما' : '🏢 تاپیک'}</td><td class="ltr">${esc(offerTxt(o))}</td><td class="sub">${esc(o.note || '')}</td><td class="sub ltr">${stamp(o.at)}</td></tr>`).join('')}</table>` : ''}
  ${Q ? `<div class="sec-title">وضعیت ${badge(...QSTAT[Q.status])}</div>
    ${can ? `<div class="grid mt">${fld('توضیح (برای رد الزامی)', inp('dqC', ''), 'span4')}</div><div class="row"><button class="btn primary" id="dqOk" type="button">✔ پذیرش پیشنهاد تاپیک</button><button class="btn danger" id="dqNo" type="button">✘ عدم پذیرش</button></div>
      <details class="mt"><summary>↔ پیشنهاد متقابل</summary><div class="grid">${fld('مبلغ پیشنهادی شما (' + unit() + ')', moneyInp('dqP', 0))}${fld('نفر-ساعت', numInp('dqH', ''))}${fld('تاریخ تحویل', jdInp('dqD', Q.due || q.wanted))}${fld('توضیح', inp('dqN', ''))}</div><button class="btn gold" id="dqCt" type="button">ارسال پیشنهاد متقابل</button></details>` : ''}` : '<div class="sub mt">در انتظار پیشنهاد تاپیک (زمان و هزینه).</div>'}</div>`;
}


/* ---------------------------------------------------------------- tasks */
function pTasks(main) {
  const me = P().user.id, f = lsGet('ptf', { who: 'all', st: 'open' }), t0 = todayIso();
  const list = (db.tasks || []).filter(t => (f.who === 'all' || (f.who === 'mine' ? t.assignee === me : f.who === 'created' ? t.createdBy === me : !t.assignee || personSide(t.assignee) === 'tapik')) && (f.st === 'all' || (f.st === 'open' ? taskOpen(t) : t.status === f.st))).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const o = (v, l, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
  main.innerHTML = `<div class="toolbar"><button class="btn primary" id="ptN">＋ وظیفه / درخواست کار برای تاپیک یا همکاران</button>
    <select id="ptW">${o('all', 'همه', f.who)}${o('mine', 'ارجاع‌شده به من', f.who)}${o('created', 'ایجادشده توسط من', f.who)}${o('tapik', 'در دست تاپیک', f.who)}</select><select id="ptS">${o('open', 'باز', f.st)}${o('all', 'همه', f.st)}${Object.entries(TASK_STATUS).map(([k, v]) => o(k, v[0], f.st)).join('')}</select></div>
  ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>نوع</th><th>عنوان</th><th>قرارداد</th><th>ایجاد</th><th>مسئول</th><th>مهلت</th><th>وضعیت</th></tr></thead><tbody>
  ${list.map(t => `<tr data-id="${t.id}" class="${taskOpen(t) && t.due && t.due < t0 ? 'od' : ''}"><td class="ltr mono">${esc(t.no)}</td><td>${esc(TASK_TYPES[t.type] || '')}</td><td class="wide">${esc(t.title)}</td><td class="ltr sub">${esc((myCtr(t.contractId) || {}).no || '')}</td><td class="sub">${esc(t.createdByName || '')}</td><td>${esc(personName(t.assignee))}</td><td class="ltr">${jStr(t.due)}</td><td>${badge(...TASK_STATUS[t.status])}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">موردی نیست.</div>'}`;
  $('#ptW').onchange = e => { f.who = e.target.value; lsSet('ptf', f); route(); }; $('#ptS').onchange = e => { f.st = e.target.value; lsSet('ptf', f); route(); };
  $('#ptN').onclick = () => pNewTask(); $$('tbody tr', main).forEach(tr => tr.onclick = () => pTask(tr.dataset.id));
}
function pNewTask(cid) {
  const files = [], cs = db.contracts;
  const m = openModal(`${modalHead('وظیفه / درخواست کار جدید')}<div class="modal-body"><div class="grid">
    ${fld('قرارداد', sel('ntC', cs.map(c => [c.id, c.no + ' – ' + c.title.slice(0, 30)]), cid || (cs[0] || {}).id), 'span2')}${fld('نوع', sel('ntT', Object.entries(TASK_TYPES), 'task'))}${fld('اولویت', sel('ntP', Object.entries(REQ_PRIORITY), 'normal'))}
    ${fld('عنوان <span class="req">*</span>', inp('ntTi', ''), 'span3')}${fld('مهلت', jdInp('ntD', ''))}${fld('ارجاع به', `<select id="ntA"></select>`, 'span2')}${fld('شرح', txt('ntDe', '', 4), 'span4')}</div>
    <div class="sec-title">پیوست</div><div id="ntF"></div>${dropZone('ntdz')}</div>
  <div class="modal-foot"><button class="btn primary" id="ntS">ثبت و ارسال</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'lg' });
  const fillA = () => { $('#ntA', m).innerHTML = peopleOpts(myCtr(vOf('ntC', m))).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(''); }; $('#ntC', m).onchange = fillA; fillA();
  bindDrop(m, 'ntdz', f => { files.push(...f); pendingList(m, 'ntF', files); });
  $('#ntS', m).onclick = e => run(e.target, async () => { const d = jOf('ntD', m); if (d === null) throw new Error('تاریخ نامعتبر'); if (!vOf('ntTi', m)) throw new Error('عنوان را وارد کنید'); const c = myCtr(vOf('ntC', m)); if (!c) throw new Error('قرارداد را انتخاب کنید');
    const up = await stage(c, files); const r = await act('task.create', c.id, { title: vOf('ntTi', m), ttype: vOf('ntT', m), priority: vOf('ntP', m), due: d, assignee: vOf('ntA', m), desc: vOf('ntDe', m), files: up });
    toast('ثبت شد: ' + r.no, 'ok'); closeModal(); go('tasks'); });
}
function pTask(id) {
  const t = (db.tasks || []).find(x => x.id === id); if (!t) return; const c = myCtr(t.contractId); const files = [];
  const m = openModal(`${modalHead(`<span class="ltr mono">${esc(t.no)}</span> ${esc(t.title)}`, `${esc(TASK_TYPES[t.type] || '')} · ${c ? esc(c.no) : ''} · ایجاد: ${esc(t.createdByName || '')} ${stamp(t.created)}`, badge(...TASK_STATUS[t.status]))}
  <div class="modal-body"><div class="grid">${ro('مسئول', esc(personName(t.assignee)))}${ro('مهلت', jStr(t.due))}${ro('اولویت', esc(REQ_PRIORITY[t.priority] || ''))}${ro('وضعیت', esc(TASK_STATUS[t.status][0]))}${t.desc ? ro('شرح', esc(t.desc), 'span4') : ''}${t.result ? ro('نتیجه', esc(t.result), 'span4') : ''}</div>
  <div class="sec-title">گفتگو و پیوست‌ها</div><div class="thread">${(t.thread || []).map(x => `<div class="msg ${x.customer ? 'us' : 'cust'}"><div class="sub">${esc(x.by)} · ${stamp(x.at)}</div><div>${esc(x.text).replace(/\n/g, '<br>')}</div>${(x.files || []).map(f => fileRow(f)).join('')}</div>`).join('') || '<div class="sub">—</div>'}</div>
  <div class="grid mt">${fld('پیام / یادداشت', txt('ptM', '', 2), 'span4')}${fld('ارجاع به', sel('ptA', peopleOpts(c), t.assignee || ''), 'span2')}${fld('وضعیت', sel('ptSt', Object.entries(TASK_STATUS).map(([k, v]) => [k, v[0]]), t.status))}${fld('نتیجه', inp('ptR', t.result || ''))}</div>
  <div id="ptF"></div>${dropZone('ptdz')}
  ${(t.history || []).length ? `<details class="mt"><summary class="sub">سابقه ارجاع و تغییرات</summary><table class="tbl mini">${t.history.slice().reverse().map(h => `<tr><td class="ltr sub">${stamp(h.at)}</td><td>${esc(h.by)}</td><td>${esc(h.action)}</td><td class="sub">${esc(h.detail)}</td></tr>`).join('')}</table></details>` : ''}</div>
  <div class="modal-foot"><button class="btn primary" id="ptSave">ذخیره / ارسال</button><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  bindFileRows(m); bindDrop(m, 'ptdz', f => { files.push(...f); pendingList(m, 'ptF', files); });
  $('#ptSave', m).onclick = e => run(e.target, async () => {
    const up = files.length ? await stage(c, files) : [];
    if (vOf('ptM', m) || up.length) await act('task.comment', c.id, { id: t.id, text: vOf('ptM', m), files: up });
    const ch = {}; if (vOf('ptA', m) !== (t.assignee || '')) ch.assignee = vOf('ptA', m); if (vOf('ptSt', m) !== t.status) ch.status = vOf('ptSt', m); if (vOf('ptR', m) !== (t.result || '')) ch.result = vOf('ptR', m);
    if (Object.keys(ch).length) await act('task.update', c.id, { id: t.id, ...ch });
    toast('ثبت شد', 'ok'); closeModal(); route(); });
}

/* ---------------------------------------------------------------- account */
function pAccount(main) {
  const u = P().user;
  main.innerHTML = `<div class="card"><h3>حساب کاربری</h3><table class="kvt"><tr><td>نام کاربری</td><td class="ltr">${esc(u.username)}</td></tr><tr><td>نام</td><td>${esc(u.name)}</td></tr><tr><td>شرکت</td><td>${esc(P().customerName)}</td></tr></table></div>
  ${u.mustChange ? '<div class="warnbox">رمز عبور شما موقت است؛ لطفاً آن را تغییر دهید.</div>' : ''}
  <div class="card"><h3>تغییر رمز عبور</h3><div class="grid">${fld('رمز فعلی', '<input type="password" id="pOld" class="ltr">')}${fld('رمز جدید (حداقل ۸ کاراکتر)', '<input type="password" id="pNew" class="ltr">')}${fld('تکرار رمز جدید', '<input type="password" id="pNew2" class="ltr">')}</div><button class="btn primary mt" id="pSave">تغییر رمز</button></div>`;
  $('#pSave').onclick = e => run(e.target, async () => {
    if ($('#pNew').value !== $('#pNew2').value) throw new Error('تکرار رمز یکسان نیست');
    await api('/api/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ old: $('#pOld').value, new: $('#pNew').value }) });
    await loadView(); toast('رمز عبور تغییر کرد', 'ok'); go('home');
  });
}

/* ---------------------------------------------------------------- boot */
addView('home', '🏠 خانه', pHome);
addView('c', '', pContract, { hidden: true });
addView('tasks', '✅ وظایف', pTasks);
addView('fin', '💰 مالی', pFinAll, { hidden: false });
addView('account', '🔑 حساب کاربری', pAccount);
(async () => {
  try { await loadView(); } catch (e) { if (!$('#fatal').classList.contains('show')) fatal(`<h3>خطا</h3><p>${esc(e.message)}</p>`); return; }
  serverCfg = { canOpen: false, user: P().user };
  if (!PP().fin) VIEWS.find(v => v.key === 'fin').hidden = true; if (!PP().req) VIEWS.find(v => v.key === 'tasks').hidden = true;
  $('#nav').innerHTML = VIEWS.filter(v => !v.hidden).map(v => `<button data-view="${v.key}">${v.label}</button>`).join('');
  $$('#nav button').forEach(b => b.onclick = () => go(b.dataset.view));
  $('#custName').textContent = P().customerName; $('#userChip').textContent = '👤 ' + P().user.name;
  if (S().company.logo) $('#brandLogo').innerHTML = `<img src="${S().company.logo}" alt="">`;
  $('#btnExit').onclick = async () => { try { await api('/api/logout', { method: 'POST', body: '' }); } catch {} location.href = '/login'; };
  if (P().user.mustChange) location.hash = 'account';
  route();
  const refresh = async () => { if (modals.length || document.hidden) return; try { const r = await api('/api/portal/rev'); if (r.rev !== dbRev) { await loadView(); route(); } } catch {} };
  setInterval(refresh, 20000); window.addEventListener('focus', refresh); window.addEventListener('hashchange', refresh);
})();
