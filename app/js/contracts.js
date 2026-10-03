'use strict';
/* =====================================================================
   Contracts — list, workspace, obligations; QC non-resident module
   (visits F07/F03, RFI F01, NCR F04 + holds, checklists CL-01..13,
   ITP progress, F08, F06, F05 monthly + invoicing)
   ===================================================================== */
const CTR_STATUS = { draft: ['پیش‌نویس / در انتظار امضا', 'normal'], active: ['در حال اجرا', 'open'], suspended: ['تعلیق', 'bad'], closed: ['خاتمه یافته', 'done'] };
const ctrName = c => (c.info.contractor.name || (custById(c.customerId) || {}).name || 'پیمانکار');
const ctrEnd = c => c.info.endDate || (c.info.startDate ? addDays(addJMonths(c.info.startDate, +c.info.durationMonths || 0), -1 + (+c.info.extensionDays || 0)) : '');
const visitBillable = v => (v.done || (v.reason && (NOTDONE_REASONS[v.reason] || [0, false])[1])) ? (+v.billable || 0) : 0;
const inRange = (d, a, b) => d && (!a || d >= a) && (!b || d <= b);
const ncrOpen = n => !(n.verify && n.verify.outcome === 'closed');
const holdOpen = n => n.hold && n.hold.issued && !(n.hold.released);
const OBL_BASES = { none: 'بدون مبنا', sign: 'پس از امضا', start: 'پس از شروع', end: 'پیش/پس از پایان' };
const tabOfKind = { F01: 'rfi', F03: 'visits', F07: 'visits', F04: 'ncr', CL: 'cl', F05: 'monthly', F06: 'punch', F08: 'calib' };

