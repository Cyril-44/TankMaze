import {isIP} from 'node:net';
import {makeServer} from './server.mjs';

const args=process.argv.slice(2);
const proxy=args[0]==='--proxy';
if(args.length>2||(args.length&&!proxy)){
  console.error('用法：node host.mjs [--proxy https://前端域名]');process.exit(1);
}
const port=Number(process.env.PORT || 4173);
const bind=process.env.TANK_BIND || '127.0.0.1';
const name=process.env.TANK_SERVER_NAME?.trim().slice(0,40) || '坦克迷宫';
if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT 必须是 1–65535 的整数');
if(isIP(bind)!==4||bind==='0.0.0.0')throw Error('TANK_BIND 请指定本机的一个 IPv4 地址');
const source=args[1] || process.env.TANK_PAGES_ORIGIN || (proxy?'':'http://127.0.0.1:5173');
let origin;
try{
  const url=new URL(source);
  if(!(url.protocol==='https:'||(!proxy&&url.protocol==='http:'))||
     url.pathname!=='/'||url.username||url.password||url.search||url.hash)throw Error();
  origin=url.origin;
}catch{
  console.error('请设置 TANK_PAGES_ORIGIN，例如 https://wdwsy.github.io（公网必须用 HTTPS，不含项目路径）');
  process.exit(1);
}
const discovery=process.env.TANK_DISCOVERY!=='0';
const app=makeServer({pagesOrigin:origin,name,discovery});
console.log('公开房间发现：'+(discovery?'开启':'关闭'));
app.http.on('error',e=>{console.error('无法启动：'+e.message);process.exit(1);});
app.http.listen(port,bind,()=>{
  console.log(name+' · 联机后端\n允许前端来源：'+origin+'\n健康检查：http://'+bind+':'+port+'/healthz');
  console.log(proxy?'花生壳回源：http://'+bind+':'+port+'（保留 /ws 和 Origin）':'联机地址：ws://'+bind+':'+port+'/ws');
});
for(const s of ['SIGINT','SIGTERM'])process.once(s,async()=>{await app.close();process.exit();});
