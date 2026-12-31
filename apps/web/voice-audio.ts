// Short attack, lower release threshold and a hangover for gaps between syllables.
export class SpeechDetector {
  private until=0;
  sample(wave:Float32Array,now:number){
    let power=0;
    for(const x of wave)power+=x*x;
    const threshold=now<this.until ? .008 : .018;
    if(power>wave.length*threshold*threshold)this.until=now+260;
    return now<this.until;
  }
  reset(){this.until=0;}
}

function meter(ctx:AudioContext,source:AudioNode){
  const analyser=ctx.createAnalyser(),detector=new SpeechDetector();
  analyser.fftSize=2048;
  const wave=new Float32Array(analyser.fftSize);
  source.connect(analyser);
  return (enabled:boolean,now:number)=>{
    if(!enabled){detector.reset();return false;}
    analyser.getFloatTimeDomainData(wave);
    return detector.sample(wave,now);
  };
}

export function microphone(ctx:AudioContext,stream:MediaStream){
  const input=stream.getAudioTracks()[0],source=ctx.createMediaStreamSource(stream);
  const permission=ctx.createGain(),delay=ctx.createDelay(.1),output=ctx.createMediaStreamDestination();
  permission.gain.value=0;
  // Do not monitor the microphone locally. Detect before the delay so the
  // gate opens in time for the first syllable, but never buffer pre-PTT audio.
  delay.delayTime.value=.055;
  source.connect(permission).connect(delay).connect(output);
  const detect=meter(ctx,permission);
  const track=output.stream.getAudioTracks()[0];
  track.enabled=false;
  return {
    track,input,
    update(allowed:boolean,now:number){
      allowed=allowed&&!input.muted&&input.readyState==='live'&&ctx.state==='running';
      permission.gain.value=allowed?1:0;
      const active=detect(allowed,now);
      if(track.enabled!==active)track.enabled=active;
      return active;
    },
    close(){
      input.onended=null;
      track.stop();input.stop();source.disconnect();permission.disconnect();delay.disconnect();
    }
  };
}

export function playback(ctx:AudioContext,track:MediaStreamTrack){
  const stream=new MediaStream([track]);
  // Chromium may not pull remote audio until it is attached to a media element.
  // Only the Web Audio gain node plays out, so mute controls cannot be bypassed.
  const sink=new Audio();
  sink.muted=true;sink.srcObject=stream;
  void sink.play().catch(()=>{});
  const source=ctx.createMediaStreamSource(stream),gain=ctx.createGain();
  gain.gain.value=0;
  source.connect(gain).connect(ctx.destination);
  const detect=meter(ctx,gain);
  return {
    update(listen:boolean,now:number){
      gain.gain.value=listen?1:0;
      return detect(listen&&!track.muted&&track.readyState==='live'&&ctx.state==='running',now);
    },
    close(){
      source.disconnect();gain.disconnect();sink.pause();sink.srcObject=null;track.stop();
    }
  };
}
