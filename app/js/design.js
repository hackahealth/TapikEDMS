'use strict';
/* =====================================================================
   Engineering / design contracts: pricing models, MDR (with Excel
   import / template), document progress rules, CBS, timesheet,
   interim progress statements (صورت وضعیت موقت) with Excel export,
   document requests (DRQ) with quotation
   ===================================================================== */
const ENG_TYPES = () => db.types.filter(x => x.eng || ['SPC', 'DWG', 'CAL', 'RPT', 'DBR'].includes(x.code));
const stepFa = k => (DESIGN_STEPS.find(s => s[0] === k) || [k, k])[1];
const IPC_STATUS = { draft: ['پیش‌نویس', 'normal'], submitted: ['ارسال برای تأیید مشتری', 'open'], approved: ['تأیید مشتری', 'done'], rejected: ['رد / اصلاح', 'bad'], invoiced: ['فاکتور صادر شد', 'info'] };
const vatOf = c => c.commercial.vatRate != null && c.commercial.vatRate !== '' ? +c.commercial.vatRate : +S().finance.vatRate || 0;
const isDesign = c => !!kindOf(c).design;
const pricingOf = c => (c.design && c.design.pricing) || 'unit';
const roleRate = (c, role) => +((c.design.roles || []).find(r => r.role === role) || {}).rate || 0;
const typeRate = (c, typ) => +((c.design.rates || []).find(r => r.typ === typ) || {}).price || 0;

/* ---------------------------------------------------------------- document progress */
function mdrProgress(c, x) {
  const d = docById(x.docId), steps = Object.fromEntries((c.design.steps || []).map(s => [s.k, +s.pct || 0]));
  const reached = [];
  if (d && statusKind(d.status) !== 'void') {
    const revs = d.revisions; let commentedAt = -1;
    revs.forEach((r, i) => {
      if (r.purpose) reached.push('issued');
      if (r.review && ['A', 'B', 'C', 'D'].includes(r.review.code)) { reached.push('commented'); if (commentedAt < 0) commentedAt = i; }
      if (r.review && ['A', 'B'].includes(r.review.code)) reached.push('approved');
      if (['IFC', 'AB'].includes(r.purpose)) reached.push('final');
      if (commentedAt >= 0 && i > commentedAt && r.purpose) reached.push('resubmitted');
    });
  }
  let pct = 0, step = ''; for (const [k] of DESIGN_STEPS) if (reached.includes(k) && (steps[k] || 0) >= pct) { pct = steps[k] || 0; step = k; }
  if (x.pctManual !== '' && x.pctManual != null && !isNaN(+x.pctManual)) { pct = Math.max(0, Math.min(100, +x.pctManual)); step = 'manual'; }
  return { pct, step, d };
}
const cbsItem = (c, code) => (c.design.cbs || []).find(x => x.code === code);
const cbsBudget = (c, it) => it ? (+it.budget || Math.round((+c.commercial.amount || 0) * (+it.pct || 0) / 100)) : 0;
function mdrValue(c, x) {
  const pr = pricingOf(c);
  if (pr === 'lump') {
    const it = cbsItem(c, x.cbs), B = cbsBudget(c, it);
    if (B) { const sib = (c.mdr || []).filter(y => y.cbs === x.cbs), W = sum(sib, y => +y.weight || 1); return Math.round(B * (+x.weight || 1) / (W || 1)); }
    return Math.round((+c.commercial.amount || 0) * (+x.weight || 0) / 100);
  }
  if (pr === 'hourly') return Math.round((+x.hours || 0) * roleRate(c, x.role));
  return Math.round((+x.qty || 1) * (+x.rate || typeRate(c, x.typ)));
}
const hoursOf = (c, x) => sum((c.hours || []).filter(h => h.mdrId === x.id), h => h.hrs);
function mdrEarned(c, x) {
  if (pricingOf(c) === 'hourly') return Math.round(sum((c.hours || []).filter(h => h.mdrId === x.id), h => (+h.hrs || 0) * roleRate(c, h.role)));
  return Math.round(mdrValue(c, x) * mdrProgress(c, x).pct / 100);
}
function designTotals(c) {
  const rows = c.mdr || [], pr = pricingOf(c);
  const value = sum(rows, x => mdrValue(c, x));
  const earned = pr === 'hourly' ? Math.round(sum(c.hours || [], h => (+h.hrs || 0) * roleRate(c, h.role))) : sum(rows, x => mdrEarned(c, x));
  const billed = sum((c.ipcs || []).filter(p => ['approved', 'invoiced', 'submitted'].includes(p.status)), p => ipcTotals(c, p).cur);
  const cap = +c.commercial.amount || 0;
  return { value, earned, billed, cap, pct: value ? earned / value * 100 : 0 };
}

