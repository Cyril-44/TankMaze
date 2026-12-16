import {PracticeBot} from '../../packages/core/src/bot';
import {TANK_HULL,TANK_TREADS,TANK_SOLID,tankCorners} from '../../packages/core/src/tank-shape';
import {WEAPONS,weaponStatus,laserPreview} from '../../packages/core/src/weapons';
import Phaser from 'phaser';
import {newGame,tick,FixedClock,CFG,HZ,type Input,type GameEvent} from '../../packages/core/src/index';
import {RoomLink,type HostMessage} from './room';
import {nextMaze} from '../../packages/core/src/maze';
const randomSeed=()=>globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector(s) as T;
const colors=[0x51b68c,0xf18860];
const shades=[0x23745b,0xb64d33];
const names=['薄荷','珊瑚'];
const onlineKeys=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyM'] as const;
const layouts=[['KeyE','KeyD','KeyS','KeyF','KeyQ'],[...onlineKeys]] as string[][];
const down=new Set<string>();
const fmt=(s:string)=>({ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Enter:'Enter',Space:'Space'}[s]??s.replace('Key','').replace('Digit',''));
try{const v=JSON.parse(localStorage.getItem('tank-layout-v2')??'null');if(Array.isArray(v)&&v.length===2&&v.every(a=>Array.isArray(a)&&a.length===5&&a.every(s=>typeof s==='string'))&&new Set(v.flat()).size===10&&v.flat().every(k=>!['KeyR','Backquote','Escape','Tab'].includes(k))) layouts.splice(0,2,...v);}catch{}
let binding:[number,number]|null=null;
let link:RoomLink|null=null, roomCode='', mySeat:0|1|null=null, remoteWaiting=false, rematch=0;
type OfflineMode='local'|'solo';
let offlineMode:OfflineMode='local', bot:PracticeBot|null=null;
const modeScores:Record<OfflineMode,[number,number]>={local:[0,0],solo:[0,0]};
let suspendedRound=1, suspendedGame:ReturnType<typeof newGame>|null=null, sendAt=-Infinity, lastInput='';
const playerName=(seat:number)=>mySeat===null&&offlineMode==='solo'&&seat===1?'陪练':names[seat];
const messages:Record<string,string>={missing_room:'找不到这个房间，检查邀请码和服务器地址。',bad_code:'请输入 6 位邀请码。',room_full:'这间房已有两位玩家。',server_full:'服务器房间数已满。',invalid_message:'版本不匹配或消息无效。',invalid_input:'服务器拒绝了操作输入。'};

