import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CFG,HZ,driveTank,idle,makeMap,newGame,newClassicRound,stepProjectile,tick,type Ball,type Game,type Input} from '../src/index.ts';
import {classicTankHit} from '../src/classic-geometry.ts';
import {flashFrame} from '../src/classic-motion.ts';
import {crateScale,equip,laserPlan,laserPreview} from '../src/weapons.ts';
const q=(x:number,y:number,angle=0)=>({x,y,angle});
const move=(throttle=0,turn=0,fire=false)=>({throttle,turn,fire});
const scene=(a=q(76,76),b=q(465,215,Math.PI))=>({...makeMap(9,5,[],[],[a,b]),classic:true,seed:45});
const run=(g:Game,n:number,a:Input=idle,b:Input=idle)=>{for(let i=0;i<n;i++)tick(g,[a,b]);};

test('Classic moves on 25 Hz boundaries; two live tanks can cross without slowing one another',()=>{
 const g=newGame(scene(q(180,90),q(240,90,Math.PI)));
 const a=move(1),b=move(1);
 run(g,2,a,b);assert.equal(g.tanks[0].x,180);
 run(g,58,a,b);
 assert.ok(Math.abs(g.tanks[0].x-(180+CFG.speed))<1e-6);
 assert.ok(Math.abs(g.tanks[1].x-(240-CFG.speed))<1e-6);
});
test('Classic wall probes and plain bullets include the protruding original cannon geometry',()=>{
 const a={...q(100,80),turret:'bullet' as const};
 assert.equal(classicTankHit(a,q(122,80)),true);
 assert.equal(classicTankHit(a,q(126,80)),false);
 assert.equal(classicTankHit({...a,turret:'mine'},q(122,80)),false);
 const map={...scene(),walls:[{x:124,y:75,w:6,h:10}]};
 const stopped=driveTank(a,move(1),map,undefined,true);
 const short=driveTank({...a,turret:'mine'},move(1),map,undefined,true);
 assert.ok(stopped.x<short.x-2,'barrel changes the last valid movement');
});
test('Classic uses point probes and axis reflection, not a radius or angled wall normal',()=>{
 const map={...scene(),walls:[{x:85,y:80,w:45,h:8}]};
 const g=newGame(map);g.tick=3;
 const ball:Ball={x:80,y:78,vx:171,vy:0,life:600,owner:0,armed:false};
 assert.equal(stepProjectile(g,ball,[idle,idle],[],[]),null);
 assert.ok(ball.x>85&&ball.vx===171);
 const hits:Ball={...ball,x:80,y:83,classicAge:0};
 stepProjectile(g,hits,[idle,idle],[],[]);
 assert.equal(hits.vx,-171);assert.equal(hits.vy,0);
});
test('a normal shot can hit its own tank without bouncing in Classic',()=>{
 const g=newGame(scene(q(100,80),q(420,250)));g.tick=3;
 const plain:Ball={x:108,y:80,vx:171,vy:0,life:600,owner:0,armed:false};
 assert.equal(stepProjectile(g,plain,[idle,idle],g.tanks,[]),0);
});
test('Classic homing occupies the weapon slot while the tank remains able to move',()=>{
 const g=newGame(scene());g.tanks[0].equipment=equip('homing');
 run(g,3,move(0,0,true));
 assert.equal(g.tanks[0].equipment?.ammo,0);assert.equal(g.tanks[0].turret,'homingSpent');
 run(g,6,move(1));assert.ok(g.tanks[0].x>76);
 run(g,6,move(0,0,true));
 assert.equal(g.balls.filter(b=>b.owner===0).length,1);
 g.balls[0].classicAge=250;
 run(g,3);assert.equal(g.tanks[0].equipment,null);
 run(g,3,move(0,0,true));assert.ok(g.balls.some(b=>!b.kind));
});
test('the departing owner starts the mine fuse if they first stood on it after activation',()=>{
 const g=newGame(scene(q(118,112)));
 g.arsenal.mines.push({x:118,y:112,owner:0,armed:false,contact:false,blastAt:null,landAt:48,vx:0,vy:0,landed:true});
 run(g,47);assert.equal(g.arsenal.mines[0].armed,false);
 run(g,3);assert.equal(g.arsenal.mines[0].armed,true);
 assert.equal(g.arsenal.mines[0].blastAt,null);
 g.tanks[0].x=170;
 run(g,3);
 assert.notEqual(g.arsenal.mines[0].blastAt,null);
 run(g,17);
 assert.equal(g.arsenal.mines.length,0);
});
test('destroying a fragment shell owner makes their projectile detonate',()=>{
 const g=newGame(scene());g.tanks[0].equipment=equip('frag');
 run(g,3,move(0,0,true));
 assert.ok(g.balls.some(b=>b.kind==='frag'));
 g.tanks[0].alive=false;run(g,3);
 assert.equal(g.balls.filter(b=>b.kind==='shard').length,40);
 assert.ok(!g.balls.some(b=>b.kind==='frag'));
});
test('the aiming beam stops around four cells without shortening the laser shot itself',()=>{
 const g=newGame(scene());g.tanks[0].equipment=equip('laser');
 const length=(s:ReturnType<typeof laserPreview>)=>s.reduce((n,b)=>n+Math.hypot(b.from.x-b.to.x,b.from.y-b.to.y),0);
 assert.ok(Math.abs(length(laserPreview(g,g.tanks[0]))-4*g.map.cell)<1e-6);
 assert.ok(length(laserPlan(g,g.tanks[0]).segments)>8*g.map.cell);
});
test('Classic solo crates are laser-only and never spawn in a player’s tile or a cardinal neighbor',()=>{
 const g=newGame(scene(),[0,0],true);
 for(let i=0;i<16;i++){
   g.arsenal.crates=[];
   g.arsenal.nextCrate=g.tick+1;run(g,3);
   for(const c of g.arsenal.crates){
     assert.equal(c.kind,'laser');assert.ok(crateScale(c,g.tick)<1);
     assert.ok(g.tanks.every(t=>Math.abs(Math.floor(t.x/76)-Math.floor(c.x/76))+Math.abs(Math.floor(t.y/76)-Math.floor(c.y/76))>1));
   }
 }
});
test('Classic gatling waits for release after emptying; cadence is exactly three Flash frames',()=>{
 const g=newGame({...makeMap(24,5,[],[],[q(128,100),q(1600,220)]),classic:true});
 g.tanks[0].equipment=equip('gatling');
 const firing:number[]=[];
 for(let i=0;i<4*HZ;i++){
   tick(g,[move(0,0,true),idle]);
   if(g.events.some(e=>e.kind==='fire'))firing.push(flashFrame(g.tick));
 }
 assert.equal(firing.length,20);assert.ok(firing.every((f,i)=>i===0||f-firing[i-1]===3));
 assert.equal(g.tanks[0].equipment?.kind,'gatling');
 run(g,3);assert.notEqual(g.tanks[0].equipment?.chargeAt,null);
 run(g,115);assert.equal(g.tanks[0].equipment,null);
});

test('the Classic crate timer continues after a scored round instead of resetting',()=>{
 const old=newGame(scene());old.tick=910;old.arsenal.nextCrate=1015;old.score=[3,1];
 const next=newClassicRound(scene(q(80,80),q(440,210)),old);
 assert.equal(next.tick,0);assert.equal(next.arsenal.nextCrate,105);
 assert.deepEqual(next.score,[3,1]);
});
