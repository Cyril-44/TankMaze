import {CLASSIC_BODY,classicTankHit,classicWallProbeGroups,worldPoint} from './classic-geometry.ts';
import {CFG,REFERENCE_FPS,type Ball,type GameEvent,type MapData,type Rect,type Spawn,type Tank,type V} from './index.ts';

export const flashFrame=(tick:number,hz=60)=>Math.floor(tick*REFERENCE_FPS/hz);
export const flashStep=(tick:number)=>flashFrame(tick)!==flashFrame(tick-1);
export const hitWallPoint=(p:V,walls:readonly Rect[])=>walls.some(r=>p.x>=r.x&&p.y>=r.y&&p.x<=r.x+r.w&&p.y<=r.y+r.h);
const add=(p:V,d:V)=>({x:p.x+d.x,y:p.y+d.y});
// A narrow wall can fit entirely between Flash-style probes. Keep the
// visible chassis out as well, without removing the forward turret probes.
export function classicBodyIntersectsWall(p:Spawn,r:Rect){
  const c=Math.cos(p.angle),s=Math.sin(p.angle);
  const u={x:c,y:s},v={x:-s,y:c};
  const dx=r.x+r.w/2-p.x,dy=r.y+r.h/2-p.y;
  for(const {x,y} of [{x:1,y:0},{x:0,y:1},u,v]){
    const tank=CLASSIC_BODY.w/2*Math.abs(x*u.x+y*u.y)+CLASSIC_BODY.h/2*Math.abs(x*v.x+y*v.y);
    const wall=r.w/2*Math.abs(x)+r.h/2*Math.abs(y);
    if(Math.abs(x*dx+y*dy)>=tank+wall-1e-7)return false;
  }
  return true;
}
export const classicBodyOverlaps=(p:Spawn,walls:Rect[])=>walls.some(w=>classicBodyIntersectsWall(p,w));
const offsets=Array.from({length:16},(_,i)=>({x:Math.cos(i*Math.PI/8),y:Math.sin(i*Math.PI/8)}));
export function driveClassic(p:Spawn,rotation:number,travel:number,walls:Rect[],snap=true){
  const {front,rear,left,right}=classicWallProbeGroups(p.turret??'bullet');
  const points=[...front,...rear,...left,...right];
  const radius=28+Math.abs(travel)+Math.abs(rotation)*25;
  const near=walls.filter(r=>r.x<p.x+radius&&r.x+r.w>p.x-radius&&r.y<p.y+radius&&r.y+r.h>p.y-radius);
  const pieces=snap?5:2;
  const step=CFG.turn/REFERENCE_FPS;
  const aligned=(q:Spawn)=>({...q,angle:Math.round(q.angle/step)*step});
  const clear=(q:Spawn)=>!classicBodyOverlaps(q,near)&&!points.some(([x,y])=>hitWallPoint(worldPoint(q,x,y),near));
  if(!near.length){
    let free={...p};for(let i=0;i<pieces;i++){free.angle+=rotation/pieces;Object.assign(free,worldPoint(free,travel/pieces,0));}
    return snap?aligned(free):free;
  }
  let q={...p};
  if(!clear(q)){
    // Only when already invalid (e.g. a weapon swap or a previous clipped
    // pose): restore the nearest reachable clearance, keeping the facing.
    // An ordinary legal movement never uses this branch.
    recovery:for(let gap=.25;gap<=26;gap=gap<3?gap+.25:gap+1){
      for(const n of offsets){
        const candidate={...q,x:q.x+n.x*gap,y:q.y+n.y*gap};
        if(clear(candidate)){q=candidate;break recovery;}
      }
    }
    if(!clear(q))return q;
  }
  const start=q, angle=rotation/pieces,distance=travel/pieces;
  const moved=(p:Spawn,d:number)=>({...p,...worldPoint(p,d,0)});
  let full=q,ordinary=true;
  for(let i=0;i<pieces;i++){
    full=moved({...full,angle:full.angle+angle},distance);
    if(!clear(full)){ordinary=false;break;}
  }
  if(ordinary){
    if(!snap)return full;
    const snapped=aligned(full);
    return clear(snapped)?snapped:full;
  }
  const backward=CFG.reverse/(REFERENCE_FPS*5),ahead=CFG.speed/(REFERENCE_FPS*5);
  const test=(p:Spawn,group:number[][],factor:number)=>group.some(([x,y])=>hitWallPoint(worldPoint(p,x*factor,y*factor),near));
  const side=(p:Spawn,dy:number)=>({...p,...worldPoint(p,0,dy)});
  q=start;
  let oldTurn=q.angle,oldPosition=q;
  for(let i=0;i<pieces;i++){
    oldTurn=q.angle;
    const turned={...q,angle:q.angle+angle};
    if(clear(turned))q=turned;
    oldPosition=q;
    const advanced=moved(q,distance);
    const leading=distance<0?rear:front;
    if(!classicBodyOverlaps(advanced,near)&&!test(advanced,leading,1))q=advanced;
  }
  if(snap)for(let i=0;i<2;i++){
    // GameTank's two smooth-collision passes: inspect expanded side
    // probes, then front and rear. Use chassis containment as a guard.
    const old=q;
    let corrected=q;
    if(Math.abs(q.angle-oldTurn)<1e-7){
      const wallOnLeft=test(corrected,left,1.4);
      const wallOnRight=test(corrected,right,1.4);
      const dir=wallOnLeft?1:wallOnRight?-1:0;
      if(dir){
        if(!distance)corrected=side(corrected,dir*backward);
        const induced=dir*(distance<0?-1:1)*CFG.turn/(REFERENCE_FPS*5);
        corrected={...corrected,angle:corrected.angle+induced};
      }else{
        const sign=((Math.floor(q.x*13)+Math.floor(q.y*17))&1)?-1:1;
        corrected={...corrected,angle:corrected.angle+sign*CFG.turn/(REFERENCE_FPS*10)};
      }
      const nose=test(corrected,front,1.1),tail=test(corrected,rear,1.1);
      if(nose&&!tail)corrected=moved(corrected,-backward);
      else if(tail&&!nose)corrected=moved(corrected,ahead);
      else if(nose&&tail)corrected=side(corrected,test(corrected,left,1.4)?backward:-backward);
      if(!clear(corrected))corrected={...corrected,angle:old.angle};
      if(!clear(corrected))corrected={...corrected,x:oldPosition.x,y:oldPosition.y};
      if(!clear(corrected))corrected=old;
    }
    if(test(corrected,left,1)&&!test(corrected,right,1.1)){
      const drift=side(corrected,backward);if(clear(drift))corrected=drift;
    }else if(test(corrected,right,1)&&!test(corrected,left,1.1)){
      const drift=side(corrected,-backward);if(clear(drift))corrected=drift;
    }
    q=corrected;
  }
  return clear(q)?q:start;
}

