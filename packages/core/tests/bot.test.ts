import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PracticeBot,safeToLaunch} from '../src/bot.ts';
import {CFG,firstWall,fly,idle,makeMap,newGame,tick,driveTank,type Game,type Input} from '../src/index.ts';
import {makeShot} from '../src/weapons.ts';
import {generateMaze} from '../src/maze.ts';
import {chasePoint} from '../src/maze-route.ts';

test('practice bot navigates seeded mazes and finishes rounds against an idle tank',()=>{
  let wins=0;
  for(const seed of [5,7,10,13,14,15]){
    const g=newGame(generateMaze(seed)), bot=new PracticeBot();
    for(let i=0;i<60*23&&g.result===null;i++)tick(g,[idle,bot.input(g)]);
    assert.ok(g.result===1||g.result==='draw','seed '+seed);
    if(g.result===1)wins++;
  }
  assert.ok(wins>=4,'wins '+wins);
});
test('practice bot evades a visible approaching shot without extra speed',()=>{
  const map=makeMap(7,4,[],[],[{x:60,y:140,angle:0},{x:195,y:140,angle:-Math.PI/2}]);
  const g=newGame(map),bot=new PracticeBot();
  g.balls=[{x:138,y:140,vx:CFG.shotSpeed,vy:0,owner:0,armed:false,life:600}];
  const passive=structuredClone(g);
  for(let i=0;i<50;i++){tick(g,[idle,bot.input(g)]);tick(passive,[idle,idle]);}
  assert.equal(passive.tanks[1].alive,false);
  assert.equal(g.tanks[1].alive,true);
});
test('practice bot takes a legal bank shot when direct fire is blocked',()=>{
  const map=makeMap(6,4,[[2,1,1]],[],[{x:215,y:110,angle:Math.PI},{x:95,y:110,angle:-1.05}]);
  const g=newGame(map),bot=new PracticeBot();
  assert.notEqual(firstWall(g.tanks[1],{x:120,y:0},CFG.ballRadius,map.walls),null);
  let fired=false,bounced=false;
  for(let i=0;i<140&&g.tanks[0].alive;i++){
    tick(g,[idle,fired?idle:bot.input(g)]);
    fired||=g.events.some(e=>e.kind==='fire'&&e.player===1);
    bounced||=g.events.some(e=>e.kind==='bounce');
  }
  assert.equal(fired,true);assert.equal(bounced,true);
  assert.equal(g.tanks[0].alive,false);
});
function chaseAndFire(g:Game):Input{
  const me=g.tanks[0],e=g.tanks[1],target=chasePoint(g.map,me,e,21)??e;
  const a=Math.atan2(target.y-me.y,target.x-me.x)-me.angle,t=Math.atan2(Math.sin(a),Math.cos(a));
  const line={x:e.x-me.x,y:e.y-me.y},d=Math.hypot(line.x,line.y);
  const fire=g.tick%14===0&&Math.abs(t)<.08&&d<235&&!firstWall(me,line,CFG.ballRadius,g.map.walls);
  return {throttle:Math.abs(t)<.5&&d>87?1:0,turn:Math.abs(t)>.043?Math.sign(t):0,fire};
}
test('practice bot beats a moving, aimed-fire baseline more often than it loses',()=>{
  let wins=0,losses=0,draws=0;
  for(let seed=25;seed<35;seed++){
    const g=newGame(generateMaze(seed)),bot=new PracticeBot();
    for(let i=0;i<60*25&&g.result===null;i++)tick(g,[chaseAndFire(g),bot.input(g)]);
    if(g.result===1)wins++;
    if(g.result===0)losses++;
    if(g.result==='draw')draws++;
  }
  assert.ok(wins>=6&&losses<=2,'wins '+wins+', draws '+draws+', losses '+losses);
});

function saturated(g:Game,seat:0|1=1){
  for(let i=0;i<CFG.maxShots;i++){
    g.balls.push({x:510+i*12,y:275,vx:CFG.shotSpeed,vy:0,owner:seat,armed:false,life:440});
  }
}

test('with all five normal shots live, the bot reverses instead of charging a close player',()=>{
  const map=makeMap(9,4,[],[],[{x:120,y:125,angle:Math.PI},{x:184,y:125,angle:Math.PI}]);
  const g=newGame(map),bot=new PracticeBot();
  saturated(g);
  const start=g.tanks[1].x;
  for(let i=0;i<24;i++) {
    const input=bot.input(g);
    assert.equal(input.fire,false);
    tick(g,[idle,input]);
    assert.ok(g.tanks[1].x>=start-.1);
  }
  assert.ok(g.tanks[1].x>start+26);
  assert.equal(g.balls.length,CFG.maxShots,'retreat did not remove or recharge existing shots');
});

