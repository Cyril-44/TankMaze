import {classicBodyHit,classicTankHit,classicWallPoints,worldPoint} from './classic-geometry.ts';
import {flashFrame,flashStep,hitWallPoint} from './classic-motion.ts';
import {tankHitTime} from './tank-shape.ts';
import {classicHomingGuide} from './maze-route.ts';
import {CFG, DT, HZ, advance, firstWall, type Ball, type Game, type Input, type SoundCue, type Tank, type V} from './index.ts';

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
export type Equipment={kind:Weapon;ammo:number;chargeAt:number|null;nextAt:number;spun:boolean; burstAt?:number; ray?:Ray};
export type Mine=V & {owner:number;armed:boolean;contact:boolean;blastAt:number|null;landAt:number;vx:number;vy:number;armedAt?:number;landed?:boolean};
export type Crate=V & {kind:Weapon;born?:number;angle?:number};
export type Beam={from:V;to:V;color:number;until:number;owner?:number;kind?:'laser'|'deathRay';born?:number};
type Ray={owner:number;kind:'laser'|'deathRay';origin:V;angle:number;radius:number;target?:V};
type Laser=Ray & { tip:V; left:number; traveled:number };
export type Arsenal={
  enabled:boolean; solo:boolean; serial:number; rng:number; nextCrate:number; crates:Crate[]; mines:Mine[]; beams:Beam[]; lasers:Laser[];
};
const keys=Object.keys(WEAPONS) as Weapon[];
const near=(a:V,b:V,r:number)=>Math.hypot(a.x-b.x,a.y-b.y)<=r;
export const GATLING_SPREAD=5.5*Math.PI/180;
const frames=(n:number)=>Math.round(n*HZ/25);
const delta=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const clamp=(v:number,c:number)=>Math.max(-c,Math.min(c,v));
const norm=(a:number)=>({x:Math.cos(a),y:Math.sin(a)});
export function equip(kind:Weapon):Equipment{return {kind,ammo:WEAPONS[kind].ammo,chargeAt:null,nextAt:0,spun:false};}
function random(a:Arsenal){a.rng=(Math.imul(a.rng,1664525)+1013904223)>>>0;return a.rng/4294967296;}
export function newArsenal(seed:number|undefined,solo=false):Arsenal{
  const a={enabled:seed!==undefined,solo,serial:0,rng:(seed??1)^0x6c8e9cf5,nextCrate:0,crates:[],mines:[],beams:[],lasers:[]};
  a.nextCrate=frames(350+Math.floor(random(a)*200));return a;
}
export function crateScale(c:Crate,tick:number){
  if(c.born===undefined)return 1;
  const age=Math.min(25,Math.max(0,flashFrame(tick)-flashFrame(c.born)));
  let scale=0,delta=2/15;
  for(let i=0;i<age;i++){
    scale+=delta;
    if(scale>1)delta-=1/30;
    if(scale<1&&delta<0)return 1;
  }
  return scale;
}
function pickups(g:Game){
  const a=g.arsenal,c=g.map.cell,classic=g.map.classic;
  if(a.enabled&&g.tick>=a.nextCrate&&(classic?flashStep(g.tick):g.settleAt===null)){
    const cols=Math.floor(g.map.width/c),rows=Math.floor(g.map.height/c);
    const playable=g.map.playableCells??Array.from({length:cols*rows},(_,i)=>i);
    a.nextCrate=g.tick+frames(350+Math.floor(random(a)*200)+2000/Math.max(1,playable.length));
    if(a.crates.length<3){
      const choices:V[]=playable.map(i=>({x:(i%cols+.5)*c,y:(Math.floor(i/cols)+.5)*c}));
      const allowed=(p:V)=>{
        if(a.crates.some(o=>near(o,p,1)))return false;
        if(classic)return !g.tanks.some(t=>t.alive&&
          Math.abs(Math.floor(t.x/c)-Math.floor(p.x/c))+Math.abs(Math.floor(t.y/c)-Math.floor(p.y/c))<=1);
        return !g.tanks.some(t=>t.alive&&near(t,p,.55*c))&&!a.mines.some(o=>near(o,p,.35*c));
      };
      let spot:V|undefined;
      if(classic){
        for(let tries=0;tries<5&&!spot;tries++){
          const p=choices[Math.floor(random(a)*choices.length)];
          if(p&&allowed(p))spot=p;
        }
      }else{
        const legal=choices.filter(allowed);
        if(legal.length)spot=legal[Math.floor(random(a)*legal.length)];
      }
      if(spot){
        const kind=a.solo?'laser':keys[Math.floor(random(a)*keys.length)];
        a.crates.push({...spot,kind,...(classic?{born:g.tick,angle:(random(a)-.5)*Math.PI/2}:{})});
        g.events.push({kind:'sound',sound:'crate',...spot});
      }
    }
  }
  if(classic&&!flashStep(g.tick))return;
  a.crates=a.crates.filter(cBox=>{
    const scale=crateScale(cBox,g.tick), d=.15*c*scale;
    const t=g.tanks.find(t=>t.alive&&!t.equipment&&!activeBeam(g,t.id)&&!g.balls.some(b=>b.owner===t.id&&
      (b.kind==='frag'||b.kind==='remote'||classic&&b.kind==='homing'))&&
      (classic?[-1,1].some(i=>[-1,1].some(j=>classicTankHit(t,worldPoint({...cBox,angle:cBox.angle??0},i*d,j*d)))):near(t,cBox,26)));
    if(!t)return true;
    t.equipment=equip(cBox.kind);
    g.events.push({kind:'pickup',x:cBox.x,y:cBox.y,player:t.id,sound:'pickup'});return false;
  });
}
export function beginEquipmentTick(g:Game){
  g.arsenal.beams=g.arsenal.beams.filter(b=>b.until>g.tick&&
    (!g.map.classic||b.kind!=='deathRay'||b.owner!==undefined&&g.tanks[b.owner].alive));
}
export function collectEquipment(g:Game){pickups(g);}
export function syncTurret(g:Game,t:Tank){
  if(!g.map.classic)return;
  const live=(kind:Projectile)=>g.balls.some(b=>b.owner===t.id&&b.kind===kind);
  if(t.equipment?.kind==='homing'&&t.equipment.ammo===0&&!live('homing'))t.equipment=null;
  t.turret=live('homing')?'homingSpent':live('frag')?'fragSpent':live('remote')?'remoteSpent':t.equipment?.kind??'bullet';
}
function activeBeam(g:Game,id:number){
  return g.arsenal.lasers.some(l=>l.owner===id)||g.arsenal.beams.some(b=>b.kind==='deathRay'&&b.owner===id);
}
export function immobilized(g:Game,t:Tank){
  return activeBeam(g,t.id)|| t.equipment?.kind==='deathRay'&&t.equipment.chargeAt!==null||g.balls.some(b=>b.owner===t.id&&b.kind==='remote');
}
export function makeShot(g:Game,p:Tank,kind?:Projectile,heading=p.angle):Ball{
  const face=norm(heading),muzzle={x:face.x*CFG.muzzle,y:face.y*CFG.muzzle};
  const blocked=g.map.classic?null:firstWall(p,muzzle,CFG.ballRadius,g.map.walls);
  const f=blocked?Math.max(0,blocked.t-2e-5/CFG.muzzle):1;
  const speed=kind==='gatling'?CFG.shotSpeed*5.5/4.5:CFG.shotSpeed;
  const shot:Ball={x:p.x+muzzle.x*f,y:p.y+muzzle.y*f,vx:speed*face.x,vy:speed*face.y,owner:p.id,
    life:kind==='gatling'?frames(125):CFG.shotTicks,armed:kind==='homing'||kind==='remote'||kind==='frag',spawned:g.tick,...(kind?{kind}:{}),...(kind==='remote'?{controlAngle:heading}:{})};
  const sound:SoundCue=kind==='shard'||!kind?'cannon':kind;
  g.events.push({kind:'fire',x:shot.x,y:shot.y,player:p.id,sound});return shot;
}
function explode(g:Game,p:V,owner:number,count:number){
  g.events.push({kind:'blast',x:p.x,y:p.y,sound:'blast'});
  for(let i=0;i<count;i++){
    const a=norm(random(g.arsenal)*2*Math.PI), scale=g.map.cell/50*25;
    const vx=a.x*(4+4.5*(1-random(g.arsenal)))*scale;
    const vy=a.y*(4+4.5*(1-random(g.arsenal)))*scale;
    // The fragment flies until it hits a wall, not a tiny radius around the blast.
    const life=Math.ceil(Math.hypot(g.map.width,g.map.height)/Math.hypot(vx,vy)*HZ)+2;
    g.balls.push({x:p.x,y:p.y,vx,vy,life,owner,armed:true,kind:'shard',spawned:g.tick,uid:++g.arsenal.serial});
  }
}
export function explodeFrag(g:Game,p:Ball){explode(g,p,p.owner,40);}
function laserStart(g:Game,t:Tank):Laser{
  const dir=norm(t.angle), d={x:dir.x*CFG.muzzle,y:dir.y*CFG.muzzle};
  const wall=g.map.classic?null:firstWall(t,d,.01,g.map.walls),tip={x:t.x,y:t.y};
  advance(tip,d,wall?Math.max(0,wall.t-1e-5/CFG.muzzle):1);
  return {owner:t.id,kind:'laser',origin:{...tip},tip,angle:t.angle,radius:0,left:g.map.cell*70/50*8,traveled:0};
}
function traceClassicLaser(g:Game,l:Laser,budget:number,preview:boolean){
  const segments:Beam[]=[], unit=g.map.cell*(preview?200/100:1)/50;
  let hit:number|undefined, start={...l.tip};
  const count=Math.min(800,Math.round(budget/unit));
  for(let i=0;i<count&&l.left>1e-6;i++){
    const dir=norm(l.angle),dn={x:dir.x*unit,y:dir.y*unit};
    let next={x:l.tip.x+dn.x,y:l.tip.y+dn.y};
    if(hitWallPoint(next,g.map.walls)){
      const flipX=hitWallPoint({x:l.tip.x-dn.x,y:l.tip.y+dn.y},g.map.walls);
      const flipY=hitWallPoint({x:l.tip.x+dn.x,y:l.tip.y-dn.y},g.map.walls);
      const from=start,to={...l.tip};
      if(Math.hypot(to.x-from.x,to.y-from.y)>1e-8)segments.push({from,to,color:WEAPONS.laser.color,until:0,owner:l.owner,kind:'laser',born:g.tick});
      start={...to};
      if(flipX&&!flipY)dn.y=-dn.y;
      else if(flipY&&!flipX)dn.x=-dn.x;
      else {dn.x=-dn.x;dn.y=-dn.y;}
      l.angle=Math.atan2(dn.y,dn.x);next={x:l.tip.x+dn.x,y:l.tip.y+dn.y};
    }
    l.tip=next;l.traveled+=unit;l.left-=unit;
    const victim=l.traveled+1e-8>=7*unit?g.tanks.find(t=>t.alive&&classicTankHit(t,l.tip)):undefined;
    if(victim){hit=victim.id;l.left=0;break;}
  }
  if(Math.hypot(l.tip.x-start.x,l.tip.y-start.y)>1e-8)
    segments.push({from:start,to:{...l.tip},color:WEAPONS.laser.color,until:0,owner:l.owner,kind:'laser',born:g.tick});
  return {segments,victim:hit};
}
function traceLaser(g:Game,l:Laser,budget:number,preview=false){
  if(g.map.classic)return traceClassicLaser(g,l,budget,preview);
  const segments:Beam[]=[],color=WEAPONS.laser.color;
  let victim:number|undefined;
  for(let i=0;i<32&&budget>1e-6&&l.left>1e-6;i++){
    const dir=norm(l.angle),len=Math.min(budget,l.left),d={x:dir.x*len,y:dir.y*len};
    const wall=firstWall(l.tip,d,.01,g.map.walls);
    let f=wall?.t??1;
    // Classic suppresses collision for the first seven one-pixel ray samples.
    const safe=Math.max(0,(g.map.cell*7/50-l.traveled)/len);
    if(safe<=f){
      const from={x:l.tip.x+d.x*safe,y:l.tip.y+d.y*safe};
      for(const t of g.tanks)if(t.alive){
        const n=tankHitTime(from,{x:d.x*(1-safe),y:d.y*(1-safe)},0,t);
        if(n===null)continue;
        const hit=safe+n*(1-safe);
        if(hit<f-1e-8||!wall&&hit<=f){f=hit;victim=t.id;}
      }
    }
    const from={...l.tip};advance(l.tip,d,f);
    const n=len*f;budget-=n;l.left-=n;l.traveled+=n;
    segments.push({from,to:{...l.tip},color,until:0,owner:l.owner,kind:'laser',born:g.tick});
    if(victim!==undefined){l.left=0;break;}
    if(!wall)break;
    const a=2*(dir.x*wall.n.x+dir.y*wall.n.y);
    l.angle=Math.atan2(dir.y-a*wall.n.y,dir.x-a*wall.n.x);
    advance(l.tip,wall.n,1e-4);
  }
  return {segments,victim};
}
export function laserPlan(g:Game,t:Tank){
  if(!t.alive||t.equipment?.kind!=='laser'||g.result!==null)return {segments:[],victim:undefined};
  const laser=laserStart(g,t);
  return traceLaser(g,laser,laser.left);
}
export function laserPreview(g:Game,t:Tank):Beam[]{
  if(!t.alive||t.equipment?.kind!=='laser'||g.result!==null)return [];
  if(!g.map.classic)return laserPlan(g,t).segments;
  const laser=laserStart(g,t);
  return traceLaser(g,laser,4*g.map.cell,true).segments;
}
function deathRayStart(g:Game,t:Tank):Ray{
  const face=norm(t.angle),origin={x:t.x+face.x*CFG.muzzle,y:t.y+face.y*CFG.muzzle};
  const dot=(u:V,v:V)=>u.x*v.x+u.y*v.y;
  const other=g.tanks.filter(o=>o.alive&&o.id!==t.id)
    .map(o=>({x:o.x-origin.x,y:o.y-origin.y})).filter(v=>dot(face,v)>0)
    .sort((a,b)=>dot(a,a)-dot(b,b))[0];
  const side=other?dot(other,{x:-face.y,y:face.x}):0;
  const radius=Math.abs(side)<1e-5||!other?0:
    Math.sign(side)*Math.max(650*g.map.cell/50,Math.abs(dot(other,other)/(2*side)));
  return {kind:'deathRay',owner:t.id,origin,angle:t.angle,radius, ...(other?{target:{x:origin.x+other.x,y:origin.y+other.y}}:{})};
}
function deathRayBeams(g:Game,ray:Ray){
  const {origin,angle,radius}=ray, dir=norm(angle), perp={x:-dir.y,y:dir.x},length=Math.hypot(g.map.width,g.map.height)*1.4;
  const arc=(d:number)=>{
    if(!radius)return {x:origin.x+dir.x*d,y:origin.y+dir.y*d};
    const a=d/radius,x=radius*Math.sin(a),y=radius*(1-Math.cos(a));
    return {x:origin.x+dir.x*x+perp.x*y,y:origin.y+dir.y*x+perp.y*y};
  };
  const heading=(d:number)=>norm(angle+(radius?d/radius:0));
  // In a two-player round the original has no further target after passing
  // the locked opponent, so the curved ray continues along its tangent.
  let tangentAt=Infinity;
  if(radius&&ray.target){
    const target=ray.target;
    const projected=(d:number)=>{
      const p=arc(d),h=heading(d);
      return (target.x-p.x)*h.x+(target.y-p.y)*h.y;
    };
    const n=g.map.cell/16;
    for(let d=n;d<length;d+=n)if(projected(d)<=0){
      let a=d-n,b=d;for(let i=0;i<10;i++){const m=(a+b)/2;if(projected(m)>0)a=m;else b=m;}
      tangentAt=b;break;
    }
  }
  const point=(d:number)=>{
    if(d<=tangentAt)return arc(d);
    const p=arc(tangentAt),h=heading(tangentAt);
    return {x:p.x+h.x*(d-tangentAt),y:p.y+h.y*(d-tangentAt)};
  };
  const out:Beam[]=[];
  for(let d=0;d<length;d+=radius?g.map.cell/4:length){
    const from=point(d),to=point(Math.min(length,d+(radius?g.map.cell/4:length)));
    const segment={x:to.x-from.x,y:to.y-from.y};
    const hit=firstWall(from,segment,.01,g.map.walls.slice(0,4));
    if(hit){to.x=from.x+segment.x*hit.t;to.y=from.y+segment.y*hit.t;}
    out.push({from,to,color:WEAPONS.deathRay.color,until:g.tick+frames(30),owner:ray.owner,kind:'deathRay',born:g.tick});
    if(hit)break;
  }
  return out;
}
export function deathRayRadius(g:Game,s:Beam){
  if(!g.map.classic)return 3.8;
  const age=Math.max(0,flashFrame(g.tick)-flashFrame(s.born??g.tick));
  return Math.min(5,age+1)*g.map.cell/50/2;
}
export function updateRays(g:Game,killed:Set<number>){
  for(const l of g.arsenal.lasers){
    if(g.map.classic&&!flashStep(g.tick))continue;
    const {segments,victim}=traceLaser(g,l,g.map.cell*(70/50)*(g.map.classic?1:25*DT));
    for(const s of segments)s.until=g.tick+frames(8);
    g.arsenal.beams.push(...segments);
    if(victim!==undefined){
      killed.add(victim);g.events.push({kind:'hit',x:l.tip.x,y:l.tip.y,player:victim,owner:l.owner,sound:'hit'});
    }
  }
  g.arsenal.lasers=g.arsenal.lasers.filter(l=>l.left>1e-6);
  if(g.map.classic&&!flashStep(g.tick))return;
  // All pieces of a curved beam see exactly the same post-motion hull.
  // Transform each tank's probes once for this tick, not once per piece.
  const probes:V[][]=[];
  for(const s of g.arsenal.beams){
    if(s.kind!=='deathRay')continue;
    const d={x:s.to.x-s.from.x,y:s.to.y-s.from.y};
    const radius=deathRayRadius(g,s);
    for(const t of g.tanks)if(t.alive&&t.id!==s.owner&&!killed.has(t.id)&&
      (g.map.classic?(probes[t.id]??=classicWallPoints(t.turret??'bullet').map(([x,y])=>worldPoint(t,x,y))).some(p=>{
        const dx=p.x-s.from.x,dy=p.y-s.from.y;
        const a=Math.max(0,Math.min(1,(dx*d.x+dy*d.y)/(d.x*d.x+d.y*d.y||1)));
        return (dx-a*d.x)**2+(dy-a*d.y)**2<=radius*radius;
      }):tankHitTime(s.from,d,radius,t)!==null)){
      killed.add(t.id);g.events.push({kind:'hit',x:t.x,y:t.y,player:t.id,owner:s.owner,sound:'hit'});
    }
  }
}
function launch(g:Game,p:Tank,kind?:Projectile,heading?:number){g.balls.push({...makeShot(g,p,kind,heading),uid:++g.arsenal.serial});}
export function hasNormalShotSlot(g:Game,player:number){
  return g.balls.filter(b=>b.owner===player&&!b.kind).length<CFG.maxShots;
}
export function useEquipment(g:Game,p:Tank,cmd:Input){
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
  if(activeBeam(g,p.id))return;
  const w=p.equipment;
  if(!w){
    if(pressed&&hasNormalShotSlot(g,p.id)){
      p.triggerReleased=false;launch(g,p);
    }
    return;
  }
  if(w.kind==='gatling'){
    if(g.map.classic){
      if(w.chargeAt!==null){if(g.tick>=w.chargeAt)p.equipment=null;return;}
      if(!held){
        if(w.spun){
          const spin=Math.min(10,Math.max(0,flashFrame(g.tick)-(w.burstAt??0)+1));
          w.chargeAt=g.tick+frames(35+spin);g.events.push({kind:'sound',sound:'gatlingDown',x:p.x,y:p.y});
        }
        return;
      }
      if(!w.spun){
        if(!pressed)return;
        w.spun=true;w.burstAt=flashFrame(g.tick);p.triggerReleased=false;
        g.events.push({kind:'sound',sound:'gatlingUp',x:p.x,y:p.y});
      }
      const used=WEAPONS.gatling.ammo-w.ammo;
      if(w.ammo&&flashStep(g.tick)&&flashFrame(g.tick)>=(w.burstAt??0)+11+3*used){
        launch(g,p,'gatling',p.angle+(2*random(g.arsenal)-1)*GATLING_SPREAD);w.ammo--;
      }
      return;
    }
    if(w.chargeAt!==null){
      if(g.tick>=w.chargeAt)p.equipment=null;
      return;
    }
    if(!held){
      if(w.spun){w.chargeAt=g.tick+frames(35+Math.min(10,Math.max(0,12-(w.nextAt-g.tick)*25/HZ)));g.events.push({kind:'sound',sound:'gatlingDown',x:p.x,y:p.y});}
      return;
    }
    if(!w.spun&&!pressed)return;
    p.triggerReleased=false;
    if(!w.spun){w.spun=true;w.nextAt=g.tick+frames(11);g.events.push({kind:'sound',sound:'gatlingUp',x:p.x,y:p.y});}
    if(w.ammo&&g.tick>=w.nextAt){
      launch(g,p,'gatling',p.angle+(2*random(g.arsenal)-1)*GATLING_SPREAD);
      w.ammo--;w.nextAt=g.tick+frames(3);
      if(!w.ammo){w.chargeAt=g.tick+frames(10);}
    }
    return;
  }
  if(w.kind==='deathRay'&&w.chargeAt!==null){
    if(g.tick>=w.chargeAt){g.arsenal.beams.push(...deathRayBeams(g,w.ray??deathRayStart(g,p)));
      g.events.push({kind:'fire',sound:'deathRay',x:p.x,y:p.y,player:p.id});p.equipment=null;}
    return;
  }
  if(!pressed||w.ammo===0)return;
  p.triggerReleased=false;
  switch(w.kind){
    case 'laser':g.arsenal.lasers.push(laserStart(g,p));g.events.push({kind:'fire',sound:'laser',x:p.x,y:p.y,player:p.id});break;
    case 'deathRay':w.ray=deathRayStart(g,p);w.chargeAt=g.tick+frames(15);g.events.push({kind:'sound',sound:'deathCharge',x:p.x,y:p.y});return;
    case 'frag':launch(g,p,'frag');break;
    case 'homing':launch(g,p,'homing');break;
    case 'remote':launch(g,p,'remote');break;
    case 'mine':{
      const backward=norm(p.angle+Math.PI), speed=5.5*g.map.cell/50*25;
      g.arsenal.mines.push({x:p.x,y:p.y,owner:p.id,armed:false,contact:false,blastAt:null,landAt:g.tick+frames(20),vx:speed*backward.x,vy:speed*backward.y});g.events.push({kind:'fire',sound:'cannon',x:p.x,y:p.y,player:p.id});break;
    }
  }
  if(--w.ammo===0&&!(g.map.classic&&w.kind==='homing'))p.equipment=null;
}
export const HOMING_SUBSTEPS=5*25;
export function homingActive(g:Game,b:Ball){return g.tick-(b.spawned??0)>=frames(50);}
export function homingAim(g:Game,b:Ball){
  if(!homingActive(g,b))return null;
  // Keep the chosen waypoint for the same part of the 25 Hz timeline.
  const elapsed=g.tick-(b.spawned??0), frame=Math.floor(elapsed*25/HZ);
  if(b.homeFrame!==frame){
    const next=classicHomingGuide(g.map,b,g.tanks,b.owner);
    b.homeFrame=frame;b.homePoint=next?.point;
    if(next&&next.target!==b.homeTarget){
      g.events.push({kind:'sound',sound:'homeLock',x:b.x,y:b.y});
    }
    b.homeTarget=next?.target;
  }
  return b.homePoint??null;
}
export function nudgeHoming(g:Game,b:Ball,aim:V,seconds:number){
  const max=4.5*g.map.cell/50*25;
  if(g.map.classic){
    // Keep inertia and the speed cap, but remove sideways drift as the
    // projectile leaves a turn. Pure sign-based force kept adding speed
    // across the corridor even after the next opening had changed.
    const dx=aim.x-b.x,dy=aim.y-b.y,d=Math.hypot(dx,dy);
    const stopAtWaypoint=Math.min(max,Math.max(55,d*10));
    const vx=d>1e-6?dx/d*stopAtWaypoint:0,vy=d>1e-6?dy/d*stopAtWaypoint:0;
    const blend=Math.min(1,seconds*13);
    b.vx+=(vx-b.vx)*blend;
    b.vy+=(vy-b.vy)*blend;
    return;
  }
  const flashCell=Math.min(692/(g.map.width/g.map.cell+.125),400/(g.map.height/g.map.cell+.125));
  const a=.12*25*25*(g.map.cell/flashCell)*seconds;
  b.vx+=aim.x<b.x?-a:a;
  b.vy+=aim.y<b.y?-a:a;
  const mag=Math.hypot(b.vx,b.vy);
  if(mag>max){b.vx*=max/mag;b.vy*=max/mag;}
}
export function steer(g:Game,b:Ball,inputs:readonly Input[],dt=DT){
  if(b.kind==='remote'&&g.tanks[b.owner]?.alive){
    const turn=clamp(inputs[b.owner]?.turn??0,1)*(15*Math.PI/180*25)*dt;
    b.controlAngle=(b.controlAngle??Math.atan2(b.vy,b.vx))+turn;
    const n=norm(b.controlAngle),v=CFG.shotSpeed;
    const impulse=.35*25*dt*v;
    b.vx+=n.x*impulse;b.vy+=n.y*impulse;
    const mag=Math.hypot(b.vx,b.vy);if(mag>v){b.vx*=v/mag;b.vy*=v/mag;}
  }
}
export function updateMines(g:Game){
  g.arsenal.mines=g.arsenal.mines.filter(m=>{
    if(g.map.classic){
      if(!flashStep(g.tick))return true;
      if(!m.landed){
        for(let i=0;i<4;i++){
          const dx=m.vx/100,dy=m.vy/100;
          if(hitWallPoint({x:m.x+dx,y:m.y+dy},g.map.walls)){
            const x=hitWallPoint({x:m.x-dx,y:m.y+dy},g.map.walls);
            const y=hitWallPoint({x:m.x+dx,y:m.y-dy},g.map.walls);
            if(x&&!y)m.vy=-m.vy;else if(y&&!x)m.vx=-m.vx;else {m.vx=-m.vx;m.vy=-m.vy;}
          }
          m.x+=m.vx/100;m.y+=m.vy/100;
        }
        m.vx*=.75;m.vy*=.75;
        const threshold=.15*100;
        if(Math.abs(m.vx)<threshold&&Math.abs(m.vy)<threshold){
          m.landed=true;m.vx=m.vy=0;g.events.push({kind:'sound',sound:'mineLand',x:m.x,y:m.y});
        }
      }
      if(g.tick<m.landAt)return true;
      const r=g.map.cell/50*6.25;
      const on=g.tanks.some(t=>t.alive&&Array.from({length:13},(_,i)=>i*.5).some(a=>
        classicBodyHit(t,{x:m.x+r*Math.cos(a),y:m.y+r*Math.sin(a)})));
      if(!m.armed&&on){
        m.armed=true;m.armedAt=g.tick;m.contact=true;
        g.events.push({kind:'sound',sound:'mineArm',x:m.x,y:m.y});
      }else if(m.armed&&!on&&m.blastAt===null){
        // The original decrements on the departure frame, too.
        m.blastAt=Math.ceil((flashFrame(g.tick)+5)*HZ/25);
        g.events.push({kind:'sound',sound:'mineFuse',x:m.x,y:m.y});
      }
      if(m.blastAt!==null&&g.tick>=m.blastAt){explode(g,m,m.owner,40);return false;}
      return true;
    }
    if(g.tick<m.landAt){
      const damp=Math.pow(.75,25*DT), radius=g.map.cell/50*6.25;
      const d={x:m.vx*(1-damp)/(-25*Math.log(.75)),y:m.vy*(1-damp)/(-25*Math.log(.75))};
      const wall=firstWall(m,d,radius,g.map.walls);
      advance(m,d,wall?.t??1);
      if(wall){
        advance(m,wall.n,1e-4);
        const n=2*(m.vx*wall.n.x+m.vy*wall.n.y);
        m.vx-=n*wall.n.x;m.vy-=n*wall.n.y;
      }
      m.vx*=damp;m.vy*=damp;
      return true;
    }
    if(g.tick===m.landAt)g.events.push({kind:'sound',sound:'mineLand',x:m.x,y:m.y});
    m.vx=m.vy=0;
    const touched=g.tanks.some(t=>t.alive&&tankHitTime(m,{x:0,y:0},g.map.cell/50*6.25,t)!==null);
    if(!m.armed){if(!touched){m.armed=true;g.events.push({kind:'sound',sound:'mineArm',x:m.x,y:m.y});}}
    else if(touched)m.contact=true;
    else if(m.contact&&m.blastAt===null){m.blastAt=g.tick+frames(6);g.events.push({kind:'sound',sound:'mineFuse',x:m.x,y:m.y});}
    if(m.blastAt!==null&&g.tick>=m.blastAt){explode(g,m,m.owner,40);return false;}
    return true;
  });
}
export function weaponStatus(g:Game,p:Tank):string {
  const e=p.equipment;
  if(g.balls.some(b=>b.kind==='remote'&&b.owner===p.id))return '遥控中 · 用转向键';
  if(g.balls.some(b=>b.kind==='frag'&&b.owner===p.id))return '碎片弹 · 再按引爆';
  if(!e)return '普通炮';
  if(e.kind==='homing'&&!e.ammo)return '追踪弹 · 飞行中';
  if(e.kind==='gatling'&&e.chargeAt!==null)return '加特林 · 停转';
  if(e.kind==='deathRay'&&e.chargeAt!==null)return '死亡射线 · 蓄力';
  return WEAPONS[e.kind].label+(WEAPONS[e.kind].ammo>1?' ×'+e.ammo:'');
}

