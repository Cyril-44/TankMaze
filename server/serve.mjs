import {isIP} from 'node:net';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {createFleet} from './fleet.mjs';
import {createAdmin} from './admin.mjs';
import {openTui} from './tui.mjs';

const env=process.env,args=process.argv.slice(2);
const proxy=args.includes('--proxy'),tui=args.includes('--tui'),gui=!args.includes('--no-gui');
const positional=args.filter(a=>!['--proxy','--tui','--gui','--no-gui'].includes(a));
if(args.includes('--help')||positional.length>Number(proxy)||positional.some(a=>a.startsWith('--'))){
  console.log('用法：node host.mjs [--proxy [https://前端域名]] [--tui] [--gui | --no-gui]');
  process.exit(args.includes('--help')?0:1);
}
const port=Number(env.PORT||4173),bind=env.TANK_BIND||'127.0.0.1';
const adminPort=Number(env.TANK_ADMIN_PORT??(port===4173?4174:0));
const file=env.TANK_CONFIG||fileURLToPath(new URL('./tank-server.json',import.meta.url));
const origin=positional[0]||env.TANK_PAGES_ORIGIN||(proxy?'':'http://127.0.0.1:5173');
const initial={path:'/',name:env.TANK_SERVER_NAME?.trim().slice(0,40)||'TankMaze',
  origins:origin?[origin]:[],
  discovery:env.TANK_DISCOVERY!=='0',enabled:!!origin};
const listen=(http,port,ip)=>new Promise((resolve,reject)=>{
  http.once('error',reject);
  http.listen(port,ip,()=>{http.off('error',reject);resolve();});
});
let fleet,admin,terminal,closing=false;
async function stop(){
  if(closing)return;
  closing=true;terminal?.close();
  admin?.http.close();admin?.http.closeAllConnections();
  await fleet?.close();
}
try{
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT 必须是 1–65535 的整数');
  if(isIP(bind)!==4||bind==='0.0.0.0')throw Error('TANK_BIND 请指定本机的一个 IPv4 地址');
  if(env.TANK_TRUST_PROXY&&(!proxy||!isIP(env.TANK_TRUST_PROXY)))throw Error('TANK_TRUST_PROXY 仅用于 --proxy，须指定单个可信代理 IP。');
  const existing=existsSync(file);
  if(!existing&&!origin&&!gui&&!tui)throw Error('首次启动请指定 --proxy https://前端域名 或设置 TANK_PAGES_ORIGIN。');
  fleet=createFleet({file,initial,proxy,trusted:env.TANK_TRUST_PROXY});
  await listen(fleet.http,port,bind);
  if(gui){
    admin=createAdmin(fleet);
    try{await listen(admin.http,adminPort,'127.0.0.1');}
    catch(e){
      if(e.code!=='EADDRINUSE'||env.TANK_ADMIN_PORT!==undefined)throw e;
      await listen(admin.http,0,'127.0.0.1');
    }
  }
  const url='http://'+bind+':'+port;
  const servers=fleet.snapshot().servers;
  const first=servers.find(s=>s.enabled);
  const health=first?url+(first.path==='/'?'':first.path)+'/healthz':'尚未启用子服，请在管理界面设置前端来源并启用。';
  console.log('TankMaze · 联机后端'+(proxy?' · 花生壳回源 '+url:'')+'\n健康检查：'+health);
  console.log('配置：'+file+(existing?'（已加载，优先于初始参数）':'（首次修改后写入）'));
  for(const s of servers)console.log(s.enabled?'●':'○',s.path,s.name,'允许来源',s.origins.join(' '));
  if(admin)console.log('本机管理（请勿分享）：'+admin.url());
  if(tui)terminal=openTui(fleet,stop,admin?.url());
  for(const sig of ['SIGINT','SIGTERM'])process.once(sig,stop);
}catch(e){
  console.error('无法启动：'+e.message);process.exitCode=1;await stop();
}