test('an ammo-capped bot uses a corner to break line of sight while under fire',()=>{
  const map=makeMap(9,4,[[3,0,2]],[],[{x:175,y:165,angle:0},{x:264,y:170,angle:-Math.PI/2}]);
  const g=newGame(map),bot=new PracticeBot();
  saturated(g);
  const opening=g.tanks.map(t=>({...t}));
  const blocked=()=>firstWall(g.tanks[0],{x:g.tanks[1].x-g.tanks[0].x,y:g.tanks[1].y-g.tanks[0].y},CFG.ballRadius,map.walls)!==null;
  assert.equal(blocked(),false);
  let hid=false;
  for(let i=0;i<61;i++){
    tick(g,[{...idle,fire:i%24===0},bot.input(g)]);
    hid||=blocked();
  }
  assert.ok(hid,'started exposed and reached cover');
  assert.ok(g.tanks[1].alive);
  assert.ok(Math.hypot(g.tanks[1].x-opening[0].x,g.tanks[1].y-opening[0].y)>70);
});

test('once a slot opens, the bot immediately resumes firing if already lined up',()=>{
  const map=makeMap(9,4,[],[],[{x:120,y:125,angle:0},{x:215,y:125,angle:Math.PI}]);
  const g=newGame(map),bot=new PracticeBot();
  saturated(g);
  assert.equal(bot.input(g).fire,false);
  // Release capacity before the next scheduled tactical update.
  g.tick++;g.balls.pop();
  assert.equal(bot.input(g).fire,true);
});

test('a special weapon is still usable with all five normal shots in play',()=>{
  const map=makeMap(9,4,[],[],[{x:120,y:125,angle:0},{x:215,y:125,angle:Math.PI}]);
  const g=newGame(map),bot=new PracticeBot();
  saturated(g);
  g.tanks[1].equipment={kind:'deathRay',ammo:1,chargeAt:null,nextAt:0,spun:false};
  assert.equal(bot.input(g).fire,true);
});

test('with five shots live the bot dodges a close burst rather than trying to outrun it in a straight line',()=>{
  const map=makeMap(9,4,[[3,0,2]],[],[{x:185,y:171,angle:0},{x:250,y:171,angle:Math.PI}]);
  const g=newGame(map),bot=new PracticeBot();
  saturated(g);
  for(let i=0;i<38;i++)tick(g,[{...idle,fire:i%24===0},bot.input(g)]);
  assert.equal(g.tanks[1].alive,true);
  assert.ok(g.tanks[1].x>270&&Math.abs(g.tanks[1].y-171)>25);
});

test('practice bot withholds a shot that would return immediately from a nearby wall',()=>{
 const p={x:111,y:55,angle:Math.PI*2/15},q={x:183,y:75,angle:0};
 const g=newGame(makeMap(6,4,[[2,1,1]],[],[q,p])),bot=new PracticeBot(),t=g.tanks[1];
 const move={throttle:-1,turn:0,fire:false};
 const at={...t,...driveTank(t,move,g.map,g.tanks[0])};
 const b=makeShot({...g,events:[]},at);
 let hit:null|number|'expire'=null;
 for(let i=0;i<44&&hit===null;i++)hit=fly(b,g.map,[at],[]);
 assert.equal(hit,1,'a real unguarded shot ricochets into its own hull');
 assert.equal(safeToLaunch(g,at,g.tanks[0],move),false);
 let death=false;
 for(let i=0;i<60&&g.tanks[1].alive;i++){
   tick(g,[idle,bot.input(g)]);
   death||=g.events.some(e=>e.kind==='hit'&&e.owner===1&&e.player===1);
 }
 assert.equal(death,false);
});
test('practice bot also gets out of the way of its own already reflected shot',()=>{
 const q={x:50,y:210,angle:0},p={x:180,y:120,angle:Math.PI/2};
 const g=newGame(makeMap(6,4,[],[],[q,p])),bot=new PracticeBot();
 const ball={x:125,y:120,vx:CFG.shotSpeed,vy:0,owner:1,armed:true,life:150};
 g.balls=[ball];
 const unguarded=structuredClone(g);
 for(let i=0;i<35;i++){tick(g,[idle,bot.input(g)]);tick(unguarded,[idle,idle]);}
 assert.equal(unguarded.tanks[1].alive,false);
 assert.equal(g.tanks[1].alive,true);
});
