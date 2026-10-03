import sys, re
from playwright.sync_api import sync_playwright
S = sys.argv[1]; B = 'http://localhost:8800'; errs = []
def top(pg): return pg.locator('.overlay').last
def close_all(pg):
    while pg.locator('.overlay').count(): pg.locator('.overlay').last.locator('.modal-foot [data-close]').last.click(); pg.wait_for_timeout(200)
J = lambda pg, e: pg.evaluate(e)
with sync_playwright() as p:
    b = p.chromium.launch(); st = b.new_context(viewport={'width': 1480, 'height': 950}); A = st.new_page()
    A.on('pageerror', lambda e: errs.append(str(e))); A.on('dialog', lambda d: d.accept()); st.on('page', lambda np: np.close() if np != A else None)
    A.goto(B + '/'); A.wait_for_url('**/login'); A.fill('#u', 'admin'); A.fill('#p', 'Admin#12345'); A.click('#b'); A.wait_for_timeout(1500)
    cust = J(A, 'db.customers[0].id')
    def newctr(kind, title, amt, pricing):
        A.goto(B + '/#ctr'); A.wait_for_timeout(500); A.click('#bNewCtr'); A.wait_for_timeout(300)
        A.select_option('#nKind', kind); A.select_option('#nPrj', 'YZM'); A.select_option('#nCust', cust); A.fill('#nTitle', title); A.fill('#nAmt', amt)
        if pricing: A.select_option('#nPricing', pricing)
        A.click('#nSave'); A.wait_for_timeout(1200); return A.url.split('/')[-2]
    # ---- hourly
    h = newctr('design', 'مهندسی ساعتی', '500,000,000', 'hourly')
    A.goto(B + f'/#ctr/{h}/mdr'); A.wait_for_timeout(600); A.click('#dSet'); A.wait_for_timeout(300)
    m = top(A); m.locator('#dsRoles tbody tr:nth-child(1) input[data-k=rate]').fill('2000000'); m.locator('#dsRoles tbody tr:nth-child(2) input[data-k=rate]').fill('1200000'); m.locator('#dsSave').click(); A.wait_for_timeout(1000)
    A.click('#mdrGrid .g-add'); A.fill('#mdrGrid tbody tr:nth-child(1) input[data-k=title]', 'گزارش مطالعات شبکه'); A.fill('#mdrGrid tbody tr:nth-child(1) input[data-k=hours]', '40'); A.select_option('#mdrGrid tbody tr:nth-child(1) select[data-k=role]', 'کارشناس ارشد'); A.click('#mdrSave'); A.wait_for_timeout(900)
    print('tabs', A.eval_on_selector_all('.subtabs button', 'e=>e.map(x=>x.dataset.t)'))
    A.goto(B + f'/#ctr/{h}/hours'); A.wait_for_timeout(600)
    rows = [('1405/07/01', 'علی', 'کارشناس ارشد', '8'), ('1405/07/02', 'رضا', 'کارشناس', '6')]
    for i, r in enumerate(rows, 1):
        A.fill(f'#hGrid tbody tr:nth-child({i}) input[data-k=date]', r[0]); A.fill(f'#hGrid tbody tr:nth-child({i}) input[data-k=person]', r[1]); A.select_option(f'#hGrid tbody tr:nth-child({i}) select[data-k=role]', r[2])
        A.select_option(f'#hGrid tbody tr:nth-child({i}) select[data-k=mdrId]', index=1); A.fill(f'#hGrid tbody tr:nth-child({i}) input[data-k=hrs]', r[3])
    A.click('#hSave'); A.wait_for_timeout(1000)
    A.goto(B + f'/#ctr/{h}/ipc'); A.wait_for_timeout(500); A.click('#ipNew'); A.wait_for_timeout(600); top(A).locator('#ipSub').click(); A.wait_for_timeout(1300)
    A.goto(B + f'/#ctr/{h}/hours'); A.wait_for_timeout(500)
    A.click('#hGrid .g-add'); A.fill('#hGrid tbody tr:nth-child(3) input[data-k=date]', '1405/07/05'); A.fill('#hGrid tbody tr:nth-child(3) input[data-k=person]', 'علی'); A.select_option('#hGrid tbody tr:nth-child(3) select[data-k=role]', 'کارشناس ارشد'); A.fill('#hGrid tbody tr:nth-child(3) input[data-k=hrs]', '4'); A.click('#hSave'); A.wait_for_timeout(1000)
    print('locked rows', A.locator('#hGrid tbody tr[title]').count())
    A.goto(B + f'/#ctr/{h}/ipc'); A.wait_for_timeout(500); A.click('#ipNew'); A.wait_for_timeout(600); top(A).locator('#ipSave').click(); A.wait_for_timeout(1300); close_all(A)
    print('hourly ipcs', J(A, f'(()=>{{const c=ctrById("{h}");return c.ipcs.map(p=>[p.seq,p.status,p.lines.length,ipcTotals(c,p).cur])}})()'))
    # ---- unit pricing: progress change between IPCs
    u = newctr('design', 'طراحی پر داکیومنت ۲', '1,000,000,000', 'unit')
    A.goto(B + f'/#ctr/{u}/mdr'); A.wait_for_timeout(500)
    A.click('#mdrGrid .g-add'); A.fill('#mdrGrid tbody tr:nth-child(1) input[data-k=title]', 'SLD'); A.fill('#mdrGrid tbody tr:nth-child(1) input[data-k=rate]', '100000000'); A.click('#mdrSave'); A.wait_for_timeout(800)
    A.locator('#mdrGrid tbody tr:nth-child(1) .btn.gold').click(); A.wait_for_timeout(1200); close_all(A)
    J(A, f'(async()=>{{const c=ctrById("{u}");const d=docById(c.mdr[0].docId);d.revisions[0].purpose="IFA";await persist();}})()'); A.wait_for_timeout(600)
    A.goto(B + f'/#ctr/{u}/ipc'); A.wait_for_timeout(500); A.click('#ipNew'); A.wait_for_timeout(600); top(A).locator('#ipSub').click(); A.wait_for_timeout(1300)
    # customer review C then new revision IFA then approved A
    J(A, f'''(async()=>{{const c=ctrById("{u}");const d=docById(c.mdr[0].docId);d.revisions[0].review={{code:"C",date:todayIso()}};d.revisions.push({{rev:"01",date:todayIso(),purpose:"IFA",note:"",files:[],review:{{code:"A",date:todayIso()}},trn:""}});d.rev="01";await persist();}})()'''); A.wait_for_timeout(600)
    J(A, f'(async()=>{{const c=ctrById("{u}");c.ipcs[0].status="approved";await persist();}})()'); A.wait_for_timeout(500)
    A.goto(B + f'/#ctr/{u}/ipc'); A.wait_for_timeout(500); A.click('#ipNew'); A.wait_for_timeout(600); top(A).locator('#ipSave').click(); A.wait_for_timeout(1200); close_all(A)
    print('unit ipcs', J(A, f'(()=>{{const c=ctrById("{u}");return c.ipcs.map(p=>[p.seq,p.lines.map(l=>[l.prevPct,l.pct,l.prev,l.cum,l.cur])])}})()'))
    # ---- lump + milestones (non-design) ipc
    g = newctr('tnc', 'راه‌اندازی خط ۶۳', '800,000,000', None)
    A.goto(B + f'/#ctr/{g}/fin'); A.wait_for_timeout(600)
    A.click('#msGrid .g-add'); A.fill('#msGrid tbody tr:nth-child(1) input[data-k=title]', 'تست‌های پست'); A.fill('#msGrid tbody tr:nth-child(1) input[data-k=pct]', '60')
    A.click('#msGrid .g-add'); A.fill('#msGrid tbody tr:nth-child(2) input[data-k=title]', 'تست‌های خط'); A.fill('#msGrid tbody tr:nth-child(2) input[data-k=pct]', '40'); A.click('#msSave'); A.wait_for_timeout(900)
    A.goto(B + f'/#ctr/{g}/ipc'); A.wait_for_timeout(500); A.click('#ipNew'); A.wait_for_timeout(600)
    top(A).locator('#ipTbl tbody tr:nth-child(1) [data-pct]').fill('50'); top(A).locator('#ipTbl tbody tr:nth-child(1) [data-pct]').dispatch_event('change'); A.wait_for_timeout(300)
    print('ms tot', top(A).locator('#ipTot').inner_text().replace('\n', ' | ')); top(A).locator('#ipSave').click(); A.wait_for_timeout(1200); close_all(A)
    print('ms ipc', J(A, f'(()=>{{const c=ctrById("{g}");return c.ipcs.map(p=>ipcTotals(c,p))}})()'))
    A.screenshot(path=f'{S}/v3_20_msipc.png')
    print('ERRORS', errs); b.close()