/* ---------------------------------------------------------------- MDR tab (replaces the basic one) */
function wsMdr(body, c) {
  const t = todayIso(), pr = pricingOf(c), T = designTotals(c);
  const rows = c.mdr.map(x => { const p = mdrProgress(c, x), r = p.d ? curRev(p.d) : null; return { x, ...p, r, value: mdrValue(c, x), earned: mdrEarned(c, x), late: x.planned && x.planned < t && !(r && r.purpose) }; });
  const over = pr === 'float' && T.cap && T.value > T.cap;
  const cbsOpts = [['', '—'], ...[...new Set([...(c.design.cbs || []).map(x => x.code), ...c.mdr.map(x => x.cbs).filter(Boolean)])].map(k => [k, k + (cbsItem(c, k) ? ' – ' + cbsItem(c, k).title : ' (تعریف‌نشده)')])];
  const priceCols = pr === 'lump' ? [{ k: 'weight', label: 'وزن در CBS (پیش‌فرض ۱)', type: 'num', w: '60px' }] : pr === 'hourly' ? [{ k: 'hours', label: 'ساعت برآوردی', type: 'num', w: '70px' }, { k: 'role', label: 'تخصص', type: 'sel', opts: [['', '—'], ...(c.design.roles || []).map(r => [r.role, r.role])] }]
    : [{ k: 'qty', label: 'تعداد / برگ', type: 'num', w: '55px' }, { k: 'rate', label: 'فی (خالی = نرخ نوع)', type: 'num', w: '110px' }];
  body.innerHTML = `<div class="tiles">
    <div class="tile"><div class="v">${rows.length}</div><div class="l">مدارک MDR · صادرشده ${rows.filter(o => o.d).length} · عقب از برنامه <b style="color:var(--bad)">${rows.filter(o => o.late).length}</b></div></div>
    <div class="tile"><div class="v ltr">${fmtMoney(T.value)}</div><div class="l">ارزش مدارک (${esc(PRICING[pr].split(' (')[0])})${pr === 'float' && T.cap ? ` · سقف ${fmtMoney(T.cap)}` : ''}</div>${pr === 'float' && T.cap ? `<div class="bar"><div style="width:${Math.min(100, T.value / T.cap * 100)}%;${over ? 'background:var(--bad)' : ''}"></div></div>` : ''}</div>
    <div class="tile"><div class="v ltr" style="color:var(--ok)">${fmtMoney(T.earned)}</div><div class="l">کارکرد بر اساس وضعیت مدارک (${T.pct.toFixed(1)}٪)</div><div class="bar"><div style="width:${Math.min(100, T.pct)}%"></div></div></div>
    <div class="tile"><div class="v ltr">${fmtMoney(T.billed)}</div><div class="l">در صورت وضعیت‌ها · قابل صدور ${fmtMoney(Math.max(0, T.earned - T.billed))}</div></div></div>
  ${over ? '<div class="warnbox">⚠ ارزش مدارک از سقف قرارداد شناور بیشتر شده است.</div>' : ''}
  <div class="toolbar"><button class="btn" id="dSet">⚙ مدل قیمت، نرخ‌ها، CBS و قواعد پیشرفت</button><button class="btn" id="mdrTpl">⬇ تمپلیت اکسل MDR</button><button class="btn gold" id="mdrImpB">⬆ بارگذاری MDR (اکسل / CSV)</button><input type="file" id="mdrImp" accept=".xlsx,.csv" style="display:none"><button class="btn" id="mdrBulk">📄 ایجاد سند برای همه ردیف‌ها</button><button class="btn" id="mdrExp">📊 خروجی اکسل MDR</button>
    <span class="spacer"></span><button class="btn gold" id="goIpc">🧾 صورت وضعیت‌ها</button></div>
  <div class="card"><h3>فهرست مدارک (MDR) <span class="hint">مدل قیمت: ${esc(PRICING[pr])}</span></h3><div id="mdrGrid"></div>
  <div class="row mt"><button class="btn primary" id="mdrSave">ذخیره</button><span class="sub">«ایجاد سند» شماره DCC می‌سازد و سند در پورتال مشتری نمایش داده می‌شود. پیشرفت هر مدرک از وضعیت ارسال/بررسی آن محاسبه می‌شود.</span></div></div>
  ${rows.length ? `<div class="card"><h3>وضعیت و ارزش مدارک</h3><div class="tbl-wrap"><table class="tbl mini"><thead><tr><th>کد</th><th>عنوان</th><th>CBS</th><th>شماره سند</th><th>ویرایش</th><th>هدف / بررسی</th><th>مرحله</th><th>پیشرفت</th><th>ارزش</th><th>کارکرد</th><th>برنامه</th></tr></thead><tbody>
  ${rows.map(o => `<tr ${o.d ? `data-doc="${o.d.id}" style="cursor:pointer"` : ''}><td class="ltr">${esc(o.x.code)}</td><td>${esc(o.x.title)}${o.x.drqId ? ' ' + badge('DRQ', 'info') : ''}</td><td class="ltr">${esc(o.x.cbs || '')}</td><td class="ltr mono">${o.d ? esc(o.d.docNo) : '<span class="sub">—</span>'}</td><td class="ltr">${o.d ? esc(revLabel(o.d.rev)) : ''}</td>
    <td>${o.r && o.r.purpose ? badge(o.r.purpose, 'info') : ''} ${o.r && o.r.review ? badge(o.r.review.code, reviewCls(o.r.review.code)) : ''}</td><td class="sub">${o.step === 'manual' ? 'دستی' : o.step ? esc(stepFa(o.step)) : '—'}</td>
    <td style="min-width:80px"><div class="bar"><div style="width:${o.pct}%"></div></div><span class="sub">${o.pct}٪</span></td><td class="num">${fmtMoney(o.value)}</td><td class="num">${fmtMoney(o.earned)}</td><td class="ltr ${o.late ? 'overdue' : ''}">${jStr(o.x.planned)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  const g = gridEditor($('#mdrGrid'), [{ k: 'code', label: 'کد / ردیف', type: 'ltr', w: '85px' }, { k: 'title', label: 'عنوان مدرک' }, { k: 'typ', label: 'نوع', type: 'sel', opts: ENG_TYPES().map(x => [x.code, x.code + ' – ' + x.nameFa]) },
    { k: 'disc', label: 'دیسیپلین', type: 'sel', opts: [['', '—'], ...S().disciplines.map(x => [x.code, x.code])] }, { k: 'cbs', label: 'CBS', type: 'sel', opts: cbsOpts }, { k: 'clientNo', label: 'شماره کارفرما', type: 'ltr', w: '130px' }, { k: 'planned', label: 'تاریخ برنامه', type: 'jd' }, ...priceCols,
    { k: 'pctManual', label: 'پیشرفت دستی ٪', type: 'num', w: '55px' }, { k: 'docNo', label: 'سند', type: 'ltr', w: '200px' }],
    c.mdr.map(x => ({ ...x, docNo: (docById(x.docId) || {}).docNo || '' })), { blank: () => ({ typ: 'DWG', qty: 1 }) });
  $$('#mdrGrid tbody tr').forEach(tr => { const x = c.mdr.find(y => y.id === tr.dataset.id); const inpDoc = $('input[data-k=docNo]', tr); inpDoc.readOnly = true;
    if (x && !x.docId) { const b = document.createElement('button'); b.className = 'btn sm gold'; b.textContent = 'ایجاد سند'; b.onclick = async () => { await saveMdr(); const y = c.mdr.find(z => z.id === x.id); if (!y.title) return toast('عنوان را وارد کنید', 'err');
      let d; try { d = createDoc({ prj: c.prj, typ: y.typ || 'DWG', disc: y.disc, date: todayIso(), title: y.title, party: ctrName(c), status: 'Draft', clientNo: y.clientNo || '', links: { contractId: c.id, mdrId: y.id } }); } catch (e) { return toast(e.message, 'err'); } d.shared = true; y.docId = d.id; await saveCtr(c, 'ایجاد سند MDR'); toast('سند ایجاد شد: ' + d.docNo, 'ok'); route(); openDoc(d.id); };
      inpDoc.parentElement.appendChild(b); } });
  $$('[data-doc]', body).forEach(tr => tr.onclick = () => openDoc(tr.dataset.doc));
  const saveMdr = async () => { const old = Object.fromEntries(c.mdr.map(x => [x.id, x]));
    c.mdr = g.read().filter(x => x.title || x.code).map(x => { const o = old[x.id] || {}; const n = { ...o, id: x.id, code: x.code, title: x.title, typ: x.typ, disc: x.disc, cbs: x.cbs, clientNo: x.clientNo, planned: x.planned, pctManual: x.pctManual === '' ? '' : +parseNum(x.pctManual), docId: o.docId || '' };
      for (const k of ['weight', 'hours', 'qty', 'rate']) if (k in x) n[k] = x[k] === '' ? '' : (k === 'rate' ? parseMoney(x[k]) : +parseNum(x[k]) || 0); if ('role' in x) n.role = x.role; return n; });
    await saveCtr(c, 'به‌روزرسانی MDR'); };
  $('#mdrSave').onclick = async () => { await saveMdr(); toast('ذخیره شد', 'ok'); route(); };
  $('#dSet').onclick = () => designSettings(c);
  $('#goIpc').onclick = () => go(`ctr/${c.id}/ipc`);
  $('#mdrTpl').onclick = () => mdrTemplate(c).catch(e => toast(e.message, 'err'));
  $('#mdrExp').onclick = () => mdrExport(c).catch(e => toast(e.message, 'err'));
  $('#mdrImpB').onclick = () => $('#mdrImp').click();
  $('#mdrBulk').onclick = async () => { const rows = c.mdr.filter(x => !x.docId && x.title); if (!rows.length) return toast('ردیف بدون سند وجود ندارد', 'err'); if (!confirm(rows.length + ' سند DCC ایجاد شود؟')) return;
    let n = 0; for (const y of rows) { try { const d = createDoc({ prj: c.prj, typ: y.typ || 'DWG', disc: y.disc, date: todayIso(), title: y.title, party: ctrName(c), status: 'Draft', clientNo: y.clientNo || '', links: { contractId: c.id, mdrId: y.id } }); d.shared = true; y.docId = d.id; n++; } catch (e) { toast(y.title + ': ' + e.message, 'err'); } }
    await saveCtr(c, 'ایجاد اسناد MDR'); toast(n + ' سند ایجاد شد', 'ok'); route(); };
  $('#mdrImp').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) mdrImport(c, f).catch(err => toast('خطا در خواندن اکسل: ' + err.message, 'err')); };
}

/* ---------------------------------------------------------------- design settings */
function designSettings(c) {
  const D = c.design;
  const m = openModal(`${modalHead('مدل قیمت، نرخ‌ها، CBS و قواعد پیشرفت', esc(c.no))}<div class="modal-body">
    <div class="grid">${fld('مدل قیمت قرارداد', sel('dsPr', Object.entries(PRICING), D.pricing), 'span2')}${fld('مبلغ کل / سقف قرارداد (' + unit() + ')', moneyInp('dsAmt', c.commercial.amount))}${fld('کسر حسن انجام کار (٪)', numInp('dsRet', D.retentionPct || 0))}</div>
    <div class="infobox mt">مقطوع: ارزش هر مدرک = وزن٪ × مبلغ کل · پر داکیومنت: تعداد/برگ × فی · شناور: مانند پر داکیومنت با سقف مبلغ (مدارک جدید از «درخواست تهیه سند» اضافه می‌شوند) · ساعتی: کارکرد = نفر-ساعت ثبت‌شده × نرخ تخصص</div>
    <div class="sec-title">قواعد پیشرفت بر اساس وضعیت سند (درصد تجمعی مبلغ هر مدرک)</div>
    <table class="tbl mini">${DESIGN_STEPS.map(([k, fa]) => `<tr><td>${esc(fa)}</td><td style="width:120px">${numInp('dsS_' + k, ((D.steps || []).find(s => s.k === k) || {}).pct ?? 0, 'style="width:70px"')} ٪</td></tr>`).join('')}</table>
    <div class="sub">مرحله‌ای که صفر باشد در نظر گرفته نمی‌شود. «پیشرفت دستی» در هر ردیف MDR بر این قواعد مقدم است.</div>
    <div class="two"><div><div class="sec-title">نرخ هر نوع مدرک (پر داکیومنت / شناور)</div><div id="dsRates"></div></div><div><div class="sec-title">نرخ نفر-ساعت تخصص‌ها (ساعتی)</div><div id="dsRoles"></div></div></div>
    <div class="sec-title">ساختار شکست هزینه (CBS)</div><div id="dsCbs"></div></div>
  <div class="modal-foot"><button class="btn primary" id="dsSave">ذخیره</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'xl' });
  const gR = gridEditor($('#dsRates', m), [{ k: 'typ', label: 'نوع مدرک', type: 'sel', opts: ENG_TYPES().map(x => [x.code, x.code + ' – ' + x.nameFa]) }, { k: 'unit', label: 'واحد', w: '70px' }, { k: 'price', label: 'فی (' + unit() + ')', type: 'num', w: '120px' }], (D.rates || []).map(r => ({ ...r, price: fmtMoney(r.price) })), { blank: () => ({ typ: 'DWG', unit: 'برگ' }) });
  const gP = gridEditor($('#dsRoles', m), [{ k: 'role', label: 'تخصص / سمت' }, { k: 'rate', label: 'نرخ ساعتی', type: 'num', w: '120px' }], (D.roles || []).map(r => ({ ...r, rate: fmtMoney(r.rate) })));
  const gC = gridEditor($('#dsCbs', m), [{ k: 'code', label: 'کد CBS', type: 'ltr', w: '90px' }, { k: 'title', label: 'شرح' }, { k: 'pct', label: '٪ مبلغ', type: 'num', w: '60px' }, { k: 'budget', label: 'یا بودجه', type: 'num', w: '140px' }], (D.cbs || []).map(r => ({ ...r, budget: r.budget ? fmtMoney(r.budget) : '' })));
  $('#dsSave', m).onclick = async () => {
    D.pricing = vOf('dsPr', m); c.commercial.amount = mOf('dsAmt', m); D.retentionPct = +parseNum(vOf('dsRet', m)) || 0;
    D.steps = DESIGN_STEPS.map(([k]) => ({ k, pct: +parseNum(vOf('dsS_' + k, m)) || 0 }));
    D.rates = gR.read().filter(r => r.typ).map(r => ({ id: r.id, typ: r.typ, unit: r.unit, price: parseMoney(r.price) }));
    D.roles = gP.read().filter(r => r.role).map(r => ({ id: r.id, role: r.role, rate: parseMoney(r.rate) }));
    D.cbs = gC.read().filter(r => r.code).map(r => ({ id: r.id, code: r.code, title: r.title, pct: +parseNum(r.pct) || 0, budget: parseMoney(r.budget) }));
    await saveCtr(c, 'تنظیمات مدل قیمت و پیشرفت'); toast('ذخیره شد', 'ok'); closeModal(); route();
  };
}

