import type {Game,Input} from '../../packages/core/src/index';
export type HostMessage =
  | {v:1;type:'joined';code:string;seat:0|1}
  | {v:1;type:'waiting'}
  | {v:1;type:'state';game:Game;round:number;ready:number}
  | {v:1;type:'error';reason:string};
type Lobby={type:'create'}|{type:'join';code:string};
export class RoomLink {
  private ws:WebSocket;
  private seq=0;
  constructor(action:Lobby,onMessage:(m:HostMessage)=>void,onClose:()=>void){
    const url=new URL('/ws',location.href);
    url.protocol=url.protocol==='https:'?'wss:':'ws:';
    this.ws=new WebSocket(url);
    this.ws.addEventListener('open',()=>this.send(action));
    this.ws.addEventListener('message',e=>{
      try{
        const m=JSON.parse(e.data) as HostMessage;
        if(m?.v===1&&['joined','waiting','state','error'].includes(m.type))onMessage(m);
      }catch{}
    });
    this.ws.addEventListener('close',onClose);
  }
  private send(payload:object){if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({v:1,...payload}));}
  input(inputs:Input){this.send({type:'input',seq:++this.seq,...inputs});}
  ready(){this.send({type:'ready'});}
  close(){this.ws.close();}
}

