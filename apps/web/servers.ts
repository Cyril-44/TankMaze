import {MAX_REALM_ROOMS,MAX_ROOM_PLAYERS} from '../../packages/core/src/index';
type Entry={name:string,url:string};
type OpenRoom={name:string,code:string,players?:number,capacity?:number};
type Status={maxSeats?:number,rooms?:OpenRoom[],text:string,name?:string,state:'ok'|'bad'|'pending'};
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
  const path=url.pathname.replace(/\/$/,'').replace(/\/ws$/,'');
  if(!url.hostname||url.port==='0'||url.username||url.password||/\/\.{1,2}(?:\/|$)|%/.test(value)
      ||path&&(!/^\/[A-Za-z0-9_-]{1,32}$/.test(path)||path==='/ws'||path==='/healthz'))
    throw Error('请填写域名或子服地址，例如 tank.example.com/server1。');
  url.pathname=path+'/ws';
  return url.href;
}

function addressLabel(value:string){
  const url=new URL(value);
  return url.host+url.pathname.replace(/\/ws$/,'');
}

function probe(url:string,done:(s:Status)=>void,signal:AbortSignal){
  let ws:WebSocket;
  const failed={text:'无法连接',state:'bad'} as const;
  try{ws=new WebSocket(url);}catch{done(failed);return;}
  let finished=false,start=0;
  function finish(s:Status){
    if(finished)return;
    finished=true;clearTimeout(timer);ws.close();done(s);
  }
  const timer=setTimeout(()=>finish({state:'bad',text:'连接超时'}),5000);
  signal.addEventListener('abort',()=>finish(failed),{once:true});
  ws.onclose=ws.onerror=()=>finish(failed);
  ws.onopen=()=>{start=performance.now();ws.send(JSON.stringify({v:1,type:'ping',list:true,maxSeats:MAX_ROOM_PLAYERS}));};
  ws.onmessage=e=>{
    try{
      const m=JSON.parse(e.data);
      if(m.v===1&&m.type==='error'&&m.reason==='invalid_message'){
        finish({state:'pending',text:'旧版 · 不支持测速'});return;
      }
      if(m.v!==1||m.type!=='pong'||![m.players,m.maxPlayers,m.rooms].every(n=>Number.isSafeInteger(n)&&n>=0&&n<100000))throw Error();
      const ms=Math.max(1,Math.round(performance.now()-start));
      const rooms=m.discovery===true&&Array.isArray(m.openRooms)?m.openRooms.slice(0,MAX_REALM_ROOMS).filter((r:OpenRoom)=>
        r&&typeof r.name==='string'&&typeof r.code==='string'&&/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(r.code)):undefined;
      finish({state:'ok',rooms,maxSeats:m.maxSeats??2,name:typeof m.name==='string'?m.name.slice(0,40):'',text:ms+' ms · '+m.players+'/'+m.maxPlayers+' 人 · '+m.rooms+' 房'});
    }catch{finish({state:'bad',text:'协议不兼容'});}
  };
}

