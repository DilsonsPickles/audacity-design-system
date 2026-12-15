# Renders every variant in specs.js in Chromium and records what was painted, to out/library.json.
import json,subprocess,os
from playwright.sync_api import sync_playwright
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
here=os.path.dirname(os.path.abspath(__file__)); repo=os.path.abspath(here+'/../..')
def state(p,i,c,th,sel):
    p.mouse.move(0,0); p.evaluate("([i,a,t])=>show(i,a,t)",[i,c,th]); s=c.get('State'); b=p.locator(sel).first.bounding_box()
    if s in('Hover','Pressed','Open'): p.mouse.move(b['x']+b['width']/2,b['y']+b['height']/2)
    if s=='Pressed': p.mouse.down()
    if s=='Open': p.mouse.down();p.mouse.up();p.mouse.move(0,0)
    if s=='Focus': p.keyboard.press('Tab')
    p.wait_for_timeout(15); return b
with sync_playwright() as pw:
    br=pw.chromium.launch(); p=br.new_page(viewport={'width':640,'height':400}); errs=[]; p.on('pageerror',lambda e:errs.append(str(e)))
    p.goto('file://'+here+'/out/h.html'); p.wait_for_timeout(300); p.evaluate('document.fonts.ready.then(()=>1)'); assert not errs, errs
    specs=p.evaluate('specs');cases=p.evaluate('cases')
    for s in specs:s['variants']=[]
    for c in cases:
        sp=specs[c['i']]; state(p,c['i'],c['a'],'marked',sp['target']); t=p.evaluate('s=>grab(s)',sp['target'])
        sp['variants'].append({'name':', '.join(f'{k}={v}' for k,v in c['a'].items()),'tree':t})
        if c['a'].get('State')=='Pressed':p.mouse.up()
    os.makedirs(here+'/out/ref',exist_ok=True)
    for th in('light','dark'):
        for c in cases:
            b=state(p,c['i'],c['a'],th,specs[c['i']]['target'])
            n=specs[c['i']]['name'].replace(' / ','_')+'__'+'_'.join(c['a'].values())
            p.screenshot(path=f'{here}/out/ref/{th}__{n}.png',clip={'x':b['x']-4,'y':b['y']-4,'width':b['width']+8,'height':b['height']+8})
            if c['a'].get('State')=='Pressed':p.mouse.up()
    tokens=p.evaluate('tokens'); icons=p.evaluate('icons()'); br.close()
f=TTFont(repo+'/packages/components/src/assets/fonts/MusescoreIcon.ttf');cm=f.getBestCmap();gs=f.getGlyphSet();u=f['head'].unitsPerEm;hh=f['hhea'];k=16/u
out={}
for ic in icons:
    key=ic['cp'] if not ic['svg'] else 'd:'+ic['name']
    if key in out: out[key]['names'].append(ic['name']);continue
    if ic['svg']: out[key]={'names':[ic['name']],'svg':ic['svg']};continue
    if ic['cp'] not in cm: print('NO GLYPH IN FONT',ic['name'],hex(ic['cp']));continue
    g=gs[cm[ic['cp']]];mid=(hh.ascent+hh.descent)/2;pen=SVGPathPen(gs,ntos=lambda v:f'{v:.3f}'.rstrip('0').rstrip('.'))
    g.draw(TransformPen(pen,(k,0,0,-k,8-g.width*k/2,8+mid*k))); out[key]={'names':[ic['name']],'cp':ic['cp'],'d':pen.getCommands()}
json.dump({'commit':subprocess.check_output(['git','-C',repo,'rev-parse','--short','HEAD']).decode().strip(),'tokens':tokens,'icons':list(out.values()),'specs':specs},open(here+'/out/library.json','w'),ensure_ascii=False)
raws=set();odd=set()
def scan(n,w):
    for q in('bg','bc','c'):
        if n.get(q) and 'raw' in n[q]: raws.add((w,q,str(n[q]['raw'])))
    if len(n.get('kids',[]))>1 and not n.get('slot') and n.get('disp') not in('flex','inline-flex'): odd.add((w,n['n'],n['disp']))
    for x in n.get('kids',[]):scan(x,w)
for s in specs:
    for v in s['variants']:scan(v['tree'],s['name'])
print('errors',errs[:3],'tokens',len(tokens),'nodark',[t['name'] for t in tokens if not t['dark']],'icons',len(out),'variants',sum(len(s['variants']) for s in specs));print('COLOURS THAT BYPASS THE THEME',raws or 'none');print('NOT FLEX, CHECK BY EYE IN FIGMA',odd or 'none')
