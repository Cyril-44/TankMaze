import {driveControls} from './controls';
import {voice} from './voice';
import {roomComms} from './comms';
import {colors,shades,names,hideBoard,updateBoard,refreshLinks,tint} from './scoreboard';
import {serverPicker} from './servers';
import {PracticeBot} from '../../packages/core/src/bot';
import {TANK_HULL,TANK_TREADS,TANK_SOLID,tankCorners} from '../../packages/core/src/tank-shape';
import {CLASSIC_BODY,classicWallPoints,turretShapes,worldPoint} from '../../packages/core/src/classic-geometry';
import {WEAPONS,weaponStatus,laserPreview,crateScale,deathRayRadius} from '../../packages/core/src/weapons';
import Phaser from 'phaser';
import {ArenaPresentation} from './presentation';
import {flashStep} from '../../packages/core/src/classic-motion';
import {CLASSIC_SOUND} from './classic-sound';
import {CRATE_ICONS} from './crate-icons';
import {newGame,newClassicRound,tick,FixedClock,CFG,HZ,FFA_TICKS,type GameEvent,type Game} from '../../packages/core/src/index';
import {RoomLink,type HostMessage,type Roster} from './room';
import {fittedMaze} from '../../packages/core/src/maze';
const nextMaze=(seed:number,previous?:Parameters<typeof fittedMaze>[1])=>{
  const field=document.querySelector<HTMLElement>('#playfield');
  const hud=document.querySelector<HTMLElement>('.hud');
  const width=field?.clientWidth||window.innerWidth;
  const height=(field?.clientHeight||window.innerHeight)-(hud?.offsetHeight||0);
  return fittedMaze(seed,previous,width/Math.max(1,height));
};
const randomSeed=()=>globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector(s) as T;
const controls=driveControls(),down=controls.held;
let link:RoomLink|null=null, roomCode='', mySeat:number|null=null, remoteWaiting=false, rematch=0;
let roster:Roster=[];
let winnerName='';
const population=()=>roster.length?roster.filter(Boolean).length:2;
const isFFA=()=>mySeat!==null&&gameState.tanks.length>2;
type OfflineMode='local'|'solo';
let offlineMode:OfflineMode='local', bot:PracticeBot|null=null;
const modeScores:Partial<Record<OfflineMode,Pick<Game,'score'|'stats'>>>={};
let suspendedRound=1, suspendedGame:ReturnType<typeof newGame>|null=null, sendAt=-Infinity, lastInput='';
const nickname=bindNickname();
const playerName=(seat:number)=>mySeat===null&&offlineMode==='solo'
  ?seat===1?'陪练':nickname()||names[seat]
  :roster[seat]?.nick||names[seat];
const disconnects:Record<string,string>={kicked:'管理员已将你移出房间。',banned:'你已被此子服封禁。',room_closed:'管理员已关闭该房间。',server_closed:'管理员已停用或迁移此子服。',origin_removed:'此子服已停止接受当前网站的连接。'};
const messages:Record<string,string>={missing_room:'找不到这个房间，检查邀请码和服务器地址。',bad_code:'请输入 6 位邀请码。',room_full:'房间已满。',old_host:'这台服务器仅支持双人房，请更新后端或选择其他服务器。',server_full:'服务器人数或房间数已满。',invalid_message:'版本不匹配或消息无效。',invalid_input:'服务器拒绝了操作输入。'};

