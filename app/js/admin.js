'use strict';
/* =====================================================================
   Administration of templates: contract kinds (obligations, request
   types, libraries, contract text), test-sheet / checklist templates,
   QC checklists · contract text & print · contract-file analyzer
   ===================================================================== */
const AUTO_KEYS = { '': '—', signed: 'امضا شده', advance: 'پیش‌پرداخت دریافت شد', contact: 'رابط معرفی شد', started: 'شروع خدمات', inspectors: 'بازرس معرفی شد', calib: 'F08 تأیید شد', punch: 'پانچ‌لیست بسته شد' };
const OWNER_KEYS = () => Object.entries(OWNER_FA);

/* ================================================================ contract kinds */
function setKinds(body) {
  const ov = S().kinds || {}, used = k => db.contracts.filter(c => c.kind === k).length;
  body.innerHTML = `<div class="card"><h3>انواع قرارداد (الگو) <span class="hint">تعهدات پیش‌فرض، انواع درخواست، کتابخانه تست‌شیت، ماژول‌ها و متن قرارداد هر نوع؛ تغییرات روی قراردادهای جدید اعمال می‌شود (تعهدات قراردادهای موجود در خود قرارداد قابل ویرایش است)</span></h3>
  <div class="toolbar"><button class="btn primary" id="kNew">＋ نوع قرارداد جدید</button></div>
  <table class="tbl"><thead><tr><th>کلید</th><th>عنوان</th><th>ماژول‌ها</th><th>تعهدات</th><th>درخواست‌ها</th><th>قرارداد</th><th></th></tr></thead><tbody>
  ${Object.entries(CONTRACT_KINDS).map(([k, K]) => `<tr><td class="ltr mono">${esc(k)}</td><td><b>${esc(K.fa)}</b><div class="sub">${esc(K.short)}</div></td>
    <td>${Object.keys(KIND_FLAGS).filter(f => K[f]).map(f => badge({ qc: 'QC', mdr: 'MDR', design: 'طراحی', tests: 'تست', pm: 'PM', ipc: 'صورت وضعیت' }[f], 'info')).join(' ')}</td>
    <td class="c">${kindObligations(k).length}</td><td class="sub">${esc((K.reqTypes || []).join('، '))}</td><td class="c">${used(k) || ''}</td>
    <td class="keep"><button class="btn sm" data-ed="${k}">✎ ویرایش</button>${ov[k] ? ` <button class="btn sm" data-rs="${k}">${KIND_BUILTIN[k] ? '↺ پیش‌فرض' : '🗑 حذف'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  $('#kNew').onclick = () => kindEdit(null);
  $$('[data-ed]', body).forEach(b => b.onclick = () => kindEdit(b.dataset.ed));
  $$('[data-rs]', body).forEach(b => b.onclick = async () => { const k = b.dataset.rs; if (!KIND_BUILTIN[k] && used(k)) return toast('قراردادی از این نوع وجود دارد', 'err'); if (!confirm(KIND_BUILTIN[k] ? 'بازگشت به تنظیمات پیش‌فرض؟' : 'این نوع حذف شود؟')) return; delete S().kinds[k]; applyKindSettings(S()); await persist(); route(); });
}
function kindEdit(key) {
  const isNew = !key, K = isNew ? JSON.parse(JSON.stringify(CONTRACT_KINDS.general)) : CONTRACT_KINDS[key];
  const obl = (isNew ? [...OBL_BASE] : kindObligations(key)).map(o => ({ id: o.id, clause: o.clause || '', title: o.title, owner: o.owner, base: (o.due || {}).base || 'none', days: (o.due || {}).wd || (o.due || {}).d || '', wd: !!(o.due || {}).wd, auto: o.auto || '' }));
  const m = openModal(`${modalHead(isNew ? 'نوع قرارداد جدید' : 'ویرایش نوع قرارداد', isNew ? '' : `<span class="ltr">${esc(key)}</span>`)}<div class="modal-body">
    <div class="grid">${isNew ? fld('کلید (انگلیسی)', inpL('keKey', '', 'placeholder="survey"')) + fld('بر پایه', sel('keBase', Object.entries(KIND_BUILTIN).map(([k, v]) => [k, v.fa]), 'general'), 'span2') : ''}
      ${fld('عنوان کامل', inp('keFa', K.fa), 'span2')}${fld('عنوان کوتاه', inp('keSh', K.short))}</div>
    <div class="sec-title">ماژول‌های فعال</div><div class="chips">${Object.entries(KIND_FLAGS).map(([f, l]) => chk('keF_' + f, !!K[f], esc(l))).join('')}</div>
    <div class="sec-title">کتابخانه‌های تست‌شیت</div><div class="chips">${Object.entries(TS_LIBS).map(([l, v]) => chk('keL_' + l, (K.libs || []).includes(l) || l === 'USER', esc(v.short))).join('')}</div>
    <div class="grid mt">${fld('انواع درخواست مشتری (هر خط یک مورد)', txt('keReq', (K.reqTypes || []).join('\n'), 4), 'span4')}</div>
    <div class="sec-title">تعهدات پیش‌فرض قرارداد</div><div id="keObl"></div>
    <div class="sec-title">متن قرارداد (الگو) <span class="sub">— خالی = متن عمومی؛ متغیرها: ${CTR_VARS.map(v => '{{' + v[0] + '}}').join(' ')}</span></div>${txt('keText', K.text || '', 10, 'style="width:100%;font-size:12.5px"')}
    <div class="row"><button class="btn sm" id="keDef" type="button">درج متن عمومی</button></div></div>
  <div class="modal-foot"><button class="btn primary" id="keSave">ذخیره</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'xl' });
  const g = gridEditor($('#keObl', m), [{ k: 'clause', label: 'بند', w: '60px' }, { k: 'title', label: 'تعهد' }, { k: 'owner', label: 'مسئول', type: 'sel', opts: OWNER_KEYS() }, { k: 'base', label: 'مبنای سررسید', type: 'sel', opts: Object.entries(OBL_BASES) },
    { k: 'days', label: 'روز', type: 'num', w: '50px' }, { k: 'wd', label: 'کاری', type: 'chk' }, { k: 'auto', label: 'تشخیص خودکار', type: 'sel', opts: Object.entries(AUTO_KEYS) }], obl, { blank: () => ({ owner: 'tapik', base: 'none' }) });
  $('#keDef', m).onclick = () => { $('#keText', m).value = DEFAULT_CTR_TEXT; };
  $('#keSave', m).onclick = async () => {
    const k = isNew ? vOf('keKey', m).toLowerCase().replace(/[^a-z0-9_]/g, '') : key;
    if (!k) return toast('کلید انگلیسی را وارد کنید', 'err'); if (isNew && CONTRACT_KINDS[k]) return toast('کلید تکراری است', 'err');
    const o = { ...(S().kinds[k] || {}), fa: vOf('keFa', m) || k, short: vOf('keSh', m) || vOf('keFa', m) || k, reqTypes: vOf('keReq', m).split('\n').map(x => x.trim()).filter(Boolean), libs: Object.keys(TS_LIBS).filter(l => cOf('keL_' + l, m)), text: $('#keText', m).value.trim(),
      oblAll: g.read().filter(x => x.title).map((x, i) => ({ id: x.id && !/^[a-z0-9]{10,}$/.test(x.id) ? x.id : 'K' + String(i + 1).padStart(2, '0'), clause: x.clause, title: x.title, owner: x.owner, due: x.base === 'none' ? { base: 'none' } : x.wd ? { base: x.base, wd: +parseNum(x.days) || 0 } : { base: x.base, d: +parseNum(x.days) || 0 }, auto: x.auto || '' })) };
    Object.keys(KIND_FLAGS).forEach(f => o[f] = cOf('keF_' + f, m));
    if (!o.reqTypes.length) o.reqTypes = ['درخواست', 'سؤال فنی', 'سایر'];
    if (isNew) o.base = vOf('keBase', m);
    S().kinds[k] = o; applyKindSettings(S()); await persist(); toast('ذخیره شد', 'ok'); closeModal(); route();
  };
}

