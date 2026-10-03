import re,unicodedata
LA={chr(c):'' for c in range(0xFEF5,0xFEFD)}
def fixfa(s):
    if not s: return ''
    s=''.join(LA.get(ch,ch) for ch in s)
    s=unicodedata.normalize('NFKC',s)
    out=[]
    for line in s.split('\n'):
        if not re.search(r'[؀-ۿ]',line):
            out.append(line); continue
        r=line[::-1]
        r=re.sub(r'[A-Za-z0-9٠-٩۰-۹][A-Za-z0-9٠-٩۰-۹\.\,\-\/\+\:%°±≤≥×·_&\'= ]*[A-Za-z0-9%°٠-٩۰-۹]|[A-Za-z0-9]',lambda m:m.group(0)[::-1],r)
        r=r.translate(str.maketrans('()[]<>',')(][><'))
        out.append(r)
    s=' '.join(x.strip() for x in out if x.strip())
    s=s.replace('','لا').replace('ي','ی').replace('ك','ک')
    s=s.translate(str.maketrans('٠١٢٣٤٥٦٧٨٩','۰۱۲۳۴۵۶۷۸۹'))
    return re.sub(r'\s+',' ',s).strip()
