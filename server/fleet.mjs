import {existsSync, readFileSync, renameSync, writeFileSync, rmSync} from 'node:fs';
import {isIP} from 'node:net';
import {randomBytes} from 'node:crypto';
import {createRealm,publicHttp} from './server.mjs';
import {MAX_REALM_PLAYERS,MAX_REALM_ROOMS} from '../packages/core/src/index.ts';

function requireValue(condition,message){if(!condition)throw Error(message);}
const pathPattern=/^\/[a-zA-Z0-9_-]{1,32}$/;
const validPath=path=>typeof path==='string'&&(path==='/'||pathPattern.test(path)&&!['/healthz','/ws'].includes(path));
function normalize(input,proxy){
  const {path,origins,name,enabled,discovery}=input;
  requireValue(validPath(path),'路径应为 / 或 /server1 这样的单段路径，保留 /ws 和 /healthz。');
  requireValue(typeof name==='string'&&name.trim()&&name.length<=40&&!/\p{C}/u.test(name),'请输入 1–40 字的子服名称。');
  requireValue(typeof enabled==='boolean'&&typeof discovery==='boolean','启用或发现设置无效。');
  requireValue(Array.isArray(origins)&&(!enabled||origins.length>0)&&origins.length<=64,'请填写 1–64 个允许的前端来源。');
  const allowed=origins.map(raw=>{
    try{
      if(typeof raw!=='string'||raw.length>512||!/^https?:\/\/[^\s/?#@*\\]+\/?$/i.test(raw))throw Error();
      const url=new URL(raw);
      if(proxy&&url.protocol!=='https:'||url.port==='0')throw Error();
      return url.origin;
    }catch{throw Error('来源应为完整的'+(proxy?' HTTPS ':' HTTP 或 HTTPS ')+'来源，只含协议、主机和可选端口，不含项目路径或通配符。');}
  });
  return {path,name:name.trim(),origins:[...new Set(allowed)],enabled,discovery};
}
function load(file,initial,proxy){
  const data=file&&existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{version:1,servers:[initial]};
  requireValue(data?.version===1&&Array.isArray(data.servers)&&data.servers.length>0&&data.servers.length<=32,'子服配置文件格式或版本错误。');
  const servers=new Map();
  for(const raw of data.servers){
    const config=normalize(raw,proxy);
    requireValue(!servers.has(config.path),'配置文件中存在重复路径。');
    const bans=raw.bans??[];
    requireValue(Array.isArray(bans)&&bans.every(b=>['device','ip','nick'].includes(b.kind)&&/^[0-9a-f]{64}$/.test(b.key)
      &&/^[0-9a-f]{16}$/.test(b.id)&&typeof b.nick==='string'&&Number.isFinite(b.at)),'封禁记录格式错误。');
    servers.set(config.path,{...config,bans});
  }
  requireValue(servers.has('/'),'配置文件缺少默认子服 /。');
  return servers;
}
function save(file,servers){
  if(!file)return;
  const tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
  try{
    writeFileSync(tmp,JSON.stringify({version:1,servers:[...servers.values()]},null,2)+'\n',{mode:0o600,flag:'wx'});
    renameSync(tmp,file);
  }catch(e){rmSync(tmp,{force:true});throw Error('未保存，检查配置文件目录及权限。'+e.code);}
}

// A tunnel's peer address belongs to the tunnel, not to the player.
// Only use the last address appended by an explicitly trusted proxy.
export function addressOf(req,proxy,trusted){
  const peer=req.socket.remoteAddress;
  if(!proxy)return peer;
  if(!trusted||peer!==trusted)return null;
  const address=req.headers['x-forwarded-for']?.split(',').at(-1).trim();
  if(!address||!isIP(address))return null;
  return isIP(address)===6?new URL('http://['+address+']/').hostname:address;
}
export function createFleet({initial,file,proxy=false,trusted,autoTick=true}){
  let configs=load(file,initial,proxy);
  const realms=new Map();
  const options={autoTick,clientIP:req=>addressOf(req,proxy,trusted)};
  const http=publicHttp(path=>realms.get(path));
  function activate(config){
    if(config.enabled)realms.set(config.path,createRealm(config,options));
  }
  for(const config of configs.values())activate(config);
  const retired=new Set();
  function retire(path,reason){
    const realm=realms.get(path);
    if(!realm)return;
    realms.delete(path);
    realm.shutdown(reason);
    // Allow close notifications to reach players before forcing termination.
    const task=new Promise(resolve=>setTimeout(resolve,150)).then(()=>realm.close());
    retired.add(task);task.finally(()=>retired.delete(task));
  }
  function update(old,next){
    const draft=new Map(configs);
    if(old&&old.path!==next?.path)draft.delete(old.path);
    if(next)draft.set(next.path,next);
    save(file,draft);
    configs=draft;
    if(old&&(!next?.enabled||old.path!==next.path))retire(old.path,'server_closed');
    if(next?.enabled){
      const running=realms.get(next.path);
      if(running)running.apply(next);
      else activate(next);
    }
  }
  function command(request){
    const {action,path,settings,ban}=request;
    const config=configs.get(path),realm=realms.get(path);
    if(action==='add'||action==='edit'){
      const next=normalize(settings,proxy);
      if(action==='add')requireValue(configs.size<32,'最多支持 32 个子服。');
      else requireValue(config,'子服不存在。');
      const old=action==='edit'?config:null;
      requireValue(!configs.has(next.path)||next.path===old?.path,'该路径已存在。');
      requireValue(!old||old.path!=='/'||next.path==='/','默认服路径不可变，可停用默认服。');
      update(old,{...next,bans:old?.bans??[]});
      return next.path;
    }
    requireValue(config,'子服不存在。');
    if(action==='delete'){
      requireValue(path!=='/'&&configs.size>1,'默认服不能删除，可将其停用。');
      update(config,null);return '/';
    }
    if(action==='unban'){
      requireValue(config.bans.some(b=>b.id===ban),'该封禁记录不存在。');
      update(config,{...config,bans:config.bans.filter(b=>b.id!==ban)});
    }else{
      requireValue(realm&&['kick','ban','close'].includes(action),'子服未启用或操作无效。');
      const entry=realm.moderate(request);
      if(entry)update(config,{...config,bans:[...config.bans,entry]});
    }
    return path;
  }
  function snapshot(path,room){
    const servers=Array.from(configs.values(),({bans,...config})=>{
      const realm=realms.get(config.path);
      const rooms=realm?.rooms()??[];
      return {...config,online:realm?.online()??0,maxPlayers:MAX_REALM_PLAYERS,
        rooms,maxRooms:MAX_REALM_ROOMS,bans:bans.map(({key,...record})=>record)};
    });
    const current=servers.find(s=>s.path===path)??servers[0];
    const selected=current.rooms.find(r=>r.id===room)??current.rooms[0];
    const detail=selected?realms.get(current.path).inspect(selected.id):null;
    return {servers,path:current.path,detail,proxy,trusted:!!trusted};
  }
  return {http,command,snapshot,async close(){
    const closed=new Promise(resolve=>http.listening?http.close(resolve):resolve());
    await Promise.all([...retired,...Array.from(realms.values(),r=>r.close()),closed]);
  }};
}