/* ================================================================ templates: test sheets / checklists */
function setTemplates(body) {
  const f = lsGet('tplF', { lib: '', q: '' });
  body.innerHTML = `<div class="card"><h3>الگوهای تست‌شیت و چک‌لیست <span class="hint">همه الگوها قابل ویرایش‌اند؛ ویرایش الگوی پیش‌فرض یک نسخه اختصاصی می‌سازد و «↺» آن را به پیش‌فرض برمی‌گرداند</span></h3>
  <div class="toolbar"><button class="btn primary" id="tpNew">＋ الگوی جدید</button><label class="btn" style="cursor:pointer">⬆ ساخت الگو از اکسل<input type="file" id="tpXl" accept=".xlsx" hidden></label><button class="btn" id="tpXlT">⬇ تمپلیت اکسل الگو</button>
    ${sel('tpLib', [['', 'همه کتابخانه‌ها'], ...Object.entries(TS_LIBS).map(([k, v]) => [k, v.short])], f.lib)}${inp('tpQ', f.q, 'placeholder="جستجو…" style="width:200px"')}</div><div id="tpList"></div></div>
  <div class="card"><h3>چک‌لیست‌های کنترل کیفیت (QC – پیوست ۴) <span class="hint">در قراردادهای دارای ماژول QC استفاده می‌شوند</span></h3><div class="toolbar"><button class="btn" id="clNew">＋ چک‌لیست QC جدید</button></div><div id="clList"></div></div>`;
  const draw = () => { const lib = vOf('tpLib'), q = vOf('tpQ').toLowerCase(); lsSet('tplF', { lib, q }); const u = new Set(userTpls().map(t => t.id)), b = new Set(TS_TPL.map(t => t.id));
    const list = allTpl().filter(t => (!lib || t.lib === lib) && (!q || (t.code + t.fa + t.en).toLowerCase().includes(q)));
    $('#tpList').innerHTML = `<div class="tbl-wrap" style="max-height:60vh"><table class="tbl mini"><thead><tr><th>کد</th><th>عنوان</th><th>کتابخانه</th><th>نوع</th><th>آیتم</th><th></th></tr></thead><tbody>${list.map(t => `<tr><td class="ltr mono">${esc(t.code)}</td><td>${esc(t.fa || t.en)}${u.has(t.id) ? ' ' + badge(b.has(t.id) ? 'ویرایش‌شده' : 'اختصاصی', 'info') : ''}</td><td class="sub">${esc((TS_LIBS[t.lib] || {}).short || t.lib)}</td><td>${{ check: 'تست‌شیت', log: 'جدول ثبت', ref: 'مرجع' }[t.type]}</td><td class="c">${sum(t.secs || [], s => s.it.length) || (t.cols || []).length}</td>
      <td class="keep">${t.type !== 'ref' ? `<button class="btn sm" data-e="${esc(t.id)}">✎</button> <button class="btn sm" data-cp="${esc(t.id)}" title="کپی به‌عنوان الگوی جدید">⧉</button> ` : ''}<button class="btn sm" data-v="${esc(t.id)}">👁</button>${u.has(t.id) ? ` <button class="btn sm danger" data-d="${esc(t.id)}">${b.has(t.id) ? '↺' : '🗑'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    $$('[data-e]', body).forEach(x => x.onclick = () => tplEdit(tplById(x.dataset.e), false));
    $$('[data-cp]', body).forEach(x => x.onclick = () => tplEdit(tplById(x.dataset.cp), true));
    $$('[data-v]', body).forEach(x => x.onclick = () => printTemplate(tplById(x.dataset.v)));
    $$('[data-d]', body).forEach(x => x.onclick = async () => { if (!confirm(b.has(x.dataset.d) ? 'به نسخه پیش‌فرض برگردد؟' : 'این الگو حذف شود؟')) return; S().tsUser = S().tsUser.filter(t => t.id !== x.dataset.d); await persist(); draw(); }); };
  $('#tpLib').onchange = draw; $('#tpQ').oninput = debounce(draw, 200); draw();
  $('#tpNew').onclick = () => tplEdit(null, false);
  $('#tpXlT').onclick = () => tplXlTemplate().catch(e => toast(e.message, 'err'));
  $('#tpXl').onchange = e => { const fl = e.target.files[0]; e.target.value = ''; if (fl) tplFromXl(fl).catch(err => toast(err.message, 'err')); };
  const drawCl = () => { $('#clList').innerHTML = `<table class="tbl mini">${Object.keys(QC_CL_TITLES).map(k => `<tr><td class="ltr mono">${esc(k)}</td><td>${esc(QC_CL_TITLES[k])}${S().qcCl[k] ? ' ' + badge('ویرایش‌شده', 'info') : ''}</td><td class="c">${(QC_CL[k] || []).length}</td><td class="keep"><button class="btn sm" data-ce="${k}">✎</button>${S().qcCl[k] ? ` <button class="btn sm danger" data-cr="${k}">${QC_CL_BUILTIN[k] ? '↺' : '🗑'}</button>` : ''}</td></tr>`).join('')}</table>`;
    $$('[data-ce]', body).forEach(x => x.onclick = () => clEdit(x.dataset.ce)); $$('[data-cr]', body).forEach(x => x.onclick = async () => { delete S().qcCl[x.dataset.cr]; applyKindSettings(S()); await persist(); drawCl(); }); };
  drawCl(); $('#clNew').onclick = () => clEdit(null);
}
function clEdit(code) {
  const isNew = !code;
  const m = openModal(`${modalHead(isNew ? 'چک‌لیست QC جدید' : `چک‌لیست <span class="ltr">${esc(code)}</span>`)}<div class="modal-body"><div class="grid">
    ${isNew ? fld('کد', inpL('ceC', 'CL-' + String(Object.keys(QC_CL_TITLES).length + 1).padStart(2, '0'))) : ''}${fld('عنوان', inp('ceT', isNew ? '' : QC_CL_TITLES[code]), 'span3')}</div><div id="ceG" class="mt"></div>
    <div class="sub">چک‌لیست‌های ثبت‌شده قبلی با آیتم‌های زمان ثبت خود نگهداری می‌شوند.</div></div>
  <div class="modal-foot"><button class="btn primary" id="ceS">ذخیره</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'lg' });
  const g = gridEditor($('#ceG', m), [{ k: 't', label: 'آیتم بازرسی' }, { k: 'c', label: 'معیار پذیرش / مرجع' }], (isNew ? [] : QC_CL[code] || []).map(x => ({ id: uid(), t: x[0], c: x[1] })), { minRows: 5 });
  $('#ceS', m).onclick = async () => { const k = isNew ? vOf('ceC', m).toUpperCase() : code; if (!k || !vOf('ceT', m)) return toast('کد و عنوان لازم است', 'err'); if (isNew && QC_CL_TITLES[k]) return toast('کد تکراری است', 'err');
    S().qcCl[k] = { title: vOf('ceT', m), items: g.read().filter(x => x.t).map(x => [x.t, x.c]) }; applyKindSettings(S()); await persist(); toast('ذخیره شد', 'ok'); closeModal(); route(); };
}
const TPL_COLS = [['sec', 'بخش / Section'], ['n', 'ردیف'], ['fa', 'شرح فارسی'], ['en', 'Item (EN)'], ['ref', 'مرجع / Reference'], ['crit', 'معیار پذیرش'], ['meth', 'روش (V/M/T/D)'], ['ip', 'نقطه (H/W/S/R)'], ['imp', 'اهمیت'], ['per', 'دوره تناوب']];
function tplEdit(src, asCopy) {
  const t = src ? JSON.parse(JSON.stringify(src)) : { id: '', lib: 'USER', grp: 'USER', type: 'check', code: '', fa: '', en: '', hdr: ['Equipment Tag / کد تجهیز', 'Manufacturer / سازنده', 'Serial No. / شماره سریال'], note: '', secs: [{ t: '', it: [] }] };
  if (asCopy) { t.id = ''; t.lib = 'USER'; t.grp = 'USER'; t.code = t.code + '-C'; }
  const rows = (t.secs || []).flatMap(s => s.it.map(it => ({ id: uid(), sec: s.t, ...it })));
  const m = openModal(`${modalHead(t.id ? 'ویرایش الگو' : 'الگوی جدید', t.id ? `<span class="ltr">${esc(t.code)}</span>` : '')}<div class="modal-body"><div class="grid">
    ${fld('کد', inpL('teC', t.code))}${fld('عنوان فارسی', inp('teFa', t.fa), 'span2')}${fld('نوع', sel('teTy', [['check', 'تست‌شیت / چک‌لیست'], ['log', 'جدول ثبت']], t.type))}
    ${fld('عنوان انگلیسی', inpL('teEn', t.en), 'span4')}${fld('فیلدهای سربرگ (هر خط یک فیلد)', txt('teH', (t.hdr || []).join('\n'), 3), 'span2')}${fld('یادداشت / معیار پذیرش کلی', txt('teN', t.note || '', 3), 'span2')}</div>
    <div id="teChk"><div class="sec-title">آیتم‌ها <span class="sub">— ستون «بخش» را برای شروع هر بخش پر کنید؛ ردیف‌های بعدی با بخش خالی در همان بخش می‌مانند</span></div><div id="teG"></div></div>
    <div id="teLog"><div class="sec-title">ستون‌های جدول ثبت (هر خط یک ستون)</div>${txt('teCols', (t.cols || ['No.']).join('\n'), 6)}${fld('تعداد ردیف پیش‌فرض', numInp('teRows', t.rows || 10))}</div>
    ${(t.meas || []).length ? `<div class="sub mt">این الگو ${t.meas.length} جدول اندازه‌گیری دارد که حفظ می‌شود.</div>` : ''}</div>
  <div class="modal-foot"><button class="btn primary" id="teS">ذخیره</button><button class="btn" id="teX">📊 خروجی اکسل آیتم‌ها</button><span class="spacer"></span><button class="btn" data-close>انصراف</button></div>`, { size: 'xl' });
  let prevSec = null; const g = gridEditor($('#teG', m), TPL_COLS.map(([k, l]) => ({ k, label: l, w: ['n', 'meth', 'ip'].includes(k) ? '50px' : ['sec'].includes(k) ? '150px' : '' })), rows.map(r => { const o = { ...r, sec: r.sec !== prevSec ? r.sec : '' }; prevSec = r.sec; return o; }), { minRows: 3 });
  const tog = () => { $('#teChk', m).style.display = vOf('teTy', m) === 'check' ? '' : 'none'; $('#teLog', m).style.display = vOf('teTy', m) === 'log' ? '' : 'none'; }; $('#teTy', m).onchange = tog; tog();
  const collect = () => { const secs = []; let cur = null;
    g.read().forEach((r, i) => { if (r.sec || !cur) { cur = { t: r.sec || '', it: [] }; secs.push(cur); } if (r.fa || r.en) cur.it.push(Object.fromEntries(Object.entries({ n: r.n || String(cur.it.length + 1), fa: r.fa, en: r.en, ref: r.ref, crit: r.crit, meth: r.meth, ip: (r.ip || '').toUpperCase(), imp: r.imp, per: r.per }).filter(([, v]) => v))); });
    return { ...t, code: vOf('teC', m), fa: vOf('teFa', m), en: vOf('teEn', m), type: vOf('teTy', m), hdr: vOf('teH', m).split('\n').map(x => x.trim()).filter(Boolean), note: vOf('teN', m), secs: secs.filter(s => s.it.length), cols: vOf('teCols', m).split('\n').map(x => x.trim()).filter(Boolean), rows: +parseNum(vOf('teRows', m)) || 10 }; };
  $('#teX', m).onclick = () => tplXlExport(collect()).catch(e => toast(e.message, 'err'));
  $('#teS', m).onclick = async () => { const y = collect(); if (!y.code || !(y.fa || y.en)) return toast('کد و عنوان لازم است', 'err'); if (y.type === 'check' && !y.secs.length) return toast('حداقل یک آیتم وارد کنید', 'err');
    if (!y.id) y.id = 'U-' + uid(); S().tsUser = [...S().tsUser.filter(x => x.id !== y.id), y]; await persist(); toast('الگو ذخیره شد', 'ok'); closeModal(); route(); };
}
async function tplXlTemplate() { await tplXlExport({ code: 'NEW-01', fa: 'عنوان الگو', en: 'Template title', secs: [{ t: 'A. مدارک', it: [{ n: '1', fa: 'نمونه آیتم', en: 'Sample item', ref: 'IEC …', crit: 'معیار', meth: 'V', ip: 'W' }] }] }); }
async function tplXlExport(t) {
  const ExcelJS = await xlLoad(), wb = new ExcelJS.Workbook(), ws = xlSheet(wb, 'Template');
  ws.getCell('A1').value = 'Code'; ws.getCell('B1').value = t.code; ws.getCell('A2').value = 'عنوان فارسی'; ws.getCell('B2').value = t.fa; ws.getCell('A3').value = 'Title (EN)'; ws.getCell('B3').value = t.en;
  xlHeader(ws, 5, TPL_COLS.map(x => x[1])); [22, 7, 50, 40, 20, 30, 10, 10, 12, 14].forEach((w, i) => ws.getColumn(i + 1).width = w);
  let r = 6; (t.secs || []).forEach(s => s.it.forEach((it, i) => { const row = ws.getRow(r++); row.values = [i === 0 ? s.t : '', it.n, it.fa, it.en, it.ref, it.crit, it.meth, it.ip, it.imp, it.per]; row.font = XL.font; }));
  await xlSave(wb, `Template_${t.code || 'new'}.xlsx`);
}
async function tplFromXl(file) {
  const ExcelJS = await xlLoad(), wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer()); const ws = wb.worksheets[0];
  const tx = v => { if (v == null) return ''; if (typeof v === 'object') return v.richText ? v.richText.map(x => x.text).join('') : v.result != null ? String(v.result) : v.text || ''; return String(v).trim(); };
  let hr = 0; for (let i = 1; i <= 12; i++) { const vals = []; ws.getRow(i).eachCell({ includeEmpty: true }, (c, j) => vals[j] = tx(c.value)); if (vals.some(v => /شرح|item/i.test(v || ''))) { hr = i; break; } }
  if (!hr) throw new Error('سطر عنوان ستون‌ها یافت نشد؛ از «تمپلیت اکسل الگو» استفاده کنید');
  const map = {}; ws.getRow(hr).eachCell((c, j) => { const v = tx(c.value).toLowerCase(); const k = /بخش|section/.test(v) ? 'sec' : /ردیف|^no/.test(v) ? 'n' : /فارسی|شرح/.test(v) ? 'fa' : /item|\(en\)/.test(v) ? 'en' : /مرجع|ref/.test(v) ? 'ref' : /معیار|criteria/.test(v) ? 'crit' : /روش|meth/.test(v) ? 'meth' : /نقطه|ip|i\.p/.test(v) ? 'ip' : /اهمیت/.test(v) ? 'imp' : /دوره|period/.test(v) ? 'per' : ''; if (k && !map[k]) map[k] = j; });
  const secs = []; let cur = null;
  for (let i = hr + 1; i <= ws.rowCount; i++) { const row = ws.getRow(i), g = k => map[k] ? tx(row.getCell(map[k]).value) : ''; const sec = g('sec'), fa = g('fa'), en = g('en');
    if (sec || !cur) { cur = { t: sec, it: [] }; secs.push(cur); } if (fa || en) cur.it.push(Object.fromEntries(Object.entries({ n: g('n') || String(cur.it.length + 1), fa, en, ref: g('ref'), crit: g('crit'), meth: g('meth'), ip: g('ip').toUpperCase(), imp: g('imp'), per: g('per') }).filter(([, v]) => v))); }
  const code = tx(ws.getCell('B1').value) || file.name.replace(/\.xlsx$/i, '');
  tplEdit({ id: '', lib: 'USER', grp: 'USER', type: 'check', code, fa: tx(ws.getCell('B2').value) || code, en: tx(ws.getCell('B3').value), hdr: ['Equipment Tag / کد تجهیز', 'Location / موقعیت'], note: '', secs: secs.filter(s => s.it.length) }, false);
}

