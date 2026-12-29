import {createInterface} from 'node:readline';

const kinds={device:'浏览器',ip:'IP',nick:'昵称'};
const instructions=[
  'use /路径   room 房号   refresh   gui   quit',
  'add /路径 名称 来源1,来源2   name 新名称   path /新路径   origins 来源1,来源2',
  'on / off   discovery on|off   delete   close   kick 座位号',
  'ban 座位号 [device|ip|nick]   unban 记录编号    破坏性操作需输入 yes 确认'
];

export function openTui(fleet,stop,url){
  const tty=!!process.stdout.isTTY&&!!process.stdin.isTTY;
  const rl=createInterface({input:process.stdin,output:process.stdout,terminal:tty});
  let path='/',room,view,pending,note='';
  const line=s=>process.stdout.write(s+'\n');
  function paint(){
    view=fleet.snapshot(path,room);
    path=view.path;room=view.detail?.id;
    const server=view.servers.find(s=>s.path===path);
    if(tty)process.stdout.write('\x1b[2J\x1b[H');
    line('▰  TankMaze    子服控制台     '+new Date().toLocaleTimeString());
    for(const s of view.servers)line((s===server?'▶ ':'  ')+(s.enabled?'● ':'○ ')+s.path+'  '+s.name+'    '+s.online+'/'+s.maxPlayers+' 人  '+s.rooms.length+'/'+s.maxRooms+' 房');
    line('允许来源  '+server.origins.join('  ')+'    公开发现 '+(server.discovery?'开':'关'));
    line('─'.repeat(64));
    for(const r of server.rooms)line((room===r.id?'▶ ':'  ')+r.code+'  '+(r.name||'未命名')+'  '+(r.listed?'公开':'私密')+'  '+r.count+'/'+r.capacity+'  第 '+r.round+' 局  '+r.phase);
    const r=view.detail;
    if(!r)line('暂无房间');
    else{
      const m=r.match;
      if(m)line('地图 '+m.width/m.cell+'×'+m.height/m.cell+'   '+m.seconds+' 秒   存活 '+m.tanks.length+'   在场炮弹 '+m.balls.length+'   换图 '+r.ready+'/'+r.count);
      for(const p of r.players)line('  '+p.seat+'P  '+p.nick+'  '+p.state+'  击杀/死亡 '+p.kills+'/'+p.deaths+'  得分 '+p.score+'  '+p.weapon+'  ['+p.kinds.join('/')+']');
    }
    line('封禁  '+(server.bans.map((b,i)=>(i+1)+'. '+b.nick+' ('+kinds[b.kind]+')').join('   ')||'无'));
    instructions.forEach(line);
    if(note)line(note);
    else if(url)line('输入 gui 显示本机管理链接。');
    rl.setPrompt(pending?'确认 yes / 取消 no > ':'命令 > ');rl.prompt(true);
  }
  function run(req){
    path=fleet.command(req);note='操作已完成。';
  }
  function confirm(request,label){pending=request;note='确认'+label+'？';}
  function handle(text){
    if(pending){
      const req=pending;pending=null;
      if(text==='yes')run(req);else note='已取消。';
      return;
    }
    const [op,arg,...rest]=text.split(/\s+/);
    const latest=fleet.snapshot(path,room);
    const s=latest.servers.find(s=>s.path===path),r=view.detail;
    if(!s)throw Error('所选子服已被修改，请重新选择。');
    const settings={path,name:s.name,enabled:s.enabled,discovery:s.discovery,origins:s.origins};
    const edit=patch=>({action:'edit',path,settings:{...settings,...patch}});
    note='';
    switch(op){
      case '':case 'help':case 'refresh':break;
      case 'gui':note=url||'未启用网页管理';break;
      case 'use':
        if(!latest.servers.some(x=>x.path===arg))throw Error('找不到该子服。');
        path=arg;room=undefined;break;
      case 'room':{
        const target=s.rooms.find(x=>x.code===arg?.toUpperCase());
        if(!target)throw Error('找不到该房间。');
        room=target.id;break;
      }
      case 'add':run({action:'add',settings:{path:arg,name:rest.slice(0,-1).join(' '),origins:(rest.at(-1)||'').split(','),discovery:true,enabled:true}});break;
      case 'name':run(edit({name:[arg,...rest].join(' ')}));break;
      case 'path':confirm(edit({path:arg}),'更改路径并关闭此子服的房间');break;
      case 'origins':confirm(edit({origins:[arg,...rest].join('').split(',')}),'替换允许来源并断开已移除来源的玩家');break;
      case 'on':run(edit({enabled:true}));break;
      case 'off':confirm(edit({enabled:false}),'停用 '+path+' 并关闭全部房间');break;
      case 'discovery':
        if(!['on','off'].includes(arg))throw Error('请输入 discovery on 或 discovery off');
        run(edit({discovery:arg==='on'}));break;
      case 'delete':confirm({action:'delete',path},'删除 '+path+' 及其全部封禁记录');break;
      case 'close':
        if(!r)throw Error('没有选中房间。');
        confirm({action:'close',path,room},'关闭房间 '+r.code);break;
      case 'kick':case 'ban':{
        const p=r?.players.find(x=>x.seat===Number(arg));
        if(!p)throw Error('座位上没有玩家。');
        const kind=rest[0]??p.kinds[0];
        if(op==='ban'&&!p.kinds.includes(kind))throw Error('没有可用的对应标识。');
        confirm({action:op,path,room,player:p.id,kind},(op==='kick'?'踢出':'封禁'+kinds[kind]+' ')+p.nick);break;
      }
      case 'unban':{
        const b=view.servers.find(x=>x.path===path).bans[Number(arg)-1];if(!b)throw Error('找不到封禁记录。');
        confirm({action:op,path,ban:b.id},'解除 '+b.nick+' 的封禁');break;
      }
      default:throw Error('未知命令，输入 help 查看用法。');
    }
  }
  rl.on('line',input=>{
    if(input.trim()==='quit'&&!pending){void stop();return;}
    try{handle(input.trim());}catch(e){note='操作失败 · '+e.message;}
    paint();
  });
  rl.on('SIGINT',stop);
  const timer=tty?setInterval(()=>{if(!rl.line&&!pending)paint();},2000):null;
  rl.on('close',()=>clearInterval(timer));
  paint();return rl;
}
