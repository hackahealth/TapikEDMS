'use strict';
/* Printable QC forms — layouts follow Annex 3 / Annex 4 of TAPIK-CTR-2609-02 */
function qcFormHead(c, code, title, serial) {
  const p = proj(c.prj) || {};
  return `<h1><span class="ltr">TAPIK-QC-${esc(code)}</span> | ${esc(title)} | <span class="ltr">Rev. 00</span></h1>
  <table class="kv"><tr><td class="k">پروژه</td><td>${esc(p.nameFa || c.prj)}</td><td class="k">شماره قرارداد</td><td class="ltr">${esc(c.no)}</td></tr>
  <tr><td class="k">پیمانکار</td><td>${esc(ctrName(c))}</td><td class="k">شماره سریال فرم</td><td class="ltr"><b>${esc(serial || '')}</b></td></tr></table>`;
}
const sigCell = (role, name = '', date = '') => `<td><b>${role}</b><br>نام: ${esc(name)}<br>تاریخ: ${date ? jStr(date) : '......../......../۱۴۰۵'}<br>امضا:</td>`;
const sigRow = (a, b) => `<table class="sig"><tr>${a}${b}</tr></table>`;
const serialOf = id => (docById(id) || {}).docNo || '';
const printQc = (serial, title, body) => printPage(title, body, { code: serial || 'TAPIK-QC', title });

