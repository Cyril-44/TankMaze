import {MAX_ROOM_PLAYERS, tick, type Game, type GameEvent, type Input} from './index.ts';

// Negotiated separately from the JSON lobby protocol. Bump when simulation
// rules or the binary layout change. All multibyte integers are big-endian.
export const PACKET_VERSION=1;
const INPUT=1, STEP=2, HEADER=15, MAX_SPAN=8;
export type InputPacket={type:'input';seq:number}&Input;
export type SnapshotPacket={v:1;type:'snapshot';round:number;ready:number;inputs:number[];game:Game};
export type ResyncPacket={v:1;type:'resync';fullMap?:boolean};
export type StepPacket={round:number;from:number;span:number;ready:number;checksum:number;changes:Uint8Array};

const speeds=[0,1,-1,.375],turns=[0,1,-1];
function encode(input:Input){
  return speeds.indexOf(input.throttle)|(turns.indexOf(input.turn)<<2)|(input.fire?16:0);
}
function decode(bits:number):Input{
  if(!Number.isInteger(bits)||bits<0||bits>31||(bits&12)===12)throw Error('Invalid controls');
  return {throttle:speeds[bits&3],turn:turns[(bits>>2)&3],fire:!!(bits&16)};
}
export function encodeInputPacket(seq:number,input:Input){
  const bytes=new Uint8Array(6);
  bytes[0]=INPUT;bytes[1]=encode(input);
  new DataView(bytes.buffer).setUint32(2,seq);
  return bytes;
}
export function decodeInputPacket(bytes:Uint8Array):InputPacket{
  if(bytes.length!==6||bytes[0]!==INPUT)throw Error('Invalid input packet');
  return {type:'input',seq:new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(2),...decode(bytes[1])};
}

// Detect drift without serializing the world. Round only the checksum inputs
// to tolerate last-bit differences in browser trigonometric functions.
export function checksum(g:Game){
  let h=0x811c9dc5;
  const add=(n:number)=>{h=Math.imul(h^n,16777619);};
  const pos=(p:{x:number;y:number})=>{add(Math.round(p.x*1024));add(Math.round(p.y*1024));};
  const kind=(s?:string)=>{add(s?.length??0);add(s?.charCodeAt(0)??0);};
  add(g.tick);add(g.settleAt??-1);add(g.result==='draw'?-2:g.result??-1);
  for(const t of g.tanks){
    pos(t);add(Math.round(t.angle*65536));add(+t.alive);add(+t.triggerReleased);
    add(g.score[t.id]);const stats=g.stats[t.id];
    add(stats?.kills??-1);add(stats?.deaths??-1);
    const w=t.equipment;kind(w?.kind);
    if(w){add(w.ammo);add(w.chargeAt??-1);add(w.nextAt);add(w.burstAt??-1);add(+w.spun);}
  }
  const a=g.arsenal;
  add(a.rng);add(a.nextCrate);add(a.serial);add(g.balls.length);
  for(const b of g.balls){
    add(b.uid??0);pos(b);add(Math.round(b.vx*1024));add(Math.round(b.vy*1024));
    add(b.owner);add(b.life);kind(b.kind);add(b.homeTarget??-1);
  }
  for(const c of a.crates){pos(c);kind(c.kind);}
  for(const m of a.mines){pos(m);add(m.owner);add(m.blastAt??-1);add(+m.armed);}
  for(const l of a.lasers){pos(l.tip);add(l.owner);add(Math.round(l.left*1024));}
  add(a.beams.length);
  for(const b of a.beams){pos(b.to);add(b.until);}
  return h>>>0;
}

export function decodeStepPacket(bytes:Uint8Array):StepPacket{
  if(bytes.length<HEADER||bytes[0]!==STEP||(bytes.length-HEADER)%2)throw Error('Invalid step packet');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const span=bytes[9],ready=bytes[10];
  if(span>MAX_SPAN||ready>MAX_ROOM_PLAYERS||bytes.length>HEADER+2*span*MAX_ROOM_PLAYERS)throw Error('Invalid span');
  return {round:v.getUint32(1),from:v.getUint32(5),span,ready,checksum:v.getUint32(11),changes:bytes.subarray(HEADER)};
}

// One writer per room, shared by all negotiated clients. Record the actual
// controls used by the host, including releases due to the input timeout.
export class PacketStream {
  private from=0;
  private inputs:number[]=[];
  private changes:number[]=[];
  private events:GameEvent[]=[];
  private ready=0;
  record(inputs:readonly Input[],game:Game){
    const offset=game.tick-this.from-1;
    for(let i=0;i<inputs.length;i++){
      const bits=encode(inputs[i]);
      if(bits===this.inputs[i])continue;
      this.inputs[i]=bits;
      this.changes.push(offset*16+i,bits);
    }
    this.events.push(...game.events);
  }
  due(game:Game,frame:boolean){
    const a=game.arsenal;
    const active=this.changes.length||this.inputs.some(Boolean)||game.balls.length||a.lasers.length||a.beams.length||a.mines.length;
    return !!(this.events.length||game.tick-this.from>=6||frame&&active);
  }
  private reset(game:Game,ready:number){
    this.from=game.tick;this.ready=ready;this.changes=[];this.events=[];
  }
  snapshot(game:Game,round:number,ready:number):SnapshotPacket{
    if(!this.inputs.length)this.inputs=game.tanks.map(()=>0);
    const packet:SnapshotPacket={v:1,type:'snapshot',round,ready,inputs:this.inputs.slice(),game:{...game,events:this.events}};
    this.reset(game,ready);
    return packet;
  }
  flush(game:Game,round:number,ready:number){
    const span=game.tick-this.from;
    if(!span&&this.ready===ready)return null;
    if(span<0||span>MAX_SPAN)throw Error('Invalid server tick span');
    const bytes=new Uint8Array(HEADER+this.changes.length),v=new DataView(bytes.buffer);
    bytes[0]=STEP;v.setUint32(1,round);v.setUint32(5,this.from);
    bytes[9]=span;bytes[10]=ready;v.setUint32(11,checksum(game));
    bytes.set(this.changes,HEADER);
    this.reset(game,ready);
    return bytes;
  }
}

// The client consumes only confirmed simulation steps. No hit, score or
// position packet is ever accepted from a player.
export class PacketPlayer {
  readonly round:number;
  readonly game:Game;
  private inputs:Input[];
  constructor(snapshot:SnapshotPacket){
    const {round,game,inputs}=snapshot;
    if(!game.map||inputs.length!==game.tanks.length||inputs.length>MAX_ROOM_PLAYERS)throw Error('Invalid snapshot');
    this.round=round;this.game=game;this.inputs=inputs.map(decode);
  }
  apply(bytes:Uint8Array){
    const p=decodeStepPacket(bytes),g=this.game;
    if(p.round!==this.round||p.from!==g.tick)throw Error('Missing step');
    const events:GameEvent[]=[];
    let cursor=0;
    for(let i=0;i<p.span;i++){
      while(cursor<p.changes.length&&p.changes[cursor]>>4===i){
        const seat=p.changes[cursor++]&15;
        if(seat>=this.inputs.length)throw Error('Invalid seat');
        this.inputs[seat]=decode(p.changes[cursor++]);
      }
      tick(g,this.inputs);
      events.push(...g.events);
    }
    if(cursor!==p.changes.length||g.tick!==p.from+p.span||checksum(g)!==p.checksum)throw Error('Replay mismatch');
    g.events=events;
    return {v:1 as const,type:'state' as const,round:this.round,ready:p.ready,game:g};
  }
}
