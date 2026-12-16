#!/usr/bin/env python3
"""Turns out/library.json into scripts for Figma, in out/figma/.

  emit.py           only what changed since the last sync (library.lock.json)
  emit.py --all     everything
  emit.py --icons   also the icons that no component uses yet
  emit.py --synced 1 3       record scripts 01 and 03 as synced, once they have run in Figma
                             (also takes unit names, such as set:Button or icon:plus)

Each property is stored once, against only the variant axes that change it, which keeps a
script small enough to send through the Figma MCP server (50,000 characters a call)."""
import json,itertools,re,sys,os,hashlib,glob
here=os.path.dirname(os.path.abspath(__file__)); d=json.load(open(here+'/out/library.json')); LOCK=here+'/library.lock.json'
name_of={(i.get('cp') or 'd:'+i['names'][0]):'/'.join(i['names']) for i in d['icons']}
tok={t['name']:t for t in d['tokens']}
KEYS={'f':'n w h bg bc bw r dir gap pad al ju op minW grow ring halo hx hy bs slot abs sh','t':'s size wt c grow op','i':'size c','c':'set v n p grow'}
def flat(n,p,o):
    o[p+'t']=n['t']
    c=lambda q:None if not q else '$'+q['v'] if 'v' in q else q['raw']
    for k in KEYS[n['t']].split():
        v=n.get(k)
        if isinstance(v,float): v=round(v) if k in('w','h') else round(v*2)/2 if v>1 else round(v,2)
        if k in('bg','bc','c'): v=c(v)
        if k=='halo' and v: v=[c(v['c']),v['w']]
        if k in('al','ju') and v in('normal','center' if k=='al' else 'normal'): v=None
        if v in(None,False,0,[0,0,0,0]) or (k,v) in(('op',1),('dir','H'),('wt',400)): continue
        o[p+k]=v
    if n['t']=='i': o[p+'i']=name_of[n.get('cp') or 'd:'+n['drawn']]
    for i,k in enumerate(n.get('kids',[])): flat(k,f'{p}{i}.',o)
def compact(s):
    ax=s['axes'];combos=list(itertools.product(*ax.values()));fl=[]
    for v in s['variants']: o={};flat(v['tree'],'',o);fl.append(o)
    P={}
    for p in sorted({k for o in fl for k in o}):
        vals=[o.get(p) for o in fl]
        for sub in (x for m in range(len(ax)+1) for x in itertools.combinations(range(len(ax)),m)):
            t={}
            if all(t.setdefault('|'.join(c[i] for i in sub),v)==v for c,v in zip(combos,vals)): break
        if not sub: P[p]=t[''];continue
        top=max(t.values(),key=lambda v:sum(x==v for x in t.values()))
        P[p]={'a':list(sub),'d':top,'m':{k:v for k,v in t.items() if v!=top}}
    src=s['component']+(' variant="solid"' if s['name'].endswith('/ Solid') else '')
    return {'name':s['name'],'src':src,'axes':ax,'hug':s['hug'],'expose':s['expose'],'P':P}|{k:s[k] for k in('page','hugV','clip') if s.get(k)}
js=lambda o:json.dumps(o,separators=(',',':'),ensure_ascii=False)
# Parts and screens captured from the app (app/convert.py)
def pull(n):
    if 'svg' in n: # colours out of the drawing, so variants share one drawing
        cs=[];
        def r(m):
            c='$'+m[1] if m[1] else m[0]
            if c not in cs: cs.append(c)
            return '@%d'%cs.index(c)
        n['svg']=re.sub(r'\{([^}]*)\}|#[0-9a-f]{6}',r,n['svg']);n['sc']=cs
    for k in n.get('k',[]): pull(k)
    return n
def flat2(n,p,o):
    for k,v in n.items():
        if k!='k': o[p+k]=v
    for i,k in enumerate(n.get('k',[])): flat2(k,f'{p}{i}.',o)
