import sys, json, re, threading, socketserver, base64, time, openpyxl
from playwright.sync_api import sync_playwright
S = sys.argv[1]; B = 'http://localhost:8800'; errs = []; MAILS = []

# ---------------- tiny SMTP sink (AUTH LOGIN, no TLS)
class H(socketserver.StreamRequestHandler):
    def handle(self):
        w = lambda s: self.wfile.write((s + '\r\n').encode())
        w('220 sink ESMTP'); data = None; cur = {'to': []}
        while True:
            l = self.rfile.readline()
            if not l: break
            l = l.decode('utf8', 'replace').rstrip('\r\n')
            if data is not None:
                if l == '.': cur['data'] = '\n'.join(data); MAILS.append(cur); cur = {'to': []}; data = None; w('250 queued'); continue
                data.append(l); continue
            u = l.upper()
            if u.startswith('EHLO'): w('250-sink'); w('250-AUTH LOGIN PLAIN'); w('250 8BITMIME')
            elif u.startswith('AUTH LOGIN'): w('334 VXNlcm5hbWU6'); self.rfile.readline(); w('334 UGFzc3dvcmQ6'); self.rfile.readline(); w('235 ok')
            elif u.startswith('MAIL'): cur['from'] = l; w('250 ok')
            elif u.startswith('RCPT'): cur['to'].append(re.search(r'<(.+)>', l).group(1)); w('250 ok')
            elif u == 'DATA': data = []; w('354 go')
            elif u == 'QUIT': w('221 bye'); break
            else: w('250 ok')
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 2525), H); srv.daemon_threads = True
threading.Thread(target=srv.serve_forever, daemon=True).start()

def subj(m):
    s = re.search(r'^Subject: (.+)$', m['data'], re.M).group(1)
    return ''.join(base64.b64decode(x).decode() if x else '' for x in re.findall(r'=\?UTF-8\?B\?(.*?)\?=', s)) or s

# ---------------- MDR excel for import
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'MDR'
ws.append(['MDR test']); ws.append([])
ws.append(['Code / کد', 'Title / عنوان مدرک', 'Doc Type / نوع', 'Discipline / دیسیپلین', 'CBS', 'Planned Date / تاریخ برنامه (شمسی)', 'Qty-Sheets / تعداد برگ', 'Unit Rate / فی'])
ws.append(['E-001', 'نقشه تک‌خطی (SLD)', 'DWG', 'E', 'E01', '1405/07/20', 2, ''])
ws.append(['E-002', 'محاسبات سطح مقطع کابل', 'CAL', 'E', 'E02', '1405/07/25', 1, 45000000])
ws.append(['C-001', 'نقشه فونداسیون اینورتر', 'DWG', 'C', 'C01', '1405/08/05', 3, ''])
wb.save(f'{S}/mdr_in.xlsx')

def top(pg): return pg.locator('.overlay').last
def close_all(pg):
    while pg.locator('.overlay').count(): pg.locator('.overlay').last.locator('.modal-foot [data-close]').last.click(); pg.wait_for_timeout(200)
def shot(pg, n): pg.screenshot(path=f'{S}/v3_{n}.png')
def J(pg, e): return pg.evaluate(e)

