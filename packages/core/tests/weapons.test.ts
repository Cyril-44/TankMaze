import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CFG,HZ,idle,makeMap,newGame,tick,type Game,type Ball,type Input,stepProjectile} from '../src/index.ts';
import {WEAPONS,equip,homingAim,laserPreview,type Weapon} from '../src/weapons.ts';
import {classicHomingGuide} from '../src/maze-route.ts';
import {generateMaze} from '../src/maze.ts';
const cmd=(fire=false,turn=0,throttle=0):Input=>({fire,turn,throttle});
const room=(aligned=false)=>makeMap(9,4,[],[],[{x:45,y:45,angle:0},{x:225,y:aligned?45:145,angle:Math.PI}],76);
const takes=(kind:Weapon,aligned=false)=>{const g=newGame(room(aligned));g.tanks[0].equipment=equip(kind);return g;};
const step=(g:Game,n=1,one=idle,two=idle)=>{for(let i=0;i<n;i++)tick(g,[one,two]);};
test('classic seven pickups are deterministically generated and limited to three',()=>{
 assert.equal(Object.keys(WEAPONS).length,7);
 const a=newGame(generateMaze(81)), b=newGame(generateMaze(81));
 assert.ok(a.arsenal.nextCrate>=14*HZ&&a.arsenal.nextCrate<22*HZ);
 for(let i=0;i<50;i++){a.arsenal.nextCrate=a.tick+1;b.arsenal.nextCrate=b.tick+1;step(a,3);step(b,3);}
 assert.equal(a.arsenal.crates.length,3);assert.deepEqual(a.arsenal,b.arsenal);
 const c=a.arsenal.crates[0];Object.assign(a.tanks[0],{x:c.x,y:c.y});step(a,3);
 assert.equal(a.tanks[0].equipment?.kind,c.kind);assert.equal(a.arsenal.crates.length,2);
});
test('laser reflects and can hit its shooter after a bounce',()=>{
 const g=takes('laser');g.tanks[0].angle=Math.PI;
 step(g,1,cmd(true));
 assert.ok(g.arsenal.beams.length>=2);
 assert.equal(g.tanks[0].alive,true,'beam tip still has to travel back');
 step(g);
 assert.equal(g.tanks[0].alive,false);assert.equal(g.result,null);assert.ok(g.settleAt);
});
test('death ray charges 0.60 s, holds firing tank still, then pierces ordinary wall',()=>{
 const m=makeMap(6,4,[[2,0,3]],[],[{x:45,y:45,angle:0},{x:225,y:45,angle:Math.PI}],76);
 const g=newGame(m);g.tanks[0].equipment=equip('deathRay');
 step(g,1,cmd(true));assert.equal(g.tanks[0].equipment?.chargeAt,37);
 step(g,35,cmd(false,1,1));
 assert.equal(g.tanks[0].x,45);assert.equal(g.tanks[1].alive,true);
 step(g);assert.equal(g.tanks[1].alive,false);assert.ok(g.arsenal.beams.length);
});
test('frag projectile detonates when fire is released and pressed again',()=>{
 const g=takes('frag');
 step(g,1,cmd(true));assert.equal(g.balls[0].kind,'frag');
 step(g,4,cmd(true));assert.equal(g.balls[0].kind,'frag');
 step(g);step(g,1,cmd(true));
 assert.ok(g.events.some(e=>e.kind==='blast'));
 assert.equal(g.balls.some(b=>b.kind==='frag'),false);assert.equal(g.balls.filter(b=>b.kind==='shard').length,40);
});
test('mine slides backward, takes 0.8 s to arm, and explodes only after contact and retreat',()=>{
 const g=takes('mine');g.tanks[0].x=100;step(g,1,cmd(true));
 const m=g.arsenal.mines[0];assert.equal(g.tanks[0].equipment?.ammo,2);assert.equal(m.armed,false);
 step(g,12);assert.ok(m.x<85,'mine is kicked backward');assert.equal(m.armed,false);
 g.tanks[0].x=140;step(g,36);assert.equal(m.armed,true);
 step(g,25*HZ);assert.equal(g.arsenal.mines.length,1,'no arbitrary 24-second expiry');
 g.tanks[1].x=m.x;g.tanks[1].y=m.y;step(g);assert.equal(m.contact,true);
 step(g,20);assert.equal(m.blastAt,null,'does not start blowing up under the tank');
 g.tanks[1].x=120;step(g);assert.equal(m.blastAt,g.tick+14);
 step(g,14);assert.equal(g.arsenal.mines.length,0);assert.ok(g.events.some(e=>e.kind==='blast'));
 assert.equal(g.balls.filter(b=>b.kind==='shard').length,40);
});
test('gatling has a spin-up and fires 20 shots at approximately 3 Flash frames per shot',()=>{
 const g=takes('gatling');const fires:number[]=[];
 for(let i=0;i<202;i++){step(g,1,cmd(true));if(g.events.some(e=>e.kind==='fire'))fires.push(g.tick);if(!g.tanks[0].equipment)break;}
 assert.equal(fires.length,20);assert.equal(fires[0],27);
 assert.ok(fires.every((t,i)=>!i||t-fires[i-1]===7));
 assert.equal(g.tanks[0].equipment,null);
});
test('releasing a spinning Gatling stops the burst and cannot restart with spare rounds',()=>{
 const g=takes('gatling');step(g,39,cmd(true));assert.equal(g.tanks[0].equipment?.ammo,18);
 step(g);assert.ok(g.tanks[0].equipment?.chargeAt);
 const end=g.tanks[0].equipment!.chargeAt!;
 while(g.tick<end){step(g,1,cmd(true));assert.ok(!g.events.some(e=>e.kind==='fire'));}
 assert.equal(g.tanks[0].equipment,null);
});
test('homing initially flies straight and starts tracking after 2 seconds',()=>{
 const g=takes('homing');
 const b:Ball={x:100,y:50,vx:CFG.shotSpeed,vy:0,armed:false,kind:'homing',spawned:0,owner:0,life:CFG.shotTicks};
 g.tanks[0].alive=false;
 g.tick=119;assert.equal(homingAim(g,b),null);stepProjectile(g,b,[idle,idle],[],[]);assert.equal(b.vy,0);
 g.tick=120;assert.ok(homingAim(g,b));stepProjectile(g,b,[idle,idle],[],[]);assert.ok(b.vy>0);assert.ok(Math.hypot(b.vx,b.vy)<=CFG.shotSpeed+1e-8);

});
test('remote missile steers from its own player, whose tank stays still',()=>{
 const g=takes('remote');step(g,1,cmd(true));
 assert.equal(g.balls[0].kind,'remote');const x=g.tanks[0].x;
 step(g,1,idle,cmd(false,-1));assert.ok(Math.abs(g.balls[0].vy)<1e-8);
 step(g,1,cmd(false,1,1));
 assert.equal(g.tanks[0].x,x);assert.ok(g.balls[0].vy>0);
});


