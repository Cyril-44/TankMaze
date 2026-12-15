import {beginEquipmentTick,collectEquipment,explodeFrag,immobilized,newArsenal,steer,updateMines,useEquipment,type Arsenal,type Equipment,type Projectile} from './weapons.ts';
export type V = {x:number;y:number};
export type Rect = {x:number;y:number;w:number;h:number};
export type Spawn = V & {angle:number};
export type MapData = {width:number;height:number;cell:number;walls:Rect[];spawns:[Spawn,Spawn]};
export type Input = {throttle:number;turn:number;fire:boolean};
export type Tank = Spawn & {id:number;alive:boolean;triggerReleased:boolean;equipment:Equipment|null};
export type Ball = V & {vx:number;vy:number;owner:number;life:number;armed:boolean;kind?:Projectile;spawned?:number};
export type GameEvent = {kind:'fire'|'bounce'|'hit'|'round'|'pickup'|'blast';x?:number;y?:number;player?:number};
export type Game = {tick:number;map:MapData;tanks:Tank[];balls:Ball[];events:GameEvent[];result:null|'draw'|number;settleAt:number|null;arsenal:Arsenal;score:[number,number]};
export const HZ = 60, DT = 1/HZ;
// Classic Flash v4.03 uses a 25 fps root timeline and expresses linear speeds
// relative to a 50-unit cell. Convert once to the current 76-unit play grid.
export const CELL = 76, REFERENCE_FPS = 25;
const unitScale=CELL/50;
export const CFG = {
  radius:18, ballRadius:2.5*unitScale, tankLength:81*.0055*CELL,
  speed:4*unitScale*REFERENCE_FPS, reverse:2.5*unitScale*REFERENCE_FPS,
  turn:10*Math.PI/180*REFERENCE_FPS, shotSpeed:4.5*unitScale*REFERENCE_FPS,
  shotTicks:250*HZ/REFERENCE_FPS, muzzle:CELL*4.5/16,
  maxShots:5, lastStandTicks:(125-50)*HZ/REFERENCE_FPS, wallSlide:.62, wallNear:.65
};
export const idle:Input={throttle:0,turn:0,fire:false};
const EPS=1e-8, PAD=1e-5;
const clamp=(x:number,l:number,h:number)=>Math.min(h,Math.max(l,x));
const dot=(a:V,b:V)=>a.x*b.x+a.y*b.y;
export function makeMap(cols:number,rows:number,vertical:number[][],horizontal:number[][],spawns:[Spawn,Spawn],c=CELL):MapData {
  const w=cols*c,h=rows*c,t=2*Math.max(1,Math.floor(c/16));
  return {width:w,height:h,cell:c,spawns,walls:[
    {x:-t,y:-t,w:w+2*t,h:t},{x:-t,y:h,w:w+2*t,h:t},
    {x:-t,y:0,w:t,h},{x:w,y:0,w:t,h},
    ...vertical.map(([x,y,n])=>({x:x*c-t/2,y:y*c-t/2,w:t,h:n*c+t})),
    ...horizontal.map(([x,y,n])=>({x:x*c-t/2,y:y*c-t/2,w:n*c+t,h:t}))
  ]};
}
export const DEMO=makeMap(8,6,[[2,0,2],[4,1,2],[6,0,2],[1,3,2],[3,4,2],[5,4,2],[7,3,2]],[[2,2,1],[5,2,1],[1,3,2],[5,3,2],[3,4,1]], [{x:38,y:38,angle:0},{x:570,y:418,angle:Math.PI}]);
export function newGame(map=DEMO,score:[number,number]=[0,0]):Game{
  return {tick:0,map,tanks:map.spawns.map((p,id)=>({...p,id,alive:true,triggerReleased:true,equipment:null})),balls:[],events:[],result:null,settleAt:null,arsenal:newArsenal((map as {seed?:number}).seed),score:[...score]};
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
export function movedTank(p:V,d:V,walls:Rect[],other?:V):V{
  const pos={...p};
  // Sustained contact also drags when motion is parallel to the wall.
  // Deliberate motion away from a wall is not penalized.
  const pace=Math.hypot(d.x,d.y);
  let wallDrag=pace>EPS&&walls.some(w=>{
    const nx=pos.x-clamp(pos.x,w.x,w.x+w.w),ny=pos.y-clamp(pos.y,w.y,w.y+w.h);
    const distance=Math.hypot(nx,ny);
    return distance>EPS&&distance<=CFG.radius+CFG.wallNear
      && d.x*nx+d.y*ny<=EPS;
  });
  if(wallDrag)d={x:d.x*CFG.wallSlide,y:d.y*CFG.wallSlide};
  for(let k=0;k<5&&Math.hypot(d.x,d.y)>EPS;k++){
    let h=firstWall(pos,d,CFG.radius,walls);
    let hitWall=!!h;
    if(other){
      const r=2*CFG.radius,t=circleTime(pos,d,other,r);
      if(t!==null&&(!h||t<h.t-EPS)){
        const nx=pos.x+t*d.x-other.x,ny=pos.y+t*d.y-other.y,len=Math.hypot(nx,ny);
        if(len>EPS&&d.x*nx+d.y*ny < -EPS){h={t,n:{x:nx/len,y:ny/len}};hitWall=false;}
      }
    }
    if(!h){advance(pos,d,1);break;}
    advance(pos,d,h.t);advance(pos,h.n,PAD);
    const drag=hitWall&&!wallDrag?CFG.wallSlide:1;
    wallDrag||=hitWall;
    const s=Math.min(0,dot(d,h.n)), rest=(1-h.t)*drag;
    d={x:(d.x-s*h.n.x)*rest,y:(d.y-s*h.n.y)*rest};
  }
  return pos;
}
export function fly(ball:Ball,map:MapData,targets:Tank[],events:GameEvent[]):number|'expire'|null{
  if(--ball.life<0)return 'expire';
  let remain=DT;
  for(let k=0;k<8&&remain>EPS;k++){
    const d={x:ball.vx*remain,y:ball.vy*remain}, wall=firstWall(ball,d,CFG.ballRadius,map.walls);
    let target:{id:number;t:number}|null=null;
    for(const tank of targets){
      if(!tank.alive||(ball.owner===tank.id&&!ball.armed))continue;
      const t=circleTime(ball,d,tank,CFG.radius+CFG.ballRadius);
      if(t!==null&&(!target||t<target.t-EPS))target={id:tank.id,t};
    }
    if(target&&(!wall||target.t<wall.t-EPS)){
      advance(ball,d,target.t);events.push({kind:'hit',x:ball.x,y:ball.y,player:target.id});return target.id;
    }
    if(!wall){advance(ball,d,1);break;}
    advance(ball,d,wall.t);
    if(ball.kind==='shard')return 'expire';
    events.push({kind:'bounce',x:ball.x,y:ball.y});
    advance(ball,wall.n,PAD);
    const s=2*(ball.vx*wall.n.x+ball.vy*wall.n.y);
    ball.vx-=s*wall.n.x;ball.vy-=s*wall.n.y;
    ball.armed=true;remain*=1-wall.t;
  }
  return null;
}
export function tick(g:Game,inputs:readonly Input[]){
  g.events=[];
  if(g.result!==null)return;
  g.tick++;
  beginEquipmentTick(g);
  // Alternate precedence for tank contact, while hits resolve from the same post-motion state.
  for(const i of (g.tick%2?[0,1]:[1,0])){
    const p=g.tanks[i], cmd=inputs[i]??idle;
    if(!p.alive||immobilized(g,p))continue;
    p.angle=(p.angle+clamp(cmd.turn,-1,1)*CFG.turn*DT)%(Math.PI*2);
    const thrust=clamp(cmd.throttle,-1,1), len=thrust*(thrust>=0?CFG.speed:CFG.reverse)*DT;
    const moved=movedTank(p,{x:Math.cos(p.angle)*len,y:Math.sin(p.angle)*len},g.map.walls,g.tanks[1-i].alive?g.tanks[1-i]:undefined);
    p.x=moved.x;p.y=moved.y;
  }
  collectEquipment(g);
  updateMines(g);
  const killed=new Set<number>();
  for(const p of g.tanks)if(p.alive)useEquipment(g,p,inputs[p.id]??idle,killed);
  const detonated:Ball[]=[];
  g.balls=g.balls.filter(b=>{
    steer(g,b,inputs);
    const hit=fly(b,g.map,g.tanks,g.events);
    if(typeof hit==='number')killed.add(hit);
    if(hit!==null&&b.kind==='frag')detonated.push(b);
    return hit===null;
  });
  for(const b of detonated)explodeFrag(g,b);
  for(const i of killed)g.tanks[i].alive=false;
  const alive=g.tanks.filter(p=>p.alive);
  if(alive.length===1&&g.settleAt===null)g.settleAt=g.tick+CFG.lastStandTicks;
  // Resolve hits first, so dying on the deadline still counts as a draw.
  if(alive.length===0||(g.settleAt!==null&&g.tick>=g.settleAt)){
    g.result=alive.length?alive[0].id:'draw';
    if(typeof g.result==='number')g.score[g.result]++;
    g.settleAt=null;g.balls=[];g.events.push({kind:'round'});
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