/* ================================================================ contract text & print */
const CTR_VARS = [['no', 'شماره قرارداد'], ['title', 'عنوان'], ['kind', 'نوع قرارداد'], ['signDate', 'تاریخ امضا'], ['project', 'پروژه'], ['customer', 'نام کارفرما'], ['customerNationalId', 'شناسه ملی کارفرما'], ['customerRegNo', 'شماره ثبت'], ['customerEco', 'کد اقتصادی'], ['customerAddress', 'نشانی کارفرما'], ['customerPhone', 'تلفن کارفرما'], ['customerReps', 'صاحبان امضای کارفرما'],
  ['company', 'نام تاپیک'], ['companyNationalId', 'شناسه ملی تاپیک'], ['companyAddress', 'نشانی تاپیک'], ['ourRep', 'نماینده تاپیک'], ['ourRole', 'سمت نماینده'], ['scope', 'نوع خدمات'], ['employer', 'کارفرمای اصلی'], ['duration', 'مدت (ماه)'], ['startDate', 'شروع'], ['endDate', 'پایان'],
  ['amount', 'مبلغ'], ['amountWords', 'مبلغ به حروف'], ['pricingText', 'شرح مبنای قیمت'], ['advancePct', 'درصد پیش‌پرداخت'], ['payDays', 'مهلت پرداخت'], ['vatRate', 'مالیات ٪'], ['milestones', 'مراحل پرداخت'], ['obligations_tapik', 'تعهدات تاپیک'], ['obligations_client', 'تعهدات کارفرما'], ['arbitrator', 'داور'], ['office', 'دفتر']];
