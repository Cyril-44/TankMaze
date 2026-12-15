import Phaser from 'phaser';
import {newGame,tick,FixedClock,CFG,DEMO,type Input,type GameEvent} from '../../packages/core/src/index';
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector(s) as T;
const colors=[0x51b68c,0xf18860];
const shades=[0x23745b,0xb64d33];
const names=['薄荷','珊瑚'];
const layouts=[['KeyE','KeyD','KeyS','KeyF','KeyQ'],['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyM']];
const down=new Set<string>();
const fmt=(s:string)=>({ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Enter:'Enter',Space:'Space'}[s]??s.replace('Key','').replace('Digit',''));
try{const v=JSON.parse(localStorage.getItem('tank-layout-v2')??'null');if(Array.isArray(v)&&v.length===2&&v.every(a=>Array.isArray(a)&&a.length===5&&a.every(s=>typeof s==='string'))&&new Set(v.flat()).size===10&&v.flat().every(k=>!['KeyR','Backquote','Escape','Tab'].includes(k))) layouts.splice(0,2,...v);}catch{}
let binding:[number,number]|null=null;
let gameState=newGame(), debug=false, audio:AudioContext|null=null, muted=true;
const clock=new FixedClock();
const marks:{x:number;y:number;kind:string;frames:number}[]=[];
const ui=()=>{
  gameState.score.forEach((n,i)=>$('#score'+i).textContent=String(n));
  const r=gameState.result,f=r==='draw'?'平局':r===null?'交战中':names[r]+'获胜';
  $('#match-state').textContent=f; $('#round-title').textContent=r===null?'':f;
  $('#round-overlay').hidden=r===null;
};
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
      try{localStorage.setItem('tank-layout-v2',JSON.stringify(layouts));}catch{}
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
const focusArena=()=>document.querySelector('canvas')?.focus();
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
class Arena extends Phaser.Scene{
  private art!:Phaser.GameObjects.Graphics;
  create(){this.art=this.add.graphics();this.game.canvas.tabIndex=0;this.game.canvas.setAttribute('aria-label','双人坦克迷宫');this.game.canvas.addEventListener('pointerdown',()=>this.game.canvas.focus());this.draw();}
  draw(){
    const a=this.art,g=gameState,{width:w,height:h,walls}=g.map;
    a.clear().fillStyle(0xf4ead0).fillRect(0,0,w,h);
    for(let y=0;y<h;y+=90)for(let x=0;x<w;x+=90){
      a.fillStyle((x/90+y/90)%2?0xf2e7cc:0xeee1c2).fillRect(x,y,90,90);
      for(let jj=14;jj<90;jj+=15)for(let ii=14;ii<90;ii+=15)
        a.fillStyle(0x9c8b63,.16).fillCircle(x+ii,y+jj,.64);
      a.fillStyle(0x9c8b63,.24).fillCircle(x+45,y+45,1.25);
    }
    for(const [i,p] of g.map.spawns.entries()){
      a.fillStyle(colors[i],.12).fillCircle(p.x,p.y,21);
      a.lineStyle(1,shades[i],.25).strokeCircle(p.x,p.y,21);
    }
    for(const r of walls){
      a.fillStyle(0x776343,.28).fillRect(r.x+2,r.y+3,r.w,r.h);
      a.fillStyle(0x393c33).fillRect(r.x,r.y,r.w,r.h);
      if(r.w>r.h)a.fillStyle(0x737464).fillRect(r.x,r.y,r.w,1.5);
      else a.fillStyle(0x737464).fillRect(r.x,r.y,1.5,r.h);
    }
    for(const p of g.tanks){
      if(!p.alive)continue;
      a.fillStyle(0x594d35,.24).fillCircle(p.x+1.1,p.y+3,13);
      const rect=(cx:number,cy:number,w:number,h:number,color:number)=>{
        const cos=Math.cos(p.angle),sin=Math.sin(p.angle);
        const pts=[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]].map(([x,y])=>({x:p.x+(x+cx)*cos-(y+cy)*sin,y:p.y+(x+cx)*sin+(y+cy)*cos}));
        a.fillStyle(color).fillPoints(pts,true);
      };
      for(const tread of [-8,8]){
        rect(-1,tread,22,5,0x2d302a);
        for(const k of [-8,-3,2,7])rect(k,tread,1.3,4,0x53564b);
      }
      rect(-2,0,22,15,0x29352c);rect(-2,0,19,12,shades[p.id]);rect(-2,-2,17,6,colors[p.id]);
      rect(9,0,17,6,0x273029);rect(10,-.6,14,3.1,colors[p.id]);
      a.fillStyle(0x2d342a).fillCircle(p.x-.6,p.y,5.4);
      a.fillStyle(colors[p.id]).fillCircle(p.x-.8,p.y-.6,3.8);
      if(debug)a.lineStyle(1,shades[p.id],1).strokeCircle(p.x,p.y,CFG.radius);
    }
    for(const b of g.balls){
      a.fillStyle(colors[b.owner],.44).fillCircle(b.x,b.y,5.6);
      a.fillStyle(0x322c22).fillCircle(b.x,b.y,CFG.ballRadius);
      if(debug)a.lineStyle(1,shades[b.owner],.85).lineBetween(b.x,b.y,b.x+b.vx*.03,b.y+b.vy*.03);
    }
    for(const m of marks){
      const age=24-m.frames;
      if(m.kind==='bounce'&&!debug){
        if(age<10)a.lineStyle(1,0xab502d,.5*(1-age/10)).strokeCircle(m.x,m.y,3+age*.7);
      }else a.lineStyle(2,m.kind==='hit'?0xad4426:0x2f7354,Math.min(.85,m.frames/17)).strokeCircle(m.x,m.y,4+age*.65);
    }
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
new Phaser.Game({type:Phaser.CANVAS,width:DEMO.width,height:DEMO.height,parent:'arena',scene:Arena,transparent:false,backgroundColor:'#f4ead0',banner:false,scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH}});

