# out/app-raw.json (the same trees read with marker, light and dark colours) -> out/app.json: one tree, colours as theme tokens.
# A colour the code computes, or writes by hand, has no token. If it differs between themes it becomes a "derived/..." variable.
import json,os,re,sys
here=os.path.dirname(os.path.abspath(__file__));out=here+'/../out/';R=json.load(open(out+'app-raw.json'));lib=json.load(open(out+'library.json'));tok=R['mark']['tokens']
icons={i['cp']:'/'.join(i['names']) for i in lib['icons'] if i.get('cp')};derived={};missing=set()
hx=lambda c:'#%02X%02X%02X'%tuple(round(v) for v in c[:3])
def col(m,l,d):
    if not m and not l: return None
    m,l,d=m or l,l or m,d or l or m
    if round(m[0])==251 and round(m[1]) in(224,225):
        n=tok[(round(m[1])-224)*256+round(m[2])]['name']
        if m[3]>=.995: return '$'+n
        # a see-through token is a variable of its own: Figma keeps no separate opacity on a colour bound to a variable
        a=round(m[3],2);q='tint/%s-%d'%(n.replace('/','-'),round(a*100));f=lambda c:'rgba(%d,%d,%d,%g)'%(*[round(v) for v in c[:3]],a);derived[q]=(f(l),f(d));return '$'+q
    if [round(v) for v in l[:3]]==[round(v) for v in d[:3]] and abs(l[3]-d[3])<.02: return [round(v) for v in l[:3]]+([round(l[3],2)] if l[3]<.995 else [1])
    a=round(l[3],2);n='derived/'+hx(l)[1:]+'-'+hx(d)[1:]+('' if a>=.995 and d[3]>=.995 else '-%d-%d'%(round(l[3]*100),round(d[3]*100)))
    h=lambda c:hx(c) if c[3]>=.995 else 'rgba(%d,%d,%d,%g)'%(*[round(v) for v in c[:3]],round(c[3],2)); derived[n]=(h(l),h(d)); return '$'+n
def tidy(s): # rounded numbers, no fill on lines (they have none), and runs of same-coloured lines as one path
    s=re.sub(r'\d+\.\d{3,}',lambda q:'%g'%round(float(q[0]),2),s); s=re.sub(r'<line([^>]*?) fill="[^"]*"',r'<line\1',s).replace('></line>','/>').replace('></path>','/>').replace('></rect>','/>')
    L=re.findall(r'<line x1="([^"]*)" y1="([^"]*)" x2="([^"]*)" y2="([^"]*)" stroke="([^"]*)" stroke-width="1"/>',s)
    if len(L)<8: return s
    g={}; [g.setdefault(q[4],[]).append('M%s %sL%s %s'%q[:4]) for q in L]
    return re.sub(r'(<line [^>]*/>\s*)+',''.join('<path d="%s" stroke="%s" fill="none"/>'%(''.join(p),c) for c,p in g.items()),s,count=1)
def svg(m,l,d):
    m,l,d=tidy(m),tidy(l),tidy(d)
    f=lambda s:re.findall(r'#[0-9a-f]{6}',s); a,b,c=f(m),f(l),f(d)
    if not len(a)==len(b)==len(c): b=c=a
    it=iter(zip(a,b,c)); p=lambda h:[int(h[i:i+2],16) for i in(1,3,5)]+[1]
    def r(_):
        v=col(*[p(h) for h in next(it)]); return '{'+v[1:]+'}' if isinstance(v,str) else hx(v).lower()
    return re.sub(r'#[0-9a-f]{6}',r,m)
half=lambda v:(lambda x:int(x) if x==int(x) else x)(round(v*2)/2)
def icon(cp):
    if cp in icons: return icons[cp]
    missing.add(hex(cp)); return None
