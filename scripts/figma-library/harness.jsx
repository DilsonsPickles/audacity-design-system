import {createElement} from 'react'; import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
import {lightTheme,darkTheme} from '@audacity-ui/tokens';
import {ThemeProvider} from '@src/ThemeProvider'; import {Icon,ICON_CODES} from '@src/Icon/Icon';
import * as C1 from '@src/Button'; import * as C2 from '@src/GhostButton'; import * as C3 from '@src/ToggleButton'; import * as C4 from '@src/ToggleToolButton';
import * as C5 from '@src/Checkbox'; import * as C6 from '@src/Radio'; import * as C7 from '@src/TextInput'; import * as C8 from '@src/Dropdown';
import * as C9 from '@src/DialogHeader'; import * as C10 from '@src/Footer'; import * as C11 from '@src/LabeledInput'; import * as C12 from '@src/LabeledCheckbox';
import * as C13 from '@src/LabeledFormDivider'; import * as C14 from '@src/Dialog';
import * as C15 from '@src/ToolButton'; import * as C16 from '@src/TransportButton';
import '@src/styles/focusFrame.css';
import {specs} from './specs.js';
const C=Object.assign({},C1,C2,C3,C4,C5,C6,C7,C8,C9,C10,C11,C12,C13,C14,C15,C16);
const isCol=v=>typeof v==='string'&&/^(#|rgb|transparent)/.test(v);
// Each token gets its own marker colour, so a painted pixel names the token that painted it.
const tokens=[];const get=(o,p)=>p.reduce((x,k)=>x?.[k],o);
const mark=(o,p=[])=>Object.fromEntries(Object.entries(o).map(([k,v])=>{const q=[...p,k];
 if(v&&typeof v==='object')return[k,mark(v,q)]; if(!isCol(v))return[k,v];
 const i=tokens.length;tokens.push({name:q.join('/'),light:v,dark:get(darkTheme,q)});return[k,'#03'+i.toString(16).padStart(4,'0')]}));
const marked=mark(lightTheme); const themes={marked,light:lightTheme,dark:darkTheme};
const root=createRoot(document.getElementById('root'));
const product=ax=>Object.entries(ax).reduce((a,[k,v])=>a.flatMap(x=>v.map(y=>({...x,[k]:y}))),[{}]);
window.cases=specs.flatMap((s,i)=>product(s.axes).map(a=>({i,a})));
window.specs=specs.map(s=>({name:s.name,target:s.target,hug:!!s.hug,axes:s.axes,expose:s.expose,component:s.component||s.name,page:s.page,hugV:s.hugV,clip:s.clip}));
window.tokens=tokens; window.n=0;
window.show=(i,a,th)=>{const s=specs[i],K=C[s.component||s.name];const t=themes[th]; window.nest=s.nest?s.nest(a):[]; window.slot=s.slot;
 document.body.style.background=th==='marked'?'#fff':t.background.surface.default;
 flushSync(()=>root.render(<ThemeProvider key={++window.n} theme={t}><div style={{width:s.width||'max-content'}}><K {...s.props({...a,C,h:createElement})} disabled={a.State==='Disabled'}/></div></ThemeProvider>))};
window.icons=()=>{flushSync(()=>root.render(<div>{Object.keys(ICON_CODES).map(n=><Icon key={n} name={n}/>)}</div>));
 return Object.entries(ICON_CODES).map(([n,g],i)=>({name:n,cp:g?g.codePointAt(0):0,svg:document.querySelectorAll('.icon')[i].querySelector('svg')?.outerHTML||null}))};
const col=c=>{const m=c.match(/[\d.]+/g).map(Number);const a=m[3]??1;if(a===0)return null;
 if(m[0]===3&&a===1){const t=tokens[m[1]*256+m[2]];if(t)return{v:t.name}} return{raw:[m[0],m[1],m[2],a]}};
window.grab=sel=>{const px=parseFloat;
 const walk=(el,pr,ps)=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();
  if(s.display==='none'||+s.opacity===0||!r.width)return null;
  const b={w:r.width,h:r.height,x:r.x-pr.x,y:r.y-pr.y};
  // `grow` = fills the width: by flex-grow in a row, by stretching in a column
  const col2=ps&&ps.flexDirection.startsWith('column')&&ps.display.includes('flex');
  const grow=col2?/normal|stretch/.test(ps.alignItems)&&s.alignSelf==='auto':px(s.flexGrow)>0; const op=+s.opacity;
  const nested=ps&&nest.find(x=>el.matches(x.sel)); if(nested){const{sel,...x}=nested;return{t:'c',...x,grow}}
  const drawn=el.closest('[data-drawn-icon]'); if(drawn&&drawn===el)return{t:'i',drawn:el.dataset.drawnIcon,size:px(s.fontSize),c:col(s.color)};
  const txt=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join('');
  const isIn=el.tagName==='INPUT';
  const font={size:px(s.fontSize),wt:+s.fontWeight,lh:s.lineHeight==='normal'?0:px(s.lineHeight)};
  const painted=col(s.backgroundColor)||px(s.borderTopWidth);
  if(txt&&!painted&&/^[-]$/.test(txt))return{t:'i',cp:txt.codePointAt(0),size:px(s.fontSize),c:col(s.color)};
  const ring=el===document.activeElement&&s.outlineStyle==='solid'?1:0;
  if(isIn){const v=el.value;const t={t:'t',s:v||el.placeholder,...font,c:col(v?s.color:getComputedStyle(el,'::placeholder').color),grow:true};
   return ring?{t:'f',n:'field',...b,bg:null,bc:null,bw:0,r:0,dir:'H',gap:0,pad:[0,0,0,0],al:'center',ju:'normal',op:1,minW:0,grow:true,kids:[t],ring}:t}
  if(txt&&!painted&&!el.children.length)return{t:'t',s:txt,...font,c:col(s.color),grow,op};
  const sides=['Top','Right','Bottom','Left'].map(k=>px(s['border'+k+'Width'])),bw=Math.max(...sides),side=['Top','Right','Bottom','Left'][sides.indexOf(bw)];
  const isSlot=slot&&el.matches(slot);
  if(s.position==='absolute'&&!painted&&!txt&&!el.children.length)return null; // invisible hit areas
  const kids=txt?[{t:'t',s:txt,...font,c:col(s.color)}]:isSlot?[]:[...el.children].map(k=>walk(k,r,s)).filter(Boolean);
  // hugs its contents when they add up to its size, so an instance with a longer label still fits
  const H=!s.flexDirection.startsWith('column'),gp=px(s.columnGap)||0,ks=[...el.children].map(k=>k.getBoundingClientRect()).filter(k=>k.width);
  const sum=(d,main)=>main?ks.reduce((n,k)=>n+k[d],0)+gp*(ks.length-1):Math.max(0,...ks.map(k=>k[d]));
  const pd=k=>px(s['padding'+k])+px(s['border'+k+'Width']);
  const near=(x,y)=>Math.abs(x-y)<.6,flex=s.display.includes('flex')&&ks.length&&ps;
  const hx=flex&&!grow&&near(sum('width',H)+pd('Left')+pd('Right'),r.width),hy=flex&&near(sum('height',!H)+pd('Top')+pd('Bottom'),r.height);
  const mid=ps&&s.position==='absolute'&&near(r.x+r.width/2,pr.x+pr.width/2);
  const sh=s.boxShadow.match(/^(rgba?\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px ([\d.]+)px$/);
  const one=kids.length===1&&ks.length===1&&s.justifyContent==='space-between'&&ks[0].x-r.x>r.width/2-ks[0].width/2+1;
  const extra={hx:!mid&&hx,hy:!mid&&hy,bs:new Set(sides).size>1?sides:null,slot:isSlot?'Content':null,abs:mid?[Math.round(r.y-pr.y)]:null,
   sh:sh&&+sh[4]?[...sh[1].match(/[\d.]+/g).map(Number),...sh.slice(2).map(Number)]:null};
  return{...extra,t:'f',disp:s.display,n:(el.className||'').toString().split(' ')[0],...b,bg:col(s.backgroundColor),bc:bw?col(s['border'+side+'Color']):null,bw,r:Math.min(s.borderTopLeftRadius.endsWith('%')?1e3:px(s.borderTopLeftRadius)||0,r.height/2),
   dir:s.flexDirection.startsWith('column')?'V':'H',gap:px(s.columnGap)||0,pad:['Top','Right','Bottom','Left'].map(pd),
   al:s.alignItems,ju:mid?'center':one?'flex-end':s.justifyContent,op,minW:px(s.minWidth)||0,grow,kids,
   ring,halo:(m=>!ring&&m?{c:col(m[1]),w:+m[2]}:null)(s.boxShadow.match(/^(rgba?\([^)]*\)) 0px 0px 0px ([\d.]+)px$/))}};
 const el=document.querySelector(sel);return walk(el,el.getBoundingClientRect())};
