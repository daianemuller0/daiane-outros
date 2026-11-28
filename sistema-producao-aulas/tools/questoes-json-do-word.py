#!/usr/bin/env python3
"""Gera entregas/<aula>/questoes.json (usado pelo sistema para a teoria) a partir do Word de questões já montado.
Uso: python3 tools/questoes-json-do-word.py "entregas/si03/TI TOTAL - SI03 - Questões.docx" si03"""
import sys,re,json,zipfile,html
docx,aula=sys.argv[1],sys.argv[2]
d=zipfile.ZipFile(docx).read('word/document.xml').decode('utf8')
paras=re.findall(r'<w:p[ >].*?</w:p>',d,re.S)
def runs(p): return [html.unescape(t) for t in re.findall(r'<w:t[^>]*>([^<]*)</w:t>',p)]
def txt(p): return ''.join(runs(p))
def sty(p):
    m=re.search(r'<w:pStyle w:val="([^"]+)"',p); return m.group(1) if m else ''
out=[];top=None;q=None;n=0;em=False
for p in paras:
    t=txt(p).strip(); s=sty(p)
    if s=='Heading1':
        if t=='QUESTÕES COMENTADAS': em=True
        elif em: break
        continue
    if not em: continue
    if s=='Heading2':
        top={'topico':re.sub(r'^\d+\.\s+','',t),'questoes':[]}; out.append(top); continue
    if s=='Heading3': continue
    if '<w:numId w:val="10"/>' in p:
        r=runs(p); n+=1
        q={'n':n,'ref':r[0].strip(),'_l':[''.join(r[1:]).strip()],'gabarito':None}; top['questoes'].append(q); continue
    if q is None: continue
    if t.startswith('Resolução:') or 'Teoria:' in t: continue
    if t.startswith('Gabarito:'):
        q['gabarito']=t.split(':',1)[1].strip().rstrip('.'); q=None if False else q; continue
    if t: q['_l'].append(t)
for tp in out:
    for x in tp['questoes']:
        x['texto']='\n'.join(l for l in x.pop('_l') if l)
json.dump({'aulas':{aula:out}},open(f'entregas/{aula}/questoes.json','w',encoding='utf8'),ensure_ascii=False,indent=1)
print({t['topico']:len(t['questoes']) for t in out}, 'total',n)
