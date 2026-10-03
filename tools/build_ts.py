import sys,os,re,json; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from bidi import fixfa
import docx, pdfplumber
from docx.oxml.ns import qn
UP=(sys.argv[1] if len(sys.argv)>1 else os.path.join(os.path.dirname(os.path.abspath(__file__)),'sources'))+'/'
def cl(s): return re.sub(r'\s+',' ',(s or '').replace('‌','‌')).strip()
def nl(s): return re.sub(r'[ \t]+',' ',(s or '')).strip()
TPL=[]
def item(**k): return {a:b for a,b in k.items() if b not in ('',None,'-')}
# ---------------- TAFT2
d=docx.Document(UP+'Taft2_Test_Sheets_Rev1.docx')
els=[]
for el in d.element.body.iterchildren():
    tag=el.tag.split('}')[1]
    if tag=='tbl':
        tb=docx.table.Table(el,d)
        rows=[]
        for r in tb.rows:
            cells=[];prev=None
            for c in r.cells:
                cells.append(c.text.strip())
            rows.append(cells)
        els.append(('T',rows))
    elif tag=='p':
        t=''.join(x.text or '' for x in el.iter(qn('w:t'))).strip()
        if t: els.append(('P',t))
cur=None
for kind,x in els:
    if kind!='T': continue
    rows=x
    if len(rows)==1 and len(rows[0])==1 and 'TAPIK-TS-' in rows[0][0]:
        parts=[p.strip() for p in rows[0][0].split('\n') if p.strip()]
        code=[p for p in parts if p.startswith('TAPIK-TS-')][0].replace('TAPIK-','')
        cur={'id':code,'lib':'TAFT','grp':code.split('-')[1],'type':'log' if '-LOG-' in code else 'check','code':'TAPIK-'+code,'en':parts[0],'fa':parts[1] if len(parts)>2 else '','hdr':[],'secs':[]}
        TPL.append(cur); continue
    if len(rows)==2 and len(rows[0])==1 and 'TAPIK-TS-REF' in rows[0][0]:
        parts=[p.strip() for p in rows[0][0].split('\n') if p.strip()]
        code=parts[-1].replace('TAPIK-','')
        cur={'id':code,'lib':'TAFT','grp':'REF','type':'ref','code':parts[-1],'en':parts[0],'fa':parts[1],'note':cl(rows[1][0]),'cols':[],'data':[]}
        TPL.append(cur); continue
    if not cur: continue
    h=rows[0]
    if cur['type']=='ref' and not cur['cols']:
        cur['cols']=[cl(c) for c in h]; cur['data']=[[cl(c) for c in r] for r in rows[1:]]; continue
    if h[0].startswith('Project /') and len(h)==4:
        for r in rows:
            for i in (0,2):
                if r[i] and ':' in r[i]: cur['hdr'].append(cl(r[i].rstrip(':').rstrip()))
        continue
    if h[0].startswith('Project /') and len(h)==2:
        for r in rows:
            if r[0].startswith('Acceptance'): cur['note']=cl(r[0].split(':',1)[1])
        continue
    if h[0].startswith('No.') and len(h)==11:
        sec=None
        for r in rows[1:]:
            if len(set(r))==1:
                sec={'t':cl(r[0]),'it':[]}; cur['secs'].append(sec); continue
            if sec is None: sec={'t':'','it':[]}; cur['secs'].append(sec)
            sec['it'].append(item(n=r[0],en=cl(r[1]),fa=cl(r[2]),ref=cl(r[3]),crit=cl(r[4]),meth=cl(r[5]),inst=cl(r[6]),ip=cl(r[7])))
        continue
    if cur['type']=='log' and (h[0].startswith('No.') or h[0].startswith('NCR')) and 'cols' not in cur:
        cur['cols']=[nl(c).replace('\n',' / ') for c in h]
        # dedupe merged columns
        cols=[];
        for c in cur['cols']:
            cols.append(c)
        cur['rows']=min(len(rows)-1,30); continue
    if h[0].startswith('SUMMARY') or h[0].startswith('Executed'): continue
# dedupe merged cells in log cols
for t in TPL:
    if t.get('cols') and t['type']=='log':
        out=[]
        for i,c in enumerate(t['cols']):
            if i and c==t['cols'][i-1]: continue
            out.append(c)
        t['cols']=out
