import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CFG,FFA_TICKS,MAX_ROOM_PLAYERS,idle,newGame,newClassicRound,tick} from '../src/index.ts';
import {generateMaze} from '../src/maze.ts';

test('every room size gets distinct connected spawns and score slots',()=>{
  for(let capacity=3;capacity<=MAX_ROOM_PLAYERS;capacity++)for(let seed=0;seed<24;seed++){
    const map=generateMaze(seed,capacity),g=newGame(map);
    const cells=g.tanks.map(t=>Math.floor(t.x/map.cell)+Math.floor(t.y/map.cell)*map.width/map.cell);
    assert.equal(new Set(cells).size,capacity);
    assert.ok(cells.every(c=>map.playableCells!.includes(c)));
    assert.deepEqual(g.score,Array(capacity).fill(0));
  }
});

test('eliminations leave the match live until only one tank remains, including high seats',()=>{
  const g=newGame(generateMaze(148,16));
  const hit=(i:number)=>{
    const t=g.tanks[i];
    g.balls.push({x:t.x,y:t.y,vx:0,vy:0,owner:15,armed:true,life:100});
  };
  const advance=(n:number)=>{for(let i=0;i<n;i++)tick(g,[]);};
  for(let i=0;i<14;i++)hit(i);
  advance(CFG.lastStandTicks+4);
  assert.equal(g.tanks.filter(t=>t.alive).length,2);
  assert.equal(g.settleAt,null);assert.equal(g.result,null);
  const {angle}=g.tanks[15];
  const inputs=Array(16).fill(idle);inputs[15]={...idle,turn:1,fire:true};
  for(let i=0;i<3;i++)tick(g,inputs);
  assert.notEqual(g.tanks[15].angle,angle);
  assert.ok(g.balls.some(b=>b.owner===15));
  g.balls=[];hit(14);advance(4);
  assert.ok(g.settleAt);assert.equal(g.score[15],0);
  advance(CFG.lastStandTicks+5);
  assert.deepEqual(g.stats[15],{kills:15,deaths:0});
  assert.equal(g.result,15);assert.equal(g.score[15],1);
  assert.equal(g.score.reduce((a,b)=>a+b,0),1);
});

test('FFA timeout and simultaneous knockout are draws, duels have no timeout',()=>{
  for(const count of [2,3,16]){
    const g=newGame(generateMaze(32,count));g.tick=FFA_TICKS-1;
    tick(g,[]);assert.equal(g.result,count===2?null:'draw');
    assert.ok(g.score.every(n=>n===0));
  }
  const g=newGame(generateMaze(6,8));g.tanks.forEach(t=>t.alive=false);
  for(let i=0;i<CFG.lastStandTicks+2;i++)tick(g,[]);
  assert.equal(g.result,'draw');assert.ok(g.score.every(n=>n===0));
});

test('one death per tank, suicides, posthumous kills and no credit for vacated seats',()=>{
  const map={...generateMaze(22,6),classic:false};
  const g=newGame(map);
  function hit(victim:number,owner:number){
    const t=g.tanks[victim];
    g.balls.push({x:t.x,y:t.y,vx:0,vy:0,armed:true,life:3,owner});
  }
  hit(0,0);hit(0,1);hit(2,3);hit(2,4);
  tick(g,[]);
  assert.deepEqual(g.stats[0],{kills:0,deaths:1});
  assert.equal(g.stats[1]!.kills,0);
  assert.deepEqual(g.stats[2],{kills:0,deaths:1});
  assert.equal(g.stats[3]!.kills,1);assert.equal(g.stats[4]!.kills,0);
  g.stats[5]=null;g.tanks[5].alive=false;
  hit(1,0);hit(4,5);tick(g,[]);
  assert.deepEqual(g.stats[0],{kills:1,deaths:1});
  assert.equal(g.stats[5],null);assert.equal(g.stats[4]!.deaths,1);
  const next=newClassicRound(map,g);
  assert.deepEqual(next.stats[0],{kills:1,deaths:1});
  assert.notEqual(next.stats[0],g.stats[0]);
});
