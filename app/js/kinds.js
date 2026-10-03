'use strict';
/* =====================================================================
   Contract kinds (templates) + modules shared by all kinds:
   customer requests / tickets, contract documents (sharing), MDR,
   payment milestones
   ===================================================================== */
const OBL = (id, clause, title, owner, due, auto = '') => ({ id, clause, title, owner, due, auto });
const OBL_BASE = [
  OBL('G01', '', 'امضا و مبادله قرارداد', 'both', { base: 'none' }, 'signed'),
  OBL('G02', '', 'پرداخت پیش‌پرداخت قرارداد', 'client', { base: 'sign', wd: 5 }, 'advance'),
  OBL('G03', '', 'معرفی نماینده / رابط مشتری', 'client', { base: 'sign', d: 3 }, 'contact'),
  OBL('G04', '', 'صورت‌جلسه / ابلاغ شروع کار', 'both', { base: 'sign', d: 7 }, 'started'),
];
const CONTRACT_KINDS = {
  qc: { fa: 'کنترل کیفیت غیرمقیم نیروگاه', short: 'QC غیرمقیم', qc: true, reqTypes: ['درخواست بازدید خارج از نوبت', 'سؤال فنی / مکاتبه', 'سایر'] },
  qc_res: { fa: 'کنترل کیفیت مقیم نیروگاه', short: 'QC مقیم', qc: true, reqTypes: ['درخواست بازرسی / حضور', 'سؤال فنی / مکاتبه', 'سایر'] },
  om: { fa: 'تعمیر و نگهداری غیرمقیم نیروگاه', short: 'O&M غیرمقیم', reqTypes: ['گزارش خرابی / تیکت تعمیر', 'درخواست بازدید / سرویس', 'درخواست قطعه یدکی', 'سؤال فنی'],
    obl: [OBL('M01', '', 'تحویل مدارک و نقشه‌های چون‌ساخت و دستورالعمل تجهیزات', 'client', { base: 'start' }), OBL('M02', '', 'تأمین دسترسی و مجوز ورود به نیروگاه', 'client', { base: 'start' }),
      OBL('M03', '', 'ارائه برنامه نگهداری پیشگیرانه (PM) سالانه', 'tapik', { base: 'start', d: 15 }), OBL('M04', '', 'گزارش ماهانه عملکرد (PR / Availability / خرابی‌ها)', 'tapik', { base: 'none' })] },
  om_res: { fa: 'تعمیر و نگهداری مقیم نیروگاه', short: 'O&M مقیم', reqTypes: ['گزارش خرابی / تیکت تعمیر', 'درخواست سرویس', 'درخواست قطعه یدکی', 'سؤال فنی'],
    obl: [OBL('M01', '', 'تحویل مدارک و نقشه‌های چون‌ساخت و دستورالعمل تجهیزات', 'client', { base: 'start' }), OBL('M02', '', 'استقرار نیروی مقیم و معرفی سرپرست', 'tapik', { base: 'start' }),
      OBL('M03', '', 'ارائه برنامه نگهداری پیشگیرانه (PM) سالانه', 'tapik', { base: 'start', d: 15 }), OBL('M04', '', 'گزارش ماهانه عملکرد (PR / Availability / خرابی‌ها)', 'tapik', { base: 'none' })] },
  insp: { fa: 'بازرسی کابل و تجهیزات', short: 'بازرسی تجهیزات', reqTypes: ['درخواست بازرسی در کارخانه (FAT)', 'درخواست بازرسی در سایت', 'درخواست بررسی مدارک سازنده', 'سؤال فنی'],
    obl: [OBL('I01', '', 'ارسال ITP و برنامه ساخت/آزمون سازنده', 'client', { base: 'start' }), OBL('I02', '', 'اعلام آمادگی بازرسی حداقل ۴۸ ساعت قبل از موعد', 'client', { base: 'none' }),
      OBL('I03', '', 'صدور گزارش بازرسی / مجوز ترخیص (IRN) پس از هر بازرسی', 'tapik', { base: 'none' })] },
  design: { fa: 'طراحی نیروگاه خورشیدی', short: 'طراحی', mdr: true, reqTypes: ['درخواست تغییر / اصلاح طراحی', 'سؤال فنی (TQ)', 'درخواست جلسه', 'سایر'],
    obl: [OBL('D01', '', 'تحویل اطلاعات پایه (نقشه سایت، نقشه‌برداری، ژئوتکنیک، مشخصات تجهیزات)', 'client', { base: 'start' }), OBL('D02', '', 'ارسال مدارک طبق فهرست مدارک (MDR)', 'tapik', { base: 'none' }),
      OBL('D03', '', 'بررسی و اعلام نظر روی مدارک در مهلت قراردادی', 'client', { base: 'none' }), OBL('D04', '', 'تحویل مدارک نهایی (IFC / As-Built)', 'tapik', { base: 'end' })] },
  proc: { fa: 'مهندسی خرید', short: 'مهندسی خرید', mdr: true, reqTypes: ['درخواست ارزیابی فنی پیشنهادها (TBE)', 'درخواست بررسی مدارک سازنده (VDR)', 'درخواست استعلام', 'سؤال فنی'],
    obl: [OBL('P01', '', 'تحویل درخواست خرید (MR) / مشخصات مورد نیاز', 'client', { base: 'start' }), OBL('P02', '', 'ارزیابی فنی پیشنهادها (TBE)', 'tapik', { base: 'none' }),
      OBL('P03', '', 'بررسی و تأیید مدارک سازنده (VDR)', 'tapik', { base: 'none' })] },
  pm: { fa: 'نگهداری پیشگیرانه و تست‌های دوره‌ای (PM)', short: 'PM', tests: true, pm: true, ipc: true, libs: ['MVSW', 'TAFT', 'PV5'], reqTypes: ['درخواست سرویس / تست خارج از برنامه', 'گزارش خرابی', 'تغییر برنامه PM', 'سؤال فنی'],
    obl: [OBL('PM1', '', 'تحویل فهرست تجهیزات، مدارک و سوابق تست قبلی', 'client', { base: 'start' }), OBL('PM2', '', 'ارائه برنامه سالانه PM و تست‌های دوره‌ای', 'tapik', { base: 'start', d: 15 }),
      OBL('PM3', '', 'هماهنگی خاموشی و صدور مجوز کار (PTW) برای هر دوره', 'client', { base: 'none' }), OBL('PM4', '', 'تحویل گزارش و تست‌شیت هر دوره', 'tapik', { base: 'none' })] },
  tnc: { fa: 'تست و راه‌اندازی پست، خط و نیروگاه', short: 'تست و راه‌اندازی', tests: true, ipc: true, libs: ['TAFT', 'MVSW', 'PV5'], reqTypes: ['اعلام آمادگی تست (RFT)', 'درخواست حضور / Witness', 'درخواست تست مجدد', 'سؤال فنی'],
    obl: [OBL('T01', '', 'تحویل نقشه‌ها و مدارک چون‌ساخت، دیتاشیت و FAT تجهیزات', 'client', { base: 'start' }), OBL('T02', '', 'ارائه برنامه و روش‌های اجرایی تست (ITP / Method Statement)', 'tapik', { base: 'start', d: 10 }),
      OBL('T03', '', 'اعلام آمادگی تست حداقل ۴۸ ساعت قبل', 'client', { base: 'none' }), OBL('T04', '', 'تحویل تست‌شیت‌ها و گزارش نهایی راه‌اندازی', 'tapik', { base: 'end' })] },
  handover: { fa: 'تست، تحویل و مانیتورینگ نیروگاه', short: 'تحویل و مانیتورینگ', tests: true, ipc: true, libs: ['PV5', 'MON', 'TAFT'], reqTypes: ['اعلام آمادگی تست تحویل', 'درخواست بازدید / Witness', 'مشکل مانیتورینگ / داده', 'سؤال فنی'],
    obl: [OBL('H01', '', 'تحویل مدارک چون‌ساخت، دسترسی SCADA و فهرست I/O', 'client', { base: 'start' }), OBL('H02', '', 'انجام تست‌های تحویل و صدور تست‌شیت‌ها', 'tapik', { base: 'none' }),
      OBL('H03', '', 'بازرسی و پذیرش سیستم مانیتورینگ (TAPIK-CL-2609-02)', 'tapik', { base: 'none' }), OBL('H04', '', 'صدور گزارش تحویل موقت / فهرست نواقص', 'tapik', { base: 'end' })] },
  general: { fa: 'قرارداد عمومی', short: 'عمومی', ipc: true, reqTypes: ['درخواست', 'سؤال', 'سایر'] },
};
for (const k of ['qc', 'qc_res', 'insp', 'om', 'om_res']) Object.assign(CONTRACT_KINDS[k], { tests: true, libs: ['TAFT', 'MVSW', 'PV5', 'MON'] });
for (const k of ['om', 'om_res', 'insp']) CONTRACT_KINDS[k].ipc = true;
Object.assign(CONTRACT_KINDS.design, { design: true, ipc: true });
Object.assign(CONTRACT_KINDS.proc, { design: true, ipc: true });
CONTRACT_KINDS.design.reqTypes.unshift('درخواست تهیه سند (DRQ)'); CONTRACT_KINDS.proc.reqTypes.unshift('درخواست تهیه سند (DRQ)');
const DRQ = 'درخواست تهیه سند (DRQ)';
/* editable kinds: built-in definitions + user overrides stored in db.settings.kinds */
const KIND_BUILTIN = JSON.parse(JSON.stringify(CONTRACT_KINDS));
const KIND_FLAGS = { qc: 'فرم‌ها و چک‌لیست‌های QC (بازدید، RFI، NCR، ITP، F08، گزارش ماهانه)', mdr: 'فهرست مدارک (MDR) و CBS', design: 'مدل قیمت طراحی و درخواست تهیه سند (DRQ)', tests: 'تست‌شیت‌ها و پانچ‌لیست', pm: 'برنامه PM دوره‌ای', ipc: 'صورت وضعیت موقت' };
function applyKindSettings(st) {
  const ov = (st && st.kinds) || {};
  Object.keys(CONTRACT_KINDS).forEach(k => delete CONTRACT_KINDS[k]);
  for (const [k, v] of Object.entries(KIND_BUILTIN)) CONTRACT_KINDS[k] = JSON.parse(JSON.stringify(v));
  for (const [k, v] of Object.entries(ov)) { if (!v) continue; if (v.deleted) { delete CONTRACT_KINDS[k]; continue; } CONTRACT_KINDS[k] = Object.assign(JSON.parse(JSON.stringify(KIND_BUILTIN[k] || KIND_BUILTIN[v.base] || KIND_BUILTIN.general)), JSON.parse(JSON.stringify(v))); }
  if (typeof QC_CL !== 'undefined' && typeof QC_CL_BUILTIN !== 'undefined') {
    Object.keys(QC_CL).forEach(k => delete QC_CL[k]); Object.assign(QC_CL, JSON.parse(JSON.stringify(QC_CL_BUILTIN)));
    Object.keys(QC_CL_TITLES).forEach(k => delete QC_CL_TITLES[k]); Object.assign(QC_CL_TITLES, QC_CL_TITLES_BUILTIN);
    for (const [k, v] of Object.entries((st && st.qcCl) || {})) { if (!v) continue; if (v.deleted) { delete QC_CL[k]; delete QC_CL_TITLES[k]; continue; } QC_CL[k] = v.items || []; QC_CL_TITLES[k] = v.title || k; }
  }
}
/* obligations a new contract of this kind starts with */
function kindObligations(kind) {
  const K = CONTRACT_KINDS[kind] || CONTRACT_KINDS.general;
  if (Array.isArray(K.oblAll)) return K.oblAll;
  return K.qc ? (typeof QC_OBLIGATIONS !== 'undefined' ? QC_OBLIGATIONS : []) : [...OBL_BASE, ...(K.obl || [])];
}
/* design pricing models */
const PRICING = { lump: 'مقطوع (بودجه هر CBS بین مدارک آن به نسبت وزن تقسیم می‌شود)', unit: 'پر داکیومنت (فی هر مدرک / برگ)', float: 'شناور (درخواست طراحی و پیشنهاد قیمت هر مدرک، با سقف مبلغ)', hourly: 'ساعتی (نفر-ساعت × نرخ)' };
const DESIGN_STEPS = [['issued', 'ارسال اولیه (IFR/IFA)', 40], ['commented', 'دریافت نظر مشتری', 55], ['resubmitted', 'ارسال اصلاحیه پس از نظر', 75], ['approved', 'تأیید مشتری (کد A/B)', 90], ['final', 'صدور نهایی IFC / As-Built', 100]];
/* customer-user permissions in the portal */
const PORTAL_PERMS = { tech: 'موارد فنی (بازدید، RFI، NCR، چک‌لیست، تست‌شیت، MDR)', docs: 'اسناد و مدارک (دانلود و بررسی)', req: 'درخواست‌ها، وظایف (تسک) و درخواست تهیه سند', contract: 'اطلاعات و تعهدات قرارداد', fin: 'مالی (صورت وضعیت، فاکتور، پرداخت‌ها)', approve: 'حق تأیید و امضا (کد بررسی، صورت‌جلسه، تست‌شیت، صورت وضعیت)' };
const PERM_PRESETS = { all: ['دسترسی کامل', { tech: 1, docs: 1, req: 1, contract: 1, fin: 1, approve: 1 }], tech: ['فقط فنی و اسناد', { tech: 1, docs: 1, req: 1, contract: 0, fin: 0, approve: 1 }], fin: ['فقط قرارداد و مالی', { tech: 0, docs: 0, req: 0, contract: 1, fin: 1, approve: 1 }], view: ['فقط مشاهده (بدون تأیید)', { tech: 1, docs: 1, req: 1, contract: 1, fin: 1, approve: 0 }] };
const userPerms = u => { const p = Object.assign({ tech: true, docs: true, req: true, contract: true, fin: true, approve: true }, (u && u.perms) || {}); for (const k in p) p[k] = !!p[k]; return p; };
const kindOf = c => CONTRACT_KINDS[c.kind] || CONTRACT_KINDS.general;
const REQ_STATUS = { open: ['باز', 'open'], answered: ['پاسخ داده شد', 'info'], scheduled: ['زمان‌بندی شد', 'info'], progress: ['در حال انجام', 'open'], done: ['انجام شد', 'done'], closed: ['بسته شد', 'done'], cancelled: ['لغو شد', 'void'] };
const REQ_PRIORITY = { low: 'کم', normal: 'عادی', high: 'فوری', critical: 'اضطراری' };
const reqOpen = q => ['open', 'answered', 'scheduled', 'progress'].includes(q.status);
const docShared = d => !!(d.shared || (d.links && (d.links.formKind || d.typ === 'REQ' || d.typ === 'CTR')));

