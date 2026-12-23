import assert from 'node:assert/strict';
import {makeMap,newGame,tick,idle,HZ} from '../packages/core/src/index.ts';
import {flashStep} from '../packages/core/src/classic-motion.ts';
import {equip} from '../packages/core/src/weapons.ts';
import {PacketPlayer,PacketStream} from '../packages/core/src/packets.ts';

// One second of downlink payload per client, excluding round setup, WebSocket
// framing and TLS. Both encoders see the same deterministic simulation.
const map=makeMap(14,9,[],[],Array.from({length:16},(_,i)=>({
  x:(i%2?11.5:2.5)*76,y:(Math.floor(i/2)+.5)*76,angle:(i%2?Math.PI:0)+.14
})));
map.classic=true;
const rows=[];
for(const weapon of ['idle','bullet','laser','deathRay','frag']){
  const g=newGame(map);
  if(!['bullet','idle'].includes(weapon))for(const t of g.tanks)t.equipment=equip(weapon);
  const stream=new PacketStream();
  const client=new PacketPlayer(JSON.parse(JSON.stringify(stream.snapshot(g,1,0))));
  let legacy=0,bytes=0,largest=0,frames=0,events=[],balls=0,beams=0;
  for(let i=1;i<=HZ;i++){
    const fire=weapon!=='idle'&&(i<=4||weapon==='bullet'&&i%10<5||weapon==='frag'&&i===15);
    const inputs=g.tanks.map(()=>({...idle,fire}));
    tick(g,inputs);stream.record(inputs,g);events.push(...g.events);
    balls=Math.max(balls,g.balls.length);beams=Math.max(beams,g.arsenal.beams.length);
    if(i%3===0){
      const {map,...rest}=g;
      legacy+=Buffer.byteLength(JSON.stringify({v:1,type:'state',round:1,ready:0,ack:g.tanks.map(()=>i),game:{...rest,events}}));
      events=[];
    }
    if(stream.due(g,flashStep(g.tick))||i===HZ){
      const packet=stream.flush(g,1,0);
      if(packet){client.apply(packet);bytes+=packet.length;largest=Math.max(largest,packet.length);frames++;}
    }
  }
  assert.equal(client.game.tick,g.tick);
  assert.ok(bytes<legacy/10);
  rows.push({weapon,balls,beams,legacy,bytes,largest,frames});
}
console.table(rows);

// Compare 100 stable-roster map changes. Payload only, per recipient.
const {generateMaze}=await import('../packages/core/src/maze.ts');
const {encodeRoundPacket,decodeRoundPacket}=await import('../packages/core/src/round-packet.ts');
const size=value=>Buffer.byteLength(JSON.stringify(value));
const rounds=[];
for(const capacity of [2,4,8,16]){
  let walls=0,map=0,old=0,seeded=0;
  for(let i=1;i<=100;i++){
    const g=newGame(generateMaze(7300+i*167,capacity));
    const roster={v:1,type:'roster',players:g.tanks.map(t=>({nick:'玩家'+t.id,playing:true}))};
    const snapshot=new PacketStream().snapshot(g,i,0);
    const frame=encodeRoundPacket(g,i);
    assert.deepEqual(decodeRoundPacket(frame),snapshot);
    walls+=size(g.map.walls);map+=size(g.map);
    old+=size(roster)+size(snapshot);seeded+=frame.length;
  }
  rounds.push({capacity,walls:walls/100,map:map/100,old:old/100,seeded:seeded/100,room:capacity*seeded/100});
}
console.table(rounds);
