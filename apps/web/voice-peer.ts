import {validSignal,type Signal} from '../../packages/core/src/voice';
import {playback} from './voice-audio';

// A single audio transceiver survives key presses, mode changes and new rounds.
// The lower seat always offers, so simultaneous joins never cause offer glare.
export class VoicePeer {
  private pc:RTCPeerConnection;
  private work=Promise.resolve();
  private sender?:RTCRtpSender;
  private track:MediaStreamTrack|null=null;
  private audio?:ReturnType<typeof playback>;
  private deadline=performance.now()+16000;
  private described=false;
  private closed=false;
  speaking=false;
  constructor(ctx:AudioContext,private offerer:boolean,private send:(packet:Signal)=>void){
    const pc=this.pc=new RTCPeerConnection({
      iceServers:[{urls:['stun:stun.miwifi.com:3478','stun:stun.chat.bilibili.com:3478']}]
    });
    pc.onicecandidate=({candidate})=>{
      if(!candidate||this.closed)return;
      const packet={kind:'ice',data:candidate.candidate} as const;
      if(validSignal(packet))send(packet);
    };
    pc.ontrack=({track})=>{
      if(this.closed||track.kind!=='audio'||this.audio){track.stop();return;}
      try{this.audio=playback(ctx,track);}catch{this.close();}
    };
    if(offerer)this.enqueue(async()=>{
      this.sender=pc.addTransceiver('audio',{direction:'sendrecv'}).sender;
      await this.describe('offer');
    });
  }
  private enqueue(task:()=>Promise<void>){
    this.work=this.work.then(()=>this.closed?undefined:task()).catch(()=>this.close());
  }
  private async describe(kind:'offer'|'answer'){
    const pc=this.pc;
    await this.sender!.replaceTrack(this.track);
    const description=kind==='offer'?await pc.createOffer():await pc.createAnswer();
    await pc.setLocalDescription(description);
    if(!this.closed)this.send({kind,data:description.sdp!});
  }
  signal({kind,data}:Signal){
    const pc=this.pc;
    if(kind==='ice'){
      // WebSocket delivers each description before its trickled candidates.
      if(this.described)this.enqueue(()=>pc.addIceCandidate({candidate:data,sdpMLineIndex:0}));
      return;
    }
    if(this.described||this.offerer!==(kind==='answer'))return;
    this.described=true;
    this.enqueue(async()=>{
      await pc.setRemoteDescription({type:kind,sdp:data});
      if(kind==='offer'){
        const audio=pc.getTransceivers()[0];
        audio.direction='sendrecv';this.sender=audio.sender;
        await this.describe('answer');
      }
    });
  }
  transmit(track:MediaStreamTrack|null){
    if(this.track===track)return;
    this.track=track;
    if(this.sender)this.enqueue(()=>this.sender!.replaceTrack(track));
  }
  update(listen:boolean,now:number){
    const state=this.pc.connectionState;
    if(state==='connected')this.deadline=now+16000;
    else if(state==='failed'||now>this.deadline)this.close();
    this.speaking=this.audio?.update(listen&&state==='connected',now)??false;
  }
  get status(){
    const {connectionState:state,iceConnectionState:ice}=this.pc;
    if(this.closed||state==='failed'||state==='closed'||ice==='failed'||ice==='closed')return 'failed';
    if(state==='disconnected'||ice==='disconnected')return 'disconnected';
    return state==='connected'?'connected':'connecting';
  }
  close(){
    if(this.closed)return;
    this.closed=true;this.speaking=false;
    this.pc.close();this.audio?.close();this.audio=undefined;
  }
}
