# Captures the app's own parts, and whole screens, from the running sandbox. Writes ../out/app.json and reference pictures.
import json,subprocess,os,time,itertools,sys
from playwright.sync_api import sync_playwright
here=os.path.dirname(os.path.abspath(__file__)); out=here+'/../out'; os.makedirs(out+'/ref',exist_ok=True); repo=os.path.abspath(here+'/../../..'); URL='http://127.0.0.1:5199/'
# name -> selector (and which match) of parts taken from the app as it stands
PARTS=[('Timecode','.timecode',0,{}),('Play speed','.varispeed-timecode',0,{}),('Pan knob','.track-control-panel__slot--pan .knob',0,{}),('Slider','.slider',0,{}),
 ('Playback meter','.master-meter',0,{}),('Title bar','.app-title-bar',0,{}),
 ('Main toolbar','.toolbar-dock--top .toolbar-dock__row:not([data-meter-row])',0,{}),('Meter toolbar','[data-meter-row]',0,{}),('Tracks panel header','.track-control-side-panel__header',0,{}),
 ('Timeline ruler','canvas.timeline-ruler',0,{}),('Playhead','.playhead-cursor:has(canvas)',0,{'Marker':'True'}),('Playhead','.playhead-cursor:not(:has(canvas))',0,{'Marker':'False'}),('Vertical ruler','.vertical-ruler-panel__track',1,{'Selected':'False'}),('Vertical ruler','.vertical-ruler-panel__track',0,{'Selected':'True'}),
 ('Status bar','.toolbar-dock--bottom',0,{})]
# The bars of the browser build, which the desktop app never shows: they are parts of the library, but not of the editor screen
BROWSER=[('Window title bar','.application-header__windows-titlebar',0,{}),('Menu bar','.application-header__windows-menubar',0,{})]
AGENT='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Electron/32.3.3 Safari/537.36'
# macOS draws the window's three buttons over the title bar (main.cjs trafficLightPosition), so they are added by hand
LIGHTS='''()=>{const b=document.querySelector('.app-title-bar');b.style.position='relative';const g=document.createElement('div');g.className='window-buttons';g.style.cssText='position:absolute;left:12px;top:12px;width:52px;height:12px';
 for(const[i,c]of['#FF5F57','#FEBC2E','#28C840'].entries()){const d=document.createElement('div');d.className='window-button';d.style.cssText=`position:absolute;left:${i*20}px;top:0;width:12px;height:12px;border-radius:50%;background:${c}`;g.append(d)}b.append(g)}'''
