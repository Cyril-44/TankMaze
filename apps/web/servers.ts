type Entry={name:string,url:string};
type OpenRoom={name:string,code:string};
type Status={rooms?:OpenRoom[],text:string,name?:string,state:'ok'|'bad'|'pending'};
const key='tank-servers-v1';
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.querySelector('#'+id) as T;
const local=location.protocol==='http:'&&['localhost','127.0.0.1'].includes(location.hostname);
const preset:Entry=local?{name:'本机服务器',url:'ws://127.0.0.1:4173/ws'}:
  {name:'默认服务器',url:'wss://4r778587p8.zicp.fun/ws'};

export function endpoint(raw:string){
  const value=raw.trim();
  if(!value||value.length>320||/[\s\\?#@]/.test(value))throw Error('请输入有效的服务器地址。');
  const prefixed=/^[a-z]+:\/\//i.test(value)?value:
    (local&&/^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(value)?'ws://':'wss://')+value;
  const url=new URL(prefixed);
  if(url.protocol==='https:')url.protocol='wss:';
  if(url.protocol==='http:')url.protocol='ws:';
  if(url.protocol!=='wss:'&&!(location.protocol==='http:'&&url.protocol==='ws:'))
    throw Error('HTTPS 页面需要使用 WSS 地址。');
  if(!url.hostname||url.port==='0'||!['/','/ws'].includes(url.pathname)||url.username||url.password)
    throw Error('只需填写域名和可选端口，路径应为 /ws。');
  url.pathname='/ws';
  return url.href;
}

function probe(url:string,done:(s:Status)=>void,list=false){
  let ws:WebSocket;
  const failed={text:'无法连接',state:'bad'} as const;
  try{ws=new WebSocket(url);}catch{done(failed);return;}
  let finished=false,start=0;
  function finish(s:Status){
    if(finished)return;
    finished=true;clearTimeout(timer);ws.close();done(s);
  }
  const timer=setTimeout(()=>finish({state:'bad',text:'连接超时'}),5000);
  ws.onclose=ws.onerror=()=>finish(failed);
  ws.onopen=()=>{start=performance.now();ws.send(JSON.stringify({v:1,type:'ping',list}));};
  ws.onmessage=e=>{
    try{
      const m=JSON.parse(e.data);
      if(m.v===1&&m.type==='error'&&m.reason==='invalid_message'){
        finish({state:'pending',text:'旧版 · 不支持测速'});return;
      }
      if(m.v!==1||m.type!=='pong'||![m.players,m.maxPlayers,m.rooms].every(n=>Number.isSafeInteger(n)&&n>=0&&n<100000))throw Error();
      const ms=Math.max(1,Math.round(performance.now()-start));
      const rooms=m.discovery===true&&Array.isArray(m.openRooms)?m.openRooms.slice(0,20).filter((r:OpenRoom)=>
        r&&typeof r.name==='string'&&typeof r.code==='string'&&/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(r.code)):undefined;
      finish({state:'ok',rooms,name:typeof m.name==='string'?m.name.slice(0,40):'',text:ms+' ms · '+m.players+'/'+m.maxPlayers+' 人 · '+m.rooms+' 房'});
    }catch{finish({state:'bad',text:'协议不兼容'});}
  };
}

export function serverPicker(notice:(text:string)=>void,onSelect:()=>void,onJoin:(code:string)=>void){
  const dialog=el<HTMLDialogElement>('servers'),form=el<HTMLFormElement>('server-form');
  const address=el<HTMLInputElement>('server-address'),name=el<HTMLInputElement>('server-name');
  const room=el<HTMLInputElement>('room-code');
  const saved:Entry[]=[];
  let current=preset;
  try{
    const data=JSON.parse(localStorage.getItem(key)??'{}');
    for(const item of data.list??[]){
      const url=endpoint(item.url);
      if(url!==preset.url&&!saved.some(s=>s.url===url)&&typeof item.name==='string')
        saved.push({url,name:item.name.slice(0,40)});
      if(saved.length===30)break;
    }
    current=saved.find(s=>s.url===data.last)??preset;
  }catch{}
  function persist(){
    try{localStorage.setItem(key,JSON.stringify({list:saved,last:current.url}));}
    catch{notice('浏览器禁止保存，本次选择仅在当前页面有效。');}
  }
  const hosts=()=>[preset,...saved,...directory.filter(d=>!saved.some(s=>s.url===d.url))];
  const statuses=new Map<string,Status>();
  function paint(node:HTMLElement,url:string){
    const s=statuses.get(url);
    node.title=s?.name??'';
    node.textContent=s?.text??'未测速';
    node.dataset.state=s?.state??'';
  }
  function show(){
    el('current-name').textContent=current.name;
    el('current-address').textContent=new URL(current.url).host;
    paint(el('current-status'),current.url);
  }
  let discovering=false,epoch=0,timer:ReturnType<typeof setTimeout>|undefined;
  function stop(){
    discovering=false;epoch++;clearTimeout(timer);
  }
  function browse(){
    stop();
    const request=epoch;
    discovering=true;
    const box=el('room-list');
    const listed=el<HTMLInputElement>('listed');
    let lastListing='';
    function render(s:Status){
      const fingerprint=JSON.stringify([s.state,s.rooms]);
      if(fingerprint===lastListing)return;
      lastListing=fingerprint;
      box.replaceChildren();
      listed.disabled=!s.rooms;
      if(!s.rooms){listed.checked=false;el('room-name').hidden=true;}
      if(!s.rooms?.length){
        const p=document.createElement('p');
        p.textContent=s.rooms?'暂时没有空位，可创建公开房间。':s.state==='bad'?'连接失败，请检查服务器地址或稍后刷新。':'此服务器未提供公开列表，可使用邀请码。';
        box.append(p);return;
      }
      for(const r of s.rooms){
        const button=document.createElement('button');
        button.className='open-room';
        button.textContent=r.name.slice(0,24)||'房间 '+r.code;
        const action=document.createElement('span');
        action.textContent='1 / 2　加入 ›';button.append(action);
        button.onclick=()=>onJoin(r.code);box.append(button);
      }
    }
    function refresh(){
      if(!discovering||epoch!==request)return;
      if(document.hidden){timer=setTimeout(refresh,5000);return;}
      probe(current.url,s=>{
        if(!discovering||epoch!==request)return;
        statuses.set(current.url,s);show();render(s);
        timer=setTimeout(refresh,5000);
      },true);
    }
    listed.disabled=true;
    box.textContent='正在查找公开房间…';
    refresh();
  }
  function check(url:string){
    if(statuses.get(url)?.text==='检测中…')return;
    function update(s:Status){
      statuses.set(url,s);
      if(current.url===url)paint(el('current-status'),url);
      document.querySelectorAll<HTMLElement>('.choose-host .signal').forEach(node=>{
        if(node.dataset.url===url)paint(node,url);
      });
    }
    update({state:'pending',text:'检测中…'});
    probe(url,update);
  }
  function select(entry:Entry,remember:boolean){
    if(entry.url!==current.url)room.value='';
    el<HTMLInputElement>('listed').checked=false;
    el('room-name').hidden=true;
    current=entry;
    dialog.close();show();onSelect();
    notice('双方请选择同一台服务器，每房 2 人。');
    if(remember)persist();
    browse();
  }
  let editing:Entry|undefined,direct=false;
  function edit(item?:Entry,temp=false){
    editing=item;direct=temp;
    el('browser-list').hidden=true;form.hidden=false;
    el('browser-title').textContent=temp?'直接连接':item?'编辑服务器':'添加服务器';
    el('confirm-server').textContent=temp?'连接':'保存并选用';
    el('name-label').hidden=temp;
    el('address-error').textContent='';
    name.value=item?.name??'';
    address.value=item?.url??'';
    (temp?address:name).focus();
  }
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const url=endpoint(address.value);
      const entry={url,name:name.value.trim()||new URL(url).host};
      const existing=[preset,...saved].find(s=>s.url===url);
      if(direct){select(existing??{url,name:'临时服务器'},false);return;}
      if(existing&&existing!==editing)throw Error('列表中已有该地址。');
      if(editing)saved.splice(saved.indexOf(editing),1,entry);
      else if(saved.length<30)saved.push(entry);
      else throw Error('最多收藏 30 台服务器。');
      select(entry,true);
    }catch(err){el('address-error').textContent=err instanceof TypeError?'地址格式有误。':(err as Error).message;}
  };
  function list(){
    el('browser-title').textContent='选择服务器';
    el('browser-list').hidden=false;form.hidden=true;
    const box=el('saved-servers');
    box.replaceChildren();
    for(const item of hosts()){
      const row=document.createElement('div');
      row.className='server-item'+(item.url===current.url?' selected':'');
      const button=document.createElement('button');
      button.className='choose-host';
      button.innerHTML='<span class="endpoint"><b></b><span></span></span><span class="signal"></span>';
      button.querySelector('b')!.textContent=item.name;
      button.querySelector('.endpoint span')!.textContent=new URL(item.url).host;
      const signal=button.querySelector<HTMLElement>('.signal')!;
      signal.dataset.url=item.url;paint(signal,item.url);
      button.onclick=()=>select(item,true);
      row.append(button);
      if(saved.includes(item)){
        const change=document.createElement('button'),remove=document.createElement('button');
        change.className=remove.className='quiet';
        change.textContent='编辑';remove.textContent='删除';
        change.onclick=()=>edit(item);
        remove.onclick=()=>{
          if(!confirm('从收藏删除“'+item.name+'”？'))return;
          saved.splice(saved.indexOf(item),1);
          if(current.url===item.url){current=preset;room.value='';show();}
          persist();list();
        };
        row.append(change,remove);
      }
      box.append(row);
    }
  }
  // The site operator can publish a small same-origin directory alongside the client.
  const directory:Entry[]=[];
  let loaded=false;
  async function open(){
    stop();list();dialog.showModal();
    if(location.protocol==='file:'){
      el('browser-title').textContent='请从网站打开多人游戏';
      return;
    }
    if(!loaded){
      try{
        const result=await fetch('./servers.json',{credentials:'omit',signal:AbortSignal.timeout(3500)});
        if(result.ok){
          const data=await result.json();
          if(Array.isArray(data))for(const item of data.slice(0,16)){
            try{
              const url=endpoint(item.url);
              if(url.startsWith('wss:')&&typeof item.name==='string'&&![preset,...directory].some(s=>s.url===url))
                directory.push({url,name:item.name.slice(0,40)});
            }catch{}
          }
        }
      }catch{}
      loaded=true;
      if(dialog.open&&form.hidden&&directory.length)list();
    }
    if(dialog.open)el('refresh-servers').click();
  }
  dialog.oncancel=e=>{if(!form.hidden){e.preventDefault();list();}};
  el('close-servers').onclick=()=>{if(form.hidden)dialog.close();else list();};
  el('add-server').onclick=()=>edit();
  el('quick-connect').onclick=()=>edit(undefined,true);
  el('cancel-edit').onclick=list;
  el('test-server').onclick=browse;
  el('refresh-servers').onclick=()=>hosts().forEach(s=>check(s.url));
  const params=new URLSearchParams(location.hash.slice(1));
  if(params.has('server')){
    onSelect();
    el('room-list').textContent='点击刷新查看公开房间。';
    el<HTMLInputElement>('listed').disabled=true;
    try{
      const url=endpoint(params.get('server')!);
      const code=(params.get('room')??'').toUpperCase();
      if(!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(code))throw Error();
      current=[preset,...saved].find(s=>s.url===url)??{url,name:'受邀服务器'};
      room.value=code;
      notice('请核对服务器地址，确认可信后点击「加入」。');
    }catch{notice('邀请链接无效，请向房主索取新链接。');}
  }
  show();
  return {
    open,stop,browse,
    url:()=>current.url,
    invite:(code:string)=>{
      const link=new URL(location.href);
      link.hash=new URLSearchParams({server:current.url,room:code}).toString();
      return link.href;
    }
  };
}
