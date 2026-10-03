'use strict';
/* =====================================================================
   Finance — customers, proforma / sales invoices, receipts (cash,
   transfer, card, cheque) with partial allocation, cheques, statements
   ===================================================================== */
const METHODS = { transfer: 'واریز / حواله بانکی', cash: 'نقد', cheque: 'چک', card: 'کارتخوان / کارت به کارت' };
const CHEQUE_ST = { pending: 'در جریان', deposited: 'واگذار به بانک', cleared: 'وصول شد', bounced: 'برگشت خورد', returned: 'عودت داده شد' };
const DED_KINDS = { advance: 'استهلاک پیش‌پرداخت', withholding: 'کسورات قانونی (بیمه/حسن انجام کار)', other: 'سایر کسورات' };
const unit = () => S().finance.unit || 'ریال';

/* ---------------------------------------------------------------- calculations */
function calcInv(v) {
  const subtotal = Math.round(sum(v.items, it => (+it.qty || 0) * (+it.price || 0)));
  const discount = Math.round(+v.discount || 0), net = subtotal - discount;
  const vat = Math.round(net * (+v.vatRate || 0) / 100), total = net + vat;
  const deductions = Math.round(sum(v.deductions || [], x => x.amount)), payable = total - deductions;
  return { subtotal, discount, net, vat, total, deductions, payable };
}
const effective = r => r.method !== 'cheque' || (r.cheque && r.cheque.status === 'cleared');
const deadCheque = r => r.method === 'cheque' && r.cheque && ['bounced', 'returned'].includes(r.cheque.status);
function invPayments(v) {
  let cleared = 0, pending = 0; const list = [];
  for (const r of db.receipts) for (const a of r.allocations || []) if (a.invoiceId === v.id) {
    if (effective(r)) cleared += +a.amount; else if (!deadCheque(r)) pending += +a.amount;
    list.push({ r, amount: +a.amount });
  }
  const c = calcInv(v); const balance = c.payable - cleared;
  const st = v.status === 'cancelled' ? 'cancelled' : v.kind === 'proforma' ? 'proforma' : balance <= 0 ? 'paid' : cleared > 0 ? 'partial' : 'unpaid';
  return { ...c, cleared, pending, balance, st, list, overdue: st !== 'paid' && v.kind === 'invoice' && v.status !== 'cancelled' && v.due && v.due < todayIso() };
}
const PAY_ST = { paid: ['تسویه', 'done'], partial: ['پرداخت جزئی', 'open'], unpaid: ['پرداخت‌نشده', 'bad'], cancelled: ['ابطال', 'void'], proforma: ['پیش‌فاکتور', 'info'] };
const receiptAllocated = r => sum(r.allocations || [], a => a.amount);
function customerBalance(cid) {
  const L = ledgerLines(cid), rc = db.receipts.filter(r => r.customerId === cid);
  const debit = sum(L, x => x.debit), credit = sum(L, x => x.credit);
  const pending = sum(rc.filter(r => !effective(r) && !deadCheque(r)), r => r.amount);
  return { debit, credit, balance: debit - credit, pending, trazh: credit - debit };
}
/* contract receivable: recognised when the contract starts (active / signed); invoices of the contract add only VAT and any excess over the contract amount */
const ctrRecognised = c => c.status !== 'draft' && +c.commercial.amount > 0 && (c.info.startDate || c.info.signDate || c.status === 'active');
function contractAccount(c) {
  const A = ctrRecognised(c) ? +c.commercial.amount || 0 : 0;
  const inv = db.invoices.filter(v => v.contractId === c.id && v.kind === 'invoice' && v.status !== 'cancelled').sort((x, y) => (x.date + x.created).localeCompare(y.date + y.created));
  const billedNet = sum(inv, v => calcInv(v).net), billedTotal = sum(inv, v => calcInv(v).total);
  const rc = db.receipts.filter(r => r.contractId === c.id), received = sum(rc.filter(effective), r => r.amount), pending = sum(rc.filter(r => !effective(r) && !deadCheque(r)), r => r.amount);
  const unpaid = sum(inv.map(invPayments), p => Math.max(0, p.balance));
  return { A, billedNet, billedTotal, unbilled: Math.max(0, A - billedNet), received, pending, unpaid, inv };
}
function advanceStatus(ctr) {
  const received = sum(db.receipts.filter(r => r.contractId === ctr.id && r.isAdvance && effective(r)), r => r.amount);
  const pendingAdv = sum(db.receipts.filter(r => r.contractId === ctr.id && r.isAdvance && !effective(r) && !deadCheque(r)), r => r.amount);
  const recovered = sum(db.invoices.filter(v => v.contractId === ctr.id && v.status !== 'cancelled' && v.kind === 'invoice'), v => sum((v.deductions || []).filter(x => x.kind === 'advance'), x => x.amount));
  const target = Math.round((+ctr.commercial.amount || 0) * (+ctr.commercial.advancePct || 0) / 100);
  return { target, received, pendingAdv, recovered, remaining: received - recovered };
}
function nextReceiptNo(iso) {
  const jy = (isoToJ(iso) || isoToJ(todayIso())).jy, pre = `${S().finance.receiptPrefix || 'RC'}-${jy}-`;
  const max = Math.max(0, ...db.receipts.filter(r => (r.no || '').startsWith(pre)).map(r => +r.no.slice(pre.length) || 0));
  return pre + String(max + 1).padStart(3, '0');
}

