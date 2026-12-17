import type {Game,Input,MapData} from '../../packages/core/src/index';
export type HostMessage =
  | {v:1;type:'joined';code:string;seat:0|1}
  | {v:1;type:'waiting'}
  | {v:1;type:'state';game:Game;round:number;ready:number}
  | {v:1;type:'error';reason:string};
type WireState={v:1;type:'state';game:Omit<Game,'map'>&{map?:MapData};round:number;ready:number};
type WireMessage=Exclude<HostMessage,{type:'state'}>|WireState;
type Lobby={type:'create';listed?:boolean;name?:string}|{type:'join';code:string};
export class RoomLink {
  private ws:WebSocket;
  private seq=0;
  private map:MapData|null=null;
  private round=-1;
  constructor(url:string,action:Lobby,onMessage:(m:HostMessage)=>void,onClose:()=>void){
    this.ws=new WebSocket(url);
    const timeout=setTimeout(()=>{this.ws.close();onClose();},8000);
    this.ws.addEventListener('close',()=>clearTimeout(timeout));
    this.ws.addEventListener('open',()=>this.send({...action,compact:true}));
    this.ws.addEventListener('message',e=>{
      try{
        const m=JSON.parse(e.data) as WireMessage;
        if(m?.v!==1)return;
        if(m.type==='joined'){
          if(!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(m.code)||![0,1].includes(m.seat))return;
          clearTimeout(timeout);
        }
        if(m.type==='state'){
          if(m.game.map){this.map=m.game.map;this.round=m.round;}
          if(!this.map||m.round!==this.round)return;
          onMessage({...m,game:{...m.game,map:this.map}});
        }else if(m.type==='joined'||m.type==='waiting'){
          this.map=null;this.round=-1;
          onMessage(m);
        }else if(m.type==='error')onMessage(m);
      }catch{}
    });
    this.ws.addEventListener('close',onClose);
  }
  private send(payload:object){if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({v:1,...payload}));}
  input(inputs:Input){this.send({type:'input',seq:++this.seq,...inputs});}
  ready(){this.send({type:'ready'});}
  close(){this.ws.close();}
}