# ---------------- MV switchgear
d=docx.Document(UP+'MV_Switchgear_Test_Checklist.docx')
tabs=[[[c.text.strip() for c in r.cells] for r in t.rows] for t in d.tables]
pre=[t for t in tabs if len(t[0])==5 and 'اهمیت' in t[0][2]][0]
per=[t for t in tabs if len(t[0])==6 and 'دوره' in t[0][2]][0]
def mv(rows,code,fa,en,isper):
    t={'id':code,'lib':'MVSW','grp':'MV','type':'check','code':'TAPIK-'+code,'fa':fa,'en':en,'hdr':['Substation / Switchgear / پست و تابلو','Panel / Feeder Tag / شماره سلول','Manufacturer / سازنده','Type & Serial / نوع و سریال','Rated Voltage & Current / ولتاژ و جریان نامی'],'secs':[]}
    sec=None
    for r in rows[1:]:
        if len(set(r))==1:
            sec={'t':cl(r[0]),'it':[]}; t['secs'].append(sec); continue
        if isper: t['secs'][-1]['it'].append(item(n=r[0],fa=cl(r[1]),per=cl(r[2]),imp=cl(r[3]),crit=cl(r[4]),ref=cl(r[5])))
        else: t['secs'][-1]['it'].append(item(n=r[0],fa=cl(r[1]),imp=cl(r[2]),crit=cl(r[3]),ref=cl(r[4])))
    return t
TPL.append(mv(pre,'MV-PRE','چک‌لیست تست‌های پیش از راه‌اندازی تابلوهای فشار متوسط (SAT)','MV Switchgear Pre-Commissioning / SAT Checklist',False))
TPL.append(mv(per,'MV-PER','چک‌لیست تست‌ها و بازرسی‌های دوره‌ای تابلوهای فشار متوسط (PM)','MV Switchgear Periodic / Maintenance Testing',True))
# ---------------- Monitoring
p=pdfplumber.open(UP+'Solar_Monitoring_Inspection_Checklist.pdf')
secn=[];items={}
for pg in p.pages:
    for tb in pg.extract_tables():
        h=[(c or '').replace('\n',' ') for c in tb[0]]
        if h[:3]==['Sec.','Category','Items']:
            secn=[(r[0],r[1],int(r[2])) for r in tb[1:] if r[0] and r[0].isdigit()]
        if h and h[0]=='No.' and 'Inspection Item' in h[1]:
            last=None
            for r in tb[1:]:
                r=[(c or '').replace('\n',' ').strip() for c in r]
                if r[0].isdigit(): items[int(r[0])]=r; last=int(r[0])
                elif last:
                    for i in (1,2,3):
                        if r[i]: items[last][i]+=' '+r[i]
mon={'id':'MON-01','lib':'MON','grp':'MON','type':'check','code':'TAPIK-CL-2609-02','fa':'چک‌لیست بازرسی فنی و پذیرش سیستم مانیتورینگ نیروگاه خورشیدی','en':'Solar PV Monitoring System — Technical Inspection & Acceptance Checklist',
     'hdr':['Plant Capacity (MW/MWp) / ظرفیت','Location / موقعیت','Employer / Owner / کارفرما','EPC Contractor / پیمانکار','Monitoring System Vendor / تأمین‌کننده سیستم مانیتورینگ','Inspection Type / نوع بازرسی','Inspector(s) / بازرس'],'secs':[]}
n=1
missing=[]
for s,cat,cnt in secn:
    sec={'t':f'{s}. {cat}','it':[]}
    for i in range(n,n+cnt):
        r=items.get(i)
        if not r: missing.append(i); continue
        sec['it'].append(item(n=str(i),en=cl(r[1]),ref=cl(r[2]),meth=cl(r[3])))
    n+=cnt; mon['secs'].append(sec)
TPL.append(mon)
print('monitoring missing',missing,file=sys.stderr)
TPL.append({'id':'MON-NC','lib':'MON','grp':'MON','type':'log','code':'TAPIK-CL-2609-02 §16','fa':'فهرست عدم انطباق‌های سیستم مانیتورینگ','en':'Monitoring Non-Conformity Log','hdr':[],'cols':['No.','Non-Conformity Description (Section / Item) / شرح','Corrective Action Required / اقدام اصلاحی','Responsible Party / Due Date / مسئول و موعد','Closure Verified (Date / Sign) / تأیید رفع'],'rows':10,'note':'P = Pass · F = Fail (ثبت در این فهرست) · N/A'})
# ---------------- 5MW
def fixsp(s):
    s=re.sub(r'(?<=[؀-ۿ]{2}) ([؀-ۿ])(?=[\s):/]|$)',lambda m:m.group(1) if m.group(1)!='و' else ' و',s)
    return s
