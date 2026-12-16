import {readFile} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {isIP} from 'node:net';
import {makeServer} from './server.mjs';
const html=await readFile(new URL('../dist/index.html',import.meta.url)).catch(()=>{
  console.error('未找到 dist/index.html。先运行 npm run build。');process.exit(1);
});
const proxy=process.argv.includes('--proxy');
const port=proxy?4173:Number(process.env.PORT||4173);
if(!Number.isInteger(port)||port<1||port>65535){console.error('PORT 需要在 1 到 65535 之间');process.exit(1);}
const lan=process.argv.includes('--lan');
const bind=proxy?(process.env.TANK_BIND||'127.0.0.1'):lan?'0.0.0.0':'127.0.0.1';
if(proxy&&(lan||!isIP(bind)||bind==='0.0.0.0'||isIP(bind)===6)){
  console.error('公网接入模式默认只监听本机；跨机器转发时，TANK_BIND 必须是本机的一个固定 IPv4 地址。');process.exit(1);
}
const app=makeServer({html,proxy});
app.http.on('error',e=>{console.error('无法启动：'+e.message);process.exit(1);});
app.http.listen(port,bind,()=>{
  if(proxy)console.log('给转发使用的地址：http://'+bind+':'+port+'（玩家打开 HTTPS 域名）');
  else console.log('本机：http://localhost:'+port);
  if(lan){
    try {
      for(const group of Object.values(networkInterfaces()))for(const n of group??[]){
        if(n.family==='IPv4'&&!n.internal)console.log('局域网候选：http://'+n.address+':'+port);
      }
    }catch{
      console.warn('无法自动列出网卡地址，服务器已启动。可在系统网络设置手动查看局域网 IPv4。');
    }
  }
});
for(const s of ['SIGINT','SIGTERM'])process.once(s,async()=>{await app.close();process.exit();});

