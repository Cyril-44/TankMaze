import type {Game,Input,MapData} from '../../packages/core/src/index';
export type HostMessage =
  | {v:1;type:'joined';code:string;seat:0|1}
  | {v:1;type:'waiting'}
  | {v:1;type:'state';game:Game;round:number;ready:number}
  | {v:1;type:'error';reason:string};
type WireState={v:1;type:'state';game:Omit<Game,'map'>&{map?:MapData};round:number;ready:number};
type WireMessage=Exclude<HostMessage,{type:'state'}>|WireState;
type Lobby={type:'create'}|{type:'join';code:string};
export class RoomLink {
  private ws:WebSocket;
  private seq=0;
  private map:MapData|null=null;
  private round=-1;
  constructor(action:Lobby,onMessage:(m:HostMessage)=>void,onClose:()=>void){
    const backend=document.querySelector<HTMLMetaElement>('meta[name="tank-ws"]')?.content;
    const url=backend?new URL(backend):new URL('/ws',location.href);
    if(!backend)url.protocol=url.protocol==='https:'?'wss:':'ws:';
    this.ws=new WebSocket(url);
    this.ws.addEventListener('open',()=>this.send({...action,compact:true}));
    this.ws.addEventListener('message',e=>{
      try{
        const m=JSON.parse(e.data) as WireMessage;
        if(m?.v!==1)return;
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