export function serverPicker(notice:(text:string)=>void,onSelect:()=>void,onJoin:(code:string)=>void){
  const dialog=el<HTMLDialogElement>('servers'),form=el<HTMLFormElement>('server-form');
  const address=el<HTMLInputElement>('server-address'),name=el<HTMLInputElement>('server-name');
  const room=el<HTMLInputElement>('room-code');
  const actions=el<HTMLDialogElement>('room-actions');
  const roomName=el<HTMLInputElement>('room-name');
  const capacity=el<HTMLSelectElement>('capacity');
  capacity.onchange=()=>{el('capacity-help').hidden=capacity.value==='2';};
  for(let i=3;i<=MAX_ROOM_PLAYERS;i++){
    const option=document.createElement('option');
    option.value=String(i);option.textContent='混战 · 最多 '+i+' 人';
    capacity.append(option);
  }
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
  const directory:Entry[]=[],tree=el('saved-servers');
  const listed=el<HTMLInputElement>('listed');
  const statuses=new Map<string,Status>();
  const expanded=new Set([current.url]);
  const jobs=new Map<string,AbortController>();
  const nodes=new Map<string,{row:HTMLElement,button:HTMLButtonElement,group:HTMLElement,signal:HTMLElement}>();
  let temporary:Entry|undefined,active=false,loaded=false;
  let timer:ReturnType<typeof setInterval>|undefined;
  function hosts(){
    const all=[preset,...saved,...directory];
    if(temporary)all.push(temporary);
    return all.filter((item,i)=>all.findIndex(s=>s.url===item.url)===i);
  }
  function paint(node:HTMLElement,s?:Status){
    node.title=s?.name??'';
    node.textContent=s?.text??'未检测';
    node.dataset.state=s?.state??'';
  }
  function show(){
    el('current-name').textContent=current.name;
    el('current-address').textContent=addressLabel(current.url);
    const status=statuses.get(current.url);
    paint(el('current-status'),status);
    if(!actions.open){
      listed.disabled=!status?.rooms;
      if(listed.disabled){listed.checked=false;roomName.hidden=true;}
    }
  }
  function select(entry:Entry){
    if(current.url!==entry.url){
      room.value='';listed.checked=false;el('room-name').hidden=true;
      el<HTMLInputElement>('room-name').value='';
      notice('');
    }
    current=entry;
    if(entry!==temporary)persist();
    for(const [url,{row,button}] of nodes){
      row.classList.toggle('selected',current.url===url);
      button.setAttribute('aria-current',String(current.url===url));
    }
    show();
  }
  function roomDialog(entry:Entry,create:boolean,code=''){
    select(entry);
    el('action-title').textContent=create?'创建房间':'加入房间';
    el('action-host').textContent=entry.name+' · '+addressLabel(entry.url);
    el('create-form').hidden=!create;
    el('join-form').hidden=create;
    room.value=code;
    capacity.value='2';
    capacity.disabled=statuses.get(entry.url)?.maxSeats===2;
    el('capacity-help').hidden=!capacity.disabled;
    el('capacity-help').textContent=capacity.disabled?'当前后端只支持双人房，升级后可开启多人混战。':'两人即可开战。有人出局后，新玩家下一回合上场。';
    el('code-error').textContent=code?'请核对上方服务器地址，确认可信后再加入。':'';
    listed.checked=false;roomName.hidden=true;roomName.value='';
    el('privacy-info').textContent=listed.disabled?'此服务器暂不支持公开房间，可创建私密房。':'仅凭邀请码或邀请链接加入。';
    actions.showModal();
    if(!create)room.focus();
  }
  listed.onchange=()=>{
    roomName.hidden=!listed.checked;
    el('privacy-info').textContent=listed.checked?'有空位时，所有玩家都能在这台服务器下看到房间。':'仅凭邀请码或邀请链接加入。';
    if(listed.checked)roomName.focus();
  };
  for(const id of ['create-form','join-form']){
    el(id).querySelector<HTMLButtonElement>('.cancel-room')!.onclick=()=>actions.close();
  }
  function actionRow(entry:Entry){
    const item=document.createElement('li');
    item.className='branch-actions';
    const create=document.createElement('button'),join=document.createElement('button');
    create.className='action branch-create';join.className='branch-join';
    create.textContent='创建房间';join.textContent='加入房间';
    for(const button of [create,join]){
      button.setAttribute('aria-haspopup','dialog');
      button.setAttribute('aria-label',button.textContent+' · '+entry.name);
      button.onclick=()=>roomDialog(entry,button===create);
      item.append(button);
    }
    return item;
  }
  function render(entry:Entry){
    const node=nodes.get(entry.url);
    if(!node)return;
    const {button,group,signal,row}=node,s=statuses.get(entry.url);
    const open=expanded.has(entry.url);
    button.setAttribute('aria-expanded',String(open));
    group.hidden=!open;
    row.dataset.state=s?.state??'';
    paint(signal,s);
    if(current.url===entry.url)show();
    if(!open)return;
    // Preserve keyboard focus and scroll position across identical responses.
    const fingerprint=JSON.stringify([s?.state,s?.rooms,s?.state==='pending'?s.text:'']);
    if(group.dataset.list===fingerprint)return;
    group.dataset.list=fingerprint;group.replaceChildren();
    if(!s?.rooms?.length){
      const empty=document.createElement('li');
      empty.className='empty-room';
      empty.textContent=s?.rooms?'暂无可加入的公开房间':s?.state==='bad'?'暂时无法连接，点击「刷新列表」重试':
        s?.state==='ok'||s?.text.startsWith('旧版')?'此服务器未提供公开列表，可凭码加入':
        location.protocol==='file:'?'请从网站打开多人游戏':s?'正在查找公开房间…':'点击「刷新列表」查看房间';
      group.append(empty,actionRow(entry));return;
    }
    for(const r of s.rooms){
      const item=document.createElement('li'),join=document.createElement('button');
      join.className='open-room';
      join.innerHTML='<svg viewBox="0 0 23 15" aria-hidden="true"><path fill="#16303b" d="M1 6h4V1h9v2h9v4h-7v1h3v5h-2v2H2v-2H0V8h1z"/><path fill="#ffcf70" d="M6 2h7v2h9v2h-9v1H6zM2 8h15v2H2z"/><path fill="#a9c8bf" d="M3 11h3v2H3zm5 0h3v2H8zm5 0h3v2h-3z"/></svg><b></b><span></span><strong>加入 ›</strong>';
      join.querySelector('b')!.textContent=r.name.slice(0,24)||'房间 '+r.code;
      join.querySelector('span')!.textContent=(r.players??1)+' / '+(r.capacity??2);
      join.onclick=()=>{select(entry);onJoin(r.code);};
      item.append(join);group.append(item);
    }
    group.append(actionRow(entry));
  }
  function summary(){
    const online=Array.from(nodes.keys()).filter(url=>statuses.get(url)?.state==='ok').length;
    el('summary').textContent=online+' / '+nodes.size+' 台在线';
  }
  function check(entry:Entry,manual=false){
    const url=entry.url;
    if(!active||document.hidden||location.protocol==='file:')return;
    if(jobs.has(url)){
      if(!manual)return;
      jobs.get(url)?.abort();
    }
    const job=new AbortController();
    jobs.set(url,job);
    if(!statuses.has(url)||manual&&statuses.get(url)?.state==='bad'){
      statuses.set(url,{state:'pending',text:'检测中…'});render(entry);
    }
    if(manual&&statuses.get(url)?.state==='ok'){
      const loading:Status={state:'pending',text:'检测中…'};
      const node=nodes.get(url);
      if(node)paint(node.signal,loading);
      if(url===current.url)paint(el('current-status'),loading);
    }
    probe(url,s=>{
      jobs.delete(url);
      if(job.signal.aborted||!active||!nodes.has(url))return;
      statuses.set(url,s);render(entry);summary();
    },job.signal);
  }
  function toggle(entry:Entry,open:boolean){
    select(entry);
    if(open){expanded.add(entry.url);if(active)check(entry,true);else browse();}
    else expanded.delete(entry.url);
    render(entry);
  }
  function buildTree(){
    tree.replaceChildren();nodes.clear();
    for(const entry of hosts()){
      const branch=document.createElement('li'),row=document.createElement('div');
      const button=document.createElement('button'),group=document.createElement('ul');
      const selected=current.url===entry.url;
      row.className='server-item'+(selected?' selected':'');
      group.id='rooms-'+nodes.size;group.className='room-group';
      group.setAttribute('aria-label',entry.name+'的公开房间');
      button.className='choose-host';
      button.setAttribute('aria-controls',group.id);
      button.setAttribute('aria-current',String(selected));
      button.innerHTML='<i class="caret"></i><svg viewBox="0 0 20 18" aria-hidden="true"><path fill="#101f28" d="M0 1h20v16H0z"/><path fill="currentColor" d="M1 2h18v6H1zM1 10h18v6H1z"/><path fill="#153741" d="M3 4h8v2H3zM3 12h8v2H3z"/><path fill="#fff9c7" d="M15 4h2v2h-2zM15 12h2v2h-2z"/></svg><span class="endpoint"><b></b><span></span></span><span class="signal"></span>';
      button.querySelector('b')!.textContent=entry.name;
      button.querySelector('.endpoint span')!.textContent=addressLabel(entry.url);
      const signal=button.querySelector<HTMLElement>('.signal')!;
      button.onclick=()=>toggle(entry,!expanded.has(entry.url));
      button.onkeydown=e=>{
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
          e.preventDefault();toggle(entry,e.key==='ArrowRight');
        }
      };
      row.append(button);
      if(saved.includes(entry)){
        const change=document.createElement('button'),remove=document.createElement('button');
        change.className=remove.className='quiet';
        change.textContent='编辑';remove.textContent='删除';
        change.onclick=()=>edit(entry);
        remove.onclick=()=>{
          if(!confirm('从收藏删除“'+entry.name+'”？'))return;
          saved.splice(saved.indexOf(entry),1);
          if(current.url===entry.url)select(preset);
          forget(entry.url);persist();buildTree();
        };
        row.append(change,remove);
      }
      nodes.set(entry.url,{row,button,group,signal});
      branch.append(row,group);tree.append(branch);render(entry);
    }
    summary();
  }
  function forget(url:string){
    expanded.delete(url);jobs.get(url)?.abort();statuses.delete(url);
  }
  function stop(){
    active=false;clearInterval(timer);
    for(const job of jobs.values())job.abort();
    jobs.clear();
  }
  function refresh(){
    for(const entry of hosts())check(entry,true);
  }
  async function directoryFromSite(){
    if(loaded||location.protocol==='file:')return;
    loaded=true;
    try{
      const res=await fetch('./servers.json',{credentials:'omit',signal:AbortSignal.timeout(3500)});
      if(!res.ok)return;
      const data=await res.json();
      if(!Array.isArray(data))return;
      for(const item of data.slice(0,16)){
        try{
          const url=endpoint(item.url);
          if(url.startsWith('wss:')&&typeof item.name==='string'&&item.name.trim())
            directory.push({url,name:item.name.slice(0,40)});
        }catch{}
      }
      if(active&&directory.length){
        buildTree();
        for(const item of directory)if(!statuses.has(item.url))check(item);
      }
    }catch{}
  }
  function browse(){
    stop();active=true;
    statuses.clear();
    if(!nodes.size)buildTree();
    else for(const entry of hosts())render(entry);
    summary();refresh();
    timer=setInterval(()=>{
      for(const entry of hosts())if(expanded.has(entry.url))check(entry);
    },5000);
    void directoryFromSite();
  }
  function open(){
    notice(location.protocol==='file:'?'联机请打开部署后的网页，本地文件仅支持单人和双人。':'');
    browse();
  }
  let editing:Entry|undefined,direct=false;
  function edit(item?:Entry,temp=false){
    editing=item;direct=temp;
    el('browser-title').textContent=temp?'直接连接':item?'编辑服务器':'添加服务器';
    el('confirm-server').textContent=temp?'连接':'保存并选用';
    el('name-label').hidden=temp;
    el('address-error').textContent='';
    name.value=item?.name??'';
    address.value=item?.url??'';
    dialog.showModal();(temp?address:name).focus();
  }
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const url=endpoint(address.value);
      const existing=hosts().find(s=>s.url===url);
      let entry={url,name:name.value.trim()||addressLabel(url)};
      if(direct){
        if(existing)entry=existing;
        else{
          if(temporary)forget(temporary.url);
          temporary=entry={url,name:'临时服务器'};
        }
      }else{
        if(existing&&existing!==editing&&existing!==temporary)throw Error('列表中已有该地址。');
        if(editing){
          if(editing.url!==url)forget(editing.url);
          saved.splice(saved.indexOf(editing),1,entry);
        }else if(saved.length<30)saved.push(entry);
        else throw Error('最多收藏 30 台服务器。');
        if(temporary?.url===url)temporary=undefined;
      }
      dialog.close();select(entry);expanded.add(url);buildTree();
      if(!active)browse();else check(entry,true);
      nodes.get(url)?.button.scrollIntoView({block:'nearest'});
    }catch(err){el('address-error').textContent=err instanceof TypeError?'地址格式有误。':(err as Error).message;}
  };
  el('add-server').onclick=()=>edit();
  el('quick-connect').onclick=()=>edit(undefined,true);
  el('cancel-edit').onclick=()=>dialog.close();
  el('refresh-servers').onclick=()=>active?refresh():browse();
  const params=new URLSearchParams(location.hash.slice(1));
  if(params.has('server')){
    onSelect();
    try{
      const url=endpoint(params.get('server')!);
      const code=(params.get('room')??'').toUpperCase();
      if(!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(code))throw Error();
      current=hosts().find(s=>s.url===url)??(temporary={url,name:'受邀服务器'});
      expanded.clear();expanded.add(url);roomDialog(current,false,code);
    }catch{notice('邀请链接无效，请向房主索取新链接。');}
    // An invitation never initiates network traffic on its own.
    buildTree();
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
