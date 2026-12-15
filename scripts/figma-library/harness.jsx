import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
import {lightTheme,darkTheme} from '@audacity-ui/tokens';
import {ThemeProvider} from '@src/ThemeProvider'; import {Icon,ICON_CODES} from '@src/Icon/Icon';
import * as C1 from '@src/Button'; import * as C2 from '@src/GhostButton'; import * as C3 from '@src/ToggleButton'; import * as C4 from '@src/ToggleToolButton';
import * as C5 from '@src/Checkbox'; import * as C6 from '@src/Radio'; import * as C7 from '@src/TextInput'; import * as C8 from '@src/Dropdown';
import '@src/styles/focusFrame.css';
import {specs} from './specs.js';
const C=Object.assign({},C1,C2,C3,C4,C5,C6,C7,C8);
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
window.specs=specs.map(s=>({name:s.name,target:s.target,hug:!!s.hug,axes:s.axes,expose:s.expose,component:s.component||s.name}));
window.tokens=tokens; window.n=0;
window.show=(i,a,th)=>{const s=specs[i],K=C[s.component||s.name];const t=themes[th];
 document.body.style.background=th==='marked'?'#fff':t.background.surface.default;
 flushSync(()=>root.render(<ThemeProvider key={++window.n} theme={t}><div style={{width:s.width||'max-content'}}><K {...s.props(a)} disabled={a.State==='Disabled'}/></div></ThemeProvider>))};
window.icons=()=>{flushSync(()=>root.render(<div>{Object.keys(ICON_CODES).map(n=><Icon key={n} name={n}/>)}</div>));
 return Object.entries(ICON_CODES).map(([n,g],i)=>({name:n,cp:g?g.codePointAt(0):0,svg:document.querySelectorAll('.icon')[i].querySelector('svg')?.outerHTML||null}))};
const col=c=>{const m=c.match(/[\d.]+/g).map(Number);const a=m[3]??1;if(a===0)return null;
 if(m[0]===3&&a===1){const t=tokens[m[1]*256+m[2]];if(t)return{v:t.name}} return{raw:[m[0],m[1],m[2],a]}};
window.grab=sel=>{const px=parseFloat;
 const walk=(el,pr)=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();
  if(s.display==='none'||+s.opacity===0||!r.width)return null;
  const b={w:r.width,h:r.height,x:r.x-pr.x,y:r.y-pr.y};
  const grow=px(s.flexGrow)>0; const op=+s.opacity;
  const drawn=el.closest('[data-drawn-icon]'); if(drawn&&drawn===el)return{t:'i',drawn:el.dataset.drawnIcon,size:px(s.fontSize),c:col(s.color)};
  const txt=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join('');
  const isIn=el.tagName==='INPUT';
  const font={size:px(s.fontSize),wt:+s.fontWeight,lh:s.lineHeight==='normal'?0:px(s.lineHeight)};
  const painted=col(s.backgroundColor)||px(s.borderTopWidth);
  if(txt&&!painted&&/^[-]$/.test(txt))return{t:'i',cp:txt.codePointAt(0),size:px(s.fontSize),c:col(s.color)};
  const ring=el===document.activeElement&&s.outlineStyle==='solid'?1:0;
  if(isIn){const v=el.value;const t={t:'t',s:v||el.placeholder,...font,c:col(v?s.color:getComputedStyle(el,'::placeholder').color),grow:true};
   return ring?{t:'f',n:'field',...b,bg:null,bc:null,bw:0,r:0,dir:'H',gap:0,pad:[0,0,0,0],al:'center',ju:'normal',op:1,minW:0,grow:true,kids:[t],ring}:t}
  if(txt&&!painted&&!el.children.length)return{t:'t',s:txt,...font,c:col(s.color),grow};
  const bw=px(s.borderTopWidth);
  const kids=txt?[{t:'t',s:txt,...font,c:col(s.color)}]:[...el.children].map(k=>walk(k,r)).filter(Boolean);
  return{t:'f',disp:s.display,n:(el.className||'').toString().split(' ')[0],...b,bg:col(s.backgroundColor),bc:bw?col(s.borderTopColor):null,bw,r:Math.min(px(s.borderTopLeftRadius)||0,r.height/2),
   dir:s.flexDirection.startsWith('column')?'V':'H',gap:px(s.columnGap)||0,pad:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].map(p=>px(p)+bw),
   al:s.alignItems,ju:s.justifyContent,op,minW:px(s.minWidth)||0,grow,kids,
   ring,halo:(m=>!ring&&m?{c:col(m[1]),w:+m[2]}:null)(s.boxShadow.match(/^(rgba?\([^)]*\)) 0px 0px 0px ([\d.]+)px$/))}};
 const el=document.querySelector(sel);return walk(el,el.getBoundingClientRect())};