/* ---------------------------------------------------------------- view */
function renderFinance(main, args) {
  const tab = args[0] || 'ana';
  const tabs = [['ana', '📈 تحلیل درآمد و مطالبات'], ['inv', '🧾 فاکتورها و پیش‌فاکتورها'], ['rcp', '💰 دریافت‌ها'], ['chq', '📝 چک‌ها'], ['cust', '👥 مشتریان و حساب‌ها']];
  const totInv = db.invoices.filter(v => v.kind === 'invoice' && v.status !== 'cancelled').map(invPayments);
  const pendingChq = db.receipts.filter(r => r.method === 'cheque' && r.cheque && ['pending', 'deposited'].includes(r.cheque.status));
  main.innerHTML = `
  <div class="tiles">
    <div class="tile"><div class="v ltr">${fmtMoney(sum(totInv, x => x.total))}</div><div class="l">جمع فاکتورهای فروش (${unit()})</div></div>
    <div class="tile"><div class="v ltr" style="color:var(--ok)">${fmtMoney(sum(totInv, x => x.cleared) + sum(totInv, x => x.deductions))}</div><div class="l">وصول‌شده و کسرشده</div></div>
    <div class="tile warn"><div class="v ltr">${fmtMoney(sum(pendingChq, r => r.amount))}</div><div class="l">چک‌های در جریان (${pendingChq.length})</div></div>
    <div class="tile bad"><div class="v ltr">${fmtMoney(sum(totInv, x => Math.max(0, x.balance)))}</div><div class="l">فاکتورهای وصول‌نشده</div></div>
    <div class="tile bad"><div class="v ltr">${fmtMoney(sum(db.customers, c => Math.max(0, customerBalance(c.id).balance)))}</div><div class="l">کل طلب از مشتریان (قرارداد + فاکتور − دریافت)</div></div>
  </div>
  <div class="subtabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
  <div id="finBody"></div>`;
  $$('.subtabs button', main).forEach(b => b.onclick = () => go('fin/' + b.dataset.t));
  const body = $('#finBody', main);
  if (tab === 'ana') drawAnalytics(body); else if (tab === 'rcp') drawReceipts(body); else if (tab === 'chq') drawCheques(body); else if (tab === 'cust') drawCustomers(body); else drawInvoices(body);
}
let ifilt = Object.assign({ cust: '', kind: '', st: '', prj: '', ctr: '' }, lsGet('ifilt', {}));
const invIpc = v => { const c = v.contractId && ctrById(v.contractId); return c ? (c.ipcs || []).find(p => p.invId === v.id) : null; };
function drawInvoices(body) {
  const o = (v, l, cur) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`;
  body.innerHTML = `<div class="toolbar">
    <button class="btn primary" id="bInv">＋ فاکتور فروش</button><button class="btn" id="bPi">＋ پیش‌فاکتور</button>
    <select id="iC"><option value="">همه مشتریان</option>${db.customers.map(c => o(c.id, c.name, ifilt.cust)).join('')}</select>
    <select id="iK"><option value="">فاکتور و پیش‌فاکتور</option>${o('invoice', 'فقط فاکتور', ifilt.kind)}${o('proforma', 'فقط پیش‌فاکتور', ifilt.kind)}</select>
    <select id="iS"><option value="">همه وضعیت‌ها</option>${Object.entries(PAY_ST).map(([k, v]) => o(k, v[0], ifilt.st)).join('')}${o('overdue', '⚠ سررسید گذشته', ifilt.st)}</select>
    <select id="iP"><option value="">همه پروژه‌ها</option>${db.projects.map(p => o(p.code, p.code, ifilt.prj)).join('')}</select>
    <select id="iT"><option value="">با و بدون قرارداد</option>${o('none', 'فروش بدون قرارداد', ifilt.ctr)}${o('any', 'مرتبط با قرارداد', ifilt.ctr)}${o('ipc', 'حاصل از صورت وضعیت', ifilt.ctr)}${db.contracts.map(c => o(c.id, c.no, ifilt.ctr)).join('')}</select>
  </div><div id="iTbl"></div>`;
  $('#bInv', body).onclick = () => openInvoice(null, { kind: 'invoice' });
  $('#bPi', body).onclick = () => openInvoice(null, { kind: 'proforma' });
  [['iC', 'cust'], ['iK', 'kind'], ['iS', 'st'], ['iP', 'prj'], ['iT', 'ctr']].forEach(([id, k]) => $('#' + id, body).onchange = e => { ifilt[k] = e.target.value; lsSet('ifilt', ifilt); drawInvoices(body); });
  const rows = db.invoices.map(v => ({ v, p: invPayments(v) })).filter(({ v, p }) =>
    (!ifilt.cust || v.customerId === ifilt.cust) && (!ifilt.kind || v.kind === ifilt.kind) && (!ifilt.prj || v.prj === ifilt.prj) &&
    (!ifilt.st || (ifilt.st === 'overdue' ? p.overdue : p.st === ifilt.st)) && (!ifilt.ctr || (ifilt.ctr === 'none' ? !v.contractId : ifilt.ctr === 'any' ? !!v.contractId : ifilt.ctr === 'ipc' ? invIpc(v) : v.contractId === ifilt.ctr))).sort((a, b) => (b.v.date + b.v.created).localeCompare(a.v.date + a.v.created));
  $('#iTbl', body).innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>نوع</th><th>تاریخ</th><th>مشتری</th><th>پروژه</th><th>قرارداد / صورت وضعیت</th><th>جمع کل</th><th>قابل پرداخت</th><th>وصول‌شده</th><th>چک در جریان</th><th>مانده</th><th>وضعیت</th></tr></thead><tbody>
  ${rows.map(({ v, p }) => `<tr data-id="${v.id}" class="${v.status === 'cancelled' ? 'void' : ''}"><td class="docno-cell ltr mono">${esc(v.no)}</td><td>${v.kind === 'proforma' ? 'پیش‌فاکتور' : 'فاکتور'}</td><td class="ltr">${jStr(v.date)}</td>
    <td>${esc((custById(v.customerId) || {}).name || '')}</td><td class="ltr">${esc(v.prj)}</td><td class="ltr sub">${v.contractId ? esc((ctrById(v.contractId) || {}).no || '') : 'بدون قرارداد'}${invIpc(v) ? '<br>IPC ' + invIpc(v).seq : ''}</td><td class="num">${fmtMoney(p.total)}</td><td class="num">${fmtMoney(p.payable)}</td>
    <td class="num">${v.kind === 'invoice' ? fmtMoney(p.cleared) : ''}</td><td class="num">${p.pending ? fmtMoney(p.pending) : ''}</td><td class="num ${p.balance > 0 && v.kind === 'invoice' ? 'overdue' : ''}">${v.kind === 'invoice' ? fmtMoney(p.balance) : ''}</td>
    <td class="keep">${badge(PAY_ST[p.st][0], PAY_ST[p.st][1])}${p.overdue ? ' ' + badge('سررسید گذشته', 'bad') : ''}</td></tr>`).join('')}
  </tbody><tfoot><tr class="totrow"><td colspan="6">جمع (${rows.length})</td><td class="num">${fmtMoney(sum(rows, x => x.p.total))}</td><td class="num">${fmtMoney(sum(rows, x => x.p.payable))}</td><td class="num">${fmtMoney(sum(rows.filter(x => x.v.kind === 'invoice'), x => x.p.cleared))}</td><td class="num">${fmtMoney(sum(rows, x => x.p.pending))}</td><td class="num">${fmtMoney(sum(rows.filter(x => x.v.kind === 'invoice' && x.v.status !== 'cancelled'), x => x.p.balance))}</td><td></td></tr></tfoot></table></div>` : '<div class="card empty">فاکتوری ثبت نشده است.</div>';
  $$('#iTbl tbody tr', body).forEach(tr => tr.onclick = () => openInvoice(tr.dataset.id));
}
function drawReceipts(body) {
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="bR">＋ ثبت دریافت</button></div><div id="rTbl"></div>`;
  $('#bR', body).onclick = () => openReceipt(null);
  const rows = db.receipts.slice().sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created));
  $('#rTbl', body).innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>تاریخ</th><th>مشتری</th><th>روش</th><th>جزئیات</th><th>مبلغ</th><th>تخصیص به فاکتور</th><th>وضعیت</th></tr></thead><tbody>
  ${rows.map(r => `<tr data-id="${r.id}" class="${deadCheque(r) ? 'void' : ''}"><td class="docno-cell ltr mono">${esc(r.no)}</td><td class="ltr">${jStr(r.date)}</td><td>${esc((custById(r.customerId) || {}).name || '')}</td>
    <td>${METHODS[r.method]}${r.isAdvance ? ' ' + badge('پیش‌پرداخت', 'info') : ''}</td>
    <td class="sub">${r.method === 'cheque' && r.cheque ? `چک <span class="ltr">${esc(r.cheque.no)}</span> ${esc(r.cheque.bank)} · سررسید <span class="ltr">${jStr(r.cheque.dueDate)}</span>` : esc([r.bank, r.ref].filter(Boolean).join(' · '))}</td>
    <td class="num">${fmtMoney(r.amount)}</td><td class="num">${fmtMoney(receiptAllocated(r))}</td>
    <td class="keep">${r.method === 'cheque' ? badge(CHEQUE_ST[(r.cheque || {}).status] || '', { cleared: 'done', pending: 'open', deposited: 'info', bounced: 'bad', returned: 'void' }[(r.cheque || {}).status]) : badge('وصول‌شده', 'done')}</td></tr>`).join('')}
  </tbody><tfoot><tr class="totrow"><td colspan="6">جمع</td><td class="num">${fmtMoney(sum(rows, r => r.amount))}</td><td class="num">${fmtMoney(sum(rows, receiptAllocated))}</td><td></td></tr></tfoot></table></div>` : '<div class="card empty">دریافتی ثبت نشده است.</div>';
  $$('#rTbl tbody tr', body).forEach(tr => tr.onclick = () => openReceipt(tr.dataset.id));
}
function drawCheques(body) {
  const rows = db.receipts.filter(r => r.method === 'cheque' && r.cheque).sort((a, b) => (a.cheque.dueDate || '').localeCompare(b.cheque.dueDate || ''));
  const t = todayIso();
  body.innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>سررسید</th><th>شماره چک</th><th>شناسه صیادی</th><th>بانک</th><th>صادرکننده</th><th>مشتری</th><th>مبلغ</th><th>رسید</th><th>وضعیت</th></tr></thead><tbody>
  ${rows.map(r => { const c = r.cheque, open = ['pending', 'deposited'].includes(c.status), late = open && c.dueDate && c.dueDate < t, soon = open && c.dueDate && !late && daysBetween(t, c.dueDate) <= 7;
    return `<tr><td class="ltr ${late ? 'overdue' : ''}">${jStr(c.dueDate)}${late ? ' ⚠' : soon ? ' ⏰' : ''}</td><td class="ltr mono">${esc(c.no)}</td><td class="ltr mono">${esc(c.sayad || '')}</td><td>${esc(c.bank)} ${esc(c.branch || '')}</td><td>${esc(c.drawer || '')}</td>
    <td>${esc((custById(r.customerId) || {}).name || '')}</td><td class="num">${fmtMoney(r.amount)}</td><td><a href="#" data-r="${r.id}" class="ltr">${esc(r.no)}</a></td>
    <td class="keep">${sel('cs_' + r.id, Object.entries(CHEQUE_ST), c.status, `data-cs="${r.id}"`)}</td></tr>`; }).join('')}</tbody></table></div>
    <div class="sub" style="margin-top:6px">فقط چک‌های «وصول شد» در مانده حساب و فاکتورها منظور می‌شوند. ⏰ = سررسید تا ۷ روز آینده</div>` : '<div class="card empty">چکی ثبت نشده است.</div>';
  $$('[data-cs]', body).forEach(s => s.onchange = async () => { const r = db.receipts.find(x => x.id === s.dataset.cs); r.cheque.status = s.value; audit(r, 'وضعیت چک', CHEQUE_ST[s.value]); await persist(); toast('وضعیت چک: ' + CHEQUE_ST[s.value], 'ok'); route(); });
  $$('[data-r]', body).forEach(a => a.onclick = e => { e.preventDefault(); openReceipt(a.dataset.r); });
}
function drawCustomers(body) {
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="bC">＋ مشتری جدید</button></div><div id="cTbl"></div>`;
  $('#bC', body).onclick = () => openCustomer(null, () => route());
  $('#cTbl', body).innerHTML = db.customers.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>نام</th><th>شناسه ملی</th><th>تلفن</th><th>بدهکار (قرارداد + فاکتور)</th><th>بستانکار (دریافت)</th><th>چک در جریان</th><th>تراز مشتری</th></tr></thead><tbody>
  ${db.customers.map(c => { const b = customerBalance(c.id); return `<tr data-id="${c.id}"><td><b>${esc(c.name)}</b></td><td class="ltr">${esc(c.nationalId)}</td><td class="ltr">${esc(c.phone)}</td><td class="num">${fmtMoney(b.debit)}</td><td class="num">${fmtMoney(b.credit)}</td><td class="num">${b.pending ? fmtMoney(b.pending) : ''}</td><td class="num ${b.balance > 0 ? 'overdue' : ''}">${fmtMoney(-b.balance)}</td></tr>`; }).join('')}
  </tbody></table></div>` : '<div class="card empty">مشتری ثبت نشده است.</div>';
  $$('#cTbl tbody tr', body).forEach(tr => tr.onclick = () => openCustomer(tr.dataset.id, () => route()));
}

/* ---------------------------------------------------------------- customer */
function openCustomer(id, after) {
  const isNew = !id; const c = isNew ? { name: '', nationalId: '', economicCode: '', regNo: '', address: '', postal: '', phone: '', email: '', contact: '', notes: '' } : custById(id);
  const b = isNew ? null : customerBalance(c.id);
  const m = openModal(`${modalHead(isNew ? 'مشتری جدید' : esc(c.name), isNew ? '' : `تراز مشتری: <b class="ltr">${fmtMoney(-b.balance)}</b> ${unit()}${b.pending ? ` · چک در جریان: <span class="ltr">${fmtMoney(b.pending)}</span>` : ''}`)}
  <div class="modal-body"><div class="grid">
    ${fld('نام شخص / شرکت <span class="req">*</span>', inp('cName', c.name), 'span2')}${fld('شناسه ملی / کد ملی', inpL('cNid', c.nationalId))}${fld('کد اقتصادی', inpL('cEco', c.economicCode))}
    ${fld('شماره ثبت', inpL('cReg', c.regNo))}${fld('تلفن', inpL('cPhone', c.phone))}${fld('ایمیل', inpL('cEmail', c.email))}${fld('کد پستی', inpL('cPostal', c.postal))}
    ${fld('نشانی', inp('cAddr', c.address), 'span4')}${fld('نماینده / رابط', inp('cContact', c.contact), 'span2')}${fld('یادداشت', inp('cNotes', c.notes), 'span2')}
  </div>${isNew ? '' : `<div class="sec-title">صورت‌حساب مشتری</div><div id="ledger"></div>`}</div>
  <div class="modal-foot"><button class="btn primary" id="cSave">ذخیره</button>${isNew ? '' : '<button class="btn" id="cPrint">🖨 چاپ صورت‌حساب</button><button class="btn" id="cRcp">＋ ثبت دریافت</button><button class="btn" id="cInv">＋ فاکتور</button>'}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  if (!isNew) {
    $('#ledger', m).innerHTML = ledgerHtml(c.id);
    $('#cPrint', m).onclick = () => printStatement(c.id);
    $('#cRcp', m).onclick = () => openReceipt(null, { customerId: c.id }, () => { $('#ledger', m).innerHTML = ledgerHtml(c.id); });
    $('#cInv', m).onclick = () => { closeModal(); openInvoice(null, { kind: 'invoice', customerId: c.id }); };
  }
  $('#cSave', m).onclick = async () => {
    const name = vOf('cName', m); if (!name) return toast('نام را وارد کنید', 'err');
    Object.assign(c, { name, nationalId: vOf('cNid', m), economicCode: vOf('cEco', m), regNo: vOf('cReg', m), phone: vOf('cPhone', m), email: vOf('cEmail', m), postal: vOf('cPostal', m), address: vOf('cAddr', m), contact: vOf('cContact', m), notes: vOf('cNotes', m) });
    if (isNew) { c.id = uid(); c.created = nowIso(); db.customers.push(c); }
    await persist(); toast('ذخیره شد', 'ok'); closeModal(); after && after(c);
  };
}
function ledgerLines(cid) {
  const L = [];
  const ctrs = db.contracts.filter(c => c.customerId === cid);
  ctrs.filter(ctrRecognised).forEach(c => L.push({ date: c.info.startDate || c.info.signDate || (c.created || '').slice(0, 10), desc: `شروع قرارداد ${c.no} – ${c.title} (مبلغ قرارداد؛ طلب قراردادی)`, debit: +c.commercial.amount, credit: 0, ref: c.no, kind: 'contract' }));
  const cum = {};
  db.invoices.filter(v => v.customerId === cid && v.kind === 'invoice' && v.status !== 'cancelled').sort((a, b) => (a.date + a.created).localeCompare(b.date + b.created)).forEach(v => {
    const c = calcInv(v), ct = v.contractId && ctrById(v.contractId), A = ct && ctrRecognised(ct) ? +ct.commercial.amount : null;
    if (A != null) {
      const prev = cum[ct.id] || 0, now = prev + c.net; cum[ct.id] = now; const excess = Math.max(0, now - A) - Math.max(0, prev - A);
      L.push({ date: v.date, desc: `فاکتور ${v.no} (${fmtMoney(c.total)}) – قرارداد ${ct.no}: ${c.vat ? 'مالیات بر ارزش افزوده' : 'بدون مالیات'}${excess ? ' + مازاد بر مبلغ قرارداد' : ''}`, debit: c.vat + excess, credit: 0, ref: v.no, memoAmt: c.total });
    } else L.push({ date: v.date, desc: `فاکتور ${v.no}${ct ? ' – قرارداد ' + ct.no : ' (فروش بدون قرارداد)'}`, debit: c.total, credit: 0, ref: v.no });
    (v.deductions || []).filter(x => x.kind !== 'advance' && +x.amount).forEach(x => L.push({ date: v.date, desc: `${x.label || DED_KINDS[x.kind]} – فاکتور ${v.no}`, debit: 0, credit: +x.amount, ref: v.no }));
  });
  ctrs.filter(c => ctrRecognised(c) && c.status === 'closed').forEach(c => { const rest = +c.commercial.amount - (cum[c.id] || 0); if (rest > 0) L.push({ date: ctrEnd(c) || todayIso(), desc: `تعدیل پایان قرارداد ${c.no} (بخش صورت‌حساب‌نشده)`, debit: 0, credit: rest, ref: c.no }); });
  db.receipts.filter(r => r.customerId === cid).forEach(r => {
    const d = r.method === 'cheque' ? `چک ${r.cheque.no} (${r.cheque.bank}) سررسید ${jStr(r.cheque.dueDate)}` : METHODS[r.method] + (r.ref ? ' ' + r.ref : '');
    const eff = effective(r), dead = deadCheque(r);
    L.push({ date: r.method === 'cheque' && eff ? (r.cheque.dueDate || r.date) : r.date, desc: `دریافت ${r.no} – ${d}${r.isAdvance ? ' (پیش‌پرداخت)' : ''}${!eff ? (dead ? ' — ' + CHEQUE_ST[r.cheque.status] : ' — در جریان، منظور نشده') : ''}`, debit: 0, credit: eff ? r.amount : 0, memo: !eff, ref: r.no });
  });
  L.sort((a, b) => a.date.localeCompare(b.date) || (b.debit - a.debit)); let bal = 0; L.forEach(x => { bal += x.debit - x.credit; x.bal = bal; });
  return L;
}
function ledgerHtml(cid) {
  const L = ledgerLines(cid);
  const ctrs = db.contracts.filter(c => c.customerId === cid && ctrRecognised(c));
  return (ctrs.length ? `<table class="tbl mini" style="margin-bottom:8px"><thead><tr><th>قرارداد</th><th>مبلغ قرارداد</th><th>صورت‌حساب‌شده (خالص)</th><th>صورت‌حساب‌نشده</th><th>دریافتی</th><th>فاکتورهای پرداخت‌نشده</th><th>چک در جریان</th></tr></thead><tbody>${ctrs.map(c => { const a = contractAccount(c); return `<tr><td class="ltr">${esc(c.no)}</td><td class="num">${fmtMoney(a.A)}</td><td class="num">${fmtMoney(a.billedNet)}</td><td class="num">${fmtMoney(a.unbilled)}</td><td class="num">${fmtMoney(a.received)}</td><td class="num">${fmtMoney(a.unpaid)}</td><td class="num">${a.pending ? fmtMoney(a.pending) : ''}</td></tr>`; }).join('')}</tbody></table>` : '') +
  (L.length ? `<table class="tbl mini"><thead><tr><th>تاریخ</th><th>شرح</th><th>بدهکار</th><th>بستانکار</th><th>تراز مشتری</th></tr></thead><tbody>
  ${L.map(x => `<tr class="${x.memo ? 'memo' : ''}"><td class="ltr">${jStr(x.date)}</td><td>${esc(x.desc)}</td><td class="num">${x.debit ? fmtMoney(x.debit) : ''}</td><td class="num">${x.credit ? fmtMoney(x.credit) : ''}</td><td class="num ${x.bal > 0 ? 'overdue' : ''}"><b>${fmtMoney(-x.bal)}</b></td></tr>`).join('')}</tbody></table>` : '<div class="sub">گردشی ثبت نشده است.</div>');
}
function printStatement(cid) {
  const c = custById(cid), L = ledgerLines(cid), b = customerBalance(cid);
  printPage('صورت‌حساب مشتری', `<h1>صورت‌حساب مشتری</h1>
  <table class="kv"><tr><td class="k">مشتری</td><td>${esc(c.name)}</td><td class="k">تاریخ گزارش</td><td>${jStr(todayIso())}</td></tr></table>
  <h2>گردش حساب (${unit()}) — طلب قراردادی از زمان شروع هر قرارداد منظور می‌شود</h2><table class="g"><tr><th>تاریخ</th><th>شرح</th><th>بدهکار</th><th>بستانکار</th><th>مانده بدهی</th></tr>
  ${L.map(x => `<tr><td class="c">${jStr(x.date)}</td><td>${esc(x.desc)}</td><td class="num">${x.debit ? fmtMoney(x.debit) : ''}</td><td class="num">${x.credit ? fmtMoney(x.credit) : ''}</td><td class="num">${fmtMoney(x.bal)}</td></tr>`).join('')}
  <tr class="tot"><td colspan="2">جمع</td><td class="num">${fmtMoney(b.debit)}</td><td class="num">${fmtMoney(b.credit)}</td><td class="num">${fmtMoney(b.balance)}</td></tr></table>
  <p><b>مانده بدهی:</b> <span class="num">${fmtMoney(b.balance)}</span> ${unit()} (${esc(numToFa(Math.max(0, b.balance)))} ${unit()})${b.pending ? `<br>چک‌های در جریان (منظور نشده): <span class="num">${fmtMoney(b.pending)}</span> ${unit()}` : ''}</p>`, { title: 'صورت‌حساب مشتری' });
}