S5=[];cur=None
for pi,pg in enumerate(p5:=pdfplumber.open(UP+'PV5MW_Test_Sheets.pdf').pages):
    if pi<2: continue
    for t in pg.find_tables():
        rows=[[fixsp(fixfa(c)) for c in r] for r in t.extract()]
        flat=' '.join(' '.join(r) for r in rows)
        top=t.bbox[1]
        m=re.search(r'Doc\. No\.: 5MW-PV-(TS-\d+)',flat)
        if m:
            if cur and cur['id']=='PV5-'+m.group(1): continue
            title=[c for c in rows[0] if c and 'Doc' not in c and 'Third' not in c]
            en=[c for r in rows[1:2] for c in r if c and re.match(r'^[A-Za-z]',c)]
            fa=title[0] if title else ''
            if not en:
                mm=re.search(r'([A-Z][A-Za-z0-9 &\-–/()\.,]+)$',fa)
                if mm: en=[mm.group(1).strip()]; fa=fa[:mm.start()].strip()
            hdr=[]
            for r in rows[2:]:
                for c in r:
                    if c and c not in ('/ / 14','/') and 'نیروگاه خورشیدی' not in c and not c.startswith('('): hdr.append(c)
            cur={'id':'PV5-'+m.group(1),'lib':'PV5','grp':'PV5','type':'check','code':'5MW-PV-'+m.group(1),'fa':fa,'en':en[0] if en else '','hdr':hdr,'secs':[],'meas':[],'note':''}
            S5.append(cur); continue
        if not cur or 'SIMTAN' in flat or ('Page' in flat and 'Doc No' in flat): continue
        above=pg.crop((0,max(0,top-26),pg.width,top)).extract_text() or ''
        above=fixsp(fixfa(above.split('\n')[-1])) if above.strip() else ''
        cont='Page' in above or 'تاریخ تس' in above or above.startswith('Pmax') or above.startswith('انحراف')
        hdr0=[c for c in rows[0] if c]
        num=lambda c: re.fullmatch(r'[0-9۰-۹]+',c or '')
        if 'OK' in hdr0 and 'NOK' in hdr0 or (cont and cur['secs'] and all(len([c for c in r if c])<=2 for r in rows) and any(num(r[-1] if r else '') or any(num(c) for c in r) for r in rows) and not cur['meas']):
            its=[]
            body=rows[1:] if 'OK' in hdr0 else rows
            for r in body:
                cs=[c for c in r if c]
                if not cs: continue
                if num(cs[-1]) and len(cs)>=2: its.append({'n':cs[-1],'fa':' '.join(cs[:-1])})
                elif its: its[-1]['fa']+=' '+' '.join(cs)
            if not its: continue
            if cont and cur['secs']: cur['secs'][-1]['it']+=its
            else: cur['secs'].append({'t':above,'it':its})
            continue
        if 'معیار پذیرش' in flat[:60]:
            cur['note']=(cur['note']+' '+' '.join(c for r in rows for c in r if c).replace('معیار پذیرش:','')).strip(); continue
        if 'نام دستگاه' in flat or 'امضا' in flat or 'Accepted' in flat or 'روابط محاسبه' in flat: 
            if 'روابط محاسبه' in flat: cur['note']=(cur['note']+' '+' | '.join(c for r in rows for c in r if c and 'روابط' not in c)).strip()
            continue
        if len(hdr0)>=3 and hdr0[-1] in ('ردیف',):
            cols=list(reversed(hdr0)); n=sum(1 for r in rows[1:] if any(num(c) for c in r))
            if cont and cur['meas'] and cur['meas'][-1]['cols'][:3]==cols[:3]: cur['meas'][-1]['rows']+=n
            else: cur['meas'].append({'t':above,'cols':cols,'rows':n})
            continue
        if len(hdr0)>=4 and not cont:
            labels=[' '.join(c for c in r if c) for r in rows[1:]]
            labels=[l for l in labels if l and not l.startswith('(') and not re.fullmatch(r'\(?[A-Za-zΩ%°/ ]*\)?',l)]
            cols=list(reversed(hdr0))
            cur['meas'].append({'t':above,'cols':cols,'labels':labels} if labels else {'t':above,'cols':cols,'rows':3})
            continue
        if cont and len(hdr0)<=2 and cur['meas'] and cur['meas'][-1].get('labels') is not None:
            cur['meas'][-1]['labels']+=[' '.join(c for c in r if c) for r in rows if any(r)]
            continue
        # key/value data fields
        for r in rows:
            for c in r:
                if c and not c.startswith('(') and c!='/' and not num(c) and len(c)>2 and '☐' not in c and not re.fullmatch(r'[\d\. A-Za-z/]+',c): cur['hdr'].append(c)
for s in S5:
    s['hdr']=list(dict.fromkeys(s['hdr']))
    if s['id']=='PV5-TS-14': s['type']='log'; s['cols']=s['meas'][0]['cols']; s['rows']=20; s['meas']=[]
    s['meas']=[m for m in s['meas'] if m.get('rows') or m.get('labels')]
    for m in s['meas']:
        m['t']=re.sub(r'^Date:.*$','',m['t'])
    for sc in s['secs']:
        if sc['t'].startswith('Date') or 'Page' in sc['t']: sc['t']=''
