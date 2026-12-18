import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';

const assets=typeof __ADMIN_ASSETS__==='undefined'
  ?Object.fromEntries(['index.html','app.js','style.css'].map(name=>[name,readFileSync(new URL('./admin/'+name,import.meta.url),'utf8')]))
  :__ADMIN_ASSETS__;
const mime={'/':'text/html','/app.js':'text/javascript','/style.css':'text/css'};

export function createAdmin(fleet){
  const token=randomBytes(32).toString('hex');
  const http=createServer(async(req,res)=>{
    const host='127.0.0.1:'+http.address().port;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
    const reply=(status,payload)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(payload));
    };
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return reply(403,{error:'仅限本机管理页面。'});
    if(req.method==='GET'&&Object.hasOwn(mime,req.url)){
      res.writeHead(200,{'Content-Type':mime[req.url]+'; charset=utf-8'});
      res.end(assets[req.url==='/'?'index.html':req.url.slice(1)]);return;
    }
    if(req.headers.authorization!=='Bearer '+token)return reply(401,{error:'请使用服务端终端中最新的管理链接登录。'});
    try{
      if(!req.url.startsWith('/'))return reply(404,{});
      const {pathname,searchParams}=new URL('http://'+host+req.url);
      if(req.method==='GET'&&pathname==='/api/state'){
        return reply(200,fleet.snapshot(searchParams.get('path'),searchParams.get('room')));
      }
      if(req.method!=='POST'||pathname!=='/api/command')return reply(404,{});
      if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'无效的请求来源或格式。'});
      const chunks=[];let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>65536)return reply(413,{error:'请求过大。'});
        chunks.push(chunk);
      }
      const path=fleet.command(JSON.parse(Buffer.concat(chunks).toString()));
      reply(200,{path});
    }catch(e){reply(400,{error:e.message});}
  });
  return {http,url:()=>'http://127.0.0.1:'+http.address().port+'/#'+token};
}
