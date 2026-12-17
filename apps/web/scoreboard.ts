import type {Game} from '../../packages/core/src/index';
import type {Roster} from './room';

export const colors=[0x51b68c,0xf18860,0x599eef,0xeab52c,0xa87be6,0xe26499,0x32bfcd,0x94be43,
  0xd14943,0x6a71c8,0xe9e7d6,0x75818b,0xc4773e,0x13857b,0xae4a97,0x424b53];
export const shades=colors.map((c,i)=>[0x23745b,0xb64d33][i]??((c&0xfefefe)>>1));
export const names=['薄荷','珊瑚','天蓝','琥珀','紫藤','桃花','青瓷','青柠','赤焰','靛蓝','白雪','银灰','栗子','松绿','莓果','石墨'];
export const tint=(i:number)=>'#'+colors[i].toString(16).padStart(6,'0');
const board=document.querySelector<HTMLElement>('#scoreboard')!;
const rows=document.querySelector<HTMLElement>('#board-rows')!;
let last='';
export function hideBoard(){board.hidden=true;}
export function updateBoard(game:Game,roster:Roster,me:number|null,name:(id:number)=>string,show=false){
  if(show)board.hidden=false;
  if(board.hidden)return;
  const entries=game.tanks.filter(t=>!roster.length||roster[t.id]).map(t=>({
    kills:game.stats?.[t.id]?.kills??0,deaths:game.stats?.[t.id]?.deaths??0,known:!!game.stats,
    id:t.id,score:game.score[t.id],nick:name(t.id),self:me===t.id,
    status:roster[t.id]?.playing===false?'候场':t.alive?'存活':'出局'
  })).sort((a,b)=>b.score-a.score||a.id-b.id);
  const key=JSON.stringify(entries);
  if(last===key)return;
  last=key;
  document.querySelector('#board-summary')!.textContent=entries.length+' 人  ·  '+entries.filter(e=>e.status==='存活').length+' 存活';
  board.style.setProperty('--count',String(Math.max(1,entries.length)));
  rows.replaceChildren(...entries.map(e=>{
    const row=document.createElement('div');
    row.className='board-row';row.dataset.self=String(e.self);
    row.style.setProperty('--tank',tint(e.id));
    row.innerHTML='<svg viewBox="0 0 24 15" aria-hidden="true"><use href="#hud-tank"/></svg><span class="seat"></span><b dir="auto"></b><small></small><span class="life"></span><span class="kills"></span><span class="deaths"></span><span class="ratio"></span><strong></strong>';
    row.querySelector('.seat')!.textContent=(e.id+1)+'P';
    row.querySelector('b')!.textContent=e.nick;
    row.querySelector('small')!.textContent=e.self?'你':'';
    row.querySelector('.life')!.textContent=e.status;
    row.querySelector('.kills')!.textContent=e.known?String(e.kills):'—';
    row.querySelector('.deaths')!.textContent=e.known?String(e.deaths):'—';
    row.querySelector('.ratio')!.textContent=e.deaths?(e.kills/e.deaths).toFixed(2):e.kills?'∞':'—';
    row.querySelector('strong')!.textContent=String(e.score);
    return row;
  }));
}