def table(ax,fl):
    combos=list(itertools.product(*ax.values()));P={}
    for p in sorted({k for o in fl for k in o}):
        vals=[o.get(p) for o in fl]
        for sub in (x for m in range(len(ax)+1) for x in itertools.combinations(range(len(ax)),m)):
            t={}
            if all(t.setdefault('|'.join(c[i] for i in sub),v)==v for c,v in zip(combos,vals)): break
        if not sub: P[p]=t[''];continue
        top=max(t.values(),key=lambda v:sum(x==v for x in t.values()));P[p]={'a':list(sub),'d':top,'m':{k:v for k,v in t.items() if v!=top}}
    return P
def captured(s):
    o={'name':s['name'],'axes':s['axes'],'expose':s['expose'],'page':s['page']};vs=[pull(v) for v in s['variants']]
    if not s['axes']: return o|{'T':vs[0]}
    fl=[]
    for v in vs: f={};flat2(v,'',f);fl.append(f)
    return o|{'P':table(s['axes'],fl)}
h=lambda o:hashlib.sha1(js(o).encode()).hexdigest()[:12]
def walk(o,f):
    if isinstance(o,dict): return {k:walk(v,f) for k,v in o.items()}
    if isinstance(o,list): return [walk(v,f) for v in o]
    return f(o)
def refs(o): r=[];walk(o,lambda x:r.append(x[1:]) if isinstance(x,str) and x.startswith('$') else 0);return list(dict.fromkeys(r))
def rel(d): # the same outline in relative coordinates, to a hundredth of a pixel
    x=y=sx=sy=0;o='';f=lambda v:(lambda t:('-' if t<0 else '')+('%.2f'%(abs(t)/100)).strip('0').rstrip('.') if t else '0')(v)
    R=lambda v:round(float(v)*100)
    for c,a in re.findall(r'([MLHVQCZ])([^MLHVQCZ]*)',d):
        n=[R(v) for v in re.findall(r'-?\d*\.?\d+',a)]
        if c=='Z': o+='z';x,y=sx,sy;continue
        if c in'HV':
            for v in n:
                if c=='H': o+='h'+f(v-x);x=v
                else: o+='v'+f(v-y);y=v
            continue
        k={'M':2,'L':2,'Q':4,'C':6}[c]
        for i in range(0,len(n),k):
            p=n[i:i+k];t=[f(v-(y if j%2 else x)) for j,v in enumerate(p)]
            l='l' if c=='M' and i else c.lower();s=t[0]
            for q in t[1:]: s+=q if q[0]=='-' else ' '+q
            o+=l+s;x,y=p[-2:]
            if c=='M' and not i: sx,sy=x,y
    return o
def glyph(i):
    if i.get('svg'): return re.sub(r'<svg([^>]*)>(.*)</svg>',lambda m:'<g fill="%s" stroke="#000" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">%s</g>'%('#000' if 'fill="currentColor"' in m[1] else 'none',m[2]),i['svg'],flags=re.S)
    return '<path fill="#000" d="%s"/>'%rel(i['d'])
BACK,ICON='background/surface/default','foreground/icon/primary'
app=json.load(open(here+'/out/app.json')) if os.path.exists(here+'/out/app.json') else {'sets':[],'derived':{}}
tok|={n:{'name':n,'light':a,'dark':b} for n,(a,b) in app['derived'].items()}
sets=[compact(s) for s in d['specs']]+[captured(s) for s in app['sets']]; body_of=lambda s:s.get('T') or s['P']; icons=[['/'.join(i['names']),glyph(i)] for i in d['icons']]
val=lambda n:[n,tok[n]['light'],tok[n]['dark']]
unit={'set:'+s['name']:h([s,[val(n) for n in refs(body_of(s))]]) for s in sets}|{'icon:'+n:h(b) for n,b in icons}
old=json.load(open(LOCK)) if os.path.exists(LOCK) else {'units':{}}; MAN=here+'/out/figma/manifest.json'
if '--synced' in sys.argv:
    man=json.load(open(MAN)) if os.path.exists(MAN) else {}; done=[]
    for a in sys.argv[sys.argv.index('--synced')+1:]: done+=man[f'{int(a):02d}'] if a.isdigit() else [a]
    if not done: sys.exit('Say which scripts ran, e.g. --synced 1 2')
    old['units'].update({k:unit[k] for k in done}); old['commit']=d['commit']
    with open(LOCK,'w') as f: f.write(json.dumps({'commit':old['commit'],'units':old['units']},indent=1,sort_keys=True)+'\n')
    print('recorded',len(done)); sys.exit()
