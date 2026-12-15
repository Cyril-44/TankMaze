import {readFile} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {makeServer} from './server.mjs';
const html=await readFile(new URL('../dist/index.html',import.meta.url)).catch(()=>{
  console.error('未找到 dist/index.html。先运行 npm run build。');process.exit(1);
});
const port=Number(process.env.PORT||4173);
if(!Number.isInteger(port)||port<1||port>65535){console.error('PORT 需要在 1 到 65535 之间');process.exit(1);}
const lan=process.argv.includes('--lan');
const app=makeServer({html});
app.http.on('error',e=>{console.error('无法启动：'+e.message);process.exit(1);});
app.http.listen(port,lan?'0.0.0.0':'127.0.0.1',()=>{
  console.log('本机：http://localhost:'+port);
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

