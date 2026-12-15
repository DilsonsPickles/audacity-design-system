#!/usr/bin/env python3
"""Turns out/library.json into scripts for Figma, in out/figma/.

  emit.py           only what changed since the last sync (library.lock.json)
  emit.py --all     everything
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
js=lambda o:json.dumps(o,separators=(',',':'))
h=lambda o:hashlib.sha1(js(o).encode()).hexdigest()[:12]
def walk(o,f):
    if isinstance(o,dict): return {k:walk(v,f) for k,v in o.items()}
    if isinstance(o,list): return [walk(v,f) for v in o]
    return f(o)
def refs(o): r=[];walk(o,lambda x:r.append(x[1:]) if isinstance(x,str) and x.startswith('$') else 0);return list(dict.fromkeys(r))
def glyph(i):
    if i.get('svg'): return re.sub(r'<svg([^>]*)>(.*)</svg>',lambda m:'<g fill="%s" stroke="#000" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">%s</g>'%('#000' if 'fill="currentColor"' in m[1] else 'none',m[2]),i['svg'],flags=re.S)
    return '<path fill="#000" d="%s"/>'%re.sub(r'\d+\.\d+',lambda m:f'{float(m[0]):.2f}'.rstrip('0').rstrip('.'),i['d'])
BACK,ICON='background/surface/default','foreground/icon/primary'
sets=[compact(s) for s in d['specs']]; icons=[['/'.join(i['names']),glyph(i)] for i in d['icons']]
val=lambda n:[n,tok[n]['light'],tok[n]['dark']]
unit={'set:'+s['name']:h([s,[val(n) for n in refs(s['P'])]]) for s in sets}|{'icon:'+n:h(b) for n,b in icons}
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
body=open(here+'/builder.js').read(); out=here+'/out/figma'; os.makedirs(out,exist_ok=True)
for f in glob.glob(out+'/*.js'): os.remove(f)
def script(ss,ii):
    names=list(dict.fromkeys([BACK,ICON]+[r for s in ss for r in refs(s['P'])]))
    f=lambda x:names.index(x[1:]) if isinstance(x,str) and x.startswith('$') else x
    return 'const DATA='+js({'page':ss[0].get('page','Components') if ss else 'Components','commit':d['commit'],'backdrop':0,'iconVar':1,'vars':[val(n) for n in names],'icons':ii,'sets':[{**s,'P':walk(s['P'],f)} for s in ss]})+';\n'+body
page=lambda kind,x:kind+x.get('page','') if kind=='s' else kind
jobs=[('i',i) for i in icons if changed('icon:'+i[0])]+[('s',s) for s in sets if changed('set:'+s['name'])]
batches=[];LIMIT=45000
for kind,x in jobs:
    if batches and batches[-1][0]==page(kind,x) and len(script(*(([],batches[-1][1]+[x]) if kind=='i' else (batches[-1][1]+[x],[]))))<LIMIT: batches[-1][1].append(x)
    else: batches.append((page(kind,x),[x]))
man={}
for n,(kind,xs) in enumerate(batches,1):
    man[f'{n:02d}']=['icon:'+x[0] if kind=='i' else 'set:'+x['name'] for x in xs]
    t=script([],xs) if kind=='i' else script(xs,[]); p=f'{out}/{n:02d}-{"icons" if kind=="i" else "components"}.js'; open(p,'w').write(t)
    print(os.path.relpath(p),len(t),[x[0] if kind=='i' else x['name'] for x in xs])
json.dump(man,open(MAN,'w'))
if not batches: print('Figma is up to date')
