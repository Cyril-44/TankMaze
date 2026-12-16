import {CFG,DT,HZ,advance,driveTank,firstWall,fly,idle,projectileRadius,stepProjectile,type Ball,type Game,type Input,type Spawn,type Tank,type V} from './index.ts';
import {chasePoint,nextMazeCell,nearbyMazeRoutes} from './maze-route.ts';
import {flashStep} from './classic-motion.ts';
import {tankHitTime} from './tank-shape.ts';
import {GATLING_SPREAD,hasNormalShotSlot,immobilized,laserPlan,laserPreview,makeShot} from './weapons.ts';

const REPLAN=6, HORIZON=24, TURN=CFG.turn*DT;
const dist=(a:V,b:V)=>Math.hypot(a.x-b.x,a.y-b.y);
const vec=(a:V,b:V)=>({x:b.x-a.x,y:b.y-a.y});
const angle=(a:V,b:V)=>Math.atan2(b.y-a.y,b.x-a.x);
const wrap=(x:number)=>Math.atan2(Math.sin(x),Math.cos(x));
const err=(a:number,b:number)=>Math.abs(wrap(a-b));
const unit=(a:number)=>({x:Math.cos(a),y:Math.sin(a)});
const dot=(a:V,b:V)=>a.x*b.x+a.y*b.y;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
type Trace={from:V;to:V;owner:number;armed:boolean;r:number};
type Move={throttle:number;turn:number;fire:false};
const moves:Move[]=[0,1,-1].flatMap(throttle=>[0,1,-1].map(turn=>({throttle,turn,fire:false})));
function traceThreats(g:Game,me:Tank,anticipate?:Tank){
  const balls=g.balls.filter(b=>dist(b,me)<180).map(b=>({...b}));
  if(anticipate&&!anticipate.equipment&&anticipate.triggerReleased&&hasNormalShotSlot(g,anticipate.id)
    &&dist(me,anticipate)<135&&err(anticipate.angle,angle(anticipate,me))<.19
    &&!firstWall(anticipate,vec(anticipate,me),CFG.ballRadius,g.map.walls)
    &&!balls.some(b=>b.owner===anticipate.id&&dist(b,anticipate)<45)){
    balls.push(makeShot({...g,events:[]},anticipate));
  }
  const out:Trace[][]=[];
  for(let i=0;i<(anticipate?36:HORIZON);i++){
    const row:Trace[]=[];
    for(const b of balls)if(b.life>=0){
      const scratch={...g,tick:g.tick+i+1,events:[]};
      const hit=stepProjectile(scratch,b,[idle,idle],[],scratch.events,(from,to,armed)=>row.push({from,to,armed,owner:b.owner,r:projectileRadius(b)}));
      if(hit==='expire')b.life=-1;
    }
    out.push(row);
  }
  return out;
}
type Lane={from:V;to:V};
function laserLanes(g:Game,me:Tank,enemy:Tank):Lane[]{
  if(!enemy.alive||enemy.equipment?.kind!=='laser'||dist(me,enemy)>g.map.cell*4.5)return [];
  // Only respond to the opponent's telegraph. Omitting our current pose in
  // this prediction keeps a path from looking safe merely because we're in
  // front of it right now.
  return laserPreview({...g,tanks:g.tanks.filter(t=>t.id!==me.id)},enemy)
    .filter(l=>Math.min(dist(l.from,me),dist(l.to,me))<330);
}
function gapToLine(p:V,l:Lane){
  const d=vec(l.from,l.to),v=vec(l.from,p);
  const f=clamp(dot(d,v)/(dot(d,d)||1),0,1);
  return Math.hypot(v.x-d.x*f,v.y-d.y*f);
}
function laserRisk(p:Spawn,lanes:Lane[],i:number){
  let risk=0;
  for(const l of lanes){
    const gap=gapToLine(p,l);
    if(gap>=41)continue;
    const hit=tankHitTime(l.from,vec(l.from,l.to),3.8,p)!==null;
    risk+=((hit?110:0)+Math.max(0,36-gap)*1.55)/(1+i*.016);
  }
  return risk;
}
function moveRisk(g:Game,p:Spawn,row:Trace[],seat:number,i:number){
  let risk=0;
  for(const shot of row){
    if(shot.owner===seat&&!shot.armed)continue;
    if(dist(p,shot.to)>39)continue;
    const d=vec(shot.from,shot.to),a=vec(shot.from,p);
    const factor=clamp(dot(a,d)/(dot(d,d)||1),0,1);
    const gap=Math.hypot(a.x-d.x*factor,a.y-d.y*factor);
    if(tankHitTime(shot.from,d,shot.r,p)!==null)risk+=380/(1+i*.065);
    else if(gap<30)risk+=(30-gap)*.27;
  }
  for(const mine of g.arsenal.mines)if(mine.armed&&dist(p,mine)<37)risk+=mine.blastAt!==null?18:6;
  return risk;
}
// Predict paths only in the game's flat maze, using the same collision and reflection geometry.
function shotPath(g:Game,me:Spawn,enemy:Tank,heading:number,budget:number,bounces:number){
  const dir0=unit(heading),delta={x:dir0.x*CFG.muzzle,y:dir0.y*CFG.muzzle};
  const muzz=firstWall(me,delta,CFG.ballRadius,g.map.walls);
  const start={x:me.x,y:me.y};advance(start,delta,muzz?Math.max(0,muzz.t-2e-5/CFG.muzzle):1);
  let dir=dir0,length=0;
  for(let i=0;i<=bounces&&budget>.1;i++){
    const d={x:dir.x*budget,y:dir.y*budget};
    const wall=firstWall(start,d,CFG.ballRadius,g.map.walls);
    const hit=tankHitTime(start,d,CFG.ballRadius,enemy);
    const self=i?tankHitTime(start,d,CFG.ballRadius,me):null;
    if(hit!==null&&hit<(wall?.t??1)-1e-8&&(self===null||hit<self))return length+hit*budget;
    if(self!==null&&self<(wall?.t??1))return Infinity;
    if(!wall)return Infinity;
    const traveled=wall.t*budget;advance(start,d,wall.t);advance(start,wall.n,1e-5);
    length+=traveled;budget-=traveled;
    const impact=2*dot(dir,wall.n);
    dir={x:dir.x-impact*wall.n.x,y:dir.y-impact*wall.n.y};
  }
  return Infinity;
}
function firingAngle(g:Game,me:Tank,enemy:Tank){
  if(me.equipment?.kind==='deathRay')return dist(me,enemy)<245?angle(me,enemy):null;
  const direct=angle(me,enemy),ld=dist(me,enemy);
  const quantum=Math.PI/18;
  const chooseLaser=(headings:number[])=>{
    const tested=new Set<number>();
    for(const a of headings){
      const h=g.map.classic?Math.round(a/quantum)*quantum:a, key=Math.round(h*1e5);
      if(tested.has(key))continue;
      tested.add(key);
      if(laserPlan(g,{...me,angle:h}).victim===enemy.id)return h;
    }
    return null;
  };
  const laser=me.equipment?.kind==='laser';
  if(laser){
    const near=chooseLaser([direct,direct-quantum,direct+quantum,me.angle]);
    if(near!==null)return near;
  }else if(ld<300&&Number.isFinite(shotPath(g,me,enemy,direct,310,0)))return direct;
  const candidates:{a:number;len:number}[]=[];
  const r=g.map.classic?0:CFG.ballRadius;
  for(const w of g.map.walls){
    const mirror=(vertical:boolean,s:number,l:number,h:number)=>{
      const a=vertical?me.x:me.y,b=vertical?enemy.x:enemy.y;
      if((a-s)*(b-s)<=0)return;
      const m=2*s-b,t=(s-a)/(m-a);
      if(t<0||t>1)return;
      const cross=(vertical?me.y:me.x)*(1-t)+(vertical?enemy.y:enemy.x)*t;
      if(cross<l+1||cross>h-1)return;
      const target=vertical?{x:m,y:enemy.y}:{x:enemy.x,y:m};
      const len=dist(me,target);
      if(len<(laser?600:295))candidates.push({a:angle(me,target),len});
    };
    if(me.x<=w.x-r)mirror(true,w.x-r,w.y,w.y+w.h);
    if(me.x>=w.x+w.w+r)mirror(true,w.x+w.w+r,w.y,w.y+w.h);
    if(me.y<=w.y-r)mirror(false,w.y-r,w.x,w.x+w.w);
    if(me.y>=w.y+w.h+r)mirror(false,w.y+w.h+r,w.x,w.x+w.w);
  }
  candidates.sort((a,b)=>a.len-b.len);
  if(laser)return chooseLaser(candidates.slice(0,7).flatMap(({a})=>[a,a-quantum,a+quantum]));
  for(const {a} of candidates.slice(0,5))if(Number.isFinite(shotPath(g,me,enemy,a,300,1)))return a;
  return null;
}
// The aim planner answers "can this hit?", which cannot distinguish a miss
// from a return to the shooter. Check the proposed shot independently of
// whether the opponent will be where we expect when it gets there.
export function safeToLaunch(g:Game,me:Tank,enemy:Tank,move:Input,kind?:Ball['kind'],spread=0){
  const scratch={...g,events:[]};
  for(const angle of spread?[-spread,0,spread]:[0]){
    const ball=makeShot(scratch,me,kind,me.angle+angle);
    // A clipped muzzle is too close to reliably clear the first bounce.
    if(dist(ball,me)<CFG.muzzle-1e-4)return false;
    if(g.map.classic&&firstWall(me,vec(me,ball),.01,g.map.walls))return false;
    let driven:Tank=me;
    const stationary={...me};
    for(let n=0;n<60;n++){
      if(n>0&&(!g.map.classic||flashStep(g.tick+n+1)))driven={...driven,...driveTank(driven,n<REPLAN?move:idle,g.map,enemy,!!g.map.classic)};
      const before={...ball};
      const scratchTick={...scratch,tick:g.tick+n+1};
      if((g.map.classic?stepProjectile(scratchTick,ball,[idle,idle],[driven],[]):fly(ball,g.map,[driven],[]))===me.id)return false;
      if(n<45){
        let tooClose=false;
        const inspect=(from:V,to:V,armed:boolean)=>{
          if(n<25&&armed&&tankHitTime(from,vec(from,to),projectileRadius(ball)+2.2,stationary)!==null)tooClose=true;
        };
        const hit=g.map.classic?stepProjectile(scratchTick,before,[idle,idle],[stationary],[],inspect):
          fly(before,g.map,[stationary],[],inspect);
        if(hit===me.id||tooClose)return false;
      }
      if(ball.life<0)break;
    }
  }
  return true;
}
function fireNow(g:Game,me:Tank,enemy:Tank,pose:Spawn,move:Move){
  const e=me.equipment, at={...me,...pose};
  const d=dist(at,enemy),heading=angle(at,enemy);
  if(e?.kind==='deathRay')return e.chargeAt!==null||d<245&&err(at.angle,heading)<.063;
  if(e?.kind==='laser'){
    return laserPlan(g,at).victim===enemy.id;
  }
  const remote=g.balls.find(b=>b.owner===me.id&&b.kind==='remote');
  if(remote)return false;
  const frag=g.balls.find(b=>b.owner===me.id&&b.kind==='frag');
  if(frag)return dist(frag,enemy)<37&&dist(frag,at)>43;
  if(e?.kind==='mine'){
    const roadBehind=err(at.angle+Math.PI,heading)<1.12;
    return d>42&&d<132&&roadBehind&&!cover(g,at,enemy)&&
      !g.arsenal.mines.some(m=>dist(at,m)<30)&&!firstWall(at,unitStep(at.angle+Math.PI,34),5,g.map.walls);
  }
  if(e?.kind==='homing'){
    const headingError=err(at.angle,heading);
    return d>62&&d<340&&headingError<1.1&&!firstWall(at,unitStep(at.angle,55),4,g.map.walls)&&safeToLaunch(g,at,enemy,move,'homing');
  }
  if(e?.kind==='remote'){
    const aim=chasePoint(g.map,at,enemy)??enemy;
    return d<265&&err(at.angle,angle(at,aim))<.48&&
      !firstWall(at,unitStep(at.angle,53),4,g.map.walls)&&safeToLaunch(g,at,enemy,move,'remote');
  }
  const line=shotPath(g,at,enemy,at.angle,e?.kind==='frag'?165:255,2);
  // A little pressure when the target is close and moving off the center of the line.
  const pressure=d<110&&err(at.angle,heading)<.17&&!firstWall(at,vec(at,enemy),CFG.ballRadius,g.map.walls);
  const kind=e?.kind;
  return (Number.isFinite(line)||pressure)&&safeToLaunch(g,at,enemy,move,
    kind==='frag'||kind==='gatling'?kind:undefined,kind==='gatling'?GATLING_SPREAD:0);
}
function unitStep(a:number,d:number){const u=unit(a);return {x:u.x*d,y:u.y*d};}
function cover(g:Game,p:V,enemy:V){
  return firstWall(enemy,vec(enemy,p),CFG.ballRadius,g.map.walls)!==null;
}
function defensiveGoal(g:Game,me:Tank,enemy:Tank){
  const gap=dist(me,enemy),protectedNow=cover(g,me,enemy);
  let best=protectedNow&&gap>110?38:0,point:V=me;
  const tryGoal=(end:V,first:V,steps:number)=>{
    const into=dist(first,enemy)-gap;
    const score=clamp(dist(end,enemy)-gap,-100,115)*.58+(cover(g,end,enemy)?54:0)-steps*8
      -Math.max(0,-into)*1.45-dist(me,first)*.12-(dist(me,first)<10?10:0);
    if(score>best){best=score;point=first;}
  };
  const routes=nearbyMazeRoutes(g.map,me);
  for(const {end,first,steps} of routes){
    const next=firstWall(me,vec(me,first),20,g.map.walls)?routes[0].end:first;
    tryGoal(end,next,steps);
  }
  const away=angle(enemy,me);
  for(const turn of [0,.64,-.64,1.23,-1.23]){
    const aim=unitStep(away+turn,78),w=firstWall(me,aim,20,g.map.walls);
    const scale=w?Math.max(0,w.t-.025):1;
    if(scale<.12)continue;
    const p={x:me.x+scale*aim.x,y:me.y+scale*aim.y};tryGoal(p,p,1);
  }
  return point;
}

