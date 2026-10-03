'use strict';
/* =====================================================================
   Task manager: tasks / notes / follow-ups assignable to TAPIK staff
   and customer users, with referral history and results. Customer
   requests and RFIs appear in the same unified list.
   ===================================================================== */
const TASK_STATUS = { todo: ['انجام‌نشده', 'open'], doing: ['در حال انجام', 'info'], review: ['منتظر بررسی / تأیید', 'open'], done: ['انجام شد', 'done'], cancelled: ['لغو', 'void'] };
const TASK_TYPES = { task: '✅ وظیفه', note: '📝 یادداشت', follow: '🔁 پیگیری', visit: '🚗 بازدید', test: '🧪 تست / آزمون', doc: '📄 تهیه / بررسی مدرک', other: '• سایر' };
const taskOpen = t => !['done', 'cancelled'].includes(t.status);
const peopleList = () => (typeof serverCfg !== 'undefined' && serverCfg.people) || (db && db.portal && db.portal.people) || [];
const personName = id => id ? ((peopleList().find(p => p.id === id) || {}).name || '?') : 'تاپیک (بدون مسئول)';
const personSide = id => { const p = peopleList().find(x => x.id === id); return p ? (p.role === 'customer' ? 'client' : 'tapik') : 'tapik'; };
function nextTaskNo() { const n = Math.max(0, ...(db.tasks || []).map(t => +String(t.no || '').replace(/\D/g, '') || 0)) + 1; return 'TSK-' + String(n).padStart(4, '0'); }
function peopleFor(c) { return peopleList().filter(p => p.active !== false && (p.role !== 'customer' || (c && p.customerId === c.customerId && (!(p.contractIds || []).length || p.contractIds.includes(c.id))))); }
const peopleOpts = c => [['', 'تاپیک (بدون مسئول مشخص)'], ...peopleFor(c).map(p => [p.id, (p.role === 'customer' ? '👤 ' : '🏢 ') + p.name])];