const DEFAULT_CTR_TEXT = `بسمه تعالی
# قرارداد {{kind}}
شماره قرارداد: {{no}} — تاریخ: {{signDate}}

## ماده ۱ – طرفین قرارداد
این قرارداد بین {{customer}} به شناسه ملی {{customerNationalId}}، شماره ثبت {{customerRegNo}} و کد اقتصادی {{customerEco}} به نشانی {{customerAddress}} (تلفن {{customerPhone}}) با نمایندگی {{customerReps}} که از این پس «کارفرما» نامیده می‌شود از یک طرف، و {{company}} به شناسه ملی {{companyNationalId}} به نشانی {{companyAddress}} با نمایندگی {{ourRep}} ({{ourRole}}) که از این پس «مشاور» نامیده می‌شود از طرف دیگر، با شرایط زیر منعقد می‌گردد.

## ماده ۲ – موضوع قرارداد
{{title}} شامل {{scope}} در پروژه {{project}} (کارفرمای اصلی: {{employer}}) مطابق شرح خدمات و پیوست‌های این قرارداد.

## ماده ۳ – مدت قرارداد
مدت انجام خدمات {{duration}} ماه شمسی از تاریخ صورت‌جلسه شروع خدمات ({{startDate}}) تا تاریخ {{endDate}} است و با توافق کتبی طرفین قابل تمدید است.

## ماده ۴ – مبلغ قرارداد
مبلغ کل برآوردی قرارداد {{amount}} ریال ({{amountWords}}) بدون احتساب مالیات بر ارزش افزوده است. {{pricingText}}

## ماده ۵ – نحوه پرداخت
- {{advancePct}} درصد مبلغ قرارداد پس از امضا به‌عنوان پیش‌پرداخت پرداخت و به‌تناسب از صورت‌وضعیت‌ها کسر می‌شود.
- صورت‌وضعیت‌ها/صورتحساب‌ها ظرف {{payDays}} روز کاری پس از ارائه پرداخت می‌شود.
- مالیات بر ارزش افزوده ({{vatRate}}٪) طبق قانون به مبالغ اضافه و توسط کارفرما پرداخت می‌شود.
{{milestones}}

## ماده ۶ – تعهدات مشاور
{{obligations_tapik}}

## ماده ۷ – تعهدات کارفرما
{{obligations_client}}

## ماده ۸ – محرمانگی
طرفین متعهد می‌شوند اطلاعات و مدارک فنی و تجاری طرف مقابل را محرمانه تلقی کرده و بدون اجازه کتبی در اختیار اشخاص ثالث قرار ندهند.

## ماده ۹ – فسخ قرارداد
در صورت تخلف هر یک از طرفین از تعهدات قراردادی و عدم رفع آن ظرف ۱۵ روز پس از اخطار کتبی، طرف دیگر حق فسخ قرارداد را خواهد داشت. در صورت فسخ، هزینه خدمات انجام‌شده تا تاریخ فسخ قابل پرداخت است.

## ماده ۱۰ – قوه قاهره
در صورت بروز حوادث قهری خارج از اراده طرفین، تعهدات مربوط تا رفع حادثه معلق می‌شود و مدت تعلیق به مدت قرارداد اضافه می‌گردد.

## ماده ۱۱ – حل اختلاف
اختلافات ابتدا از طریق مذاکره و در صورت عدم حصول نتیجه از طریق داوری {{arbitrator}} حل‌وفصل می‌شود و رأی داور برای طرفین لازم‌الاجراست.

## ماده ۱۲ – نشانی طرفین
نشانی طرفین همان است که در ماده ۱ ذکر شده و هرگونه تغییر باید کتباً اعلام شود؛ مکاتبات ارسالی به نشانی‌های فوق ابلاغ‌شده تلقی می‌شود.

## ماده ۱۳ – نسخ قرارداد
این قرارداد در ۱۳ ماده و پیوست‌ها در دو نسخه متحدالمتن تنظیم و به امضای طرفین رسیده و هر نسخه حکم واحد دارد.`;
function ctrVars(c) {
  const cu = custById(c.customerId) || {}, co = S().company, I = c.info, C = c.commercial, K = kindOf(c), e = ctrEnd(c);
  const list = arr => arr.length ? arr.map((o, i) => `${i + 1}. ${o.title}${oblDue(c, o) ? ' (سررسید: ' + jStr(oblDue(c, o)) + ')' : ''}`).join('\n') : '—';
  const pricing = K.qc ? `نرخ هر بازدید ${fmtMoney(C.ratePerVisit)} ریال و تعداد بازدید برنامه پایه ${C.baseVisits || 0} بازدید (${C.visitsPerMonth || 0} بازدید در ماه) است و کارکرد بر اساس بازدیدهای انجام‌شده محاسبه می‌شود.`
    : K.design ? `مبنای قیمت: ${PRICING[pricingOf(c)]}. ${pricingOf(c) === 'float' ? 'مبلغ فوق سقف قرارداد است و کارکرد بر اساس مدارک تحویلی و فی‌های توافقی محاسبه می‌شود.' : pricingOf(c) === 'hourly' ? 'کارکرد بر اساس نفر-ساعت ثبت‌شده و نرخ تخصص‌ها محاسبه می‌شود.' : 'کارکرد بر اساس پیشرفت مدارک فهرست MDR محاسبه می‌شود.'}` : 'پرداخت بر اساس پیشرفت کار و مراحل پرداخت انجام می‌شود.';
  const ms = (c.milestones || []).length ? 'مراحل پرداخت:\n' + c.milestones.map((x, i) => `${i + 1}. ${x.title}: ${x.pct ? x.pct + '٪' : fmtMoney(x.amount) + ' ریال'}${x.due ? ' – ' + jStr(x.due) : ''}`).join('\n') : '';
  return { no: c.no, title: c.title, kind: K.fa, signDate: jStr(I.signDate) || '____/__/__', project: (proj(c.prj) || {}).nameFa || c.prj, customer: cu.name || ctrName(c), customerNationalId: cu.nationalId || I.contractor.nationalId || '—', customerRegNo: cu.regNo || I.contractor.regNo || '—', customerEco: cu.economicCode || I.contractor.economicCode || '—',
    customerAddress: cu.address || I.contractor.address || '—', customerPhone: cu.phone || I.contractor.phone || '—', customerReps: (I.contractor.reps || []).filter(r => r.name).map(r => r.name + (r.role ? ' (' + r.role + ')' : '')).join(' و ') || '—',
    company: co.nameFa, companyNationalId: co.nationalId || '—', companyAddress: co.address || '—', ourRep: I.our.rep || '—', ourRole: I.our.role || '', scope: I.scope || K.fa, employer: I.employer || '—', duration: I.durationMonths || '—', startDate: jStr(I.startDate) || 'تاریخ صورت‌جلسه شروع', endDate: jStr(e) || '—',
    amount: fmtMoney(C.amount), amountWords: numToFa(+C.amount || 0) + ' ریال', pricingText: pricing, advancePct: C.advancePct || 0, payDays: C.payDays || 10, vatRate: vatOf(c), milestones: ms,
    obligations_tapik: list(c.obligations.filter(o => o.owner === 'tapik' || o.owner === 'both')), obligations_client: list(c.obligations.filter(o => o.owner !== 'tapik')), arbitrator: I.arbitrator || 'مرضی‌الطرفین', office: I.office || '' };
}
function ctrTextHtml(c, text) {
  const v = ctrVars(c);
  const filled = esc(text).replace(/\{\{(\w+)\}\}/g, (m, k) => k in v ? `<span class="fillv">${esc(v[k]).replace(/\n/g, '<br>')}</span>` : m);
  return filled.split('\n').map(l => l.startsWith('# ') ? `<h1>${l.slice(2)}</h1>` : l.startsWith('## ') ? `<h2>${l.slice(3)}</h2>` : l.startsWith('- ') ? `<div style="padding-right:14px">• ${l.slice(2)}</div>` : l.trim() ? `<p style="margin:3px 0;text-align:justify">${l}</p>` : '').join('');
}
const ctrText = c => c.text || kindOf(c).text || DEFAULT_CTR_TEXT;
function wsText(body, c) {
  body.innerHTML = `<div class="two"><div class="card"><h3>متن قرارداد <span class="hint">متغیرهای {{…}} از اطلاعات قرارداد پر می‌شوند</span></h3>${txt('ctTxt', ctrText(c), 28, 'style="width:100%;font-size:12.5px;line-height:1.8"')}
    <div class="row mt"><button class="btn primary" id="ctSave">ذخیره متن این قرارداد</button><button class="btn" id="ctReset">بازگشت به متن الگوی نوع قرارداد</button><button class="btn gold" id="ctPrint">🖨 چاپ قرارداد</button></div>
    <details class="mt"><summary class="sub">فهرست متغیرها</summary><div class="chips">${CTR_VARS.map(([k, l]) => `<span class="tok" data-v="${k}">{{${k}}}<small>${l}</small></span>`).join('')}</div></details></div>
  <div class="card"><h3>پیش‌نمایش</h3><div class="tsview ctrprev" id="ctPrev"></div></div></div>`;
  const pv = () => { $('#ctPrev').innerHTML = ctrTextHtml(c, $('#ctTxt').value); }; $('#ctTxt').oninput = debounce(pv, 300); pv();
  $$('[data-v]', body).forEach(t => t.onclick = () => { const el = $('#ctTxt'), a = el.selectionStart; el.value = el.value.slice(0, a) + `{{${t.dataset.v}}}` + el.value.slice(a); pv(); });
  $('#ctSave').onclick = async () => { c.text = $('#ctTxt').value; await saveCtr(c, 'ویرایش متن قرارداد'); toast('ذخیره شد', 'ok'); };
  $('#ctReset').onclick = async () => { if (!confirm('متن اختصاصی این قرارداد حذف و متن الگو جایگزین شود؟')) return; delete c.text; await saveCtr(c, 'بازگشت متن قرارداد'); route(); };
  $('#ctPrint').onclick = () => printContract(c, $('#ctTxt').value);
}
function printContract(c, text) {
  const I = c.info, cu = custById(c.customerId) || {};
  const annex = [];
  if (c.obligations.length) annex.push(`<h2>پیوست – جدول تعهدات و سررسیدها</h2><table class="g"><tr><th>#</th><th>بند</th><th>تعهد</th><th>مسئول</th><th>سررسید</th></tr>${c.obligations.map((o, i) => `<tr><td class="c">${i + 1}</td><td>${esc(o.clause)}</td><td>${esc(o.title)}</td><td>${esc(OWNER_FA[o.owner] || o.owner)}</td><td class="c">${jStr(oblDue(c, o))}</td></tr>`).join('')}</table>`);
  if ((c.milestones || []).length) annex.push(`<h2>پیوست – مراحل پرداخت</h2><table class="g"><tr><th>#</th><th>مرحله</th><th>درصد</th><th>مبلغ</th><th>موعد</th></tr>${c.milestones.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${esc(x.title)}</td><td class="c">${x.pct || ''}</td><td class="num">${fmtMoney(+x.amount || Math.round((+c.commercial.amount || 0) * (+x.pct || 0) / 100))}</td><td class="c">${jStr(x.due)}</td></tr>`).join('')}</table>`);
  if (kindOf(c).mdr && (c.mdr || []).length) annex.push(`<h2>پیوست – فهرست مدارک (MDR)</h2><table class="g"><tr><th>#</th><th>کد</th><th>عنوان</th><th>نوع</th><th>CBS</th><th>برنامه</th><th>ارزش</th></tr>${c.mdr.map((x, i) => `<tr><td class="c">${i + 1}</td><td class="ltr">${esc(x.code)}</td><td>${esc(x.title)}</td><td>${esc(x.typ)}</td><td>${esc(x.cbs || '')}</td><td class="c">${jStr(x.planned)}</td><td class="num">${fmtMoney(mdrValue(c, x))}</td></tr>`).join('')}</table>`);
  if (kindOf(c).design && (c.design.rates || []).length) annex.push(`<h2>پیوست – فهرست بها</h2><table class="g"><tr><th>نوع مدرک</th><th>واحد</th><th>فی (ریال)</th></tr>${c.design.rates.map(r => `<tr><td>${esc(r.typ)} – ${esc((typ(r.typ) || {}).nameFa || '')}</td><td>${esc(r.unit)}</td><td class="num">${fmtMoney(r.price)}</td></tr>`).join('')}${(c.design.roles || []).filter(r => r.rate).map(r => `<tr><td>نفر-ساعت ${esc(r.role)}</td><td>ساعت</td><td class="num">${fmtMoney(r.rate)}</td></tr>`).join('')}</table>`);
  const sig = `<table class="sig"><tr><td><b>کارفرما</b><br>${esc(cu.name || ctrName(c))}<br>${(I.contractor.reps || []).filter(r => r.name).map(r => esc(r.name) + (r.role ? ' – ' + esc(r.role) : '')).join('<br>')}<br><br>امضا و مهر</td><td><b>مشاور</b><br>${esc(S().company.nameFa)}<br>${esc(I.our.rep || '')}${I.our.role ? ' – ' + esc(I.our.role) : ''}<br><br>امضا و مهر</td></tr></table>`;
  printPage('قرارداد ' + c.no, `<div class="ctrprint">${ctrTextHtml(c, text || ctrText(c)).replace(/<span class="fillv">/g, '<span>')}</div>${sig}${annex.join('')}`, { code: c.no });
}