def node(m,l,d,inL=False,root=False):
    t=m['t'];o={'t':t}
    if inL and m.get('abs'): o['abs']=1
    if not inL or m.get('abs'):
        for k in('x','y'):
            if m.get(k) and not root: o[k]=half(m[k])
    if t!='T' : o['w'],o['h']=half(m['w']),half(m['h'])
    if m.get('grow'): o['gr']=1
    if t=='F':
        if m.get('bg') or root or m.get('bs') or m.get('n')=='track control panel colour edge': o['n']=m['n']
        for k,q in(('bg','bg'),('bc','bc')):
            c=col(m.get(q),l.get(q),d.get(q)); 
            if c: o[k]=c
        if m.get('bs'): o['bs']=m['bs'] if len(set(m['bs']))>1 else m['bs'][0]
        if m.get('r'): o['r']=m['r']
        if m.get('op',1)<1: o['op']=round(m['op'],2)
        if m.get('clip'): o['cl']=1
        if m.get('sh'): o['sh']=[[col(a[0],b[0],c[0]),*a[1:]] for a,b,c in zip(m['sh'],l.get('sh') or m['sh'],d.get('sh') or l.get('sh') or m['sh'])]
        L=m.get('L')
        if L:
            L=dict(L); 
            if L['d']=='H': del L['d']
            L={k:([half(x) for x in v] if k=='p' else half(v) if k=='g' else v) for k,v in L.items() if v not in(0,[0,0,0,0],'CENTER' if k=='a' else None)}; o['L']=L
        ks=[node(a,b,c,bool(m.get('L'))) for a,b,c in zip(m['kids'],l['kids'],d['kids'])]
        if not len(m['kids'])==len(l['kids'])==len(d['kids']): print('trees differ between themes at',m['n'],len(m['kids']),len(l['kids']),len(d['kids']))
        ks=[k for k in ks if k]
        if ks: o['k']=ks
    elif t=='T':
        o.update(s=m['s'],z=m['size'],c=col(m['c'],l['c'],d['c']))
        if m.get('wt',400)>400: o['b']=m['wt']
        if m.get('wrap'): o['w']=half(m['w']);o['wr']=1
    elif t=='I':
        o['i']=icon(m['cp']); o['c']=col(m['c'],l['c'],d['c'])
        if not o['i']: return None
        if o['w']==16: del o['w']
        del o['h']
    elif t=='S': o['svg']=svg(m['svg'],l['svg'],d['svg'])
    elif t=='C':
        o.update(set=m['set'],v=m.get('v') or '')
        if not o['v']: del o['v']
        p=[[a,icon(int(b[1:])) if isinstance(b,str) and b.startswith('#') else b] for a,b in m.get('p') or []]; p=[x for x in p if x[1] not in(None,'')]
        if p: o['p']=p
        if m.get('o'): o['o']=[[a[0],col(a[1],b[1],c[1])] for a,b,c in zip(m['o'],l['o'],d['o'])]
    return o
tri=lambda k:zip(*[R[m][k] for m in('mark','light','dark')])
sets={}
for a,b,c in tri('parts'):
    s=sets.setdefault(a['name'],{'name':a['name'],'page':'Application','axes':{},'expose':{},'variants':[]})
    for k,v in a['v'].items(): s['axes'].setdefault(k,[]); s['axes'][k]+=[v] if v not in s['axes'][k] else []
    s['variants'].append(node(a['tree'],b['tree'],c['tree'],root=True))
for v in sets['Vertical ruler']['variants']: v['k'].sort(key=lambda k:k.get('n')=='Line') # the selection lines last, so both variants keep their layers in step
sets['Project tab']['expose']={'text':'Label'}
for a,b,c in tri('stage'): sets[a['name']]={'name':a['name'],'page':'Application','axes':a['axes'],'expose':a['expose'],'variants':[node(x['tree'],y['tree'],z['tree'],root=True) for x,y,z in zip(a['variants'],b['variants'],c['variants'])]}
for a,b,c in tri('screens'): sets['Screen / '+a['name']]={'name':'Screen / '+a['name'],'page':'Screens','axes':{},'expose':{},'variants':[node(a['tree'],b['tree'],c['tree'],root=True)]}
uses=lambda n:({n['set']} if n['t']=='C' else set()).union(*[uses(k) for k in n.get('k',[])]) if n else set()
order=[];seen=set()
def visit(n):
    if n in seen or n not in sets: return
    seen.add(n)
    for u in sorted(set().union(*[uses(v) for v in sets[n]['variants']])): visit(u)
    order.append(sets[n])
for n in list(sets): visit(n)
json.dump({'sets':order,'derived':derived},open(out+'app.json','w'),ensure_ascii=False)
print('ICONS NOT IN THE ICON SET',missing or 'none','| derived colours',len(derived)); print([(s['name'],len(s['variants']),len(json.dumps(s['variants'],ensure_ascii=False,separators=(',',':')))) for s in order])
print('needs',sorted(set().union(*[uses(v) for s in order for v in s['variants']])-set(sets)))
