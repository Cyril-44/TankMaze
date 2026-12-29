import {driveShape,tankHitTime} from './tank-shape.ts';
import {classicAdvance,driveClassic,flashStep} from './classic-motion.ts';
import type {TurretMode} from './classic-geometry.ts';
export {movedTank} from './tank-shape.ts';
import {beginEquipmentTick,collectEquipment,explodeFrag,HOMING_SUBSTEPS,homingAim,nudgeHoming,immobilized,newArsenal,steer,syncTurret,updateMines,updateRays,useEquipment,type Arsenal,type Equipment,type Projectile} from './weapons.ts';
export type V = {x:number;y:number};
export type Rect = {x:number;y:number;w:number;h:number};
export type Spawn = V & {angle:number;turret?:TurretMode};
export type MapData = {width:number;height:number;cell:number;walls:Rect[];spawns:Spawn[];classic?:boolean;playableCells?:number[]};
export type Input = {throttle:number;turn:number;fire:boolean};
export type Tank = Spawn & {id:number;alive:boolean;triggerReleased:boolean;equipment:Equipment|null};
export type Ball = V & {vx:number;vy:number;owner:number;life:number;armed:boolean;kind?:Projectile;spawned?:number;homeFrame?:number;homeTarget?:number;homePoint?:V;controlAngle?:number;classicAge?:number;uid?:number;renderBend?:V};
export type SoundCue='cannon'|'laser'|'frag'|'gatling'|'gatlingUp'|'gatlingDown'|'homing'|'homeLock'|'deathCharge'|'deathRay'|'mineArm'|'mineLand'|'mineFuse'|'pickup'|'crate'|'blast'|'hit'|'remote'|'bounceA'|'bounceB';
export type GameEvent = {kind:'fire'|'bounce'|'hit'|'round'|'pickup'|'blast'|'skid'|'sound';x?:number;y?:number;player?:number;owner?:number;sound?:SoundCue};
export type PlayerStats={kills:number;deaths:number};
export type Game = {stats:(PlayerStats|null)[];tick:number;map:MapData;tanks:Tank[];balls:Ball[];events:GameEvent[];result:null|'draw'|number;settleAt:number|null;arsenal:Arsenal;score:number[]};
export const HZ = 60, DT = 1/HZ;
export const MAX_ROOM_PLAYERS=16, FFA_TICKS=90*HZ;
// A realm can host its entire player limit in two-player rooms.
export const MAX_REALM_PLAYERS=400, MAX_REALM_ROOMS=MAX_REALM_PLAYERS/2;
// Classic Flash v4.03 uses a 25 fps root timeline and expresses linear speeds
// relative to a 50-unit cell. Convert once to the current 76-unit play grid.
export const CELL = 76, REFERENCE_FPS = 25;
const unitScale=CELL/50;
export const CFG = {
  ballRadius:2.5*unitScale,
  speed:4*unitScale*REFERENCE_FPS, reverse:2.5*unitScale*REFERENCE_FPS,
  turn:10*Math.PI/180*REFERENCE_FPS, shotSpeed:4.5*unitScale*REFERENCE_FPS,
  shotTicks:250*HZ/REFERENCE_FPS, muzzle:CELL*4.5/16,
  maxShots:5, lastStandTicks:(125-50)*HZ/REFERENCE_FPS, roundPauseTicks:(50+5)*HZ/REFERENCE_FPS
};
export const idle:Input={throttle:0,turn:0,fire:false};
const EPS=1e-8, PAD=1e-5;
const clamp=(x:number,l:number,h:number)=>Math.min(h,Math.max(l,x));
const dot=(a:V,b:V)=>a.x*b.x+a.y*b.y;
export function makeMap(cols:number,rows:number,vertical:number[][],horizontal:number[][],spawns:Spawn[],c=CELL,classicScale?:number):MapData {
  const w=cols*c,h=rows*c,t=classicScale?2*Math.max(1,Math.floor(classicScale/16))*c/classicScale:2*Math.max(1,Math.floor(c/16));
  const inset=classicScale?t/2:0;
  return {width:w,height:h,cell:c,spawns,walls:[
    {x:-t,y:-t+inset,w:w+2*t,h:t},{x:-t,y:h-inset,w:w+2*t,h:t},
    {x:-t+inset,y:0,w:t,h},{x:w-inset,y:0,w:t,h},
    ...vertical.map(([x,y,n])=>({x:x*c-t/2,y:y*c-t/2,w:t,h:n*c+t})),
    ...horizontal.map(([x,y,n])=>({x:x*c-t/2,y:y*c-t/2,w:n*c+t,h:t}))
  ]};
}
export const DEMO=makeMap(8,6,[[2,0,2],[4,1,2],[6,0,2],[1,3,2],[3,4,2],[5,4,2],[7,3,2]],[[2,2,1],[5,2,1],[1,3,2],[5,3,2],[3,4,1]], [{x:38,y:38,angle:0},{x:570,y:418,angle:Math.PI}]);
export function newGame(map=DEMO,score:number[]=[0,0],solo=false,stats:Game['stats']=[]):Game{
  return {stats:map.spawns.map((_,i)=>(stats[i]?{...stats[i]}:{kills:0,deaths:0})),tick:0,map,tanks:map.spawns.map((p,id)=>({...p,id,alive:true,triggerReleased:true,equipment:null})),balls:[],events:[],result:null,settleAt:null,arsenal:newArsenal((map as {seed?:number}).seed,solo),score:map.spawns.map((_,i)=>score[i]??0)};
}
export function newClassicRound(map:MapData,previous:Game,solo=false){
  const next=newGame(map,previous.score,solo,previous.stats);
  if(map.classic&&previous.map.classic)next.arsenal.nextCrate=Math.max(1,previous.arsenal.nextCrate-previous.tick);
  return next;
}
type Hit={t:number;n:V};
export function circleTime(p:V,d:V,c:V,r:number){
  const k={x:p.x-c.x,y:p.y-c.y}, a=dot(d,d), b=dot(k,d), cc=dot(k,k)-r*r;
  if(a<EPS*EPS)return null;
  if(cc<=0)return 0;
  const delta=b*b-a*cc;
  if(b>=0||delta<0)return null;
  const t=(-b-Math.sqrt(delta))/a;
  return t>=-EPS&&t<=1+EPS?clamp(t,0,1):null;
}
export function wallHit(p:V,d:V,r:number,wall:Rect):Hit|null {
  const l=wall.x,u=wall.y,b=u+wall.h,q=l+wall.w;
  let best:Hit|null=null;
  const offer=(t:number,nx:number,ny:number)=>{
    if(t>=-EPS&&t<=1+EPS&&d.x*nx+d.y*ny < -EPS&&(!best||t<best.t-EPS))best={t:clamp(t,0,1),n:{x:nx,y:ny}};
  };
  if(Math.abs(d.x)>EPS){
    const t=((d.x>0?l-r:q+r)-p.x)/d.x,y=p.y+t*d.y;
    if(y>=u-EPS&&y<=b+EPS)offer(t,d.x>0?-1:1,0);
  }
  if(Math.abs(d.y)>EPS){
    const t=((d.y>0?u-r:b+r)-p.y)/d.y,x=p.x+t*d.x;
    if(x>=l-EPS&&x<=q+EPS)offer(t,0,d.y>0?-1:1);
  }
  for(const [x,y,sx,sy] of [[l,u,-1,-1],[q,u,1,-1],[l,b,-1,1],[q,b,1,1]]){
    const t=circleTime(p,d,{x,y},r);
    if(t===null)continue;
    const nx=(p.x+t*d.x-x)/r, ny=(p.y+t*d.y-y)/r;
    if(nx*sx>=-EPS&&ny*sy>=-EPS&&Math.abs(nx*nx+ny*ny-1)<1e-5)offer(t,nx,ny);
  }
  return best;
}
export function firstWall(p:V,d:V,r:number,walls:Rect[]):Hit|null{
  let first=Infinity,nx=0,ny=0;
  for(const wall of walls){
    const h=wallHit(p,d,r,wall); if(!h)continue;
    if(h.t<first-EPS){first=h.t;nx=h.n.x;ny=h.n.y;}
    else if(Math.abs(h.t-first)<=EPS){nx+=h.n.x;ny+=h.n.y;}
  }
  if(!Number.isFinite(first))return null;
  const len=Math.hypot(nx,ny);
  return len>EPS?{t:first,n:{x:nx/len,y:ny/len}}:null;
}
export const advance=(p:V,d:V,t:number)=>{p.x+=d.x*t;p.y+=d.y*t;};
export const projectileRadius=(ball:Ball)=>ball.kind==='shard'?1.1:CFG.ballRadius;
export function fly(ball:Ball,map:MapData,targets:Tank[],events:GameEvent[],path?:(from:V,to:V,armed:boolean)=>void,seconds=DT,decay=true):number|'expire'|null{
  if(decay&&--ball.life<0)return 'expire';
  let remain=seconds;const r=projectileRadius(ball);
  for(let k=0;k<8&&remain>EPS;k++){
    const d={x:ball.vx*remain,y:ball.vy*remain}, wall=firstWall(ball,d,r,map.walls);
    let target:{id:number;t:number}|null=null;
    for(const tank of targets){
      if(!tank.alive||(ball.owner===tank.id&&!ball.armed))continue;
      const t=tankHitTime(ball,d,r,tank);
      if(t!==null&&(!target||t<target.t-EPS))target={id:tank.id,t};
    }
    const from=path?{x:ball.x,y:ball.y}:null;
    if(target&&(!wall||target.t<wall.t-EPS)){
      advance(ball,d,target.t);if(from)path!(from,{x:ball.x,y:ball.y},ball.armed);events.push({kind:'hit',x:ball.x,y:ball.y,player:target.id,owner:ball.owner,sound:'hit'});return target.id;
    }
    if(!wall){advance(ball,d,1);if(from)path!(from,{x:ball.x,y:ball.y},ball.armed);break;}
    advance(ball,d,wall.t);if(from)path!(from,{x:ball.x,y:ball.y},ball.armed);
    if(ball.kind==='shard')return 'expire';
    events.push({kind:'bounce',x:ball.x,y:ball.y,sound:((Math.floor(ball.x)+Math.floor(ball.y))&1)?'bounceA':'bounceB'});
    advance(ball,wall.n,PAD);
    const s=2*(ball.vx*wall.n.x+ball.vy*wall.n.y);
    ball.vx-=s*wall.n.x;ball.vy-=s*wall.n.y;
    ball.armed=true;remain*=1-wall.t;
  }
  return null;
}
export function stepProjectile(g:Game,b:Ball,inputs:readonly Input[],targets:Tank[],events:GameEvent[],path?:(from:V,to:V,armed:boolean)=>void){
  if(g.map.classic){
    if(!flashStep(g.tick))return null;
    b.classicAge=(b.classicAge??0)+1;
    if(b.classicAge>(b.kind==='gatling'?125:b.kind==='shard'?750:250))return 'expire';
    b.life=Math.max(0,b.life-Math.round(HZ/REFERENCE_FPS));
    if(b.kind==='remote')steer(g,b,inputs,1/REFERENCE_FPS);
    const aim=b.kind==='homing'?homingAim(g,b):null;
    const interval=b.kind==='homing'||b.kind==='remote'?5:7;
    return classicAdvance(b,g.map,targets,events,interval,path,aim?()=>nudgeHoming(g,b,aim,1/(REFERENCE_FPS*interval)):undefined);
  }
  if(b.kind!=='homing'){
    steer(g,b,inputs);return fly(b,g.map,targets,events,path);
  }
  const aim=homingAim(g,b);
  // Sweep every small segment, then apply the original per-axis force.
  let remaining=DT, first=true;
  while(remaining>1e-9){
    const dt=Math.min(remaining,1/HOMING_SUBSTEPS);
    const hit=fly(b,g.map,targets,events,path,dt,first);
    if(hit!==null)return hit;
    if(aim)nudgeHoming(g,b,aim,dt);
    remaining-=dt;first=false;
  }
  return null;
}
export function driveTank(p:Spawn,cmd:Input,map:MapData,other?:Spawn|Spawn[],referenceFrame=false):Spawn{
  const dt=referenceFrame?1/REFERENCE_FPS:DT;
  const rotation=clamp(cmd.turn,-1,1)*CFG.turn*dt;
  const thrust=clamp(cmd.throttle,-1,1),travel=thrust*(thrust>=0?CFG.speed:CFG.reverse)*dt;
  const moved=map.classic?driveClassic(p,rotation,travel,map.walls,referenceFrame):driveShape(p,rotation,travel,map.walls,other);
  return {x:moved.x,y:moved.y,angle:moved.angle%(Math.PI*2),...(p.turret?{turret:p.turret}:{})};
}
export function tick(g:Game,inputs:readonly Input[]){
  g.events=[];
  if(g.result!==null)return;
  g.tick++;
  beginEquipmentTick(g);
  const frame=g.map.classic&&flashStep(g.tick);
  // Alternate precedence for tank contact, while hits resolve from the same post-motion state.
  for(let k=0;k<g.tanks.length;k++){
    const i=(g.tick-1+k)%g.tanks.length;
    const p=g.tanks[i], cmd=inputs[i]??idle;
    if(!p.alive||immobilized(g,p)||g.map.classic&&!frame)continue;
    if(g.map.classic)syncTurret(g,p);
    const other=g.map.classic?undefined:g.tanks.filter(t=>t.alive&&t!==p);
    const pose=driveTank(p,cmd,g.map,other,!!frame);
    if(g.tick%3===0&&cmd.throttle){
      const want=Math.abs(cmd.throttle)*(cmd.throttle>0?CFG.speed:CFG.reverse)*(frame?1/REFERENCE_FPS:DT);
      if(Math.hypot(pose.x-p.x,pose.y-p.y)<want*.92&&
        firstWall(p,{x:Math.cos(p.angle)*Math.sign(cmd.throttle)*26,y:Math.sin(p.angle)*Math.sign(cmd.throttle)*26},3,g.map.walls)){
        g.events.push({kind:'skid',x:p.x+Math.cos(p.angle)*Math.sign(cmd.throttle)*14,
          y:p.y+Math.sin(p.angle)*Math.sign(cmd.throttle)*14});
      }
    }
    Object.assign(p,pose);
  }
  collectEquipment(g);
  updateMines(g);
  const killed=new Set<number>();
  if(!g.map.classic||frame)for(const p of g.tanks)if(p.alive)useEquipment(g,p,inputs[p.id]??idle);
  updateRays(g,killed);
  if(g.map.classic)for(const id of killed)g.tanks[id].alive=false;
  const detonated:Ball[]=[];
  g.balls=g.balls.filter(b=>{
    if(b.kind==='frag'&&!g.tanks[b.owner].alive&&(!g.map.classic||frame)){detonated.push(b);return false;}
    const hit=stepProjectile(g,b,inputs,g.tanks,g.events);
    if(typeof hit==='number'){
      killed.add(hit);
      if(g.map.classic)g.tanks[hit].alive=false;
    }
    if(hit!==null&&b.kind==='frag')detonated.push(b);
    return hit===null;
  });
  for(const b of detonated)explodeFrag(g,b);
  for(const t of g.tanks)syncTurret(g,t);
  // Multiple rays or projectiles can hit the same tank on one tick.
  // Only the first lethal hit counts. A disconnected owner's slot is null.
  for(const i of killed){
    g.tanks[i].alive=false;
    const victim=g.stats[i];
    if(victim)victim.deaths++;
    const owner=g.events.find(e=>e.kind==='hit'&&e.player===i)?.owner;
    if(owner!==undefined&&owner!==i){
      const attacker=g.stats[owner];
      if(attacker)attacker.kills++;
    }
  }
  const alive=g.tanks.filter(p=>p.alive);
  if(alive.length>1){
    if(g.tanks.length>2&&g.tick>=FFA_TICKS){g.result='draw';g.events.push({kind:'round'});}
    return;
  }
  if(killed.size||g.settleAt===null)g.settleAt=g.tick+CFG.lastStandTicks;
  // Classic resets the countdown on every destruction. No points are awarded
  // until the 3-second freeze point, including a double knockout.
  if(g.settleAt!==null&&g.tick>=g.settleAt){
    g.result=alive.length?alive[0].id:'draw';
    if(typeof g.result==='number')g.score[g.result]++;
    g.settleAt=null;g.events.push({kind:'round'});
  }
}
export class FixedClock{
  private acc=0;
  frame(seconds:number,step:()=>void){
    this.acc+=Math.min(.25,Math.max(0,seconds));
    while(this.acc+EPS>=DT){step();this.acc-=DT;}
  }
  reset(){this.acc=0;}
}

