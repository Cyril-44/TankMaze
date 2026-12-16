import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CFG,fly,makeMap,newGame,type Ball} from '../src/index.ts';
import {tankHitTime,tankOverlaps,turnTank,movedTank,TANK_SOLID,TANK_TREADS} from '../src/tank-shape.ts';
const pose={x:100,y:100,angle:0};
const range={x:50,y:0,w:2,h:200};
const nose=TANK_TREADS[0].x+TANK_TREADS[0].w/2;
test('shot through the visible barrel and shot outside tread both miss even after rotation',()=>{
 for(const angle of [0,.27,Math.PI/2,Math.PI]){
   const t={...pose,angle};
   const point=(x:number,y:number)=>({x:t.x+Math.cos(angle)*x-Math.sin(angle)*y,y:t.y+Math.sin(angle)*x+Math.cos(angle)*y});
   const path=(x:number,y:number,dx:number,dy:number)=>{
     const a=point(x,y),b=point(x+dx,y+dy);
     return tankHitTime(a,{x:b.x-a.x,y:b.y-a.y},CFG.ballRadius,t);
   };
   assert.equal(path(21,-30,0,60),null,'decorative barrel is excluded');
   assert.equal(path(-40,18,80,0),null,'air alongside tread');
   assert.notEqual(path(-40,15,80,0),null,'shot radius grazes tread');
   assert.notEqual(path(-18,-30,0,60),null,'outer rear tread corner counts');
 }
});
test('projectile uses the new silhouette in the live simulation',()=>{
 const map=makeMap(4,4,[],[],[pose,{x:200,y:200,angle:0}]);
 const g=newGame(map);
 const shot=(x:number,y:number,vx:number,vy:number):Ball=>({x,y,vx,vy,armed:true,life:100,owner:1});
 assert.equal(fly(shot(121,70,0,3600),map,g.tanks,[]),null);
 assert.equal(fly(shot(82,70,0,3600),map,g.tanks,[]),0);
});
test('only the solid hull stops at a wall and rotation cannot swing a tread through it',()=>{
 const a={x:50-nose-1,y:80,angle:0};
 assert.equal(tankOverlaps(a,[range]),false,'barrel alone overlaps the wall');
 const b=movedTank(a,{x:8,y:0},[range]);
 assert.ok(Math.abs(b.x-(50-nose))<1e-3);
 const angle=turnTank(b,Math.PI/3,[range]);
 assert.ok(angle>=0&&angle<.01);
 assert.equal(tankOverlaps({...b,angle},[range]),false);
 const c=movedTank(b,{x:-8,y:0},[range]);
 assert.ok(turnTank(c,Math.PI/3,[range])>.9);
});
test('two opposing barrels can cross before their treads stop the chassis',()=>{
 const a={x:100,y:80,angle:0},b={x:131,y:80,angle:Math.PI};
 assert.equal(tankOverlaps(a,[],b),false);
 const p=movedTank(a,{x:20,y:0},[],b);
 assert.ok(Math.abs(p.x-(b.x-2*nose))<1e-3);
 assert.equal(tankOverlaps(p,[],b),false);
});

test('a square wall nose cannot enter between tracks, and the square gap is also a hit area',()=>{
 const tip={x:114,y:98,w:7,h:4};
 assert.equal(TANK_SOLID.length,1);
 assert.equal(tankOverlaps(pose,[tip]),true,'gap ahead of central hull is filled');
 assert.equal(tankHitTime({x:114,y:100},{x:0,y:0},0,pose),0);
 assert.equal(tankHitTime({x:120,y:100},{x:0,y:0},0,pose),null,'cannon is still excluded');
 const drive=movedTank({...pose,x:90},{x:15,y:0},[tip]);
 assert.ok(Math.abs(drive.x-(tip.x-nose))<1e-3);
 const back=movedTank(drive,{x:-8,y:0},[tip]);
 assert.ok(back.x<drive.x-7.9);
});
