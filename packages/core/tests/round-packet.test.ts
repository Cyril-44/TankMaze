import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newGame,tick,idle} from '../src/index.ts';
import {generateMaze} from '../src/maze.ts';
import {PacketPlayer,PacketStream} from '../src/packets.ts';
import {encodeRoundPacket,decodeRoundPacket} from '../src/round-packet.ts';

test('seeded starts restore sparse rosters, crate timing, large scores and the first steps',()=>{
 for(let n=2;n<=16;n++)for(const seed of [0,12345,0xffffffff]){
   const g=newGame(generateMaze(seed,n));
   g.arsenal.nextCrate=41;
   for(let i=1;i<n-1;i+=2){g.tanks[i].alive=false;g.stats[i]=null;}
   g.score[n-1]=65536;g.stats[0]={kills:128,deaths:0xffffffff};
   const bytes=encodeRoundPacket(g,12)!;
   const snapshot=decodeRoundPacket(bytes);
   const stream=new PacketStream();
   assert.deepEqual(snapshot,stream.snapshot(g,12,0));
   const player=new PacketPlayer(snapshot);
   const inputs=g.tanks.map(t=>({...idle,turn:t.alive?1:0}));
   tick(g,inputs);stream.record(inputs,g);
   assert.deepEqual(player.apply(stream.flush(g,12,0)!).game,g);
   assert.equal(encodeRoundPacket(g,12),null);
 }
});
test('a normal full room needs 68 bytes and corrupted seeds require recovery',()=>{
 const frame=encodeRoundPacket(newGame(generateMaze(42,16)),9)!;
 assert.equal(frame.length,68);
 for(const i of [5,9,10,12,16,20]){
   const damaged=frame.slice();damaged[i]^=1;
   assert.throws(()=>decodeRoundPacket(damaged));
 }
 assert.throws(()=>decodeRoundPacket(frame.slice(0,-1)));
});
