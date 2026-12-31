import type {Input} from '../../packages/core/src/index';

const arrows=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyM'];
const defaults=[['KeyE','KeyD','KeyS','KeyF','KeyQ'],arrows,['KeyW','KeyS','KeyA','KeyD','Space']];
const labels:Record<string,string>={ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Space:'空格'};
const fmt=(code:string)=>labels[code]??code.replace('Key','').replace('Digit','');
const reserved=(code:string,online:boolean)=>!code||['KeyR','Backquote','Escape','Unidentified','Tab'].includes(code)
  ||/^(Shift|Alt|Meta|Control|CapsLock|F\d+$)/.test(code)
  ||online&&(['KeyT','KeyB','KeyV',...arrows].includes(code)||/^(Digit|Numpad)[0-9]$/.test(code));

function load(key:string,fallback:string[][],online:boolean){
  try{
    const saved=JSON.parse(localStorage.getItem(key)??'null');
    // V used to be available for driving. Keep the other custom bindings.
    if(online&&Array.isArray(saved?.[0])&&saved[0].includes('KeyV')){
      const row=saved[0];
      row[row.indexOf('KeyV')]=fallback[0].find(k=>!row.includes(k));
    }
    if(Array.isArray(saved)&&saved.length===fallback.length&&saved.every(row=>Array.isArray(row)
      &&row.length===5&&row.every(k=>typeof k==='string'&&!reserved(k,online)))
      &&new Set(saved.flat()).size===saved.length*5)return saved as string[][];
  }catch{}
  return fallback.map(row=>[...row]);
}
export function driveControls(){
  const localKey='tank-layout-v2',driveKey='tank-drive-v1';
  const rows=[...load(localKey,defaults.slice(0,2),false),...load(driveKey,defaults.slice(2),true)];
  const held=new Set<string>();
  let binding:[number,number]|null=null;
  const tip=document.querySelector<HTMLElement>('#remap-tip')!;
  function paint(message='点击改键，Esc 取消。'){
    tip.textContent=message;
    rows.forEach((row,i)=>row.forEach((code,j)=>{
      const button=document.querySelector<HTMLButtonElement>('#key-'+i+'-'+j)!;
      const selected=binding?.[0]===i&&binding[1]===j;
      button.textContent=selected?'按键…':fmt(code);
      button.setAttribute('aria-pressed',String(selected));
      button.onclick=()=>{held.clear();binding=selected?null:[i,j];paint();};
    }));
  }
  function save(){
    try{
      localStorage.setItem(localKey,JSON.stringify(rows.slice(0,2)));
      localStorage.setItem(driveKey,JSON.stringify(rows.slice(2)));
    }catch{tip.textContent='本次生效，浏览器未保存键位。';}
  }
  document.querySelector<HTMLElement>('#default-keys')!.onclick=()=>{
    binding=null;held.clear();rows.splice(0,3,...defaults.map(row=>[...row]));paint('已恢复默认键位。');save();
  };
  function rebind(e:KeyboardEvent){
    if(!binding)return false;
    if(e.code==='Tab'){binding=null;paint();return true;}
    e.preventDefault();
    if(e.repeat)return true;
    if(e.code==='Escape'){binding=null;paint();return true;}
    const [i,j]=binding;
    if(reserved(e.code,i===2)){
      tip.textContent='此键已保留，请按其他键或按 Esc 取消。';return true;
    }
    if(rows.some((row,k)=>(i===2)===(k===2)&&row.some((key,l)=>key===e.code&&(i!==k||j!==l)))){
      tip.textContent='此键已占用，请按其他键或按 Esc 取消。';return true;
    }
    rows[i][j]=e.code;binding=null;paint();save();return true;
  }
  function read(index=2):Input{
    const pressed=(j:number)=>held.has(rows[index][j])||index===2&&held.has(arrows[j]);
    return {throttle:pressed(0)?(pressed(1) ? .375 : 1):(pressed(1)?-1:0),turn:+pressed(3)-+pressed(2),fire:pressed(4)};
  }
  paint();
  return {
    held,read,rebind,
    reset(){held.clear();if(binding){binding=null;paint();}},
    matches:(code:string,local:boolean)=>local?rows[0].includes(code)||rows[1].includes(code):rows[2].includes(code)||arrows.includes(code),
    keys:(i:number)=>rows[i].map(fmt).join(' '),
    hint:()=>rows[2].slice(0,4).map(fmt).join('')+' 或方向键移动 · '+fmt(rows[2][4])+' 或 M 开火'
  };
}