/* ---------------------------------------------------------------- CBS */
function wsCbs(body, c) {
  const rows = c.mdr || [], D = c.design; D.cbs = D.cbs || [];
  const billedBy = {}; const last = lastIpc(c); if (last) (last.lines || []).forEach(l => { billedBy[l.cbs || ''] = (billedBy[l.cbs || ''] || 0) + (+l.cum || 0); });
  const data = [...D.cbs.map(x => x.code), ...(rows.some(x => !x.cbs) ? [''] : []), ...rows.map(x => x.cbs).filter(k => k && !cbsItem(c, k))].filter((k, i, a) => a.indexOf(k) === i).map(code => { const it = cbsItem(c, code); const rs = rows.filter(x => (x.cbs || '') === code);
    const value = sum(rs, x => mdrValue(c, x)), earned = sum(rs, x => mdrEarned(c, x)), budget = cbsBudget(c, it) || value; return { code, it, title: it ? it.title : (code ? '(تعریف‌نشده)' : 'بدون CBS'), budget, value, earned, billed: billedBy[code] || 0, n: rs.length, pct: value ? earned / value * 100 : 0 }; });
  const tot = k => sum(data, x => x[k]), totB = sum(D.cbs, it => cbsBudget(c, it));
  body.innerHTML = `<div class="infobox">هر مدرک MDR به یک ردیف CBS متصل است. ${pricingOf(c) === 'lump' ? 'در مدل مقطوع، بودجه هر CBS بین مدارک آن به نسبت «وزن» تقسیم و با پیشرفت هر مدرک در صورت وضعیت منظور می‌شود.' : 'بودجه CBS سقف کنترلی است؛ ارزش مدارک از فی/ساعت محاسبه می‌شود.'} مجموع بودجه‌ها: <b class="ltr">${fmtMoney(totB)}</b> از مبلغ قرارداد <b class="ltr">${fmtMoney(c.commercial.amount)}</b>${totB && Math.abs(totB - (+c.commercial.amount || 0)) > 1 ? ' ⚠ برابر نیست' : ''}</div>
  <div class="card"><h3>ساختار شکست هزینه (CBS)</h3><div id="cbsGrid"></div><div class="row mt"><button class="btn primary" id="cbsSave">ذخیره CBS</button><button class="btn" id="cbsXl">📊 خروجی اکسل CBS</button><button class="btn" id="cbsEq">تقسیم مساوی مبلغ قرارداد بین CBSها</button></div></div>
  <div class="card"><h3>کنترل هزینه و پیشرفت به تفکیک CBS</h3><table class="tbl"><thead><tr><th>کد CBS</th><th>شرح</th><th>مدارک</th><th>بودجه</th><th>ارزش مدارک</th><th>کارکرد</th><th>٪</th><th>تجمعی صورت وضعیت</th><th>باقی‌مانده</th><th></th></tr></thead><tbody>
  ${data.map(x => `<tr class="${!x.code ? 'od' : ''}"><td class="ltr mono">${esc(x.code || '—')}</td><td>${esc(x.title)}</td><td class="c">${x.n}</td><td class="num">${fmtMoney(x.budget)}</td><td class="num">${fmtMoney(x.value)}</td><td class="num">${fmtMoney(x.earned)}</td><td style="min-width:80px"><div class="bar"><div style="width:${Math.min(100, x.pct)}%"></div></div><span class="sub">${x.pct.toFixed(1)}٪</span></td><td class="num">${fmtMoney(x.billed)}</td><td class="num">${fmtMoney(x.budget - x.earned)}</td>
    <td class="keep">${x.n ? `<button class="btn sm" data-show="${esc(x.code)}">مدارک</button>` : ''}</td></tr>`).join('')}
  <tr class="tot"><td colspan="2">جمع</td><td class="c">${tot('n')}</td><td class="num">${fmtMoney(tot('budget'))}</td><td class="num">${fmtMoney(tot('value'))}</td><td class="num">${fmtMoney(tot('earned'))}</td><td class="c">${tot('value') ? (tot('earned') / tot('value') * 100).toFixed(1) : 0}٪</td><td class="num">${fmtMoney(tot('billed'))}</td><td class="num">${fmtMoney(tot('budget') - tot('earned'))}</td><td></td></tr></tbody></table></div>
  ${rows.some(x => !x.cbs) ? `<div class="card"><h3>مدارک بدون CBS <span class="hint">برای ورود به صورت وضعیت مقطوع باید CBS داشته باشند</span></h3><div class="row">${sel('cbsTo', D.cbs.map(x => [x.code, x.code + ' – ' + x.title]))}<button class="btn gold" id="cbsAssign">تخصیص همه به این CBS</button></div>
    <table class="tbl mini mt">${rows.filter(x => !x.cbs).map(x => `<tr><td class="ltr">${esc(x.code || '')}</td><td>${esc(x.title)}</td><td>${sel('', [['', '—'], ...D.cbs.map(y => [y.code, y.code])], '', `data-one="${x.id}"`)}</td></tr>`).join('')}</table></div>` : ''}`;
  const g = gridEditor($('#cbsGrid'), [{ k: 'code', label: 'کد CBS', type: 'ltr', w: '100px' }, { k: 'title', label: 'شرح' }, { k: 'pct', label: '٪ از مبلغ قرارداد', type: 'num', w: '80px' }, { k: 'budget', label: 'یا بودجه (ریال)', type: 'num', w: '150px' }], D.cbs.map(x => ({ ...x, budget: x.budget ? fmtMoney(x.budget) : '' })), { addLabel: '＋ ردیف CBS' });
  const save = async (what) => { const rd = g.read().filter(x => x.code); const ren = {}; rd.forEach(x => { const o = D.cbs.find(y => y.id === x.id); if (o && o.code !== x.code) ren[o.code] = x.code; });
    D.cbs = rd.map(x => ({ id: x.id, code: x.code, title: x.title, pct: +parseNum(x.pct) || 0, budget: parseMoney(x.budget) })); c.mdr.forEach(x => { if (ren[x.cbs]) x.cbs = ren[x.cbs]; }); await saveCtr(c, what || 'CBS'); };
  $('#cbsSave').onclick = async () => { await save(); toast('ذخیره شد', 'ok'); route(); };
  $('#cbsEq').onclick = async () => { await save(); if (!D.cbs.length) return toast('ابتدا ردیف‌های CBS را تعریف کنید', 'err'); const p = Math.round(10000 / D.cbs.length) / 100; D.cbs.forEach(x => { x.pct = p; x.budget = 0; }); await saveCtr(c, 'تقسیم مساوی CBS'); route(); };
  $('#cbsXl').onclick = () => cbsExport(c, data).catch(e => toast(e.message, 'err'));
  if ($('#cbsAssign')) $('#cbsAssign').onclick = async () => { const k = vOf('cbsTo'); if (!k) return; rows.filter(x => !x.cbs).forEach(x => x.cbs = k); await saveCtr(c, 'تخصیص CBS'); route(); };
  $$('[data-one]', body).forEach(s2 => s2.onchange = async () => { const x = c.mdr.find(y => y.id === s2.dataset.one); x.cbs = s2.value; await saveCtr(c, 'تخصیص CBS'); route(); });
  $$('[data-show]', body).forEach(b2 => b2.onclick = () => { const k = b2.dataset.show; openModal(`${modalHead('مدارک CBS ' + esc(k || '—'))}<div class="modal-body"><table class="tbl mini"><tr><th>کد</th><th>عنوان</th><th>وزن</th><th>پیشرفت</th><th>ارزش</th><th>کارکرد</th></tr>${rows.filter(x => (x.cbs || '') === k).map(x => `<tr><td class="ltr">${esc(x.code || '')}</td><td>${esc(x.title)}</td><td>${x.weight || 1}</td><td>${mdrProgress(c, x).pct}٪</td><td class="num">${fmtMoney(mdrValue(c, x))}</td><td class="num">${fmtMoney(mdrEarned(c, x))}</td></tr>`).join('')}</table></div><div class="modal-foot"><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' }); });
}

/* ---------------------------------------------------------------- timesheet (hourly) */
function wsHours(body, c) {
  const H = (c.hours || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const byRole = {}; H.forEach(h => { byRole[h.role || '—'] = (byRole[h.role || '—'] || 0) + (+h.hrs || 0); });
  body.innerHTML = `<div class="tiles">${Object.entries(byRole).map(([r, n]) => `<div class="tile"><div class="v">${n}</div><div class="l">ساعت – ${esc(r)} · ${fmtMoney(n * roleRate(c, r))}</div></div>`).join('') || '<div class="tile"><div class="v">0</div><div class="l">ساعت ثبت‌شده</div></div>'}</div>
  <div class="card"><h3>کارکرد نفر-ساعت (تایم‌شیت) <span class="hint">ردیف‌های صورت‌وضعیت‌شده قفل هستند</span></h3><div id="hGrid"></div><div class="row mt"><button class="btn primary" id="hSave">ذخیره</button></div></div>`;
  const locked = new Set(H.filter(h => h.ipcId && ((c.ipcs || []).find(p => p.id === h.ipcId) || {}).status !== 'rejected').map(h => h.id));
  const g = gridEditor($('#hGrid'), [{ k: 'date', label: 'تاریخ', type: 'jd' }, { k: 'person', label: 'نام' }, { k: 'role', label: 'تخصص', type: 'sel', opts: [['', '—'], ...(c.design.roles || []).map(r => [r.role, r.role])] },
    { k: 'mdrId', label: 'مدرک MDR', type: 'sel', opts: [['', '— عمومی —'], ...(c.mdr || []).map(x => [x.id, (x.code ? x.code + ' – ' : '') + x.title])] }, { k: 'hrs', label: 'ساعت', type: 'num', w: '60px' }, { k: 'desc', label: 'شرح کار' }], H, { minRows: 3, blank: () => ({ date: todayIso() }) });
  $$('#hGrid tbody tr').forEach(tr => { if (locked.has(tr.dataset.id)) { $$('input,select,button', tr).forEach(i => i.disabled = true); tr.title = 'در صورت وضعیت آمده است'; } });
  $('#hSave').onclick = async () => { const old = Object.fromEntries((c.hours || []).map(h => [h.id, h]));
    const rows = g.read().filter(h => +parseNum(h.hrs) > 0).map(h => locked.has(h.id) ? old[h.id] : { ...(old[h.id] || {}), ...h, hrs: +parseNum(h.hrs) || 0 });
    locked.forEach(id => { if (!rows.some(r => r.id === id) && old[id]) rows.push(old[id]); });
    c.hours = rows; await saveCtr(c, 'تایم‌شیت'); toast('ذخیره شد', 'ok'); route(); };
}

/* ---------------------------------------------------------------- interim progress statements (IPC) */
const lastIpc = (c, before) => (c.ipcs || []).filter(p => p.status !== 'rejected' && p.status !== 'draft' && (!before || p.seq < before.seq)).sort((a, b) => b.seq - a.seq)[0];
function ipcSource(c, ipc) {
  const prev = lastIpc(c, ipc), prevBy = {}; if (prev) (prev.lines || []).forEach(l => { prevBy[l.key] = l; });
  const lines = [], pr = pricingOf(c);
  if (isDesign(c) && pr === 'hourly') {
    (c.hours || []).filter(h => (!h.ipcId || h.ipcId === ipc.id || ((c.ipcs || []).find(p => p.id === h.ipcId) || {}).status === 'rejected') && (!ipc.to || h.date <= ipc.to)).forEach(h => {
      const x = (c.mdr || []).find(y => y.id === h.mdrId) || {}; const rate = roleRate(c, h.role);
      lines.push({ key: 'h:' + h.id, hid: h.id, code: x.code || '', title: `${jStr(h.date)} – ${h.person || ''} (${h.role || '—'})${x.title ? ' – ' + x.title : ''}${h.desc ? ' – ' + h.desc : ''}`, cbs: x.cbs || '', unit: 'ساعت', qty: +h.hrs || 0, rate, value: Math.round((+h.hrs || 0) * rate), pct: 100, prevPct: 0 });
    });
  } else if (isDesign(c)) {
    (c.mdr || []).forEach(x => { const p = mdrProgress(c, x), v = mdrValue(c, x), pv = prevBy['m:' + x.id];
      lines.push({ key: 'm:' + x.id, code: x.code || '', title: x.title, cbs: x.cbs || '', docNo: p.d ? p.d.docNo : '', step: p.step, unit: pr === 'lump' ? '٪ وزن' : (c.design.rates.find(r => r.typ === x.typ) || {}).unit || 'مدرک', qty: pr === 'lump' ? +x.weight || 0 : +x.qty || 1, rate: pr === 'lump' ? (+c.commercial.amount || 0) / 100 : (+x.rate || typeRate(c, x.typ)), value: v, pct: p.pct, prevPct: pv ? pv.pct : 0 }); });
  } else {
    (c.milestones || []).forEach(x => { const v = +x.amount || Math.round((+c.commercial.amount || 0) * (+x.pct || 0) / 100), pv = prevBy['s:' + x.id], cur = (ipc.lines || []).find(l => l.key === 's:' + x.id);
      lines.push({ key: 's:' + x.id, code: '', title: x.title, cbs: '', unit: 'مرحله', qty: 1, rate: v, value: v, pct: cur ? cur.pct : (pv ? pv.pct : 0), prevPct: pv ? pv.pct : 0, manual: true }); });
  }
  (ipc.extra || []).forEach((e, i) => lines.push({ key: 'x:' + (e.id || i), code: '', title: e.desc, cbs: e.cbs || '', unit: 'مقطوع', qty: 1, rate: +e.amount || 0, value: +e.amount || 0, pct: 100, prevPct: 0, extra: true }));
  lines.forEach(l => { const pv = prevBy[l.key]; l.cum = Math.round(l.value * l.pct / 100); l.prev = pv && !l.hid && !l.extra ? pv.cum : 0; l.cur = l.cum - l.prev; });
  return lines;
}
function ipcTotals(c, ipc) {
  const L = ipc.lines || [], cum = sum(L, l => l.cum), prev = sum(L, l => l.prev), cur = cum - prev;
  const D = ipc.ded || {}, adv = +D.adv || 0, ret = Math.round(cur * (+D.retPct || 0) / 100), other = +D.other || 0, vat = Math.round(cur * (+ipc.vatRate || 0) / 100);
  return { cum, prev, cur, adv, ret, other, vat, net: cur + vat - adv - ret - other };
}
function wsIpc(body, c) {
  const list = (c.ipcs || []).slice().sort((a, b) => b.seq - a.seq);
  body.innerHTML = `<div class="toolbar"><button class="btn primary" id="ipNew">＋ صورت وضعیت موقت جدید</button>${isDesign(c) ? `<button class="btn" id="ipMdr">🗂 MDR</button>` : ''}
    <span class="sub">${isDesign(c) ? (pricingOf(c) === 'hourly' ? 'بر اساس نفر-ساعت ثبت‌شده در تایم‌شیت' : 'مبلغ هر ردیف = ارزش مدرک × درصد پیشرفت بر اساس وضعیت سند؛ مبلغ این دوره = تجمعی − قبلی') : 'بر اساس درصد پیشرفت مراحل (Milestones) — در «مالی › مراحل پرداخت» تعریف کنید'}</span></div>
  ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>ردیف</th><th>تاریخ</th><th>تا تاریخ</th><th>تجمعی</th><th>این دوره</th><th>خالص قابل پرداخت</th><th>فاکتور</th><th>وضعیت</th></tr></thead><tbody>
  ${list.map(p => { const T = ipcTotals(c, p), v = invById(p.invId); return `<tr data-id="${p.id}"><td class="ltr mono">${esc(p.serial || '—')}</td><td class="c">${p.seq}</td><td class="ltr">${jStr(p.date)}</td><td class="ltr">${jStr(p.to)}</td><td class="num">${fmtMoney(T.cum)}</td><td class="num"><b>${fmtMoney(T.cur)}</b></td><td class="num">${fmtMoney(T.net)}</td>
    <td class="ltr">${v ? esc(v.no) : ''}</td><td class="keep">${badge(...IPC_STATUS[p.status])}${p.cust ? ' ' + badge('👤 ' + (p.cust.agree ? 'تأیید' : 'اعتراض'), p.cust.agree ? 'done' : 'bad') : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">صورت وضعیتی صادر نشده است.</div>'}`;
  $('#ipNew').onclick = () => { if ((c.ipcs || []).some(p => p.status === 'draft')) return toast('یک صورت وضعیت پیش‌نویس باز است؛ ابتدا آن را تکمیل کنید', 'err'); openIpc(c, null); };
  if ($('#ipMdr')) $('#ipMdr').onclick = () => go(`ctr/${c.id}/mdr`);
  $$('tbody tr', body).forEach(tr => tr.onclick = () => openIpc(c, tr.dataset.id));
}
function openIpc(c, id) {
  const isNew = !id, src = isNew ? null : c.ipcs.find(p => p.id === id); if (!isNew && !src) return;
  const seq = isNew ? (Math.max(0, ...(c.ipcs || []).map(p => p.seq)) + 1) : src.seq;
  const prevI = lastIpc(c, { seq });
  const ipc = isNew ? { id: uid(), seq, date: todayIso(), from: prevI ? addDays(prevI.to, 1) : (c.info.startDate || ''), to: todayIso(), lines: [], extra: [], ded: { adv: 0, retPct: c.design ? +c.design.retentionPct || 0 : 0, other: 0, otherLabel: '' }, vatRate: vatOf(c), status: 'draft', note: '', created: nowIso() } : clone(src);
  const draft = ipc.status === 'draft';
  if (draft) { ipc.lines = ipcSource(c, ipc); if (isNew) { const a = advanceStatus(c); ipc.ded.adv = Math.max(0, Math.min(a.remaining, Math.round(ipcTotals(c, ipc).cur * (+c.commercial.advancePct || 0) / 100))); } }
  const T0 = ipcTotals(c, ipc);
  const m = openModal(`${modalHead(`صورت وضعیت موقت شماره ${ipc.seq} ${ipc.serial ? `<span class="ltr mono sub">${esc(ipc.serial)}</span>` : ''}`, `${esc(c.no)} · ${esc(c.title)}`, badge(...IPC_STATUS[ipc.status]))}
  <div class="modal-body">
    ${ipc.cust ? `<div class="${ipc.cust.agree ? 'infobox' : 'warnbox'}">👤 ${ipc.cust.agree ? 'تأیید' : 'اعتراض / رد'} مشتری: ${esc(ipc.cust.name)} · ${stamp(ipc.cust.at)}${ipc.cust.comment ? ' — ' + esc(ipc.cust.comment) : ''}</div>` : ''}
    <div class="grid">${fld('تاریخ صورت وضعیت', jdInp('ipDate', ipc.date, draft ? '' : 'disabled'))}${fld('از تاریخ', jdInp('ipFrom', ipc.from, draft ? '' : 'disabled'))}${fld('تا تاریخ (کارکرد تا)', jdInp('ipTo', ipc.to, draft ? '' : 'disabled'))}${fld('نرخ مالیات بر ارزش افزوده ٪', numInp('ipVat', ipc.vatRate, draft ? '' : 'disabled'))}</div>
    ${draft && isDesign(c) && !sum(ipc.lines, l => l.value) ? `<div class="warnbox mt">ارزش مدارک صفر است. ${pricingOf(c) === 'lump' ? 'در زبانه CBS برای هر ردیف بودجه یا درصد تعریف و مدارک را به CBS متصل کنید.' : 'در MDR فی هر مدرک یا در «مدل قیمت» نرخ هر نوع مدرک را وارد کنید.'} <a href="#ctr/${c.id}/cbs">CBS ›</a></div>` : ''}
    <div class="tbl-wrap mt" style="max-height:48vh"><table class="tbl mini" id="ipTbl"><thead><tr><th>#</th><th>کد</th><th>شرح</th><th>CBS</th><th>واحد</th><th>مقدار</th><th>فی / پایه</th><th>ارزش</th><th>٪ قبلی</th><th>٪ تجمعی</th><th>مبلغ تجمعی</th><th>قبلی</th><th>این دوره</th></tr></thead><tbody>
    ${ipc.lines.map((l, i) => `<tr data-k="${esc(l.key)}"><td class="c">${i + 1}</td><td class="ltr">${esc(l.code)}</td><td>${esc(l.title)}${l.docNo ? `<div class="sub ltr" style="text-align:right">${esc(l.docNo)}${l.step ? ' · ' + esc(stepFa(l.step)) : ''}</div>` : ''}</td><td class="ltr">${esc(l.cbs)}</td><td>${esc(l.unit)}</td><td class="c ltr">${l.qty}</td><td class="num">${fmtMoney(l.rate)}</td><td class="num">${fmtMoney(l.value)}</td>
      <td class="c">${l.prevPct}٪</td><td class="c">${l.manual && draft ? `<input type="text" class="ltr" data-pct value="${l.pct}" style="width:55px">` : l.pct + '٪'}</td><td class="num">${fmtMoney(l.cum)}</td><td class="num">${fmtMoney(l.prev)}</td><td class="num"><b>${fmtMoney(l.cur)}</b></td></tr>`).join('') || '<tr><td colspan="13" class="sub c">ردیفی نیست — MDR / مراحل پرداخت / تایم‌شیت را تکمیل کنید.</td></tr>'}</tbody></table></div>
    ${draft ? `<details class="mt"><summary>＋ ردیف‌های اضافه (کار اضافه / تعدیل)</summary><div id="ipExtra"></div></details>` : ''}
    <div class="two mt"><div class="card"><h3>کسورات</h3><div class="grid">
      ${fld('استهلاک پیش‌پرداخت (' + unit() + ')', moneyInp('ipAdv', ipc.ded.adv, draft ? '' : 'disabled'), 'span2')}${fld('کسر حسن انجام کار ٪', numInp('ipRet', ipc.ded.retPct, draft ? '' : 'disabled'))}
      ${fld('سایر کسورات – شرح', inp('ipOL', ipc.ded.otherLabel, draft ? '' : 'disabled'), 'span2')}${fld('مبلغ', moneyInp('ipO', ipc.ded.other, draft ? '' : 'disabled'))}</div></div>
      <div class="card"><h3>جمع</h3><table class="kvt" id="ipTot"></table></div></div>
    ${fld('توضیحات', txt('ipNote', ipc.note, 2, draft ? '' : 'disabled'), 'full')}
  </div>
  <div class="modal-foot">${draft ? '<button class="btn primary" id="ipSave">ذخیره پیش‌نویس</button><button class="btn gold" id="ipSub">📨 ارسال برای تأیید مشتری</button>' : ''}
    <button class="btn" id="ipXl">📊 اکسل</button><button class="btn" id="ipPr">🖨 چاپ</button>
    ${['submitted', 'approved'].includes(ipc.status) && !ipc.invId ? '<button class="btn gold" id="ipInv">🧾 صدور فاکتور</button>' : ''}${ipc.invId ? '<button class="btn" id="ipInvO">🧾 فاکتور</button>' : ''}
    ${ipc.status === 'submitted' ? '<button class="btn" id="ipRec">✍ ثبت نظر مشتری (دستی)</button>' : ''}${['submitted', 'rejected'].includes(ipc.status) ? '<button class="btn" id="ipBack">↺ برگشت به پیش‌نویس</button>' : ''}
    ${draft && !isNew ? '<button class="btn danger" id="ipDel">حذف</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'xl' });
  let gX = null; if (draft) gX = gridEditor($('#ipExtra', m), [{ k: 'desc', label: 'شرح' }, { k: 'cbs', label: 'CBS', type: 'ltr', w: '70px' }, { k: 'amount', label: 'مبلغ (' + unit() + ')', type: 'num', w: '140px' }], (ipc.extra || []).map(e => ({ ...e, amount: fmtMoney(e.amount) })));
  const drawTot = () => { const T = ipcTotals(c, ipc);
    $('#ipTot', m).innerHTML = `<tr><td>کارکرد تجمعی تا این صورت وضعیت</td><td class="num">${fmtMoney(T.cum)}</td></tr><tr><td>کسر می‌شود: جمع صورت وضعیت‌های قبلی</td><td class="num">${fmtMoney(T.prev)}</td></tr><tr><td><b>کارکرد این دوره</b></td><td class="num"><b>${fmtMoney(T.cur)}</b></td></tr>
      <tr><td>مالیات بر ارزش افزوده (${ipc.vatRate}٪)</td><td class="num">${fmtMoney(T.vat)}</td></tr><tr><td>استهلاک پیش‌پرداخت</td><td class="num">(${fmtMoney(T.adv)})</td></tr><tr><td>حسن انجام کار (${ipc.ded.retPct || 0}٪)</td><td class="num">(${fmtMoney(T.ret)})</td></tr>
      ${T.other ? `<tr><td>${esc(ipc.ded.otherLabel || 'سایر کسورات')}</td><td class="num">(${fmtMoney(T.other)})</td></tr>` : ''}<tr class="tot"><td>خالص قابل پرداخت</td><td class="num">${fmtMoney(T.net)} ${unit()}</td></tr>`; };
  const collect = () => {
    if (!draft) return true; const dd = ['ipDate', 'ipFrom', 'ipTo'].map(k => jOf(k, m)); if (dd.includes(null)) { toast('تاریخ نامعتبر', 'err'); return false; }
    Object.assign(ipc, { date: dd[0] || todayIso(), from: dd[1], to: dd[2] || todayIso(), vatRate: +parseNum(vOf('ipVat', m)) || 0, note: vOf('ipNote', m) });
    ipc.ded = { adv: mOf('ipAdv', m), retPct: +parseNum(vOf('ipRet', m)) || 0, otherLabel: vOf('ipOL', m), other: mOf('ipO', m) };
    $$('#ipTbl [data-pct]', m).forEach(i => { const l = ipc.lines.find(y => y.key === i.closest('tr').dataset.k); if (l) l.pct = Math.max(0, Math.min(100, +parseNum(i.value) || 0)); });
    if (gX) ipc.extra = gX.read().filter(e => e.desc).map(e => ({ id: e.id, desc: e.desc, cbs: e.cbs, amount: parseMoney(e.amount) }));
    ipc.lines = ipcSource(c, ipc); return true;
  };
  drawTot();
  if (draft) $$('#ipAdv,#ipRet,#ipO,#ipVat,[data-pct]', m).forEach(i => i.addEventListener('change', () => { if (collect()) { drawTot(); $$('#ipTbl tbody tr', m).forEach(tr => { const l = ipc.lines.find(y => y.key === tr.dataset.k); if (l) { const td = tr.children; td[10].textContent = fmtMoney(l.cum); td[11].textContent = fmtMoney(l.prev); td[12].innerHTML = `<b>${fmtMoney(l.cur)}</b>`; } }); } }));
  const store = async (what) => {
    if (!ipc.docId) { const d = createDoc({ prj: c.prj, typ: 'IPC', date: ipc.date, title: `صورت وضعیت موقت شماره ${ipc.seq} – قرارداد ${c.no}`, party: ctrName(c), status: 'Draft', disc: 'F', links: { contractId: c.id, formKind: 'IPC', formTab: 'ipc', formId: ipc.id } }); ipc.docId = d.id; ipc.serial = d.docNo; }
    const i = c.ipcs.findIndex(p => p.id === ipc.id); if (i >= 0) c.ipcs[i] = ipc; else c.ipcs.push(ipc);
    (c.hours || []).forEach(h => { if (h.ipcId === ipc.id && !ipc.lines.some(l => l.hid === h.id)) delete h.ipcId; });
    if (ipc.status !== 'draft') ipc.lines.forEach(l => { if (l.hid) { const h = c.hours.find(y => y.id === l.hid); if (h) h.ipcId = ipc.id; } });
    await saveCtr(c, what + ' ' + ipc.serial);
  };
  if ($('#ipSave', m)) $('#ipSave', m).onclick = async () => { if (!collect()) return; await store('ذخیره صورت وضعیت'); toast('ذخیره شد', 'ok'); closeModal(); route(); openIpc(c, ipc.id); };
  if ($('#ipSub', m)) $('#ipSub', m).onclick = async () => { if (!collect()) return; if (!ipc.lines.length) return toast('صورت وضعیت ردیفی ندارد', 'err');
    ipc.status = 'submitted'; ipc.submitted = nowIso(); delete ipc.cust; await store('ارسال صورت وضعیت'); const d = docById(ipc.docId); if (d) { d.status = 'Issued'; d.shared = true; await persist(); }
    notifyCustomer(c, 'fin', `صورت وضعیت شماره ${ipc.seq} قرارداد ${c.no}`, `صورت وضعیت موقت شماره ${ipc.seq} (${ipc.serial}) به مبلغ خالص ${fmtMoney(ipcTotals(c, ipc).net)} ${unit()} برای بررسی و تأیید شما در پورتال قرار گرفت.`);
    toast('ارسال شد', 'ok'); closeModal(); route(); };
  $('#ipXl', m).onclick = () => { if (draft && !collect()) return; ipcExcel(c, ipc).catch(e => toast(e.message, 'err')); };
  $('#ipPr', m).onclick = () => { if (draft && !collect()) return; printIpc(c, ipc); };
  if ($('#ipInv', m)) $('#ipInv', m).onclick = () => { const T = ipcTotals(c, ipc); closeModal();
    openInvoice(null, { kind: 'invoice', contractId: c.id, vatRate: ipc.vatRate, due: addWorkdays(todayIso(), +c.commercial.payDays || 10),
      items: [{ desc: `کارکرد صورت وضعیت موقت شماره ${ipc.seq} (${ipc.serial}) – قرارداد ${c.no} – تا ${jStr(ipc.to)}`, unit: 'مقطوع', qty: 1, price: T.cur }],
      deductions: [...(T.adv ? [{ label: 'استهلاک پیش‌پرداخت', kind: 'advance', amount: T.adv }] : []), ...(T.ret ? [{ label: `حسن انجام کار (${ipc.ded.retPct}٪)`, kind: 'withholding', amount: T.ret }] : []), ...(T.other ? [{ label: ipc.ded.otherLabel || 'سایر کسورات', kind: 'other', amount: T.other }] : [])],
      notes: `بر اساس صورت وضعیت موقت ${ipc.serial}`, onCreate: inv => { const p = c.ipcs.find(y => y.id === ipc.id); p.invId = inv.id; p.status = 'invoiced'; } }); };
  if ($('#ipInvO', m)) $('#ipInvO', m).onclick = () => { closeModal(); openInvoice(ipc.invId); };
  if ($('#ipRec', m)) $('#ipRec', m).onclick = async () => { const ok = confirm('تأیید مشتری ثبت شود؟ (انصراف = ثبت اعتراض)'); const cm = prompt('توضیح / شماره نامه مشتری:', '') || '';
    const p = c.ipcs.find(y => y.id === ipc.id); p.cust = { agree: ok, name: 'ثبت توسط ' + (serverCfg.user ? serverCfg.user.name : ''), comment: cm, at: nowIso() }; p.status = ok ? 'approved' : 'rejected'; await saveCtr(c, 'نظر مشتری روی صورت وضعیت'); closeModal(); route(); };
  if ($('#ipBack', m)) $('#ipBack', m).onclick = async () => { const p = c.ipcs.find(y => y.id === ipc.id); p.status = 'draft'; (c.hours || []).forEach(h => { if (h.ipcId === p.id) delete h.ipcId; }); await saveCtr(c, 'برگشت صورت وضعیت به پیش‌نویس'); closeModal(); openIpc(c, p.id); };
  if ($('#ipDel', m)) $('#ipDel', m).onclick = async () => { if (!confirm('پیش‌نویس حذف شود؟')) return; c.ipcs = c.ipcs.filter(p => p.id !== ipc.id); const d = docById(ipc.docId); if (d) d.status = 'Void'; await saveCtr(c, 'حذف صورت وضعیت'); closeModal(); route(); };
}
function ipcHtml(c, ipc) {
  const T = ipcTotals(c, ipc), cu = custById(c.customerId) || {};
  return `<h1>صورت وضعیت موقت شماره ${ipc.seq}</h1><table class="kv"><tr><td class="k">قرارداد</td><td class="ltr">${esc(c.no)}</td><td class="k">عنوان</td><td>${esc(c.title)}</td></tr>
    <tr><td class="k">کارفرما</td><td>${esc(cu.name || ctrName(c))}</td><td class="k">مدل قیمت</td><td>${isDesign(c) ? esc(PRICING[pricingOf(c)]) : 'مراحل پیشرفت'}</td></tr>
    <tr><td class="k">دوره</td><td>${jStr(ipc.from) || '—'} تا ${jStr(ipc.to)}</td><td class="k">تاریخ</td><td>${jStr(ipc.date)}</td></tr></table>
  <table class="g" style="margin-top:8px"><thead><tr><th>#</th><th>کد</th><th>شرح</th><th>CBS</th><th>واحد</th><th>مقدار</th><th>فی</th><th>ارزش</th><th>٪ قبلی</th><th>٪ تجمعی</th><th>تجمعی</th><th>قبلی</th><th>این دوره</th></tr></thead><tbody>
  ${ipc.lines.map((l, i) => `<tr><td class="c">${i + 1}</td><td class="ltr">${esc(l.code)}</td><td>${esc(l.title)}${l.docNo ? `<br><span class="ltr" style="font-size:8.5pt">${esc(l.docNo)}</span>` : ''}</td><td class="ltr">${esc(l.cbs)}</td><td>${esc(l.unit)}</td><td class="c">${l.qty}</td><td class="num">${fmtMoney(l.rate)}</td><td class="num">${fmtMoney(l.value)}</td><td class="c">${l.prevPct}</td><td class="c">${l.pct}</td><td class="num">${fmtMoney(l.cum)}</td><td class="num">${fmtMoney(l.prev)}</td><td class="num"><b>${fmtMoney(l.cur)}</b></td></tr>`).join('')}
  <tr class="tot"><td colspan="10">جمع</td><td class="num">${fmtMoney(T.cum)}</td><td class="num">${fmtMoney(T.prev)}</td><td class="num">${fmtMoney(T.cur)}</td></tr></tbody></table>
  ${(() => { const by = {}; ipc.lines.forEach(l => { const k = l.cbs || '—'; by[k] = by[k] || { v: 0, cum: 0, prev: 0, cur: 0 }; by[k].v += l.value; by[k].cum += l.cum; by[k].prev += l.prev; by[k].cur += l.cur; }); const ks = Object.keys(by); return ks.length > 1 || (ks[0] && ks[0] !== '—') ? `<h2>خلاصه به تفکیک CBS</h2><table class="g"><tr><th>CBS</th><th>شرح</th><th>ارزش</th><th>تجمعی</th><th>قبلی</th><th>این دوره</th></tr>${ks.map(k => `<tr><td class="ltr">${esc(k)}</td><td>${esc((cbsItem(c, k) || {}).title || '')}</td><td class="num">${fmtMoney(by[k].v)}</td><td class="num">${fmtMoney(by[k].cum)}</td><td class="num">${fmtMoney(by[k].prev)}</td><td class="num">${fmtMoney(by[k].cur)}</td></tr>`).join('')}</table>` : ''; })()}
  <table class="kv" style="margin-top:8px;width:55%;margin-right:auto"><tr><td class="k">کارکرد این دوره</td><td class="num">${fmtMoney(T.cur)}</td></tr><tr><td class="k">مالیات بر ارزش افزوده ${ipc.vatRate}٪</td><td class="num">${fmtMoney(T.vat)}</td></tr>
    <tr><td class="k">استهلاک پیش‌پرداخت</td><td class="num">(${fmtMoney(T.adv)})</td></tr><tr><td class="k">حسن انجام کار ${ipc.ded.retPct || 0}٪</td><td class="num">(${fmtMoney(T.ret)})</td></tr>${T.other ? `<tr><td class="k">${esc(ipc.ded.otherLabel || 'سایر کسورات')}</td><td class="num">(${fmtMoney(T.other)})</td></tr>` : ''}
    <tr class="tot"><td class="k">خالص قابل پرداخت (${unit()})</td><td class="num">${fmtMoney(T.net)}</td></tr><tr><td colspan="2">${esc(rialWords(Math.max(0, T.net)))}</td></tr></table>
  ${ipc.note ? `<div class="box" style="margin-top:6px">${esc(ipc.note)}</div>` : ''}
  <table class="sig"><tr><td>تهیه‌کننده – ${esc(S().company.nameFa)}</td><td>تأیید کارفرما${ipc.cust ? `<br><span class="stamp">${ipc.cust.agree ? 'تأیید آنلاین' : 'اعتراض'}</span> ${esc(ipc.cust.name)} – ${stamp(ipc.cust.at)}${ipc.cust.comment ? '<br>' + esc(ipc.cust.comment) : ''}` : ''}</td></tr></table>`;
}
function printIpc(c, ipc) { printPage('صورت وضعیت موقت ' + ipc.seq, ipcHtml(c, ipc), { code: ipc.serial || '', landscape: true }); }

/* ---------------------------------------------------------------- Excel (ExcelJS, bundled) */
let _xl = null;
function xlLoad() { if (window.ExcelJS) return Promise.resolve(window.ExcelJS); return _xl || (_xl = new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/js/vendor/exceljs.min.js'; s.onload = () => ok(window.ExcelJS); s.onerror = () => { _xl = null; no(new Error('کتابخانه اکسل بارگذاری نشد')); }; document.head.appendChild(s); })); }
async function xlSave(wb, name) { const buf = await wb.xlsx.writeBuffer(); download(name, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); }
const XL = { font: { name: 'Tahoma', size: 10 }, head: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } }, headFont: { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }, tot: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF5' } }, border: { top: { style: 'thin', color: { argb: 'FF999999' } }, left: { style: 'thin', color: { argb: 'FF999999' } }, bottom: { style: 'thin', color: { argb: 'FF999999' } }, right: { style: 'thin', color: { argb: 'FF999999' } } } };
function xlSheet(wb, name) { const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 0 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, paperSize: 9 } }); return ws; }
function xlHeader(ws, row, labels) { const r = ws.getRow(row); labels.forEach((l, i) => { const cell = r.getCell(i + 1); cell.value = l; cell.fill = XL.head; cell.font = XL.headFont; cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; cell.border = XL.border; }); r.height = 30; }
function xlTitle(ws, text, span, sub) { ws.mergeCells(1, 1, 1, span); const c = ws.getCell(1, 1); c.value = text; c.font = { name: 'Tahoma', size: 14, bold: true, color: { argb: 'FF1F4E78' } }; c.alignment = { horizontal: 'center' }; ws.getRow(1).height = 26;
  if (sub) { ws.mergeCells(2, 1, 2, span); const s = ws.getCell(2, 1); s.value = sub; s.font = { name: 'Tahoma', size: 9, color: { argb: 'FF555555' } }; s.alignment = { horizontal: 'center' }; } }
const MDR_COLS = [['code', 'Code / کد', 14], ['title', 'Title / عنوان مدرک', 46], ['typ', 'Doc Type / نوع', 12], ['disc', 'Discipline / دیسیپلین', 12], ['cbs', 'CBS', 10], ['planned', 'Planned Date / تاریخ برنامه (شمسی)', 18], ['qty', 'Qty-Sheets / تعداد برگ', 12], ['rate', 'Unit Rate / فی', 16], ['weight', 'Weight % / وزن', 11], ['hours', 'Est. Hours / ساعت', 11], ['role', 'Role / تخصص', 16], ['remarks', 'Remarks / توضیحات', 30]];
async function mdrTemplate(c) {
  const ExcelJS = await xlLoad(), wb = new ExcelJS.Workbook(); wb.creator = 'TAPIK';
  const ws = xlSheet(wb, 'MDR'); xlTitle(ws, `فهرست مدارک مهندسی (MDR) – ${c.no}`, MDR_COLS.length, 'ردیف ۴ به بعد را پر کنید. کد تکراری = به‌روزرسانی ردیف موجود. تاریخ به شمسی مثل 1405/07/15');
  xlHeader(ws, 3, MDR_COLS.map(x => x[1])); MDR_COLS.forEach((x, i) => ws.getColumn(i + 1).width = x[2]);
  const L = xlSheet(wb, 'Lists'); L.getCell('A1').value = 'Doc Types'; L.getCell('B1').value = 'Disciplines'; L.getCell('C1').value = 'Roles'; L.getCell('D1').value = 'CBS';
  ENG_TYPES().forEach((t, i) => { L.getCell(i + 2, 1).value = t.code; L.getCell(i + 2, 5).value = t.nameFa; }); S().disciplines.forEach((d, i) => { L.getCell(i + 2, 2).value = d.code; L.getCell(i + 2, 6).value = d.fa; });
  (c.design.roles || []).forEach((r, i) => L.getCell(i + 2, 3).value = r.role); (c.design.cbs || []).forEach((r, i) => L.getCell(i + 2, 4).value = r.code);
  const rows = (c.mdr || []).length ? c.mdr : [{ code: 'D-001', title: 'Single Line Diagram (SLD)', typ: 'DWG', disc: 'E', cbs: 'E01', qty: 1 }, { code: 'D-002', title: 'PV Array Layout', typ: 'DWG', disc: 'E', cbs: 'E01', qty: 3 }, { code: 'C-001', title: 'Cable Sizing Calculation', typ: 'CAL', disc: 'E', cbs: 'E02', qty: 1 }];
  rows.forEach((x, i) => { const r = ws.getRow(4 + i); MDR_COLS.forEach(([k], j) => { r.getCell(j + 1).value = k === 'planned' ? jStr(x.planned) : (x[k] ?? ''); }); });
  const nT = ENG_TYPES().length + 1, nD = S().disciplines.length + 1, nR = Math.max(2, (c.design.roles || []).length + 1);
  for (let i = 4; i <= 600; i++) { ws.getCell(i, 3).dataValidation = { type: 'list', allowBlank: true, formulae: [`Lists!$A$2:$A$${nT}`] }; ws.getCell(i, 4).dataValidation = { type: 'list', allowBlank: true, formulae: [`Lists!$B$2:$B$${nD}`] }; ws.getCell(i, 11).dataValidation = { type: 'list', allowBlank: true, formulae: [`Lists!$C$2:$C$${nR}`] }; ws.getRow(i).font = XL.font; }
  await xlSave(wb, `MDR-Template_${c.no}.xlsx`);
}
const MDR_FIELDS = [['code', 'کد / ردیف MDR', /^(code|کد|doc(ument)?\s*code|item|ردیف)\b|^کد /], ['clientNo', 'شماره سند کارفرما', /(client|employer|owner).*(no|number)|شماره.*(کارفرما|سند)|doc(ument)?\s*(no|number)/], ['title', 'عنوان مدرک', /title|عنوان|description|شرح/], ['typ', 'نوع مدرک', /type|نوع/],
  ['disc', 'دیسیپلین', /disc|دیسیپلین|رشته/], ['cbs', 'CBS', /cbs|wbs/], ['planned', 'تاریخ برنامه', /date|تاریخ|plan/], ['qty', 'تعداد / برگ', /qty|sheet|تعداد|برگ/], ['rate', 'فی', /rate|price|فی|قیمت/], ['weight', 'وزن', /weight|وزن/], ['hours', 'ساعت', /hour|ساعت|man.?h/], ['role', 'تخصص', /role|تخصص/], ['remarks', 'توضیحات', /remark|توضیح|note/]];
function readCsv(text) { const rows = []; let row = [], cur = '', q = false; for (let i = 0; i < text.length; i++) { const ch = text[i]; if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (ch !== '\r') cur += ch; } if (cur || row.length) { row.push(cur); rows.push(row); } return rows.map(r => r.map(x => x.trim())); }
async function mdrImport(c, file) {
  let sheets = [];
  if (/\.csv$/i.test(file.name)) sheets = [{ name: 'CSV', rows: readCsv((await file.text()).replace(/^﻿/, '')) }];
  else {
    const ExcelJS = await xlLoad(), wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
    const tx = v => { if (v == null) return ''; if (typeof v === 'object') { if (v.richText) return v.richText.map(t => t.text).join(''); if (v.result != null) return v.result instanceof Date ? v.result.toISOString().slice(0, 10) : String(v.result); if (v.text) return String(v.text); if (v instanceof Date) return v.toISOString().slice(0, 10); } return String(v).trim(); };
    sheets = wb.worksheets.filter(w => w.name !== 'Lists').map(w => { const rows = []; for (let r = 1; r <= Math.min(w.rowCount, 3000); r++) { const a = []; w.getRow(r).eachCell({ includeEmpty: true }, (cl, j) => a[j - 1] = tx(cl.value)); rows.push(Array.from(a, x => x || '')); } return { name: w.name, rows }; });
  }
  if (!sheets.length) throw new Error('شیتی یافت نشد');
  const detect = rows => { for (let r = 0; r < Math.min(15, rows.length); r++) { const mp = {}; (rows[r] || []).forEach((v, j) => { const t = String(v || '').toLowerCase(); if (!t) return; for (const [k, , rx] of MDR_FIELDS) if (mp[k] == null && rx.test(t)) { mp[k] = j; break; } }); if (mp.title != null) return { hr: r, mp }; } return { hr: 0, mp: {} }; };
  let si = Math.max(0, sheets.findIndex(x => /mdr/i.test(x.name))), det = detect(sheets[si].rows);
  const m = openModal(`${modalHead('بارگذاری MDR — تطبیق ستون‌ها', esc(file.name))}<div class="modal-body">
    <div class="grid">${fld('شیت', sel('imS', sheets.map((x, i) => [i, x.name]), si))}${fld('ردیف عنوان ستون‌ها', numInp('imH', det.hr + 1))}${fld('', chk('imRep', false, 'جایگزینی کامل MDR (ردیف‌های بدون سند که در فایل نیستند حذف شوند)'), 'span2')}</div>
    <div class="sec-title">کدام ستون فایل، کدام فیلد است؟ <span class="sub">— هر فرمت MDR (مثل فرمت کارفرما) قابل تطبیق است</span></div><div class="grid" id="imMap"></div>
    <div class="sec-title">پیش‌نمایش</div><div id="imPrev" class="tbl-wrap" style="max-height:38vh"></div></div>
  <div class="modal-foot"><button class="btn primary" id="imGo">اعمال</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'xl' });
  let items = [];
  const cols = () => { const rows = sheets[+vOf('imS', m)].rows, h = rows[(+vOf('imH', m) || 1) - 1] || []; const n = Math.max(h.length, ...rows.slice(0, 50).map(r => r.length)); return Array.from({ length: n }, (_, j) => [j, `${String.fromCharCode(65 + (j % 26))}${j >= 26 ? Math.floor(j / 26) : ''}: ${h[j] || ''}`.slice(0, 40)]); };
  const drawMap = mp => { $('#imMap', m).innerHTML = MDR_FIELDS.map(([k, l]) => fld(l, sel('imF_' + k, [['', '— ندارد —'], ...cols()], mp[k] ?? ''))).join(''); $$('#imMap select', m).forEach(x => x.onchange = parse); };
  const typs = new Set(db.types.map(t => t.code));
  const dmap = ((S().clientSchemes || {})[c.prj] || {}).discMap || {};
  const discOf = v => { const u = String(v || '').trim().toUpperCase(); if (!u) return ''; const d = S().disciplines.find(x => x.code === u) || S().disciplines.find(x => (dmap[x.code] || '').toUpperCase() === u) || S().disciplines.find(x => x.fa === v || u.startsWith(x.code)); return d ? d.code : u.slice(0, 6); };
  const typOf = v => { const u = String(v || '').toUpperCase().trim(); if (typs.has(u)) return u; const t = db.types.find(t => u && (t.nameEn.toUpperCase().includes(u) || u.includes(t.nameEn.toUpperCase().split(' ')[0]) || t.nameFa === v)); return t ? t.code : (/DWG|DRAW|نقشه/i.test(u) ? 'DWG' : /CAL|محاسب/i.test(u) ? 'CAL' : /SPEC|مشخصات/i.test(u) ? 'SPC' : /REP|RPT|گزارش/i.test(u) ? 'RPT' : 'DWG'); };
  const parse = () => {
    const rows = sheets[+vOf('imS', m)].rows, hr = (+vOf('imH', m) || 1); const mp = Object.fromEntries(MDR_FIELDS.map(([k]) => [k, vOf('imF_' + k, m)]).filter(a => a[1] !== ''));
    items = rows.slice(hr).map(r => { const g = k => mp[k] != null ? String(r[+mp[k]] || '').trim() : ''; const title = g('title'), code = g('code'); if (!title && !code) return null;
      let planned = g('planned'); if (planned) planned = /^\d{4}-\d{2}-\d{2}/.test(planned) ? planned.slice(0, 10) : (jToIso(faDigits(planned).replace(/-/g, '/')) || '');
      return { code, clientNo: g('clientNo'), title, typ: typOf(g('typ')), disc: discOf(g('disc')), cbs: g('cbs'), planned, qty: +parseNum(g('qty')) || (mp.qty != null ? 1 : ''), rate: parseMoney(g('rate')) || '', weight: +parseNum(g('weight')) || '', hours: +parseNum(g('hours')) || '', role: g('role'), remarks: g('remarks') }; }).filter(Boolean);
    const key = x => x.code || x.clientNo; const upd = items.filter(x => key(x) && c.mdr.some(y => (y.code && y.code === x.code) || (y.clientNo && y.clientNo === x.clientNo)));
    $('#imPrev', m).innerHTML = `<div class="infobox">${items.length} ردیف: <b>${items.length - upd.length}</b> جدید · <b>${upd.length}</b> به‌روزرسانی (بر اساس کد یا شماره کارفرما)</div><table class="tbl mini"><thead><tr><th></th><th>کد</th><th>شماره کارفرما</th><th>عنوان</th><th>نوع</th><th>دیسیپلین</th><th>CBS</th><th>تاریخ</th><th>تعداد</th><th>فی</th><th>وزن</th></tr></thead><tbody>
      ${items.slice(0, 300).map(x => `<tr><td>${upd.includes(x) ? badge('به‌روز', 'info') : badge('جدید', 'done')}</td><td class="ltr">${esc(x.code)}</td><td class="ltr">${esc(x.clientNo)}</td><td>${esc(x.title)}</td><td>${esc(x.typ)}</td><td>${esc(x.disc)}</td><td class="ltr">${esc(x.cbs)}</td><td class="ltr">${jStr(x.planned)}</td><td>${x.qty}</td><td class="num">${fmtMoney(x.rate)}</td><td>${x.weight}</td></tr>`).join('')}</tbody></table>`;
    items.upd = upd;
  };
  const redetect = () => { det = detect(sheets[+vOf('imS', m)].rows); $('#imH', m).value = det.hr + 1; drawMap(det.mp); parse(); };
  $('#imS', m).onchange = redetect; $('#imH', m).onchange = () => { drawMap({}); const rows = sheets[+vOf('imS', m)].rows, r = (+vOf('imH', m) || 1) - 1, mp = {}; (rows[r] || []).forEach((v, j) => { const t = String(v || '').toLowerCase(); for (const [k, , rx] of MDR_FIELDS) if (t && mp[k] == null && rx.test(t)) { mp[k] = j; break; } }); drawMap(mp); parse(); };
  drawMap(det.mp); parse();
  $('#imGo', m).onclick = async () => {
    if (!items.length) return toast('ردیفی خوانده نشد؛ ستون «عنوان» را مشخص کنید', 'err');
    const clean = x => { const o = {}; for (const [k, v] of Object.entries(x)) if (v !== '' && v != null) o[k] = v; return o; };
    const find = x => c.mdr.find(y => (x.code && y.code === x.code) || (x.clientNo && y.clientNo === x.clientNo));
    if (cOf('imRep', m)) { c.mdr = c.mdr.filter(y => y.docId || items.some(x => (x.code && x.code === y.code) || (x.clientNo && x.clientNo === y.clientNo))); }
    let na = 0, nu = 0; items.forEach(x => { const y = find(x); if (y) { Object.assign(y, clean(x)); nu++; } else { c.mdr.push({ id: uid(), docId: '', ...clean(x) }); na++; } });
    (c.design.cbs = c.design.cbs || []); [...new Set(items.map(x => x.cbs).filter(Boolean))].forEach(k => { if (!cbsItem(c, k)) c.design.cbs.push({ id: uid(), code: k, title: '', budget: 0, pct: 0 }); });
    await saveCtr(c, `بارگذاری MDR (${na} جدید، ${nu} به‌روز)`); toast(`MDR به‌روز شد: ${na} جدید، ${nu} به‌روز`, 'ok'); closeModal(); route();
  };
}
async function mdrExport(c) {
  const ExcelJS = await xlLoad(), wb = new ExcelJS.Workbook(), ws = xlSheet(wb, 'MDR');
  const cols = [...MDR_COLS.slice(0, 11), ['docNo', 'Doc No. / شماره سند', 30], ['rev', 'Rev', 7], ['purpose', 'Purpose', 9], ['review', 'Review', 8], ['step', 'Stage / مرحله', 20], ['pct', 'Progress % / پیشرفت', 12], ['value', 'Value / ارزش', 16], ['earned', 'Earned / کارکرد', 16]];
  xlTitle(ws, `MDR – ${c.no} – ${c.title}`, cols.length, `مدل قیمت: ${PRICING[pricingOf(c)]} · تاریخ: ${jStr(todayIso())}`); xlHeader(ws, 3, cols.map(x => x[1])); cols.forEach((x, i) => ws.getColumn(i + 1).width = x[2]);
  const vi = cols.findIndex(x => x[0] === 'value') + 1, pi = cols.findIndex(x => x[0] === 'pct') + 1, ei = cols.findIndex(x => x[0] === 'earned') + 1;
  c.mdr.forEach((x, i) => { const p = mdrProgress(c, x), r = p.d ? curRev(p.d) : null, row = ws.getRow(4 + i);
    const o = { ...x, planned: jStr(x.planned), docNo: p.d ? p.d.docNo : '', rev: p.d ? p.d.rev : '', purpose: r ? r.purpose : '', review: r && r.review ? r.review.code : '', step: p.step === 'manual' ? 'دستی' : p.step ? stepFa(p.step) : '', pct: p.pct / 100, value: mdrValue(c, x) };
    cols.forEach(([k], j) => { if (k !== 'earned') row.getCell(j + 1).value = o[k] ?? ''; });
    row.getCell(ei).value = { formula: `${ws.getColumn(vi).letter}${4 + i}*${ws.getColumn(pi).letter}${4 + i}` }; row.getCell(pi).numFmt = '0%'; row.getCell(vi).numFmt = '#,##0'; row.getCell(ei).numFmt = '#,##0'; row.font = XL.font; });
  const tr = ws.getRow(4 + c.mdr.length); tr.getCell(2).value = 'جمع'; [vi, ei].forEach(k => { const L = ws.getColumn(k).letter; tr.getCell(k).value = { formula: `SUM(${L}4:${L}${3 + c.mdr.length})` }; tr.getCell(k).numFmt = '#,##0'; }); tr.font = { ...XL.font, bold: true }; tr.eachCell(cl => cl.fill = XL.tot);
  await xlSave(wb, `MDR_${c.no}_${jStr(todayIso()).replace(/\//g, '')}.xlsx`);
}
async function cbsExport(c, data) {
  const ExcelJS = await xlLoad(), wb = new ExcelJS.Workbook(), ws = xlSheet(wb, 'CBS');
  const cols = [['CBS', 14], ['شرح', 36], ['تعداد مدرک', 10], ['بودجه', 18], ['ارزش مدارک', 18], ['کارکرد', 18], ['٪ پیشرفت', 10], ['تجمعی صورت وضعیت', 18], ['باقی‌مانده بودجه', 18]];
  xlTitle(ws, `CBS – ${c.no}`, cols.length, jStr(todayIso())); xlHeader(ws, 3, cols.map(x => x[0])); cols.forEach((x, i) => ws.getColumn(i + 1).width = x[1]);
  data.forEach((x, i) => { const n = 4 + i, r = ws.getRow(n); [x.code, x.title, x.n, x.budget, x.value, x.earned].forEach((v, j) => r.getCell(j + 1).value = v);
    r.getCell(7).value = { formula: `IF(E${n}=0,0,F${n}/E${n})` }; r.getCell(7).numFmt = '0.0%'; r.getCell(8).value = x.billed; r.getCell(9).value = { formula: `D${n}-F${n}` }; [4, 5, 6, 8, 9].forEach(k => r.getCell(k).numFmt = '#,##0'); r.font = XL.font; });
  const e = 3 + data.length, t = ws.getRow(e + 1); t.getCell(2).value = 'جمع'; ['C', 'D', 'E', 'F', 'H', 'I'].forEach(L => { t.getCell(L).value = { formula: `SUM(${L}4:${L}${e})` }; t.getCell(L).numFmt = '#,##0'; }); t.getCell('G').value = { formula: `IF(E${e + 1}=0,0,F${e + 1}/E${e + 1})` }; t.getCell('G').numFmt = '0.0%'; t.font = { ...XL.font, bold: true }; t.eachCell(cl => cl.fill = XL.tot);
  await xlSave(wb, `CBS_${c.no}.xlsx`);
}
async function ipcExcel(c, ipc) {
  const ExcelJS = await xlLoad(), wb = new ExcelJS.Workbook(); wb.creator = S().company.nameFa;
  const ws = xlSheet(wb, 'صورت وضعیت'), cu = custById(c.customerId) || {};
  const cols = [['ردیف', 6], ['کد', 12], ['شرح', 48], ['CBS', 9], ['واحد', 9], ['مقدار', 9], ['فی / پایه', 16], ['ارزش', 17], ['٪ قبلی', 9], ['٪ تجمعی', 9], ['مبلغ تجمعی', 17], ['مبلغ قبلی', 17], ['مبلغ این دوره', 17]];
  xlTitle(ws, `صورت وضعیت موقت شماره ${ipc.seq} – ${S().company.nameFa}`, cols.length, `قرارداد ${c.no} – ${c.title} · کارفرما: ${cu.name || ctrName(c)} · دوره ${jStr(ipc.from) || '—'} تا ${jStr(ipc.to)} · ${ipc.serial || ''}`);
  xlHeader(ws, 4, cols.map(x => x[0])); cols.forEach((x, i) => ws.getColumn(i + 1).width = x[1]); ws.views = [{ rightToLeft: true, state: 'frozen', ySplit: 4 }];
  const s = 5; ipc.lines.forEach((l, i) => { const n = s + i, r = ws.getRow(n);
    [i + 1, l.code, l.title + (l.docNo ? ' – ' + l.docNo : ''), l.cbs, l.unit, l.qty, l.rate].forEach((v, j) => r.getCell(j + 1).value = v);
    r.getCell(8).value = { formula: `ROUND(F${n}*G${n},0)`, result: l.value }; r.getCell(9).value = l.prevPct / 100; r.getCell(10).value = l.pct / 100;
    r.getCell(11).value = { formula: `ROUND(H${n}*J${n},0)`, result: l.cum }; r.getCell(12).value = l.prev; r.getCell(13).value = { formula: `K${n}-L${n}`, result: l.cur };
    [7, 8, 11, 12, 13].forEach(k => r.getCell(k).numFmt = '#,##0'); [9, 10].forEach(k => r.getCell(k).numFmt = '0%'); r.font = XL.font; r.getCell(3).alignment = { wrapText: true };
    for (let k = 1; k <= 13; k++) r.getCell(k).border = XL.border; });
  const e = s + ipc.lines.length - 1, T = ipcTotals(c, ipc); let n = e + 1;
  const tr = ws.getRow(n); tr.getCell(3).value = 'جمع'; ['H', 'K', 'L', 'M'].forEach(L => { tr.getCell(L).value = { formula: `SUM(${L}${s}:${L}${Math.max(s, e)})` }; tr.getCell(L).numFmt = '#,##0'; }); tr.font = { ...XL.font, bold: true }; for (let k = 1; k <= 13; k++) { tr.getCell(k).fill = XL.tot; tr.getCell(k).border = XL.border; }
  const sumRow = n; n += 2;
  const put = (label, formula, bold) => { const r = ws.getRow(n); ws.mergeCells(n, 9, n, 12); r.getCell(9).value = label; r.getCell(9).alignment = { horizontal: 'right' }; r.getCell(13).value = formula; r.getCell(13).numFmt = '#,##0'; r.font = { ...XL.font, bold: !!bold }; if (bold) { r.getCell(9).fill = XL.tot; r.getCell(13).fill = XL.tot; } r.getCell(13).border = XL.border; return n++; };
  const rCur = put('کارکرد این دوره', { formula: `M${sumRow}` }, true);
  ws.getCell(n, 8).value = ipc.vatRate / 100; ws.getCell(n, 8).numFmt = '0%'; const rVat = put('مالیات بر ارزش افزوده (نرخ در ستون H)', { formula: `ROUND(M${rCur}*H${n},0)` });
  const rAdv = put('کسر: استهلاک پیش‌پرداخت', T.adv);
  ws.getCell(n, 8).value = (+ipc.ded.retPct || 0) / 100; ws.getCell(n, 8).numFmt = '0%'; const rRet = put('کسر: حسن انجام کار (نرخ در ستون H)', { formula: `ROUND(M${rCur}*H${n},0)` });
  const rOth = put('کسر: ' + (ipc.ded.otherLabel || 'سایر کسورات'), T.other);
  put('خالص قابل پرداخت (' + unit() + ')', { formula: `M${rCur}+M${rVat}-M${rAdv}-M${rRet}-M${rOth}` }, true);
  n++; ws.getRow(n).getCell(3).value = 'تهیه‌کننده: ' + S().company.nameFa; ws.getRow(n).getCell(10).value = 'تأیید کارفرما:';
  if (isDesign(c)) {
    const cb = xlSheet(wb, 'CBS'); xlHeader(cb, 1, ['CBS', 'ارزش', 'مبلغ تجمعی', 'مبلغ قبلی', 'مبلغ این دوره']); [14, 18, 18, 18, 18].forEach((w, i) => cb.getColumn(i + 1).width = w);
    const codes = [...new Set(ipc.lines.map(l => l.cbs || ''))]; const sh = `'صورت وضعیت'`;
    codes.forEach((code, i) => { const r = cb.getRow(2 + i); r.getCell(1).value = code || '(بدون CBS)'; [['B', 'H'], ['C', 'K'], ['D', 'L'], ['E', 'M']].forEach(([L, S2]) => { r.getCell(L).value = { formula: `SUMIF(${sh}!$D$${s}:$D$${Math.max(s, e)},"${code}",${sh}!${S2}$${s}:${S2}$${Math.max(s, e)})` }; r.getCell(L).numFmt = '#,##0'; }); r.font = XL.font; });
  }
  await xlSave(wb, `IPC-${ipc.seq}_${c.no}.xlsx`);
}

/* ---------------------------------------------------------------- document request (DRQ) — staff quotation */
const offerTxt = o => `${o.price ? fmtMoney(o.price) + ' ' + unit() : ''}${o.hours ? (o.price ? ' · ' : '') + o.hours + ' نفر-ساعت' : ''}${o.due ? ' · تحویل ' + jStr(o.due) : ''}`;
const QSTAT = { pending: ['در انتظار پاسخ کارفرما', 'open'], accepted: ['پذیرفته شد', 'done'], rejected: ['رد شد', 'bad'], countered: ['پیشنهاد متقابل کارفرما', 'info'] };
function drqBlock(c, q) {
  if (!q.drq && q.rtype !== DRQ) return '';
  const D = q.drq || {}, Q = q.quote || {}, pr = pricingOf(c), offers = q.offers || [], last = offers[offers.length - 1];
  const T = designTotals(c), cap = pr === 'float' && +c.commercial.amount ? `<div class="sub">سقف قرارداد شناور: ${fmtMoney(c.commercial.amount)} · ارزش مدارک فعلی: ${fmtMoney(T.value)} · باقی‌مانده: <b>${fmtMoney(c.commercial.amount - T.value)}</b></div>` : '';
  return `<div class="sec-title">درخواست تهیه سند (DRQ)</div><table class="kvt"><tr><td>عنوان سند</td><td>${esc(D.docTitle || q.title)}</td></tr><tr><td>نوع / دیسیپلین</td><td>${esc(D.docType || '')} ${esc(D.disc || '')} · ${D.sheets || 1} برگ</td></tr><tr><td>زمان مورد نیاز</td><td>${jStr(q.wanted) || '—'}</td></tr>${D.refs ? `<tr><td>مدارک مرجع</td><td>${esc(D.refs)}</td></tr>` : ''}</table>${cap}
  ${offers.length ? `<div class="sec-title">روند پیشنهاد قیمت</div><table class="tbl mini">${offers.map(o => `<tr><td>${o.by === 'client' ? '👤 کارفرما' : '🏢 تاپیک'}</td><td>${esc(o.name || '')}</td><td class="ltr">${esc(offerTxt(o))}</td><td class="sub">${esc(o.note || '')}</td><td class="sub ltr">${stamp(o.at)}</td></tr>`).join('')}</table>` : ''}
  ${last && last.by === 'client' && Q.status !== 'accepted' ? `<div class="infobox mt">آخرین پیشنهاد کارفرما: <b class="ltr">${esc(offerTxt(last))}</b> <button class="btn sm gold" id="dqAccC" type="button">✔ پذیرش پیشنهاد کارفرما و افزودن به MDR</button></div>` : ''}
  <div class="sec-title">پیشنهاد تاپیک ${Q.status ? badge(...QSTAT[Q.status]) : ''}</div>
  <div class="grid">${fld('نفر-ساعت برآوردی', numInp('dqH', Q.hours || (last || {}).hours || ''))}${fld('مبلغ (' + unit() + ')' + (pr === 'hourly' ? ' – خالی = ساعت × نرخ' : ''), moneyInp('dqP', Q.price || 0))}${fld('تاریخ تحویل', jdInp('dqD', Q.due || q.wanted))}${fld('تعداد برگ', numInp('dqQ', Q.qty || D.sheets || 1))}
  ${fld('CBS', sel('dqC', [['', '—'], ...(c.design.cbs || []).map(x => [x.code, x.code + ' – ' + x.title])], D.cbs || ''), 'span2')}${fld('توضیح پیشنهاد', inp('dqN', Q.note || ''), 'span2')}</div>
  ${Q.decision ? `<div class="${Q.status === 'accepted' ? 'infobox' : 'warnbox'} mt">👤 ${esc(Q.decision.name)} · ${stamp(Q.decision.at)}${Q.decision.comment ? ' — ' + esc(Q.decision.comment) : ''}</div>` : ''}
  <div class="row mt">${Q.status !== 'accepted' ? '<button class="btn gold" id="dqSend" type="button">📨 ارسال پیشنهاد تاپیک به کارفرما</button><button class="btn" id="dqAcc" type="button">✔ ثبت توافق (دستی) و افزودن به MDR</button>' : ''}${q.mdrId ? '<span class="sub">✓ به MDR اضافه شده</span>' : ''}</div>`;
}
function bindDrq(m, c, q) {
  if (!$('#dqH', m)) return;
  const who = () => serverCfg.user ? serverCfg.user.name : '';
  const read = () => ({ hours: +parseNum(vOf('dqH', m)) || 0, price: mOf('dqP', m), due: jOf('dqD', m) || '', qty: +parseNum(vOf('dqQ', m)) || 1, note: vOf('dqN', m) });
  const setCbs = () => { q.drq = q.drq || {}; q.drq.cbs = vOf('dqC', m); };
  if ($('#dqSend', m)) $('#dqSend', m).onclick = async () => { const Q = read(); if (!Q.price && !Q.hours) return toast('مبلغ یا ساعت را وارد کنید', 'err'); setCbs();
    q.quote = { ...Q, status: 'pending', at: nowIso(), by: who() }; (q.offers = q.offers || []).push({ by: 'tapik', name: who(), ...Q, at: nowIso() }); q.status = 'answered';
    q.thread.push({ t: nowIso(), by: S().company.short + ' – ' + who(), customer: false, text: `پیشنهاد تهیه سند: ${offerTxt(Q)}${Q.note ? ' — ' + Q.note : ''}`, files: [] });
    await saveCtr(c, 'ارسال پیشنهاد DRQ ' + q.serial); notifyCustomer(c, 'req', `پیشنهاد تهیه سند ${q.serial}`, `پیشنهاد تاپیک برای درخواست ${q.serial} (${q.title}): ${offerTxt(Q)}\nدر پورتال می‌توانید بپذیرید، رد کنید یا پیشنهاد متقابل بدهید.`); toast('ارسال شد', 'ok'); closeModal(); route(); };
  const accept = async (Q, label) => { setCbs(); q.quote = { ...(q.quote || {}), ...Q, status: 'accepted', decision: { agree: true, name: label, at: nowIso() } }; drqToMdr(c, q); q.status = 'progress';
    q.thread.push({ t: nowIso(), by: S().company.short + ' – ' + who(), customer: false, text: `توافق نهایی: ${offerTxt(Q)} — به فهرست مدارک اضافه شد`, files: [] });
    await saveCtr(c, 'پذیرش DRQ ' + q.serial); notifyCustomer(c, 'req', `توافق تهیه سند ${q.serial}`, `درخواست ${q.serial} با ${offerTxt(Q)} پذیرفته و به فهرست مدارک پروژه اضافه شد.`); toast('به MDR اضافه شد', 'ok'); closeModal(); route(); };
  if ($('#dqAcc', m)) $('#dqAcc', m).onclick = () => accept(read(), 'ثبت توسط ' + who());
  if ($('#dqAccC', m)) $('#dqAccC', m).onclick = () => { const o = (q.offers || []).filter(x => x.by === 'client').pop(); accept({ price: o.price, hours: o.hours, due: o.due || read().due, qty: o.qty || 1, note: 'پیشنهاد کارفرما' }, 'پذیرش پیشنهاد کارفرما توسط ' + who()); };
}
function drqToMdr(c, q) {
  if (q.mdrId && (c.mdr || []).some(x => x.id === q.mdrId)) return;
  const D = q.drq || {}, Q = q.quote || {}, pr = pricingOf(c), n = (c.mdr || []).filter(x => x.drqId).length + 1;
  const row = { id: uid(), code: 'DRQ-' + String(n).padStart(3, '0'), title: D.docTitle || q.title, typ: D.docType || 'DWG', disc: D.disc || '', cbs: D.cbs || '', planned: Q.due || q.wanted || '', drqId: q.id, docId: '' };
  if (pr === 'hourly') { row.hours = Q.hours || 0; row.role = ((c.design.roles || [])[0] || {}).role || ''; } else if (pr === 'lump') row.weight = 0; else { row.qty = Q.qty || 1; row.rate = Q.price ? Math.round(Q.price / (Q.qty || 1)) : ''; }
  c.mdr.push(row); q.mdrId = row.id;
}