function printF01(c, r) {
  const res = r.result || {}, it = itpRow(r.itp);
  printQc(r.serial, 'درخواست بازرسی (RFI)', `${qcFormHead(c, 'F01', 'درخواست بازرسی (RFI)', r.serial)}
  <h2>بخش ۱ – درخواست پیمانکار</h2><table class="kv">
  <tr><td class="k">شماره RFI</td><td class="ltr">${esc(r.rfiNo)}</td><td class="k">تاریخ درخواست</td><td>${jStr(r.reqDate)}</td></tr>
  <tr><td class="k">تاریخ و ساعت پیشنهادی بازرسی</td><td>${jStr(r.propDate)} – ساعت ${esc(r.propTime)}</td><td class="k">ردیف ITP</td><td>${esc(r.itp)}${it ? ' – ' + esc(it.act) : ''}</td></tr>
  <tr><td class="k">فعالیت / آیتم بازرسی</td><td colspan="3">${esc(r.activity)}</td></tr><tr><td class="k">محل</td><td colspan="3">${esc(r.location)}</td></tr>
  <tr><td class="k">نوع بازرسی</td><td colspan="3">${Object.entries(RFI_TYPES).map(([k, l]) => `${cbx(r.type === k)} ${l}`).join('&nbsp;&nbsp;&nbsp;')}${r.relNcr ? ' – NCR ' + esc((c.ncrs.find(n => n.id === r.relNcr) || {}).serial || '') : ''}</td></tr>
  <tr><td class="k">مدارک مرجع</td><td colspan="3" class="ltr">${esc(r.refDocs)}</td></tr>
  <tr><td class="k">مدارک پیوست</td><td colspan="3">${cbx(r.att && r.att.qc)} چک‌لیست QC داخلی &nbsp; ${cbx(r.att && r.att.test)} گزارش آزمون &nbsp; ${cbx(r.att && r.att.cal)} گواهی کالیبراسیون &nbsp; ${cbx(r.att && r.att.dwg)} نقشه &nbsp; ${cbx(!!r.attOther)} سایر: ${esc(r.attOther)}</td></tr>
  <tr><td class="k">اعلام آمادگی پیمانکار</td><td colspan="3">کار موضوع این درخواست توسط QC داخلی پیمانکار کنترل شده و آماده بازرسی است.</td></tr></table>
  ${sigRow(sigCell('رابط پیمانکار', c.info.contact.name), sigCell('سرپرست اجرایی پیمانکار'))}
  <h2>بخش ۲ – نتیجه بازرسی (توسط بازرس)</h2><table class="kv">
  <tr><td class="k">تاریخ و ساعت بازرسی</td><td colspan="3">${jStr(res.date)} – ساعت ورود ${esc(res.in || '')} ساعت خروج ${esc(res.out || '')}</td></tr>
  <tr><td class="k">نتیجه</td><td colspan="3">${Object.entries(RFI_OUTCOMES).map(([k, l]) => `${cbx(res.outcome === k)} ${l}`).join('&nbsp;&nbsp; ')}${res.ncrId ? ' – NCR شماره ' + esc((c.ncrs.find(n => n.id === res.ncrId) || {}).serial || '') : ''}</td></tr>
  <tr><td class="k">ملاحظات بازرس</td><td colspan="3">${esc(res.remarks || '')}</td></tr><tr><td class="k">حضور نماینده پیمانکار</td><td colspan="3">${cbx(res.repPresent !== false)} بله &nbsp; ${cbx(res.repPresent === false)} خیر</td></tr></table>
  ${sigRow(sigCell('بازرس مشاور', c.info.inspectors, res.date), sigCell('نماینده پیمانکار', c.info.contact.name, res.date))}`);
}
function printF07(c, v) {
  const R = NOTDONE_REASONS;
  printQc(serialOf(v.f07DocId), 'صورت‌جلسه حضور و کارکرد بازدید', `${qcFormHead(c, 'F07', 'صورت‌جلسه حضور و کارکرد بازدید', serialOf(v.f07DocId))}
  <table class="kv"><tr><td class="k">تاریخ بازدید</td><td>${jStr(v.date)} (${WEEKDAYS[weekday(v.date)]})</td></tr><tr><td class="k">بازرس(ان) اعزامی</td><td>${esc(v.inspectors)}</td></tr>
  <tr><td class="k">نوع بازدید</td><td>${cbx(v.kind === 'periodic')} دوره‌ای (شماره ${v.kind === 'periodic' ? v.n || '...' : '......'} از ${c.commercial.baseVisits}) &nbsp; ${cbx(v.kind === 'callout')} فراخوان – RFI شماره ${esc((v.rfiIds || []).map(i => (c.rfis.find(r => r.id === i) || {}).serial).filter(Boolean).join('، ') || '............')} &nbsp; ${cbx(v.kind === 'extra')} اضافه</td></tr>
  <tr><td class="k">ساعت حرکت از یزد / ورود به کارگاه</td><td class="ltr">${esc(v.depart || '......')} / ${esc(v.arrive || '......')}</td></tr><tr><td class="k">ساعت خروج از کارگاه</td><td class="ltr">${esc(v.leave || '......')}</td></tr>
  <tr><td class="k">حضور نماینده پیمانکار</td><td>${cbx(v.repPresent)} بله – نام: ${esc(v.repName)} &nbsp; ${cbx(!v.repPresent)} خیر</td></tr>
  <tr><td class="k">امکانات فراهم‌شده (بند ۸-۲ و ۸-۳)</td><td>${Object.entries(FACILITIES).map(([k, l]) => `${cbx(v.facilities && v.facilities[k])} ${l}`).join('&nbsp;&nbsp; ')}</td></tr>
  <tr><td class="k">وضعیت انجام بازدید</td><td>${cbx(v.done)} انجام شد &nbsp; ${cbx(!v.done)} انجام نشد – علت: ${Object.entries(R).filter(([k]) => k !== 'consultant').map(([k, x]) => `${cbx(v.reason === k)} ${x[0]}`).join(' ')}</td></tr>
  <tr><td class="k">خلاصه اقدامات</td><td>${esc(v.summary)}</td></tr>
  <tr><td class="k">مستندات صادرشده</td><td>گزارش بازدید شماره <span class="ltr">${esc(serialOf(v.f03DocId) || '............')}</span> &nbsp; NCR شماره ${esc(c.ncrs.filter(n => n.visitId === v.id).map(n => n.serial).join('، ') || '............')} &nbsp; چک‌لیست‌ها: ${esc(c.checklists.filter(x => x.visitId === v.id).map(x => x.serial).join('، ') || '............')}</td></tr>
  <tr><td class="k">تعداد بازدید قابل محاسبه</td><td><b>${visitBillable(v)}</b> بازدید (نفر-روز)</td></tr></table>
  <p class="muted">تبصره: امتناع از امضای این صورت‌جلسه مانع اعتبار آن نیست (بند ۹-۵ قرارداد).</p>
  ${v.confirm ? `<p><b>${v.confirm.agree ? 'تأیید آنلاین نماینده پیمانکار' : 'اعتراض نماینده پیمانکار'}:</b> ${esc(v.confirm.name)} — ${stamp(v.confirm.at)} (پورتال TAPIK)${v.confirm.comment ? ' — «' + esc(v.confirm.comment) + '»' : ''}</p>` : ''}
  ${sigRow(sigCell('بازرس مشاور', v.inspectors, v.date), sigCell('نماینده پیمانکار', v.repName, v.date))}`);
}
function printF03(c, v) {
  const acts = (v.activities || []), RES = { OK: 'پذیرفته', REM: 'با ملاحظات', NOK: 'رد / NCR', HOLD: 'توقف' };
  const newN = c.ncrs.filter(n => n.visitId === v.id), fu = (v.followups || []).map(f => ({ n: c.ncrs.find(x => x.id === f.ncrId), s: f.status })).filter(x => x.n);
  const pad3 = (arr, n) => arr.concat(Array.from({ length: Math.max(0, n - arr.length) }, () => null));
  printQc(serialOf(v.f03DocId), 'گزارش بازدید کارگاهی', `${qcFormHead(c, 'F03', 'گزارش بازدید کارگاهی', serialOf(v.f03DocId))}
  <table class="kv"><tr><td class="k">شماره گزارش</td><td class="ltr">${esc(serialOf(v.f03DocId))}</td><td class="k">تاریخ بازدید</td><td>${jStr(v.date)}</td></tr>
  <tr><td class="k">نوع بازدید</td><td>${Object.entries(VISIT_KINDS).map(([k, l]) => `${cbx(v.kind === k)} ${l}`).join(' ')}</td><td class="k">ساعت ورود / خروج</td><td class="ltr">${esc(v.arrive || '...')} / ${esc(v.leave || '...')}</td></tr>
  <tr><td class="k">بازرس(ان)</td><td>${esc(v.inspectors)}</td><td class="k">نماینده حاضر پیمانکار</td><td>${esc(v.repPresent ? v.repName : '—')}</td></tr>
  <tr><td class="k">شرایط جوی</td><td>${esc(v.weather)}</td><td class="k">امکانات بازرسی (بند ۸-۲)</td><td>${cbx(v.facilities && v.facilities.office)} دفتر کار ${cbx(v.facilities && v.facilities.internet)} اینترنت ${cbx(v.facilities && v.facilities.transport)} ایاب‌وذهاب</td></tr></table>
  <h2>۱ – فعالیت‌های بازرسی‌شده</h2><table class="g"><tr><th>ردیف</th><th>فعالیت / ردیف ITP</th><th>محل</th><th>نوع (H/W/R)</th><th>نتیجه</th><th>مرجع (RFI / چک‌لیست)</th></tr>
  ${pad3(acts, 5).map((a, i) => `<tr><td class="c">${i + 1}</td><td>${a ? esc(a.itp ? a.itp + '. ' + ((itpRow(a.itp) || {}).act || '') : '') : ''}</td><td>${a ? esc(a.location) : ''}</td><td class="c">${a ? esc(a.type) : ''}</td><td class="c">${a ? esc(RES[a.result] || '') : ''}</td><td class="ltr">${a ? esc(a.ref) : ''}</td></tr>`).join('')}</table>
  <h2>۲ – عدم انطباق‌ها و دستورهای توقف جدید</h2><table class="g"><tr><th>ردیف</th><th>شماره NCR</th><th>شرح خلاصه</th><th>سطح</th><th>دستور توقف</th></tr>
  ${pad3(newN, 3).map((n, i) => `<tr><td class="c">${i + 1}</td><td class="ltr">${n ? esc(n.serial) : ''}</td><td>${n ? esc(n.desc) : ''}</td><td class="c">${n ? NCR_LEVELS[n.level].fa : ''}</td><td class="c">${cbx(n && n.hold && n.hold.issued)} بله ${cbx(n && !(n.hold && n.hold.issued))} خیر</td></tr>`).join('')}</table>
  <h2>۳ – پیگیری NCRها و دستورهای توقف قبلی</h2><table class="g"><tr><th>ردیف</th><th>شماره NCR</th><th>شرح خلاصه</th><th>وضعیت</th></tr>
  ${pad3(fu, 3).map((x, i) => `<tr><td class="c">${i + 1}</td><td class="ltr">${x ? esc(x.n.serial) : ''}</td><td>${x ? esc(x.n.desc) : ''}</td><td>${cbx(x && x.s === 'closed')} بسته شد ${cbx(x && !x.s)} باز ${cbx(x && x.s === 'released')} آزادسازی شد</td></tr>`).join('')}</table>
  <h2>۴ – ملاحظات، توصیه‌ها و برنامه بازدید بعدی</h2><div class="box" style="min-height:70px">${esc(v.remarks)}</div>
  ${sigRow(sigCell('بازرس مشاور', v.inspectors, v.date), sigCell('نماینده پیمانکار', v.repName))}`);
}
function printF04(c, n) {
  const C = n.contractor || {}, V = n.verify || {}, H = n.hold || {};
  printQc(n.serial, 'گزارش عدم انطباق (NCR) و دستور توقف', `${qcFormHead(c, 'F04', 'گزارش عدم انطباق (NCR) و دستور توقف', n.serial)}
  <h2>بخش ۱ – شرح عدم انطباق (توسط بازرس)</h2><table class="kv">
  <tr><td class="k">شماره NCR</td><td class="ltr">${esc(n.serial)}</td><td class="k">تاریخ صدور</td><td>${jStr(n.date)}</td></tr>
  <tr><td class="k">فعالیت / ردیف ITP</td><td>${esc(n.itp ? n.itp + '. ' + ((itpRow(n.itp) || {}).act || '') : '')}</td><td class="k">محل</td><td>${esc(n.location)}</td></tr>
  <tr><td class="k">سطح عدم انطباق</td><td colspan="3">${Object.entries(NCR_LEVELS).map(([k, x]) => `${cbx(n.level === k)} ${x.fa}`).join('&nbsp;&nbsp;&nbsp;')}</td></tr>
  <tr><td class="k">مرجع الزام</td><td colspan="3">${esc(n.reqRef)}</td></tr><tr><td class="k">شرح عدم انطباق</td><td colspan="3" style="height:60px">${esc(n.desc)}</td></tr>
  <tr><td class="k">شواهد</td><td colspan="3">${esc(n.evidence)}</td></tr>
  <tr><td class="k">دستور توقف (Hold)</td><td colspan="3">${cbx(H.issued)} صادر می‌شود – دامنه توقف: ${esc(H.scope || '')} &nbsp; ${cbx(!H.issued)} صادر نمی‌شود</td></tr>
  <tr><td class="k">مهلت اقدام پیمانکار</td><td colspan="3">${jStr(n.dueDate)} (مطابق ماده ۱۲ قرارداد)</td></tr></table>
  ${sigRow(sigCell('بازرس مشاور', c.info.inspectors, n.date), sigCell('دریافت‌کننده – رابط پیمانکار', c.info.contact.name))}
  <h2>بخش ۲ – علت و اقدام اصلاحی (توسط پیمانکار)</h2><table class="kv"><tr><td class="k">علت ریشه‌ای</td><td>${esc(C.rootCause || '')}</td></tr>
  <tr><td class="k">نوع اقدام</td><td>${Object.entries(ACTION_TYPES).map(([k, l]) => `${cbx(C.actionType === k)} ${l}`).join('&nbsp; ')}</td></tr>
  <tr><td class="k">شرح اقدام اصلاحی و پیشگیرانه</td><td style="height:50px">${esc(C.action || '')}</td></tr><tr><td class="k">تاریخ انجام</td><td>${jStr(C.doneDate)}</td></tr>
  <tr><td class="k">رابط پیمانکار</td><td>نام: ${esc(c.info.contact.name)} &nbsp; تاریخ: ........ &nbsp; امضا:</td></tr></table>
  <h2>بخش ۳ – راستی‌آزمایی و بستن (توسط بازرس)</h2><table class="kv"><tr><td class="k">نتیجه</td><td>${cbx(V.outcome === 'closed')} بسته شد &nbsp; ${cbx(V.outcome === 'open')} باز می‌ماند &nbsp; ${cbx(V.outcome === 'released' || (H.issued && H.released))} دستور توقف آزاد شد</td></tr>
  <tr><td class="k">ملاحظات</td><td>${esc(V.remarks || '')}</td></tr><tr><td class="k">بازرس مشاور</td><td>نام: ${esc(c.info.inspectors)} &nbsp; تاریخ: ${jStr(V.date)} &nbsp; امضا:</td></tr></table>`);
}
function printChecklist(c, x) {
  const hd = x.code === 'CL-07'
    ? `<table class="kv"><tr><td class="k">اینورتر / جعبه‌تقسیم</td><td>${esc(x.location)}</td><td class="k">تاریخ و ساعت آزمون</td><td>${jStr(x.date)} – ${esc(x.head.time || '')}</td></tr>
       <tr><td class="k">تابش (W/m²) / دمای ماژول (°C)</td><td class="ltr">${esc(x.head.irr || '')} / ${esc(x.head.tmp || '')}</td><td class="k">ابزار / شماره گواهی</td><td>${esc(x.head.inst || '')}</td></tr>
       <tr><td class="k">Voc مورد انتظار (V)</td><td class="ltr">${esc(x.head.voc || '')}</td><td class="k">Isc مورد انتظار (A)</td><td class="ltr">${esc(x.head.isc || '')}</td></tr></table>
       <p class="muted">معیار پذیرش (IEC 62446-1): پلاریته صحیح؛ اختلاف Voc حداکثر ±۵٪ با مقدار مورد انتظار اصلاح‌شده دمایی و رشته‌های مشابه؛ Isc متناسب با تابش؛ مقاومت عایقی ≥ ۱ MΩ با ولتاژ آزمون ۱۰۰۰ V.</p>
       <table class="g"><tr><th>ردیف</th><th>شناسه رشته</th><th>پلاریته</th><th>Voc (V)</th><th>Isc (A)</th><th>R+ (MΩ)</th><th>R− (MΩ)</th><th>نتیجه</th></tr>
       ${(x.rows || []).concat(Array.from({ length: Math.max(0, 20 - (x.rows || []).length) }, () => ({}))).map((r, i) => `<tr><td class="c">${i + 1}</td><td class="ltr">${esc(r.sid || '')}</td><td class="c">${r.sid ? cbx(r.pol) : cbx(false)}</td><td class="num">${esc(r.voc || '')}</td><td class="num">${esc(r.isc || '')}</td><td class="num">${esc(r.rp || '')}</td><td class="num">${esc(r.rn || '')}</td><td class="c">${cbx(r.res === 'OK')} OK ${cbx(r.res === 'NOK')} NOK</td></tr>`).join('')}</table>`
    : `<table class="kv"><tr><td class="k">محل / محدوده</td><td>${esc(x.location)}</td><td class="k">ردیف ITP / RFI شماره</td><td>${esc(x.itp || '')}${x.rfiId ? ' / ' + esc((c.rfis.find(r => r.id === x.rfiId) || {}).serial || '') : ''}</td></tr>
       <tr><td class="k">نقشه / مدرک مرجع</td><td class="ltr">${esc(x.refDoc)}</td><td class="k">تاریخ بازرسی</td><td>${jStr(x.date)}</td></tr></table>
       <table class="g" style="margin-top:8px"><tr><th>ردیف</th><th>آیتم کنترلی</th><th>معیار پذیرش / مرجع</th><th>OK</th><th>NOK</th><th>N/A</th><th>ملاحظات / مقدار</th></tr>
       ${(x.tplItems || QC_CL[x.code] || []).map((t, i) => { const a = (x.items || [])[i] || {}; return `<tr><td class="c">${i + 1}</td><td>${esc(t[0])}</td><td>${esc(t[1])}</td><td class="c">${a.s === 'OK' ? '✔' : ''}</td><td class="c">${a.s === 'NOK' ? '✘' : ''}</td><td class="c">${a.s === 'NA' ? '—' : ''}</td><td>${esc(a.v || '')}</td></tr>`; }).join('')}</table>`;
  const code = x.code.replace('-', '');
  printQc(x.serial, `چک‌لیست ${x.code}`, `${qcFormHead(c, code, `چک‌لیست ${x.code} – ${QC_CL_TITLES[x.code]}`, x.serial)}${hd}
  ${x.code !== 'CL-07' ? `<table class="kv" style="margin-top:8px"><tr><td class="k">نتیجه کلی</td><td>${Object.entries(CL_OUTCOMES).map(([k, l]) => `${cbx(x.outcome === k)} ${l}`).join('&nbsp;&nbsp; ')}${x.ncrId ? ' – NCR ' + esc((c.ncrs.find(n => n.id === x.ncrId) || {}).serial || '') : ''}</td></tr><tr><td class="k">ملاحظات</td><td>${esc(x.remarks)}</td></tr></table>` : (x.remarks ? `<div class="box">${esc(x.remarks)}</div>` : '')}
  ${sigRow(sigCell('بازرس مشاور', c.info.inspectors, x.date), sigCell('نماینده پیمانکار', c.info.contact.name))}`);
}
function printF05(c, p, mr) {
  const { m: k, cum } = periodKpis(c, p.from, p.to), rate = +c.commercial.ratePerVisit || 0, serial = serialOf(mr.docId);
  const r = (l, a, b) => `<tr><td>${l}</td><td class="c">${a}</td><td class="c">${b}</td><td></td></tr>`;
  printQc(serial, 'گزارش ماهانه وضعیت کیفیت', `${qcFormHead(c, 'F05', 'گزارش ماهانه وضعیت کیفیت', serial)}
  <table class="kv"><tr><td class="k">دوره گزارش</td><td>ماه ${p.i} از ${c.info.durationMonths}${p.label ? ' (' + esc(p.label) + ')' : ''} — ${jStr(p.from)} تا ${jStr(p.to)}</td><td class="k">شماره گزارش</td><td class="ltr">${esc(serial)}</td></tr></table>
  <h2>۱ – بازدیدهای انجام‌شده در ماه</h2><table class="g"><tr><th>ردیف</th><th>تاریخ</th><th>نوع بازدید</th><th>بازرس</th><th>شماره گزارش بازدید / F07</th></tr>
  ${k.visits.map((v, i) => `<tr><td class="c">${i + 1}</td><td class="c">${jStr(v.date)}</td><td>${VISIT_KINDS[v.kind]}${!v.done ? ' (انجام نشد)' : ''}</td><td>${esc(v.inspectors)}</td><td class="ltr">${esc([serialOf(v.f03DocId), serialOf(v.f07DocId)].filter(Boolean).join(' / '))}</td></tr>`).join('') || '<tr><td colspan="5" class="c muted">—</td></tr>'}</table>
  <h2>۲ – شاخص‌های کیفی</h2><table class="g"><tr><th>شاخص</th><th>این ماه</th><th>تجمعی</th><th>ملاحظات</th></tr>
  ${r('تعداد RFI دریافتی / پذیرفته در بار اول', `${k.rfi} / ${k.rfiOk}`, `${cum.rfi} / ${cum.rfiOk}`)}${r('تعداد چک‌لیست‌های تکمیل‌شده', k.cl, cum.cl)}${r('NCR جدید (بحرانی / عمده / جزئی)', `${k.ncr.critical} / ${k.ncr.major} / ${k.ncr.minor}`, `${cum.ncr.critical} / ${cum.ncr.major} / ${cum.ncr.minor}`)}
  ${r('NCR بسته‌شده', k.closed, cum.closed)}${r('NCR باز انباشته', k.openAtEnd, cum.openAtEnd)}${r('دستورهای توقف صادرشده / آزادشده', `${k.holdsIssued} / ${k.holdsReleased}`, `${cum.holdsIssued} / ${cum.holdsReleased}`)}${r('بازدیدهای انجام‌نشده به دلیل پیمانکار', k.notDone, cum.notDone)}</table>
  <h2>۳ – عدم انطباق‌های مهم، روندها و ریسک‌های کیفی</h2><div class="box" style="min-height:60px">${esc(mr.trends)}</div>
  <h2>۴ – توصیه‌ها و برنامه ماه آینده</h2><div class="box" style="min-height:60px">${esc(mr.recs)}</div>
  <h2>۵ – کارکرد قابل پرداخت</h2><table class="g"><tr><th>تعداد بازدیدهای انجام‌شده</th><th>نرخ هر بازدید (ریال)</th><th>مبلغ (ریال)</th></tr><tr><td class="c">${k.billable}</td><td class="num">${fmtMoney(rate)}</td><td class="num"><b>${fmtMoney(k.billable * rate)}</b></td></tr></table>
  ${sigRow(sigCell('تهیه‌کننده – مشاور', S().defaultPreparer), sigCell('دریافت‌کننده – رابط پیمانکار', c.info.contact.name))}`);
}
function printF06(c) {
  const P = c.punch, serial = serialOf(P.docId), items = P.items.concat(Array.from({ length: Math.max(0, 16 - P.items.length) }, () => null));
  printQc(serial, 'پانچ‌لیست کیفی', `${qcFormHead(c, 'F06', 'پانچ‌لیست کیفی', serial)}
  <table class="kv"><tr><td class="k">محدوده / سیستم</td><td>${esc(P.scope)}</td><td class="k">تاریخ بازرسی</td><td>${jStr(P.date)}</td></tr></table>
  <p class="muted">دسته A: مانع راه‌اندازی / تحویل – باید پیش از راه‌اندازی رفع شود. &nbsp; دسته B: غیرمانع – طبق برنامه توافق‌شده رفع شود.</p>
  <table class="g"><tr><th>ردیف</th><th>محل / تجهیز</th><th>شرح مورد</th><th>دسته</th><th>مسئول</th><th>مهلت</th><th>تاریخ رفع</th><th>تأیید بازرس</th></tr>
  ${items.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${x ? esc(x.loc) : ''}</td><td>${x ? esc(x.desc) : ''}</td><td class="c">${x ? esc(x.cat) : ''}</td><td>${x ? esc(x.resp) : ''}</td><td class="c">${x ? jStr(x.due) : ''}</td><td class="c">${x ? jStr(x.closed) : ''}</td><td class="c">${x && x.verified ? '✔' : ''}</td></tr>`).join('')}</table>
  ${sigRow(sigCell('بازرس مشاور', c.info.inspectors, P.date), sigCell('رابط پیمانکار', c.info.contact.name))}`, true);
}
function printF08(c) {
  const serial = serialOf(c.calib.docId), items = c.calib.items.concat(Array.from({ length: Math.max(0, 14 - c.calib.items.length) }, () => null));
  printQc(serial, 'فهرست ابزار و تجهیزات اندازه‌گیری کالیبره', `${qcFormHead(c, 'F08', 'فهرست ابزار و تجهیزات اندازه‌گیری کالیبره', serial)}
  <table class="g"><tr><th>ردیف</th><th>نام ابزار / دستگاه</th><th>سازنده / مدل</th><th>شماره سریال</th><th>محدوده / دقت</th><th>شماره گواهی و مرجع کالیبراسیون</th><th>تاریخ اعتبار</th><th>تأیید بازرس</th></tr>
  ${items.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${x ? esc(x.tool) : ''}</td><td>${x ? esc(x.maker) : ''}</td><td class="ltr">${x ? esc(x.serialNo) : ''}</td><td class="ltr">${x ? esc(x.range) : ''}</td><td class="ltr">${x ? esc(x.cert) : ''}</td><td class="c">${x ? jStr(x.validTo) : ''}</td><td class="c">${cbx(x && x.approved)}</td></tr>`).join('')}</table>
  <p>ابزار فاقد گواهی کالیبراسیون معتبر، مجاز به استفاده در بازرسی‌ها و آزمون‌ها نیست و نتایج حاصل از آن پذیرفته نمی‌شود.</p>
  ${sigRow(sigCell('رابط پیمانکار', c.info.contact.name), sigCell('بازرس مشاور', c.info.inspectors))}`);
}
function printItp(c) {
  const ST = { ns: 'شروع نشده', ip: 'در حال اجرا', done: 'تکمیل', na: 'N/A' }; let sec = '';
  printPage('وضعیت ITP', `<h1>ماتریس بازرسی و آزمون (ITP) – وضعیت اجرا</h1><table class="kv"><tr><td class="k">قرارداد</td><td class="ltr">${esc(c.no)}</td><td class="k">تاریخ گزارش</td><td>${jStr(todayIso())}</td></tr></table><br>
  <table class="g"><tr><th>#</th><th>فعالیت</th><th>معیار پذیرش</th><th>نوع</th><th>حجم</th><th>چک‌لیست</th><th>RFI</th><th>CL</th><th>NCR باز</th><th>وضعیت</th></tr>
  ${QC_ITP.map(r => { const st = c.itp[r.no] || {}; const h = r.sec !== sec ? (sec = r.sec, `<tr><th colspan="10" style="text-align:right">${esc(r.sec)}</th></tr>`) : '';
    return h + `<tr><td class="c">${r.no}</td><td>${esc(r.act)}</td><td>${esc(r.crit)}</td><td class="c">${r.type}</td><td>${esc(r.vol)}</td><td class="c ltr">${esc(r.cl)}</td><td class="c">${c.rfis.filter(x => +x.itp === r.no).length || ''}</td><td class="c">${c.checklists.filter(x => +x.itp === r.no).length || ''}</td><td class="c">${c.ncrs.filter(x => +x.itp === r.no && ncrOpen(x)).length || ''}</td><td>${esc(ST[st.s] || '')}${st.n ? ' – ' + esc(st.n) : ''}</td></tr>`; }).join('')}</table>`, { code: c.no, title: 'ITP Status', landscape: true });
}