server=subprocess.Popen([repo+'/apps/sandbox/node_modules/.bin/vite','--config',here+'/vite.config.mjs'],cwd=repo+'/apps/sandbox',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
def prepare(b,mode,desktop,errs): # the desktop app as the Electron shell shows it on macOS, or the browser build
    p=b.new_page(viewport={'width':1440,'height':900},user_agent=AGENT if desktop else None);p.set_default_timeout(15000);p.on('pageerror',lambda e:errs.append(str(e)[:200]))
    if desktop: p.add_init_script('window.electronShell={openNewWindow(){},customTitleBar:true}')
    p.add_init_script(("localStorage.setItem('figma-mark','1');" if mode=='mark' else '')+"if(!localStorage.getItem('audacity-preferences'))localStorage.setItem('audacity-preferences',JSON.stringify({theme:'%s'}));"%('dark' if mode=='dark' else 'light'))
    p.add_init_script('{let s=7;window.reseed=()=>{s=7};Math.random=()=>{s=(s+0x6D2B79F5)|0;let t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296}}') # same clips every run
    p.add_init_script('for(const k of ["toLocaleString","toLocaleDateString","toLocaleTimeString"]){const f=Date.prototype[k];Date.prototype[k]=function(...a){return f.apply(new Date(2026,11,16,12,37),a)}}') # and the same project name
    p.add_init_script(path=here+'/capture.js')
    for _ in range(60):
        try: p.goto(URL);break
        except Exception: time.sleep(1)
    p.get_by_role('button',name='OK',exact=True).click();p.wait_for_timeout(500);p.add_script_tag(path=here+'/rules.js');return p
def take(p,n,sel,i,v):
    t=p.evaluate("([s,i,n])=>capture(s,{index:i,view:[0,0,1440,900],rules:RULES.filter(r=>r.set!==n)})",[sel,i,n])
    if not t: print('MISSING',n)
    return {'name':n,'v':v,'tree':t}
def run(pw,mode):
    b=pw.chromium.launch();errs=[];p=prepare(b,mode,False,errs);bars=[take(p,*x) for x in BROWSER];p.close();p=prepare(b,mode,True,errs);p.evaluate(LIGHTS)
    p.locator('[data-project-tab-new]').first.click();p.wait_for_timeout(2500)
    p.get_by_role('button',name='Debug panel').click();p.wait_for_timeout(800);p.evaluate('reseed()');p.get_by_text('Generate Tracks',exact=True).click();p.wait_for_timeout(2500)
    for x in p.locator('.dialog-header__macos-button--close').all(): x.click()
    p.wait_for_timeout(400);ok=p.get_by_role('button',name='OK',exact=True)
    if ok.count(): ok.last.click()
    p.mouse.move(140,780);p.wait_for_timeout(700)
    p.evaluate("document.querySelectorAll('.toolbar-dock--top .toolbar-dock__row').forEach(r=>{if(r.querySelector('.master-meter'))r.dataset.meterRow=1})")
    res={'parts':bars,'stage':[],'screens':[]}
    p.screenshot(path=f'{out}/ref/{mode}__screen_editor.png')
    res['parts']+=[take(p,*x) for x in PARTS]
    res['screens'].append({'name':'Editor','tree':p.evaluate("()=>capture('#root',{view:[0,0,1440,900],rules:RULES})")})
    # menus, opened for real
    for n,sel in(('Clip menu','.clip-header__menu-button'),('Track menu','.track-control-panel .ghost-button')):
        p.locator(sel).nth(1).click(); p.wait_for_timeout(500); p.mouse.move(140,780); p.wait_for_timeout(200)
        t=p.evaluate("()=>{const m=[...document.querySelectorAll('.context-menu')].find(e=>e.offsetWidth);return m?capture(m,{rules:[]}):null}")
        if t: res['parts'].append({'name':n,'v':{},'tree':t}); p.screenshot(path=f'{out}/ref/{mode}__{n}.png')
        else: print('MISSING',n)
        p.keyboard.press('Escape'); p.wait_for_timeout(300)
    p.evaluate("u=>import(u)",'/@fs'+here+'/stage.jsx');p.wait_for_function('!!window.showStage')
    specs=p.evaluate("Object.fromEntries(Object.entries(stage).map(([k,v])=>[k,{axes:v.axes,expose:v.expose,target:v.target}]))")
    for n,s in specs.items():
        vs=[]
        for c in itertools.product(*s['axes'].values()):
            a=dict(zip(s['axes'],c));p.mouse.move(0,0);p.evaluate('([n,a])=>showStage(n,a)',[n,a]);p.wait_for_timeout(60)
            if a.get('State')=='Hover': p.locator('#stage '+s['target']).hover();p.wait_for_timeout(250)
            vs.append({'v':a,'tree':p.evaluate("([s,n])=>capture('#stage '+s,{rules:RULES.filter(r=>r.set!==n)})",[s['target'],n])})
            p.locator('#stage').screenshot(path=f"{out}/ref/{mode}__{n}__{'_'.join(c)}.png",clip={'x':36,'y':36,'width':280,'height':122}) if hasattr(p,'x') else None
        res['stage'].append({'name':n,**s,'variants':vs})
    p.evaluate('hideStage()'); p.locator('[data-project-tab-new]').first.click(); p.wait_for_timeout(1500); p.mouse.move(140,780); p.wait_for_timeout(300)
    for i,v in((0,'False'),(1,'True')): res['parts'].append({'name':'Project tab','v':{'Active':v},'tree':p.evaluate("([i])=>capture('.project-tab',{index:i,rules:RULES.filter(r=>r.set!=='Project tab')})",[i])})
    if mode=='mark': res['tokens']=p.evaluate('__tokens')
    if errs: print(mode,'page errors',errs[:3])
    b.close();return res
try:
    with sync_playwright() as pw: R={m:run(pw,m) for m in('mark','light','dark')}
finally: server.terminate()
json.dump(R,open(out+'/app-raw.json','w'),ensure_ascii=False)
print({m:os.path.getsize(out+'/app-raw.json') for m in['all']},[ (x['name'],len(json.dumps(x['tree'])),x['tree']['unsupported'] if x['tree'] else None) for x in R['mark']['parts']+R['mark']['screens']],[(x['name'],len(x['variants']),len(json.dumps(x['variants'][0]['tree']))) for x in R['mark']['stage']])
