import {newGame,MAX_ROOM_PLAYERS,type Game} from './index.ts';
import {generateMaze} from './maze.ts';
import {checksum,type SnapshotPacket} from './packets.ts';

// Only used at start(), before the first tick. Bump for any generator change.
export const SEED_VERSION=1;
export const ROUND_PACKET=3;
const HEADER=20;
function fingerprint(game:Game){
  let h=checksum(game);
  const map=JSON.stringify(game.map);
  for(let i=0;i<map.length;i++)h=Math.imul(h^map.charCodeAt(i),16777619);
  return h>>>0;
}

// Type, round, seed, capacity, occupied seats, remaining crate ticks, checksum.
// Each occupied seat then carries score, kills and deaths as unsigned varints.
export function encodeRoundPacket(game:Game,round:number){
  const seed=(game.map as {seed?:number}).seed;
  if(game.tick!==0||seed===undefined||round>0xffffffff)return null;
  const data=new Uint8Array(HEADER+game.tanks.length*15),v=new DataView(data.buffer);
  data[0]=ROUND_PACKET;v.setUint32(1,round);v.setUint32(5,seed);
  data[9]=game.tanks.length;
  let occupied=0,i=HEADER;
  for(const t of game.tanks){
    if(!t.alive)continue;
    occupied|=1<<t.id;
    const stats=game.stats[t.id]!;
    for(let value of [game.score[t.id],stats.kills,stats.deaths]){
      if(!Number.isInteger(value)||value<0||value>0xffffffff)return null;
      while(value>=128){data[i++]=(value&127)|128;value>>>=7;}
      data[i++]=value;
    }
  }
  v.setUint16(10,occupied);v.setUint32(12,game.arsenal.nextCrate);v.setUint32(16,fingerprint(game));
  return data.subarray(0,i);
}

export function decodeRoundPacket(data:Uint8Array):SnapshotPacket{
  if(data.length<HEADER||data[0]!==ROUND_PACKET)throw Error('Invalid round packet');
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const round=v.getUint32(1),seed=v.getUint32(5),capacity=data[9],occupied=v.getUint16(10);
  if(capacity<2||capacity>MAX_ROOM_PLAYERS||occupied>>>capacity||data.length>HEADER+capacity*15)
    throw Error('Invalid seats');
  let i=HEADER;
  function read(){
    let value=0;
    for(let shift=0;shift<=28;shift+=7){
      const b=data[i++];
      if(b===undefined||shift===28&&b>15)throw Error('Invalid score');
      value+=(b&127)*2**shift;
      if(b<128)return value;
    }
    throw Error('Invalid score');
  }
  const game=newGame(generateMaze(seed,capacity));
  game.arsenal.nextCrate=v.getUint32(12);
  for(const t of game.tanks){
    if(!(occupied&(1<<t.id))){t.alive=false;game.stats[t.id]=null;continue;}
    game.score[t.id]=read();
    game.stats[t.id]={kills:read(),deaths:read()};
  }
  if(i!==data.length||fingerprint(game)!==v.getUint32(16))throw Error('Round mismatch');
  return {v:1,type:'snapshot',round,ready:0,game,inputs:Array(capacity).fill(0)};
}
