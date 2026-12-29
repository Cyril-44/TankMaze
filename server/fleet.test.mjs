import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import WebSocket from 'ws';
import {createFleet,addressOf} from './fleet.mjs';
import {createAdmin} from './admin.mjs';

const a='https://a.example',b='https://b.example',c='https://c.example';
const settings=(path,origins=[a])=>({path,origins,name:'服 '+path,enabled:true,discovery:true});
async function start(file){
  const fleet=createFleet({file,proxy:true,initial:settings('/'),autoTick:false});
  fleet.http.listen(0,'127.0.0.1');await once(fleet.http,'listening');
  const host='127.0.0.1:'+fleet.http.address().port;
  async function connect(path,origin=a){
    const ws=new WebSocket('ws://'+host+path,{origin});
    const queue=[];
    ws.on('message',(data,binary)=>{if(!binary)queue.push(JSON.parse(data));});
    await once(ws,'open');
    async function wait(type){
      for(let n=0;n<250;n++){
        const i=queue.findIndex(m=>m.type===type);
        if(i>=0)return queue.splice(i,1)[0];
        await new Promise(r=>setTimeout(r,5));
      }
      throw Error('Timed out '+type);
    }
    return {ws,wait,send:(type,data={})=>ws.send(JSON.stringify({v:1,type,...data}))};
  }
  return {...fleet,connect,base:'http://'+host};
}

test('separate route, origins, room list, live edits and disable/rename/delete',async()=>{
 const f=await start();
 try{
   const cfg=settings('/server1',[a,b]);
   f.command({action:'add',settings:cfg});
   assert.throws(()=>f.command({action:'add',settings:cfg}));
   for(const path of ['/ws','/healthz','/a/b','/a?','//ws','/..','']){
     assert.throws(()=>f.command({action:'add',settings:settings(path)}));
   }
   for(const o of ['*','http://a.example','https://a.example/path','https://a.example@bad.example','null','https://*.example']){
     assert.throws(()=>f.command({action:'add',settings:settings('/invalid',[o])}));
   }
   for(const path of ['/ws','/server1/ws','/server1'])await assert.rejects(f.connect(path,c),/403/);
   await assert.rejects(f.connect('/ws',b),/403/);
   await assert.rejects(f.connect('/unknown/ws'),/404/);
   for(const path of ['/healthz','/server1/healthz'])assert.equal((await fetch(f.base+path)).status,200);
   for(const path of ['/','/server1','/api/state','/api/command','/server1/api/state'])assert.equal((await fetch(f.base+path)).status,404);
   const root=await f.connect('/ws'),one=await f.connect('/server1',b),two=await f.connect('/server1/ws');
   one.send('create',{listed:true,nick:'青山',packets:1});
   const {code}=await one.wait('joined');
   root.send('join',{code});assert.equal((await root.wait('error')).reason,'missing_room');
   root.send('ping',{list:true});assert.deepEqual((await root.wait('pong')).openRooms,[]);
   two.send('ping',{list:true});assert.equal((await two.wait('pong')).openRooms[0].code,code);
   two.send('join',{code});await two.wait('joined');await one.wait('snapshot');
   const before=f.snapshot(cfg.path).detail;
   assert.equal(before.players.length,2);assert.ok(before.match.walls.length);
   f.command({action:'edit',path:cfg.path,settings:{...cfg,name:'新名称',discovery:false}});
   assert.equal(f.snapshot(cfg.path).detail.id,before.id);
   f.command({action:'edit',path:cfg.path,settings:settings(cfg.path,[a])});
   assert.equal((await one.wait('error')).reason,'origin_removed');
   await two.wait('waiting');await assert.rejects(f.connect('/server1/ws',b),/403/);
   f.command({action:'edit',path:cfg.path,settings:{...cfg,enabled:false}});
   assert.equal((await two.wait('error')).reason,'server_closed');
   await assert.rejects(f.connect('/server1/ws'),/404/);
   f.command({action:'edit',path:cfg.path,settings:settings('/second')});
   await f.connect('/second');
   f.command({action:'delete',path:'/second'});
   assert.equal(f.snapshot().servers.length,1);
   root.send('ping');assert.equal((await root.wait('pong')).players,0);
 }finally{await f.close();}
});

test('400 players per realm: discovery, full server, isolation and seat reuse',async()=>{
 const f=await start();
 try{
   // Keep one 16-seat room open even when the realm reaches 400 players.
   const rooms=await Promise.all(Array.from({length:200},async(_,i)=>{
     const host=await f.connect('/ws');
     host.send('create',{listed:true,capacity:i===0?16:2});
     const {code}=await host.wait('joined');
     await host.wait('waiting');
     return {host,code};
   }));
   const probe=await f.connect('/ws');
   const list=async()=>{
     probe.send('ping',{list:true,maxSeats:16});
     return probe.wait('pong');
   };
   const before=await list();
   assert.equal(before.maxPlayers,400);
   assert.equal(before.maxSeats,16);
   assert.equal(before.openRooms.length,200);
   probe.send('create');
   assert.equal((await probe.wait('error')).reason,'server_full');

   const guests=await Promise.all(rooms.map(async({code})=>{
     const guest=await f.connect('/ws');
     guest.send('join',{code,maxSeats:16});
     await guest.wait('joined');
     return guest;
   }));
   const full=await list();
   assert.equal(full.players,400);
   assert.deepEqual(full.openRooms,[]);
   const [realm]=f.snapshot().servers;
   assert.equal(realm.online,realm.maxPlayers);
   assert.equal(realm.rooms.length,realm.maxRooms);
   const {host,code}=rooms[0];
   probe.send('join',{code,maxSeats:16});
   assert.equal((await probe.wait('error')).reason,'server_full');

   f.command({action:'add',settings:settings('/other')});
   const other=await f.connect('/other/ws');
   other.send('create');
   await other.wait('joined');
   guests[0].ws.close();
   await host.wait('waiting');
   const vacant=await list();
   assert.equal(vacant.players,399);
   assert.deepEqual(vacant.openRooms.map(r=>r.code),[code]);
   probe.send('join',{code,maxSeats:16});
   await probe.wait('joined');
   assert.deepEqual(f.snapshot().servers.map(s=>s.online),[400,1]);
 }finally{await f.close();}
});