type Trace=(a:V,b:V,armed:boolean)=>void;
export function classicAdvance(b:Ball,map:MapData,targets:Tank[],events:GameEvent[],
  intervals:number,path?:Trace,nudge?:()=>void){
  const walls=map.walls.filter(r=>r.x<b.x+32&&r.x+r.w>b.x-32&&r.y<b.y+32&&r.y+r.h>b.y-32);
  delete b.renderBend;
  for(let i=0;i<intervals;i++){
    const from={x:b.x,y:b.y}, step={x:b.vx/(REFERENCE_FPS*intervals),y:b.vy/(REFERENCE_FPS*intervals)};
    let to=add(from,step);
    if(hitWallPoint(to,walls)){
      if(b.kind==='shard')return 'expire' as const;
      b.renderBend??=from;
      const asX={x:from.x-step.x,y:from.y+step.y},asY={x:from.x+step.x,y:from.y-step.y};
      const xBlocked=hitWallPoint(asX,walls),yBlocked=hitWallPoint(asY,walls);
      if(xBlocked&&!yBlocked)b.vy=-b.vy;
      else if(yBlocked&&!xBlocked)b.vx=-b.vx;
      else {b.vx=-b.vx;b.vy=-b.vy;}
      to={x:from.x+b.vx/(REFERENCE_FPS*intervals),y:from.y+b.vy/(REFERENCE_FPS*intervals)};
      b.armed=true;
      events.push({kind:'bounce',x:to.x,y:to.y,sound:((Math.floor(to.x)+Math.floor(to.y))&1)?'bounceA':'bounceB'});
    }
    b.x=to.x;b.y=to.y;path?.(from,to,true);nudge?.();
  }
  if(b.kind==='gatling'&&(b.classicAge??0)<2)return null;
  const target=targets.find(t=>t.alive&&classicTankHit(t,b));
  if(target){
    events.push({kind:'hit',x:b.x,y:b.y,player:target.id,owner:b.owner,sound:'hit'});
    return target.id;
  }
  return null;
}
