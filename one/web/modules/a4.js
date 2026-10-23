// SPDX-License-Identifier: Apache-2.0
UI.view('a4', 'جلسات و مصوبات', async (el, [id]) => {
  if (id) {
    const m = await UI.api('GET', '/a4/meetings/' + id);
    el.innerHTML = '<div class="card"><h3>' + UI.esc(m.title) + ' — ' + UI.jd(m.date) + '</h3><p>' + UI.esc(m.agenda || '') + '</p><pre>' + UI.esc(m.minutes || '') + '</pre></div>';
    el.append(UI.table([['text', 'مصوبه'], ['owner_name', 'مسئول'], ['due', 'مهلت', 'date'], ['status', 'وضعیت', 'html', r => r.status === 'done' ? '<span class="ok">انجام شد</span>' : 'باز']], m.resolutions, r => r.status === 'open' && UI.form('نتیجه مصوبه', [['result', 'نتیجه', 'textarea']], async v => { await UI.api('POST', '/a4/resolutions/' + r.id + '/close', v); location.reload(); })));
    if (UI.can('meetings.write')) {
      const people = await UI.api('GET', '/people').catch(() => []);
      const b1 = document.createElement('button'); b1.textContent = 'ثبت صورتجلسه'; b1.onclick = () => UI.form('صورتجلسه', [['minutes', 'متن', 'textarea']], async v => { await UI.api('POST', '/a4/meetings/' + id + '/minutes', v); location.reload(); }, m);
      const b2 = document.createElement('button'); b2.textContent = 'افزودن مصوبه'; b2.onclick = () => UI.form('مصوبه', [['text', 'متن'], ['owner', 'مسئول', 'select', people.map(p => [p.id, p.name])], ['due', 'مهلت', 'date']], async v => { await UI.api('POST', '/a4/meetings/' + id + '/resolutions', v); location.reload(); });
      const r = document.createElement('div'); r.className = 'row'; r.append(b1, b2); el.prepend(r);
    }
    return;
  }
  const rows = await UI.api('GET', '/a4/meetings');
  if (UI.can('meetings.write')) { const b = document.createElement('button'); b.textContent = 'جلسه جدید'; b.onclick = () => UI.form('جلسه جدید', [['title', 'عنوان'], ['date', 'تاریخ', 'date'], ['place', 'محل'], ['agenda', 'دستور جلسه', 'textarea']], async v => { const r = await UI.api('POST', '/a4/meetings', v); location.hash = '#/a4/' + r.id; }); el.append(b); }
  el.append(UI.table([['no', 'شماره', 'num'], ['title', 'عنوان'], ['date', 'تاریخ', 'date'], ['status', 'وضعیت']], rows, r => location.hash = '#/a4/' + r.id));
}, { group: 'ارتباطات و اتوماسیون اداری', perm: 'meetings.read' });
