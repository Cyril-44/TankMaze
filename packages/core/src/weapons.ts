import {tankHitTime} from './tank-shape.ts';
import {chasePoint} from './maze-route.ts';
import {CFG, DT, HZ, advance, firstWall, type Ball, type Game, type Input, type Tank, type V} from './index.ts';

export const WEAPONS = {
  laser:{label:'激光', glyph:'↯',color:0x158eae, ammo:1},
  frag:{label:'碎片弹', glyph:'✶',color:0xc56a30, ammo:1},
  gatling:{label:'加特林', glyph:'≋',color:0xb48a21, ammo:20},
  homing:{label:'追踪弹', glyph:'◎',color:0xa74063, ammo:1},
  deathRay:{label:'死亡射线', glyph:'➝',color:0xc43528, ammo:1},
  mine:{label:'地雷', glyph:'⊕',color:0x506e2c, ammo:3},
  remote:{label:'遥控弹', glyph:'⇆',color:0x7351a4, ammo:1},
} as const;
export type Weapon=keyof typeof WEAPONS;
export type Projectile='frag'|'homing'|'remote'|'gatling'|'shard';
export type Equipment={kind:Weapon;ammo:number;chargeAt:number|null;nextAt:number;spun:boolean};
export type Mine=V & {owner:number;armed:boolean;contact:boolean;blastAt:number|null;expires:number};
export type Crate=V & {kind:Weapon};
export type Beam={from:V;to:V;color:number;until:number};
export type Arsenal={
  enabled:boolean; rng:number; nextCrate:number; crates:Crate[]; mines:Mine[]; beams:Beam[];
};
const keys=Object.keys(WEAPONS) as Weapon[];
const near=(a:V,b:V,r:number)=>Math.hypot(a.x-b.x,a.y-b.y)<=r;
const frames=(n:number)=>Math.round(n*HZ/25);
const delta=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const clamp=(v:number,c:number)=>Math.max(-c,Math.min(c,v));
const norm=(a:number)=>({x:Math.cos(a),y:Math.sin(a)});
export function equip(kind:Weapon):Equipment{return {kind,ammo:WEAPONS[kind].ammo,chargeAt:null,nextAt:0,spun:false};}
function random(a:Arsenal){a.rng=(Math.imul(a.rng,1664525)+1013904223)>>>0;return a.rng/4294967296;}
export function newArsenal(seed:number|undefined):Arsenal{
  const a={enabled:seed!==undefined,rng:(seed??1)^0x6c8e9cf5,nextCrate:0,crates:[],mines:[],beams:[]};
  a.nextCrate=frames(350+Math.floor(random(a)*200));return a;
}
function pickups(g:Game){
  const a=g.arsenal;
  if(a.enabled && g.tick>=a.nextCrate && g.settleAt===null){
    const cells=Math.floor(g.map.width/g.map.cell)*Math.floor(g.map.height/g.map.cell);
    a.nextCrate=g.tick+frames(350+Math.floor(random(a)*200)+2000/Math.max(1,cells));
    if(a.crates.length<3){
      const choices:V[]=[];
      const c=g.map.cell;
      for(let y=c/2;y<g.map.height;y+=c)for(let x=c/2;x<g.map.width;x+=c){
        const p={x,y};
        if(g.tanks.some(t=>t.alive&&near(t,p,.55*c))||a.crates.some(o=>near(o,p,1))||a.mines.some(o=>near(o,p,.35*c)))continue;
        choices.push(p);
      }
      if(choices.length){
        const p=choices[Math.floor(random(a)*choices.length)],kind=keys[Math.floor(random(a)*keys.length)];
        a.crates.push({...p,kind});
      }
    }
  }
  a.crates=a.crates.filter(c=>{
    const t=g.tanks.find(t=>t.alive&&!t.equipment&&!g.balls.some(b=>b.owner===t.id&&(b.kind==='frag'||b.kind==='remote'))&&near(t,c,26));
    if(!t)return true;
    t.equipment=equip(c.kind);
    g.events.push({kind:'pickup',x:c.x,y:c.y,player:t.id});return false;
  });
}
export function beginEquipmentTick(g:Game){
  g.arsenal.beams=g.arsenal.beams.filter(b=>b.until>g.tick);
}
export function collectEquipment(g:Game){pickups(g);}
export function immobilized(g:Game,t:Tank){
  return t.equipment?.kind==='deathRay'&&t.equipment.chargeAt!==null||g.balls.some(b=>b.owner===t.id&&b.kind==='remote');
}
export function makeShot(g:Game,p:Tank,kind?:Projectile,heading=p.angle):Ball{
  const face=norm(heading),muzzle={x:face.x*CFG.muzzle,y:face.y*CFG.muzzle};
  const blocked=firstWall(p,muzzle,CFG.ballRadius,g.map.walls);
  const f=blocked?Math.max(0,blocked.t-2e-5/CFG.muzzle):1;
  const speed=kind==='gatling'?CFG.shotSpeed*5.5/4.5:CFG.shotSpeed;
  const shot:Ball={x:p.x+muzzle.x*f,y:p.y+muzzle.y*f,vx:speed*face.x,vy:speed*face.y,owner:p.id,
    life:kind==='gatling'?frames(125):CFG.shotTicks,armed:false,...(kind?{kind,spawned:g.tick}:{})};
  g.events.push({kind:'fire',x:shot.x,y:shot.y,player:p.id});return shot;
}
function explode(g:Game,p:V,owner:number,count:number){
  g.events.push({kind:'blast',x:p.x,y:p.y});
  for(let i=0;i<count;i++){
    const a=norm(2*Math.PI*i/count+(g.tick%9)*.049);
    const speed=CFG.shotSpeed*1.8;
    g.balls.push({x:p.x,y:p.y,vx:a.x*speed,vy:a.y*speed,life:frames(8),owner,armed:true,kind:'shard',spawned:g.tick});
  }
}
export function explodeFrag(g:Game,p:Ball){explode(g,p,p.owner,16);}
function traceBeam(g:Game,t:Tank,pierce:boolean){
  const victims=new Set<number>(), segments:Beam[]=[];
  const face=norm(t.angle),p={x:t.x,y:t.y};
  const color=pierce?WEAPONS.deathRay.color:WEAPONS.laser.color;
  let remaining=pierce?Math.hypot(g.map.width,g.map.height):g.map.cell*70/50*8;
  let dir=face;
  for(let bounce=0;bounce<25&&remaining>.01;bounce++){
    const d={x:dir.x*remaining,y:dir.y*remaining};
    const hit=firstWall(p,d,0.01,pierce?g.map.walls.slice(0,4):g.map.walls);
    let fraction=hit?.t??1, victim:Tank|undefined;
    for(const u of g.tanks){
      if(!u.alive||(u.id===t.id&&bounce===0))continue;
      const s=tankHitTime(p,d,0,u);
      if(s!==null&&s<=fraction){
        if(pierce)victims.add(u.id);
        else {victim=u;fraction=s;}
      }
    }
    const from={...p};advance(p,d,fraction);
    segments.push({from,to:{...p},color,until:g.tick+frames(pierce?30:8)});
    if(victim){victims.add(victim.id);break;}
    if(!hit||pierce)break;
    const a=2*(dir.x*hit.n.x+dir.y*hit.n.y);
    dir={x:dir.x-a*hit.n.x,y:dir.y-a*hit.n.y};advance(p,hit.n,1e-4);remaining*=1-fraction;
  }
  return {segments,victims};
}
export function laserPreview(g:Game,t:Tank):Beam[]{
  return !t.alive||t.equipment?.kind!=='laser'||g.result!==null?[]:traceBeam(g,t,false).segments;
}
function beam(g:Game,t:Tank,pierce:boolean,killed:Set<number>){
  const {segments,victims}=traceBeam(g,t,pierce);
  g.arsenal.beams.push(...segments);
  for(const id of victims)killed.add(id);
}
function launch(g:Game,p:Tank,kind:Projectile,heading?:number){g.balls.push(makeShot(g,p,kind,heading));}
export function hasNormalShotSlot(g:Game,player:number){
  return g.balls.filter(b=>b.owner===player&&!b.kind).length<CFG.maxShots;
}
export function useEquipment(g:Game,p:Tank,cmd:Input,killed:Set<number>){
  const held=cmd.fire, pressed=held&&p.triggerReleased;
  if(!held)p.triggerReleased=true;
  const frag=g.balls.find(b=>b.kind==='frag'&&b.owner===p.id);
  if(frag&&pressed){
    p.triggerReleased=false;g.balls=g.balls.filter(b=>b!==frag);explodeFrag(g,frag);return;
  }
  if(g.balls.some(b=>b.kind==='remote'&&b.owner===p.id)){
    if(pressed)p.triggerReleased=false;
    return;
  }
  const w=p.equipment;
  if(!w){
    if(pressed&&hasNormalShotSlot(g,p.id)){
      p.triggerReleased=false;g.balls.push(makeShot(g,p));
    }
    return;
  }
  if(w.kind==='gatling'){
    if(!held){w.spun=false;return;}
    p.triggerReleased=false;
    if(!w.spun){w.spun=true;w.nextAt=g.tick+frames(8);}
    if(g.tick>=w.nextAt){
      launch(g,p,'gatling',p.angle+(random(g.arsenal)-.5)*.095);w.ammo--;w.nextAt=g.tick+frames(2);
      if(w.ammo===0)p.equipment=null;
    }
    return;
  }
  if(w.kind==='deathRay'&&w.chargeAt!==null){
    if(g.tick>=w.chargeAt){beam(g,p,true,killed);p.equipment=null;}
    return;
  }
  if(!pressed)return;
  p.triggerReleased=false;
  switch(w.kind){
    case 'laser':beam(g,p,false,killed);break;
    case 'deathRay':w.chargeAt=g.tick+frames(15);return;
    case 'frag':launch(g,p,'frag');break;
    case 'homing':launch(g,p,'homing');break;
    case 'remote':launch(g,p,'remote');break;
    case 'mine':g.arsenal.mines.push({x:p.x,y:p.y,owner:p.id,armed:false,contact:false,blastAt:null,expires:g.tick+HZ*24});break;
  }
  if(--w.ammo===0)p.equipment=null;
}
export function steer(g:Game,b:Ball,inputs:readonly Input[]){
  let turn=0;
  const heading=Math.atan2(b.vy,b.vx);
  if(b.kind==='homing'&&g.tick-(b.spawned??0)>=frames(50)){
    const t=g.tanks.find(t=>t.alive&&t.id!==b.owner);
    const aim=t&&chasePoint(g.map,b,t);
    if(aim){
      const desired=Math.atan2(aim.y-b.y,aim.x-b.x),diff=delta(desired,heading);
      turn=clamp(diff,7*DT);
      const speed=Math.hypot(b.vx,b.vy),next=norm(heading+turn);
      // At a wall, bank toward the clear waypoint instead of rebounding into the same wall.
      if(firstWall(b,{x:next.x*speed*DT*4,y:next.y*speed*DT*4},CFG.ballRadius,g.map.walls))turn=diff;
    }
  }else if(b.kind==='remote'&&g.tanks[b.owner]?.alive){
    turn=clamp(inputs[b.owner]?.turn??0,1)*(15*Math.PI/180*25)*DT;
  }
  if(turn){const n=norm(heading+turn),v=Math.hypot(b.vx,b.vy);b.vx=n.x*v;b.vy=n.y*v;}
}
export function updateMines(g:Game){
  g.arsenal.mines=g.arsenal.mines.filter(m=>{
    const touched=g.tanks.some(t=>t.alive&&tankHitTime(m,{x:0,y:0},5,t)!==null);
    if(!m.armed){if(!touched)m.armed=true;}
    else if(touched)m.contact=true;
    else if(m.contact&&m.blastAt===null)m.blastAt=g.tick+frames(6);
    if(m.blastAt!==null&&g.tick>=m.blastAt){explode(g,m,m.owner,24);return false;}
    return g.tick<m.expires;
  });
}
export function weaponStatus(g:Game,p:Tank):string {
  const e=p.equipment;
  if(g.balls.some(b=>b.kind==='remote'&&b.owner===p.id))return '遥控中 · 用转向键';
  if(g.balls.some(b=>b.kind==='frag'&&b.owner===p.id))return '碎片弹 · 再按引爆';
  if(!e)return '普通炮';
  if(e.kind==='deathRay'&&e.chargeAt!==null)return '死亡射线 · 蓄力';
  return WEAPONS[e.kind].label+(WEAPONS[e.kind].ammo>1?' ×'+e.ammo:'');
}

