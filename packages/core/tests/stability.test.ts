import assert from 'node:assert/strict';
import {test} from 'node:test';
import {classicBodyOverlaps,flashStep,flashFrame} from '../src/classic-motion.ts';
import {TANK_SOLID} from '../src/tank-shape.ts';
import {classicWallPoints,worldPoint} from '../src/classic-geometry.ts';
import {PracticeBot} from '../src/bot.ts';
import {newGame,makeMap,tick,idle,driveTank,HZ,type Input,type Game,type Tank} from '../src/index.ts';
import {equip,laserPlan,WEAPONS} from '../src/weapons.ts';
import {generateMaze} from '../src/maze.ts';
import {ArenaPresentation} from '../../../apps/web/presentation.ts';

const move=(throttle=0,turn=0,fire=false)=>({throttle,turn,fire});
const tank=(x:number,y:number,angle=0)=>({x,y,angle});
const demo=()=>({...makeMap(10,10,[],[[5,7,2]], [tank(350,258),tank(494,534.3)]),classic:true,seed:17});
test('screenshot case: an orange tank centered on the y=7 wall is recovered without changing its facing first',()=>{
 const map=demo(),p=map.spawns[1];
 assert.ok(classicBodyOverlaps(p,map.walls));
 const escaped=driveTank(p,idle,map,undefined,true);
 assert.equal(classicBodyOverlaps(escaped,map.walls),false);
 assert.equal(escaped.angle,p.angle);
 assert.ok(Math.hypot(escaped.x-p.x,escaped.y-p.y)<24);
 const bot=new PracticeBot(),g=newGame(map,[0,0],true);
 for(let i=0;i<9;i++)tick(g,[idle,bot.input(g)]);
 assert.equal(classicBodyOverlaps(g.tanks[1],map.walls),false);
});
test('original-style turn clearance works with no throttle at a wall end or at straight wall contact',()=>{
 const map=demo(),front=classicWallPoints('bullet').reduce((x,[nx])=>Math.max(x,nx),-99);
 for(const [a,rotation] of [[tank(380-front-.08,532),1],[tank(525,532-14.83),-1]] as const){
   let p=a;
   for(let i=0;i<28;i++){
     p=driveTank(p,move(0,rotation),map,undefined,true);
     assert.equal(classicBodyOverlaps(p,map.walls),false);
   }
   assert.ok(Math.abs(p.angle-a.angle)>Math.PI/3,JSON.stringify({a,p,front,TANK_SOLID}));
 }
});
test('neither tank cuts into walls on 28 seeded mazes under continuous mixed turn and throttle',()=>{
 for(let i=0;i<28;i++){
   let rng=i+193;
   const rand=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/2**32;};
   const g=newGame(generateMaze(331+i));
   for(let j=0;j<240;j++){
     const input=()=>move(Math.floor(rand()*3)-1,Math.floor(rand()*3)-1,false);
     tick(g,[input(),input()]);
     for(const p of g.tanks)assert.equal(classicBodyOverlaps(p,g.map.walls),false,
       JSON.stringify({seed:331+i,tick:g.tick,x:p.x,y:p.y,angle:p.angle}));
   }
 }
});
test('mine fuse starts on the departure frame and pops exactly five Flash frames later',()=>{
 for(let start=0;start<=11;start++){
   const g=newGame({...makeMap(5,4,[],[],[tank(180,100),tank(230,200)]),classic:true});
   g.tick=start;g.arsenal.mines=[{x:100,y:100,owner:0,armed:true,contact:true,blastAt:null,landAt:0,landed:true,vx:0,vy:0}];
   let began=0,ended=0;
   for(let n=0;n<40&&!ended;n++){
     tick(g,[idle,idle]);
     if(g.events.some(e=>e.sound==='mineFuse'))began=flashFrame(g.tick);
     if(g.events.some(e=>e.kind==='blast'))ended=flashFrame(g.tick);
   }
   assert.equal(ended-began,5);
 }
});
test('reference simulation stays at 25 Hz while display positions advance on the 60 Hz refresh path',()=>{
 const g=newGame({...makeMap(10,8,[],[],[tank(100,100),tank(505,550)]),classic:true});
 const renderer=new ArenaPresentation();renderer.capture(g,'round:1',false);
 const logic:number[]=[],view:number[]=[];
 for(let n=1;n<=31;n++){
   renderer.advance(1000/HZ);
   tick(g,[move(1),idle]);
   if(flashStep(g.tick))renderer.capture(g,'round:1',false);
   logic.push(g.tanks[0].x);view.push(renderer.tank(g.tanks[0]).x);
 }
 assert.ok(new Set(logic).size<=15);
 assert.ok(new Set(view).size>=27,JSON.stringify(view));
 assert.ok(view.every((x,i)=>i===0||x>=view[i-1]&&x<=logic[i]));
 renderer.capture(g,'round:2',false);
 assert.equal(renderer.tank(g.tanks[0]).x,g.tanks[0].x);
});
test('solo bot lines up and actually fires its laser after taking a crate, rather than steering with normal cannon aim',()=>{
 const maze={...makeMap(7,5,[],[],[tank(183,150,Math.PI),tank(380,150,-Math.PI/2)]),classic:true,seed:71};
 const g=newGame(maze,[0,0],true);const bot=new PracticeBot();
 g.arsenal.crates=[{x:380,y:150,kind:'laser'}];
 let picked=false,shoot=false;
 for(let i=0;i<600&&g.tanks[0].alive&&g.tanks[1].alive;i++){
   tick(g,[idle,bot.input(g)]);
   picked ||=g.events.some(e=>e.kind==='pickup'&&e.player===1);
   shoot ||=g.events.some(e=>e.kind==='fire'&&e.sound==='laser'&&e.player===1);
 }
 assert.equal(picked,true);assert.equal(shoot,true);assert.equal(g.tanks[0].alive,false);
});
test('bot uses each Classic weapon when it has a legal target and fitting firing position',()=>{
 for(const kind of Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]){
   const target=kind==='mine'?tank(230,150):tank(430,150);
   const source=kind==='mine'?tank(310,150,0):tank(310,150,Math.PI/6);
   const map={...makeMap(9,6,[],[],[target,source]),classic:true};
   const g=newGame(map),bot=new PracticeBot();
   g.tanks[1].equipment=equip(kind);
   let used=false;
   for(let i=0;i<480&&g.tanks[1].alive&&!used;i++){
     tick(g,[idle,bot.input(g)]);
     used=g.events.some(e=>e.player===1&&e.kind==='fire'&&e.sound===(kind==='mine'?'cannon':kind));
   }
   assert.ok(used,'not used: '+kind);
 }
});