let round=1, arenaMap=nextMaze(randomSeed());
let gameState=newGame(arenaMap), debug=false, audio:AudioContext|null=null, muted=true;
const clock=new FixedClock();
const marks:{x:number;y:number;kind:string;frames:number}[]=[];
const matchText=()=>{
  if(remoteWaiting)return '等待队友';
  if(gameState.result==='draw')return '平局';
  if(gameState.result!==null)return playerName(gameState.result)+'获胜';
  if(gameState.settleAt!==null)return '尚未结算 · '+Math.ceil((gameState.settleAt-gameState.tick)/HZ)+' 秒';
  return '交战中';
};
function updateMatchState(){
  const node=$('#match-state'), text=matchText(); if(node.textContent!==text)node.textContent=text;
}
const ui=()=>{
  gameState.score.forEach((n,i)=>$('#score'+i).textContent=String(n));
  const r=gameState.result,f=r==='draw'?'平局':r===null?'交战中':playerName(r)+'获胜';
  $('#round-code').textContent='ROUND '+String(round).padStart(2,'0');
  updateMatchState(); $('#round-title').textContent=r===null?'':f;
  $('#round-overlay').hidden=remoteWaiting||r===null;
  refreshWeapons();
  $('#next-round').textContent=mySeat!==null?'准备新回合 '+rematch+'/2':'再来一局 · R';
};
function refreshWeapons(){
  for(const p of gameState.tanks){
    const node=$('#weapon'+p.id), label=p.alive?weaponStatus(gameState,p):'已出局';
    if(node.textContent!==label)node.textContent=label;
  }
}
function controls(){
  for(let i=0;i<2;i++) for(let j=0;j<5;j++){
    const b=$<HTMLButtonElement>('#key-'+i+'-'+j);
    b.textContent=binding?.[0]===i&&binding[1]===j?'按键…':fmt(layouts[i][j]);
    b.onclick=()=>{binding=[i,j];down.clear();controls();};
  }
}
function restart(clear=false){
  if(gameState.settleAt!==null&&!remoteWaiting)return;
  if(mySeat!==null){
    if(!remoteWaiting&&!clear){down.clear();sendLocalInput(performance.now(),true);link?.ready();}
    return;
  }
  round=clear?1:round+1;arenaMap=nextMaze(randomSeed(),arenaMap);gameState=newGame(arenaMap,clear?[0,0]:gameState.score);bot=offlineMode==='solo'?new PracticeBot():null;clock.reset();down.clear();marks.length=0;ui();
}
function status(text:string){$('#room-status').textContent=text;}
function lobbyButtons(){
  $('#create-room').toggleAttribute('disabled',!!link);
  $('#join-room').toggleAttribute('disabled',!!link);
  $('#leave-room').hidden=!link;
  $('#room-code-box').hidden=!roomCode;
  $<HTMLInputElement>('#share-code').value=roomCode;
  $('#reset').toggleAttribute('disabled',mySeat!==null);
  const solo=mySeat===null&&offlineMode==='solo';
  $('#local-controls').hidden=mySeat!==null||solo;
  $('#online-controls').hidden=mySeat===null&&!solo;
  $('#online-controls').setAttribute('aria-label',solo?'单人操作':'联机操作');
  $('#remap-tip').hidden=mySeat!==null||solo;
  $('#player2-name').textContent=solo?'陪练':'珊瑚';
  $('#player2-badge').textContent=solo?'AI':'P2';
  $('#local-mode').setAttribute('aria-pressed',String(mySeat===null&&!solo));
  $('#solo-mode').setAttribute('aria-pressed',String(solo));
  for(const id of ['#solo-mode','#local-mode']) $(id).toggleAttribute('disabled',!!link);
  $('#restart').textContent=mySeat!==null?'准备新回合 · R':'新回合 · R';
  $('#play-mode').textContent=mySeat!==null?'邀请码联机 · '+(mySeat+1)+'P':solo?'单人陪练':'本地双人 · 01';
}
function leaveOnline(){
  if(suspendedGame){
    gameState=suspendedGame;round=suspendedRound;marks.length=0;suspendedGame=null;
  }
  link=null;roomCode='';mySeat=null;remoteWaiting=false;rematch=0;sendAt=-Infinity;lastInput='';
  down.clear(); clock.reset(); ui();lobbyButtons();
}
function netMessage(m:HostMessage){
  if(m.type==='error'){status(messages[m.reason]??'操作没成功，请重试。');if(mySeat===null){const old=link;leaveOnline();old?.close();}return;}
  if(m.type==='joined'){
    suspendedGame=gameState;suspendedRound=round;
    roomCode=m.code;mySeat=m.seat;remoteWaiting=true;marks.length=0;down.clear();binding=null;controls();clock.reset();lobbyButtons();ui();
    status('你是 '+names[m.seat]+'。把邀请码发给队友。');return;
  }
  if(m.type==='waiting'){
    remoteWaiting=true;rematch=0;down.clear();ui();status('等待队友加入。加入后会开新一局。');return;
  }
  const newRound=remoteWaiting||round!==m.round, previousReady=rematch;
  round=m.round;rematch=m.ready;remoteWaiting=false;gameState=m.game;
  if(newRound){marks.length=0;sendAt=-Infinity;lastInput='';focusArena();}
  for(const e of m.game.events)effect(e);
  if(newRound||rematch!==previousReady)status('双方已连接 · '+(rematch?'准备新回合 '+rematch+'/2':'R 申请换图，双方确认后开始'));
  ui();
}
function openRoom(create:boolean){
  if(link)return;
  if(!['http:','https:'].includes(location.protocol)){
    status('离线 HTML 可以玩单人陪练和本地双人。先按 README 启动服务器，再打开它打印的网址。');return;
  }
  const code=$<HTMLInputElement>('#room-code').value.trim().toUpperCase();
  if(!create&&!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(code)){status(messages.bad_code);return;}
  status('正在连接…');
  const current=new RoomLink(create?{type:'create'}:{type:'join',code},
    m=>{if(link===current)netMessage(m);},
    ()=>{if(link===current){leaveOnline();status('连接已断开。重新加入会开始新一局。');}});
  link=current;lobbyButtons();
}
function sendLocalInput(now:number,force=false){
  if(mySeat===null||remoteWaiting||!link)return;
  // Both online seats use identical controls, independent of local remaps.
  const cmd=readKeys(onlineKeys);
  const key=[cmd.throttle,cmd.turn,cmd.fire].join('/');
  if(force||key!==lastInput||now-sendAt>=100){link.input(cmd);lastInput=key;sendAt=now;}
}
function flipDebug(){debug=!debug;$('#debug').setAttribute('aria-pressed',String(debug));$('#telemetry').hidden=!debug;}
function readKeys(k:readonly string[]):Input{return {throttle:+down.has(k[0])-+down.has(k[1]),turn:+down.has(k[3])-+down.has(k[2]),fire:down.has(k[4])};}
function read(i:number):Input{return readKeys(layouts[i]);}
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||e.target instanceof HTMLInputElement)return;
  if(binding){
    if(e.repeat)return;
    if(e.code==='Tab')return;
    e.preventDefault();const [i,j]=binding;
    if(!['KeyR','Backquote','Escape','Unidentified'].includes(e.code)&&!/^(Shift|Alt|Meta|Control)/.test(e.code)&&!layouts.some((row,k)=>row.some((key,l)=>key===e.code&&(i!==k||j!==l)))){
      layouts[i][j]=e.code;
      try{localStorage.setItem('tank-layout-v2',JSON.stringify(layouts));}catch{}
    }
    binding=null;controls();return;
  }
  if(e.target instanceof HTMLButtonElement&&(e.code==='Enter'||e.code==='Space'))return;
  const playable=(mySeat===null&&offlineMode==='local'?layouts.flat():onlineKeys as readonly string[]).includes(e.code);
  if(e.code==='KeyR'||e.code==='Backquote'||playable)e.preventDefault();
  if(!e.repeat&&e.code==='KeyR'){restart();return;}
  if(!e.repeat&&e.code==='Backquote'){flipDebug();return;}
  if(playable){down.add(e.code);sendLocalInput(performance.now());}
});
window.addEventListener('keyup',e=>{down.delete(e.code);sendLocalInput(performance.now());});
window.addEventListener('blur',()=>{down.clear();sendLocalInput(performance.now(),true);clock.reset();binding=null;controls();});
document.addEventListener('visibilitychange',()=>{down.clear();sendLocalInput(performance.now(),true);clock.reset();});
const focusArena=()=>document.querySelector('canvas')?.focus();
function selectMode(mode:OfflineMode){
  if(link)return;
  if(mode!==offlineMode){
    modeScores[offlineMode]=[...gameState.score];
    offlineMode=mode;
    round=1;arenaMap=nextMaze(randomSeed(),arenaMap);gameState=newGame(arenaMap,modeScores[mode]);
    bot=mode==='solo'?new PracticeBot():null;
    down.clear();binding=null;clock.reset();marks.length=0;controls();ui();
  }
  $('#room-panel').hidden=true;$('#room-toggle').setAttribute('aria-expanded','false');
  lobbyButtons();focusArena();
}
$('#solo-mode').onclick=()=>selectMode('solo');
$('#local-mode').onclick=()=>selectMode('local');
$('#room-toggle').onclick=()=>{
  const p=$('#room-panel');p.hidden=!p.hidden;
  $('#room-toggle').setAttribute('aria-expanded',String(!p.hidden));
};
$('#create-room').onclick=()=>openRoom(true);
$('#join-room').onclick=()=>openRoom(false);
$('#room-code').addEventListener('keydown',e=>{if((e as KeyboardEvent).key==='Enter'){e.preventDefault();openRoom(false);}});
$('#room-code').addEventListener('focus',()=>{down.clear();sendLocalInput(performance.now(),true);});
$('#leave-room').onclick=()=>{const old=link;leaveOnline();old?.close();status('已离开房间，可继续本地游戏。');};
$('#copy-code').onclick=async()=>{
  const field=$<HTMLInputElement>('#share-code');
  try{await navigator.clipboard.writeText(field.value);status('邀请码已复制。');}
  catch{field.focus();field.select();status('已选中邀请码，按 ⌘C 或 Ctrl+C 复制。');}
};
$('#restart').onclick=()=>{restart();focusArena();};
$('#next-round').onclick=()=>{restart();focusArena();};
$('#reset').onclick=()=>{restart(true);focusArena();};
$('#debug').onclick=()=>{flipDebug();focusArena();};
$('#sound').onclick=()=>{
  muted=!muted; if(!muted){audio??=new AudioContext();void audio.resume().catch(()=>{});}
  $('#sound').textContent=muted?'声音：关':'声音：开';
  $('#sound').setAttribute('aria-pressed',String(!muted));focusArena();
};
function sfx(e:GameEvent){
  if(muted||!audio||!['fire','hit'].includes(e.kind))return;
  const a=audio,o=a.createOscillator(),g=a.createGain(),t=a.currentTime;
  o.type=e.kind==='fire'?'triangle':'sine';
  o.frequency.setValueAtTime(e.kind==='fire'?285:130,t);
  o.frequency.exponentialRampToValueAtTime(e.kind==='fire'?125:50,t+.09);
  g.gain.setValueAtTime(.075,t);g.gain.exponentialRampToValueAtTime(.001,t+.10);
  o.connect(g).connect(a.destination);o.start(t);o.stop(t+.11);
}
function effect(e:GameEvent){
  sfx(e);
  if((e.kind==='hit'||e.kind==='bounce'||e.kind==='pickup'||e.kind==='blast')&&e.x!==undefined&&e.y!==undefined)marks.push({x:e.x,y:e.y,kind:e.kind,frames:24});
}
class Arena extends Phaser.Scene{
  private art!:Phaser.GameObjects.Graphics;
  create(){this.art=this.add.graphics();this.game.canvas.tabIndex=0;this.game.canvas.setAttribute('aria-label','双人坦克迷宫');this.game.canvas.addEventListener('pointerdown',()=>this.game.canvas.focus());this.draw();}
  draw(){
    const a=this.art,g=gameState,{width:w,height:h,cell,walls}=g.map;
    a.clear().fillStyle(0xf4ead0).fillRect(0,0,w,h);
    for(let y=0;y<h;y+=cell)for(let x=0;x<w;x+=cell){
      a.fillStyle((x/cell+y/cell)%2?0xf2e7cc:0xeee1c2).fillRect(x,y,cell,cell);
      for(let jj=14;jj<cell;jj+=15)for(let ii=14;ii<cell;ii+=15)
        a.fillStyle(0x9c8b63,.16).fillCircle(x+ii,y+jj,.64);
      a.fillStyle(0x9c8b63,.24).fillCircle(x+cell/2,y+cell/2,1.25);
    }
    for(const r of walls){
      a.fillStyle(0x776343,.28).fillRect(r.x+2,r.y+3,r.w,r.h);
      a.fillStyle(0x393c33).fillRect(r.x,r.y,r.w,r.h);
      if(r.w>r.h)a.fillStyle(0x737464).fillRect(r.x,r.y,r.w,1.5);
      else a.fillStyle(0x737464).fillRect(r.x,r.y,1.5,r.h);
    }
    for(const crate of g.arsenal.crates){
      const {x,y}=crate, ink=WEAPONS[crate.kind].color;
      a.fillStyle(0x554c38,.24).fillRoundedRect(x-12,y-9,24,23,4);
      a.fillStyle(0xf5dd9f).fillRoundedRect(x-12,y-12,24,24,4);
      a.lineStyle(2,ink).strokeRoundedRect(x-12,y-12,24,24,4);
      switch(crate.kind){
        case 'laser': a.lineStyle(2,ink).lineBetween(x-7,y+6,x-1,y-5).lineBetween(x-1,y-5,x+3,y+2).lineBetween(x+3,y+2,x+8,y-7);break;
        case 'frag': for(let i=0;i<6;i++)a.lineStyle(2,ink).lineBetween(x,y,x+7*Math.cos(i*Math.PI/3),y+7*Math.sin(i*Math.PI/3));break;
        case 'gatling': for(const j of [-4,0,4])a.lineStyle(2,ink).lineBetween(x-7,y+j,x+7,y+j);break;
        case 'homing':a.lineStyle(2,ink).strokeCircle(x,y,7);a.fillStyle(ink).fillCircle(x,y,2.5);break;
        case 'deathRay':a.lineStyle(3,ink).lineBetween(x-7,y,x+7,y).lineBetween(x+2,y-4,x+7,y).lineBetween(x+2,y+4,x+7,y);break;
        case 'mine':a.fillStyle(ink).fillCircle(x,y,5);a.lineStyle(1,ink).strokeCircle(x,y,8);break;
        case 'remote':a.lineStyle(2,ink).lineBetween(x-6,y+5,x+2,y-5).lineBetween(x+2,y-5,x+7,y+3);a.fillStyle(ink).fillCircle(x+6,y-7,2);break;
      }
    }
    for(const m of g.arsenal.mines){
      a.fillStyle(0x34372c).fillCircle(m.x,m.y,6);
      a.lineStyle(1,0x697a47).strokeCircle(m.x,m.y,8);
      if(g.tick%22<13)a.fillStyle(m.blastAt===null?(m.armed?0x88a94e:0x8e7650):0xe95937).fillCircle(m.x,m.y,2.5);
    }
    for(const tank of g.tanks){
      if(mySeat!==null&&mySeat!==tank.id||mySeat===null&&offlineMode==='solo'&&tank.id===1)continue;
      for(const {from,to,color} of laserPreview(g,tank)){
        const dx=to.x-from.x,dy=to.y-from.y,len=Math.hypot(dx,dy);
        a.lineStyle(1.5,color,.62);
        for(let i=0;i<len;i+=11){
          const f=i/len,t=Math.min(i+6,len)/len;
          a.lineBetween(from.x+dx*f,from.y+dy*f,from.x+dx*t,from.y+dy*t);
        }
      }
    }
    for(const beam of g.arsenal.beams){
      const opacity=Math.min(1,(beam.until-g.tick)/13);
      a.lineStyle(8,beam.color,.20*opacity).lineBetween(beam.from.x,beam.from.y,beam.to.x,beam.to.y);
      a.lineStyle(3,beam.color,.9*opacity).lineBetween(beam.from.x,beam.from.y,beam.to.x,beam.to.y);
    }
    for(const p of g.tanks){
      if(!p.alive)continue;
      a.fillStyle(0x594d35,.24).fillCircle(p.x+1.1,p.y+3,17);
      const rect=(cx:number,cy:number,w:number,h:number,color:number)=>{
        const cos=Math.cos(p.angle),sin=Math.sin(p.angle);
        const pts=[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]].map(([x,y])=>({x:p.x+(x+cx)*cos-(y+cy)*sin,y:p.y+(x+cx)*sin+(y+cy)*cos}));
        a.fillStyle(color).fillPoints(pts,true);
      };
      for(const tread of TANK_TREADS){
        a.fillStyle(0x2d302a).fillPoints(tankCorners(p,tread),true);
        for(const k of [-13,-7,-1,5,11])rect(k,tread.y,1.5,5,0x53564b);
      }
      a.fillStyle(0x29352c).fillPoints(tankCorners(p,TANK_HULL),true);rect(-3,0,26,17,shades[p.id]);rect(-3,-2.8,23,8,colors[p.id]);
      rect(11,0,22,7,0x273029);rect(12,-.65,18,3.8,colors[p.id]);
      a.fillStyle(0x2d342a).fillCircle(p.x-.6,p.y,7.1);
      a.fillStyle(colors[p.id]).fillCircle(p.x-.8,p.y-.6,5);
      if(p.equipment)a.lineStyle(1.5,WEAPONS[p.equipment.kind].color,.8).strokeCircle(p.x,p.y,20);
      if(p.equipment?.kind==='deathRay'&&p.equipment.chargeAt!==null)
        a.lineStyle(2,WEAPONS.deathRay.color,.65).lineBetween(p.x,p.y,p.x+36*Math.cos(p.angle),p.y+36*Math.sin(p.angle));
      if(debug)for(const part of TANK_SOLID)a.lineStyle(1,0xfff4ae,1).strokePoints(tankCorners(p,part),true);
    }
    for(const b of g.balls){
      a.fillStyle(colors[b.owner],.44).fillCircle(b.x,b.y,5.6);
      const kind=b.kind, ink=kind&&kind!=='shard'?WEAPONS[kind].color:0x322c22;
      a.fillStyle(ink).fillCircle(b.x,b.y,kind==='shard'?2.5:CFG.ballRadius);
      if(kind==='remote'||kind==='homing'){
        const v=Math.hypot(b.vx,b.vy);
        a.lineStyle(2,ink,.8).lineBetween(b.x,b.y,b.x-10*b.vx/v,b.y-10*b.vy/v);
      }
      if(debug)a.lineStyle(1,shades[b.owner],.85).lineBetween(b.x,b.y,b.x+b.vx*.03,b.y+b.vy*.03);
    }
    for(const m of marks){
      const age=24-m.frames;
      if(m.kind==='bounce'&&!debug){
        if(age<10)a.lineStyle(1,0xab502d,.5*(1-age/10)).strokeCircle(m.x,m.y,3+age*.7);
      }else a.lineStyle(2,m.kind==='hit'||m.kind==='blast'?0xad4426:0x2f7354,Math.min(.85,m.frames/17)).strokeCircle(m.x,m.y,4+age*.65);
    }
  }
  update(_t:number,delta:number){
    clock.frame(delta/1000,()=>{
      for(const m of marks)m.frames--;
      while(marks[0]&&marks[0].frames<=0)marks.shift();
      if(mySeat===null){
        tick(gameState,bot?[readKeys(onlineKeys),bot.input(gameState)]:[read(0),read(1)]);
        for(const e of gameState.events){effect(e);if(e.kind==='round')ui();}
        if(gameState.settleAt!==null)updateMatchState();
        refreshWeapons();
      }
    });
    sendLocalInput(performance.now());
    if(debug)$('#telemetry').textContent='seed '+(gameState.map as {seed?:number}).seed+'  /  tick '+gameState.tick+'  /  '+gameState.balls.length+' 发  /  '+gameState.tanks.map(p=>p.x.toFixed(0)+','+p.y.toFixed(0)).join('  ·  ');
    this.draw();
  }
}
controls();ui();lobbyButtons();
new Phaser.Game({type:Phaser.CANVAS,width:arenaMap.width,height:arenaMap.height,parent:'arena',scene:Arena,transparent:false,backgroundColor:'#f4ead0',banner:false,scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH}});