/* unified items: tasks + customer requests + pending RFIs */
function unifiedItems() {
  const out = [];
  (db.tasks || []).forEach(t => out.push({ kind: 'task', id: t.id, no: t.no, title: t.title, type: TASK_TYPES[t.type] || '', c: ctrById(t.contractId), status: t.status, open: taskOpen(t), due: t.due, assignee: t.assignee || '', from: t.createdByName, side: t.side, pri: t.priority, upd: t.updated, obj: t }));
  db.contracts.forEach(c => {
    (c.requests || []).forEach(q => out.push({ kind: 'req', id: q.id, no: q.serial, title: `${q.rtype} – ${q.title}`, type: q.drq ? '📄 DRQ' : '🎫 درخواست', c, status: { open: 'todo', answered: 'review', scheduled: 'doing', progress: 'doing', done: 'done', closed: 'done', cancelled: 'cancelled' }[q.status] || 'todo', open: reqOpen(q), due: q.scheduled || q.wanted, assignee: q.assignee || '', from: q.by, side: q.source === 'portal' ? 'client' : 'tapik', pri: q.priority, upd: q.created, obj: q }));
    (c.rfis || []).filter(r => !r.cancelled).forEach(r => out.push({ kind: 'rfi', id: r.id, no: r.serial, title: `${r.callout ? 'بازدید خارج از نوبت' : 'RFI'} – ${r.activity}`, type: r.callout ? '🚨 خارج از نوبت' : '📨 RFI', c, status: r.result && r.result.outcome ? 'done' : 'todo', open: !(r.result && r.result.outcome), due: r.propDate, assignee: r.assignee || '', from: r.by || '', side: r.source === 'portal' ? 'client' : 'tapik', pri: r.callout ? 'high' : 'normal', upd: r.created, obj: r }));
  });
  return out;
}
let tfilt = Object.assign({ who: 'mine', ctr: '', st: 'open', q: '', view: 'list', src: '' }, typeof lsGet === 'function' ? lsGet('tfilt', {}) : {});
function renderTasks(main) {
  const me = (serverCfg.user || {}).id, t0 = todayIso();
  const all = unifiedItems();
  const list = all.filter(x => (tfilt.who === 'all' || (tfilt.who === 'mine' ? x.assignee === me : tfilt.who === 'unassigned' ? !x.assignee : tfilt.who === 'created' ? x.kind === 'task' && x.obj.createdBy === me : tfilt.who === 'client' ? x.side === 'client' : x.assignee === tfilt.who))
    && (!tfilt.ctr || (x.c && x.c.id === tfilt.ctr)) && (!tfilt.src || x.kind === tfilt.src) && (tfilt.st === 'all' || (tfilt.st === 'open' ? x.open : x.status === tfilt.st))
    && (!tfilt.q || (x.no + ' ' + x.title).toLowerCase().includes(tfilt.q.toLowerCase())))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const mine = all.filter(x => x.assignee === me && x.open).length, un = all.filter(x => !x.assignee && x.open).length, late = all.filter(x => x.open && x.due && x.due < t0).length, fromC = all.filter(x => x.side === 'client' && x.open).length;
  const o = (v, l, cur) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`;
  main.innerHTML = `<div class="tiles"><div class="tile" data-w="mine" style="cursor:pointer"><div class="v">${mine}</div><div class="l">ارجاع‌شده به من (باز)</div></div><div class="tile warn" data-w="unassigned" style="cursor:pointer"><div class="v">${un}</div><div class="l">بدون مسئول</div></div>
    <div class="tile" data-w="client" style="cursor:pointer"><div class="v">${fromC}</div><div class="l">از طرف مشتری (باز)</div></div><div class="tile bad"><div class="v">${late}</div><div class="l">سررسید گذشته</div></div></div>
  <div class="toolbar"><button class="btn primary" id="tkNew">＋ وظیفه / یادداشت جدید</button>
    <select id="tfW">${o('mine', 'ارجاع‌شده به من', tfilt.who)}${o('created', 'ایجادشده توسط من', tfilt.who)}${o('unassigned', 'بدون مسئول', tfilt.who)}${o('client', 'از طرف مشتری', tfilt.who)}${o('all', 'همه', tfilt.who)}${peopleList().map(p => o(p.id, '→ ' + p.name, tfilt.who)).join('')}</select>
    <select id="tfC"><option value="">همه قراردادها</option>${db.contracts.map(c => o(c.id, c.no, tfilt.ctr)).join('')}</select>
    <select id="tfS">${o('open', 'باز', tfilt.st)}${o('all', 'همه وضعیت‌ها', tfilt.st)}${Object.entries(TASK_STATUS).map(([k, v]) => o(k, v[0], tfilt.st)).join('')}</select>
    <select id="tfK"><option value="">همه منابع</option>${o('task', 'وظایف', tfilt.src)}${o('req', 'درخواست‌های مشتری', tfilt.src)}${o('rfi', 'RFI / بازدید خارج از نوبت', tfilt.src)}</select>
    <input type="text" id="tfQ" placeholder="جستجو…" value="${esc(tfilt.q)}" style="width:160px"><span class="spacer"></span>
    <button class="btn sm ${tfilt.view === 'list' ? 'primary' : ''}" data-v="list">☰ فهرست</button><button class="btn sm ${tfilt.view === 'board' ? 'primary' : ''}" data-v="board">▦ تابلو</button></div>
  <div id="tkBody"></div>`;
  const row = x => `<tr data-k="${x.kind}" data-id="${x.id}" data-c="${x.c ? x.c.id : ''}" class="${x.open && x.due && x.due < t0 ? 'od' : ''}"><td class="ltr mono">${esc(x.no || '')}</td><td>${esc(x.type)}</td><td class="wide">${esc(x.title)}${x.kind === 'task' && (x.obj.thread || []).length ? ` <span class="sub">💬${x.obj.thread.length}</span>` : ''}</td><td class="ltr sub">${x.c ? esc(x.c.no) : '—'}</td>
    <td>${x.side === 'client' ? badge('👤 ' + (x.from || 'مشتری'), 'info') : `<span class="sub">${esc(x.from || '')}</span>`}</td><td onclick="event.stopPropagation()">${sel('', peopleOpts(x.c), x.assignee, `class="tk-as" style="max-width:170px"`)}</td>
    <td class="ltr ${x.open && x.due && x.due < t0 ? 'overdue' : ''}">${jStr(x.due)}</td><td>${badge(REQ_PRIORITY[x.pri] || '', ['high', 'critical'].includes(x.pri) ? 'bad' : '')}</td><td class="keep">${badge(...TASK_STATUS[x.status])}</td></tr>`;
  const body = $('#tkBody');
  if (tfilt.view === 'board') body.innerHTML = `<div class="board">${Object.entries(TASK_STATUS).filter(([k]) => tfilt.st === 'all' || k !== 'cancelled').map(([k, v]) => `<div class="bcol" data-st="${k}"><div class="bh">${v[0]} <span class="sub">${list.filter(x => x.status === k).length}</span></div>
    ${list.filter(x => x.status === k).map(x => `<div class="bcard" draggable="${x.kind === 'task'}" data-k="${x.kind}" data-id="${x.id}" data-c="${x.c ? x.c.id : ''}"><div class="sub ltr">${esc(x.no || '')} · ${esc(x.type)}</div><div>${esc(x.title)}</div><div class="sub">${esc(personName(x.assignee))}${x.due ? ' · <span class="ltr ' + (x.open && x.due < t0 ? 'overdue' : '') + '">' + jStr(x.due) + '</span>' : ''}</div></div>`).join('')}</div>`).join('')}</div>`;
  else body.innerHTML = list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>شماره</th><th>نوع</th><th>عنوان</th><th>قرارداد</th><th>از طرف</th><th>مسئول (ارجاع)</th><th>مهلت</th><th>اولویت</th><th>وضعیت</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>` : '<div class="card empty">موردی نیست.</div>';
  const openItem = el => { const k = el.dataset.k, id = el.dataset.id, c = ctrById(el.dataset.c); if (k === 'task') openTask(id); else if (k === 'req') openRequest(c, id); else if (k === 'rfi') openRfi(c, id); };
  $$('tbody tr, .bcard', body).forEach(el => el.onclick = () => openItem(el));
  $$('.tk-as', body).forEach(s => s.onchange = async () => { const tr = s.closest('tr'), x = all.find(y => y.id === tr.dataset.id && y.kind === tr.dataset.k); await assignItem(x, s.value, ''); route(); });
  $$('.bcard[draggable=true]', body).forEach(el => el.ondragstart = e => e.dataTransfer.setData('text/plain', el.dataset.id));
  $$('.bcol', body).forEach(col => { col.ondragover = e => e.preventDefault(); col.ondrop = async e => { e.preventDefault(); const t = (db.tasks || []).find(y => y.id === e.dataTransfer.getData('text/plain')); if (!t || t.status === col.dataset.st) return; taskLog(t, 'وضعیت', TASK_STATUS[t.status][0] + ' → ' + TASK_STATUS[col.dataset.st][0]); t.status = col.dataset.st; t.updated = nowIso(); await persist(); route(); }; });
  const setF = (k, v) => { tfilt[k] = v; lsSet('tfilt', tfilt); route(); };
  $('#tfW').onchange = e => setF('who', e.target.value); $('#tfC').onchange = e => setF('ctr', e.target.value); $('#tfS').onchange = e => setF('st', e.target.value); $('#tfK').onchange = e => setF('src', e.target.value);
  $('#tfQ').oninput = debounce(e => setF('q', e.target.value), 400);
  $$('[data-v]', main).forEach(b => b.onclick = () => setF('view', b.dataset.v)); $$('[data-w]', main).forEach(b => b.onclick = () => setF('who', b.dataset.w));
  $('#tkNew').onclick = () => openTask(null, { contractId: tfilt.ctr });
}
function taskLog(t, action, detail = '') { (t.history = t.history || []).push({ at: nowIso(), by: (serverCfg.user || {}).name || '', action, detail }); }
async function assignItem(x, to, note) {
  const o = x.obj, from = o.assignee || '';
  if (from === to) return;
  o.assignee = to; o.assigneeName = to ? personName(to) : '';
  if (x.kind === 'task') { taskLog(o, 'ارجاع', `${personName(from)} → ${personName(to)}${note ? ' — ' + note : ''}`); if (personSide(to) === 'client') o.shared = true; o.updated = nowIso(); }
  else { (o.assignLog = o.assignLog || []).push({ at: nowIso(), by: (serverCfg.user || {}).name || '', from, to, note }); }
  await persist();
  if (to) notifyUser(to, `ارجاع: ${x.no || ''} ${x.title}`, `${(serverCfg.user || {}).name || ''} مورد زیر را به شما ارجاع داد:\n\n${x.no || ''} — ${x.title}${x.c ? '\nقرارداد: ' + x.c.no : ''}${note ? '\n\nیادداشت: ' + note : ''}`, x.c ? x.c.id : '');
  toast('ارجاع شد به ' + personName(to), 'ok');
}
function notifyUser(userId, subject, text, contractId) { if (!serverCfg.online) return; saveChain.then(() => api('/api/notify-user', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, subject, text, contractId }) })).catch(() => {}); }
function openTask(id, preset = {}) {
  const isNew = !id, src = isNew ? null : (db.tasks || []).find(t => t.id === id); if (!isNew && !src) return;
  const me = serverCfg.user || {};
  const t = isNew ? { id: uid(), no: '', title: preset.title || '', desc: '', type: preset.type || 'task', contractId: preset.contractId || '', priority: 'normal', status: 'todo', due: '', assignee: preset.assignee ?? me.id ?? '', shared: false, thread: [], history: [], result: '', createdBy: me.id, createdByName: me.name, side: 'tapik', link: preset.link || null } : src;
  let pending = [];
  const c0 = ctrById(t.contractId);
  const m = openModal(`${modalHead(isNew ? 'وظیفه / یادداشت جدید' : `<span class="ltr mono">${esc(t.no)}</span> ${esc(t.title)}`, isNew ? '' : `ایجاد: ${esc(t.createdByName || '')}${t.side === 'client' ? ' (مشتری)' : ''} · ${stamp(t.created)}`, !isNew ? badge(...TASK_STATUS[t.status]) : '')}
  <div class="modal-body"><div class="grid">
    ${fld('نوع', sel('tkT', Object.entries(TASK_TYPES), t.type))}${fld('عنوان <span class="req">*</span>', inp('tkTi', t.title), 'span3')}
    ${fld('قرارداد', sel('tkC', [['', '— عمومی / داخلی —'], ...db.contracts.map(c => [c.id, c.no + ' – ' + c.title.slice(0, 30)])], t.contractId))}${fld('مسئول (ارجاع به)', sel('tkA', peopleOpts(c0), t.assignee || ''), 'span2')}${fld('مهلت', jdInp('tkD', t.due))}
    ${fld('اولویت', sel('tkP', Object.entries(REQ_PRIORITY), t.priority))}${fld('وضعیت', sel('tkS', Object.entries(TASK_STATUS).map(([k, v]) => [k, v[0]]), t.status))}${fld('نمایش به مشتری', chk('tkSh', t.shared, '👁 در پورتال مشتری دیده شود'), 'span2')}
    ${fld('شرح', txt('tkDe', t.desc, 3), 'span4')}${!isNew ? fld('نتیجه / گزارش انجام', txt('tkR', t.result || '', 2), 'span4') : ''}</div>
  ${!isNew ? `<div class="sec-title">گفتگو، یادداشت‌ها و پیوست‌ها</div><div class="thread">${(t.thread || []).map(x => `<div class="msg ${x.customer ? 'cust' : 'us'}"><div class="sub">${esc(x.by)} · ${stamp(x.at)}</div><div>${esc(x.text).replace(/\n/g, '<br>')}</div><div class="mfiles">${(x.files || []).map(f => fileRow(f)).join('')}</div></div>`).join('') || '<div class="sub">—</div>'}</div>` : ''}
  ${fld(isNew ? 'پیوست' : 'یادداشت / پیام جدید', (isNew ? '' : txt('tkM', '', 2)) + '<div id="tkPf"></div>' + dropZone('tkdz'), 'full')}
  ${!isNew && (t.history || []).length ? `<details class="mt"><summary class="sub">سابقه ارجاع و تغییرات (${t.history.length})</summary><table class="tbl mini">${t.history.slice().reverse().map(h => `<tr><td class="ltr sub">${stamp(h.at)}</td><td>${esc(h.by)}</td><td>${esc(h.action)}</td><td class="sub">${esc(h.detail)}</td></tr>`).join('')}</table></details>` : ''}</div>
  <div class="modal-foot"><button class="btn primary" id="tkSave">${isNew ? 'ثبت' : 'ذخیره'}</button>${!isNew && taskOpen(t) ? '<button class="btn gold" id="tkDone">✔ انجام شد</button>' : ''}${!isNew ? '<button class="btn danger" id="tkDel">حذف</button>' : ''}<span class="spacer"></span><button class="btn" data-close>بستن</button></div>`, { size: 'lg' });
  $$('.mfiles', m).forEach(el => bindFileRows(el));
  $('#tkC', m).onchange = () => { const cur = vOf('tkA', m); $('#tkA', m).outerHTML = sel('tkA', peopleOpts(ctrById(vOf('tkC', m))), cur); };
  const drawP = () => { $('#tkPf', m).innerHTML = pending.map(f => `<div class="att"><span>⏳</span><span class="nm">${esc(f.name)}</span></div>`).join(''); };
  bindDrop(m, 'tkdz', f => { pending.push(...f); drawP(); });
  const save = async (done) => {
    const title = vOf('tkTi', m), due = jOf('tkD', m); if (!title) return toast('عنوان را وارد کنید', 'err'); if (due === null) return toast('تاریخ نامعتبر', 'err');
    const to = vOf('tkA', m), st = done ? 'done' : vOf('tkS', m);
    if (isNew) { t.no = nextTaskNo(); t.created = nowIso(); (db.tasks = db.tasks || []).push(t); taskLog(t, 'ایجاد', personName(to)); }
    else { if (st !== t.status) taskLog(t, 'وضعیت', TASK_STATUS[t.status][0] + ' → ' + TASK_STATUS[st][0]); if (to !== (t.assignee || '')) taskLog(t, 'ارجاع', `${personName(t.assignee)} → ${personName(to)}`); }
    const reassigned = isNew ? !!to && to !== me.id : to !== (src.assignee || '');
    Object.assign(t, { title, due, type: vOf('tkT', m), contractId: vOf('tkC', m), priority: vOf('tkP', m), status: st, desc: vOf('tkDe', m), shared: cOf('tkSh', m) || personSide(to) === 'client', assignee: to, assigneeName: to ? personName(to) : '', updated: nowIso() });
    if (!isNew) t.result = vOf('tkR', m);
    const text = isNew ? '' : vOf('tkM', m);
    const files = pending.length ? await uploadMany(`_Tasks/${sanitize(t.no)}`, pending, '') : [];
    if (text || files.length) t.thread.push({ id: uid(), at: nowIso(), by: me.name || '', byId: me.id, customer: false, text, files });
    await persist();
    if (reassigned && to) notifyUser(to, `ارجاع: ${t.no} ${t.title}`, `${me.name || ''} این مورد را به شما ارجاع داد:\n\n${t.no} — ${t.title}\n${t.desc || ''}${due ? '\nمهلت: ' + jStr(due) : ''}`, t.contractId);
    else if ((text || done) && t.createdBy && t.createdBy !== me.id) notifyUser(t.createdBy, `${done ? 'انجام شد' : 'پیام جدید'}: ${t.no} ${t.title}`, `${me.name || ''}: ${done ? 'این مورد انجام شد.' : ''}\n${text || t.result || ''}`, t.contractId);
    toast('ذخیره شد', 'ok'); closeModal(); route();
  };
  $('#tkSave', m).onclick = () => save(false);
  if ($('#tkDone', m)) $('#tkDone', m).onclick = () => save(true);
  if ($('#tkDel', m)) $('#tkDel', m).onclick = async () => { if (!confirm('این مورد حذف شود؟')) return; db.tasks = db.tasks.filter(x => x.id !== t.id); await persist(); closeModal(); route(); };
}
function myTasksCard() {
  const me = (serverCfg.user || {}).id, t0 = todayIso(); const list = unifiedItems().filter(x => x.open && (x.assignee === me || (!x.assignee && x.side === 'client'))).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')).slice(0, 12);
  return `<div class="card"><h3>✅ وظایف من و موارد بدون مسئول از مشتری <a href="#tasks" class="hint">همه ›</a></h3>${list.length ? `<table class="tbl mini">${list.map(x => `<tr data-tk="${x.kind}:${x.id}:${x.c ? x.c.id : ''}" style="cursor:pointer" class="${x.due && x.due < t0 ? 'od' : ''}"><td class="ltr sub">${esc(x.no || '')}</td><td>${esc(x.type)}</td><td>${esc(x.title)}</td><td class="ltr">${jStr(x.due)}</td><td>${x.assignee ? '' : badge('بدون مسئول', 'open')}</td></tr>`).join('')}</table>` : '<div class="sub">موردی نیست ✓</div>'}</div>`;
}
function bindMyTasks(root) { $$('[data-tk]', root).forEach(tr => tr.onclick = () => { const [k, id, cid] = tr.dataset.tk.split(':'); const c = ctrById(cid); if (k === 'task') openTask(id); else if (k === 'req') openRequest(c, id); else openRfi(c, id); }); }
