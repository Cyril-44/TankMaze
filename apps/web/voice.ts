import type {VoiceMessage,VoiceMember} from '../../packages/core/src/voice';
import type {RoomLink} from './room';
import {microphone} from './voice-audio';
import {VoicePeer} from './voice-peer';

type Mode='mute'|'hold'|'open';
type Listener={id:string;muted:boolean;peer?:VoicePeer;failed?:boolean};
const key='tank-voice-mode-v1';
const labels={mute:'仅收听',hold:'按 V 说话',open:'常开'};
const el=(id:string)=>document.querySelector<HTMLButtonElement>('#'+id)!;
const dock=el('voice-toggle'),caption=el('voice-caption'),tip=el('voice-tip');

function roomVoice(){
  let mode:Mode='mute',held=false,deaf=false,localSpeaking=false;
  let ctx:AudioContext|undefined,link:RoomLink|null=null,me=-1,timer=0;
  let mic:ReturnType<typeof microphone>|undefined,request=0,pending=false,issue='';
  const listeners=new Map<number,Listener>();
  const network=document.querySelector<HTMLInputElement>('#voice-network')!;
  network.onchange=()=>{refresh();try{localStorage.setItem('tank-voice-network',String(network.checked));}catch{}};
  try{
    network.checked=localStorage.getItem('tank-voice-network')!=='false';
    const saved=localStorage.getItem(key);
    if(saved==='open'||saved==='hold')mode=saved;
  }catch{}
  const supported=!!globalThis.isSecureContext&&typeof RTCPeerConnection==='function'&&typeof AudioContext==='function';
  function refresh(){
    const blocked=ctx?.state==='suspended';
    const failure=Array.from(listeners.values()).some(l=>l.failed||l.peer?.status==='failed');
    const status=deaf?'全静音':blocked?'点击启用语音':issue||(
      pending?'等待授权':localSpeaking?'说话中':mic?.input.muted?'麦克风无声':labels[mode]);
    const title=deaf?'恢复房间语音（F8）':blocked?'点击启用语音':'临时关闭麦克风和收听（F8）';
    const text=status+(failure&&!deaf?' · 部分未直连':'');
    if(caption.textContent!==text){
      caption.textContent=text;dock.title=title;dock.setAttribute('aria-label',title);
      dock.setAttribute('aria-pressed',String(deaf));
      dock.dataset.state=deaf?'muted':localSpeaking?'speaking':issue||failure?'error':'idle';
    }
    const detail=!supported?'请用支持 WebRTC 的浏览器打开 HTTPS 或本机页面。':
      !network.checked?'已关闭语音直连，可在多人游戏列表中开启。':
      me>=0&&!link?'当前服务器未启用房间语音。':
      deaf?'已临时关闭收听和发言，再按 F8 恢复。':
      issue?issue+'，请检查浏览器权限和输入设备，再点击所选模式重试。':
      mode==='mute'?'仅收听，不使用麦克风。':mode==='hold'?'按住 V 说话，松开静音。':'检测到声音时自动发言。';
    if(tip.textContent!==detail)tip.textContent=detail;
  }
  function sample(){
    const now=performance.now();
    localSpeaking=mic?.update(!deaf&&(mode==='open'||mode==='hold'&&held),now)??false;
    for(const l of listeners.values())l.peer?.update(!deaf&&!l.muted,now);
    refresh();
  }
  function stopMic(){
    request++;pending=false;
    mic?.close();mic=undefined;localSpeaking=false;held=false;
    for(const l of listeners.values())l.peer?.transmit(null);
  }
  async function syncMic(){
    if(!ctx||!link||!listeners.size||mode==='mute'||deaf){stopMic();sample();return;}
    if(mic||pending||issue){sample();return;}
    const token=++request;
    pending=true;refresh();
    let stream:MediaStream|undefined;
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
      if(token!==request){stream.getTracks().forEach(t=>t.stop());return;}
      mic=microphone(ctx,stream);
      mic.input.onended=()=>{
        if(token!==request)return;
        issue='麦克风断开';stopMic();sample();
      };
      // Once both endpoints know the channel exists, all further mode
      // switches only replace the local audio track.
      link.voice({type:'voiceReady'});
      for(const l of listeners.values())l.peer?.transmit(mic.track);
    }catch(err){
      stream?.getTracks().forEach(t=>t.stop());
      if(token!==request)return;
      issue=err instanceof DOMException&&err.name==='NotAllowedError'?'麦克风未授权':'麦克风不可用';
    }finally{
      if(token===request){pending=false;sample();}
    }
  }
  function resume(){
    if(ctx?.state==='suspended')void ctx.resume().catch(()=>{});
  }
  function choose(next:Mode){
    mode=next;held=false;issue='';
    for(const id of ['mute','hold','open'])el('voice-'+id).setAttribute('aria-pressed',String(id===mode));
    resume();void syncMic();
  }
  for(const id of ['mute','hold','open'] as const)el('voice-'+id).onclick=()=>{
    try{localStorage.setItem(key,id);}catch{}
    choose(id);
  };
  choose(mode);
  function roster(members:VoiceMember[]){
    if(!ctx||!link)return;
    const self=members.find(p=>p.seat===me);
    for(const [seat,l] of listeners){
      if(self&&members.some(p=>p.seat===seat&&p.id===l.id))continue;
      l.peer?.close();listeners.delete(seat);
    }
    if(self)for(const p of members){
      if(p.seat===me)continue;
      const l:Listener=listeners.get(p.seat)??{id:p.id,muted:false};
      listeners.set(p.seat,l);
      // No STUN traffic or address exchange between two passive listeners.
      if(l.peer||l.failed||!self.ready&&!p.ready)continue;
      try{
        l.peer=new VoicePeer(ctx,me<p.seat,signal=>link?.voice({type:'voice',to:p.id,...signal}));
        l.peer.transmit(mic?.track??null);
      }catch{l.failed=true;}
    }
    const active=Array.from(listeners.values()).some(l=>l.peer);
    if(active&&!timer)timer=window.setInterval(sample,25);
    if(!active){clearInterval(timer);timer=0;}
    void syncMic();
  }
  function peerState(seat:number){
    const listener=listeners.get(seat);
    if(!listener)return 'absent';
    return listener.failed?'failed':listener.peer?.status??'idle';
  }
  function toggleAll(){
    if(!link)return;
    resume();deaf=!deaf;held=false;sample();
    void syncMic();
  }
  dock.onmousedown=e=>e.preventDefault();
  dock.onclick=()=>{if(ctx?.state==='suspended'&&!deaf)resume();else toggleAll();};
  return {
    prepare(){
      if(!supported||!network.checked)return false;
      try{ctx=new AudioContext();resume();return true;}catch{return false;}
    },
    join(room:RoomLink|null,seat:number){
      me=seat;link=ctx?room:null;
      dock.hidden=!link;refresh();
    },
    receive(m:VoiceMessage){
      if(!link)return;
      if(m.type==='voiceRoster')roster(m.members);
      else for(const l of listeners.values())if(l.id===m.from)l.peer?.signal(m);
    },
    leave(){
      clearInterval(timer);timer=0;
      stopMic();
      for(const l of listeners.values())l.peer?.close();
      listeners.clear();link=null;me=-1;issue='';deaf=false;dock.hidden=true;
      void ctx?.close().catch(()=>{});ctx=undefined;refresh();
    },
    hold(down:boolean){
      if(!link||mode!=='hold'||deaf||held===down)return;
      held=down;if(down)resume();sample();
    },
    toggleAll,
    toggle(seat:number){
      const l=listeners.get(seat);
      if(l){l.muted=!l.muted;sample();}
    },
    get enabled(){return !!link;},
    speaking(seat:number){return seat===me?localSpeaking:!!listeners.get(seat)?.peer?.speaking;},
    // Muting audio and talking do not change the underlying WebRTC link.
    connectionState(seat:number){
      if(seat===me)return 'self';
      if(!network.checked)return 'disabled';
      if(!link)return 'unavailable';
      return peerState(seat);
    },
    status(seat:number){
      const l=listeners.get(seat);
      if(seat!==me&&!l)return 'absent';
      if(l?.muted)return 'muted';
      if(deaf)return 'deaf';
      if(this.speaking(seat))return 'speaking';
      if(seat===me)return issue?'error':mode;
      return peerState(seat);
    }
  };
}
export const voice=roomVoice();
