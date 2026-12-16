// What goes in the Figma library: each component's variant axes, the props each variant renders with, and what is
// editable on an instance (expose). A new component also needs its import adding in harness.jsx.
const SECONDARY='Variant=Secondary, Size=Default, State=Idle';
const S=['Idle','Hover','Pressed','Focus','Disabled'];
export const specs=[
 {name:'Button',target:'.button',hug:true,axes:{Variant:['Primary','Secondary'],Size:['Small','Default','Large'],State:S},
  props:a=>({variant:a.Variant.toLowerCase(),size:a.Size.toLowerCase(),children:'Button',icon:''}),expose:{text:'Label',icon:'Icon',iconToggle:'Show icon'}},
 {name:'GhostButton',target:'.ghost-button',axes:{Size:['Tiny','Small','Compact','Medium','Large'],State:['Idle','Hover','Pressed','Focus','Active','Disabled']},
  props:a=>({size:a.Size.toLowerCase(),active:a.State==='Active'}),expose:{icon:'Icon'}},
 {name:'GhostButton / Solid',component:'GhostButton',target:'.ghost-button',axes:{Size:['Tiny','Small','Compact','Medium','Large'],State:['Idle','Hover','Pressed','Focus','Active','Disabled']},
  props:a=>({variant:'solid',size:a.Size.toLowerCase(),active:a.State==='Active'}),expose:{icon:'Icon'}},
 {name:'ToggleButton',target:'.toggle-button',axes:{Active:['False','True'],Size:['20','24','28','32'],State:['Idle','Hover','Focus','Disabled']},
  props:a=>({active:a.Active==='True',size:+a.Size,children:'M'}),expose:{text:'Label'}},
 {name:'ToggleToolButton',target:'.toggle-tool-button',axes:{Active:['False','True'],State:['Idle','Hover','Focus','Disabled']},
  props:a=>({isActive:a.Active==='True',icon:'loop'}),expose:{icon:'Icon'}},
 {name:'Checkbox',target:'.checkbox',axes:{Checked:['False','True'],State:S},props:a=>({checked:a.Checked==='True'}),expose:{}},
 {name:'Radio',target:'.radio',axes:{Checked:['False','True'],State:['Idle','Hover','Focus','Disabled']},props:a=>({checked:a.Checked==='True'}),expose:{}},
 {name:'TextInput',target:'.text-input',width:160,axes:{Content:['Empty','Filled'],Error:['False','True'],State:['Idle','Hover','Focus','Disabled']},
  props:a=>({error:a.Error==='True',placeholder:'Placeholder',defaultValue:a.Content==='Filled'?'Text':''}),expose:{texts:{Placeholder:'Placeholder',Text:'Text'}}},
 {name:'Dropdown',target:'.dropdown__trigger',width:160,axes:{Size:['Small','Default'],State:['Idle','Hover','Focus','Open','Disabled']},
  props:a=>({size:a.Size.toLowerCase(),options:[{value:'a',label:'Option'}],value:'a'}),expose:{text:'Value'}},

 {name:'ToolButton',target:'.tool-button',axes:{State:S},props:()=>({icon:'cut',ariaLabel:'Cut'}),expose:{icon:'Icon'}},
 {name:'TransportButton',target:'.transport-button',axes:{State:[...S,'Recording']},props:a=>({icon:a.State==='Recording'?'record':'skip-back',recording:a.State==='Recording',ariaLabel:'Skip to start'}),expose:{icon:'Icon'}},
 {name:'GhostButton / Label',component:'GhostButton',target:'.ghost-button',hug:true,axes:{State:S},props:()=>({size:'compact',icon:'cog',label:'Label'}),expose:{text:'Label',icon:'Icon'}},

 // Composites: built from the components above. `nest` says which elements become linked instances, and of which variant.
 {name:'DialogHeader',page:'Composites',target:'.dialog-header',width:478,axes:{OS:['macOS','Windows']},
  props:a=>({title:'Dialog title',os:a.OS.toLowerCase(),onClose(){}}),expose:{text:'Title'}},
 {name:'Footer',page:'Composites',target:'.footer',width:478,axes:{'Left button':['False','True']},
  props:a=>({secondaryText:'Cancel',primaryText:'Done',tertiaryText:a['Left button']==='True'?'Reset':undefined}),expose:{},
  nest:()=>[{sel:'.footer__left-group .button',set:'Button',n:'Left',v:SECONDARY,p:[['Label','Reset']]},
   {sel:'.button--secondary',set:'Button',n:'Secondary',v:SECONDARY,p:[['Label','Cancel']]},
   {sel:'.button--primary',set:'Button',n:'Primary',v:'Variant=Primary, Size=Default, State=Idle',p:[['Label','Done']]}]},
 {name:'LabeledInput',page:'Composites',target:'.labeled-input',width:216,axes:{},props:()=>({label:'Label',defaultValue:'Text'}),expose:{text:'Label'},
  nest:()=>[{sel:'.text-input',set:'TextInput',n:'TextInput',v:'Content=Filled, Error=False, State=Idle'}]},
 {name:'LabeledCheckbox',page:'Composites',target:'.labeled-checkbox',width:216,axes:{Checked:['False','True'],State:['Idle','Disabled']},
  props:a=>({label:'Label',checked:a.Checked==='True'}),expose:{text:'Label'},
  nest:a=>[{sel:'.checkbox',set:'Checkbox',n:'Checkbox',v:`Checked=${a.Checked}, State=${a.State}`}]},
 {name:'LabeledFormDivider',page:'Composites',target:'.labeled-form-divider',width:448,axes:{},props:()=>({label:'Section'}),expose:{text:'Label'}},
 {name:'Dialog',page:'Composites',target:'.dialog',hugV:true,clip:true,slot:'.dialog__body',axes:{},
  props:({C,h})=>({isOpen:true,title:'Dialog title',width:480,minHeight:0,onClose(){},footer:h(C.Footer,{primaryText:'Done'})}),expose:{},
  nest:()=>[{sel:'.dialog-header',set:'DialogHeader',n:'Header',v:'OS=macOS'},{sel:'.footer',set:'Footer',n:'Footer',v:'Left button=False'}]},
];
