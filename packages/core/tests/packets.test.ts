import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flashStep} from '../src/classic-motion.ts';
import {newGame,idle,tick,makeMap,type Game,type Input} from '../src/index.ts';
import {generateMaze} from '../src/maze.ts';
import {equip,WEAPONS,type Weapon} from '../src/weapons.ts';
import {PacketPlayer,PacketStream,encodeInputPacket,decodeInputPacket,decodeStepPacket} from '../src/packets.ts';

const wire=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
test('input codec covers every legal control combination and rejects malformed frames',()=>{
  for(const throttle of [-1,0,.375,1])for(const turn of [-1,0,1])for(const fire of [false,true]){
    const frame=encodeInputPacket(0x12345678,{throttle,turn,fire});
    assert.equal(frame.length,6);
    assert.deepEqual(decodeInputPacket(frame),{type:'input',seq:0x12345678,throttle,turn,fire});
  }
  for(const bits of [12,31,32,128,255])assert.throws(()=>decodeInputPacket(Uint8Array.of(1,bits,0,0,0,1)));
  assert.throws(()=>decodeInputPacket(new Uint8Array(5)));
  assert.throws(()=>decodeStepPacket(new Uint8Array(15)));
});

function replay(g:Game,commands:(i:number)=>Input[],limit:number){
  const stream=new PacketStream();
  let client=new PacketPlayer(wire(stream.snapshot(g,7,0)));
  let events:Game['events']=[],hits=0,frames=0;
  for(let i=1;i<=limit&&g.result===null;i++){
    const inputs=commands(i);
    tick(g,inputs);stream.record(inputs,g);events.push(...g.events);
    hits+=g.events.filter(e=>e.kind==='hit').length;
    if(!stream.due(g,flashStep(g.tick))&&i!==limit)continue;
    const bytes=stream.flush(g,7,0)!;
    assert.ok(bytes.length<=15+2*g.tanks.length*6);
    const state=client.apply(bytes);frames++;
    assert.deepEqual(wire(state.game),wire({...g,events}));
    events=[];
    if(frames%37===0)client=new PacketPlayer(wire(stream.snapshot(g,7,0)));
  }
  assert.ok(frames>0);
  return hits;
}

test('binary steps reproduce every weapon, reflections, drops and scores from a JSON snapshot',()=>{
  let hits=0;
  for(const kind of ['bullet',...Object.keys(WEAPONS)]){
    const map=makeMap(9,6,[[4,0,2]],[],[{x:114,y:114,angle:0},{x:418,y:342,angle:3.1}]);
    const g=newGame({...map,classic:true,seed:51} as typeof map);
    if(kind!=='bullet')g.tanks[0].equipment=equip(kind as Weapon);
    hits+=replay(g,i=>[{...idle,fire:i<=40||i%41<6,turn:i>10&&i%13<5?1:0},idle],480);
  }
  assert.ok(hits>0);
  const g=newGame(generateMaze(98,16));
  replay(g,i=>g.tanks.map((_,n)=>({turn:(i+n)%3-1,throttle:i%3===0 ? .375 : 1,fire:(i+n)%17<6})),360);
});

test('dropped, repeated and corrupt step packets trigger recovery, votes can share a tick',()=>{
  const g=newGame(generateMaze(3)),stream=new PacketStream();
  const snapshot=wire(stream.snapshot(g,1,0));
  const client=new PacketPlayer(wire(snapshot));
  const advance=()=>{
    for(let i=0;i<3;i++){tick(g,[idle,idle]);stream.record([idle,idle],g);}
    return stream.flush(g,1,0)!;
  };
  const one=advance(),two=advance();
  assert.throws(()=>client.apply(two),/Missing step/);
  client.apply(one);assert.throws(()=>client.apply(one),/Missing step/);
  const corrupt=two.slice();corrupt[11]^=1;
  assert.throws(()=>client.apply(corrupt),/mismatch/);
  const repaired=new PacketPlayer(wire(stream.snapshot(g,1,0)));
  const vote=stream.flush(g,1,1)!;
  assert.equal(repaired.apply(vote).ready,1);
  assert.equal(stream.flush(g,1,1),null);
  assert.deepEqual(wire(repaired.apply(advance()).game),wire(g));
});

test('early packets keep moving shells continuous without extrapolating past the host',async()=>{
  const {ArenaPresentation}=await import('../../../apps/web/presentation.ts');
  const view=new ArenaPresentation(),g=newGame(generateMaze(817));
  const ball={uid:1,x:30,y:60,vx:170,vy:0,life:200,armed:true,owner:1};
  g.balls.push(ball);
  view.capture(g,'online',true);
  g.tick=3;ball.x=37;view.capture(g,'online',true);
  view.advance(20);
  const displayed=view.ball(ball).x;
  assert.ok(displayed>30&&displayed<37);
  g.tick=5;ball.x=44;view.capture(g,'online',true);
  assert.equal(view.ball(ball).x,displayed);
  view.advance(200);
  assert.equal(view.ball(ball).x,44);
});