with sync_playwright() as p:
    b = p.chromium.launch()
    st = b.new_context(viewport={'width': 1480, 'height': 950}, accept_downloads=True); A = st.new_page()
    A.on('pageerror', lambda e: errs.append('A ' + str(e))); A.on('dialog', lambda d: d.accept())
    st.on('page', lambda np: np.close() if np != A else None)
    A.goto(B + '/'); A.wait_for_url('**/login'); A.fill('#u', 'admin'); A.fill('#p', 'Admin#12345'); A.click('#b'); A.wait_for_timeout(1500)
    cust = J(A, 'db.customers[0].id')
    # ---- SMTP settings
    A.goto(B + '/#set/system'); A.wait_for_timeout(1200)
    A.check('#smOn'); A.fill('#smHost', '127.0.0.1'); A.fill('#smPort', '2525'); A.select_option('#smSec', '0'); A.fill('#smPort', '2525'); A.fill('#smUser', 'bot@tapik.ir'); A.fill('#smPass', 'secret'); A.fill('#smFrom', 'bot@tapik.ir')
    A.fill('#nMails', 'staff@tapik.ir'); A.click('#smSave'); A.wait_for_timeout(1200)
    A.fill('#smTo', 'yaghoob@tapik.ir'); A.click('#smTest'); A.wait_for_timeout(2000)
    print('smtp test mails', [(m['to'], subj(m)) for m in MAILS]); shot(A, '01_smtp')
    # ---- contracts: tnc, pm, handover, design
    def newctr(kind, title, amt='1,000,000,000', pricing=None):
        A.goto(B + '/#ctr'); A.wait_for_timeout(500); A.click('#bNewCtr'); A.wait_for_timeout(300)
        A.select_option('#nKind', kind); A.select_option('#nPrj', 'YZM'); A.select_option('#nCust', cust); A.fill('#nTitle', title); A.fill('#nAmt', amt)
        if pricing: A.select_option('#nPricing', pricing)
        A.click('#nSave'); A.wait_for_timeout(1200); return A.url.split('/')[-2]
    tnc = newctr('tnc', 'تست و راه‌اندازی پست ۱۳۲ کیلوولت')
    pm = newctr('pm', 'PM تابلوهای MV نیروگاه')
    ho = newctr('handover', 'تست تحویل و مانیتورینگ نیروگاه ۵ مگاوات')
    ds = newctr('design', 'طراحی نیروگاه ۱۰ مگاوات – پر داکیومنت', '3,000,000,000', 'unit')
    print('contracts', J(A, 'db.contracts.map(c=>c.kind+":"+c.no)'))
    # ---- TNC test sheet TS-HV-01
    A.goto(B + f'/#ctr/{tnc}/tests'); A.wait_for_timeout(500); A.click('#tsNew'); A.wait_for_timeout(500)
    top(A).locator('#tlQ').fill('HV-01'); A.wait_for_timeout(400); top(A).locator('[data-use="TS-HV-01"]').click(); A.wait_for_timeout(700)
    m = top(A); m.locator('#tsTag').fill('CB-132-L1'); m.locator('#tsInst').fill('Megger MIT525 SN123 cal 1405/10')
    m.locator('tr[data-k="0.0"] [data-s=P]').click(); m.locator('tr[data-k="0.1"] [data-s=F]').click(); m.locator('tr[data-k="0.1"] [data-v]').fill('SN mismatch'); m.locator('tr[data-k="0.2"] [data-s=NA]').click()
    print('ts summary', m.locator('#tsSum').inner_text()); shot(A, '02_ts_editor')
    m.locator('#tsSave').click(); A.wait_for_timeout(1500)
    m = top(A); m.locator('#tsAllP').click(); m.locator('#tsOut').select_option('remarks'); m.locator('#tsPunch').click(); A.wait_for_timeout(1500)
    top(A).locator('#tsIssue').click(); A.wait_for_timeout(1500); close_all(A)
    x = J(A, f'(()=>{{const c=ctrById("{tnc}");const t=c.tests[0];return [t.serial,t.status,tsStats(t),c.punch.items.length]}})()'); print('tnc test', x)
    # PV5 with measurement tables + LOG
    A.click('#tsNew'); A.wait_for_timeout(400); top(A).locator('#tlLib').select_option('TAFT'); top(A).locator('#tlQ').fill('LOG-01'); A.wait_for_timeout(300); top(A).locator('[data-use="TS-LOG-01"]').click(); A.wait_for_timeout(600)
    top(A).locator('#tsLog tbody tr:nth-child(1) input[data-c="1"]').fill('TR-01 HV'); top(A).locator('#tsLog tbody tr:nth-child(1) input[data-c="3"]').fill('5000'); top(A).locator('#tsSave').click(); A.wait_for_timeout(1200); close_all(A)
    A.goto(B + f'/#ctr/{ho}/tests'); A.wait_for_timeout(500); A.click('#tsNew'); A.wait_for_timeout(400); top(A).locator('#tlLib').select_option(''); top(A).locator('#tlQ').fill('TS-11'); A.wait_for_timeout(300); top(A).locator('[data-use="PV5-TS-11"]').click(); A.wait_for_timeout(700)
    top(A).locator('table[data-mi="0"] tbody tr:nth-child(1) input[data-c="1"]').fill('5'); top(A).locator('#tsSave').click(); A.wait_for_timeout(1200); shot(A, '03_pv5'); close_all(A)
    A.click('#tsNew'); A.wait_for_timeout(400); top(A).locator('#tlLib').select_option('MON'); A.wait_for_timeout(300); top(A).locator('[data-use="MON-01"]').click(); A.wait_for_timeout(700)
    top(A).locator('#tsAllP').click(); top(A).locator('#tsIssue').click(); A.wait_for_timeout(1300); close_all(A)
    print('handover tests', J(A, f'ctrById("{ho}").tests.map(t=>t.tpl+" "+t.serial+" "+t.status+" "+JSON.stringify(t.meas))'))
    # ---- PM plan
    A.goto(B + f'/#ctr/{pm}/pm'); A.wait_for_timeout(500); A.click('#pmGen'); A.wait_for_timeout(300)
    top(A).locator('#pgE').fill('MV-SWG-01\nMV-SWG-02'); top(A).locator('#pgGo').click(); A.wait_for_timeout(1200)
    print('pm rows', J(A, f'ctrById("{pm}").pmPlan.length'), J(A, f'ctrById("{pm}").pmPlan.slice(0,6).map(p=>p.interval)'))
    A.locator('[data-run]').first.click(); A.wait_for_timeout(700); top(A).locator('#tsAllP').click(); top(A).locator('#tsSave').click(); A.wait_for_timeout(1300); close_all(A)
    shot(A, '04_pm'); print('pm last', J(A, f'ctrById("{pm}").pmPlan.filter(p=>p.last).length'), J(A, f'ctrById("{pm}").tests.map(t=>t.sel)'))
    # ---- design: settings + MDR import
    A.goto(B + f'/#ctr/{ds}/mdr'); A.wait_for_timeout(600); A.click('#dSet'); A.wait_for_timeout(400)
    m = top(A); m.locator('#dsRates .g-add').click(); m.locator('#dsRates tbody tr:nth-child(1) select[data-k=typ]').select_option('DWG'); m.locator('#dsRates tbody tr:nth-child(1) input[data-k=unit]').fill('برگ'); m.locator('#dsRates tbody tr:nth-child(1) input[data-k=price]').fill('50000000')
    m.locator('#dsCbs .g-add').click(); m.locator('#dsCbs tbody tr:nth-child(1) input[data-k=code]').fill('E01'); m.locator('#dsCbs tbody tr:nth-child(1) input[data-k=title]').fill('طراحی برق – نقشه‌ها')
    m.locator('#dsSave').click(); A.wait_for_timeout(1200)
    with A.expect_download() as d: A.click('#mdrTpl')
    d.value.save_as(f'{S}/tpl.xlsx'); print('template downloaded', d.value.suggested_filename)
    A.set_input_files('#mdrImp', f'{S}/mdr_in.xlsx'); A.wait_for_timeout(1500); shot(A, '05_import'); top(A).locator('#imGo').click(); A.wait_for_timeout(1500)
    print('mdr', J(A, f'ctrById("{ds}").mdr.map(x=>[x.code,x.qty,x.rate,x.planned,mdrValue(ctrById("{ds}"),x)])'))
    # create docs for E-001 and E-002, mark issued IFA
    for i in (1, 2):
        A.locator(f'#mdrGrid tbody tr:nth-child({i}) .btn.gold').click(); A.wait_for_timeout(1300); close_all(A); A.wait_for_timeout(300)
    J(A, f'(async()=>{{const c=ctrById("{ds}");c.mdr.filter(x=>x.docId).forEach(x=>{{const d=docById(x.docId);d.revisions[0].purpose="IFA";d.status="Awaiting Reply";}});await persist();}})()'); A.wait_for_timeout(800)
    with A.expect_download() as d: A.click('#mdrExp')
    d.value.save_as(f'{S}/mdr_out.xlsx')
    A.reload(); A.wait_for_timeout(1200); shot(A, '06_mdr')
    print('progress', J(A, f'ctrById("{ds}").mdr.map(x=>mdrProgress(ctrById("{ds}"),x).pct)'), J(A, f'designTotals(ctrById("{ds}"))'))
    A.goto(B + f'/#ctr/{ds}/cbs'); A.wait_for_timeout(600); shot(A, '07_cbs')
    # ---- users with roles
    def mkuser(un, preset):
        A.goto(B + '/#set/users'); A.wait_for_timeout(800); A.click('#uNew'); A.wait_for_timeout(300)
        A.fill('#uName', un); A.fill('#uFull', un + ' کاربر'); A.select_option('#uRole', 'customer'); A.select_option('#uCust', cust); A.fill('#uEmail', un + '@client.ir')
        A.click(f'[data-preset={preset}]'); A.click('#uSave'); A.wait_for_timeout(1200)
        pw = re.search(r'رمز موقت: (\S+)', top(A).locator('pre').inner_text()).group(1); shot(A, '08_user_' + un); close_all(A); return pw
    pw_t = mkuser('tech1', 'tech'); pw_f = mkuser('fin1', 'fin')
    print('user mails', [(m['to'], subj(m)) for m in MAILS if 'client.ir' in str(m['to'])])
    # ---- IPC
    A.goto(B + f'/#ctr/{ds}/ipc'); A.wait_for_timeout(500); A.click('#ipNew'); A.wait_for_timeout(700); shot(A, '09_ipc')
    with A.expect_download() as d: top(A).locator('#ipXl').click()
    d.value.save_as(f'{S}/ipc1.xlsx')
    top(A).locator('#ipSub').click(); A.wait_for_timeout(1500)
    print('ipc', J(A, f'(()=>{{const c=ctrById("{ds}");const p=c.ipcs[0];return [p.serial,p.status,ipcTotals(c,p)]}})()'))
    time.sleep(1); print('mails after ipc submit', [(m['to'], subj(m)) for m in MAILS[-3:]])

    def login(un, pw):
        cx = b.new_context(viewport={'width': 1300, 'height': 950}, accept_downloads=True); C = cx.new_page(); C.on('pageerror', lambda e: errs.append(un + ' ' + str(e))); C.on('dialog', lambda d: d.accept())
        cx.on('page', lambda np: np.close() if np != C else None)
        C.goto(B + '/'); C.wait_for_url('**/login'); C.fill('#u', un); C.fill('#p', pw); C.click('#b'); C.wait_for_timeout(1500)
        C.fill('#pOld', pw); C.fill('#pNew', 'Client#2026x'); C.fill('#pNew2', 'Client#2026x'); C.click('#pSave'); C.wait_for_timeout(1300); return C
    # ---- tech user
    T = login('tech1', pw_t); shot(T, '10_tech_home')
    print('tech nav', T.eval_on_selector_all('#nav button', 'e=>e.map(x=>x.textContent)'), 'todos', T.eval_on_selector_all('.todo .tt', 'e=>e.map(x=>x.textContent)'))
    print('tech view', J(T, '[db.invoices.length, db.contracts.map(c=>[c.kind,(c.ipcs||[]).length,(c.tests||[]).length,JSON.stringify(c.commercial)])]'))
    T.click('.todo:has-text("تست‌شیت")'); T.wait_for_timeout(900); shot(T, '11_tech_test'); top(T).locator('#tsOk').click(); T.wait_for_timeout(1500)
    r = J(T, f'fetch("/api/portal/action",{{method:"POST",headers:{{"X-TAPIK":"1","Content-Type":"application/json"}},body:JSON.stringify({{type:"ipc.decide",contractId:"{ds}",id:"x"}})}}).then(r=>r.status)'); print('tech ipc.decide ->', r)
    T.goto(B + f'/portal/#c/{ds}/overview'); T.wait_for_timeout(700); print('tech design tabs', T.eval_on_selector_all('.subtabs button', 'e=>e.map(x=>x.textContent)'))
    T.click('#xDrq'); T.wait_for_timeout(400); m = top(T); m.locator('#dTi').fill('نقشه سیستم ارتینگ پست'); m.locator('#dTy').select_option('DWG'); m.locator('#dSh').fill('2'); m.locator('#dW').fill('1405/08/15'); m.locator('#dD').fill('نیاز به نقشه جدید ارتینگ'); m.locator('#dS').click(); T.wait_for_timeout(1500)
    # ---- fin user
    Fp = login('fin1', pw_f); shot(Fp, '12_fin_home')
    print('fin nav', Fp.eval_on_selector_all('#nav button', 'e=>e.map(x=>x.textContent)'), 'todos', Fp.eval_on_selector_all('.todo .tt', 'e=>e.map(x=>x.textContent)'))
    print('fin view tests', J(Fp, 'db.contracts.map(c=>(c.tests||[]).length+"/"+(c.visits||[]).length)'), 'docs', J(Fp, 'db.docs.map(d=>d.typ)'))
    Fp.click('.todo:has-text("صورت وضعیت")'); Fp.wait_for_timeout(1000); shot(Fp, '13_fin_ipc')
    with Fp.expect_download() as d: top(Fp).locator('#ipX').click()
    d.value.save_as(f'{S}/ipc_portal.xlsx')
    top(Fp).locator('#ipOk').click(); Fp.wait_for_timeout(1500)
    tf = J(A, f'ctrById("{tnc}").tests[0].docId'); A.reload(); A.wait_for_timeout(1200)
    fpath = J(A, f'(()=>{{const d=docById(ctrById("{tnc}").tests[0].docId);return d?d.docNo:""}})()')
    r = J(Fp, f'fetch("/api/portal/action",{{method:"POST",headers:{{"X-TAPIK":"1","Content-Type":"application/json"}},body:JSON.stringify({{type:"test.sign",contractId:"{tnc}",id:"x"}})}}).then(r=>r.status)'); print('fin test.sign ->', r)
    # ---- staff: DRQ quote, invoice from IPC, activity
    A.goto(B + f'/#ctr/{ds}/req'); A.wait_for_timeout(700); A.locator('tbody tr').first.click(); A.wait_for_timeout(600)
    m = top(A); m.locator('#dqH').fill('24'); m.locator('#dqP').fill('120000000'); m.locator('#dqD').fill('1405/08/20'); m.locator('#dqSend').click(); A.wait_for_timeout(1500)
    T.goto(B + '/portal/#home'); T.wait_for_timeout(1000); T.click('.todo:has-text("پیشنهاد")'); T.wait_for_timeout(900); shot(T, '14_drq'); top(T).locator('#dqOk').click(); T.wait_for_timeout(1500)
    A.reload(); A.wait_for_timeout(1200)
    print('mdr after drq', J(A, f'ctrById("{ds}").mdr.map(x=>x.code+" "+x.title+" "+(x.rate||""))'))
    A.goto(B + f'/#ctr/{ds}/ipc'); A.wait_for_timeout(600); A.locator('tbody tr').first.click(); A.wait_for_timeout(600); top(A).locator('#ipInv').click(); A.wait_for_timeout(700); shot(A, '15_inv'); top(A).locator('#vSave').click(); A.wait_for_timeout(1500); close_all(A)
    print('ipc after inv', J(A, f'ctrById("{ds}").ipcs.map(p=>p.status+" "+(invById(p.invId)||{{}}).no+" "+JSON.stringify(calcInv(invById(p.invId))))'))
    A.goto(B + '/#fin/inv'); A.wait_for_timeout(700); A.select_option('#iT', 'ipc'); A.wait_for_timeout(400); print('inv filter ipc rows', A.locator('#iTbl tbody tr').count()); shot(A, '16_invlist')
    A.goto(B + '/#dash'); A.wait_for_timeout(900); shot(A, '17_dash')
    A.goto(B + f'/#ctr/{tnc}/overview'); A.wait_for_timeout(700); shot(A, '18_tnc_overview')
    time.sleep(1.5)
    print('ALL MAILS', len(MAILS)); [print('  ', m['to'], subj(m)) for m in MAILS]
    print('ERRORS', errs)
    b.close()
