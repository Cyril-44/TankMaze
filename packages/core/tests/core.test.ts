import {TANK_TREADS,tankOverlaps} from '../src/tank-shape.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CFG,DT,DEMO,FixedClock,fly,movedTank,newGame,tick,idle,makeMap,wallHit,type V,type Rect,type Ball,type GameEvent,type Input} from '../src/index.ts';
const box=makeMap(3,2,[],[],[{x:45,y:45,angle:0},{x:225,y:45,angle:Math.PI}],90);
const nose=TANK_TREADS[0].x+TANK_TREADS[0].w/2;
const near=(x:number,y:number,tol=1e-3)=>assert.ok(Math.abs(x-y)<=tol,x+' vs '+y);
const ball=(x:number,y:number,vx:number,vy:number,owner=0):Ball=>({x,y,vx,vy,owner,life:100,armed:false});
const moves=(throttle:number,turn=0,fire=false):Input=>({throttle,turn,fire});
function valid(p:V,r:number,walls:Rect[]){
  for(const q of walls){const x=Math.max(q.x,Math.min(q.x+q.w,p.x)),y=Math.max(q.y,Math.min(q.y+q.h,p.y));assert.ok(Math.hypot(x-p.x,y-p.y)>=r-.002,JSON.stringify({p,q,r}));}
}
test('forward, reverse, and turn are independent of rendering',()=>{
 const g=newGame(box); tick(g,[moves(1),idle]);near(g.tanks[0].x,45+CFG.speed*DT);
 tick(g,[moves(-1),idle]);near(g.tanks[0].x,45+(CFG.speed-CFG.reverse)*DT);
 tick(g,[moves(0,1),idle]);near(g.tanks[0].angle,CFG.turn*DT);near(g.tanks[0].y,45);
});
test('tank slides along wall; also cannot pass into another tank',()=>{
 const wall={x:50,y:0,w:2,h:100};
 let p=movedTank({x:20,y:30,angle:0},{x:60,y:20},[wall]);near(p.x,50-nose);near(p.y,50);
 p=movedTank({x:20,y:30,angle:0},{x:60,y:0},[],{x:65,y:30,angle:0});near(p.x,65-TANK_TREADS[0].w);near(p.y,30);
});
test('rounded wall corner sweeps a circle without a phantom square hit',()=>{
 const r={x:50,y:50,w:10,h:10};
 assert.equal(wallHit({x:35,y:45},{x:11,y:0},5,r),null);
 const h=wallHit({x:35,y:35},{x:30,y:30},5,r)!;near(h.n.x,-Math.SQRT1_2);near(h.n.y,-Math.SQRT1_2);
});
test('fast projectile cannot cross a thin wall, preserves speed and tangential motion',()=>{
 const map={...box,walls:[{x:80,y:0,w:1,h:180}]}, b=ball(50,50,4000,600), events:GameEvent[]=[];
 fly(b,map,[],events);near(b.vx,-4000);near(b.vy,600);near(b.y,60);assert.ok(b.x<77);assert.equal(events.filter(x=>x.kind==='bounce').length,1);
});
test('simultaneous corner hit reflects both axes and does not stick',()=>{
 const b=ball(15,15,-1500,-1500),events:GameEvent[]=[];
 fly(b,box,[],events);near(b.vx,1500);near(b.vy,1500);assert.ok(b.x>3&&b.y>3);assert.equal(events.length,1);
});
test('multiple rebounds in one tick use remaining step time',()=>{
 const b=ball(135,90,51000,0),events:GameEvent[]=[];
 fly(b,box,[],events);assert.ok(events.length>=3);assert.ok(b.x>3&&b.x<267);near(Math.abs(b.vx),51000);
});
test('projectile cannot hit owner until it has bounced; after ricochet it can',()=>{
 const g=newGame(box),b=ball(45,45,-3000,0);
 const h=fly(b,box,[g.tanks[0]],[]);assert.equal(h,null);assert.equal(b.armed,true);
 assert.equal(fly(b,box,[g.tanks[0]],[]),0);
});
test('firing near a wall works; lifetime and active-shot cap apply',()=>{
 const g=newGame(box);g.tanks[0].x=nose;g.tanks[0].y=88;g.tanks[0].angle=Math.PI;
 tick(g,[moves(0,0,true),idle]);assert.ok(g.events.some(e=>e.kind==='fire'));
 for(let i=0;i<6+CFG.lastStandTicks&&g.result===null;i++)tick(g,[idle,idle]);
 assert.equal(g.result,1);
 const roam=makeMap(30,10,[],[],[{x:45,y:45,angle:0},{x:225,y:145,angle:Math.PI}]);const m=newGame(roam);
 for(let i=0;i<150;i++)tick(m,[moves(0,0,i%2===0),idle]);
 assert.equal(m.balls.length,CFG.maxShots);
 for(let i=0;i<=CFG.shotTicks;i++)tick(m,[idle,idle]);assert.equal(m.balls.length,0);
});
function playRound(score:[number,number]){const g=newGame(box,score);for(let k=0;k<130+CFG.lastStandTicks&&g.result===null;k++)tick(g,[moves(0,0,true),idle]);return g;}
test('10 consecutive rounds finish, score once, then clear all transient state',()=>{
 let score:[number,number]=[0,0];
 for(let i=1;i<=10;i++){
   const g=playRound(score);assert.equal(g.result,0);assert.deepEqual(g.score,[i,0]);assert.equal(g.balls.length,0);
   tick(g,[moves(0,0,true),idle]);assert.deepEqual(g.score,[i,0]);score=g.score;
   const fresh=newGame(box,score);assert.equal(fresh.result,null);assert.ok(fresh.tanks.every(p=>p.alive&&p.triggerReleased));
 }
});
test('same-tick mutual kill is consistently a draw',()=>{
 const g=newGame(box);g.balls=[ball(208,45,1000,0),ball(62,45,-1000,0,1)];tick(g,[idle,idle]);
 assert.equal(g.settleAt,g.tick+CFG.lastStandTicks);
 for(let i=0;i<CFG.lastStandTicks;i++)tick(g,[idle,idle]);
 assert.equal(g.result,'draw'); assert.deepEqual(g.score,[0,0]);
});
test('same tick inputs give identical state and events at 30, 60 and 120 Hz',()=>{
 function simulate(hz:number){const c=new FixedClock(),g=newGame(DEMO),all:GameEvent[]=[];for(let n=0;n<12*hz;n++)c.frame(1/hz,()=>{tick(g,[moves(1,g.tick%140<30?1:0,true),moves(1,g.tick%180<32?-1:0,true)]);all.push(...g.events);});return [g,all];}
 assert.deepEqual(simulate(30),simulate(60));assert.deepEqual(simulate(60),simulate(120));
});
test('120 seeded replays show no tank or projectile penetrating walls',()=>{
 for(let seed=1;seed<=120;seed++){
   let s=seed;const rng=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/2**32);
   const a=newGame(),b=newGame();
   for(let step=0;step<480&&a.result===null;step++){
     const cmd=()=>moves(Math.floor(rng()*3)-1,Math.floor(rng()*3)-1,rng()<.4);
     const input=[cmd(),cmd()];tick(a,input);tick(b,input);
     for(const p of a.tanks)if(p.alive)assert.equal(tankOverlaps(p,a.map.walls),false,JSON.stringify({seed,step,p}));
     if(a.tanks.every(t=>t.alive))assert.equal(tankOverlaps(a.tanks[0],[],a.tanks[1]),false,JSON.stringify({seed,step,tanks:a.tanks}));
     for(const p of a.balls)valid(p,CFG.ballRadius,a.map.walls);
   }
   assert.deepEqual(a,b);
 }
});

