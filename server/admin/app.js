'use strict';
const $=id=>document.getElementById(id);
const token=location.hash.slice(1)||sessionStorage.getItem('tank-admin');
if(location.hash){
  history.replaceState(null,'','/');
  sessionStorage.setItem('tank-admin',token);
}
const kinds={device:'浏览器',ip:'IP 地址',nick:'昵称'};
const impacts={
  device:'影响同一浏览器在该前端的所有标签页。清除网站数据或换浏览器可绕过。',
  ip:'共享该 IP 的玩家也会被断开并封禁，请确认没有误伤其他玩家。',
  nick:'影响所有使用该昵称的玩家，更换昵称即可绕过。'
};
let selected='/',room='',current,model,editing,request,revision=0,loading=false,toastTimer;
const node=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
function group(...items){const el=node('div',undefined,'row');el.append(...items);return el;}
function button(text,click,cls){
  const el=node('button',text,cls);el.type='button';el.onclick=click;return el;
}
function empty(title,desc){
  const el=node('div',undefined,'empty');
  el.append(document.querySelector('.brand svg').cloneNode(true),node('b',title),node('span',desc));return el;
}
function patch(id,data,render){
  const key=JSON.stringify(data),el=$(id);
  if(el.dataset.key===key)return;
  el.dataset.key=key;el.replaceChildren(...render());
}
async function api(url,body){
  const headers={Authorization:'Bearer '+token};
  const options={headers,signal:AbortSignal.timeout(5000)};
  if(body){headers['Content-Type']='application/json';Object.assign(options,{method:'POST',body:JSON.stringify(body)});}
  const res=await fetch(url,options),data=await res.json();
  if(!res.ok)throw Error(data.error||'请求失败');
  return data;
}
function failed(message){
  $('error').hidden=!message;$('error').textContent=message;
  $('sync').textContent=message?'连接中断':'实时更新';
  $('sync').className=message?'off':'';
  document.querySelector('.layout').hidden=!model;
}
async function refresh(force=false){
  if(!force&&(document.hidden||loading))return;
  const seq=++revision;loading=true;
  try{
    const data=await api('/api/state?'+new URLSearchParams({path:selected,room}));
    if(seq!==revision)return;
    model=data;selected=data.path;room=data.detail?.id||'';
    current=data.servers.find(s=>s.path===selected);
    paint();failed('');
  }catch(e){if(seq===revision)failed(e.message);}
  finally{if(seq===revision)loading=false;}
}
function navigate(path,id=''){
  selected=path;room=id;tab('rooms');refresh(true);
}
function tab(id){
  $('rooms').hidden=id!=='rooms';$('bans').hidden=id!=='bans';
  for(const el of document.querySelectorAll('[data-tab]'))el.classList.toggle('active',id===el.dataset.tab);
}
function paint(){
  $('total').textContent=model.servers.length;
  patch('servers',[selected,model.servers.map(s=>[s.path,s.name,s.enabled,s.online,s.rooms.length])],
    ()=>model.servers.map(s=>{
      const item=button(undefined,()=>navigate(s.path),s.path===selected?'active':'');
      item.append(group(node('b',s.name,'dot'+(s.enabled?'':' off')),node('small',s.enabled?s.online+' 人':'已停用')),node('code',s.path));
      return item;
    }));
  const active=$('servers').querySelector('.active');
  const changed=$('servers').dataset.current!==selected;
  $('servers').dataset.current=selected;
  if(active&&changed&&$('servers').scrollWidth>$('servers').clientWidth)
    $('servers').scrollLeft=active.offsetLeft;
  $('name').textContent=current.name;$('path').textContent=selected;
  $('state').className=current.enabled?'':'off';$('state').textContent=current.enabled?'运行中':'已停用';
  $('summary').textContent=current.online+' / '+current.maxPlayers+' 人在线 · '+current.rooms.length+' 个房间 · 公开发现'+(current.discovery?'开启':'关闭');
  $('bancount').textContent=current.bans.length;
  patch('allowed',current.origins,()=>current.origins.map(o=>node('code',o)));
  const path=selected;
  patch('banlist',[path,current.bans],()=>current.bans.length?current.bans.map(b=>{
    const text=node('div');text.append(node('b',b.nick),node('small',kinds[b.kind]+'　·　'+new Date(b.at).toLocaleString()));
    const el=group(text,button('解封',()=>ask({action:'unban',path,ban:b.id},'解除封禁','允许「'+b.nick+'」重新进入此子服。')));
    el.className='record';return el;
  }):[empty('暂无封禁记录','对玩家执行封禁后，可以在这里解除。')]);
  $('roomcount').textContent=current.rooms.length+' / '+current.maxRooms;
  patch('list',[path,room,current.enabled,current.rooms],()=>current.rooms.length?current.rooms.map(r=>{
    const el=button(undefined,()=>navigate(path,r.id),room===r.id?'active':'');
    el.append(group(node('b',r.name||r.code),node('span',r.count+' / '+r.capacity,'tag'+(r.count>1?'':' off'))),
      node('small',(r.name?r.code+' · ':'')+(r.listed?'公开':'私密')+' · '+r.phase));
    return el;
  }):[current.enabled?empty('暂无房间','玩家在「多人游戏」里连接此子服并创建房间后，房间会自动显示在这里。'):empty('子服已停用','在「子服设置」中重新启用，玩家即可连接。')]);
  const r=model.detail;
  $('detail').hidden=!r;
  if(!r)return;
  $('roomtitle').textContent=(r.name?r.name+' · ':'')+r.code;
  $('closeRoom').onclick=()=>ask({action:'close',room:r.id,path},'关闭房间','房间 '+r.code+' 中的全部 '+r.count+' 名玩家将断开，房间和比分会被清除。');
  const m=r.match;
  $('waiting').hidden=!!m;
  document.querySelector('canvas').hidden=!m;
  if(m)draw(m);
  const result=m?.result;
  const phase=typeof result==='number'?(result+1)+'P 获胜':result==='draw'?'平局':r.phase;
  const stats=[['状态',phase],['回合',r.round],['本局用时',m?Math.floor(m.seconds/60)+':'+String(m.seconds%60).padStart(2,'0'):'—'],
    ['地图',m?m.width/m.cell+' × '+m.height/m.cell:'—'],['存活',m?m.tanks.length+' / '+r.count:'—'],['换图投票',r.ready+' / '+r.count]];
  patch('stats',stats,()=>stats.map(([key,value])=>group(node('small',key),node('b',value))));
  patch('players',[path,r.id,r.players],()=>r.players.map(p=>{
    const row=node('tr'),name=node('td'),actions=node('td');
    name.append(node('span',p.seat+'P','seat'),node('b',p.nick));name.title=p.origin;
    const target={path,room:r.id,player:p.id};
    const kick=button('踢出',()=>ask({...target,action:'kick'},'踢出玩家','将「'+p.nick+'」移出 '+r.code+'。该玩家可以重新加入。'));
    const ban=button('封禁',()=>ask({...target,action:'ban'},'封禁玩家','「'+p.nick+'」将被移出 '+path+' 下的所有房间，直至手动解封。',p.kinds),'danger');
    if(!p.kinds.length){ban.disabled=true;ban.title='旧客户端未提供标识，也没有可信 IP。';}
    actions.append(kick,ban);
    row.append(name,node('td',p.state,p.state==='存活'?'alive':''),node('td',p.kills+' / '+p.deaths),node('td',p.score),actions);
    return row;
  }));
}
function draw(m){
  const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d');
  const w=Math.max(1,canvas.clientWidth*2),h=Math.max(1,canvas.clientHeight*2);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
  const scale=Math.min((w-36)/m.width,(h-36)/m.height);
  ctx.translate((w-m.width*scale)/2,(h-m.height*scale)/2);ctx.scale(scale,scale);
  ctx.fillStyle='#172729';ctx.fillRect(0,0,m.width,m.height);
  ctx.fillStyle='#688580';
  for(const wall of m.walls)ctx.fillRect(wall.x,wall.y,wall.w,wall.h);
  ctx.fillStyle='#ffd690';
  for(const [x,y] of m.crates)ctx.fillRect(x-11,y-11,22,22);
  ctx.fillStyle='#fff';
  for(const [x,y] of m.balls){ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.fill();}
  for(const t of m.tanks){
    ctx.save();ctx.translate(t.x,t.y);ctx.rotate(t.angle);
    ctx.fillStyle=['#75e7b0','#ff987c','#87bfff','#ffda6e','#c6a3fa','#f891cd'][t.id%6];
    ctx.fillRect(-21,-20,42,40);ctx.fillRect(20,-5,14,10);ctx.restore();
    ctx.fillStyle='#121b20';ctx.font='bold 28px monospace';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(String(t.id+1),t.x,t.y);
  }
}
function editor(add){
  editing=add?null:current;
  $('editTitle').textContent=add?'新建子服':'子服设置';
  $('serverName').value=add?'':current.name;
  $('route').value=add?'':current.path;$('route').disabled=!add&&current.path==='/';
  $('allowedInput').value=current.origins.join('\n');
  $('enabled').checked=add||current.enabled||!current.origins.length;$('discovery').checked=add||current.discovery;
  $('remove').hidden=add||current.path==='/';
  $('sourceHelp').textContent=(model.proxy?'仅允许 HTTPS。':'可使用 HTTP 或 HTTPS。')+'只填写协议、域名和端口，同域名的所有网页路径共享权限。';
  $('settings').querySelector('.err').textContent='';
  $('editor').showModal();
}
function ask(data,title,desc,choices=[]){
  request=data;
  $('actionTitle').textContent=title;$('explain').textContent=desc;
  $('kindLabel').hidden=!choices.length;
  $('kind').replaceChildren(...choices.map(k=>new Option(kinds[k],k)));
  $('kind').onchange=()=>$('impact').textContent=impacts[$('kind').value]||'';
  $('kind').onchange();$('decision').querySelector('.err').textContent='';
  $('confirm').showModal();
}
async function submit(data,form){
  const btn=form.querySelector('.primary');btn.disabled=true;
  try{
    const res=await api('/api/command',data);
    $('confirm').close();$('editor').close();
    if(selected!==res.path){room='';tab('rooms');}
    selected=res.path;await refresh(true);
    $('toast').textContent='操作已生效';$('toast').hidden=false;
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,2000);
  }catch(e){form.querySelector('.err').textContent=e.message;}
  finally{btn.disabled=false;}
}
$('settings').onsubmit=e=>{
  e.preventDefault();
  const settings={name:$('serverName').value.trim(),path:$('route').value.trim(),
    origins:$('allowedInput').value.split(/\n/).map(s=>s.trim()).filter(Boolean),
    enabled:$('enabled').checked,discovery:$('discovery').checked};
  const data={action:editing?'edit':'add',path:editing?.path,settings};
  if(editing&&(settings.path!==editing.path||editing.enabled&&!settings.enabled)){
    ask(data,'应用子服设置','修改路径或停用子服会关闭当前全部房间并断开玩家。');return;
  }
  if(editing&&editing.origins.some(o=>!settings.origins.includes(o))){
    ask(data,'更新前端来源','已移除来源的在线玩家将立即断开。');return;
  }
  submit(data,e.target);
};
$('decision').onsubmit=e=>{
  e.preventDefault();
  if(request.action==='ban')request.kind=$('kind').value;
  submit(request,e.target);
};
$('remove').onclick=()=>ask({action:'delete',path:editing.path},'删除子服','将删除 '+editing.path+' 的设置和封禁名单，全部玩家会断开。此操作无法撤销。');
$('edit').onclick=()=>editor(false);
$('origins').onclick=()=>{editor(false);$('allowedInput').focus();};
$('add').onclick=()=>editor(true);
for(const el of document.querySelectorAll('.cancel'))el.onclick=()=>el.closest('dialog').close();
for(const el of document.querySelectorAll('[data-tab]'))el.onclick=()=>tab(el.dataset.tab);
$('refresh').onclick=()=>refresh(true);
document.addEventListener('visibilitychange',()=>refresh());
refresh();setInterval(()=>refresh(),1000);