test('laser preview uses the actual reflected shot path without mutating the game',()=>{
 const g=takes('laser');g.tanks[0].angle=Math.PI;
 const before=structuredClone(g);
 const coords=(line:ReturnType<typeof laserPreview>)=>line.map(({from,to})=>({from,to}));
 const preview=coords(laserPreview(g,g.tanks[0]));
 assert.ok(preview.length>=2);
 assert.deepEqual(g,before);
 step(g,1,cmd(true));assert.ok(g.arsenal.lasers.length===1);
 step(g);const fired=coords(g.arsenal.beams);
 assert.deepEqual(fired[0],preview[0]);
 const fin=fired.at(-1)!.to;
 assert.ok(Math.hypot(fin.x-preview.at(-1)!.to.x,fin.y-preview.at(-1)!.to.y)<1e-6);
 assert.deepEqual(laserPreview(g,g.tanks[0]),[]);
});
test('active homing follows opposite openings around two maze walls',()=>{
 const m=makeMap(5,5,[[2,0,3],[3,2,2]],[],[{x:38,y:38,angle:0},{x:342,y:38,angle:Math.PI}]);
 const g=newGame(m);g.tick=2*HZ;g.tanks[0].alive=false;g.settleAt=10000;
 const b:Ball={x:38,y:40,vx:CFG.shotSpeed,vy:0,armed:false,kind:'homing',spawned:0,owner:0,life:CFG.shotTicks};
 g.balls.push(b);
 let below=false,above=false;
 for(let i=0;i<9*HZ&&g.tanks[1].alive;i++){
   step(g);
   if(b.x>2*m.cell&&b.y>3*m.cell)below=true;
   if(b.x>3*m.cell&&b.y<2*m.cell)above=true;
 }
 assert.ok(below,'missile must bypass the first wall below');
 assert.ok(above,'missile must bypass the second wall above');
 assert.equal(g.tanks[1].alive,false,'missile must reach the other tank');
});