TPL+=S5
STD=('Project','Client','Location','EPC','Test Date','محل پروژه','نام پروژه','پیمانکار','کارفرما','تاریخ تست')
for t in TPL:
    hd=[]
    for h in t.get('hdr',[]):
        if h.startswith('Scope note'): t['note']=h.split(':',1)[1].strip(); continue
        if any(h.startswith(x) for x in STD): continue
        hd.append(h)
    t['hdr']=hd
    for m in t.get('meas',[]):
        if 'روابط' in m['t'] or len(re.findall(r'[A-Za-z]',m['t']))>25: m['t']=''
for t in TPL:
    for m in t.get('meas',[]):
        if m.get('labels') is not None:
            m['labels']=[l for l in m['labels'] if l not in ('فازها','—','مقدار','وجود)') and (len(l)<=12 or '→' in l or (len(l)<=30 and not l.endswith(')')))] or None
            if not m['labels']: del m['labels']; m['rows']=3
        m['cols']=[c.replace('N–PE (در صورت','N–PE (در صورت وجود)').replace('ولتاژت پ','ولتاژ تپ') for c in m['cols']]
t11=[t for t in TPL if t['id']=='PV5-TS-11'][0]
t09=[t for t in TPL if t['id']=='PV5-TS-09'][0]; t09['meas'][0]['cols'][0]='اندازه‌گیری'; t09['meas'][0]['labels']=['مقدار (MΩ)']; t09['meas'][0].pop('rows',None)
t11['meas'].insert(2,{'t':'ب-۲) مقاومت اهمی سیم‌پیچ LV','cols':['فاز','2U–2N / 2U–2V (mΩ)','2V–2N / 2V–2W (mΩ)','2W–2N / 2W–2U (mΩ)','حداکثر اختلاف (%)','مقدار FAT تصحیح‌شده (mΩ)','نتیجه'],'labels':['LV']})
t11['note']=(t11.get('note','')+' • تصحیح دما: R75 = Rt × (K + 75) / (K + t) — K = 235 مس، 225 آلومینیوم • گروه برداری با دستگاه TTR تأیید شود.').strip()
t11['hdr']=[h for h in t11['hdr'] if not re.match(r'^2[UVW]',h)]
EN={'PV5-TS-10':'MV Transformer 2.5 MVA – Visual & Mechanical Inspection','PV5-TS-11':'MV Transformer 2.5 MVA – Electrical Tests'}
for t in TPL:
    if t['id'] in EN: t['en']=EN[t['id']]
# ---------------- output
LIBS={'TAFT':{'fa':'تست‌شیت‌های پست، خط انتقال و نیروگاه (بسته TAPIK-QC-ITP-SPP-001 Rev.1)','short':'پست / خط / نیروگاه'},
 'PV5':{'fa':'تست‌شیت‌های بازرسی، تست و راه‌اندازی نیروگاه ۵ مگاواتی (QC-ITP-SPP-001 Rev.2)','short':'نیروگاه ۵MW'},
 'MVSW':{'fa':'چک‌لیست تابلوهای فشار متوسط — پیش از راه‌اندازی و دوره‌ای','short':'تابلو MV'},
 'MON':{'fa':'چک‌لیست بازرسی و پذیرش سیستم مانیتورینگ (TAPIK-CL-2609-02)','short':'مانیتورینگ'}}
GRP={'HV':'پست و سوئیچ‌یارد فشار قوی','TL':'خط انتقال','PV':'نیروگاه خورشیدی','AX':'کمکی و راه‌اندازی','LOG':'جداول ثبت','REF':'جداول مرجع','MV':'تابلو فشار متوسط','MON':'مانیتورینگ','PV5':'نیروگاه ۵MW'}
js="'use strict';\n/* Test-sheet template library — generated from the TAPIK test-sheet packages (do not edit by hand) */\n"
js+='const TS_LIBS = '+json.dumps(LIBS,ensure_ascii=False)+';\n'
js+='const TS_GROUPS = '+json.dumps(GRP,ensure_ascii=False)+';\n'
js+='const TS_TPL = [\n'+',\n'.join(json.dumps(t,ensure_ascii=False,separators=(',',':')) for t in TPL)+'\n];\n'
open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','app','js','ts-data.js'),'w',encoding='utf-8').write(js)
from collections import Counter
print(len(TPL),Counter(t['lib']+':'+t['type'] for t in TPL),'items',sum(len(i['it']) for t in TPL for i in t.get('secs',[])),'size',len(js.encode()))