/* ---------------------------------------------------------------- invoice */
function openInvoice(id, preset = {}) {
  const isNew = !id; const src = isNew ? null : invById(id); if (!isNew && !src) return;
  const ctr = preset.contractId ? ctrById(preset.contractId) : null;
  const v = isNew ? {
    kind: preset.kind || 'invoice', date: todayIso(), due: preset.due || '', customerId: preset.customerId || (ctr ? ctr.customerId : ''), prj: preset.prj || (ctr ? ctr.prj : ''), contractId: preset.contractId || '',
    items: preset.items || [{ desc: '', unit: '', qty: 1, price: 0 }], discount: 0, vatRate: preset.vatRate ?? S().finance.vatRate, deductions: preset.deductions || [], notes: preset.notes || '', month: preset.month || null, status: 'issued'
  } : clone(src);
  const p = isNew ? null : invPayments(src);
  const title = (v.kind === 'proforma' ? 'پیش‌فاکتور' : 'فاکتور فروش') + (isNew ? ' جدید' : ` <span class="ltr mono">${esc(src.no)}</span>`);
  const m = openModal(`${modalHead(title, isNew ? 'شماره از سیستم کدینگ اسناد صادر می‌شود' : `${badge(PAY_ST[p.st][0], PAY_ST[p.st][1])} ${src.fromId ? '· از پیش‌فاکتور ' + esc((invById(src.fromId) || {}).no || '') : ''}${src.convertedTo ? '· تبدیل‌شده به فاکتور ' + esc((invById(src.convertedTo) || {}).no || '') : ''}`)}
  <div class="modal-body"><div class="grid">
    ${fld('مشتری <span class="req">*</span>', `<div class="row nowrap">${sel('vCust', custOptions(), v.customerId, 'style="flex:1"')}<button class="btn sm" id="vNewCust" title="مشتری جدید">＋</button></div>`, 'span2')}
    ${fld('پروژه <span class="req">*</span>', sel('vPrj', projOptions(v.prj), v.prj))}
    ${fld('قرارداد', sel('vCtr', [['', '—'], ...db.contracts.map(c => [c.id, c.no])], v.contractId))}
    ${fld('تاریخ <span class="req">*</span>', jdInp('vDate', v.date))}${fld(v.kind === 'proforma' ? 'اعتبار تا' : 'سررسید پرداخت', jdInp('vDue', v.due))}
    ${fld('نرخ مالیات بر ارزش افزوده (%)', numInp('vVat', v.vatRate))}${fld('تخفیف (' + unit() + ')', moneyInp('vDisc', v.discount))}
  </div>
  <div class="sec-title">اقلام</div>
  <div class="tbl-wrap" style="max-height:none"><table class="tbl items"><thead><tr><th>#</th><th style="width:44%">شرح کالا / خدمات</th><th>واحد</th><th>مقدار</th><th>مبلغ واحد</th><th>مبلغ کل</th><th></th></tr></thead><tbody id="vItems"></tbody></table></div>
  <button class="btn sm" id="vAddItem" style="margin-top:6px">＋ ردیف</button>
  <div class="sec-title">کسورات (کسر از مبلغ قابل پرداخت)</div><div id="vDeds"></div>
  <div class="row" style="margin-top:6px"><button class="btn sm" id="vAddDed">＋ کسر</button><button class="btn sm" id="vAdvDed" title="بر اساس درصد پیش‌پرداخت قرارداد و مانده پیش‌پرداخت">＋ استهلاک پیش‌پرداخت قرارداد</button></div>
  ${fld('توضیحات (روی فاکتور چاپ می‌شود)', txt('vNotes', v.notes, 2), 'full')}
  <div class="totals" id="vTot"></div>
  ${!isNew && src.kind === 'invoice' ? `<div class="sec-title">دریافت‌ها</div><div>${p.list.length ? `<table class="tbl mini">${p.list.map(x => `<tr data-r="${x.r.id}" style="cursor:pointer"><td class="ltr mono">${esc(x.r.no)}</td><td class="ltr">${jStr(x.r.date)}</td><td>${METHODS[x.r.method]}${x.r.method === 'cheque' ? ' – ' + CHEQUE_ST[x.r.cheque.status] : ''}</td><td class="num">${fmtMoney(x.amount)}</td></tr>`).join('')}</table>` : '<div class="sub">دریافتی ثبت نشده.</div>'}</div>` : ''}
  </div>
  <div class="modal-foot">
    ${!isNew && src.status === 'cancelled' ? '' : `<button class="btn primary" id="vSave">${isNew ? 'ثبت و صدور شماره' : 'ذخیره'}</button>`}
    ${!isNew ? '<button class="btn" id="vPrint">🖨 چاپ / PDF</button>' : ''}
    ${!isNew && src.kind === 'invoice' && src.status !== 'cancelled' && p.balance > 0 ? '<button class="btn gold" id="vPay">💰 ثبت دریافت</button>' : ''}
    ${!isNew && src.kind === 'proforma' && !src.convertedTo && src.status !== 'cancelled' ? '<button class="btn gold" id="vConv">⇢ تبدیل به فاکتور</button>' : ''}
    ${!isNew && src.docId ? '<button class="btn" id="vDoc">📄 سند در DCC</button>' : ''}
    <span class="spacer"></span>${!isNew && src.status !== 'cancelled' ? '<button class="btn danger" id="vCancel">ابطال</button>' : ''}<button class="btn" data-close>بستن</button></div>`, { size: 'lg' });

  const readItems = () => $$('#vItems tr', m).map(tr => ({ desc: $('.i-d', tr).value.trim(), unit: $('.i-u', tr).value.trim(), qty: parseNum($('.i-q', tr).value) || 0, price: parseMoney($('.i-p', tr).value) }));
  const readDeds = () => $$('#vDeds .dedrow', m).map(r => ({ label: $('.d-l', r).value.trim(), kind: $('.d-k', r).value, amount: parseMoney($('.d-a', r).value) }));
  const collect = () => ({ ...v, customerId: vOf('vCust', m), prj: vOf('vPrj', m), contractId: vOf('vCtr', m), vatRate: parseNum(vOf('vVat', m)) || 0, discount: mOf('vDisc', m), items: readItems(), deductions: readDeds(), notes: vOf('vNotes', m) });
  const drawTot = () => {
    const c = calcInv(collect());
    $$('#vItems tr', m).forEach(tr => { $('.i-t', tr).textContent = fmtMoney((parseNum($('.i-q', tr).value) || 0) * parseMoney($('.i-p', tr).value)); });
    $('#vTot', m).innerHTML = `<table>
      <tr><td>جمع اقلام</td><td class="num">${fmtMoney(c.subtotal)}</td></tr>${c.discount ? `<tr><td>تخفیف</td><td class="num">(${fmtMoney(c.discount)})</td></tr>` : ''}
      <tr><td>مالیات بر ارزش افزوده ${esc(String(parseNum(vOf('vVat', m)) || 0))}٪</td><td class="num">${fmtMoney(c.vat)}</td></tr>
      <tr class="b"><td>جمع کل صورتحساب</td><td class="num">${fmtMoney(c.total)}</td></tr>${c.deductions ? `<tr><td>کسورات</td><td class="num">(${fmtMoney(c.deductions)})</td></tr><tr class="b"><td>مبلغ قابل پرداخت</td><td class="num">${fmtMoney(c.payable)}</td></tr>` : ''}
      <tr><td colspan="2" class="sub">${esc(numToFa(c.payable))} ${unit()}</td></tr></table>`;
  };
  const itemRow = (it, i) => `<tr><td>${i + 1}</td><td><input type="text" class="i-d" value="${esc(it.desc)}"></td><td><input type="text" class="i-u" value="${esc(it.unit)}" style="width:80px"></td>
    <td><input type="text" class="i-q ltr" inputmode="decimal" value="${esc(it.qty)}" style="width:70px"></td><td><input type="text" class="i-p money ltr" inputmode="numeric" value="${esc(fmtMoney(it.price))}"></td><td class="num i-t"></td><td><button class="btn sm danger i-x">✕</button></td></tr>`;
  const drawItems = items => { $('#vItems', m).innerHTML = items.map(itemRow).join(''); $$('#vItems .i-x', m).forEach((b, i) => b.onclick = () => { const it = readItems(); it.splice(i, 1); drawItems(it.length ? it : [{ desc: '', unit: '', qty: 1, price: 0 }]); }); drawTot(); };
  const dedRow = x => `<div class="dedrow row nowrap"><input type="text" class="d-l" value="${esc(x.label)}" placeholder="شرح" style="flex:1">${sel('', Object.entries(DED_KINDS), x.kind, 'class="d-k"')}<input type="text" class="d-a money ltr" inputmode="numeric" value="${esc(fmtMoney(x.amount))}" style="width:170px"><button class="btn sm danger d-x">✕</button></div>`;
  const drawDeds = ds => { $('#vDeds', m).innerHTML = ds.map(dedRow).join('') || '<div class="sub">کسری ندارد.</div>'; $$('#vDeds .d-x', m).forEach((b, i) => b.onclick = () => { const d = readDeds(); d.splice(i, 1); drawDeds(d); }); drawTot(); };
  drawItems(v.items); drawDeds(v.deductions);
  m.addEventListener('input', drawTot); m.addEventListener('change', drawTot);
  $('#vAddItem', m).onclick = () => { drawItems([...readItems(), { desc: '', unit: '', qty: 1, price: 0 }]); };
  $('#vAddDed', m).onclick = () => drawDeds([...readDeds(), { label: '', kind: 'withholding', amount: 0 }]);
  $('#vAdvDed', m).onclick = () => {
    const c = ctrById(vOf('vCtr', m)); if (!c) return toast('ابتدا قرارداد را انتخاب کنید', 'err');
    const a = advanceStatus(c), cur = calcInv(collect());
    const already = src ? sum((src.deductions || []).filter(x => x.kind === 'advance'), x => x.amount) : 0;
    const amt = Math.max(0, Math.min(a.remaining + already, Math.round(cur.subtotal * (+c.commercial.advancePct || 0) / 100)));
    drawDeds([...readDeds().filter(x => x.kind !== 'advance'), { label: `استهلاک پیش‌پرداخت (${c.commercial.advancePct}٪)`, kind: 'advance', amount: amt }]);
    if (!a.received) toast('پیش‌پرداختی برای این قرارداد ثبت نشده است (مبلغ صفر شد)', 'err');
  };
  $('#vNewCust', m).onclick = () => openCustomer(null, c => { $('#vCust', m).innerHTML = custOptions().map(([val, l]) => `<option value="${esc(val)}">${esc(l)}</option>`).join(''); $('#vCust', m).value = c.id; });
  $$('[data-r]', m).forEach(tr => tr.onclick = () => openReceipt(tr.dataset.r));
  if ($('#vPrint', m)) $('#vPrint', m).onclick = () => printInvoice(src);
  if ($('#vDoc', m)) $('#vDoc', m).onclick = () => openDoc(src.docId);
  if ($('#vPay', m)) $('#vPay', m).onclick = () => { closeModal(); openReceipt(null, { customerId: src.customerId, contractId: src.contractId, amount: p.balance, allocate: { [src.id]: p.balance } }); };
  if ($('#vConv', m)) $('#vConv', m).onclick = () => { closeModal(); openInvoice(null, { kind: 'invoice', customerId: src.customerId, prj: src.prj, contractId: src.contractId, items: clone(src.items), vatRate: src.vatRate, deductions: clone(src.deductions || []), notes: src.notes, fromId: src.id }); };
  if ($('#vCancel', m)) $('#vCancel', m).onclick = async () => {
    if (p.list.length && !confirm('برای این فاکتور دریافت ثبت شده است. تخصیص‌ها حذف و به «تخصیص‌نیافته» برمی‌گردند. ادامه؟')) return;
    if (!confirm(`${src.no} ابطال شود؟ شماره آن دوباره استفاده نمی‌شود.`)) return;
    src.status = 'cancelled'; db.receipts.forEach(r => r.allocations = (r.allocations || []).filter(a => a.invoiceId !== src.id));
    const d = docById(src.docId); if (d) { d.status = 'Void'; audit(d, 'ابطال فاکتور', ''); }
    audit(src, 'ابطال', ''); await persist(); toast('ابطال شد'); closeModal(); route();
  };
  if ($('#vSave', m)) $('#vSave', m).onclick = async () => {
    const date = jOf('vDate', m), due = jOf('vDue', m); const x = collect();
    if (!date || due === null) return toast('تاریخ نامعتبر', 'err');
    if (!x.customerId || !x.prj) return toast('مشتری و پروژه را انتخاب کنید', 'err');
    x.items = x.items.filter(it => it.desc || it.price); if (!x.items.length) return toast('حداقل یک ردیف وارد کنید', 'err');
    x.deductions = x.deductions.filter(d => d.amount);
    x.date = date; x.due = due; const c = calcInv(x); const cust = custById(x.customerId);
    if (c.payable < 0) return toast('کسورات بیشتر از جمع صورتحساب است', 'err');
    if (isNew) {
      const d = createDoc({ prj: x.prj, typ: x.kind === 'proforma' ? 'PI' : 'INV', date, title: `${x.kind === 'proforma' ? 'پیش‌فاکتور' : 'فاکتور فروش'} – ${cust.name} – ${fmtMoney(c.total)} ${unit()}`, party: cust.name, status: 'Issued', disc: 'F', due });
      const inv = { ...x, id: uid(), no: d.docNo, docId: d.id, fromId: preset.fromId || '', created: nowIso(), updated: nowIso(), audit: [] };
      d.links = { invoiceId: inv.id, contractId: x.contractId || undefined };
      audit(inv, 'صدور', inv.no); db.invoices.push(inv);
      if (preset.fromId) { const pf = invById(preset.fromId); if (pf) { pf.convertedTo = inv.id; audit(pf, 'تبدیل به فاکتور', inv.no); } }
      if (preset.onCreate) preset.onCreate(inv);
      await persist(); copyText(inv.no, true); toast(`صادر شد: ${inv.no}`, 'ok'); closeModal(); openInvoice(inv.id); route();
      if (inv.contractId) notifyCustomer(ctrById(inv.contractId), 'fin', `${inv.kind === 'proforma' ? 'پیش‌فاکتور' : 'فاکتور'} ${inv.no}`, `${inv.kind === 'proforma' ? 'پیش‌فاکتور' : 'فاکتور'} ${inv.no} به مبلغ قابل پرداخت ${fmtMoney(c.payable)} ${unit()} صادر شد و در پورتال قابل مشاهده است.`);
    } else {
      Object.assign(src, x, { updated: nowIso() }); audit(src, 'ویرایش', fmtMoney(c.total));
      const d = docById(src.docId); if (d) { d.title = `${src.kind === 'proforma' ? 'پیش‌فاکتور' : 'فاکتور فروش'} – ${cust.name} – ${fmtMoney(c.total)} ${unit()}`; d.party = cust.name; d.date = date; d.due = due; d.updated = nowIso(); }
      await persist(); toast('ذخیره شد', 'ok'); closeModal(); route();
    }
  };
}
function printInvoice(v) {
  const c = calcInv(v), cu = custById(v.customerId) || {}, co = S().company, pj = proj(v.prj) || {}, ct = ctrById(v.contractId);
  const party = (t, x) => `<table class="kv"><tr><td class="k" rowspan="3" style="width:9%;text-align:center">${t}</td><td class="k">نام</td><td colspan="3"><b>${esc(x.name)}</b></td></tr>
    <tr><td class="k">شناسه ملی</td><td class="ltr">${esc(x.nid)}</td><td class="k">کد اقتصادی / ثبت</td><td class="ltr">${esc([x.eco, x.reg].filter(Boolean).join(' / '))}</td></tr>
    <tr><td class="k">نشانی / تلفن</td><td colspan="3">${esc(x.addr)} ${x.postal ? '– کدپستی ' + esc(x.postal) : ''} ${x.phone ? '– ' + esc(x.phone) : ''}</td></tr></table>`;
  printPage(v.kind === 'proforma' ? 'پیش‌فاکتور' : 'صورتحساب', `<h1>${v.kind === 'proforma' ? 'پیش‌فاکتور (Proforma Invoice)' : 'صورتحساب فروش کالا و خدمات'}</h1>
  <table class="kv"><tr><td class="k">شماره</td><td class="ltr"><b>${esc(v.no)}</b></td><td class="k">تاریخ</td><td>${jStr(v.date)}</td>${v.due ? `<td class="k">${v.kind === 'proforma' ? 'اعتبار تا' : 'سررسید'}</td><td>${jStr(v.due)}</td>` : ''}</tr>
  <tr><td class="k">پروژه</td><td colspan="${v.due ? 5 : 3}">${esc(pj.nameFa || v.prj)}${ct ? ` — قرارداد <span class="ltr">${esc(ct.no)}</span>` : ''}</td></tr></table><br>
  ${party('فروشنده', { name: co.nameFa, nid: co.nationalId, eco: co.economicCode, reg: co.regNo, addr: co.address, postal: co.postal, phone: co.phone })}<br>
  ${party('خریدار', { name: cu.name, nid: cu.nationalId, eco: cu.economicCode, reg: cu.regNo, addr: cu.address, postal: cu.postal, phone: cu.phone })}
  <h2>مشخصات کالا / خدمات</h2><table class="g"><tr><th>ردیف</th><th>شرح کالا / خدمات</th><th>واحد</th><th>مقدار</th><th>مبلغ واحد (${unit()})</th><th>مبلغ کل (${unit()})</th></tr>
  ${v.items.map((it, i) => `<tr><td class="c">${i + 1}</td><td>${esc(it.desc)}</td><td class="c">${esc(it.unit)}</td><td class="c">${esc(it.qty)}</td><td class="num">${fmtMoney(it.price)}</td><td class="num">${fmtMoney((+it.qty || 0) * (+it.price || 0))}</td></tr>`).join('')}
  <tr class="tot"><td colspan="5">جمع</td><td class="num">${fmtMoney(c.subtotal)}</td></tr>
  ${c.discount ? `<tr><td colspan="5">تخفیف</td><td class="num">(${fmtMoney(c.discount)})</td></tr><tr><td colspan="5">مبلغ پس از تخفیف</td><td class="num">${fmtMoney(c.net)}</td></tr>` : ''}
  <tr><td colspan="5">مالیات و عوارض ارزش افزوده (${esc(String(v.vatRate))}٪)</td><td class="num">${fmtMoney(c.vat)}</td></tr>
  <tr class="tot"><td colspan="5">جمع کل صورتحساب</td><td class="num">${fmtMoney(c.total)}</td></tr>
  ${(v.deductions || []).map(x => `<tr><td colspan="5">کسر می‌شود: ${esc(x.label || DED_KINDS[x.kind])}</td><td class="num">(${fmtMoney(x.amount)})</td></tr>`).join('')}
  ${c.deductions ? `<tr class="tot"><td colspan="5">مبلغ قابل پرداخت</td><td class="num">${fmtMoney(c.payable)}</td></tr>` : ''}</table>
  <p><b>مبلغ ${c.deductions ? 'قابل پرداخت' : 'کل'} به حروف:</b> ${esc(numToFa(c.payable))} ${unit()}</p>
  ${co.sheba || co.bankAccount ? `<p><b>اطلاعات پرداخت:</b> ${esc(co.bankName)} ${co.bankAccount ? '– حساب ' + `<span class="ltr">${esc(co.bankAccount)}</span>` : ''} ${co.sheba ? '– شبا ' + `<span class="ltr">${esc(co.sheba)}</span>` : ''} به نام ${esc(co.nameFa)}</p>` : ''}
  ${v.notes ? `<div class="box">${esc(v.notes)}</div>` : ''}
  <table class="sig"><tr><td>مهر و امضای فروشنده</td><td>مهر و امضای خریدار</td></tr></table>`, { code: v.no, title: v.kind === 'proforma' ? 'Proforma Invoice' : 'Invoice' });
}

