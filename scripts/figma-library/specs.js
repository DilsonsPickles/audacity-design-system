// What goes in the Figma library: each component's variant axes, the props each variant renders with, and what is
// editable on an instance (expose). A new component also needs its import adding in harness.jsx.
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
];
