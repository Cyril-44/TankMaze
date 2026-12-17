// One-based slots match the digit keys in the radio menu.
export const RADIO=['收到！','否定！','发现敌人！','请求支援！','小心跳弹！','当心地雷！','打得漂亮！','再来一局！'] as const;
export const validRadio=(id:number)=>Number.isInteger(id)&&id>=1&&id<=RADIO.length;
export const CHAT_LIMIT=120;
export function cleanChat(raw:unknown){
  if(typeof raw!=='string'||raw.length>CHAT_LIMIT)return '';
  return raw.replace(/\s+/gu,' ').replace(/[\p{Cc}\p{Cs}\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu,'').trim();
}