/* ---------------------------------------------------------------- receipt */
function openReceipt(id, preset = {}, after) {
  const isNew = !id; const src = isNew ? null : db.receipts.find(r => r.id === id);
  const r = isNew ? { date: todayIso(), customerId: preset.customerId || '', contractId: preset.contractId || '', method: 'transfer', amount: preset.amount || 0, bank: '', ref: '', cheque: { no: '', sayad: '', bank: '', branch: '', dueDate: '', drawer: '', status: 'pending' }, isAdvance: !!preset.isAdvance, allocations: [], note: preset.note || '', files: [] } : clone(src);
  r.cheque = r.cheque || { no: '', sayad: '', bank: '', branch: '', dueDate: '', drawer: '', status: 'pending' };
  let pending = [];
  const m = openModal(`${modalHead(isNew ? 'ثبت دریافت وجه' : `دریافت <span class="ltr mono">${esc(src.no)}</span>`, 'یک فاکتور می‌تواند با چند دریافت (نقد، واریز، چک) تسویه شود و یک دریافت می‌تواند بین چند فاکتور تقسیم شود')}
  <div class="modal-body"><div class="grid">
    ${fld('مشتری <span class="req">*</span>', sel('rCust', custOptions(), r.customerId), 'span2')}${fld('قرارداد', sel('rCtr', [['', '—'], ...db.contracts.map(c => [c.id, c.no])], r.contractId))}${fld('تاریخ دریافت <span class="req">*</span>', jdInp('rDate', r.date))}
    ${fld('روش دریافت', sel('rMethod', Object.entries(METHODS), r.method))}${fld('مبلغ (' + unit() + ') <span class="req">*</span>', moneyInp('rAmt', r.amount))}
    ${fld('', chk('rAdv', r.isAdvance, 'پیش‌پرداخت قرارداد (تخصیص نمی‌گیرد؛ از فاکتورها مستهلک می‌شود)'), 'span2')}
  </div>
  <div class="grid mt" id="rNonCheque">${fld('بانک', inp('rBank', r.bank))}${fld('شماره پیگیری / مرجع', inpL('rRef', r.ref), 'span2')}</div>
  <div class="grid mt" id="rCheque">
    ${fld('شماره چک', inpL('cNo', r.cheque.no))}${fld('شناسه صیادی (۱۶ رقم)', inpL('cSayad', r.cheque.sayad))}${fld('بانک', inp('cBank', r.cheque.bank))}${fld('شعبه', inp('cBranch', r.cheque.branch))}
    ${fld('تاریخ سررسید', jdInp('cDue', r.cheque.dueDate))}${fld('صادرکننده', inp('cDrawer', r.cheque.drawer))}${fld('وضعیت', sel('cSt', Object.entries(CHEQUE_ST), r.cheque.status))}
  </div>
  <div id="rAllocBox"><div class="sec-title">تخصیص به فاکتورها</div><div id="rAlloc"></div></div>
  ${fld('توضیحات', txt('rNote', r.note, 2), 'full')}
  <div class="sec-title">پیوست (تصویر چک، فیش واریز)</div><div id="rFiles"></div>${dropZone('rdz')}
  </div>
  <div class="modal-foot"><button class="btn primary" id="rSave">ذخیره</button>${!isNew ? '<button class="btn" id="rPrint">🖨 رسید</button><span class="spacer"></span><button class="btn danger" id="rDel">حذف</button>' : '<span class="spacer"></span>'}<button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  const toggle = () => {
    const ch = vOf('rMethod', m) === 'cheque';
    $('#rCheque', m).style.display = ch ? '' : 'none'; $('#rNonCheque', m).style.display = ch ? 'none' : '';
    $('#rAllocBox', m).style.display = cOf('rAdv', m) ? 'none' : '';
  };
  const drawAlloc = () => {
    const cid = vOf('rCust', m);
    const mine = Object.fromEntries((r.allocations || []).map(a => [a.invoiceId, a.amount]));
    if (preset.allocate && isNew) Object.assign(mine, preset.allocate);
    const inv = db.invoices.filter(v => v.customerId === cid && v.kind === 'invoice' && v.status !== 'cancelled').map(v => ({ v, p: invPayments(v) }))
      .filter(({ v, p }) => p.balance + (src ? sum((src.allocations || []).filter(a => a.invoiceId === v.id), a => a.amount) * (effective(src) ? 1 : 0) : 0) > 0 || mine[v.id]).sort((a, b) => a.v.date.localeCompare(b.v.date));
    $('#rAlloc', m).innerHTML = inv.length ? `<table class="tbl mini"><thead><tr><th>فاکتور</th><th>تاریخ</th><th>قابل پرداخت</th><th>مانده</th><th>مبلغ تخصیص</th></tr></thead><tbody>
      ${inv.map(({ v, p }) => `<tr><td class="ltr mono">${esc(v.no)}</td><td class="ltr">${jStr(v.date)}</td><td class="num">${fmtMoney(p.payable)}</td><td class="num">${fmtMoney(p.balance)}</td><td><input type="text" class="money ltr al" data-inv="${v.id}" data-bal="${Math.max(0, p.balance + (src && effective(src) ? sum((src.allocations || []).filter(a => a.invoiceId === v.id), a => a.amount) : 0))}" value="${esc(fmtMoney(mine[v.id] || 0))}"></td></tr>`).join('')}
      </tbody></table><div class="row" style="margin-top:6px"><button class="btn sm" id="rAuto">تخصیص خودکار (قدیمی‌ترین اول)</button><span class="sub" id="rUnal"></span></div>` : '<div class="sub">فاکتور باز برای این مشتری وجود ندارد؛ مبلغ به‌صورت علی‌الحساب ثبت می‌شود.</div>';
    const upd = () => { const al = sum($$('.al', m), e => parseMoney(e.value)); const rest = mOf('rAmt', m) - al; if ($('#rUnal', m)) $('#rUnal', m).innerHTML = rest < 0 ? `<span class="overdue">تخصیص بیشتر از مبلغ دریافت است (${fmtMoney(-rest)})</span>` : `تخصیص‌نیافته (علی‌الحساب): <b class="ltr">${fmtMoney(rest)}</b>`; };
    $$('.al', m).forEach(e => e.addEventListener('input', upd)); upd();
    if ($('#rAuto', m)) $('#rAuto', m).onclick = () => { let left = mOf('rAmt', m); $$('.al', m).forEach(e => { const b = +e.dataset.bal; const a = Math.min(b, Math.max(0, left)); e.value = fmtMoney(a); left -= a; }); upd(); };
    $('#rAmt', m).addEventListener('input', upd);
  };
  const drawFiles = () => { $('#rFiles', m).innerHTML = (r.files || []).map(f => fileRow(f)).join('') + pending.map(f => `<div class="att"><span>⏳</span><span class="nm">${esc(f.name)}</span></div>`).join(''); bindFileRows($('#rFiles', m)); };
  bindDrop(m, 'rdz', f => { pending.push(...f); drawFiles(); });
  $('#rMethod', m).onchange = toggle; $('#rAdv', m).onchange = toggle; $('#rCust', m).onchange = drawAlloc;
  toggle(); drawAlloc(); drawFiles();
  if ($('#rPrint', m)) $('#rPrint', m).onclick = () => printReceipt(src);
  if ($('#rDel', m)) $('#rDel', m).onclick = async () => { if (!confirm(`دریافت ${src.no} حذف شود؟`)) return; db.receipts = db.receipts.filter(x => x.id !== src.id); await persist(); toast('حذف شد'); closeModal(); after ? after() : route(); };
  $('#rSave', m).onclick = async () => {
    const date = jOf('rDate', m), amount = mOf('rAmt', m), method = vOf('rMethod', m);
    if (!date) return toast('تاریخ نامعتبر', 'err'); if (!vOf('rCust', m)) return toast('مشتری را انتخاب کنید', 'err'); if (amount <= 0) return toast('مبلغ را وارد کنید', 'err');
    const isAdvance = cOf('rAdv', m);
    if (isAdvance && !vOf('rCtr', m)) return toast('برای پیش‌پرداخت، قرارداد را انتخاب کنید', 'err');
    const allocations = isAdvance ? [] : $$('.al', m).map(e => ({ invoiceId: e.dataset.inv, amount: parseMoney(e.value) })).filter(a => a.amount > 0);
    if (sum(allocations, a => a.amount) > amount) return toast('جمع تخصیص‌ها از مبلغ دریافت بیشتر است', 'err');
    const over = allocations.find(a => a.amount > +$(`.al[data-inv="${a.invoiceId}"]`, m).dataset.bal);
    if (over && !confirm('مبلغ تخصیص از مانده فاکتور بیشتر است. ادامه؟')) return;
    let cheque = null;
    if (method === 'cheque') { const due = jOf('cDue', m); if (!due || !vOf('cNo', m)) return toast('شماره و سررسید چک را وارد کنید', 'err'); cheque = { no: vOf('cNo', m), sayad: vOf('cSayad', m), bank: vOf('cBank', m), branch: vOf('cBranch', m), dueDate: due, drawer: vOf('cDrawer', m), status: vOf('cSt', m) }; }
    const x = { date, customerId: vOf('rCust', m), contractId: vOf('rCtr', m), method, amount, bank: vOf('rBank', m), ref: vOf('rRef', m), cheque, isAdvance, allocations, note: vOf('rNote', m) };
    let tgt;
    if (isNew) { tgt = { ...x, id: uid(), no: nextReceiptNo(date), files: [], audit: [], created: nowIso() }; db.receipts.push(tgt); audit(tgt, 'ثبت', fmtMoney(amount)); }
    else { tgt = src; Object.assign(tgt, x); audit(tgt, 'ویرایش', fmtMoney(amount)); }
    await persist();
    if (pending.length) { tgt.files.push(...await uploadMany(`_Finance/Receipts/${sanitize(tgt.no)}`, pending, tgt.no)); await persist(); }
    toast(`دریافت ${tgt.no} ثبت شد`, 'ok'); closeModal(); after ? after(tgt) : route();
  };
}
function printReceipt(r) {
  const cu = custById(r.customerId) || {};
  printPage('رسید دریافت', `<h1>رسید دریافت وجه</h1>
  <table class="kv"><tr><td class="k">شماره رسید</td><td class="ltr">${esc(r.no)}</td><td class="k">تاریخ</td><td>${jStr(r.date)}</td></tr>
  <tr><td class="k">دریافت از</td><td colspan="3">${esc(cu.name)}</td></tr>
  <tr><td class="k">مبلغ</td><td colspan="3"><b class="num">${fmtMoney(r.amount)}</b> ${unit()} — ${esc(numToFa(r.amount))} ${unit()}</td></tr>
  <tr><td class="k">روش</td><td colspan="3">${METHODS[r.method]} ${r.method === 'cheque' ? `— چک شماره <span class="ltr">${esc(r.cheque.no)}</span> بانک ${esc(r.cheque.bank)} ${esc(r.cheque.branch)} سررسید ${jStr(r.cheque.dueDate)}${r.cheque.sayad ? ` — صیادی <span class="ltr">${esc(r.cheque.sayad)}</span>` : ''}` : esc([r.bank, r.ref].filter(Boolean).join(' — '))}</td></tr>
  <tr><td class="k">بابت</td><td colspan="3">${r.isAdvance ? 'پیش‌پرداخت قرارداد ' + esc((ctrById(r.contractId) || {}).no || '') : (r.allocations || []).map(a => `فاکتور <span class="ltr">${esc((invById(a.invoiceId) || {}).no || '')}</span> (${fmtMoney(a.amount)})`).join('، ') || 'علی‌الحساب'}</td></tr>
  ${r.note ? `<tr><td class="k">توضیحات</td><td colspan="3">${esc(r.note)}</td></tr>` : ''}</table>
  ${r.method === 'cheque' ? '<p class="muted">این رسید پس از وصول چک معتبر است.</p>' : ''}
  <table class="sig"><tr><td>دریافت‌کننده — ${esc(S().company.nameFa)}</td><td>پرداخت‌کننده</td></tr></table>`, { code: r.no, title: 'Receipt' });
}