test('both spawn cells and all 48 tile centers connect through the demo maze',()=>{
 const z=DEMO.cell, start=DEMO.spawns[0],todo=[{x:start.x,y:start.y}],seen=new Set([start.x+','+start.y]);
 for(let i=0;i<todo.length;i++){
   const here=todo[i];
   for(const [dx,dy] of [[z,0],[-z,0],[0,z],[0,-z]]){
     const p={x:here.x+dx,y:here.y+dy},k=p.x+','+p.y;
     if(seen.has(k)||p.x<0||p.y<0||p.x>=DEMO.width||p.y>=DEMO.height)continue;
     const driven=movedTank({...here,angle:Math.atan2(dy,dx)},{x:dx,y:dy},DEMO.walls);
     if(Math.hypot(driven.x-p.x,driven.y-p.y)>1e-3)continue;
     seen.add(k);todo.push(p);
   }
 }
 assert.equal(seen.size,48);
});
test('parallel motion and retreat keep full pace; only the inward component is blocked',()=>{
 const wall={x:50,y:0,w:8,h:100},p={x:50-nose-.00001,y:30,angle:0};
 near(movedTank(p,{x:0,y:10},[wall]).y,40);
 near(movedTank(p,{x:-5,y:10},[wall]).y,40);
 near(movedTank({...p,x:p.x-3},{x:0,y:10},[wall]).y,40);
 let q=p;
 for(let i=0;i<10;i++)q=movedTank(q,{x:.05,y:2},[wall]);
 near(q.y,50);
 assert.equal(tankOverlaps(q,[wall]),false);
});
test('normal shot lifetime is exactly ten seconds before the next update drops it',()=>{
 assert.equal(CFG.shotTicks*DT,10);
 const b=ball(38,38,0,0);b.life=CFG.shotTicks;
 for(let i=0;i<CFG.shotTicks;i++)assert.equal(fly(b,box,[],[]),null);
 assert.equal(fly(b,box,[],[]),'expire');
});
test('a tank already pointed away from the shot line can dodge a shot from 48 units',()=>{
 function scenario(projectileSpeed:number,throttle:number){
   const g=newGame(box);
   Object.assign(g.tanks[0],{x:35,y:135});
   Object.assign(g.tanks[1],{x:120,y:70,angle:Math.PI/2});
   g.balls=[ball(72,70,projectileSpeed,0)];
   for(let i=0;i<18&&g.result===null;i++)tick(g,[idle,moves(throttle)]);
   return g.tanks[1].alive;
 }
 assert.equal(scenario(370,1),false,'prior faster projectile still hits');
 assert.equal(scenario(CFG.shotSpeed,1),true,'classic speed pair');
 assert.equal(scenario(CFG.shotSpeed,0),false,'standing still still gets hit');
});
test('classic values are normalized from a 25 fps timeline and a 50-unit cell',()=>{
 near(CFG.speed,152);near(CFG.reverse,95);near(CFG.shotSpeed,171);
 near(CFG.shotSpeed/CFG.speed,1.125);near(CFG.turn/Math.PI*180,250);
 near(CFG.muzzle,21.375);near(CFG.ballRadius,3.8);
});
test('classic firing needs release, has no timer, and caps at five active shots',()=>{
 const m=makeMap(30,6,[],[],[{x:38,y:38,angle:0},{x:510,y:170,angle:Math.PI}]);
 const g=newGame(m), fired:number[]=[];
 for(let i=0;i<16;i++){
   tick(g,[moves(0,0,i%2===0),idle]);
   if(g.events.some(e=>e.kind==='fire'))fired.push(g.tick);
 }
 assert.deepEqual(fired,[1,3,5,7,9]);
 assert.equal(g.balls.length,5);
 const h=newGame(m);
 for(let i=0;i<45;i++)tick(h,[moves(0,0,true),idle]);
 assert.equal(h.balls.length,1);
});
function enterLastStand(){
 const g=newGame(box,[2,3]); g.balls=[ball(208,45,1000,0)];
 tick(g,[idle,idle]);assert.deepEqual(g.tanks.map(t=>t.alive),[true,false]);assert.equal(g.result,null);
 assert.equal(g.settleAt,g.tick+180);assert.deepEqual(g.score,[2,3]);return g;
}
test('last survivor can still move and is not scored until the full three seconds elapse',()=>{
 const g=enterLastStand(),end=g.settleAt!;const x=g.tanks[0].x;
 tick(g,[moves(1),idle]);assert.ok(g.tanks[0].x>x);
 while(g.tick<end-1)tick(g,[idle,idle]);
 assert.equal(g.result,null);assert.deepEqual(g.score,[2,3]);
 tick(g,[idle,idle]);assert.equal(g.result,0);assert.deepEqual(g.score,[3,3]);
 tick(g,[idle,idle]);assert.deepEqual(g.score,[3,3]);
});
test('a projectile already in flight can kill the last survivor and make a draw',()=>{
 const g=newGame(box,[2,3]);g.balls=[ball(208,45,1000,0),ball(115,45,-171,1,1)];
 tick(g,[idle,idle]);assert.equal(g.result,null);assert.equal(g.balls.length,1);
 for(let i=0;i<CFG.lastStandTicks+30&&g.result===null;i++)tick(g,[idle,idle]);
 assert.equal(g.result,'draw');assert.deepEqual(g.score,[2,3]);
});
test('a hit on the grace deadline makes a draw and restarts the freeze countdown',()=>{
 const g=enterLastStand();const end=g.settleAt!;
 while(g.tick<end-1)tick(g,[idle,idle]);
 g.balls=[ball(68,45,-1000,0,1)];tick(g,[idle,idle]);
 assert.equal(g.tick,end);assert.equal(g.result,null);assert.equal(g.settleAt,end+CFG.lastStandTicks);
 while(g.result===null)tick(g,[idle,idle]);
 assert.equal(g.result,'draw');assert.equal(g.tick,end+CFG.lastStandTicks);assert.deepEqual(g.score,[2,3]);
});