test('kick is temporary, bans survive reboot in one realm, stale player actions cannot affect replacements',async()=>{
 const dir=mkdtempSync(resolve('.fleet-test-')),file=resolve(dir,'config.json');
 let f=await start(file);
 const device='1234'.repeat(8),path='/arena';
 try{
   f.command({action:'add',settings:settings(path)});
   const a=await f.connect(path),b=await f.connect(path);
   a.send('create',{nick:'房主'});const {code}=await a.wait('joined');
   b.send('join',{code,device,nick:'玩家'});await b.wait('joined');
   const r=f.snapshot(path).detail;
   const kick={action:'kick',path,player:r.players[1].id,room:r.id};
   f.command(kick);assert.equal((await b.wait('error')).reason,'kicked');
   const again=await f.connect(path);again.send('join',{device,code,nick:'改名'});await again.wait('joined');
   assert.throws(()=>f.command(kick));
   const p=f.snapshot(path).detail.players[1];
   assert.deepEqual(p.kinds,['device','nick']);
   assert.throws(()=>f.command({...kick,action:'ban',player:p.id,kind:'ip'}));
   f.command({...kick,action:'ban',player:p.id,kind:'device'});
   assert.equal((await again.wait('error')).reason,'banned');
   assert.ok(!readFileSync(file,'utf8').includes(device));
   await f.close();f=await start(file);
   const denied=await f.connect(path);
   denied.send('create',{device,nick:'又改名'});assert.equal((await denied.wait('error')).reason,'banned');
   const other=await f.connect('/ws');other.send('create',{device});await other.wait('joined');
   const ban=f.snapshot(path).servers.find(s=>s.path===path).bans[0];
   assert.ok(!ban.key);
   f.command({path,action:'unban',ban:ban.id});
   const ok=await f.connect(path);ok.send('create',{device});await ok.wait('joined');
   f.command({action:'close',path,room:f.snapshot(path).detail.id});
   assert.equal((await ok.wait('error')).reason,'room_closed');
   assert.equal(f.snapshot(path).detail,null);
 }finally{await f.close();rmSync(dir,{recursive:true,force:true});}
});

test('admin API requires the local origin, token and JSON mutations, separate from public port',async()=>{
 const f=await start(),admin=createAdmin(f);
 try{
   admin.http.listen(0,'127.0.0.1');await once(admin.http,'listening');
   const {origin,hash}=new URL(admin.url());
   const auth={Authorization:'Bearer '+hash.slice(1)};
   const res=await fetch(origin);
   assert.ok(!(await res.text()).includes(hash.slice(1)));
   assert.equal((await fetch(origin+'/api/state')).status,401);
   assert.equal((await fetch(origin+'/api/state',{headers:{...auth,Origin:c}})).status,403);
   assert.equal((await fetch(origin+'/api/state',{headers:auth})).status,200);
   const post=headers=>fetch(origin+'/api/command',{method:'POST',headers,body:JSON.stringify({action:'add',settings:settings('/test')})});
   const headers={...auth,'Content-Type':'application/json'};
   assert.equal((await post(headers)).status,403);
   assert.equal((await post({...auth,Origin:origin})).status,403);
   assert.equal((await post({...headers,Origin:c})).status,403);
   assert.equal((await post({...headers,Origin:origin})).status,200);
   assert.equal(f.snapshot().servers.length,2);
 }finally{admin.http.close();await f.close();}
});

test('proxy IP is used only when explicitly trusted and forwarding a valid last hop',()=>{
 const req={socket:{remoteAddress:'127.0.0.1'},headers:{'x-forwarded-for':'192.0.2.11, 198.51.100.8'}};
 assert.equal(addressOf(req,false),'127.0.0.1');
 assert.equal(addressOf(req,true),null);
 assert.equal(addressOf(req,true,'127.0.0.2'),null);
 assert.equal(addressOf(req,true,'127.0.0.1'),'198.51.100.8');
 req.headers['x-forwarded-for']='invalid';
 assert.equal(addressOf(req,true,'127.0.0.1'),null);
});

test('a new proxy can be configured from the GUI without permitting any origin first',async()=>{
 const f=createFleet({initial:{...settings('/',[]),enabled:false},proxy:true});
 try{
   assert.equal(f.snapshot().servers[0].enabled,false);
   assert.throws(()=>f.command({action:'edit',path:'/',settings:settings('/',[])}));
   f.command({action:'edit',path:'/',settings:settings('/')});
   assert.equal(f.snapshot().servers[0].enabled,true);
 }finally{await f.close();}
});

test('a failed configuration write cannot partially apply a live edit',async()=>{
 const dir=mkdtempSync(resolve('.fleet-test-'));
 const fleet=createFleet({file:resolve(dir,'missing','server.json'),initial:settings('/')});
 try{
   assert.throws(()=>fleet.command({action:'edit',path:'/',settings:settings('/',[b])}),/未保存/);
   assert.deepEqual(fleet.snapshot().servers[0].origins,[a]);
 }finally{await fleet.close();rmSync(dir,{recursive:true,force:true});}
});