test('death ray curves gently toward a target locked at trigger time and remains dangerous',()=>{
 const g=takes('deathRay',true);g.tanks[1].x=435;g.tanks[1].y=120;
 g.tanks[0].y=45;
 step(g,1,cmd(true));
 g.tanks[1].y=300;
 step(g,36);
 assert.equal(g.tanks[1].alive,true,'moving away from the locked path works');
 const beams=g.arsenal.beams.filter(b=>b.kind==='deathRay');
 assert.ok(beams.length>4&&beams.at(-1)!.to.y>beams[0].from.y+40);
 g.tanks[1].x=435;g.tanks[1].y=120;step(g);
 assert.equal(g.tanks[1].alive,false,'entering the drawn ray can still hit');
});
test('long straight laser reaches a moving target later, not on the trigger step',()=>{
 const g=takes('laser',true);g.tanks[1].x=435;
 step(g,1,cmd(true));assert.equal(g.tanks[1].alive,true);
 step(g,2,cmd(false,1,1));assert.equal(g.tanks[0].x,45,'laser keeps the shooter still while propagating');
 step(g,18);assert.equal(g.tanks[1].alive,false);
});

test('classic homing chooses the nearest by maze distance and may lock to its shooter',()=>{
 const g=newGame(makeMap(6,4,[],[],[{x:38,y:38,angle:0},{x:190,y:38,angle:0}]));
 assert.equal(classicHomingGuide(g.map,{x:40,y:40},g.tanks,0)?.target,0);
 assert.equal(classicHomingGuide(g.map,{x:114,y:38},g.tanks,0)?.target,1);
 const next=classicHomingGuide(g.map,{x:38,y:38},[g.tanks[1]],0);
 assert.equal(next?.target,1);
 assert.deepEqual(next?.point,{x:114,y:38},'line of sight does not skip the next grid center');
});
test('homing routes through a clear diagonal, but never cuts a closed corner',()=>{
 const a={x:38,y:38}, b={x:114,y:114,id:1,alive:true};
 const found=classicHomingGuide(makeMap(4,4,[],[],[{...a,angle:0},{...b,angle:0}]),a,[b],0);
 assert.equal(found?.distance,Math.SQRT2);
 const around=classicHomingGuide(makeMap(4,4,[[1,0,1]],[],[{...a,angle:0},{...b,angle:0}]),a,[b],0);
 assert.equal(around?.distance,2);
 assert.deepEqual(around?.point,{x:38,y:114});
});

test('Classic homing steers through opposite openings while the locked opponent moves',()=>{
 const map={...makeMap(8,7,[[2,0,3],[3,2,2]],[],[
   {x:570,y:494,angle:0},{x:342,y:40,angle:Math.PI/2}
 ],76,50),classic:true};
 const g=newGame(map);g.tick=2*HZ;
 // Already flying toward the first wall, off the centre line.
 const b:Ball={x:144,y:210,vx:CFG.shotSpeed,vy:0,armed:true,kind:'homing',
   spawned:0,owner:0,classicAge:50,life:8*HZ};
 g.balls.push(b);
 let turns=0,bounces=0;
 for(let i=0;i<5*HZ&&g.tanks[1].alive&&g.balls.includes(b);i++){
   step(g,1,idle,cmd(false,0,i<24?1:i>=90?-1:0));
   if(b.homeTarget!==undefined)assert.equal(b.homeTarget,1);
   assert.ok(Math.hypot(b.vx,b.vy)<=CFG.shotSpeed+1e-8);
   bounces+=g.events.filter(e=>e.kind==='bounce').length;
   if(turns===0&&b.x>2*map.cell&&b.y>3*map.cell)turns=1;
   if(turns===1&&b.x>3*map.cell&&b.y<2*map.cell)turns=2;
 }
 assert.equal(turns,2);
 assert.ok(bounces<=1,'a first ricochet is fine; repeatedly hitting the corner is not');
 assert.equal(g.tanks[0].alive,true);
 assert.equal(g.tanks[1].alive,false);
});

test('Classic homing no longer expires against a wall on reproducible random mazes',()=>{
 for(const seed of [1,2,5,6,11,12,14,15,16,17,19,35,51]){
   const map=generateMaze(seed),g=newGame(map);g.tick=2*HZ;
   g.tanks[0].alive=false;g.settleAt=10*HZ;
   const b:Ball={x:g.tanks[0].x,y:g.tanks[0].y,vx:CFG.shotSpeed,vy:0,
     armed:true,kind:'homing',spawned:0,owner:0,classicAge:50,life:8*HZ};
   g.balls.push(b);
   for(let i=0;i<8*HZ&&g.tanks[1].alive&&g.balls.includes(b);i++)step(g);
   assert.equal(g.tanks[1].alive,false,'seed '+seed);
 }
});
