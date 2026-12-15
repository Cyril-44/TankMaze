import Phaser from 'phaser';
import {newGame,tick,FixedClock,CFG,DEMO,type Input,type GameEvent} from '../../packages/core/src/index';
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector(s) as T;
const colors=[0x39d6bf,0xff765e];
const names=['薄荷','珊瑚'];
const layouts=[['KeyW','KeyS','KeyA','KeyD','KeyQ'],['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter']];
const down=new Set<string>();
const fmt=(s:string)=>({ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Enter:'Enter',Space:'Space'}[s]??s.replace('Key','').replace('Digit',''));
try{const v=JSON.parse(localStorage.getItem('tank-layout')??'null');if(Array.isArray(v)&&v.length===2&&v.every(a=>Array.isArray(a)&&a.length===5&&a.every(s=>typeof s==='string'))&&new Set(v.flat()).size===10&&v.flat().every(k=>!['KeyR','Backquote','Escape','Tab'].includes(k))) layouts.splice(0,2,...v);}catch{}
let binding:[number,number]|null=null;
let gameState=newGame(), debug=false, audio:AudioContext|null=null, muted=true;
const clock=new FixedClock();
const marks:{x:number;y:number;kind:string;frames:number}[]=[];
const ui=()=>{gameState.score.forEach((n,i)=>$('#score'+i).textContent=String(n));$('#match-state').textContent=gameState.result==='draw'?'平局 · 按 R 再来':gameState.result===null?'交战中':names[gameState.result]+'获胜 · 按 R 再来';};
function controls(){
  for(let i=0;i<2;i++) for(let j=0;j<5;j++){
    const b=$<HTMLButtonElement>('#key-'+i+'-'+j);
    b.textContent=binding?.[0]===i&&binding[1]===j?'按键…':fmt(layouts[i][j]);
    b.onclick=()=>{binding=[i,j];down.clear();controls();};
  }
}
function restart(clear=false){gameState=newGame(DEMO,clear?[0,0]:gameState.score);clock.reset();down.clear();marks.length=0;ui();}
function flipDebug(){debug=!debug;$('#debug').setAttribute('aria-pressed',String(debug));$('#telemetry').hidden=!debug;}
function read(i:number):Input{const k=layouts[i];return {throttle:+down.has(k[0])-+down.has(k[1]),turn:+down.has(k[3])-+down.has(k[2]),fire:down.has(k[4])};}
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(binding){
    if(e.repeat)return;
    if(e.code==='Tab')return;
    e.preventDefault();const [i,j]=binding;
    if(!['KeyR','Backquote','Escape','Unidentified'].includes(e.code)&&!/^(Shift|Alt|Meta|Control)/.test(e.code)&&!layouts.some((row,k)=>row.some((key,l)=>key===e.code&&(i!==k||j!==l)))){
      layouts[i][j]=e.code;
      try{localStorage.setItem('tank-layout',JSON.stringify(layouts));}catch{}
    }
    binding=null;controls();return;
  }
  if(e.target instanceof HTMLButtonElement&&(e.code==='Enter'||e.code==='Space'))return;
  if(e.code==='KeyR'||e.code==='Backquote'||layouts.some(row=>row.includes(e.code)))e.preventDefault();
  if(!e.repeat&&e.code==='KeyR'){restart();return;}
  if(!e.repeat&&e.code==='Backquote'){flipDebug();return;}
  down.add(e.code);
});
window.addEventListener('keyup',e=>down.delete(e.code));
window.addEventListener('blur',()=>{down.clear();clock.reset();binding=null;controls();});
document.addEventListener('visibilitychange',()=>{down.clear();clock.reset();});
$('#restart').onclick=()=>restart();
$('#reset').onclick=()=>restart(true);
$('#debug').onclick=flipDebug;
$('#sound').onclick=()=>{
  muted=!muted; if(!muted){audio??=new AudioContext();void audio.resume().catch(()=>{});}
  $('#sound').textContent=muted?'声音：关':'声音：开';
  $('#sound').setAttribute('aria-pressed',String(!muted));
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
class Arena extends Phaser.Scene{
  private art!:Phaser.GameObjects.Graphics;
  create(){this.art=this.add.graphics();this.game.canvas.tabIndex=0;this.game.canvas.setAttribute('aria-label','双人坦克迷宫');this.game.canvas.addEventListener('pointerdown',()=>this.game.canvas.focus());this.draw();}
  draw(){
    const a=this.art,g=gameState,{width:w,height:h,walls}=g.map;
    a.clear().fillStyle(0x19232a).fillRect(0,0,w,h);
    for(let y=0;y<h;y+=90)for(let x=0;x<w;x+=90){
      a.fillStyle((x/90+y/90)%2?0x1b282f:0x1f2c34).fillRect(x+1,y+1,88,88);
      a.fillStyle(0x35464d,.52).fillCircle(x+45,y+45,1.4);
    }
    for(const r of walls){
      a.fillStyle(0x080c10,.64).fillRect(r.x+2,r.y+3,r.w,r.h);
      a.fillStyle(0x829a9b).fillRect(r.x,r.y,r.w,r.h);
    }
    for(const p of g.tanks){
      if(!p.alive)continue;
      a.fillStyle(0x0a1115,.74).fillCircle(p.x+1,p.y+3,14);
      const rect=(cx:number,cy:number,w:number,h:number,color:number)=>{
        const cos=Math.cos(p.angle),sin=Math.sin(p.angle);
        const pts=[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]].map(([x,y])=>({x:p.x+(x+cx)*cos-(y+cy)*sin,y:p.y+(x+cx)*sin+(y+cy)*cos}));
        a.fillStyle(color).fillPoints(pts,true);
      };
      rect(-1,-8,22,5,0x101619);rect(-1,8,22,5,0x101619);
      rect(-2,0,20,14,colors[p.id]);rect(8,0,17,5,colors[p.id]);
      a.fillStyle(0xf5fff0,.82).fillCircle(p.x,p.y,3);
      if(debug)a.lineStyle(1,colors[p.id],1).strokeCircle(p.x,p.y,CFG.radius);
    }
    for(const b of g.balls){
      a.fillStyle(colors[b.owner],.24).fillCircle(b.x,b.y,7);
      a.fillStyle(0xf8e9c4).fillCircle(b.x,b.y,CFG.ballRadius);
      if(debug)a.lineStyle(1,colors[b.owner],.7).lineBetween(b.x,b.y,b.x+b.vx*.03,b.y+b.vy*.03);
    }
    for(const m of marks){if(m.kind==='bounce'&&!debug)continue;a.lineStyle(2,m.kind==='hit'?0xffdc90:0x90e8e8,Math.min(1,m.frames/12)).strokeCircle(m.x,m.y,4+(24-m.frames)*.65);}
  }
  update(_t:number,delta:number){
    clock.frame(delta/1000,()=>{
      tick(gameState,[read(0),read(1)]);
      for(const m of marks)m.frames--;
      while(marks[0]&&marks[0].frames<=0)marks.shift();
      for(const e of gameState.events){
        sfx(e);
        if((e.kind==='hit'||e.kind==='bounce')&&e.x!==undefined&&e.y!==undefined)marks.push({x:e.x,y:e.y,kind:e.kind,frames:24});
        if(e.kind==='round')ui();
      }
    });
    if(debug)$('#telemetry').textContent='tick '+gameState.tick+'  /  '+gameState.balls.length+' 发  /  '+gameState.tanks.map(p=>p.x.toFixed(0)+','+p.y.toFixed(0)).join('  ·  ');
    this.draw();
  }
}
controls();ui();
new Phaser.Game({type:Phaser.CANVAS,width:DEMO.width,height:DEMO.height,parent:'arena',scene:Arena,transparent:false,backgroundColor:'#193038',banner:false,scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH}});

