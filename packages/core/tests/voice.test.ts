import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SpeechDetector} from '../../../apps/web/voice-audio.ts';
import {validSignal} from '../src/voice.ts';

test('quiet input stays silent, speech survives brief dips and explicit mute closes immediately',()=>{
  const detector=new SpeechDetector(),wave=new Float32Array(256);
  assert.equal(detector.sample(wave,10),false);
  assert.equal(detector.sample(wave.fill(.01),20),false);
  assert.equal(detector.sample(wave.fill(.04),30),true);
  assert.equal(detector.sample(wave.fill(.01),250),true);
  assert.equal(detector.sample(wave.fill(0),490),true);
  assert.equal(detector.sample(wave,520),false);
  assert.equal(detector.sample(wave.fill(.03),530),true);
  detector.reset();
  assert.equal(detector.sample(wave.fill(0),531),false);
});

test('only one audio stream and direct ICE candidates are accepted',()=>{
  const audio='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n';
  const ice='candidate:7 1 udp 100 192.0.2.3 34567 typ ';
  for(const kind of ['offer','answer'] as const){
    assert.ok(validSignal({kind,data:audio}));
    for(const suffix of ['m=audio 9 RTP/AVP 0','m=application 9 UDP/DTLS/SCTP webrtc-datachannel',
      'a='+ice+'relay','a='+'x'.repeat(12288)]){
      assert.equal(validSignal({kind,data:audio+suffix}),false);
    }
  }
  for(const type of ['host','srflx','prflx'])assert.ok(validSignal({kind:'ice',data:ice+type}));
  for(const type of ['relay','host\r\na=other','host '+'x'.repeat(769)])assert.equal(validSignal({kind:'ice',data:ice+type}),false);
});