/* ================================================================ contract-file analyzer */
const FA_NUM = s => faDigits(String(s)).replace(/[٬,]/g, '');
function analyzeContractText(text) {
  const t = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const sents = t.split(/\n+|(?<=[.؛])\s+/).map(x => x.trim()).filter(x => x.length > 12 && x.length < 600);
  const obligWords = /(موظف|متعهد|مکلف|ملزم|باید|تعهد می‌نماید|تعهد می‌کند|خواهد بود|بر عهده|به عهده)/;
  const timeRx = /(ظرف|حداکثر|حداقل|پس از|قبل از|تا)\s*(مدت\s*)?([0-9۰-۹٠-٩]+)\s*(روز کاری|روز|ساعت|هفته|ماه)/;
  const clauseRx = /^(ماده|بند|تبصره)?\s*([0-9۰-۹]+(?:[-–.][0-9۰-۹]+)*(?:\s*[الف-ی])?)\s*[-–:)]/;
  let lastClause = ''; const obl = [], pays = [], lists = [];
  const ownerOf = s => /(مشاور|طرف دوم|تاپیک|بازرس)/.test(s) && !/(کارفرما|پیمانکار|طرف اول)\s*(موظف|متعهد|مکلف)/.test(s) ? 'tapik' : /(کارفرما|پیمانکار|طرف اول)/.test(s) ? 'client' : 'both';
  const baseOf = s => /(امضا|انعقاد|مبادله)/.test(s) ? 'sign' : /(شروع|ابلاغ|صورت‌?\s*جلسه شروع)/.test(s) ? 'start' : /(پایان|خاتمه|اتمام|تحویل موقت)/.test(s) ? 'end' : 'none';
  for (const s of sents) {
    const cm = clauseRx.exec(s); if (cm) lastClause = FA_NUM(cm[2]).replace(/\s+/g, '');
    const hdr = /^ماده\s*([0-9۰-۹]+)/.exec(s); if (hdr) lastClause = FA_NUM(hdr[1]);
    const tm = timeRx.exec(s);
    if (obligWords.test(s) && (tm || /(ارائه|تحویل|پرداخت|معرفی|ارسال|تأمین|تهیه|انجام)/.test(s))) {
      let d = tm ? +FA_NUM(tm[3]) : 0; const unit = tm ? tm[4] : ''; if (unit === 'هفته') d *= 7; if (unit === 'ماه') d *= 30; if (unit === 'ساعت') d = Math.ceil(d / 24);
      obl.push({ clause: lastClause, title: s.replace(clauseRx, '').slice(0, 300), owner: ownerOf(s), base: tm ? baseOf(s) : 'none', days: d, wd: unit === 'روز کاری' });
    }
    if (/(پیش[‌ ]?پرداخت|صورت[‌ ]?حساب|صورت[‌ ]?وضعیت|پرداخت)/.test(s) && /([0-9۰-۹]+)\s*(٪|درصد)/.test(s)) { const pm = /([0-9۰-۹]+)\s*(٪|درصد)/.exec(s); pays.push({ pct: +FA_NUM(pm[1]), title: s.slice(0, 200) }); }
  }
  let cur = null; t.split('\n').map(x => x.trim()).filter(Boolean).forEach(l => {
    if (/(چک[‌ ]?لیست|پیوست|فرم|فهرست)/.test(l) && l.length < 90 && !/^[0-9۰-۹]+[-.)]/.test(l)) { cur = { title: l, items: [] }; lists.push(cur); return; }
    const im = /^([0-9۰-۹]{1,3})\s*[-.)–]\s*(.{6,250})$/.exec(l); if (im && cur) cur.items.push(im[2]);
  });
  const amt = /مبلغ[^0-9۰-۹]{0,40}([0-9۰-۹][0-9۰-۹٬,]{5,})\s*ریال/.exec(t), dur = /مدت[^0-9۰-۹]{0,40}([0-9۰-۹]{1,3})\s*ماه/.exec(t), adv = /([0-9۰-۹]{1,2})\s*(٪|درصد)[^.\n]{0,60}پیش[‌ ]?پرداخت|پیش[‌ ]?پرداخت[^.\n]{0,60}?([0-9۰-۹]{1,2})\s*(٪|درصد)/.exec(t);
  return { obl, pays, lists: lists.filter(x => x.items.length >= 3), amount: amt ? +FA_NUM(amt[1]) : 0, months: dur ? +FA_NUM(dur[1]) : 0, advance: adv ? +FA_NUM(adv[1] || adv[3]) : 0, chars: t.length };
}
function openAnalyzer(c) {
  const d = docById(c.docId), files = d ? d.revisions.flatMap(r => r.files).filter(f => /\.(docx|pdf|txt)$/i.test(f.name)) : [];
  const m = openModal(`${modalHead('📥 تحلیل فایل قرارداد', esc(c.no) + ' — استخراج تعهدات، مهلت‌ها، شرایط پرداخت و چک‌لیست‌های پیوست')}<div class="modal-body">
    <div class="infobox">فایل Word (docx)، PDF متنی یا txt قرارداد را انتخاب کنید. سیستم بندهای دارای تعهد و مهلت، درصدهای پرداخت، مبلغ، مدت و فهرست‌های شماره‌دار پیوست‌ها را پیشنهاد می‌دهد؛ موارد درست را تیک بزنید و اعمال کنید.</div>
    <div class="row mt">${files.length ? sel('anF', files.map(f => [f.path, f.name])) + '<button class="btn" id="anGo">تحلیل فایل سند قرارداد</button>' : ''}<label class="btn" style="cursor:pointer">⬆ انتخاب فایل از رایانه<input type="file" id="anUp" accept=".docx,.pdf,.txt" hidden></label></div>
    <div id="anOut" class="mt"></div></div><div class="modal-foot"><span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'xl' });
  const show = async (res) => {
    const A = analyzeContractText(res.text || ''); const out = $('#anOut', m);
    if (A.chars < 200) { out.innerHTML = '<div class="warnbox">متنی از فایل استخراج نشد (PDF اسکن‌شده؟). فایل Word قرارداد را انتخاب کنید.</div>'; return; }
    out.innerHTML = `<div class="tiles"><div class="tile"><div class="v">${A.obl.length}</div><div class="l">تعهد پیشنهادی</div></div><div class="tile"><div class="v ltr">${fmtMoney(A.amount) || '—'}</div><div class="l">مبلغ یافت‌شده</div></div><div class="tile"><div class="v">${A.months || '—'}</div><div class="l">مدت (ماه)</div></div><div class="tile"><div class="v">${A.advance || '—'}٪</div><div class="l">پیش‌پرداخت</div></div><div class="tile"><div class="v">${A.lists.length}</div><div class="l">فهرست / چک‌لیست پیوست</div></div></div>
    <div class="row">${A.amount ? chk('anA', !c.commercial.amount, 'ثبت مبلغ ' + fmtMoney(A.amount)) : ''}${A.months ? chk('anM', true, 'ثبت مدت ' + A.months + ' ماه') : ''}${A.advance ? chk('anP', true, 'پیش‌پرداخت ' + A.advance + '٪') : ''}</div>
    <div class="sec-title">تعهدات پیشنهادی ${chk('anAll', true, 'انتخاب همه')}</div><div class="tbl-wrap" style="max-height:40vh"><table class="tbl mini"><thead><tr><th></th><th>بند</th><th>متن</th><th>مسئول</th><th>مبنا</th><th>روز</th></tr></thead><tbody>
    ${A.obl.map((o, i) => `<tr><td><input type="checkbox" class="anO" data-i="${i}" checked></td><td><input type="text" class="anC" value="${esc(o.clause)}" style="width:60px"></td><td><textarea class="anT" rows="2" style="width:100%">${esc(o.title)}</textarea></td><td>${sel('', OWNER_KEYS(), o.owner === 'client' ? 'contractor' : o.owner, 'class="anW"')}</td><td>${sel('', Object.entries(OBL_BASES), o.base, 'class="anB"')}</td><td><input type="text" class="anD ltr" value="${o.days || ''}" style="width:45px"></td></tr>`).join('')}</tbody></table></div>
    ${A.lists.length ? `<div class="sec-title">فهرست‌های شماره‌دار (قابل تبدیل به الگوی تست‌شیت / چک‌لیست)</div>${A.lists.map((l, i) => `<details><summary>${chk('anL' + i, false, esc(l.title) + ` (${l.items.length} آیتم)`)}</summary><ol class="sub">${l.items.slice(0, 40).map(x => `<li>${esc(x)}</li>`).join('')}</ol></details>`).join('')}` : ''}
    <div class="row mt"><button class="btn primary" id="anApply">اعمال موارد انتخاب‌شده</button></div>`;
    $('#anAll', m).onchange = e => $$('.anO', m).forEach(x => x.checked = e.target.checked);
    $('#anApply', m).onclick = async () => {
      let n = 0; $$('.anO', m).forEach(x => { if (!x.checked) return; const tr = x.closest('tr'); const b = $('.anB', tr).value, dd = +parseNum($('.anD', tr).value) || 0;
        c.obligations.push({ id: uid(), clause: $('.anC', tr).value, title: $('.anT', tr).value.trim(), owner: $('.anW', tr).value, due: b === 'none' ? { base: 'none' } : { base: b, d: dd }, auto: '', status: 'open', doneDate: '', evidence: '', note: 'از تحلیل فایل قرارداد', dueOverride: '', custom: true }); n++; });
      if (cOf('anA', m)) c.commercial.amount = A.amount; if (cOf('anM', m)) c.info.durationMonths = A.months; if (cOf('anP', m)) c.commercial.advancePct = A.advance;
      let tn = 0; A.lists.forEach((l, i) => { if (!cOf('anL' + i, m)) return; S().tsUser.push({ id: 'U-' + uid(), lib: 'USER', grp: 'USER', type: 'check', code: (c.no + '-L' + (i + 1)).slice(-24), fa: l.title, en: '', hdr: ['Location / موقعیت', 'Equipment / تجهیز'], note: 'ساخته‌شده از قرارداد ' + c.no, secs: [{ t: l.title, it: l.items.map((x, j) => ({ n: String(j + 1), fa: x })) }] }); tn++; });
      await saveCtr(c, `تحلیل فایل قرارداد: ${n} تعهد${tn ? '، ' + tn + ' الگو' : ''}`); toast(`${n} تعهد${tn ? ' و ' + tn + ' الگوی چک‌لیست' : ''} اضافه شد`, 'ok'); closeModal(); go(`ctr/${c.id}/obl`);
    };
  };
  const run = async (q, body) => { $('#anOut', m).innerHTML = '<div class="sub">⏳ در حال استخراج متن…</div>'; try { show(await api('/api/extract?' + q, { method: 'POST', body: body || '' })); } catch (e) { $('#anOut', m).innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; } };
  if ($('#anGo', m)) $('#anGo', m).onclick = () => run('path=' + encodeURIComponent(vOf('anF', m)));
  $('#anUp', m).onchange = e => { const f = e.target.files[0]; if (f) run('name=' + encodeURIComponent(f.name), f); };
}