function ctrPeriods(c) {
  const s = c.info.startDate; if (!s) return [];
  const e = ctrEnd(c); const lastVisit = c.visits.map(v => v.date).sort().pop() || '';
  const end = lastVisit > e ? lastVisit : e;
  const out = [];
  if ((c.commercial.periodMode || 'calendar') === 'contract') {
    for (let i = 1, from = s; from <= end && i < 60; i++) { const to = addDays(addJMonths(s, i), -1); out.push({ i, from, to, due: addDays(to, 5) }); from = addDays(to, 1); }
  } else {
    let j = isoToJ(s), i = 1;
    for (;;) {
      const mStart = jdnToIso(j2d(j.jy, j.jm, 1)), mEnd = jdnToIso(j2d(j.jy, j.jm, jMonthLen(j.jy, j.jm)));
      const from = i === 1 ? s : mStart; if (from > end || i > 60) break;
      const to = mEnd > end && end >= from ? end : mEnd;
      const nx = j.jm === 12 ? { jy: j.jy + 1, jm: 1 } : { jy: j.jy, jm: j.jm + 1 };
      out.push({ i, from, to, label: `${JMONTHS[j.jm - 1]} ${j.jy}`, due: jdnToIso(j2d(nx.jy, nx.jm, 5)) });
      j = nx; i++;
    }
  }
  return out;
}
function ctrStats(c) {
  const rate = +c.commercial.ratePerVisit || 0;
  const billable = sum(c.visits, visitBillable), done = c.visits.filter(v => v.done).length;
  const inv = db.invoices.filter(v => v.contractId === c.id && v.kind === 'invoice' && v.status !== 'cancelled');
  const rc = db.receipts.filter(r => r.contractId === c.id);
  return {
    billable, done, earned: billable * rate, base: +c.commercial.baseVisits || 0,
    invoiced: sum(inv, v => calcInv(v).subtotal), invoicedTotal: sum(inv, v => calcInv(v).total),
    received: sum(rc.filter(effective), r => r.amount), pendingChq: sum(rc.filter(r => !effective(r) && !deadCheque(r)), r => r.amount),
    balance: sum(inv.map(invPayments), p => Math.max(0, p.balance)),
    ncrOpen: c.ncrs.filter(ncrOpen), holds: c.ncrs.filter(holdOpen), rfiPending: c.rfis.filter(r => !r.result || !r.result.outcome),
    adv: advanceStatus(c)
  };
}
function oblDue(c, o) {
  if (o.dueOverride) return o.dueOverride;
  const b = o.due || {}; const base = b.base === 'sign' ? c.info.signDate : b.base === 'start' ? c.info.startDate : b.base === 'end' ? ctrEnd(c) : '';
  if (!base) return '';
  return b.wd ? addWorkdays(base, b.wd) : addDays(base, b.d || 0);
}
function oblAuto(c, o) {
  switch (o.auto) {
    case 'signed': return c.info.signDate ? 'done' : '';
    case 'advance': { const a = advanceStatus(c); return a.received >= a.target && a.target > 0 ? 'done' : a.received || a.pendingAdv ? 'partial' : ''; }
    case 'contact': return c.info.contact.name && c.info.alternate.name ? 'done' : c.info.contact.name ? 'partial' : '';
    case 'started': return c.info.startDate ? 'done' : '';
    case 'inspectors': return c.info.inspectors ? 'done' : '';
    case 'calib': return c.calib.items.length && c.calib.items.every(x => x.approved || !x.tool) ? 'done' : c.calib.items.some(x => x.approved) ? 'partial' : '';
    case 'punch': return c.punch.items.length && c.punch.items.every(x => x.verified) ? 'done' : c.punch.items.length ? 'partial' : '';
  }
  return '';
}
const oblState = (c, o) => o.status === 'done' || o.status === 'na' ? o.status : (oblAuto(c, o) === 'done' ? 'done' : o.status);
function ctrDeadlines(c) {
  const out = [], t = todayIso(), add = (date, title, kind, go) => date && out.push({ date, title, kind, go, overdue: date < t });
  c.obligations.forEach(o => { if (oblState(c, o) === 'open') add(oblDue(c, o), `${o.title} (بند ${o.clause})`, OWNER_FA[o.owner], 'obl'); });
  c.visits.forEach(v => { if (v.done && !v.f03DocId) add(addDays(v.date, 2), `صدور گزارش بازدید F03 – بازدید ${jStr(v.date)}`, 'مشاور', 'visits'); });
  c.ncrs.forEach(n => { if (ncrOpen(n)) { const due = n.dueDate || addDays(n.date, (NCR_LEVELS[n.level] || { days: 7 }).days); add(due, `اقدام پیمانکار – NCR ${n.serial} (${(NCR_LEVELS[n.level] || {}).fa || ''})`, 'پیمانکار', 'ncr'); } });
  c.rfis.forEach(r => { if (!r.result || !r.result.outcome) add(r.propDate, `بازرسی RFI ${r.serial} – ${r.activity}`, 'مشاور', 'rfi'); });
  ctrPeriods(c).forEach(p => { if (p.to < t) { const mr = c.monthly.find(x => x.i === p.i); if (!mr || !mr.docId) add(p.due, `گزارش ماهانه F05 – ماه ${p.i}${p.label ? ' (' + p.label + ')' : ''}`, 'مشاور', 'monthly'); if (!mr || !mr.invoiceId) add(p.due, `صورتحساب ماه ${p.i}`, 'مشاور', 'monthly'); } });
  db.invoices.filter(v => v.contractId === c.id && v.kind === 'invoice' && v.status !== 'cancelled').forEach(v => {
    const p = invPayments(v); if (p.balance <= 0) return; const due = v.due || addWorkdays(v.date, +c.commercial.payDays || 10);
    const late = daysBetween(due, t);
    add(due, `پرداخت فاکتور ${v.no} (مانده ${fmtMoney(p.balance)})${late > 30 ? ' — بیش از ۳۰ روز: حق فسخ (۱۶-۳)' : late > 15 ? ' — بیش از ۱۵ روز: حق توقف خدمات با اخطار ۷ روزه (۶-۴)' : ''}`, 'پیمانکار', 'fin');
  });
  c.calib.items.forEach(x => { if (x.validTo && daysBetween(t, x.validTo) <= 30) add(x.validTo, `اعتبار کالیبراسیون ${x.tool} ${x.serialNo || ''}`, 'پیمانکار', 'calib'); });
  (c.requests || []).filter(reqOpen).forEach(q => add(q.scheduled || q.wanted || (q.created || '').slice(0, 10), `درخواست ${q.serial}: ${q.rtype} – ${q.title}${q.source === 'portal' ? ' (مشتری)' : ''}`, 'تاپیک', 'req'));
  (c.mdr || []).forEach(x => { const d = docById(x.docId); if (x.planned && !(d && curRev(d).purpose)) add(x.planned, `ارسال مدرک: ${x.title}`, 'تاپیک', 'mdr'); });
  (c.milestones || []).forEach(x => { if (x.due && !x.invoiceId) add(x.due, `صورتحساب مرحله: ${x.title}`, 'تاپیک', 'fin'); });
  db.docs.filter(d => d.links && d.links.contractId === c.id && d.shared && curRev(d).purpose && ['IFA', 'IFR'].includes(curRev(d).purpose) && !curRev(d).review && d.due).forEach(d => add(d.due, `بررسی مشتری: ${d.docNo}`, 'مشتری', 'docs'));
  (c.pmPlan || []).forEach(p => { const d = pmDue(c, p); if (d) add(d, `PM: ${p.equip} – ${((tplById(p.tpl) || {}).secs || [])[p.sec] ? tplById(p.tpl).secs[p.sec].t : (tplById(p.tpl) || {}).code || ''}`, 'تاپیک', 'pm'); });
  (c.tests || []).filter(x => x.status === 'issued').forEach(x => add(addDays((x.issued || x.date).slice(0, 10), 3), `تأیید مشتری تست‌شیت ${x.serial}`, 'مشتری', 'tests'));
  (c.ipcs || []).filter(p => p.status === 'submitted').forEach(p => add(addDays((p.submitted || p.date).slice(0, 10), 7), `تأیید صورت وضعیت ${p.seq} (${p.serial})`, 'مشتری', 'ipc'));
  (c.ipcs || []).filter(p => p.status === 'approved' && !p.invId).forEach(p => add(p.date, `صدور فاکتور صورت وضعیت ${p.seq}`, 'تاپیک', 'ipc'));
  const e = ctrEnd(c); if (e && c.status !== 'closed') add(e, 'پایان مدت قرارداد', 'طرفین', 'info');
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------------------------------------------------------------- list */
function renderContracts(main, args) {
  if (args[0]) { const c = ctrById(args[0]); if (c) return renderWorkspace(main, c, args[1] || 'overview'); }
  main.innerHTML = `<div class="toolbar"><button class="btn primary" id="bNewCtr">＋ قرارداد جدید</button></div>
  ${db.contracts.length ? `<div class="cards">${db.contracts.map(c => { const s = ctrStats(c), dl = ctrDeadlines(c), od = dl.filter(x => x.overdue).length;
    return `<div class="card ctr" data-id="${c.id}"><div class="row"><b class="ltr mono">${esc(c.no)}</b>${badge(CTR_STATUS[c.status][0], CTR_STATUS[c.status][1])}${badge(kindOf(c).short, 'info')}${(c.requests || []).some(q => reqOpen(q) && q.source === 'portal') ? badge('🎫 درخواست باز', 'open') : ''}</div>
      <div class="ctitle">${esc(c.title)}</div><div class="sub">${esc(ctrName(c))} · ${esc((proj(c.prj) || {}).nameFa || c.prj)}</div>
      <div class="sub">${esc(kindOf(c).fa)}</div>${kindOf(c).qc ? `<div class="bar"><div style="width:${Math.min(100, s.base ? s.billable / s.base * 100 : 0)}%"></div></div><div class="sub">بازدید قابل پرداخت: <b>${s.billable}</b> از ${s.base} · NCR باز: <b>${s.ncrOpen.length}</b> · دستور توقف باز: <b>${s.holds.length}</b></div>` : ''}
      <div class="sub">کارکرد: <span class="ltr">${fmtMoney(s.earned)}</span> · دریافتی: <span class="ltr">${fmtMoney(s.received)}</span> ${unit()}</div>
      ${od ? `<div class="overdue">⚠ ${od} مورد سررسید گذشته</div>` : dl.length ? `<div class="sub">بعدی: ${esc(dl.find(x => !x.overdue)?.title || '')} – ${jStr(dl.find(x => !x.overdue)?.date)}</div>` : ''}</div>`; }).join('')}</div>` : '<div class="card empty">قراردادی ثبت نشده است.</div>'}`;
  $('#bNewCtr').onclick = openNewContract;
  $$('.card.ctr').forEach(el => el.onclick = () => go('ctr/' + el.dataset.id));
}
function openNewContract() {
  const m = openModal(`${modalHead('قرارداد جدید')}
  <div class="modal-body"><div class="grid">
    ${fld('نوع قرارداد (الگو)', sel('nKind', Object.entries(CONTRACT_KINDS).map(([k, v]) => [k, v.fa + (v.qc ? ' — فرم‌ها و چک‌لیست‌های QC' : v.mdr ? ' — MDR، CBS و صورت وضعیت' : v.tests ? ' — تست‌شیت‌ها' + (v.pm ? ' و برنامه PM' : '') : '')]), 'qc'), 'span4')}
    ${fld('پروژه <span class="req">*</span>', sel('nPrj', projOptions(''), ''), 'span2')}${fld('مشتری / طرف قرارداد <span class="req">*</span>', sel('nCust', custOptions(), ''), 'span2')}
    ${fld('عنوان <span class="req">*</span>', inp('nTitle', ''), 'span4')}
    ${fld('شماره قرارداد', `${chk('nAuto', true, 'از سیستم کدینگ (نوع CTR)')}` + inpL('nNo', '', 'placeholder="شماره دستی" style="display:none"'), 'span2')}
    ${fld('مبلغ کل برآوردی (' + unit() + ')', moneyInp('nAmt', 0))}${fld('مدت (ماه)', numInp('nDur', 6))}
    ${fld('مدل قیمت', sel('nPricing', Object.entries(PRICING), 'unit'), 'span2 dsOnly')}
    ${fld('نرخ هر بازدید (' + unit() + ')', moneyInp('nRate', 150000000), 'qcOnly')}${fld('تعداد بازدید برنامه پایه', numInp('nBase', 24), 'qcOnly')}${fld('بازدید در ماه', numInp('nPer', 4), 'qcOnly')}${fld('پیش‌پرداخت (%)', numInp('nAdv', 20))}
  </div></div><div class="modal-foot"><button class="btn primary" id="nSave">ایجاد قرارداد</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'lg' });
  const tog = () => { $$('.qcOnly', m).forEach(e => e.style.display = (CONTRACT_KINDS[vOf('nKind', m)] || {}).qc ? '' : 'none'); $$('.dsOnly', m).forEach(e => e.style.display = (CONTRACT_KINDS[vOf('nKind', m)] || {}).design ? '' : 'none'); $('#nNo', m).style.display = cOf('nAuto', m) ? 'none' : ''; };
  $('#nKind', m).onchange = tog; $('#nAuto', m).onchange = tog; tog();
  $('#nSave', m).onclick = async () => {
    const prj = vOf('nPrj', m), cust = vOf('nCust', m), title = vOf('nTitle', m), kind = vOf('nKind', m);
    if (!prj || !cust || !title) return toast('پروژه، طرف قرارداد و عنوان لازم است', 'err');
    if (!cOf('nAuto', m) && !vOf('nNo', m)) return toast('شماره قرارداد را وارد کنید', 'err');
    const c = newContract(kind, { title, prj, customerId: cust, rate: mOf('nRate', m), baseVisits: +parseNum(vOf('nBase', m)) || 0, visitsPerMonth: +parseNum(vOf('nPer', m)) || 0, advancePct: +parseNum(vOf('nAdv', m)) || 0, durationMonths: +parseNum(vOf('nDur', m)) || 0, amount: mOf('nAmt', m) || (mOf('nRate', m) * (+parseNum(vOf('nBase', m)) || 0)), employer: (proj(prj) || {}).client || '' });
    let d; try { d = createDoc({ prj, typ: 'CTR', title, party: custById(cust).name, disc: 'F', manualNo: cOf('nAuto', m) ? null : vOf('nNo', m), links: { contractId: c.id } }); } catch (e) { return toast(e.message, 'err'); }
    c.no = d.docNo; c.docId = d.id; if (CONTRACT_KINDS[kind].design) c.design.pricing = vOf('nPricing', m); db.contracts.push(c);
    await persist(); toast('قرارداد ایجاد شد: ' + c.no, 'ok'); closeModal(); go('ctr/' + c.id + '/info');
  };
}

/* ---------------------------------------------------------------- workspace */
function renderWorkspace(main, c, tab) {
  const K = kindOf(c), qc = !!K.qc;
  const openReq = (c.requests || []).filter(q => reqOpen(q)).length;
  const tabs = [['overview', '📊 خلاصه'], ['info', '📝 اطلاعات و طرفین'], ['obl', '☑ تعهدات'],
    ...(qc ? [['visits', '🚗 بازدیدها F07/F03'], ['rfi', '📨 RFI (F01)'], ['ncr', '⚠ NCR و توقف (F04)'], ['cl', '✅ چک‌لیست‌ها (CL)'], ['itp', '📋 ITP'], ['calib', '🔧 کالیبراسیون (F08)'], ['punch', '📌 پانچ‌لیست (F06)'], ['monthly', '📅 گزارش ماهانه (F05)']] : []),
    ...(K.tests ? [['tests', `🧪 تست‌شیت‌ها${(c.tests || []).length ? ' (' + c.tests.length + ')' : ''}`]] : []), ...(K.pm ? [['pm', '🗓 برنامه PM']] : []), ...(K.tests && !qc ? [['punch', '📌 پانچ‌لیست']] : []),
    ...(K.mdr ? [['mdr', '🗂 فهرست مدارک (MDR)'], ['cbs', '🧮 CBS']] : []), ...(K.design && pricingOf(c) === 'hourly' ? [['hours', '⏱ تایم‌شیت']] : []), ...(K.ipc ? [['ipc', '🧾 صورت وضعیت']] : []),
    ['text', '📜 متن و چاپ قرارداد'], ['docs', '📄 اسناد قرارداد'], ['req', `🎫 درخواست‌ها${openReq ? ' (' + openReq + ')' : ''}`], ['fin', '💰 مالی']];
  main.innerHTML = `<div class="ws-head"><a href="#ctr" class="sub">قراردادها</a> ›
    <b class="ltr mono">${esc(c.no)}</b> ${sel('wsSt', Object.entries(CTR_STATUS).map(([k, v]) => [k, v[0]]), c.status)}
    ${badge(K.short, 'info')}<span class="ctitle">${esc(c.title)}</span><span class="spacer"></span>${c.portal !== false ? '<span class="sub" title="در پورتال مشتری فعال است">👤 پورتال</span>' : ''}
    <button class="btn sm" id="wsPrint">🖨 چاپ قرارداد</button><button class="btn sm" id="wsAn">📥 تحلیل فایل قرارداد</button>${c.docId ? '<button class="btn sm" id="wsDoc">📄 سند قرارداد (فایل‌ها)</button>' : ''}</div>
    <div class="subtabs scroll">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" data-t="${k}">${l}</button>`).join('')}</div><div id="wsBody"></div>`;
  $$('.subtabs button', main).forEach(b => b.onclick = () => go(`ctr/${c.id}/${b.dataset.t}`));
  $('#wsSt').onchange = async e => { c.status = e.target.value; audit(c, 'وضعیت قرارداد', c.status); await persist(); toast('وضعیت قرارداد به‌روز شد', 'ok'); };
  if ($('#wsDoc')) $('#wsDoc').onclick = () => openDoc(c.docId);
  $('#wsPrint').onclick = () => printContract(c); $('#wsAn').onclick = () => openAnalyzer(c);
  const body = $('#wsBody');
  ({ overview: wsOverview, info: wsInfo, obl: wsObl, visits: wsVisits, rfi: wsRfi, ncr: wsNcr, cl: wsCl, itp: wsItp, calib: wsCalib, punch: wsPunch, monthly: wsMonthly, fin: wsFin, docs: wsDocs, req: wsReq, mdr: wsMdr, tests: wsTests, pm: wsPm, cbs: wsCbs, hours: wsHours, ipc: wsIpc, text: wsText }[tab] || wsOverview)(body, c);
}
const saveCtr = async (c, what) => { c.updated = nowIso(); if (what) audit(c, what); await persist(); };

function wsOverview(body, c) {
  const s = ctrStats(c), dl = ctrDeadlines(c), e = ctrEnd(c), t = todayIso(), qc = !!kindOf(c).qc;
  const lo = Math.round(s.base * (1 - (c.commercial.varPct || 25) / 100)), hi = Math.round(s.base * (1 + (c.commercial.varPct || 25) / 100));
  const lvl = k => s.ncrOpen.filter(n => n.level === k).length;
  body.innerHTML = `
  ${!c.info.signDate || !c.info.startDate ? `<div class="warnbox">برای محاسبه سررسیدها، تاریخ امضا و تاریخ صورت‌جلسه شروع خدمات را در «اطلاعات و طرفین» وارد کنید. <a href="#ctr/${c.id}/info">تکمیل اطلاعات ›</a></div>` : ''}
  <div class="tiles">
    ${qc ? `<div class="tile"><div class="v">${s.billable}<small> / ${s.base}</small></div><div class="l">بازدید قابل پرداخت (نفر-روز) · محدوده ±${c.commercial.varPct || 25}٪: ${lo}–${hi}</div><div class="bar"><div style="width:${Math.min(100, s.base ? s.billable / s.base * 100 : 0)}%"></div></div></div>` : ''}
    <div class="tile"><div class="v ltr">${fmtMoney(s.earned || s.invoiced)}</div><div class="l">${qc ? 'کارکرد (بازدید × نرخ)' : 'صورتحساب‌شده'} – ${unit()}</div></div>
${kindOf(c).design ? (() => { const T = designTotals(c); return `<div class="tile"><div class="v ltr">${fmtMoney(T.earned)}</div><div class="l">کارکرد مدارک (${T.pct.toFixed(1)}٪ از ${fmtMoney(T.value)})</div><div class="bar"><div style="width:${Math.min(100, T.pct)}%"></div></div></div>`; })() : ''}
    ${kindOf(c).tests && (c.tests || []).length ? `<div class="tile"><div class="v">${c.tests.length}</div><div class="l">تست‌شیت · تأیید مشتری ${c.tests.filter(x => x.status === 'signed').length} · مردود ${sum(c.tests, x => tsStats(x).F)}</div></div>` : ''}
    <div class="tile"><div class="v ltr">${fmtMoney(s.invoiced)}</div><div class="l">صورتحساب‌شده (بدون مالیات)</div></div>
    <div class="tile"><div class="v ltr" style="color:var(--ok)">${fmtMoney(s.received)}</div><div class="l">دریافتی${s.pendingChq ? ` · چک در جریان ${fmtMoney(s.pendingChq)}` : ''}</div></div>
    <div class="tile"><div class="v ltr">${fmtMoney(s.adv.received)}</div><div class="l">پیش‌پرداخت دریافتی از ${fmtMoney(s.adv.target)} · مستهلک‌شده ${fmtMoney(s.adv.recovered)}</div></div>
    ${qc ? `<div class="tile ${s.ncrOpen.length ? 'bad' : ''}"><div class="v">${s.ncrOpen.length}</div><div class="l">NCR باز (بحرانی ${lvl('critical')} · عمده ${lvl('major')} · جزئی ${lvl('minor')})</div></div>
    <div class="tile ${s.holds.length ? 'bad' : ''}"><div class="v">${s.holds.length}</div><div class="l">دستور توقف باز</div></div>
    <div class="tile warn"><div class="v">${s.rfiPending.length}</div><div class="l">RFI در انتظار بازرسی</div></div>` : ''}
  </div>
  <div class="two">
    <div class="card"><h3>سررسیدها و اقدامات <span class="hint">بر اساس بندهای قرارداد</span></h3>
      ${dl.length ? `<table class="tbl mini">${dl.slice(0, 40).map(x => `<tr class="${x.overdue ? 'od' : ''}" data-go="${x.go}" style="cursor:pointer"><td class="ltr ${x.overdue ? 'overdue' : ''}">${jStr(x.date)}</td><td>${x.overdue ? '⚠ ' : ''}${esc(x.title)}</td><td class="sub">${esc(x.kind)}</td></tr>`).join('')}</table>` : '<div class="sub">موردی نیست.</div>'}</div>
    <div class="card"><h3>مشخصات</h3><table class="kvt">
      <tr><td>طرف قرارداد</td><td>${esc(ctrName(c))}</td></tr><tr><td>کارفرمای اصلی</td><td>${esc(c.info.employer)}</td></tr>
      <tr><td>تاریخ امضا</td><td>${jStr(c.info.signDate) || '—'}</td></tr><tr><td>شروع خدمات</td><td>${jStr(c.info.startDate) || '—'}</td></tr>
      <tr><td>پایان</td><td>${jStr(e) || '—'}${e && c.status !== 'closed' ? ` <span class="sub">(${daysBetween(t, e) >= 0 ? daysBetween(t, e) + ' روز مانده' : 'گذشته'})</span>` : ''}</td></tr>
      ${qc ? `<tr><td>نرخ هر بازدید</td><td class="ltr">${fmtMoney(c.commercial.ratePerVisit)} ${unit()}</td></tr>` : ''}<tr><td>مبلغ کل برآوردی</td><td class="ltr">${fmtMoney(c.commercial.amount)} ${unit()}</td></tr>
      <tr><td>رابط پیمانکار</td><td>${esc(c.info.contact.name || '—')} ${c.info.contact.phone ? `<span class="ltr">${esc(c.info.contact.phone)}</span>` : ''}</td></tr>
      <tr><td>بازرسان</td><td>${esc(c.info.inspectors || '—')}</td></tr></table>
      <div class="row" style="margin-top:12px">${qc ? `<button class="btn primary" id="qV">＋ بازدید</button><button class="btn" id="qR">＋ RFI</button><button class="btn" id="qN">＋ NCR</button><button class="btn" id="qC">＋ چک‌لیست</button>` : ''}${kindOf(c).tests ? '<button class="btn" id="qT">＋ تست‌شیت</button>' : ''}${kindOf(c).ipc ? '<button class="btn" id="qI">＋ صورت وضعیت</button>' : ''}<button class="btn" id="qReq">＋ درخواست</button><button class="btn" id="qDoc">＋ سند</button></div></div>
  </div>`;
  $$('[data-go]', body).forEach(tr => tr.onclick = () => go(`ctr/${c.id}/${tr.dataset.go === 'info' ? 'info' : tr.dataset.go}`));
  $('#qReq').onclick = () => openRequest(c, null); $('#qDoc').onclick = () => openDoc(null, { prj: c.prj, contractId: c.id, shared: true, party: ctrName(c) });
  if ($('#qT')) $('#qT').onclick = () => pickTest(c); if ($('#qI')) $('#qI').onclick = () => go(`ctr/${c.id}/ipc`);
  if (qc) { $('#qV').onclick = () => openVisit(c, null); $('#qR').onclick = () => openRfi(c, null); $('#qN').onclick = () => openNcr(c, null); $('#qC').onclick = () => pickChecklist(c); }
}

function wsInfo(body, c) {
  const I = c.info, C = c.commercial, P = (pfx, o) => `${fld('نام و نام خانوادگی', inp(pfx + 'Name', o.name))}${fld('سمت', inp(pfx + 'Role', o.role))}${fld('تلفن', inpL(pfx + 'Phone', o.phone))}${fld('پیام‌رسان بله', inpL(pfx + 'Bale', o.bale))}${fld('ایمیل (Gmail)', inpL(pfx + 'Email', o.email), 'span2')}`;
  body.innerHTML = `
  <div class="card"><h3>قرارداد</h3><div class="grid">
    ${fld('عنوان', inp('iTitle', c.title), 'span4')}
    ${fld('تاریخ انعقاد / امضا', jdInp('iSign', I.signDate))}${fld('تاریخ صورت‌جلسه شروع خدمات', jdInp('iStart', I.startDate))}${fld('مدت (ماه شمسی)', numInp('iDur', I.durationMonths))}${fld('تمدید (روز) – تعلیق/قوه قهریه', numInp('iExt', I.extensionDays || 0))}
    ${fld('تاریخ پایان (خالی = محاسبه خودکار)', jdInp('iEnd', I.endDate))}${fld('کارفرمای اصلی', inp('iEmp', I.employer))}${fld('دفتر مشاور', inp('iOffice', I.office))}${fld('داور مرضی‌الطرفین', inp('iArb', I.arbitrator))}
    ${fld('نوع قرارداد', sel('iKind', Object.entries(CONTRACT_KINDS).map(([k, v]) => [k, v.fa]), c.kind), 'span2')}
    ${fld('نوع خدمات', inp('iScope', I.scope), 'span3')}${fld('پورتال مشتری', chk('iPortal', c.portal !== false, 'قرارداد در پورتال مشتری نمایش داده شود'))}
  </div></div>
  <div class="card"><h3>مبالغ</h3><div class="grid">
    ${kindOf(c).qc ? fld('نرخ هر بازدید (' + unit() + ')', moneyInp('cRate', C.ratePerVisit)) + fld('بازدید برنامه پایه', numInp('cBase', C.baseVisits)) + fld('بازدید در ماه', numInp('cPer', C.visitsPerMonth)) + fld('محدوده تغییر (%)', numInp('cVar', C.varPct)) : ''}
    ${fld('مبلغ کل برآوردی (' + unit() + ')', moneyInp('cAmt', C.amount))}${fld('پیش‌پرداخت (%)', numInp('cAdv', C.advancePct))}${fld('مهلت پرداخت صورتحساب (روز کاری)', numInp('cPay', C.payDays))}
    ${fld('نرخ مالیات بر ارزش افزوده (%) – خالی = تنظیمات', numInp('cVat', C.vatRate ?? ''))}
    ${fld('دوره گزارش/صورتحساب ماهانه', sel('cPeriod', [['calendar', 'ماه‌های تقویمی شمسی (تا ۵ ماه بعد)'], ['contract', 'ماه‌های قراردادی از تاریخ شروع']], C.periodMode || 'calendar'), 'span2')}
    ${fld('طرف قرارداد در بخش مالی', sel('cCust', custOptions(), c.customerId), 'span2')}
  </div></div>
  <div class="card"><h3>طرف اول – پیمانکار</h3><div class="grid">
    ${fld('نام شرکت', inp('kName', I.contractor.name), 'span2')}${fld('شماره ثبت', inpL('kReg', I.contractor.regNo))}${fld('شناسه ملی', inpL('kNid', I.contractor.nationalId))}
    ${fld('کد اقتصادی', inpL('kEco', I.contractor.economicCode))}${fld('تلفن', inpL('kPhone', I.contractor.phone))}${fld('ایمیل (Gmail)', inpL('kEmail', I.contractor.email), 'span2')}
    ${fld('نشانی', inp('kAddr', I.contractor.address), 'span3')}${fld('کد پستی', inpL('kPostal', I.contractor.postal))}
    ${fld('صاحب امضای مجاز ۱', inp('kR1', I.contractor.reps[0].name))}${fld('سمت', inp('kR1r', I.contractor.reps[0].role))}${fld('صاحب امضای مجاز ۲', inp('kR2', I.contractor.reps[1].name))}${fld('سمت', inp('kR2r', I.contractor.reps[1].role))}
  </div></div>
  <div class="card"><h3>رابط پیمانکار (ماده ۹)</h3><div class="grid">${P('ct', I.contact)}</div><h3 style="margin-top:14px">جانشین رابط</h3><div class="grid">${P('al', I.alternate)}</div></div>
  <div class="card"><h3>طرف دوم – مشاور (تاپیک)</h3><div class="grid">
    ${fld('نماینده / صاحب امضا', inp('oRep', I.our.rep))}${fld('سمت', inp('oRole', I.our.role))}${fld('تلفن', inpL('oPhone', I.our.phone))}${fld('بله', inpL('oBale', I.our.bale))}
    ${fld('ایمیل (Gmail)', inpL('oEmail', I.our.email), 'span2')}${fld('بازرس/بازرسان معرفی‌شده (ماده ۷-ب)', inp('oInsp', I.inspectors), 'span2')}
    ${fld('یادداشت', txt('iNotes', I.notes, 2), 'span4')}
  </div><div class="sub">اطلاعات بانکی و شناسه‌های شرکت تاپیک در «تنظیمات › مشخصات شرکت» ثبت می‌شود.</div></div>
  <div class="row sticky-save"><button class="btn primary" id="iSave">ذخیره اطلاعات قرارداد</button><button class="btn" id="iCust">↻ انتقال مشخصات پیمانکار به کارت مشتری</button></div>`;
  $('#iSave').onclick = async () => {
    const dates = ['iSign', 'iStart', 'iEnd'].map(id => jOf(id)); if (dates.includes(null)) return toast('تاریخ نامعتبر', 'err');
    c.title = vOf('iTitle') || c.title; c.portal = cOf('iPortal');
    if (vOf('iKind') !== c.kind) { if (!confirm('نوع قرارداد تغییر کند؟ ماژول‌ها و زبانه‌ها مطابق نوع جدید نمایش داده می‌شوند؛ اطلاعات قبلی حذف نمی‌شود.')) return; audit(c, 'تغییر نوع قرارداد', c.kind + ' → ' + vOf('iKind')); c.kind = vOf('iKind');
      if (kindOf(c).qc && !c.calib.items.length) c.calib.items = QC_CALIB.map(t => ({ id: uid(), tool: t, maker: '', serialNo: '', range: '', cert: '', validTo: '', approved: false })); }
    Object.assign(I, { signDate: dates[0], startDate: dates[1], endDate: dates[2], durationMonths: +parseNum(vOf('iDur')) || 0, extensionDays: +parseNum(vOf('iExt')) || 0, employer: vOf('iEmp'), office: vOf('iOffice'), arbitrator: vOf('iArb'), scope: vOf('iScope'), inspectors: vOf('oInsp'), notes: vOf('iNotes') });
    Object.assign(I.contractor, { name: vOf('kName'), regNo: vOf('kReg'), nationalId: vOf('kNid'), economicCode: vOf('kEco'), phone: vOf('kPhone'), email: vOf('kEmail'), address: vOf('kAddr'), postal: vOf('kPostal'), reps: [{ name: vOf('kR1'), role: vOf('kR1r') }, { name: vOf('kR2'), role: vOf('kR2r') }] });
    for (const [p, o] of [['ct', I.contact], ['al', I.alternate]]) Object.assign(o, { name: vOf(p + 'Name'), role: vOf(p + 'Role'), phone: vOf(p + 'Phone'), bale: vOf(p + 'Bale'), email: vOf(p + 'Email') });
    Object.assign(I.our, { rep: vOf('oRep'), role: vOf('oRole'), phone: vOf('oPhone'), bale: vOf('oBale'), email: vOf('oEmail') });
    Object.assign(C, { amount: mOf('cAmt'), advancePct: +parseNum(vOf('cAdv')) || 0, payDays: +parseNum(vOf('cPay')) || 10, vatRate: vOf('cVat') === '' ? null : +parseNum(vOf('cVat')), periodMode: vOf('cPeriod') });
    if (kindOf(c).qc) Object.assign(C, { ratePerVisit: mOf('cRate'), baseVisits: +parseNum(vOf('cBase')) || 0, visitsPerMonth: +parseNum(vOf('cPer')) || 0, varPct: +parseNum(vOf('cVar')) || 25 });
    c.customerId = vOf('cCust') || c.customerId;
    if (c.status === 'draft' && I.signDate) c.status = 'active';
    const d = docById(c.docId); if (d) { d.title = c.title; d.party = ctrName(c); if (I.signDate && d.manual && !d.date) d.date = I.signDate; }
    await saveCtr(c, 'ویرایش اطلاعات قرارداد'); toast('ذخیره شد', 'ok'); route();
  };
  $('#iCust').onclick = async () => {
    const cu = custById(c.customerId); if (!cu) return toast('مشتری انتخاب نشده', 'err');
    const k = { name: vOf('kName'), regNo: vOf('kReg'), nationalId: vOf('kNid'), economicCode: vOf('kEco'), phone: vOf('kPhone'), email: vOf('kEmail'), address: vOf('kAddr'), postal: vOf('kPostal') };
    if (!k.name) return toast('نام شرکت پیمانکار را وارد کنید', 'err');
    Object.assign(cu, k, { contact: vOf('ctName') }); await persist(); toast('کارت مشتری به‌روز شد', 'ok');
  };
}

function wsObl(body, c) {
  const docsDl = `<datalist id="dlDocs">${db.docs.filter(d => d.prj === c.prj).map(d => `<option value="${esc(d.docNo)}">${esc(d.title)}</option>`).join('')}</datalist>`;
  const t = todayIso();
  body.innerHTML = `<div class="card"><h3>چک‌لیست تعهدات قراردادی <span class="hint">موارد «خودکار» از داده‌های سیستم تشخیص داده می‌شوند؛ مدرک اثبات را می‌توانید با شماره سند DCC ثبت کنید</span></h3>
  <div class="tbl-wrap" style="max-height:none"><table class="tbl obl"><thead><tr><th>بند</th><th>تعهد</th><th>مسئول</th><th>سررسید</th><th>وضعیت</th><th>تاریخ انجام</th><th>مدرک / سند</th><th>یادداشت</th><th></th></tr></thead><tbody>
  ${c.obligations.map((o, i) => { const st = oblState(c, o), au = oblAuto(c, o), due = oblDue(c, o), late = st === 'open' && due && due < t;
    return `<tr class="${st === 'done' ? 'okrow' : late ? 'od' : ''}"><td><input type="text" class="o-cl" data-i="${i}" value="${esc(o.clause)}" style="width:70px"></td><td style="min-width:260px"><textarea class="o-tt" data-i="${i}" rows="2" style="width:100%">${esc(o.title)}</textarea>${au ? `<div class="sub">${au === 'done' ? '✓ خودکار: انجام‌شده' : '◔ خودکار: بخشی انجام شده'}</div>` : ''}</td><td>${sel('', Object.entries(OWNER_FA), o.owner, `class="o-ow" data-i="${i}"`)}</td>
    <td class="${late ? 'overdue' : ''}"><div class="row nowrap">${sel('', Object.entries(OBL_BASES), (o.due || {}).base || 'none', `class="o-bb" data-i="${i}" style="width:110px"`)}<input type="text" class="ltr o-bd" data-i="${i}" value="${esc((o.due || {}).wd || (o.due || {}).d || '')}" placeholder="روز" style="width:44px">${chk('', !!(o.due || {}).wd, 'کاری', `class="o-bw" data-i="${i}"`)}</div>
    <input type="text" class="jd ltr o-due" data-i="${i}" value="${esc(jStr(due))}" placeholder="${o.due && o.due.base !== 'none' ? 'پس از ثبت تاریخ‌ها' : 'تاریخ دستی'}" style="width:100px;margin-top:3px"></td>
    <td>${sel('', [['open', 'باز'], ['done', 'انجام شد'], ['na', 'موضوعیت ندارد']], o.status === 'open' && au === 'done' ? 'done' : o.status, `class="o-st" data-i="${i}"`)}</td>
    <td><input type="text" class="jd ltr o-dd" data-i="${i}" value="${esc(jStr(o.doneDate))}" style="width:100px"></td>
    <td><input type="text" class="ltr o-ev" data-i="${i}" list="dlDocs" value="${esc(o.evidence)}" style="width:180px">${o.evidence && docByNo(o.evidence) ? ` <a href="#" data-doc="${esc(o.evidence)}">↗</a>` : ''}</td>
    <td><input type="text" class="o-nt" data-i="${i}" value="${esc(o.note)}"></td><td><button class="btn sm danger" data-del="${i}" title="حذف این تعهد">✕</button></td></tr>`; }).join('')}
  </tbody></table></div>${docsDl}
  <div class="row" style="margin-top:10px"><input type="text" id="oNewT" placeholder="تعهد جدید…" style="flex:1"><input type="text" id="oNewC" placeholder="بند" style="width:80px">${sel('oNewO', Object.entries(OWNER_FA), 'tapik')}<button class="btn" id="oAdd">＋ افزودن</button><span class="spacer"></span><button class="btn primary" id="oSave">ذخیره</button></div></div>`;
  $$('[data-doc]', body).forEach(a => a.onclick = e => { e.preventDefault(); openDoc(docByNo(a.dataset.doc).id); });
  $$('[data-del]', body).forEach(b => b.onclick = async () => { if (!confirm('این تعهد حذف شود؟')) return; c.obligations.splice(+b.dataset.del, 1); await saveCtr(c); route(); });
  $('#oAdd').onclick = async () => { const tt = vOf('oNewT'); if (!tt) return; c.obligations.push({ id: uid(), clause: vOf('oNewC'), title: tt, owner: vOf('oNewO'), due: { base: 'none' }, auto: '', status: 'open', doneDate: '', evidence: '', note: '', dueOverride: '', custom: true }); await saveCtr(c); route(); };
  $('#oSave').onclick = async () => {
    let bad = false;
    c.obligations.forEach((o, i) => {
      const q = cls => $(`.${cls}[data-i="${i}"]`, body);
      const dv = q('o-due').value.trim(), dd = q('o-dd').value.trim();
      const dIso = dv ? jToIso(dv) : '', ddIso = dd ? jToIso(dd) : '';
      if (dIso === null || ddIso === null) { bad = true; return; }
      const bb = q('o-bb').value, bd = +parseNum(q('o-bd').value) || 0, bw = q('o-bw').checked;
      o.clause = q('o-cl').value.trim(); o.title = q('o-tt').value.trim() || o.title; o.owner = q('o-ow').value;
      const newDue = bb === 'none' ? { base: 'none' } : bw ? { base: bb, wd: bd } : { base: bb, d: bd }; const ruleChanged = JSON.stringify(newDue) !== JSON.stringify(o.due || {}); o.due = newDue;
      o.dueOverride = !ruleChanged && dIso && dIso !== oblDue(c, { ...o, dueOverride: '' }) ? dIso : (ruleChanged ? '' : (dIso && dIso !== oblDue(c, { ...o, dueOverride: '' }) ? dIso : ''));
      o.status = q('o-st').value; o.doneDate = ddIso || (o.status === 'done' && !o.doneDate ? t : (o.status === 'done' ? o.doneDate : '')); o.evidence = q('o-ev').value.trim(); o.note = q('o-nt').value.trim();
    });
    if (bad) return toast('تاریخ نامعتبر', 'err');
    await saveCtr(c, 'به‌روزرسانی تعهدات'); toast('ذخیره شد', 'ok'); route();
  };
}
