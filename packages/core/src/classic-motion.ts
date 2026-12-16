import {classicTankHit,classicWallPoints,worldPoint} from './classic-geometry.ts';
import {CFG,REFERENCE_FPS,type Ball,type GameEvent,type MapData,type Rect,type Spawn,type Tank,type V} from './index.ts';

export const flashFrame=(tick:number,hz=60)=>Math.floor(tick*REFERENCE_FPS/hz);
export const flashStep=(tick:number)=>flashFrame(tick)!==flashFrame(tick-1);
export const hitWallPoint=(p:V,walls:readonly Rect[])=>walls.some(r=>p.x>=r.x&&p.y>=r.y&&p.x<=r.x+r.w&&p.y<=r.y+r.h);
const add=(p:V,d:V)=>({x:p.x+d.x,y:p.y+d.y});
export function driveClassic(p:Spawn,rotation:number,travel:number,walls:Rect[],snap=true){
  const points=classicWallPoints(p.turret??'bullet');
  const near=walls.filter(r=>r.x<p.x+45&&r.x+r.w>p.x-45&&r.y<p.y+45&&r.y+r.h>p.y-45);
  const touches=(q:Spawn,probes=points)=>probes.some(([x,y])=>hitWallPoint(worldPoint(q,x,y),near));
  const leading=points.filter(([x])=>travel>=0?x>=16:x<=-16);
  let q={...p};
  const angle=rotation/5,distance=travel/5;
  for(let i=0;i<5;i++){
    q.angle+=angle;Object.assign(q,worldPoint(q,distance,0));
  }
  if(!touches(q)){
    if(!snap)return q;
    const turn=CFG.turn/REFERENCE_FPS;
    const snapped={...q,angle:Math.round(q.angle/turn)*turn};
    return touches(snapped)?q:snapped;
  }
  q={...p};
  for(let i=0;i<5;i++){
    const turned={...q,angle:q.angle+angle};
    if(!touches(turned))q=turned;
    const advanced={...q,...worldPoint(q,distance,0)};
    if(!touches(advanced,leading)){q=advanced;continue;}
    if(!distance)continue;
    // Retain the original behavior of trying small clearance corrections
    // instead of projecting a full move along the wall.
    for(const side of [1,-1]){
      const slid={...q,...worldPoint(q,0,side*Math.abs(distance)*.5)};
      const next={...slid,...worldPoint(slid,distance,0)};
      if(!touches(slid)&&!touches(next)){q=next;break;}
    }
  }
  return q;
}

type Trace=(a:V,b:V,armed:boolean)=>void;
export function classicAdvance(b:Ball,map:MapData,targets:Tank[],events:GameEvent[],
  intervals:number,path?:Trace,nudge?:()=>void){
  const walls=map.walls.filter(r=>r.x<b.x+32&&r.x+r.w>b.x-32&&r.y<b.y+32&&r.y+r.h>b.y-32);
  for(let i=0;i<intervals;i++){
    const from={x:b.x,y:b.y}, step={x:b.vx/(REFERENCE_FPS*intervals),y:b.vy/(REFERENCE_FPS*intervals)};
    let to=add(from,step);
    if(hitWallPoint(to,walls)){
      if(b.kind==='shard')return 'expire' as const;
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
