import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PracticeBot} from '../src/bot.ts';
import {CFG,firstWall,idle,makeMap,newGame,tick,type Game,type Input} from '../src/index.ts';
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
