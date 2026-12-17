import {cleanChat,validRadio} from '../../packages/core/src/comms';
import {MAX_ROOM_PLAYERS,type Game,type Input,type MapData} from '../../packages/core/src/index';
export type Roster=({nick:string;playing:boolean}|null)[];
export type RoomPost={v:1;seat:number}&({type:'chat';text:string}|{type:'radio';id:number});
export type HostMessage =
  | RoomPost
  | {v:1;type:'joined';code:string;seat:number;capacity?:number;chat?:boolean}
  | {v:1;type:'waiting';capacity?:number}
  | {v:1;type:'roster';players:Roster}
  | {v:1;type:'state';game:Game;round:number;ready:number}
  | {v:1;type:'error';reason:string;draft?:string};
type WireState={v:1;type:'state';game:Omit<Game,'map'>&{map?:MapData};round:number;ready:number};
type WireMessage=Exclude<HostMessage,{type:'state'}>|WireState;
type Lobby=({type:'create';capacity:number;listed?:boolean;name?:string}|{type:'join';code:string})&{nick:string};
export class RoomLink {
  private ws:WebSocket;
  private seq=0;
  private map:MapData|null=null;
  private round=-1;
  constructor(url:string,action:Lobby,onMessage:(m:HostMessage)=>void,onClose:()=>void){
    this.ws=new WebSocket(url);
    const timeout=setTimeout(()=>{this.ws.close();onClose();},8000);
    this.ws.addEventListener('close',()=>clearTimeout(timeout));
    this.ws.addEventListener('open',()=>this.send({...action,maxSeats:MAX_ROOM_PLAYERS,compact:true}));
    this.ws.addEventListener('message',e=>{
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
        if(m.type==='state'){
          if(m.game.map){this.map=m.game.map;this.round=m.round;}
          if(!this.map||m.round!==this.round)return;
          onMessage({...m,game:{...m.game,map:this.map}});
        }else if(m.type==='joined'||m.type==='waiting'){
          this.map=null;this.round=-1;
          onMessage(m);
        }else if(m.type==='chat'||m.type==='radio'){
          if(!Number.isInteger(m.seat)||m.seat<0||m.seat>=MAX_ROOM_PLAYERS)return;
          if(m.type==='chat'){
            const text=cleanChat(m.text);
            if(text)onMessage({...m,text});
          }else if(validRadio(m.id))onMessage(m);
        }else if(m.type==='roster'){
          if(Array.isArray(m.players)&&m.players.length<=MAX_ROOM_PLAYERS&&
            m.players.every(p=>p===null||typeof p.nick==='string'&&typeof p.playing==='boolean'))onMessage(m);
        }else if(m.type==='error')onMessage(m);
      }catch{}
    });
    this.ws.addEventListener('close',onClose);
  }
  private send(payload:object){if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({v:1,...payload}));}
  input(inputs:Input){this.send({type:'input',seq:++this.seq,...inputs});}
  chat(text:string){this.send({type:'chat',text});}
  radio(id:number){this.send({type:'radio',id});}
  ready(){this.send({type:'ready'});}
  close(){this.ws.close();}
}

