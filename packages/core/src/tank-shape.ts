import {CFG,wallHit,type Rect,type Spawn,type V} from './index.ts';

type Part={x:number;y:number;w:number;h:number};
const treadLength=81*.0055*76;
export const TANK_HULL={x:-3,y:0,w:30,h:21} as const;
export const TANK_TREADS=[
  {x:-2,y:-10,w:treadLength,h:6},{x:-2,y:10,w:treadLength,h:6},
] as const;
// Barrel, turret accents, shadow, and equipment outline are cosmetic only.
export const TANK_SOLID=[TANK_HULL,...TANK_TREADS] as const;
const EPS=1e-8, GAP=1e-5, BOUND=24;
const dot=(a:V,b:V)=>a.x*b.x+a.y*b.y;
const clamp=(v:number,l:number,r:number)=>Math.max(l,Math.min(r,v));
type Box={p:V;u:V;v:V;hw:number;hh:number};
type Contact={t:number;n:V};
function axes(angle:number){
  const c=Math.cos(angle),s=Math.sin(angle);
  return {u:{x:c,y:s},v:{x:-s,y:c}};
}
function parts(p:Spawn):Box[]{
  const {u,v}=axes(p.angle);
  return TANK_SOLID.map(b=>({p:{x:p.x+b.x*u.x+b.y*v.x,y:p.y+b.x*u.y+b.y*v.y},u,v,hw:b.w/2,hh:b.h/2}));
}
export function tankCorners(p:Spawn,b:Part):V[]{
  const {u,v}=axes(p.angle);
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([sx,sy])=>{
    const x=b.x+sx*b.w/2,y=b.y+sy*b.h/2;
    return {x:p.x+x*u.x+y*v.x,y:p.y+x*u.y+y*v.y};
  });
}
const X={x:1,y:0},Y={x:0,y:1};
const wallBox=(w:Rect):Box=>({p:{x:w.x+w.w/2,y:w.y+w.h/2},u:X,v:Y,hw:w.w/2,hh:w.h/2});
function nearWalls(p:V,walls:Rect[],d:V={x:0,y:0}){
  const l=p.x+Math.min(0,d.x)-BOUND,r=p.x+Math.max(0,d.x)+BOUND;
  const t=p.y+Math.min(0,d.y)-BOUND,b=p.y+Math.max(0,d.y)+BOUND;
  return walls.filter(w=>w.x<r&&w.x+w.w>l&&w.y<b&&w.y+w.h>t);
}
const extent=(b:Box,n:V)=>b.hw*Math.abs(dot(b.u,n))+b.hh*Math.abs(dot(b.v,n));
function proximity(a:Box,b:Box,margin=0){
  const rel={x:a.p.x-b.p.x,y:a.p.y-b.p.y};
  let depth=Infinity,best=X;
  for(const n of [a.u,a.v,b.u,b.v]){
    const offset=dot(rel,n);
    // Margin expands wall box in its own axes.
    const x=extent(a,n)+extent(b,n)+margin*(Math.abs(dot(b.u,n))+Math.abs(dot(b.v,n)))-Math.abs(offset);
    if(x<=EPS)return null;
    if(x<depth){depth=x;best={x:Math.sign(offset)*n.x,y:Math.sign(offset)*n.y};}
  }
  return best;
}
function sweep(a:Box,b:Box,d:V):Contact|null{
  const rel={x:a.p.x-b.p.x,y:a.p.y-b.p.y};
  let entry=-Infinity,exit=Infinity,best=X;
  for(const n of [a.u,a.v,b.u,b.v]){
    const h=extent(a,n)+extent(b,n),x=dot(rel,n),vel=dot(d,n);
    if(Math.abs(vel)<EPS){if(Math.abs(x)>=h-EPS)return null;continue;}
    const t1=(-h-x)/vel,t2=(h-x)/vel,lo=Math.min(t1,t2),hi=Math.max(t1,t2);
    if(lo>entry){entry=lo;best={x:-Math.sign(vel)*n.x,y:-Math.sign(vel)*n.y};}
    exit=Math.min(exit,hi);
    if(exit<=entry+EPS)return null;
  }
  return entry>=-EPS&&entry<=1+EPS?{t:clamp(entry,0,1),n:best}:null;
}
function overlaps(p:Spawn,obstacles:Box[]){
  return parts(p).some(a=>obstacles.some(b=>proximity(a,b)!==null));
}
export function tankOverlaps(p:Spawn,walls:Rect[],other?:Spawn){
  return overlaps(p,[...nearWalls(p,walls).map(wallBox),...(other?parts(other):[])]);
}
export function turnTank(p:Spawn,amount:number,walls:Rect[],other?:Spawn){
  if(!amount)return p.angle;
  const obstacles=[...nearWalls(p,walls).map(wallBox),...(other?parts(other):[])];
  if(!obstacles.length)return p.angle+amount;
  const steps=Math.ceil(Math.abs(amount)/(Math.PI/360));
  let angle=p.angle;
  for(let i=1;i<=steps;i++){
    const next=p.angle+amount*i/steps;
    if(overlaps({...p,angle:next},obstacles)){
      let safe=angle,blocked=next;
      for(let j=0;j<12;j++){
        const mid=(safe+blocked)/2;
        if(overlaps({...p,angle:mid},obstacles))blocked=mid;else safe=mid;
      }
      return safe;
    }
    angle=next;
  }
  return angle;
}
export function movedTank(p:Spawn,d:V,walls:Rect[],other?:Spawn):Spawn{
  const pos={...p};
  if(Math.hypot(d.x,d.y)<EPS)return pos;
  const barriers=nearWalls(p,walls,d).map(wallBox), peer=other?parts(other):[];
  let drag=parts(p).some(a=>barriers.some(b=>{
    const n=proximity(a,b,CFG.wallNear);
    return n!==null&&dot(d,n)<=EPS;
  }));
  if(drag)d={x:d.x*CFG.wallSlide,y:d.y*CFG.wallSlide};
  for(let i=0;i<6&&Math.hypot(d.x,d.y)>EPS;i++){
    let best:Contact|null=null,touchesWall=false;
    for(const a of parts(pos))for(const [group,isWall] of [[barriers,true],[peer,false]] as const)
      for(const b of group){
        const hit=sweep(a,b,d);
        if(hit&&(!best||hit.t<best.t-EPS)){best=hit;touchesWall=isWall;}
      }
    if(!best){pos.x+=d.x;pos.y+=d.y;break;}
    pos.x+=d.x*best.t+best.n.x*GAP;
    pos.y+=d.y*best.t+best.n.y*GAP;
    const into=Math.min(0,dot(d,best.n)),remaining=(1-best.t)*(touchesWall&&!drag?CFG.wallSlide:1);
    drag||=touchesWall;
    d={x:(d.x-into*best.n.x)*remaining,y:(d.y-into*best.n.y)*remaining};
  }
  return pos;
}
export function tankHitTime(p:V,d:V,r:number,tank:Spawn):number|null{
  const {u,v}=axes(tank.angle),delta={x:p.x-tank.x,y:p.y-tank.y};
  const at={x:dot(delta,u),y:dot(delta,v)},vel={x:dot(d,u),y:dot(d,v)};
  let time=Infinity;
  for(const b of TANK_SOLID){
    const l=b.x-b.w/2,t=b.y-b.h/2;
    const x=at.x-clamp(at.x,l,l+b.w), y=at.y-clamp(at.y,t,t+b.h);
    if(x*x+y*y<=r*r+EPS)return 0;
    // A tiny positive radius for point beams avoids a zero-radius corner division.
    const hit=wallHit(at,vel,Math.max(r,1e-6),{x:l,y:t,w:b.w,h:b.h});
    if(hit)time=Math.min(time,hit.t);
  }
  return Number.isFinite(time)?time:null;
}
