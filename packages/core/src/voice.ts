// Signalling only. A new opaque ID is assigned on every room admission.
export type VoiceMember={id:string;seat:number;ready:boolean};
export type Signal={kind:'offer'|'answer'|'ice';data:string};
export type VoiceMessage={v:1}&(
  | {type:'voiceRoster';members:VoiceMember[]}
  | ({type:'voice';from:string}&Signal)
);
export type VoiceRequest={type:'voiceReady'}|({type:'voice';to:string}&Signal);

export function validSignal(m:Signal){
  if(typeof m.data!=='string')return false;
  if(m.kind==='ice')return m.data.length<=768&&!/[\r\n]/.test(m.data)
    &&/^candidate:\S+ 1 \S+ \d+ \S+ \d+ typ (host|srflx|prflx)( |$)/i.test(m.data);
  if(m.kind!=='offer'&&m.kind!=='answer'||m.data.length>12288||!m.data.startsWith('v=0'))return false;
  const media=m.data.match(/^m=.*$/gm);
  return media?.length===1&&media[0].startsWith('m=audio ')&&!/\btyp\s+relay\b/i.test(m.data);
}