test('bot avoids a player’s drawn laser lane even when no projectile has been fired',()=>{
 const map={...makeMap(8,5,[],[],[tank(95,145,0),tank(285,179,-Math.PI/2)]),classic:true};
 const g=newGame(map),bot=new PracticeBot();
 g.tanks[0].equipment=equip('laser');
 let crossed=false;
 for(let i=0;i<36;i++){
   const input=bot.input(g);
   const safest=(g.tanks[1].y-145);
   tick(g,[idle,input]);
   if(laserPlan(g,g.tanks[0]).victim===1)crossed=true;
   assert.ok(safest>-100);
 }
 assert.equal(crossed,false);
});
test('bot moves away from a banked preview rather than chasing down its return segment',()=>{
 const g=newGame({...makeMap(8,5,[],[],[tank(102,130,Math.PI*1.25),tank(89,46,Math.PI/2)],76,50),classic:true});
 g.tanks[0].equipment=equip('laser');
 const bot=new PracticeBot(),initial=structuredClone(g.tanks[1]);
 assert.equal(laserPlan(g,g.tanks[0]).victim,1,'the fixture actually starts on the banked lane');
 let escaped=false,fatalFrames=0;
 for(let i=0;i<32;i++){
   tick(g,[idle,bot.input(g)]);
   const on=laserPlan(g,g.tanks[0]).victim===1;
   if(!on)escaped=true;
   else {assert.equal(escaped,false,'stepped back into the reflected lane');fatalFrames++;}
 }
 // It takes at least two 25 Hz movement samples to clear a full chassis.
 assert.ok(escaped&&fatalFrames<=12,'kept occupying a reflected laser lane: '+fatalFrames);
 assert.ok(Math.hypot(g.tanks[1].x-initial.x,g.tanks[1].y-initial.y)>10);
});

test('the live Flash v4.03 left-wall replay escapes and reaches the same final facing',()=>{
 // Numeric samples captured from the supplied SWF using Ruffle, with
 // unchanged controls and a trace-only audit hook. Numeric rounding is
 // the only tolerance for this recorded wall-turn fixture.
 const s=78.0487804878049, k=76/s;
 const ref=[
   [-98,28.0448964418102,99.6048478370225],[-90,28.0448964418102,99.6048478370225],
   [-80,28.0448964418102,99.6048478370225],[-76,28.5870688285099,100.543917957247],
   [-72,29.0624142903398,101.518520583714],[-66,29.4332820451523,102.537471365665],
   [-60,29.6956087882166,103.589606465105],[-50,29.6956087882166,103.589606465105],
   [-48,29.7334518750603,104.673290684966],[-40,29.7334518750603,104.673290684966],
   [-30,29.7334518750603,104.673290684966],
 ];
 const map={...makeMap(4,5,[[1,3,2],[2,4,1],[3,2,3]],[[0,1,2],[3,1,1],[0,2,2],[0,3,1],[2,3,1]],
   [tank(38,38),tank(190,228)],76,s),classic:true};
 let p={x:ref[0][1]*k,y:ref[0][2]*k,angle:(ref[0][0]-90)*Math.PI/180,turret:'bullet' as const};
 let maxRotationError=0,maxPositionError=0;
 for(const [a,x,y] of ref.slice(1)){
   const next=driveTank(p,move(0,1),map,undefined,true);
   p={...p,...next};
   const diff=p.angle-(a-90)*Math.PI/180;
   maxRotationError=Math.max(maxRotationError,Math.abs(Math.atan2(Math.sin(diff),Math.cos(diff)))*180/Math.PI);
   maxPositionError=Math.max(maxPositionError,Math.hypot(p.x-x*k,p.y-y*k));
   assert.equal(classicBodyOverlaps(p,map.walls),false);
 }
 assert.ok(maxRotationError<1e-7&&maxPositionError<1e-7,JSON.stringify({maxRotationError,maxPositionError}));
 assert.ok(Math.abs(p.angle-(-120*Math.PI/180))<1e-7);
});