/* ---------------------------------------------------------------- contract documents */
function wsDocs(body, c) {
  const list = db.docs.filter(d => d.links && d.links.contractId === c.id).sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created));
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="bDocNew">＋ سند جدید برای این قرارداد</button><button class="btn" id="bDocTrn">📨 ترانسمیتال</button>
    <span class="sub">اسناد «👁 مشتری» در پورتال مشتری قابل مشاهده و دانلود هستند؛ فرم‌ها، درخواست‌ها و سند قرارداد همیشه نمایش داده می‌شوند.</span></div>
  ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>تاریخ</th><th>نوع</th><th>عنوان</th><th>هدف / بررسی</th><th>وضعیت</th><th>📎</th><th>نمایش به مشتری</th></tr></thead><tbody>
  ${list.map(d => { const r = curRev(d), auto = d.links.formKind || d.typ === 'REQ' || d.typ === 'CTR';
    return `<tr data-id="${d.id}" class="${statusKind(d.status) === 'void' ? 'void' : ''}"><td class="docno-cell"><span class="ltr mono">${esc(d.docNo)}</span>${d.rev !== '' ? `<span class="rev ltr">${esc(revLabel(d.rev))}</span>` : ''}</td><td class="ltr">${jStr(d.date)}</td><td class="ltr">${esc(d.typ)}</td><td class="wide">${esc(d.title)}</td>
    <td>${r.purpose ? badge(r.purpose, 'info') : ''} ${r.review ? badge((r.review.byCustomer ? '👤 ' : '') + r.review.code, reviewCls(r.review.code)) : ''}</td><td class="keep">${statusBadge(d.status)}</td><td>${sum(d.revisions, x => x.files.length) || ''}</td>
    <td class="keep" onclick="event.stopPropagation()">${auto ? '<span class="sub">👁 همیشه</span>' : `<label class="chk"><input type="checkbox" data-share="${d.id}" ${d.shared ? 'checked' : ''}> 👁 مشتری</label>`}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">سندی به این قرارداد مرتبط نشده است.</div>'}`;
  $('#bDocNew').onclick = () => openDoc(null, { prj: c.prj, contractId: c.id, shared: true, party: ctrName(c) });
  $('#bDocTrn').onclick = () => openTransmittal(null, { prj: c.prj, to: ctrName(c), contractId: c.id });
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openDoc(tr.dataset.id));
  $$('[data-share]', body).forEach(ch => ch.onchange = async () => { const d = docById(ch.dataset.share); d.shared = ch.checked; audit(d, ch.checked ? 'نمایش به مشتری' : 'عدم نمایش به مشتری', c.no); await persist(); toast(ch.checked ? 'در پورتال مشتری نمایش داده می‌شود' : 'از پورتال مشتری حذف شد', 'ok'); });
}

/* ---------------------------------------------------------------- requests / tickets */
function wsReq(body, c) {
  const rs = (c.requests || []).slice().sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="bReqNew">＋ ثبت درخواست</button><span class="sub">درخواست‌های مشتری از پورتال، یا ثبت‌شده توسط شما (تلفنی / ایمیل)</span></div>
  ${rs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>تاریخ</th><th>نوع</th><th>عنوان</th><th>اولویت</th><th>زمان درخواستی</th><th>منبع</th><th>پیام</th><th>وضعیت</th></tr></thead><tbody>
  ${rs.map(q => `<tr data-id="${q.id}" class="${q.status === 'cancelled' ? 'void' : ''}"><td class="ltr mono">${esc(q.serial)}</td><td class="ltr">${jStr((q.created || '').slice(0, 10))}</td><td>${esc(q.rtype)}</td><td class="wide">${esc(q.title)}</td>
    <td>${badge(REQ_PRIORITY[q.priority] || '', ['high', 'critical'].includes(q.priority) ? 'bad' : '')}</td><td class="ltr">${jStr(q.wanted)}</td><td>${q.source === 'portal' ? badge('👤 پورتال', 'info') : 'داخلی'}</td>
    <td class="c">${(q.thread || []).length || ''}${(q.thread || []).length && q.thread[q.thread.length - 1].customer && reqOpen(q) ? ' 🔔' : ''}</td><td class="keep">${badge(...REQ_STATUS[q.status])}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">درخواستی ثبت نشده است.</div>'}`;
  $('#bReqNew').onclick = () => openRequest(c, null);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openRequest(c, tr.dataset.id));
}
function openRequest(c, id) {
  const isNew = !id, q = isNew ? { rtype: kindOf(c).reqTypes[0], title: '', desc: '', priority: 'normal', wanted: '', location: '', status: 'open', thread: [] } : (c.requests || []).find(x => x.id === id);
  if (!q) return; let pending = [];
  const m = openModal(`${modalHead(isNew ? 'ثبت درخواست' : `درخواست <span class="ltr mono">${esc(q.serial)}</span>`, `${esc(c.no)}${q.source === 'portal' ? ' · ثبت‌شده در پورتال توسط ' + esc(q.by) : ''}`)}
  <div class="modal-body"><div class="grid">
    ${fld('نوع درخواست', sel('qType', [...new Set([...kindOf(c).reqTypes, q.rtype])], q.rtype), 'span2')}${fld('اولویت', sel('qPri', Object.entries(REQ_PRIORITY), q.priority))}${fld('زمان درخواستی', jdInp('qWant', q.wanted))}
    ${fld('عنوان <span class="req">*</span>', inp('qTitle', q.title), 'span3')}${fld('محل / تجهیز', inp('qLoc', q.location))}
    ${fld('مسئول پیگیری (ارجاع)', sel('qAs', peopleOpts(c), q.assignee || ''), 'span2')}
    ${isNew ? fld('شرح', txt('qDesc', q.desc, 3), 'span4') : ''}
    ${!isNew ? fld('وضعیت', sel('qSt', Object.entries(REQ_STATUS).map(([k, v]) => [k, v[0]]), q.status)) + fld('تاریخ برنامه‌ریزی / انجام', jdInp('qSched', q.scheduled)) + (kindOf(c).qc ? fld('بازدید مرتبط', sel('qVisit', [['', '—'], ...c.visits.map(v => [v.id, jStr(v.date) + ' ' + VISIT_KINDS[v.kind]])], q.visitId || '')) : '') : ''}
  </div>
  ${!isNew ? `<div class="sec-title">گفتگو و پیوست‌ها</div><div class="thread">${(q.thread || []).map(t => `<div class="msg ${t.customer ? 'cust' : 'us'}"><div class="sub">${esc(t.by)} · ${stamp(t.t)}</div><div>${esc(t.text).replace(/\n/g, '<br>')}</div><div class="mfiles">${(t.files || []).map(f => fileRow(f)).join('')}</div></div>`).join('') || '<div class="sub">پیامی ثبت نشده است.</div>'}</div>` : ''}
  ${!isNew ? drqBlock(c, q) : ''}
  ${fld(isNew ? 'پیوست' : 'پاسخ / پیام جدید', (isNew ? '' : txt('qReply', '', 3)) + `<div id="qp"></div>` + dropZone('qdz'), 'full')}
  </div>
  <div class="modal-foot"><button class="btn primary" id="qSave">${isNew ? 'ثبت درخواست' : 'ذخیره و ارسال پاسخ'}</button>${!isNew && kindOf(c).qc && !q.visitId ? '<button class="btn" id="qVisitNew">🚗 ثبت بازدید فراخوان</button>' : ''}${!isNew && q.docId ? '<button class="btn" id="qDoc">📄 سند</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  $$('.mfiles', m).forEach(el => bindFileRows(el));
  if (!isNew) bindDrq(m, c, q);
  const drawP = () => { $('#qp', m).innerHTML = pending.map(f => `<div class="att"><span>⏳</span><span class="nm">${esc(f.name)}</span></div>`).join(''); };
  bindDrop(m, 'qdz', f => { pending.push(...f); drawP(); });
  if ($('#qDoc', m)) $('#qDoc', m).onclick = () => openDoc(q.docId);
  if ($('#qVisitNew', m)) $('#qVisitNew', m).onclick = () => { closeModal(); openVisit(c, null, { kind: 'callout', date: q.scheduled || q.wanted || todayIso(), reqId: q.id }); };
  $('#qSave', m).onclick = async () => {
    const title = vOf('qTitle', m), wanted = jOf('qWant', m); if (!title) return toast('عنوان را وارد کنید', 'err'); if (wanted === null) return toast('تاریخ نامعتبر', 'err');
    if (isNew) {
      const nq = { id: uid(), rtype: vOf('qType', m), title, desc: vOf('qDesc', m), priority: vOf('qPri', m), wanted, location: vOf('qLoc', m), status: 'open', source: 'internal', by: S().defaultPreparer, created: nowIso(), thread: [], assignee: vOf('qAs', m) };
      if (nq.rtype === DRQ) nq.drq = { docTitle: title, docType: 'DWG', disc: '' };
      const d = createDoc({ prj: c.prj, typ: 'REQ', date: todayIso(), title: `${nq.rtype} – ${title}`, party: ctrName(c), status: 'Received', links: { contractId: c.id, formKind: 'REQ', formTab: 'req', formId: nq.id } });
      d.shared = true; nq.docId = d.id; nq.serial = d.docNo; (c.requests = c.requests || []).push(nq);
      await persist();
      const files = pending.length ? await uploadMany(docFolder(d), pending, d.docNo) : [];
      if (nq.desc || files.length) nq.thread.push({ t: nowIso(), by: S().defaultPreparer, customer: false, text: nq.desc, files });
      curRev(d).files.push(...files); await saveCtr(c, 'ثبت درخواست ' + nq.serial);
      toast('درخواست ثبت شد: ' + nq.serial, 'ok'); closeModal(); route(); return;
    }
    const sched = jOf('qSched', m); if (sched === null) return toast('تاریخ نامعتبر', 'err');
    const asTo = vOf('qAs', m), asCh = asTo !== (q.assignee || '');
    if (asCh) { (q.assignLog = q.assignLog || []).push({ at: nowIso(), by: (serverCfg.user || {}).name || '', from: q.assignee || '', to: asTo }); q.assignee = asTo; q.assigneeName = asTo ? personName(asTo) : ''; if (asTo) notifyUser(asTo, `ارجاع درخواست ${q.serial}`, `درخواست ${q.serial} (${q.rtype} – ${title}) به شما ارجاع شد.`, c.id); }
    Object.assign(q, { rtype: vOf('qType', m), title, priority: vOf('qPri', m), wanted, location: vOf('qLoc', m), status: vOf('qSt', m), scheduled: sched });
    if ($('#qVisit', m)) q.visitId = vOf('qVisit', m);
    const text = vOf('qReply', m); const d = docById(q.docId);
    const files = pending.length && d ? await uploadMany(docFolder(d), pending, d.docNo) : [];
    if (text || files.length) { q.thread.push({ t: nowIso(), by: S().company.short + ' – ' + (serverCfg.user ? serverCfg.user.name : S().defaultPreparer), customer: false, text, files }); if (q.status === 'open') q.status = 'answered'; if (d) curRev(d).files.push(...files); }
    if (d) { d.status = ['done', 'closed'].includes(q.status) ? 'Closed' : q.status === 'cancelled' ? 'Void' : 'Received'; d.title = `${q.rtype} – ${title}`; }
    await saveCtr(c, 'به‌روزرسانی درخواست ' + q.serial);
    if (text || files.length) notifyCustomer(c, 'req', `پاسخ به درخواست ${q.serial}`, `پاسخ تاپیک به درخواست ${q.serial} (${q.title}):\n\n${text}${files.length ? '\n(' + files.length + ' پیوست)' : ''}`);
    toast('ذخیره شد', 'ok'); closeModal(); route();
  };
}

/* ---------------------------------------------------------------- milestones (non-QC billing) */
function milestonesCard(c) {
  const amt = x => +x.amount || Math.round((+c.commercial.amount || 0) * (+x.pct || 0) / 100);
  return `<div class="card"><h3>مراحل پرداخت (Milestones) <span class="hint">درصد از مبلغ قرارداد یا مبلغ ثابت؛ برای هر مرحله فاکتور صادر کنید</span></h3><div id="msGrid"></div>
  <div class="row mt"><button class="btn primary" id="msSave">ذخیره</button><span class="sub">جمع درصدها: ${sum(c.milestones, x => x.pct)}٪ · جمع مبالغ: <span class="ltr">${fmtMoney(sum(c.milestones, amt))}</span></span></div>
  ${c.milestones.length ? `<table class="tbl mini mt">${c.milestones.map(x => { const v = invById(x.invoiceId); return `<tr><td>${esc(x.title)}</td><td class="num">${fmtMoney(amt(x))}</td><td class="ltr">${jStr(x.due)}</td><td>${v ? `<a href="#" data-inv="${v.id}" class="ltr">${esc(v.no)}</a> ${badge(PAY_ST[invPayments(v).st][0], PAY_ST[invPayments(v).st][1])}` : `<button class="btn sm gold" data-ms="${x.id}">🧾 صدور فاکتور</button>`}</td></tr>`; }).join('')}</table>` : ''}</div>`;
}
function bindMilestones(body, c) {
  const el = $('#msGrid', body); if (!el) return;
  const g = gridEditor(el, [{ k: 'title', label: 'شرح مرحله' }, { k: 'pct', label: 'درصد', type: 'num', w: '70px' }, { k: 'amount', label: 'مبلغ ثابت (اختیاری)', type: 'num', w: '150px' }, { k: 'due', label: 'موعد', type: 'jd' }], c.milestones);
  $('#msSave', body).onclick = async () => { const old = Object.fromEntries(c.milestones.map(x => [x.id, x])); c.milestones = g.read().filter(x => x.title).map(x => ({ ...x, pct: +parseNum(x.pct) || 0, amount: parseMoney(x.amount), invoiceId: (old[x.id] || {}).invoiceId || '' })); await saveCtr(c, 'مراحل پرداخت'); toast('ذخیره شد', 'ok'); route(); };
  $$('[data-inv]', body).forEach(a => a.onclick = e => { e.preventDefault(); openInvoice(a.dataset.inv); });
  $$('[data-ms]', body).forEach(b => b.onclick = () => {
    const x = c.milestones.find(y => y.id === b.dataset.ms); const price = +x.amount || Math.round((+c.commercial.amount || 0) * (+x.pct || 0) / 100);
    const a = advanceStatus(c), adv = Math.max(0, Math.min(a.remaining, Math.round(price * (+c.commercial.advancePct || 0) / 100)));
    openInvoice(null, { kind: 'invoice', contractId: c.id, vatRate: c.commercial.vatRate != null && c.commercial.vatRate !== '' ? c.commercial.vatRate : S().finance.vatRate, due: addWorkdays(todayIso(), +c.commercial.payDays || 10),
      items: [{ desc: `${x.title} – قرارداد ${c.no}${x.pct ? ` (${x.pct}٪)` : ''}`, unit: 'مرحله', qty: 1, price }], deductions: adv ? [{ label: `استهلاک پیش‌پرداخت (${c.commercial.advancePct}٪)`, kind: 'advance', amount: adv }] : [],
      onCreate: inv => { x.invoiceId = inv.id; } });
  });
}

/* ---------------------------------------------------------------- portal activity (staff dashboard) */
function activityHtml(list, limit = 30) {
  const seen = lsGet('actSeen', '');
  return list.length ? `<table class="tbl mini">${list.slice(-limit).reverse().map(a => `<tr data-act="${a.id}" style="cursor:pointer" class="${a.t > seen ? 'newact' : ''}"><td class="ltr sub" style="white-space:nowrap">${stamp(a.t)}</td><td>${a.t > seen ? '🔔 ' : ''}${esc(a.text)}</td><td class="sub">${esc(a.user)}</td><td class="ltr sub">${esc(a.contractNo)}</td></tr>`).join('')}</table>` : '<div class="sub">فعالیتی ثبت نشده است.</div>';
}
function bindActivity(root, list) {
  $$('[data-act]', root).forEach(tr => tr.onclick = () => { const a = list.find(x => x.id === tr.dataset.act); if (!a) return; const c = ctrById(a.contractId); if (!c) return;
    const tab = (a.ref && a.ref.tab) || 'overview'; go(`ctr/${c.id}/${tab}`);
    setTimeout(() => { if (a.ref && a.ref.docId) openDoc(a.ref.docId); else if (tab === 'req' && a.ref.id) openRequest(c, a.ref.id); else if (a.ref && a.ref.id) openQcForm(c, tab, a.ref.id); }, 80); });
}
