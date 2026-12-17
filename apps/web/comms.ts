import {CHAT_LIMIT,cleanChat,RADIO,validRadio} from '../../packages/core/src/comms';
import type {RoomLink,RoomPost} from './room';
import {hideBoard,tint} from './scoreboard';

const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.querySelector<T>('#'+id)!;
export function roomComms(stopDriving:()=>void,focusGame:()=>void,notify:()=>void){
  const dock=el('comms'),chat=el('chat-panel'),radio=el('radio-panel');
  const input=el<HTMLInputElement>('chat-input'),log=el('chat-history'),latest=el('chat-latest');
  const openChat=el('open-chat'),openRadio=el('open-radio');
  let connection:RoomLink|null=null;
  let mode:'chat'|'radio'|null=null;
  let composing=false,openingKey=false;
  input.maxLength=CHAT_LIMIT;
  input.addEventListener('compositionstart',()=>{composing=true;});
  input.addEventListener('compositionend',()=>{composing=false;});

  function display(next:typeof mode){
    mode=next;
    chat.hidden=mode!=='chat';radio.hidden=mode!=='radio';
    openChat.setAttribute('aria-expanded',String(!chat.hidden));
    openRadio.setAttribute('aria-expanded',String(!radio.hidden));
  }
  function close(refocus=true){
    if(!mode)return;
    display(null);composing=false;openingKey=false;
    if(refocus)focusGame();
  }
  function open(which:'chat'|'radio'){
    if(!connection)return;
    if(mode===which){close();return;}
    hideBoard();
    display(which);
    if(which==='chat'){
      stopDriving();input.focus({preventScroll:true});log.scrollTop=log.scrollHeight;
    }else focusGame();
  }
  function submit(){
    if(composing||mode!=='chat')return;
    const text=cleanChat(input.value);
    if(text)connection?.chat(text);
    input.value='';close();
  }
  function call(id:number){
    if(mode!=='radio'||!validRadio(id))return;
    connection?.radio(id);close();
  }
  openChat.onclick=()=>open('chat');
  openRadio.onclick=()=>open('radio');
  el('close-chat').onclick=el('close-radio').onclick=()=>close();
  el('chat-send').onclick=submit;
  RADIO.forEach((text,i)=>{
    const button=document.createElement('button'),key=document.createElement('kbd');
    key.textContent=String(i+1);
    button.append(key,text);
    button.onclick=()=>call(i+1);
    el('radio-list').append(button);
  });

  function append(row:HTMLElement){
    const atEnd=log.scrollHeight-log.clientHeight-log.scrollTop<8;
    log.append(row);
    if(log.childElementCount>60)log.firstElementChild?.remove();
    if(atEnd)log.scrollTop=log.scrollHeight;
    latest.replaceChildren(row.cloneNode(true));
  }
  function receive(post:RoomPost,name:string){
    const row=document.createElement('div'),sender=document.createElement('bdi');
    row.style.setProperty('--player',tint(post.seat));
    sender.className='sender';sender.textContent=(post.seat+1)+'P '+name;
    row.append(sender);
    if(post.type==='radio'){
      const label=document.createElement('span');
      label.className='call';label.textContent='[无线电]';
      row.append(label,RADIO[post.id-1]);
      notify();
    }else{
      const content=document.createElement('bdi');
      content.textContent=post.text;row.append(content);
    }
    append(row);
  }
  function notice(text:string,draft?:string){
    if(!input.value&&draft)input.value=cleanChat(draft);
    const row=document.createElement('div');row.className='notice';row.textContent=text;append(row);
  }
  function key(e:KeyboardEvent){
    if(mode==='chat'){
      if(openingKey&&e.code==='KeyT'&&e.repeat){e.preventDefault();return true;}
      // Let the IME own candidate selection, including Enter and Escape.
      if(composing||e.isComposing||e.keyCode===229)return true;
      if(e.code==='Escape'){
        e.preventDefault();if(!e.repeat)close();
      }else if((e.code==='Enter'||e.code==='NumpadEnter')&&e.target===input){
        e.preventDefault();if(!e.repeat)submit();
      }else if(e.code==='Tab'){
        e.preventDefault();
        const order=[input,el('chat-send'),el('close-chat')];
        order[(order.indexOf(e.target as HTMLElement)+(e.shiftKey?2:1))%3].focus();
      }
      return true;
    }
    if(!connection||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return false;
    if(e.code==='KeyT'||e.code==='KeyB'){
      e.preventDefault();
      if(!e.repeat){openingKey=e.code==='KeyT';open(openingKey?'chat':'radio');}
      return true;
    }
    if(mode!=='radio')return false;
    if(e.code==='Tab'){close();return false;}
    const digit=/^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if(e.code!=='Escape'&&!digit)return false;
    e.preventDefault();
    if(!e.repeat){
      if(!digit||digit[1]==='0')close();
      else call(Number(digit[1]));
    }
    return true;
  }
  return {key,release(code:string){if(code==='KeyT')openingKey=false;},close,receive,notice,active:()=>mode!==null,
    connect(link:RoomLink|null){
      close(false);connection=link;dock.hidden=!link;
      input.value='';log.replaceChildren();latest.replaceChildren();
    }
  };
}
