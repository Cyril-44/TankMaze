import {wallHit,type Rect,type Spawn,type V} from './index.ts';

type Part={x:number;y:number;w:number;h:number};
const treadLength=81*.0055*76;
export const TANK_HULL={x:-3,y:0,w:30,h:21} as const;
export const TANK_TREADS=[
  {x:-2,y:-10,w:treadLength,h:6},{x:-2,y:10,w:treadLength,h:6},
] as const;
// Barrel, turret accents, shadow, and equipment outline are cosmetic only.
// The tracks are visual details, not separate collision fixtures.
export const TANK_SOLID=[{x:-2,y:0,w:treadLength,h:26}] as const;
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
function nearWalls(p:V,walls:Rect[],d:V={x:0,y:0},extra=0){
  const extent=BOUND+extra;
  const l=p.x+Math.min(0,d.x)-extent,r=p.x+Math.max(0,d.x)+extent;
  const t=p.y+Math.min(0,d.y)-extent,b=p.y+Math.max(0,d.y)+extent;
  return walls.filter(w=>w.x<r&&w.x+w.w>l&&w.y<b&&w.y+w.h>t);
}
const extent=(b:Box,n:V)=>b.hw*Math.abs(dot(b.u,n))+b.hh*Math.abs(dot(b.v,n));
function proximity(a:Box,b:Box){
  const rel={x:a.p.x-b.p.x,y:a.p.y-b.p.y};
  let depth=Infinity,best=X;
  for(const n of [a.u,a.v,b.u,b.v]){
    const offset=dot(rel,n);
    const x=extent(a,n)+extent(b,n)-Math.abs(offset);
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
function safeAngle(p:Spawn,amount:number,obstacles:Box[]){
  if(!amount||!obstacles.length)return p.angle+amount;
  const steps=Math.ceil(Math.abs(amount)/(Math.PI/360));
  let angle=p.angle;
  for(let i=1;i<=steps;i++){
    const next=p.angle+amount*i/steps;
    if(overlaps({...p,angle:next},obstacles)){
      let safe=angle,blocked=next;
      for(let j=0;j<10;j++){
        const mid=(safe+blocked)/2;
        if(overlaps({...p,angle:mid},obstacles))blocked=mid;else safe=mid;
      }
      return safe;
    }
    angle=next;
  }
  return angle;
}
export function turnTank(p:Spawn,amount:number,walls:Rect[],other?:Spawn){
  return safeAngle(p,amount,[...nearWalls(p,walls).map(wallBox),...(other?parts(other):[])]);
}
function slideVector(d:V,normals:V[]):V{
  const clear=(v:V)=>normals.every(n=>dot(v,n)>=-EPS);
  if(clear(d))return d;
  let best={x:0,y:0},error=dot(d,d);
  for(const n of normals){
    const k=dot(d,n),v={x:d.x-k*n.x,y:d.y-k*n.y};
    if(clear(v)&&k*k<error){best=v;error=k*k;}
  }
  return best;
}
function firstContact(p:Spawn,d:V,obstacles:Box[]){
  let time=Infinity,normals:V[]=[];
  for(const a of parts(p))for(const b of obstacles){
    const hit=sweep(a,b,d);if(!hit)continue;
    if(hit.t<time-EPS){time=hit.t;normals=[];}
    if(Math.abs(hit.t-time)<=EPS&&!normals.some(n=>dot(n,hit.n)>1-EPS))normals.push(hit.n);
  }
  return {time,normals};
}
function translate(p:Spawn,d:V,obstacles:Box[],slide:boolean){
  const pose={...p};
  let contact=false;
  if(!obstacles.length)return {pose:{...pose,x:pose.x+d.x,y:pose.y+d.y},contact};
  for(let i=0;i<4;i++){
    const len=Math.hypot(d.x,d.y);if(len<EPS)break;
    const {time,normals}=firstContact(pose,d,obstacles);
    const part=normals.length?Math.max(0,time-GAP/len):1;
    const candidate={...pose,x:pose.x+d.x*part,y:pose.y+d.y*part};
    // Retain the last valid pose at complex multi-wall junctions.
    if(!overlaps(candidate,obstacles))Object.assign(pose,candidate);
    else {contact=true;break;}
    if(!normals.length)break;
    contact=true;if(!slide)break;
    d=slideVector({x:d.x*(1-part),y:d.y*(1-part)},normals);
  }
  return {pose,contact};
}
export function movedTank(p:Spawn,d:V,walls:Rect[],other?:Spawn):Spawn{
  return translate(p,d,[...nearWalls(p,walls,d).map(wallBox),...(other?parts(other):[])],true).pose;
}
const escapeOffsets:V[]=[X,{x:-1,y:0},Y,{x:0,y:-1},
  ...[-1,1].flatMap(x=>[-1,1].map(y=>({x:x*Math.SQRT1_2,y:y*Math.SQRT1_2})))];
function turnWithClearance(p:Spawn,amount:number,wallShapes:Box[],obstacles:Box[],room:number):Spawn{
  const angle=safeAngle(p,amount,obstacles),target=p.angle+amount;
  if(Math.abs(target-angle)<EPS||!overlaps({...p,angle:target},wallShapes))return {...p,angle};
  // A wall can pin a corner of the chassis even when the center can still move.
  // Search only a small nearby clearance, and accept it only if it unlocks the requested turn.
  const movedFrom={...p,angle};let best=movedFrom,left=Math.abs(target-angle),shift=0;
  for(const n of escapeOffsets){
    const d={x:n.x*room,y:n.y*room};
    const q=translate(movedFrom,d,obstacles,false).pose;
    const dis=Math.hypot(q.x-p.x,q.y-p.y);
    if(dis<EPS)continue;
    const next=safeAngle(q,target-angle,obstacles),remain=Math.abs(target-next);
    if(remain<left-1e-5||Math.abs(remain-left)<1e-5&&dis<shift-EPS){
      best={...q,angle:next};left=remain;shift=dis;
    }
  }
  return best;
}
export function driveShape(p:Spawn,amount:number,travel:number,walls:Rect[],other?:Spawn|Spawn[]):Spawn{
  if(!amount&&!travel)return p;
  const wallShapes=nearWalls(p,walls,{x:0,y:0},Math.abs(travel)+1).map(wallBox);
  const obstacles=[...wallShapes,...(Array.isArray(other)?other.flatMap(parts):other?parts(other):[])];
  const step=(q:Spawn,distance:number,slide:boolean)=>translate(q,{x:Math.cos(q.angle)*distance,y:Math.sin(q.angle)*distance},obstacles,slide);
  const angle=safeAngle(p,amount,obstacles);
  // Flash advances after each of five rotations per 40 ms. The geometric
  // series is integrated here over the 60 Hz tick without changing that arc.
  const sinc=(x:number)=>Math.abs(x)<1e-8?1:Math.sin(x)/x;
  const wholeTurn=angle-p.angle, refHalf=wholeTurn*.24;
  const bearing=p.angle+wholeTurn*.5+refHalf;
  const arc=travel*sinc(wholeTurn*.5)/sinc(refHalf);
  const advanced=translate({...p,angle},{x:Math.cos(bearing)*arc,y:Math.sin(bearing)*arc},obstacles,true);
  if(!amount||Math.abs(angle-(p.angle+amount))<EPS&&(!travel||!advanced.contact))return advanced.pose;
  // Normal control stays full-speed. When combined movement is blocked, retry
  // in five smaller pieces, keeping every accepted position and turn.
  let q=p;
  const count=travel?5:1;
  for(let i=0;i<count;i++){
    q=turnWithClearance(q,amount/count,wallShapes,obstacles,.9/count);
    q=step(q,travel/count,true).pose;
  }
  return q;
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
