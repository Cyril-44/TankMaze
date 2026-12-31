import type {Game} from '../../packages/core/src/index';
import {voice} from './voice';
import type {Roster} from './room';

export const colors=[0x51b68c,0xf18860,0x599eef,0xeab52c,0xa87be6,0xe26499,0x32bfcd,0x94be43,
  0xd14943,0x6a71c8,0xe9e7d6,0x75818b,0xc4773e,0x13857b,0xae4a97,0x424b53];
export const shades=colors.map((c,i)=>[0x23745b,0xb64d33][i]??((c&0xfefefe)>>1));
export const names=['薄荷','珊瑚','天蓝','琥珀','紫藤','桃花','青瓷','青柠','赤焰','靛蓝','白雪','银灰','栗子','松绿','莓果','石墨'];
export const tint=(i:number)=>'#'+colors[i].toString(16).padStart(6,'0');
const board=document.querySelector<HTMLElement>('#scoreboard')!;
const rows=document.querySelector<HTMLElement>('#board-rows')!;
const icons=new Map<number,HTMLButtonElement>();
const links=new Map<number,HTMLElement>();
const linkLabels={
  self:'本机',disabled:'已关闭',unavailable:'不可用',absent:'未加入',idle:'未建连',
  connecting:'连接中',connected:'已连通',disconnected:'已中断',failed:'失败'
};
const voiceLabels={
  speaking:'正在说话',mute:'仅收听',open:'常开',hold:'按住 V 说话',muted:'已单独静音',deaf:'已全静音',
  failed:'语音直连失败，请重新进房',connecting:'正在连接',disconnected:'语音暂时中断',connected:'可收听',idle:'安静',absent:'未加入语音',error:'麦克风不可用'
};
export function refreshLinks(){
  if(board.hidden)return;
  for(const [seat,cell] of links){
    const state=voice.connectionState(seat);
    if(cell.dataset.state===state)continue;
    cell.dataset.state=state;
    cell.textContent=linkLabels[state];
  }
}
function refreshVoice(){
  for(const [seat,button] of icons){
    const state=voice.status(seat);
    if(button.dataset.state===state)continue;
    button.dataset.state=state;
    const self=button.dataset.self==='true';
    button.disabled=self||state==='absent';
    const action=button.disabled?'':state==='muted'?'，点击恢复收听':'，点击静音';
    button.title=button.dataset.name+' · '+voiceLabels[state]+action;
    button.setAttribute('aria-label',button.title);
    if(!self)button.setAttribute('aria-pressed',String(state==='muted'));
  }
}
function speaker(id:number,nick:string,self:boolean){
  const button=document.createElement('button');
  button.className='speaker';button.dataset.name=nick;button.dataset.self=String(self);
  button.innerHTML='<svg viewBox="0 0 20 16" fill="currentColor" aria-hidden="true"><path d="M1 5h4V3h2V1h3v14H7v-2H5v-2H1z"/><path class="waves" d="M12 5h2v6h-2zM16 3h2v2h-2zm2 2h2v6h-2zm-2 6h2v2h-2z"/><path class="cross" d="M12 5l6 6m0-6-6 6" stroke="currentColor" stroke-width="2"/></svg>';
  button.onmousedown=e=>e.preventDefault();
  button.onclick=()=>{voice.toggle(id);refreshVoice();};
  icons.set(id,button);
  return button;
}
let last='';
export function hideBoard(){board.hidden=true;}
export function updateBoard(game:Game,roster:Roster,me:number|null,name:(id:number)=>string,debug:boolean,show=false){
  if(show)board.hidden=false;
  if(board.hidden)return;
  const entries=game.tanks.filter(t=>!roster.length||roster[t.id]).map(t=>({
    kills:game.stats?.[t.id]?.kills??0,deaths:game.stats?.[t.id]?.deaths??0,known:!!game.stats,
    id:t.id,score:game.score[t.id],nick:name(t.id),self:me===t.id,
    status:roster[t.id]?.playing===false?'候场':t.alive?'存活':'出局'
  })).sort((a,b)=>b.score-a.score||a.id-b.id);
  const p2p=debug&&me!==null;
  const key=JSON.stringify([voice.enabled,p2p,entries]);
  if(last===key)return refreshVoice();
  icons.clear();links.clear();
  board.dataset.p2p=String(p2p);
  document.querySelector<HTMLElement>('#board-p2p')!.hidden=!p2p;
  board.dataset.voice=String(voice.enabled);
  document.querySelector<HTMLElement>('#voice-help')!.hidden=!voice.enabled;
  last=key;
  document.querySelector('#board-summary')!.textContent=entries.length+' 人  ·  '+entries.filter(e=>e.status==='存活').length+' 存活';
  board.style.setProperty('--count',String(Math.max(1,entries.length)));
  rows.replaceChildren(...entries.map(e=>{
    const row=document.createElement('div');
    row.className='board-row';row.dataset.self=String(e.self);
    row.style.setProperty('--tank',tint(e.id));
    row.innerHTML='<svg viewBox="0 0 24 15" aria-hidden="true"><use href="#hud-tank"/></svg><span class="seat"></span><b dir="auto"></b><small></small>'+(p2p?'<span class="p2p"></span>':'')+'<span class="life"></span><span class="kills"></span><span class="deaths"></span><span class="ratio"></span><strong></strong>';
    row.querySelector('.seat')!.textContent=(e.id+1)+'P';
    row.querySelector('b')!.textContent=e.nick+(voice.enabled&&e.self?' (你)':'');
    if(voice.enabled)row.querySelector('small')!.replaceWith(speaker(e.id,e.nick,e.self));
    else row.querySelector('small')!.textContent=e.self?'你':'';
    if(p2p)links.set(e.id,row.querySelector<HTMLElement>('.p2p')!);
    row.querySelector('.life')!.textContent=e.status;
    row.querySelector('.kills')!.textContent=e.known?String(e.kills):'—';
    row.querySelector('.deaths')!.textContent=e.known?String(e.deaths):'—';
    row.querySelector('.ratio')!.textContent=e.deaths?(e.kills/e.deaths).toFixed(2):e.kills?'∞':'—';
    row.querySelector('strong')!.textContent=String(e.score);
    return row;
  }));
  refreshLinks();refreshVoice();
}