lock={} if '--all' in sys.argv else old['units']
gone=[k for k in lock if k not in unit]
if gone: print('In Figma but no longer in the code (remove by hand if wanted):',gone)
changed=lambda k:lock.get(k)!=unit[k]
import subprocess
# The builder goes with every script, so it is sent minified. DATA and figma are globals, so their names survive
es=sorted(glob.glob(here+'/../../node_modules/.pnpm/esbuild@*/node_modules/esbuild/bin/esbuild'))[-1]
def shrink(src):
    t=subprocess.run([es,'--minify','--target=es2022','--charset=utf8'],input='async function b(){'+src+'\n}',capture_output=True,text=True,check=True).stdout.strip()
    return t[t.index('{')+1:t.rindex('}')]
whole=open(here+'/builder.js').read(); body=shrink(whole); head=shrink(whole[:whole.index('//#sets')]+'return report;')
out=here+'/out/figma'; os.makedirs(out,exist_ok=True)
for f in glob.glob(out+'/*.js'): os.remove(f)
def script(ss,ii):
    names=list(dict.fromkeys([BACK,ICON]+[r for s in ss for r in refs(body_of(s))]))
    f=lambda x:names.index(x[1:]) if isinstance(x,str) and x.startswith('$') else x
    # A checksum for each item: the script stops before touching the file if anything was garbled on the way
    total=lambda o:(lambda t:sum((i%97+1)*ord(c) for i,c in enumerate(t))%99991)(re.sub(r'[^ -~]','?',js(o)))
    dat=({'commit':d['commit'],'backdrop':0,'iconVar':1,'vars':[val(n) for n in names],'icons':ii,'sets':[{**s,**{k:walk(s[k],f) for k in('P','T') if k in s}} for s in ss]})
    # JSON numbers as JavaScript writes them
    dat=json.loads(js(dat),parse_float=lambda v:int(float(v)) if float(v).is_integer() else float(v))
    dat['sums']=[total(x) for x in dat['vars']+dat['icons']+dat['sets']]
    return 'const DATA='+js(dat)+';\n'+(body if ss else head)
def uses(o):
    r=set()
    if isinstance(o,dict):
        for k,v in o.items():
            if (k=='i' or k.endswith('.i')) : r|={v} if isinstance(v,str) else set([v['d'],*v['m'].values()]) if isinstance(v,dict) else set()
            r|=uses(v)
    elif isinstance(o,list):
        if len(o)==2 and o[0]=='Icon' and isinstance(o[1],str): r.add(o[1])
        for v in o: r|=uses(v)
    return r
need=set().union(*[uses(x) for x in sets]); every='--icons' in sys.argv
jobs=[('i',i) for i in icons if changed('icon:'+i[0]) and (every or i[0] in need)]+[('s',s) for s in sets if changed('set:'+s['name'])]
split=lambda b:([x for k,x in b if k=='s'],[x for k,x in b if k=='i'])
batches=[];LIMIT=48000
for kind,x in jobs:
    if batches and batches[-1][0][0]==kind and len(script(*split(batches[-1]+[(kind,x)])))<LIMIT: batches[-1].append((kind,x))
    else: batches.append([(kind,x)])
man={}
for n,b in enumerate(batches,1):
    man[f'{n:02d}']=['icon:'+x[0] if k=='i' else 'set:'+x['name'] for k,x in b]
    t=script(*split(b)); p=f'{out}/{n:02d}.js'; open(p,'w').write(t)
    print(os.path.relpath(p),len(t),man[f'{n:02d}'])
json.dump(man,open(MAN,'w'))
if not batches: print('Figma is up to date')