let round=1, arenaMap=nextMaze(randomSeed()), roundPause=0, suspendedPause=0;
let gameState=newGame(arenaMap), debug=false, muted=true;
const soundPool=new Map<keyof typeof CLASSIC_SOUND,HTMLAudioElement[]>();
const clock=new FixedClock();
const marks:{x:number;y:number;kind:string;frames:number}[]=[];
const winner=(i:number)=>(mySeat!==null&&winnerName||playerName(i))+'获胜';
const matchText=()=>{
  if(remoteWaiting)return '等待玩家';
  if(gameState.result==='draw')return '平局';
  if(gameState.result!==null)return winner(gameState.result);
  if(gameState.settleAt!==null)return '尚未结算 · '+Math.ceil((gameState.settleAt-gameState.tick)/HZ)+' 秒';
  return '交战中';
};
function updateMatchState(){
  const node=$('#match-state'), text=matchText(); if(node.textContent!==text)node.textContent=text;
}
function refreshBoard(show=false){
  updateBoard(gameState,roster,mySeat,playerName,debug,show);
}
const ui=()=>{
  const ffa=isFFA(),self=ffa?mySeat!:0;
  $('#hud-right').hidden=$('#pause-right').hidden=ffa;
  $('#ffa-count').hidden=!ffa;
  const ink=ffa?'color-mix(in srgb, '+tint(self)+' 65%, white)':'';
  $('#hud-left').style.color=$('#pause-left').style.color=ink;
  $('#pause-name').textContent=playerName(self);
  $('#player2-name').textContent=playerName(1);
  if(ffa){
    const alive=gameState.tanks.filter(t=>t.alive).length;
    const label=roster[self]?.playing===false?'候场':gameState.tanks[self].alive?'存活':'观战';
    const text=label+' '+alive+'/'+population();
    if($('#ffa-count').textContent!==text)$('#ffa-count').textContent=text;
  }
  for(const i of ffa?[0]:[0,1]){
    const value=String(gameState.score[ffa?self:i]);
    for(const prefix of ['#score','#hud-score']){
      const node=$(prefix+i);
      if(node.textContent!==value)node.textContent=value;
    }
  }
  refreshBoard();
  const r=gameState.result,f=r==='draw'?'平局':r===null?'交战中':winner(r);
  const left=Math.max(0,Math.ceil((FFA_TICKS-gameState.tick)/HZ));
  const roundText='ROUND '+String(round).padStart(2,'0')+(ffa?' · '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'');
  if($('#hud-round').textContent!==roundText){
    $('#round-code').textContent=roundText;
    $('#hud-round').textContent=roundText;
  }
  $('#round-score').textContent=ffa?'按住 Tab 查看得分':gameState.score.join('  :  ');
  updateMatchState(); $('#round-title').textContent=r===null?'':f;
  $('#round-overlay').hidden=remoteWaiting||r===null;
  refreshWeapons();
  $('#next-round').textContent=mySeat!==null?'全员按 R 提前换图 '+rematch+'/'+population():'下一局自动开始 · R 跳过';
};
function refreshWeapons(){
  const ffa=isFFA();
  for(const p of gameState.tanks){
    if(ffa&&p.id!==mySeat)continue;
    const node=$('#weapon'+(ffa?0:p.id)), label=p.alive?weaponStatus(gameState,p):roster[p.id]?.playing===false?'下局上场':'已出局';
    if(node.textContent!==label)node.textContent=label;
  }
}
function restart(clear=false){
  if(!clear&&gameState.settleAt!==null&&!remoteWaiting)return;
  if(mySeat!==null){
    if(!remoteWaiting&&!clear){down.clear();sendLocalInput(performance.now(),true);link?.ready();}
    return;
  }
  roundPause=0;round=clear?1:round+1;arenaMap=nextMaze(randomSeed(),arenaMap);gameState=clear?newGame(arenaMap,[0,0],offlineMode==='solo'):newClassicRound(arenaMap,gameState,offlineMode==='solo');bot=offlineMode==='solo'?new PracticeBot():null;clock.reset();down.clear();marks.length=0;ui();
}
function status(text:string){$('#room-status').textContent=text;}
type View='home'|'play'|'pause'|'settings'|'pausedSettings'|'rooms';
let view:View='home';
let hintTimer:ReturnType<typeof setTimeout>;
function hint(text:string){
  clearTimeout(hintTimer);
  const node=$(view==='play'?'#play-hint':'#hint');
  node.textContent=text;node.hidden=false;
  hintTimer=setTimeout(()=>node.hidden=true,2600);
}
function bindNickname(){
  const key='tank-nickname-v1';
  const fields=['home-nick','settings-nick','nickname','room-nick'].map(id=>$<HTMLInputElement>('#'+id));
  const clean=(value:string)=>Array.from(value.replace(/[\p{C}]/gu,'').trim()).slice(0,12).join('');
  let name='';
  try{name=clean(localStorage.getItem(key)??'');}catch{}
  for(const field of fields){
    field.value=name;
    const save=()=>{
      name=clean(field.value);
      for(const other of fields)if(other!==field)other.value=name;
      try{
        if(name)localStorage.setItem(key,name);
        else localStorage.removeItem(key);
      }catch{hint('浏览器未能保存昵称，仅本次有效。');}
    };
    field.oninput=e=>{if(!(e as InputEvent).isComposing)save();};
    field.addEventListener('compositionend',save);
    field.onblur=()=>{field.value=name;};
    field.onfocus=()=>controls.reset();
    field.onkeydown=e=>{
      if(!e.isComposing&&(e.key==='Enter'||e.key==='Escape'&&field.id==='home-nick')){
        e.preventDefault();e.stopPropagation();field.blur();
      }
    };
  }
  return ()=>name;
}
const focusArena=()=>document.querySelector('canvas')?.focus({preventScroll:true});
function stopDriving(){voice.hold(false);controls.reset();sendLocalInput(performance.now(),true);}
let radioAudio:AudioContext|undefined;
function radioTone(){
  if(muted||document.hidden||typeof AudioContext==='undefined')return;
  try{
    const ctx=radioAudio??=new AudioContext(),tone=ctx.createOscillator(),gain=ctx.createGain();
    const t=ctx.currentTime;
    tone.frequency.value=780;tone.frequency.setValueAtTime(1060,t+.047);
    gain.gain.setValueAtTime(.001,t);gain.gain.linearRampToValueAtTime(.045,t+.008);
    gain.gain.exponentialRampToValueAtTime(.001,t+.115);
    tone.connect(gain).connect(ctx.destination);tone.start(t);tone.stop(t+.12);
  }catch{}
}
const comms=roomComms(stopDriving,focusArena,radioTone);
function setView(next:View){
  voice.hold(false);comms.close(false);hideBoard();view=next;
  $('#game').dataset.view=view;
  $('#home').hidden=view!=='home';
  $('#settings').hidden=view!=='settings'&&view!=='pausedSettings';
  if(!$('#settings').hidden){
    $('#nick-tip').textContent=link?'自动保存在此浏览器，下次进入房间时生效。':'最多 12 个字符，自动保存在此浏览器。';
  }
  $('#pause').hidden=view!=='pause';
  $('#room-panel').hidden=view!=='rooms';
  $('#arena').inert=view!=='play';
  $('#round-overlay').inert=view!=='play';
  $('#hint').hidden=true;$('#play-hint').hidden=true;
  controls.reset();clock.reset();sendLocalInput(performance.now(),true);
  if(view==='pause'){
    $('#pause-invite').hidden=!link;$('#pause-link').hidden=true;
    $('#pause-invite').textContent='复制邀请链接';
    $('#pause-title').textContent=link?'游戏菜单':'游戏暂停';
    $('#pause-info').textContent=link?'房间 '+roomCode+' · '+(mySeat!+1)+'P '+playerName(mySeat!)+' · 联机继续计时 · 返场后按住 Tab 查看得分':
      offlineMode==='solo'?controls.hint():'本地双人 · 可在设置里更改按键';
    $('#quit').textContent=link?'退出房间':'返回主菜单';
  }
  if(view==='play')focusArena();
}
const servers=serverPicker(status,()=>setView('rooms'),code=>{
  $<HTMLInputElement>('#room-code').value=code;openRoom(false);
});
function lobbyButtons(){
  $('#browser-list').hidden=!!link;
  $('#room-panel').dataset.waiting=String(!!link);
  $('#current-status').hidden=!!link;
  $('#room-code').toggleAttribute('disabled',!!link);
  $('#invite-link').hidden=true;

  $('#create-room').toggleAttribute('disabled',!!link);
  $('#join-room').toggleAttribute('disabled',!!link);
  $('#leave-room').hidden=!link;
  $('#room-code-box').hidden=!roomCode;
  $<HTMLInputElement>('#share-code').value=roomCode;
  $('#reset').toggleAttribute('disabled',mySeat!==null);
  const solo=mySeat===null&&offlineMode==='solo';
  $('#player2-name').textContent=solo?'陪练':'珊瑚';

  $('#local-mode').setAttribute('aria-pressed',String(mySeat===null&&!solo));
  $('#solo-mode').setAttribute('aria-pressed',String(solo));
  for(const id of ['#solo-mode','#local-mode']) $(id).toggleAttribute('disabled',!!link);
  $('#restart').textContent=mySeat!==null?'准备新回合 · R':'新回合 · R';
  $('#play-mode').textContent=mySeat!==null?'多人联机 · '+(mySeat+1)+'P':solo?'单人陪练':'本地双人';
}
function leaveOnline(){
  voice.leave();comms.connect(null);
  if(suspendedGame){
    gameState=suspendedGame;round=suspendedRound;roundPause=suspendedPause;marks.length=0;suspendedGame=null;
  }
  winnerName='';roster=[];link=null;roomCode='';mySeat=null;remoteWaiting=false;rematch=0;sendAt=-Infinity;lastInput='';
  down.clear(); clock.reset(); ui();lobbyButtons();setView('rooms');servers.browse();
}
function netMessage(m:HostMessage){
  if(m.type==='voice'||m.type==='voiceRoster'){voice.receive(m);return;}
  if(m.type==='chat'||m.type==='radio'){
    if(roster[m.seat])comms.receive(m,playerName(m.seat));
    return;
  }
  if(m.type==='error'&&(m.reason==='chat_limit'||m.reason==='invalid_chat')){
    comms.notice(m.reason==='chat_limit'?'消息未发送，发言过快，请稍后再试。':'消息未发送，请检查内容或长度。',m.draft);return;
  }
  if(m.type==='error'&&Object.hasOwn(disconnects,m.reason)){
    const old=link;leaveOnline();old?.close();status(disconnects[m.reason]);return;
  }
  if(m.type==='error'){status(messages[m.reason]??'操作没成功，请重试。');if(mySeat===null){const old=link;leaveOnline();old?.close();}return;}
  if(m.type==='roster'){roster=m.players;return;}
  if(m.type==='joined'){
    suspendedGame=gameState;suspendedRound=round;suspendedPause=roundPause;
    comms.connect(m.chat?link:null);
    voice.join(m.voice===1?link:null,m.seat);
    roomCode=m.code;mySeat=m.seat;remoteWaiting=true;marks.length=0;controls.reset();clock.reset();lobbyButtons();ui();
    status('你是 '+names[m.seat]+'。把邀请码发给好友。');return;
  }
  if(m.type==='waiting'){
    remoteWaiting=true;rematch=0;down.clear();ui();setView('rooms');status('房间 1 / '+(m.capacity??2)+' · 等待玩家加入，可复制邀请链接。');return;
  }
  const newRound=remoteWaiting||round!==m.round, previousReady=rematch;
  round=m.round;rematch=m.ready;remoteWaiting=false;gameState=m.game;
  if(newRound)winnerName='';
  if(typeof gameState.result==='number'&&!winnerName)winnerName=playerName(gameState.result);
  const votes=rematch+'/'+population();
  if(newRound){
    marks.length=0;sendAt=-Infinity;lastInput='';
    if(view==='rooms'){setView('play');hint(roster[mySeat!]?.playing===false?'观战中 · 下局自动加入 · Tab 计分板':(mySeat!+1)+'P '+names[mySeat!]+' · '+controls.hint()+' · Tab 计分板');}
    else if(view==='play'&&!comms.active())focusArena();
  }
  if(!newRound&&rematch>0&&rematch!==previousReady&&view==='play')hint('申请换图 '+votes+' · 全员按 R 确认');
  for(const e of m.game.events)effect(e);
  if(newRound||rematch!==previousReady)status(population()+' 人已连接 · '+(rematch?'准备新回合 '+votes:'R 申请换图，全员确认后开始'));
  ui();
}
function openRoom(create:boolean){
  if(link)return;
  if(!['http:','https:'].includes(location.protocol)){
    status('离线 HTML 可以玩单人陪练和本地双人。联机请打开已部署的前端网址。');return;
  }
  const code=$<HTMLInputElement>('#room-code').value.trim().toUpperCase();
  if(!create&&!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(code)){status(messages.bad_code);return;}
  status('正在连接…');
  let current:RoomLink;
  const listed=$<HTMLInputElement>('#listed');
  const nick=nickname();
  const capacity=Number($<HTMLSelectElement>('#capacity').value);
  const publish=listed.checked&&!listed.disabled;
  try{
    current=new RoomLink(servers.url(),create?{type:'create',nick,capacity,listed:publish,name:publish?$<HTMLInputElement>('#room-name').value:''}:{type:'join',nick,code},
    m=>{if(link===current)netMessage(m);},
    ()=>{if(link===current){
      const joined=mySeat!==null;leaveOnline();
      status(joined?'连接已断开，请重新加入房间。':'连接失败或超时，请检查地址、服务器状态和允许的前端来源。');
    }},voice.prepare());
  }catch{voice.leave();status('浏览器无法连接该地址，请检查协议和端口。');return;}
  listed.checked=false;$('#room-name').hidden=true;
  servers.stop();link=current;lobbyButtons();
}
function sendLocalInput(now:number,force=false){
  if(mySeat===null||remoteWaiting||!link)return;
  // Send normalized actions, independent of each player's key bindings.
  const cmd=controls.read();
  const key=[cmd.throttle,cmd.turn,cmd.fire].join('/');
  if(force||key!==lastInput||((cmd.throttle||cmd.turn||cmd.fire)&&now-sendAt>=150)){link.input(cmd);lastInput=key;sendAt=now;}
}
function flipDebug(){
  debug=!debug;$('#debug').setAttribute('aria-pressed',String(debug));$('#telemetry').hidden=!debug;
  refreshBoard();
}
window.addEventListener('keydown',e=>{
  if($<HTMLDialogElement>('#servers').open||$<HTMLDialogElement>('#room-actions').open)return;
  if(mySeat!==null&&e.code==='F8'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    e.preventDefault();
    if(!e.repeat)voice.toggleAll();
    return;
  }
  if(view==='play'&&mySeat!==null&&comms.key(e))return;
  if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing||controls.rebind(e))return;
  if(e.code==='Escape'){
    e.preventDefault();if(e.repeat)return;
    if(view==='play')setView('pause');
    else if(view==='pause')setView('play');
    else if(view==='pausedSettings'||view==='settings')done();
    else if(view==='rooms'){
      if(link){exitRoom();return;}
      closeBrowser();
    }
    return;
  }
  if(e.target instanceof HTMLInputElement)return;
  if((view==='home'||view==='pause')&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){
    const buttons=Array.from($(view==='home'?'#home':'#pause').querySelectorAll<HTMLButtonElement>('button:not([hidden]):enabled'));
    const i=buttons.indexOf(document.activeElement as HTMLButtonElement),step=['ArrowUp','ArrowLeft'].includes(e.code)?-1:1;
    e.preventDefault();buttons[i<0?(step>0?0:buttons.length-1):(i+step+buttons.length)%buttons.length]?.focus();
    return;
  }
  if(view!=='play')return;
  if(mySeat!==null&&e.code==='KeyV'){
    e.preventDefault();if(!e.repeat)voice.hold(true);
    return;
  }
  if(e.code==='Tab'){
    e.preventDefault();
    if(!e.repeat)refreshBoard(true);
    return;
  }
  if(e.target instanceof HTMLButtonElement&&(e.code==='Enter'||e.code==='Space'))return;
  if(mySeat!==null&&(e.code==='KeyT'||e.code==='KeyB')){
    if(!e.repeat)hint('此服务器需升级后端才能使用聊天和无线电。');
    return;
  }
  const playable=controls.matches(e.code,mySeat===null&&offlineMode==='local');
  if(e.code==='KeyR'||e.code==='Backquote'||playable)e.preventDefault();
  if(!e.repeat&&e.code==='KeyR'){restart();return;}
  if(!e.repeat&&e.code==='Backquote'){flipDebug();return;}
  if(playable&&!e.repeat){down.add(e.code);sendLocalInput(performance.now());}
});
window.addEventListener('keyup',e=>{
  if(e.code==='KeyV')voice.hold(false);
  comms.release(e.code);
  if(e.code==='Tab')hideBoard();
  if(down.delete(e.code))sendLocalInput(performance.now());
});
function releaseControls(){comms.close(false);hideBoard();stopDriving();clock.reset();}
window.addEventListener('blur',releaseControls);
document.addEventListener('visibilitychange',releaseControls);
function selectMode(mode:OfflineMode){
  if(link)return;
  modeScores[offlineMode]={score:gameState.score,stats:gameState.stats};
  offlineMode=mode;
  roundPause=0;round=1;arenaMap=nextMaze(randomSeed(),arenaMap);gameState=newGame(arenaMap,modeScores[mode]?.score,mode==='solo',modeScores[mode]?.stats);
  bot=mode==='solo'?new PracticeBot():null;
  controls.reset();clock.reset();marks.length=0;ui();
  lobbyButtons();setView('play');
  hint(mode==='solo'?controls.hint()+' · Esc 菜单':'薄荷 '+controls.keys(0)+'　·　珊瑚 '+controls.keys(1)+'　·　Esc 菜单');
}
function chooseServer(){
  setView('rooms');
  servers.open();
}
function exitRoom(){
  const old=link;leaveOnline();old?.close();status('');
}
function done(){
  if(view==='pausedSettings'&&!link&&offlineMode==='solo')ui();
  setView(view==='pausedSettings'?'pause':'home');
}
$('#solo-mode').onclick=()=>selectMode('solo');
$('#local-mode').onclick=()=>selectMode('local');
$('#room-toggle').onclick=chooseServer;
function closeBrowser(){servers.stop();setView('home');$('#room-toggle').focus();}
$('#close-servers').onclick=closeBrowser;
$('#options').onclick=()=>setView('settings');
$('#pause-options').onclick=()=>setView('pausedSettings');
$('#done').onclick=done;
$('#resume').onclick=()=>setView('play');
$('#quit').onclick=()=>{if(link)exitRoom();else setView('home');};
$('#screen').onclick=$('#fullscreen').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{hint('当前浏览器不支持全屏，可尝试 F11。');}
};
document.addEventListener('fullscreenchange',()=>{
  $('#fullscreen span').textContent=document.fullscreenElement?'退出全屏':'全屏';
  if(!document.fullscreenElement&&view==='play'){
    if(comms.active())comms.close();else setView('pause');
  }
});
$('#create-form').onsubmit=e=>{
  e.preventDefault();$<HTMLDialogElement>('#room-actions').close();openRoom(true);
};
$('#join-form').onsubmit=e=>{
  e.preventDefault();
  const code=$<HTMLInputElement>('#room-code').value.trim().toUpperCase();
  if(!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(code)){
    $('#code-error').textContent=messages.bad_code;return;
  }
  $<HTMLDialogElement>('#room-actions').close();openRoom(false);
};
$('#leave-room').onclick=exitRoom;
$('#copy-code').onclick=async()=>{
  const field=$<HTMLInputElement>('#share-code');
  try{await navigator.clipboard.writeText(field.value);status('邀请码已复制。');}
  catch{field.focus();field.select();status('已选中邀请码，按 ⌘C 或 Ctrl+C 复制。');}
};
$('#copy-link').onclick=async()=>{
  if(!roomCode)return;
  const field=$<HTMLInputElement>('#invite-link');
  field.value=servers.invite(roomCode);
  try{await navigator.clipboard.writeText(field.value);status('已复制邀请链接，包含服务器地址和邀请码。');}
  catch{field.hidden=false;field.focus();field.select();status('已选中邀请链接，按 ⌘C 或 Ctrl+C 复制。');}
};
$('#pause-invite').onclick=async()=>{
  if(!roomCode)return;
  const field=$<HTMLInputElement>('#pause-link');
  field.value=servers.invite(roomCode);
  try{await navigator.clipboard.writeText(field.value);$('#pause-invite').textContent='邀请链接已复制';}
  catch{field.hidden=false;field.focus();field.select();}
};
$('#restart').onclick=()=>{setView('play');restart();};
$('#next-round').onclick=()=>{restart();focusArena();};
$('#reset').onclick=()=>{
  delete modeScores.local;delete modeScores.solo;
  restart(true);ui();hint('比分已清零');
};
$('#debug').onclick=flipDebug;
$('#sound').onclick=()=>{
  muted=!muted;
  if(muted)for(const pool of soundPool.values())for(const clip of pool)clip.pause();
  else sfx({kind:'sound',sound:'pickup'});
  $('#sound').textContent=muted?'音效：关':'音效：开';
  $('#sound').setAttribute('aria-pressed',String(!muted));
};
function sfx(e:GameEvent){
  if(muted||!e.sound)return;
  const key=e.sound, pool=soundPool.get(key)??[];
  let audio=pool.find(a=>a.paused||a.ended);
  if(!audio&&pool.length<3){audio=new Audio(CLASSIC_SOUND[key]);pool.push(audio);soundPool.set(key,pool);}
  if(!audio)return;
  audio.volume=(key==='bounceA'||key==='bounceB')?.18:.32;
  audio.currentTime=0;
  void audio.play().catch(()=>{});
}
function effect(e:GameEvent){
  sfx(e);
  if((e.kind==='hit'||e.kind==='bounce'||e.kind==='pickup'||e.kind==='blast'||e.kind==='skid')&&e.x!==undefined&&e.y!==undefined)marks.push({x:e.x,y:e.y,kind:e.kind,frames:24});
}
class Arena extends Phaser.Scene{
  private floor!:Phaser.GameObjects.Graphics;
  private floorSprite?:Phaser.GameObjects.Image;
  private floorKey='';
  private presentation=new ArenaPresentation();
  private previews=new WeakMap<Game['tanks'][number],{tick:number;lines:ReturnType<typeof laserPreview>}>();
  private art!:Phaser.GameObjects.Graphics;
  private crateSprites:Phaser.GameObjects.Image[]=[];
  private logicalSize='';
  private pixelWidth=0;
  private pixelHeight=0;
  private scaleXWorld=1;
  private scaleYWorld=1;
  private density=0;
  private resizePending=true;
  private floorBuffer?:HTMLCanvasElement;
  private shakeMark:typeof marks[number]|null=null;
  private smokeTick=-1;
  private smokeRound='';
  private smoke:{x:number;y:number;vx:number;vy:number;born:number;color:number;phase:number}[]=[];
  private smokeTrail(g:typeof gameState){
    const key=[round,g.map.width,g.map.height,(g.map as {seed?:number}).seed,mySeat,offlineMode].join('/');
    if(key!==this.smokeRound||g.tick<this.smokeTick){this.smoke.length=0;this.smokeTick=-1;this.smokeRound=key;}
    if(g.tick-this.smokeTick>=2&&g.result===null){
      this.smokeTick=g.tick;
      this.smoke=this.smoke.filter(s=>g.tick-s.born<28);
      for(const b of g.balls)if(b.kind==='homing'){
        const v=Math.hypot(b.vx,b.vy)||1,dx=b.vx/v,dy=b.vy/v;
        const phase=((g.tick*11+(b.spawned??0)*7)%15-7)*.28;
        this.smoke.push({x:b.x-dx*7-dy*phase,y:b.y-dy*7+dx*phase,
          vx:-dx*.38-dy*phase*.06,vy:-dy*.38+dx*phase*.06,
          born:g.tick,color:b.homeTarget===undefined?0x8c8984:colors[b.homeTarget],phase});
      }
    }
    for(const puff of this.smoke){
      const age=g.tick-puff.born, fade=Math.max(0,1-age/28);
      const x=puff.x+puff.vx*age,y=puff.y+puff.vy*age,r=2.4+.17*age;
      this.art.fillStyle(puff.color,fade*.76).fillCircle(x,y,r);
      this.art.fillStyle(puff.color,fade*.26).fillCircle(x+1.1,y-1.25,r*1.42);
    }
  }
  preload(){
    for(const [kind,svg] of Object.entries(CRATE_ICONS))
      this.load.svg('crate-'+kind,'data:image/svg+xml;base64,'+btoa(svg),{width:256,height:256});
  }
  create(){
    this.floor=this.add.graphics().setDepth(0);
    this.art=this.add.graphics().setDepth(2);
    // Avoid half-pixel translations from the camera center on odd-sized buffers.
    this.cameras.main.setOrigin(0,0);
    const canvas=this.game.canvas;
    canvas.tabIndex=0;
    canvas.setAttribute('aria-label','坦克迷宫');
    canvas.addEventListener('pointerdown',()=>{comms.close(false);canvas.focus();});
    if(typeof ResizeObserver!=='undefined'){
      const observer=new ResizeObserver(()=>{this.resizePending=true;});
      observer.observe($('#map-canvas'));
      this.events.once('shutdown',()=>observer.disconnect());
    }
    this.draw();
  }
  // The simulation stays in maze units. Only the drawing surfaces track physical pixels.
  private syncViewport(w:number,h:number){
    const size=w+'x'+h;
    const density=window.devicePixelRatio||1;
    if(this.logicalSize===size&&!this.resizePending&&this.density===density)return false;
    if(this.logicalSize!==size){
      $('#arena').style.setProperty('--arena-ratio',String(w/h));
      this.logicalSize=size;
    }
    this.density=density;
    this.resizePending=false;
    const box=$('#map-canvas').getBoundingClientRect();
    const width=box.width*density||w,height=box.height*density||h;
    // Fit native 4K while bounding memory for extreme zoom and high-DPI monitors.
    const limit=Math.min(1,Math.sqrt(8_400_000/(width*height)),5120/Math.max(width,height));
    const pw=Math.max(1,Math.round(width*limit)),ph=Math.max(1,Math.round(height*limit));
    if(this.pixelWidth!==pw||this.pixelHeight!==ph){
      this.pixelWidth=pw;this.pixelHeight=ph;
      this.scale.resize(pw,ph);
      this.cameras.main.setViewport(0,0,pw,ph);
    }
    this.scaleXWorld=pw/w;this.scaleYWorld=ph/h;
    this.floor.setScale(this.scaleXWorld,this.scaleYWorld);
    this.art.setScale(this.scaleXWorld,this.scaleYWorld);
    return true;
  }
  private cacheFloor(){
    const w=this.pixelWidth,h=this.pixelHeight;
    if(!this.floorBuffer||this.floorBuffer.width!==w||this.floorBuffer.height!==h){
      if(this.floorBuffer)this.textures.remove('arena-floor');
      // A plain canvas texture avoids a full pixel readback on every resize.
      const buffer=document.createElement('canvas');
      buffer.width=w;buffer.height=h;
      buffer.getContext('2d',{alpha:false});
      this.textures.create('arena-floor',buffer)!.add('__BASE',0,0,0,w,h);
      this.floorBuffer=buffer;
      if(!this.floorSprite)this.floorSprite=this.add.image(0,0,'arena-floor').setOrigin(0,0).setDepth(0);
      else this.floorSprite.setTexture('arena-floor');
    }
    this.floor.setVisible(true).generateTexture(this.floorBuffer,w,h).setVisible(false);
  }
  draw(){
    const a=this.art,g=gameState,{width:w,height:h,cell,walls}=g.map;
    const resized=this.syncViewport(w,h);
    a.clear();
    if(g.map.classic){
      let recent:typeof marks[number]|undefined;for(let i=marks.length-1;i>=0;i--)if(marks[i].kind==='hit'||marks[i].kind==='blast'){recent=marks[i];break;}
      if(recent&&recent!==this.shakeMark&&!(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)){
        this.shakeMark=recent;
        this.cameras.main.shake(210,.009,true);
      }else if(!recent)this.shakeMark=null;
    }
    const roundKey=[round,w,h,(g.map as {seed?:number}).seed,mySeat,offlineMode].join('/');
    if(g.map.classic&&(this.floorKey!==roundKey||mySeat!==null||flashStep(g.tick)||g.tick===0))
      this.presentation.capture(g,roundKey,mySeat!==null);
    const floor=this.floor;
    if(this.floorKey!==roundKey||resized){
      this.floorKey=roundKey;
      floor.clear().fillStyle(0xf4ead0).fillRect(0,0,w,h);
      for(let y=0;y<h;y+=cell)for(let x=0;x<w;x+=cell){
        floor.fillStyle((x/cell+y/cell)%2?0xf2e7cc:0xeee1c2).fillRect(x,y,cell,cell);
        for(let jj=14;jj<cell;jj+=15)for(let ii=14;ii<cell;ii+=15)
          floor.fillStyle(0x9c8b63,.16).fillCircle(x+ii,y+jj,.64);
        floor.fillStyle(0x9c8b63,.24).fillCircle(x+cell/2,y+cell/2,1.25);
      }
      for(const r of walls){
        floor.fillStyle(0x776343,.28).fillRect(r.x+2,r.y+3,r.w,r.h);
        floor.fillStyle(0x393c33).fillRect(r.x,r.y,r.w,r.h);
        if(r.w>r.h)floor.fillStyle(0x737464).fillRect(r.x,r.y,r.w,1.5);
        else floor.fillStyle(0x737464).fillRect(r.x,r.y,1.5,r.h);
      }
      this.cacheFloor();
    }
    for(let i=0;i<Math.max(this.crateSprites.length,g.arsenal.crates.length);i++){
      const c=g.arsenal.crates[i];
      const icon=this.crateSprites[i]??(this.crateSprites[i]=this.add.image(0,0,'crate-'+c.kind).setDepth(1));
      icon.setVisible(!!c);
      if(c){
        const size=(g.map.classic ? .30 : .40)*cell*crateScale(c,g.tick);
        icon.setPosition(c.x*this.scaleXWorld,c.y*this.scaleYWorld)
          .setRotation(c.angle??0).setTexture('crate-'+c.kind)
          .setDisplaySize(size*this.scaleXWorld,size*this.scaleYWorld);
      }
    }
    for(const m of g.arsenal.mines){
      const opacity=g.map.classic?(m.armed?Math.min(1,.16+.084*(g.tick-(m.armedAt??g.tick))):
        Math.max(0,1-Math.max(0,g.tick-m.landAt)/24)):(m.armed||g.tick<m.landAt?1:.28);
      if(opacity<=0)continue;
      a.fillStyle(0x34372c,opacity).fillCircle(m.x,m.y,7);
      a.lineStyle(1,colors[m.owner],opacity).strokeCircle(m.x,m.y,8);
      a.fillStyle(m.blastAt===null?(m.armed?0x8bac66:0xceb981):0xeb4c32,opacity)
        .fillCircle(m.x,m.y,2+(m.blastAt!==null&&g.tick%10<5?1.7:0));
    }
    for(const tank of g.tanks){
      if(mySeat!==null&&mySeat!==tank.id||mySeat===null&&offlineMode==='solo'&&tank.id===1)continue;
      if(!tank.alive||tank.equipment?.kind!=='laser'||g.result!==null)continue;
      let preview=this.previews.get(tank);
      if(!preview||preview.tick!==g.tick){
        preview={tick:g.tick,lines:laserPreview(g,tank)};
        this.previews.set(tank,preview);
      }
      for(const {from,to,color} of preview.lines){
        const dx=to.x-from.x,dy=to.y-from.y,len=Math.hypot(dx,dy);
        a.lineStyle(1.5,color,.62);
        for(let i=0;i<len;i+=11){
          const f=i/len,t=Math.min(i+6,len)/len;
          a.lineBetween(from.x+dx*f,from.y+dy*f,from.x+dx*t,from.y+dy*t);
        }
      }
    }
    // A curved ray is stored as many collision segments. Draw a connected
    // path per layer, retaining separate paths for different ages and owners.
    const beams=g.arsenal.beams;
    for(let i=0;i<beams.length;){
      const beam=beams[i],death=beam.kind==='deathRay';
      const opacity=Math.min(1,(beam.until-g.tick)/(death?33:12));
      const color=beam.owner===undefined?beam.color:colors[beam.owner];
      const width=death?deathRayRadius(g,beam)*2:2.8;
      let end=i+1;
      while(end<beams.length){
        const b=beams[end],prev=beams[end-1];
        if(b.kind!==beam.kind||b.owner!==beam.owner||b.until!==beam.until||b.born!==beam.born||
          b.from.x!==prev.to.x||b.from.y!==prev.to.y)break;
        end++;
      }
      const stroke=(size:number,ink:number,alpha:number)=>{
        a.lineStyle(size,ink,alpha*opacity).beginPath().moveTo(beam.from.x,beam.from.y);
        for(let j=i;j<end;j++)a.lineTo(beams[j].to.x,beams[j].to.y);
        a.strokePath();
      };
      stroke(width*1.9,color,.32);stroke(width,color,.95);stroke(width*.41,0xffffff,.85);
      i=end;
    }
    for(const tank of g.tanks){
      if(!tank.alive)continue;
      const p=g.map.classic?this.presentation.tank(tank):tank;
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
      if(g.map.classic){
        for(const poly of turretShapes(p.turret??'bullet')){
          const points=poly.map(([x,y])=>worldPoint(p,x,y));
          a.fillStyle(shades[p.id]).fillPoints(points,true);
          a.lineStyle(.9,0x273029).strokePoints(points,true);
        }
      }else{rect(11,0,22,7,0x273029);rect(12,-.65,18,3.8,colors[p.id]);}
      a.fillStyle(0x2d342a).fillCircle(p.x-.6,p.y,7.1);
      a.fillStyle(colors[p.id]).fillCircle(p.x-.8,p.y-.6,5);
      if(p.equipment)a.lineStyle(1.5,WEAPONS[p.equipment.kind].color,.8).strokeCircle(p.x,p.y,20);
      if(p.equipment?.kind==='deathRay'&&p.equipment.ray&&p.equipment.chargeAt!==null){
        const {x,y}=p.equipment.ray.origin,r=2+Math.max(0,1-(p.equipment.chargeAt-g.tick)/36)*10;
        a.fillStyle(colors[p.id],.45).fillCircle(x,y,r);
        a.fillStyle(0xffffff,.9).fillCircle(x,y,r*.55);
      }
      if(p.id===mySeat&&g.tanks.length>2){
        // Mark the local tank without changing its pose or collision geometry.
        a.fillStyle(0x14242a).fillTriangle(p.x-7,p.y-30,p.x+7,p.y-30,p.x,p.y-20);
        a.fillStyle(0xffffff).fillTriangle(p.x-4,p.y-29,p.x+4,p.y-29,p.x,p.y-23);
      }
      if(mySeat!==null&&voice.speaking(p.id)){
        const x=Math.min(w-10,Math.max(10,p.x+(p.id===mySeat&&g.tanks.length>2?17:0)));
        const y=Math.max(7,p.y-28);
        a.fillStyle(0x10262c,.94).fillRect(x-9,y-7,18,14).fillTriangle(x-3,y+7,x+3,y+7,x,y+10);
        a.fillStyle(0x86ffbd).fillRect(x-6,y-2,2,4).fillRect(x-1,y-5,2,10).fillRect(x+4,y-3,2,6);
      }
      if(debug){
        for(const part of g.map.classic?[CLASSIC_BODY]:TANK_SOLID)a.lineStyle(1,0xfff4ae,1).strokePoints(tankCorners(p,part),true);
        if(g.map.classic)for(const [x,y] of classicWallPoints(p.turret??'bullet')){
          const v=worldPoint(p,x,y);a.fillStyle(0xfff4ae).fillCircle(v.x,v.y,1.3);
        }
      }
    }
    this.smokeTrail(g);
    for(const projectile of g.balls){
      const b=g.map.classic?this.presentation.ball(projectile):projectile;
      if(b.kind!=='homing')a.fillStyle(colors[b.owner],.44).fillCircle(b.x,b.y,5.6);
      const kind=b.kind, ink=kind&&kind!=='shard'?WEAPONS[kind].color:0x322c22;
      if(kind==='homing'){
        const speed=Math.hypot(b.vx,b.vy)||1, dx=b.vx/speed,dy=b.vy/speed;
        const xy=(x:number,y:number)=>({x:b.x+x*dx-y*dy,y:b.y+x*dy+y*dx});
        const polygon=(color:number,coords:number[][])=>a.fillStyle(color).fillPoints(coords.map(([x,y])=>xy(x,y)),true);
        polygon(0x292d2a,[[8.2,0],[4.9,-2.5],[-3.5,-2.5],[-6.4,-4.5],[-6.4,4.5],[-3.5,2.5],[4.9,2.5]]);
        polygon(0xd9d4c5,[[6.7,0],[4.3,-1.65],[-4.8,-1.65],[-4.8,1.65],[4.3,1.65]]);
        polygon(colors[b.owner],[[1.2,-1.65],[-1,-1.65],[-1,1.65],[1.2,1.65]]);
        a.fillStyle(0xffba61,.85).fillCircle(b.x-dx*6.6,b.y-dy*6.6,1.25);
      }else if(kind==='remote'||kind==='gatling'){
        const v=Math.hypot(b.vx,b.vy)||1,dx=b.vx/v,dy=b.vy/v, px=-dy,py=dx;
        a.lineStyle(kind==='gatling'?1.4:2.6,colors[b.owner],.76)
          .lineBetween(b.x-dx*3,b.y-dy*3,b.x-dx*(kind==='gatling'?8:12),b.y-dy*(kind==='gatling'?8:12));
        a.fillStyle(0x302f2b).fillPoints([
          {x:b.x+5*dx,y:b.y+5*dy},{x:b.x-4*dx+2.6*px,y:b.y-4*dy+2.6*py},
          {x:b.x-4*dx-2.6*px,y:b.y-4*dy-2.6*py},
        ],true);
      }else if(kind==='frag'){
        a.fillStyle(0x393431).fillCircle(b.x,b.y,5.1);
        a.lineStyle(1.3,0x9ea09a).strokeCircle(b.x,b.y,4.2);
        a.fillStyle(g.tick%16<8?0xffaa69:0x8d4130).fillCircle(b.x,b.y,1.8);
      }else a.fillStyle(ink).fillCircle(b.x,b.y,kind==='shard'?1.7:CFG.ballRadius);
      if(debug)a.lineStyle(1,shades[b.owner],.85).lineBetween(b.x,b.y,b.x+b.vx*.03,b.y+b.vy*.03);
    }
    for(const m of marks){
      const age=24-m.frames;
      if(g.map.classic&&(m.kind==='hit'||m.kind==='blast')){
        for(let i=0;i<8;i++){
          const k=i+1, direction=k*2.4+m.x*.08+m.y*.033, d=4+age*(.55+(k%3)*.37);
          const x=m.x+Math.cos(direction)*d,y=m.y+Math.sin(direction)*d;
          a.fillStyle(k%2?0x816b58:0x41433a,Math.max(0,(24-age)/24)*.7)
            .fillCircle(x,y,1.3+(k%3)*.7);
        }
        for(let i=0;i<6;i++){
          const direction=i*2.4+m.y*.08,d=3+age*(.24+(i%3)*.2);
          a.fillStyle(0x81786c,.28*(24-age)/24).fillCircle(m.x+Math.cos(direction)*d,m.y+Math.sin(direction)*d,3+age*.3);
        }
      }else if(m.kind==='skid'){
        const fade=Math.max(0,1-age/18);
        for(let i=0;i<4;i++){
          const direction=(i+1)*1.6+m.x*.08+m.y*.033,len=1+age*.35;
          a.fillStyle(0x867b67,fade*.25).fillCircle(m.x+Math.cos(direction)*len,m.y+Math.sin(direction)*len,1.2+age*.12);
        }
      }else if(m.kind==='bounce'&&!debug){
        if(age<10)a.lineStyle(1,0xab502d,.5*(1-age/10)).strokeCircle(m.x,m.y,3+age*.7);
      }else a.lineStyle(2,m.kind==='hit'||m.kind==='blast'?0xad4426:0x2f7354,Math.min(.85,m.frames/17)).strokeCircle(m.x,m.y,4+age*.65);
    }
  }
  update(_t:number,delta:number){
    if(view!=='play'&&(mySeat===null||remoteWaiting)){
      if((view==='pause'||view==='pausedSettings')&&(this.resizePending||this.density!==(window.devicePixelRatio||1)))this.draw();
      return;
    }
    this.presentation.advance(delta);
    clock.frame(delta/1000,()=>{
      for(const m of marks)m.frames--;
      while(marks[0]&&marks[0].frames<=0)marks.shift();
      if(mySeat===null){
        if(gameState.result!==null){
          if(++roundPause>=CFG.roundPauseTicks)restart();
          return;
        }
        tick(gameState,bot?[controls.read(),bot.input(gameState)]:[controls.read(0),controls.read(1)]);
        if(gameState.map.classic&&flashStep(gameState.tick)){
          const g=gameState;
          this.presentation.capture(g,[round,g.map.width,g.map.height,(g.map as {seed?:number}).seed,mySeat,offlineMode].join('/'),false);
        }
        for(const e of gameState.events){effect(e);if(e.kind==='round')ui();}
        if(gameState.settleAt!==null)updateMatchState();
        refreshWeapons();
        if(!$('#scoreboard').hidden)refreshBoard();
      }
    });
    sendLocalInput(performance.now());
    if(debug){
      // The P2P connection can change even when gameplay packets stop.
      if(link)refreshLinks();
      const details=link?link.diagnostics():'seed '+(gameState.map as {seed?:number}).seed;
      const positions=gameState.tanks.filter(t=>!link||t.id===mySeat).map(t=>t.x.toFixed(0)+','+t.y.toFixed(0));
      $('#telemetry').textContent=details+'  /  tick '+gameState.tick+'  /  '+gameState.balls.length+' 发  /  '+positions.join('  ·  ');
    }
    this.draw();
  }
}
ui();lobbyButtons();setView(view);
new Phaser.Game({type:Phaser.CANVAS,antialias:true,pixelArt:false,roundPixels:false,width:arenaMap.width,height:arenaMap.height,parent:'map-canvas',scene:Arena,transparent:false,backgroundColor:'#f4ead0',banner:false,scale:{mode:Phaser.Scale.NONE}});