// Treat the bot's own live ricochets like incoming fire. The regular
// six-tick steering cycle can otherwise commit us to a corridor too long.
function emergencyMove(g:Game,me:Tank,enemy:Tank,normal:Move):Move|null{
  const lanes=laserLanes(g,me,enemy);
  if(!lanes.length&&!g.balls.some(b=>dist(b,me)<72))return null;
  const rows=traceThreats(g,me);
  const staticEnemy=enemy.alive?enemy:undefined;
  const next=(p:Spawn,m:Move)=>driveTank(p,m,g.map,staticEnemy);
  const strike=(p:Spawn,i:number)=>rows[i].some(s=>(s.armed||s.owner!==me.id)
    &&dist(p,s.to)<42&&tankHitTime(s.from,vec(s.from,s.to),s.r,p)!==null);
  let p:Spawn=me,needs=false;
  for(let i=0;i<16;i++){
    p=next(p,normal);
    if(strike(p,i)||laserRisk(p,lanes,i)>65){needs=true;break;}
  }
  if(!needs)return null;
  let best=-Infinity,chosen:Move|null=null,switchAt=0;
  for(const initial of moves)for(const after of moves){
    p=me;let i=0,risk=0;
    for(;i<rows.length;i++){
      p=next(p,i<6?initial:after);
      if(strike(p,i))break;
      risk+=moveRisk(g,p,rows[i],me.id,i)+laserRisk(p,lanes,i)*1.6;
    }
    const score=100*i-risk*.12+(initial===normal?.2:0)+(initial.throttle===normal.throttle?.1:0)
      +(initial.turn===normal.turn?.06:0)+(initial===after?.04:0);
    if(score>best){best=score;chosen=initial;switchAt=i;}
  }
  return switchAt>0?chosen:null;
}
export class PracticeBot {
  private command:Move=moves[0];
  private next=0;
  private old:V|null=null;
  private stuck=0;
  private waypoint:V|null=null;
  private waypointAt=0;
  private escapeUntil=0;
  private waitingFire=false;
  private defensive=false;
  private nextFire=0;
  private aim:number|null=null;
  private weaponSeen:Tank['equipment']=null;
  private readonly seat:0|1;
  constructor(seat:0|1=1){this.seat=seat;}
  input(g:Game):Input{
    const me=g.tanks[this.seat],enemy=g.tanks[1-this.seat];
    if(!me.alive||g.result!==null||g.map.classic&&!flashStep(g.tick+1))return idle;
    if(this.weaponSeen!==me.equipment){
      this.weaponSeen=me.equipment;
      this.next=g.tick;this.waypoint=null;this.stuck=0;this.escapeUntil=0;
      this.nextFire=g.tick;
    }
    const remote=g.balls.find(b=>b.owner===me.id&&b.kind==='remote');
    if(remote&&enemy.alive){
      const goal=chasePoint(g.map,remote,enemy)??enemy;
      const turn=wrap(angle(remote,goal)-(remote.controlAngle??Math.atan2(remote.vy,remote.vx)));
      return {throttle:0,turn:Math.abs(turn)<.052?0:Math.sign(turn),fire:false};
    }
    if(immobilized(g,me))return idle;
    const capped=me.equipment?.kind==='homing'&&!me.equipment.ammo||!me.equipment&&!hasNormalShotSlot(g,me.id)&&!g.balls.some(b=>b.owner===me.id&&b.kind==='frag');
    const defend=enemy.alive&&capped;
    if(this.defensive!==defend){
      this.defensive=defend;this.next=g.tick;this.waypoint=null;this.stuck=0;this.escapeUntil=0;
    }
    if(g.tick>=this.next){
      this.next=g.tick+(defend?3:REPLAN);
      this.command=defend?this.retreat(g,me,enemy):this.plan(g,me,enemy);
      this.waitingFire=enemy.alive&&!defend;
    }
    const gatling=me.equipment?.kind==='gatling';
    const turnStep=g.map.classic?Math.PI/18:TURN;
    const turn=this.aim!==null&&err(me.angle,this.aim)<turnStep*.56?0:this.command.turn;
    const mayFire=(!g.map.classic||flashStep(g.tick+1))&&this.waitingFire&&(gatling||me.triggerReleased&&g.tick>=this.nextFire);
    const move={...this.command,turn};
    const evade=emergencyMove(g,me,enemy,move);
    if(evade){this.next=g.tick+1;return evade;}
    const pose=mayFire?driveTank(me,move,g.map,enemy,!!g.map.classic):me;
    const fire=mayFire&&(gatling&&me.equipment?.spun
      ?safeToLaunch(g,{...me,...pose},enemy,move,'gatling',GATLING_SPREAD)
      :fireNow(g,me,enemy,pose,move));
    if(fire&&!gatling){this.waitingFire=false;this.nextFire=g.tick+14;}
    return {...this.command,turn,fire};
  }
  private retreat(g:Game,me:Tank,enemy:Tank):Move{
    const goal=defensiveGoal(g,me,enemy),gap=dist(me,enemy),haveCover=cover(g,me,enemy);
    const bearing=dist(me,goal)>8?angle(me,goal):angle(enemy,me);
    const threats=traceThreats(g,me,enemy),lanes=laserLanes(g,me,enemy);
    const endangered=threats.some((row,i)=>i%3===0&&row.some(b=>(b.owner!==me.id||b.armed)&&dist(b.to,me)<45));
    let best=-Infinity,choice=moves[0],chosenAim:number|null=bearing;
    for(const m of moves)for(const evasive of endangered&&m.turn?[false,true]:[false]){
      const orient=m.throttle<0?bearing+Math.PI:m.throttle>0?bearing:
        err(me.angle,bearing)<=err(me.angle,bearing+Math.PI)?bearing:bearing+Math.PI;
      let p:Spawn=me,risk=0,closest=gap;
      for(let i=0;i<threats.length;i++){
        const diff=wrap(orient-p.angle);
        const turn=evasive&&i<19?m.turn:Math.abs(diff)<TURN*.56?0:i<3?m.turn:Math.sign(diff);
        const throttle=i<(evasive?19:3)?m.throttle:dist(p,goal)<8||Math.abs(diff)>.6?0:m.throttle;
        p=driveTank(p,{turn,throttle,fire:false},g.map,enemy);
        closest=Math.min(closest,dist(p,enemy));
        risk+=moveRisk(g,p,threats[i],me.id,i)+laserRisk(p,lanes,i);
      }
      const far=dist(p,enemy),hidden=cover(g,p,enemy);
      const underAim=err(enemy.angle,angle(enemy,p))<.24&&!hidden;
      const progress=dist(me,goal)-dist(p,goal);
      const score=progress*.85+(far-gap)*(gap<125?1.6:.45)-(gap-closest)*(gap<125?2.4:1.2)
        +(hidden?32:haveCover?-27:0)-(underAim&&far<165?18:0)-Math.max(0,76-far)*.6
        -err(p.angle,orient)*9-risk+(m.turn===0?.03:0);
      if(score>best){best=score;choice=m;chosenAim=evasive?null:orient;}
    }
    this.aim=chosenAim;
    return choice;
  }
  private plan(g:Game,me:Tank,enemy:Tank):Move{
    const d=dist(me,enemy), crate=me.equipment?undefined:[...g.arsenal.crates].sort((a,b)=>dist(a,me)-dist(b,me))[0];
    const aimed=enemy.alive?(me.equipment?.kind==='mine'?angle(enemy,me):firingAngle(g,me,enemy)):null;
    const prize=crate&&dist(crate,me)<Math.min(190,d*.8);
    const destination=prize?crate:enemy.alive?enemy:me;
    if(this.old&&dist(this.old,me)<1.3&&(aimed===null||err(me.angle,aimed)>.105))this.stuck++;
    else this.stuck=Math.max(0,this.stuck-1);
    this.old={x:me.x,y:me.y};
    const cell=g.map.cell, x=(Math.floor(me.x/cell)+.5)*cell,y=(Math.floor(me.y/cell)+.5)*cell;
    const center={x,y};
    if(this.stuck>=6&&g.tick>=this.escapeUntil&&enemy.alive){
      this.escapeUntil=g.tick+42;this.stuck=0;this.waypoint=null;
    }
    const escape=g.tick<this.escapeUntil&&dist(me,center)>9;
    if(this.waypoint&&dist(me,this.waypoint)<14)this.waypoint=null;
    const visible=!firstWall(me,vec(me,destination),21,g.map.walls);
    if(!this.waypoint&&!visible&&!escape){
      const next=nextMazeCell(g.map,me,destination);
      if(next){this.waypoint=firstWall(me,vec(me,next),22,g.map.walls)?center:next;this.waypointAt=g.tick;}
    }
    const goal=escape?center:this.waypoint??destination;
    const keepAim=aimed!==null&&g.tick>=this.escapeUntil&&!prize&&d<(me.equipment?.kind==='laser'?300:205);
    const desired=keepAim?aimed:angle(me,goal);
    this.aim=keepAim?aimed:null;
    const threats=traceThreats(g,me),lanes=laserLanes(g,me,enemy);
    // Near a waypoint, line up first instead of carving a tight circle around it.
    const nearGoal=dist(me,goal);
    const urgent=threats.some((row,i)=>i%3===0&&row.some(b=>(b.owner!==me.id||b.armed)&&dist(b.to,me)<44));
    if(!keepAim&&!urgent&&nearGoal>8&&nearGoal<40&&enemy.alive&&(this.waypoint!==null&&g.tick-this.waypointAt>38||escape)){
      const forward=wrap(desired-me.angle),backward=wrap(desired+Math.PI-me.angle);
      const reverse=Math.abs(backward)+.15<Math.abs(forward),diff=reverse?backward:forward;
      const turn=Math.abs(diff)<TURN*.58?0:Math.sign(diff);
      this.aim=reverse?desired+Math.PI:desired;
      return {throttle:Math.abs(diff)>.47?0:reverse?-1:1,turn,fire:false};
    }
    let best=-Infinity,selection=moves[0];
    for(const m of moves){
      let p:Spawn=me,risk=0;
      const orientation=keepAim?desired:m.throttle<0?desired+Math.PI:m.throttle>0?desired:
        err(me.angle,desired)<err(me.angle,desired+Math.PI)?desired:desired+Math.PI;
      for(let i=0;i<HORIZON;i++){
        const turn=i<REPLAN?m.turn:(err(p.angle,orientation)>TURN*.53?Math.sign(wrap(orientation-p.angle)):0);
        const throttle=i<REPLAN?m.throttle:dist(p,goal)<8||!keepAim&&err(p.angle,orientation)>.55?0:m.throttle;
        p=driveTank(p,{fire:false,turn,throttle},g.map,enemy.alive?enemy:undefined);
        risk+=moveRisk(g,p,threats[i],me.id,i)+laserRisk(p,lanes,i);
      }
      const progress=dist(me,goal)-dist(p,goal);
      const facing=err(p.angle,desired);
      const spacing=keepAim&&d<100?(d-dist(p,enemy))*1.0:0;
      const aimScore=keepAim?-facing*23:-err(p.angle,orientation)*10;
      const direction=keepAim&&d<115?.12:1;
      const score=progress*direction+aimScore-spacing-risk+(m.turn===0?.02:0)-(m.throttle===-1?.4:0);
      if(score>best){best=score;selection=m;}
    }
    return selection;
  }
}
