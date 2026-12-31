import {decodeRoundPacket,ROUND_PACKET,SEED_VERSION} from '../../packages/core/src/round-packet';
import {PACKET_VERSION,PacketPlayer,encodeInputPacket,type SnapshotPacket,type ResyncPacket} from '../../packages/core/src/packets';
import {validSignal,type VoiceMessage,type VoiceRequest} from '../../packages/core/src/voice';
import {cleanChat,validRadio} from '../../packages/core/src/comms';
import {MAX_ROOM_PLAYERS,type Game,type Input,type MapData} from '../../packages/core/src/index';
export type Roster=({nick:string;playing:boolean}|null)[];
export type RoomPost={v:1;seat:number}&({type:'chat';text:string}|{type:'radio';id:number});
export type HostMessage =
  | VoiceMessage
  | RoomPost
  | {v:1;type:'joined';code:string;seat:number;capacity?:number;chat?:boolean;voice?:number}
  | {v:1;type:'waiting';capacity?:number}
  | {v:1;type:'roster';players:Roster}
  | {v:1;type:'state';game:Game;round:number;ready:number}
  | {v:1;type:'error';reason:string;draft?:string};
type WireState={v:1;type:'state';game:Omit<Game,'map'>&{map?:MapData};round:number;ready:number};
type WireMessage=Exclude<HostMessage,{type:'state'}>|WireState|(Omit<SnapshotPacket,'game'>&{game:WireState['game']});
type Lobby=({type:'create';capacity:number;listed?:boolean;name?:string}|{type:'join';code:string})&{nick:string};
// Separate random identities per game endpoint. Never expose the key in
// an invitation, server probe or roster, and tolerate blocked storage.
const sessionIds=new Map<string,string>();
function deviceId(url:string){
  const key='tank-player-v1:'+url;
  let id=sessionIds.get(key);
  try{id=localStorage.getItem(key)??id;}catch{}
  if(!id||!/^[a-f0-9]{32}$/.test(id)){
    id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    try{localStorage.setItem(key,id);}catch{}
  }
  sessionIds.set(key,id);
  return id;
}
export class RoomLink {
  private ws:WebSocket;
  private seq=0;
  private player:PacketPlayer|null=null;
  private syncing=false;
  private rx=0;
  private sampleAt=performance.now();
  private rate='…';
  private repairs=0;
  private map:MapData|null=null;
  private round=-1;
  constructor(url:string,action:Lobby,onMessage:(m:HostMessage)=>void,onClose:()=>void,voice=false){
    this.ws=new WebSocket(url);
    this.ws.binaryType='arraybuffer';
    const timeout=setTimeout(()=>{this.ws.close();onClose();},8000);
    this.ws.addEventListener('close',()=>clearTimeout(timeout));
    this.ws.addEventListener('open',()=>this.send({...action,...(voice?{voice:1}:{}),device:deviceId(url),maxSeats:MAX_ROOM_PLAYERS,compact:true,packets:PACKET_VERSION,seedVersion:SEED_VERSION}));
    this.ws.addEventListener('message',e=>{
      this.rx+=e.data instanceof ArrayBuffer?e.data.byteLength:e.data.length;
      if(e.data instanceof ArrayBuffer){
        const bytes=new Uint8Array(e.data);
        if(bytes[0]===ROUND_PACKET){
          let snap:SnapshotPacket;
          try{snap=decodeRoundPacket(bytes);}
          catch{this.resync(true);return;}
          this.player=new PacketPlayer(snap);
          this.map=snap.game.map;this.round=snap.round;this.syncing=false;
          onMessage({v:1,type:'state',game:snap.game,round:snap.round,ready:0});
          return;
        }
        if(this.syncing||!this.player)return;
        let state;
        try{state=this.player.apply(bytes);}
        catch{this.resync();return;}
        onMessage(state);return;
      }
      try{
        const m=JSON.parse(e.data) as WireMessage;
        if(m?.v!==1)return;
        if(m.type==='joined'){
          if(!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(m.code)||!Number.isInteger(m.seat)||m.seat<0||m.seat>=MAX_ROOM_PLAYERS)return;
          clearTimeout(timeout);
          if(action.type==='create'&&action.capacity!==(m.capacity??2)){
            onMessage({v:1,type:'error',reason:'old_host'});return;
          }
        }
        if(m.type==='snapshot'){
          if(m.game.map){this.map=m.game.map;this.round=m.round;}
          if(!this.map||this.round!==m.round){this.resync();return;}
          const game={...m.game,map:this.map};
          try{this.player=new PacketPlayer({...m,game});}
          catch{this.syncing=false;this.resync();return;}
          this.syncing=false;
          onMessage({v:1,type:'state',game,round:m.round,ready:m.ready});
        }else if(m.type==='state'){
          this.player=null;this.syncing=false;
          if(m.game.map){this.map=m.game.map;this.round=m.round;}
          if(!this.map||m.round!==this.round)return;
          onMessage({...m,game:{...m.game,map:this.map}});
        }else if(m.type==='joined'||m.type==='waiting'){
          this.map=null;this.round=-1;this.player=null;this.syncing=false;
          onMessage(m);
        }else if(m.type==='chat'||m.type==='radio'){
          if(!Number.isInteger(m.seat)||m.seat<0||m.seat>=MAX_ROOM_PLAYERS)return;
          if(m.type==='chat'){
            const text=cleanChat(m.text);
            if(text)onMessage({...m,text});
          }else if(validRadio(m.id))onMessage(m);
        }else if(m.type==='voiceRoster'){
          if(Array.isArray(m.members)&&m.members.length<=MAX_ROOM_PLAYERS&&m.members.every(p=>p&&
            typeof p.id==='string'&&/^[a-f0-9]{16}$/.test(p.id)&&typeof p.ready==='boolean'&&
            Number.isInteger(p.seat)&&p.seat>=0&&p.seat<MAX_ROOM_PLAYERS)
            &&new Set(m.members.map(p=>p.id)).size===m.members.length
            &&new Set(m.members.map(p=>p.seat)).size===m.members.length)onMessage(m);
        }else if(m.type==='voice'){
          if(typeof m.from==='string'&&validSignal(m))onMessage(m);
        }else if(m.type==='roster'){
          if(Array.isArray(m.players)&&m.players.length<=MAX_ROOM_PLAYERS&&
            m.players.every(p=>p===null||typeof p.nick==='string'&&typeof p.playing==='boolean'))onMessage(m);
        }else if(m.type==='error')onMessage(m);
      }catch{}
    });
    this.ws.addEventListener('close',onClose);
  }
  private send(payload:object){if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({v:1,...payload}));}
  private resync(fullMap=false){
    if(this.syncing)return;
    this.syncing=true;this.repairs++;
    this.send({type:'resync',fullMap} satisfies Omit<ResyncPacket,'v'>);
  }
  diagnostics(){
    const now=performance.now(),elapsed=now-this.sampleAt;
    if(elapsed>=1000){
      this.rate=(this.rx/elapsed).toFixed(1)+' KB/s';
      this.rx=0;this.sampleAt=now;
    }
    return (this.syncing?'同步中':this.player?'Packet':'JSON')+' ↓'+this.rate+' · 校正 '+this.repairs;
  }
  input(inputs:Input){
    if(this.player&&this.ws.readyState===WebSocket.OPEN)this.ws.send(encodeInputPacket(++this.seq,inputs));
    else this.send({type:'input',seq:++this.seq,...inputs});
  }
  chat(text:string){this.send({type:'chat',text});}
  voice(m:VoiceRequest){this.send(m);}
  radio(id:number){this.send({type:'radio',id});}
  ready(){this.send({type:'ready'});}
  close(){this.ws.close();}
}

