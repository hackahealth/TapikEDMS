import sys, json, re, urllib.request
from playwright.sync_api import sync_playwright
S=sys.argv[1]; B='http://localhost:8800'; errs=[]
def top(pg): return pg.locator('.overlay').last
def close_top(pg): top(pg).locator('.modal-foot [data-close]').click(); pg.wait_for_timeout(250)
def shot(pg,n): pg.screenshot(path=f'{S}/on_{n}.png')
with sync_playwright() as p:
    b=p.chromium.launch()
    st=b.new_context(viewport={'width':1440,'height':950}); A=st.new_page()
    for pg in (A,): pg.on('pageerror', lambda e: errs.append('A '+str(e))); pg.on('dialog', lambda d: d.accept())
    st.on('page', lambda np: np.close() if np!=A else None)
    A.goto(B+'/'); A.wait_for_url('**/login'); A.fill('#u','admin'); A.fill('#p','Admin#12345'); A.click('#b'); A.wait_for_timeout(1500)
    print('staff url', A.url, A.evaluate('[db.contracts.length, db.customers.length, serverCfg.user.role, serverCfg.canOpen]'))
    # QC contract: info + visit + NCR
    A.goto(B+'/#ctr'); A.wait_for_timeout(500); A.click('.card.ctr'); A.wait_for_timeout(400)
    A.click('.subtabs button[data-t=info]'); A.wait_for_timeout(300)
    A.fill('#iSign','1405/07/01'); A.fill('#iStart','1405/07/03'); A.fill('#kName','شرکت پیمانکار نمونه'); A.fill('#ctName','مهندس رابط'); A.fill('#oInsp','یعقوب طیبی'); A.click('#iSave'); A.wait_for_timeout(700); A.click('#iCust'); A.wait_for_timeout(500)
    A.click('.subtabs button[data-t=visits]'); A.wait_for_timeout(300); A.click('#bV'); A.wait_for_timeout(300); A.fill('#vDate','1405/07/03'); A.fill('#vSum','بازرسی شمع‌کوبی'); A.click('#vSave'); A.wait_for_timeout(1200)
    top(A).locator('#vNewNcr').click(); A.wait_for_timeout(300); A.select_option('.overlay:last-of-type #nLevel','major'); top(A).locator('#nDesc').fill('عمق کوبش کمتر از نقشه'); top(A).locator('#nSave').click(); A.wait_for_timeout(1200)
    while A.locator('.overlay').count(): close_top(A)
    # new design contract for same customer
    cust=A.evaluate('db.customers[0].id')
    A.goto(B+'/#ctr'); A.wait_for_timeout(400); A.click('#bNewCtr'); A.wait_for_timeout(300)
    A.select_option('#nKind','design'); A.select_option('#nPrj','YZM'); A.select_option('#nCust',cust); A.fill('#nTitle','طراحی تکمیلی نیروگاه یزدمهر'); A.fill('#nAmt','2,000,000,000'); A.click('#nSave'); A.wait_for_timeout(1200)
    print('design ctr url', A.url)
    A.click('.subtabs button[data-t=mdr]'); A.wait_for_timeout(300)
    A.click('#mdrGrid .g-add'); A.fill('#mdrGrid tbody tr:nth-child(1) input[data-k=title]','نقشه تک‌خطی کلی (SLD)'); A.fill('#mdrGrid tbody tr:nth-child(1) input[data-k=planned]','1405/07/20'); A.click('#mdrSave'); A.wait_for_timeout(800)
    A.click('#mdrGrid tbody tr:nth-child(1) .btn.gold'); A.wait_for_timeout(1500)
    top(A).locator('#dz0In').set_input_files([f'{S}/drawing.pdf']); A.wait_for_timeout(1200)
    docno=A.evaluate('db.docs[db.docs.length-1].docNo'); print('mdr doc', docno)
    while A.locator('.overlay').count(): close_top(A)
    A.click('.subtabs button[data-t=docs]'); A.wait_for_timeout(300); A.click('#bDocTrn'); A.wait_for_timeout(400)
    top(A).locator('#tQ').fill('DWG'); A.wait_for_timeout(300); top(A).locator('input[data-id]').first.check(); top(A).locator('#tSave').click(); A.wait_for_timeout(1500)
    while A.locator('.overlay').count(): close_top(A)
    shot(A,'1_designdocs')
    # user for customer
    A.goto(B+'/#set/users'); A.wait_for_timeout(700); A.click('#uNew'); A.wait_for_timeout(300)
    A.fill('#uName','contractor1'); A.fill('#uFull','مهندس رابط پیمانکار'); A.select_option('#uRole','customer'); A.select_option('#uCust',cust); A.click('#uSave'); A.wait_for_timeout(800)
    txt=top(A).locator('pre').inner_text(); pw=re.search(r'رمز موقت: (\S+)',txt).group(1); print('temp pw ok', bool(pw)); shot(A,'2_user')
    close_top(A)
    # CUSTOMER
    cx=b.new_context(viewport={'width':1300,'height':950}); C=cx.new_page(); C.on('pageerror', lambda e: errs.append('C '+str(e))); C.on('dialog', lambda d: d.accept())
    cx.on('page', lambda np: np.close() if np!=C else None)
    C.goto(B+'/'); C.wait_for_url('**/login'); C.fill('#u','contractor1'); C.fill('#p',pw); C.click('#b'); C.wait_for_timeout(1500)
    print('cust url', C.url)
    C.fill('#pOld',pw); C.fill('#pNew','Contr#2026x'); C.fill('#pNew2','Contr#2026x'); C.click('#pSave'); C.wait_for_timeout(1200)
    shot(C,'3_home'); print('todos', C.eval_on_selector_all('.todo .tt','e=>e.map(x=>x.textContent)'))
    # forbidden checks
    for u in ['/api/db','/api/users','/']:
        r=C.evaluate(f"fetch('{u}',{{credentials:'same-origin'}}).then(r=>r.status+' '+r.url)"); print('cust access',u,r)
    # respond NCR via todo
    C.click('.todo:has-text("NCR")'); C.wait_for_timeout(700)
    top(C).locator('#nRoot').fill('عدم کنترل عمق'); top(C).locator('#nAct').fill('کوبش مجدد شمع‌های ردیف ۱۲'); top(C).locator('#ndzIn').set_input_files([f'{S}/drawing.pdf']); top(C).locator('#nSend').click(); C.wait_for_timeout(1500)
    # confirm visit
    C.goto(B+'/portal/#home'); C.wait_for_timeout(700); C.click('.todo:has-text("صورت‌جلسه")'); C.wait_for_timeout(700); top(C).locator('#cfOk').click(); C.wait_for_timeout(1200)
    # callout RFI
    qc=C.evaluate("db.contracts.find(c=>c.kind==='qc').id"); C.goto(B+f'/portal/#c/{qc}/rfi'); C.wait_for_timeout(600); C.click('#nC'); C.wait_for_timeout(300)
    top(C).locator('#rProp').fill('1405/07/10'); top(C).locator('#rAct').fill('آزمون کابل MV'); top(C).locator('#rLoc').fill('PCC'); top(C).locator('#rdzIn').set_input_files([f'{S}/drawing.pdf']); top(C).locator('#rSend').click(); C.wait_for_timeout(1500)
    print('rfis', C.evaluate("db.contracts.find(c=>c.kind==='qc').rfis.map(r=>r.serial+' '+r.callout)"))
    # calib save
    C.goto(B+f'/portal/#c/{qc}/calib'); C.wait_for_timeout(500); C.fill('#cg tbody tr:nth-child(1) input[data-k=serialNo]','TW-778'); C.click('#cSave'); C.wait_for_timeout(1000)
    # doc review with comment
    C.goto(B+'/portal/#home'); C.wait_for_timeout(600); C.click('.todo:has-text("بررسی")'); C.wait_for_timeout(700)
    top(C).locator('#vCode').select_option('C'); top(C).locator('#vNote').fill('ظرفیت کلید اصلی اصلاح شود'); top(C).locator('#vdzIn').set_input_files([f'{S}/cmt.pdf']); top(C).locator('#vSend').click(); C.wait_for_timeout(1500)
    # request in design contract
    dz=C.evaluate("db.contracts.find(c=>c.kind==='design').id"); C.goto(B+f'/portal/#c/{dz}/req'); C.wait_for_timeout(500); C.click('#nq'); C.wait_for_timeout(300)
    top(C).locator('#qTi').fill('افزودن ترانس کمکی به SLD'); top(C).locator('#qD').fill('لطفاً ترانس ۲۰/۰.۴ کمکی اضافه شود'); top(C).locator('#qS').click(); C.wait_for_timeout(1500)
    C.goto(B+'/portal/#home'); C.wait_for_timeout(700); shot(C,'4_home_after')
    # file access checks
    vis=C.evaluate("db.docs.flatMap(d=>d.revisions.flatMap(r=>r.files.map(f=>f.path)))")
    print('visible files', len(vis))
    r1=C.evaluate(f"fetch(filesUrl({json.dumps(vis[0])})).then(r=>r.status)"); r2=C.evaluate("fetch('/files/SYZ/RPT/x.pdf').then(r=>r.status)"); print('file ok/forbidden', r1, r2)
    # STAFF sees activity
    A.goto(B+'/#dash'); A.reload(); A.wait_for_timeout(1800); shot(A,'5_staffdash')
    print('activity', A.evaluate("db.activity.map(a=>a.type+': '+a.text)"))
    A.evaluate("go('ctr/'+db.contracts.find(c=>c.kind==='design').id+'/req')"); A.wait_for_timeout(600); A.click('#wsBody tbody tr'); A.wait_for_timeout(400)
    top(A).locator('#qReply').fill('در ویرایش بعدی اعمال می‌شود'); top(A).locator('#qSave').click(); A.wait_for_timeout(1200)
    A.evaluate("go('ctr/'+db.contracts.find(c=>c.kind==='qc').id+'/ncr')"); A.wait_for_timeout(500); A.click('#wsBody tbody tr'); A.wait_for_timeout(500); shot(A,'6_ncr_staff'); close_top(A)
    A.evaluate("go('ctr/'+db.contracts.find(c=>c.kind==='qc').id+'/rfi')"); A.wait_for_timeout(500); shot(A,'7_rfi_staff')
    # customer sees answer
    C.goto(B+'/portal/#home'); C.wait_for_timeout(1000); print('todos after', C.eval_on_selector_all('.todo .tt','e=>e.map(x=>x.textContent)'))
    b.close()
print('ERRORS', errs)
