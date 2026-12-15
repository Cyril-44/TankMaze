import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CFG,HZ,idle,makeMap,newGame,tick,type Game,type Ball,type Input} from '../src/index.ts';
import {WEAPONS,equip,steer,laserPreview,type Weapon} from '../src/weapons.ts';
import {generateMaze} from '../src/maze.ts';
const cmd=(fire=false,turn=0,throttle=0):Input=>({fire,turn,throttle});
const room=(aligned=false)=>makeMap(9,4,[],[],[{x:45,y:45,angle:0},{x:225,y:aligned?45:145,angle:Math.PI}],76);
const takes=(kind:Weapon,aligned=false)=>{const g=newGame(room(aligned));g.tanks[0].equipment=equip(kind);return g;};
const step=(g:Game,n=1,one=idle,two=idle)=>{for(let i=0;i<n;i++)tick(g,[one,two]);};
test('classic seven pickups are deterministically generated and limited to three',()=>{
 assert.equal(Object.keys(WEAPONS).length,7);
 const a=newGame(generateMaze(81)), b=newGame(generateMaze(81));
 assert.ok(a.arsenal.nextCrate>=14*HZ&&a.arsenal.nextCrate<22*HZ);
 for(let i=0;i<5;i++){a.arsenal.nextCrate=a.tick+1;b.arsenal.nextCrate=b.tick+1;step(a);step(b);}
 assert.equal(a.arsenal.crates.length,3);assert.deepEqual(a.arsenal,b.arsenal);
 const c=a.arsenal.crates[0];Object.assign(a.tanks[0],{x:c.x,y:c.y});step(a);
 assert.equal(a.tanks[0].equipment?.kind,c.kind);assert.equal(a.arsenal.crates.length,2);
});
test('laser reflects and can hit its shooter after a bounce',()=>{
 const g=takes('laser');g.tanks[0].angle=Math.PI;
 step(g,1,cmd(true));
 assert.ok(g.arsenal.beams.length>=2);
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
 assert.equal(g.balls.some(b=>b.kind==='frag'),false);assert.ok(g.balls.some(b=>b.kind==='shard'));
});
test('mine waits for placement clearance, contact and retreat, then explodes',()=>{
 const g=takes('mine');step(g,1,cmd(true));
 let m=g.arsenal.mines[0];assert.equal(g.tanks[0].equipment?.ammo,2);assert.equal(m.armed,false);
 g.tanks[0].x=100;step(g);assert.equal(m.armed,true);
 g.tanks[1].x=45;g.tanks[1].y=45;step(g);assert.equal(m.contact,true);
 g.tanks[1].x=120;step(g);assert.equal(m.blastAt,g.tick+14);
 step(g,14);assert.equal(g.arsenal.mines.length,0);assert.ok(g.events.some(e=>e.kind==='blast'));
});
test('gatling needs warmup then spends exactly twenty rounds while held',()=>{
 const g=takes('gatling');let fires=0;
 for(let i=0;i<130;i++){step(g,1,cmd(true));fires+=g.events.filter(e=>e.kind==='fire').length;if(i===14)assert.equal(fires,0);}
 assert.equal(fires,20);assert.equal(g.tanks[0].equipment,null);
});
test('homing initially flies straight and starts tracking after 2 seconds',()=>{
 const g=takes('homing');
 const b:Ball={x:100,y:50,vx:CFG.shotSpeed,vy:0,armed:false,kind:'homing',spawned:0,owner:0,life:CFG.shotTicks};
 g.tick=119;steer(g,b,[idle,idle]);assert.equal(b.vy,0);
 g.tick=120;steer(g,b,[idle,idle]);assert.ok(b.vy>0);assert.ok(Math.abs(Math.hypot(b.vx,b.vy)-CFG.shotSpeed)<1e-8);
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
 step(g,1,cmd(true));assert.deepEqual(coords(g.arsenal.beams),preview);
 assert.deepEqual(laserPreview(g,g.tanks[0]),[]);
});
test('active homing follows opposite openings around two maze walls',()=>{
 const m=makeMap(5,5,[[2,0,3],[3,2,3]],[],[{x:38,y:38,angle:0},{x:342,y:38,angle:Math.PI}]);
 const g=newGame(m);g.tick=2*HZ;
 const b:Ball={x:100,y:45,vx:CFG.shotSpeed,vy:0,armed:false,kind:'homing',spawned:0,owner:0,life:CFG.shotTicks};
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
