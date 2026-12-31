import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { CFG, makeMap } from '../packages/core/src/index.ts';
import { generateMaze } from '../packages/core/src/maze.ts';
import { makeServer } from './server.mjs';
function client(base,origin='http://127.0.0.1:5173'){
  const ws=new WebSocket(base.replace('http:','ws:')+'/ws',{origin});
  const queue=[];
  ws.on('message',(x,binary)=>queue.push(binary?x:JSON.parse(x)));
  const wait=async(predicate)=>{
    const until=Date.now()+2500;
    do{
      const i=queue.findIndex(predicate);
      if(i>=0)return queue.splice(i,1)[0];
      await new Promise(r=>setTimeout(r,4));
    }while(Date.now()<until);
    throw new Error('Timed out. Recent message types: '+queue.slice(-8).map(m=>m.type+'@'+m.round));
  };
  return {ws,queue,send:m=>ws.send(JSON.stringify({v:1,...m})),wait,
    open:new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);}),
    close:async()=>{if(ws.readyState===WebSocket.CLOSED)return;await new Promise(r=>{ws.once('close',r);ws.close();});}};
}
const pause=()=>new Promise(r=>setTimeout(r,24));
const is=(type)=>m=>m.type===type;
const state=(round)=>m=>m.type==='state'&&m.round===round;
const input=(seq,throttle,fire=false)=>({type:'input',seq,throttle,turn:0,fire});
test('two real sockets: invite, capacity, authority, input expiry, 10 scored rounds and disconnect',async()=>{
 let now=0;
 let mapNo=0;
 const selectMap=()=>{const m=++mapNo;return {...makeMap(5+m%4,4+m%3,[],[[1,2,1]],[
   {x:38,y:38,angle:0},{x:270,y:38,angle:Math.PI}]),seed:m,classic:true};};
 const app=makeServer({selectMap,pagesOrigin:'http://127.0.0.1:5173',autoTick:false,now:()=>now});
 await new Promise((resolve,reject)=>{app.http.once('error',reject);app.http.listen(0,'127.0.0.1',resolve);});
 const base='http://127.0.0.1:'+app.http.address().port;
 try {
   assert.equal((await fetch(base+'/')).status,404);
   assert.equal((await fetch(base+'/healthz')).status,200);
   assert.equal((await fetch(base+'/server/server.mjs')).status,404);
   const a=client(base),b=client(base),c=client(base);
   await Promise.all([a.open,b.open,c.open]);
   a.send({type:'create'});
   const aa=await a.wait(is('joined'));await a.wait(is('waiting'));
   assert.match(aa.code,/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
   assert.equal(aa.seat,0);
   b.send({type:'join',code:'short'});assert.equal((await b.wait(is('error'))).reason,'bad_code');
   b.send({type:'join',code:aa.code});
   assert.equal((await b.wait(is('joined'))).seat,1);
   const initial=await a.wait(state(1));assert.deepEqual(initial,await b.wait(state(1)));
   c.send({type:'join',code:aa.code});assert.equal((await c.wait(is('error'))).reason,'room_full');
   c.send({type:'state',result:0});assert.equal((await c.wait(is('error'))).reason,'invalid_message');
   a.send(input(9,2));assert.equal((await a.wait(is('error'))).reason,'invalid_input');
   const advance=n=>{for(let i=0;i<n;i++)app.step();};
   a.send(input(0,1)); await pause();advance(3);
   let view=await a.wait(m=>state(1)(m)&&m.game.tick>=3);
   assert.ok(view.game.tanks[0].x>initial.game.tanks[0].x);
   assert.equal(view.game.tanks[1].x,initial.game.tanks[1].x);
   const x=view.game.tanks[0].x;
   now+=501;advance(3);view=await a.wait(m=>state(1)(m)&&m.game.tick>=6);
   assert.equal(view.game.tanks[0].x,x);
   let oldSeed=initial.game.map.seed;
   for(let round=1;round<=10;round++){
     a.send(input(round===1?1:0,0,true));await pause();
     for(let j=0;j<8;j++){advance(90);await new Promise(r=>setTimeout(r,4));if(a.queue.some(m=>state(round)(m)&&m.game.result!==null))break;}
     const pending=m=>state(round)(m)&&m.game.settleAt!==null;
     const [pendingA,pendingB]=await Promise.all([a.wait(pending),b.wait(pending)]);
     assert.equal(pendingA.game.result,null);assert.equal(pendingB.game.settleAt,pendingA.game.settleAt);
     assert.equal(pendingA.game.score.reduce((x,y)=>x+y,0),round-1);
     const stop=m=>state(round)(m)&&m.game.result!==null;
     const [endA,endB]=await Promise.all([a.wait(stop),b.wait(stop)]);
     assert.equal(endA.game.result,endB.game.result);
     assert.deepEqual(endA.game.score,endB.game.score);
     assert.equal(endA.game.score.reduce((x,y)=>x+y,0),round);
     if(round===10)break;
     a.queue.length=0;b.queue.length=0;
     a.send({type:'ready'});const ready=await b.wait(m=>state(round)(m)&&m.ready===1);assert.equal(ready.round,round);
     if(round===1){advance(CFG.roundPauseTicks+2);}
     else b.send({type:'ready'});
     const next=await a.wait(state(round+1));assert.deepEqual(next,await b.wait(state(round+1)));
     assert.notDeepEqual(next.game.map.walls,endA.game.map.walls);
     assert.notEqual(next.game.map.seed,oldSeed);
     oldSeed=next.game.map.seed;
   }
   await b.close();
   await a.wait(is('waiting'));
   c.send({type:'join',code:aa.code});assert.equal((await c.wait(is('joined'))).seat,1);
   const resumed=await a.wait(state(11));assert.equal(resumed.game.result,null);
   for(let i=0;i<15;i++){advance(90);await new Promise(r=>setTimeout(r,4));}
   const hasCrate=m=>state(11)(m)&&m.game.arsenal.crates.length>0;
   const [crateA,crateC]=await Promise.all([a.wait(hasCrate),c.wait(hasCrate)]);
   assert.deepEqual(crateA.game.arsenal.crates,crateC.game.arsenal.crates);
   assert.ok(crateA.game.tick>=840&&crateA.game.tick<=1323);
   await Promise.all([a.close(),c.close()]);
   await pause();
   const d=client(base);await d.open;d.send({type:'join',code:aa.code});
   assert.equal((await d.wait(is('error'))).reason,'missing_room');await d.close();
   const outsider=client(base,'http://example.invalid');
   await assert.rejects(outsider.open,/403/);
 }finally{await app.close();}
});

test('Pages origin is exact; compact clients get one map per round, including rejoin',async()=>{
 const origin='https://wdwsy.github.io';
 const app=makeServer({pagesOrigin:origin,autoTick:false});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 try{
   await assert.rejects(client(base,'https://wdwsy.github.io.invalid').open,/403/);
   await assert.rejects(client(base,'http://wdwsy.github.io').open,/403/);
   await assert.rejects(client(base,'https://127.0.0.1:'+app.http.address().port).open,/403/);
   const probe=client(base,origin);await probe.open;
   probe.send({type:'ping'});
   assert.deepEqual(await probe.wait(is('pong')),{v:1,type:'pong',name:'TankMaze',players:0,rooms:0,maxPlayers:400});
   const a=client(base,origin),b=client(base,origin);
   await Promise.all([a.open,b.open]);
   a.send({type:'create',compact:true});
   const {code}=await a.wait(is('joined'));
   b.send({type:'join',code});await b.wait(is('joined'));
   probe.send({type:'ping'});
   assert.deepEqual(await probe.wait(is('pong')),{v:1,type:'pong',name:'TankMaze',players:2,rooms:1,maxPlayers:400});
   await probe.close();
   assert.ok((await a.wait(state(1))).game.map.walls.length);
   assert.ok((await b.wait(state(1))).game.map.walls.length);
   for(let i=0;i<6;i++)app.step();
   assert.equal((await a.wait(m=>state(1)(m)&&m.game.tick>0)).game.map,undefined);
   assert.ok((await b.wait(m=>state(1)(m)&&m.game.tick>0)).game.map);
   a.send({type:'ready'});b.send({type:'ready'});
   assert.ok((await a.wait(state(2))).game.map.walls.length);
   await b.close();
   await a.wait(is('waiting'));
   const c=client(base,origin);await c.open;
   c.send({type:'join',code,compact:true});await c.wait(is('joined'));
   assert.ok((await a.wait(state(3))).game.map.walls.length);
   assert.ok((await c.wait(state(3))).game.map.walls.length);
 }finally{await app.close();}
});

test('discovery is opt-in per room, hides full rooms, and can be disabled by operator',async()=>{
 for(const discovery of [true,false]){
  const app=makeServer({pagesOrigin:'http://127.0.0.1:5173',autoTick:false,discovery});
  await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+app.http.address().port;
  try{
   const a=client(base),b=client(base),probe=client(base),hidden=client(base);
   await Promise.all([a.open,b.open,probe.open,hidden.open]);
   async function listing(){
     probe.send({type:'ping',list:true});
     const msg=await probe.wait(is('pong'));assert.equal(msg.discovery,discovery);
     return msg.openRooms;
   }
   hidden.send({type:'create'});await hidden.wait(is('joined'));
   assert.deepEqual(await listing(),[]);
   a.send({type:'create',listed:true,name:'  周末  '});
   const {code}=await a.wait(is('joined'));await a.wait(is('waiting'));
   const expected=discovery?[{code,name:'周末'}]:[];
   assert.deepEqual(await listing(),expected);
   b.send({type:'join',code});await b.wait(is('joined'));
   assert.deepEqual(await listing(),[]);
   await b.close();await a.wait(is('waiting'));assert.deepEqual(await listing(),expected);
   await a.close();await pause();assert.deepEqual(await listing(),[]);
  }finally{await app.close();}
 }
});

test('16 seats: live joins, occupancy, input authority, spectators, refill and votes',async()=>{
 const app=makeServer({pagesOrigin:'http://127.0.0.1:5173',autoTick:false});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 try{
   const users=Array.from({length:17},()=>client(base)),host=users[0],extra=users[16];
   await Promise.all(users.map(p=>p.open));
   for(const capacity of [1,17,3.5,'8']){
     host.send({type:'create',capacity});assert.equal((await host.wait(is('error'))).reason,'invalid_message');
   }
   host.send({type:'create',listed:true,capacity:16,nick:'  北\n风  ',compact:true});
   const {code}=await host.wait(is('joined'));
   const listing=async maxSeats=>{
     extra.send({type:'ping',list:true,maxSeats});return (await extra.wait(is('pong'))).openRooms;
   };
   assert.deepEqual(await listing(2),[]);
   assert.deepEqual(await listing(16),[{name:'',code,players:1,capacity:16}]);
   extra.send({type:'join',code});assert.equal((await extra.wait(is('error'))).reason,'invalid_message');
   for(let i=1;i<16;i++){
     users[i].send({type:'join',maxSeats:16,code,nick:'用户'+i,compact:true});
     assert.equal((await users[i].wait(is('joined'))).seat,i);
   }
   const full=await users[15].wait(is('roster'));
   assert.ok(full.players.every(p=>p.playing));assert.equal(full.players[0].nick,'北风');
   assert.deepEqual(await listing(16),[]);
   extra.send({type:'join',code,maxSeats:16});assert.equal((await extra.wait(is('error'))).reason,'room_full');
   const first=await users[15].wait(state(1));
   assert.equal(first.game.tanks.filter(t=>t.alive).length,16);
   assert.equal(new Set(first.game.tanks.map(t=>t.x+','+t.y)).size,16);
   users[15].send(input(1,1,true));await pause();
   for(let i=0;i<3;i++)app.step();
   const moved=await host.wait(m=>state(1)(m)&&m.game.tick===3);
   assert.equal(moved.ack[15],1);assert.ok(moved.game.balls.some(b=>b.owner===15));
   assert.equal(moved.game.map,undefined);
   await users[4].close();
   await host.wait(m=>is('roster')(m)&&m.players.filter(Boolean).length===15&&!m.players[4]);
   assert.deepEqual(await listing(16),[{name:'',code,players:15,capacity:16}]);
   extra.send({type:'join',maxSeats:16,code,nick:'新手'});
   assert.equal((await extra.wait(is('joined'))).seat,4);
   assert.equal((await extra.wait(is('roster'))).players[4].playing,false);
   const view=await extra.wait(state(1));
   assert.equal(view.game.tanks[4].alive,false);assert.equal(view.game.score[4],0);
   extra.send(input(1,1,true));
   for(let i=0;i<16;i++)if(i!==4)users[i].send({type:'ready'});
   const votes=await extra.wait(m=>state(1)(m)&&m.ready===15);
   assert.equal(votes.ack[4],-1);extra.send({type:'ready'});
   const next=await extra.wait(state(2));assert.ok(next.game.tanks.every(t=>t.alive));
   assert.equal((await extra.wait(is('roster'))).players[4].playing,true);
   assert.deepEqual(next,await host.wait(state(2)));
 }finally{await app.close();}
});

test('FFA scores stay with connected players and cannot be inherited by replacements',async()=>{
 const selectMap=()=>({...makeMap(5,4,[],[],[
   {x:38,y:38,angle:0},{x:190,y:38,angle:0},{x:342,y:266,angle:0},{x:38,y:266,angle:0}
 ]),classic:true,playableCells:Array.from({length:20},(_,i)=>i)});
 const app=makeServer({pagesOrigin:'http://127.0.0.1:5173',autoTick:false,selectMap});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 try{
   const [a,b,c,d,e]=Array.from({length:5},()=>client(base));
   await Promise.all([a,b,c,d,e].map(p=>p.open));
   a.send({type:'create',capacity:4});
   const {code}=await a.wait(is('joined'));
   const join=async p=>{p.send({type:'join',code,maxSeats:16});return p.wait(is('joined'));};
   await join(b);await join(c);
   a.send(input(1,0,true));await pause();
   const advance=n=>{for(let i=0;i<n;i++)app.step();};
   advance(90);
   const hit=await b.wait(m=>state(1)(m)&&m.game.tick===90);
   assert.deepEqual(hit.game.tanks.map(t=>t.alive),[true,false,true,false]);
   assert.equal(hit.game.settleAt,null);
   assert.deepEqual(hit.game.stats,[{kills:1,deaths:0},{kills:0,deaths:1},{kills:0,deaths:0},null]);
   await join(d);assert.equal((await d.wait(is('roster'))).players[3].playing,false);
   await c.close();await d.wait(m=>is('roster')(m)&&!m.players[2]);
   advance(CFG.lastStandTicks+2);
   const end=m=>state(1)(m)&&m.game.result===0;
   const scored=await a.wait(end);
   assert.deepEqual(scored.game.score,[1,0,0,0]);
   assert.deepEqual(scored.game.score,(await d.wait(end)).game.score);
   advance(CFG.roundPauseTicks);
   const next=await d.wait(state(2));assert.equal(next.game.tanks[3].alive,true);
   assert.deepEqual(next.game.score,[1,0,0,0]);
   assert.deepEqual(next.game.stats,[{kills:1,deaths:0},{kills:0,deaths:1},null,{kills:0,deaths:0}]);
   await a.close();await d.wait(m=>is('roster')(m)&&!m.players[0]);
   assert.equal((await join(e)).seat,0);
   const replacement=await e.wait(state(2));
   assert.deepEqual(replacement.game.score,[0,0,0,0]);
   assert.equal(replacement.game.stats[0],null);
   b.send({type:'ready'});d.send({type:'ready'});e.send({type:'ready'});
   assert.deepEqual((await e.wait(state(3))).game.stats[0],{kills:0,deaths:0});
 }finally{await app.close();}
});

test('room chat and radio use trusted seats, isolate rooms and limit bursts without blocking input',async()=>{
 let now=0;
 const app=makeServer({pagesOrigin:'http://127.0.0.1:5173',autoTick:false,now:()=>now});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 try{
   const [a,b,c,d]=Array.from({length:4},()=>client(base));
   await Promise.all([a,b,c,d].map(p=>p.open));
   a.send({type:'create',capacity:8});const room=await a.wait(is('joined'));
   assert.equal(room.chat,true);
   c.send({type:'create'});const other=await c.wait(is('joined'));
   d.send({type:'join',code:other.code});await d.wait(state(1));
   b.send({type:'chat',text:'hi',code:room.code});assert.equal((await b.wait(is('error'))).reason,'not_playing');
   b.send({type:'join',code:room.code,maxSeats:16});await b.wait(state(1));
   for(const text of [null,{},' \n\t ','\u202e','字'.repeat(121)]){
     a.send({type:'chat',text});assert.equal((await a.wait(is('error'))).reason,'invalid_chat');
   }
   for(const id of ['1',1.5,-1,0,9]){
     a.send({type:'radio',id});assert.equal((await a.wait(is('error'))).reason,'invalid_chat');
   }
   a.send({type:'chat',seat:1,nick:'Fake',code:other.code,text:'  你好\n\u202e朋友 <b>  '});
   const sent=await a.wait(is('chat'));
   assert.deepEqual(sent,{v:1,type:'chat',seat:0,text:'你好 朋友 <b>'});
   assert.deepEqual(sent,await b.wait(is('chat')));
   a.send({type:'radio',id:4,text:'forged',seat:1});
   assert.deepEqual(await b.wait(is('radio')),{v:1,type:'radio',seat:0,id:4});
   a.send({type:'chat',text:'a'});a.send({type:'radio',id:2});a.send({type:'chat',text:'b'});
   assert.deepEqual(await a.wait(is('error')),{v:1,type:'error',reason:'chat_limit',draft:'b'});
   b.send({type:'radio',id:8});await a.wait(m=>is('radio')(m)&&m.seat===1);
   a.send(input(7,1));await pause();for(let i=0;i<3;i++)app.step();
   await b.wait(m=>state(1)(m)&&m.ack[0]===7);
   now=5000;a.send({type:'chat',text:'恢复'});
   await b.wait(m=>is('chat')(m)&&m.text==='恢复');
   for(const p of [c,d])assert.equal(p.queue.some(m=>is('chat')(m)||is('radio')(m)),false);
 }finally{await app.close();}
});

test('packet peers match legacy authority through joins, input expiry, votes, resync and fallback',async()=>{
 const {PacketPlayer,encodeInputPacket,decodeStepPacket}=await import('../packages/core/src/packets.ts');
 let now=0;
 const selectMap=()=>({...makeMap(10,6,[],[],[
   {x:114,y:114,angle:0},{x:570,y:342,angle:0},{x:38,y:418,angle:0},{x:722,y:38,angle:0}
 ]),classic:true,playableCells:Array.from({length:60},(_,i)=>i)});
 const app=makeServer({selectMap,pagesOrigin:'http://127.0.0.1:5173',autoTick:false,now:()=>now});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 const advance=n=>{for(let i=0;i<n;i++)app.step();};
 try{
   const [a,b,c]=Array.from({length:3},()=>client(base));
   await Promise.all([a.open,b.open,c.open]);
   a.send({type:'create',capacity:4,compact:true,packets:1});
   const {code,packets}=await a.wait(is('joined'));assert.equal(packets,1);
   b.send({type:'join',code,maxSeats:16});
   let start=await a.wait(is('snapshot')),player=new PacketPlayer(start);
   assert.deepEqual(start.game,(await b.wait(state(1))).game);
   const binary=m=>Buffer.isBuffer(m);
   a.ws.send(Uint8Array.of(1,255,0,0,0,1));
   assert.equal((await a.wait(is('error'))).reason,'invalid_message');
   a.ws.send(encodeInputPacket(7,input(7,1,true)));
   a.ws.send(encodeInputPacket(6,input(6,0)));
   await pause();advance(3);
   const report=await b.wait(m=>state(1)(m)&&m.game.tick===3);
   const frame=await a.wait(binary);assert.equal(frame.length,17);assert.equal(report.ack[0],7);
   assert.deepEqual(JSON.parse(JSON.stringify(player.apply(frame).game)),report.game);
   now=501;advance(3);
   const expired=await a.wait(binary);
   assert.deepEqual(Array.from(decodeStepPacket(expired).changes),[0,0]);
   player.apply(expired);
   c.send({type:'join',code,maxSeats:16,packets:1,compact:true});
   const [update,late]=await Promise.all([a.wait(is('snapshot')),c.wait(is('snapshot'))]);
   assert.equal(update.game.map,undefined);assert.deepEqual(late.game.map,start.game.map);
   player=new PacketPlayer(late);
   a.send({type:'ready'});const vote=await c.wait(binary);
   assert.equal(player.apply(vote).ready,1);
   b.send({type:'ready'});c.send({type:'ready'});
   const round2=m=>is('snapshot')(m)&&m.round===2;
   start=await a.wait(round2);await c.wait(round2);assert.ok(start.game.map);
   assert.deepEqual(start.game,(await b.wait(state(2))).game);
   a.send({type:'resync'});assert.ok((await a.wait(round2)).game.map);
   a.send({type:'resync'});assert.ok((await a.wait(state(2))).game.map);
   advance(6);
   assert.equal((await a.wait(m=>state(2)(m)&&m.game.tick===6)).game.map,undefined);
   const next=await c.wait(m=>binary(m)&&decodeStepPacket(m).round===2);
   assert.equal(new PacketPlayer(start).apply(next).game.tick,6);
   await b.close();await a.close();await c.wait(is('waiting'));
   const d=client(base);await d.open;d.send({type:'join',code,maxSeats:16,packets:1});
   const resumed=await c.wait(m=>is('snapshot')(m)&&m.round===3);
   assert.ok(resumed.game.map);assert.equal(resumed.game.tick,0);
 }finally{await app.close();}
});

test('real rooms use unfiltered random maps shared by Packet and JSON clients on every start',async()=>{
 const app=makeServer({pagesOrigin:'http://127.0.0.1:5173',autoTick:false});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 try{
   for(const capacity of [2,8,16]){
     const a=client(base);let b=client(base);
     await Promise.all([a.open,b.open]);
     a.send({type:'create',capacity,packets:1,compact:true});
     const {code}=await a.wait(is('joined'));await a.wait(is('waiting'));
     b.send({type:'join',code,maxSeats:16,compact:true});
     for(let round=1;round<=8;round++){
       if(round===5){
         await b.close();await a.wait(is('waiting'));
         b=client(base);await b.open;
         b.send({type:'join',code,maxSeats:16,compact:true});
       }else if(round>1){
         a.send({type:'ready'});b.send({type:'ready'});
       }
       const {game:{map}}=await a.wait(m=>m.type==='snapshot'&&m.round===round);
       const other=await b.wait(m=>state(round)(m)&&m.game.map);
       assert.deepEqual(map,other.game.map);
       assert.equal(map.spawns.length,capacity);
       assert.deepEqual(map,JSON.parse(JSON.stringify(generateMaze(map.seed,capacity))));
     }
     await Promise.all([a.close(),b.close()]);
   }
 }finally{await app.close();}
});

test('seeded and legacy peers share a map, late joins get snapshots and recovery is per peer',async()=>{
 const {decodeRoundPacket,ROUND_PACKET}=await import('../packages/core/src/round-packet.ts');
 const app=makeServer({pagesOrigin:'http://127.0.0.1:5173',autoTick:false});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 const seeded={packets:1,seedVersion:1,maxSeats:16};
 const start=m=>Buffer.isBuffer(m)&&m[0]===ROUND_PACKET;
 try{
   const [a,b,c]=[client(base),client(base),client(base)];
   await Promise.all([a.open,b.open,c.open]);
   a.send({type:'create',capacity:4,...seeded});
   const {code}=await a.wait(is('joined'));
   b.send({type:'join',code,packets:1,maxSeats:16});
   const snap=await b.wait(is('snapshot'));
   assert.deepEqual(decodeRoundPacket(await a.wait(start)),snap);
   await a.wait(is('roster'));
   app.step();app.step();app.step();
   c.send({type:'join',code,...seeded});
   const late=await c.wait(is('snapshot'));
   assert.equal(late.game.tick,3);assert.deepEqual(late.game.map,snap.game.map);
   await a.wait(is('roster'));await a.wait(is('snapshot'));await b.wait(is('snapshot'));
   for(const p of [a,b,c])p.send({type:'ready'});
   const next=await b.wait(is('snapshot'));
   assert.deepEqual(decodeRoundPacket(await a.wait(start)),next);
   assert.deepEqual(decodeRoundPacket(await c.wait(start)),next);
   assert.equal(a.queue.some(is('roster')),false);
   a.send({type:'resync',fullMap:true});
   assert.deepEqual(await a.wait(is('snapshot')),next);
   for(const p of [a,b,c])p.send({type:'ready'});
   const final=await a.wait(is('snapshot'));
   assert.equal(final.round,3);
   assert.deepEqual(decodeRoundPacket(await c.wait(start)),final);
 }finally{await app.close();}
});

test('voice signalling is opt-in, private to two room members and bound to the current seat occupant',async()=>{
 const app=makeServer({pagesOrigin:'http://127.0.0.1:5173',autoTick:false});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 const clients=Array.from({length:6},()=>client(base));
 const [a,b,c,other,legacy,replacement]=clients;
 try{
   await Promise.all(clients.map(p=>p.open));
   a.send({type:'create',capacity:4,voice:1});
   const {code,voice}=await a.wait(is('joined'));
   assert.equal(voice,1);
   const join={type:'join',code,maxSeats:16,voice:1};
   b.send(join);await b.wait(is('joined'));
   c.send(join);await c.wait(is('joined'));
   other.send({type:'create',voice:1});
   const outsider=(await other.wait(is('voiceRoster'))).members[0];
   legacy.send({...join,voice:undefined});
   assert.equal((await legacy.wait(is('joined'))).voice,undefined);
   const [sender,receiver]=(await a.wait(m=>m.type==='voiceRoster'&&m.members.length===3)).members;
   assert.ok(!sender.ready&&!receiver.ready);
   const candidate='candidate:42 1 udp 100 192.0.2.1 54321 typ host';
   const ice={type:'voice',to:receiver.id,kind:'ice',data:candidate};
   a.send(ice); // Neither peer has enabled a microphone yet.
   a.send({type:'voiceReady'});
   await b.wait(m=>m.type==='voiceRoster'&&m.members[0].ready);
   a.send({...ice,to:outsider.id});
   a.send({...ice,data:candidate.replace('host','relay')});
   a.send({...ice,kind:'offer',data:'v=0\r\nm=video 9 RTP/AVP 0\r\n'});
   const sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=x-'+ 'x'.repeat(1200)+'\r\n';
   a.send({...ice,kind:'offer',data:sdp,from:outsider.id,extra:'ignored'});
   assert.deepEqual(await b.wait(is('voice')),{v:1,type:'voice',from:sender.id,kind:'offer',data:sdp});
   b.send({...ice,to:sender.id,kind:'answer',data:sdp});
   assert.equal((await a.wait(is('voice'))).from,receiver.id);
   a.send(ice);assert.equal((await b.wait(is('voice'))).data,candidate);
   a.send({type:'chat',text:'x'.repeat(1050)});
   assert.equal((await a.wait(is('error'))).reason,'invalid_message');
   await b.close();
   await a.wait(m=>m.type==='voiceRoster'&&m.members.length===2&&m.members[1].seat===2);
   replacement.send(join);
   const fresh=(await replacement.wait(is('voiceRoster'))).members[1];
   assert.equal(fresh.seat,receiver.seat);assert.notEqual(fresh.id,receiver.id);
   a.send(ice);
   a.send({...ice,to:fresh.id,data:candidate.replace('42','55')});
   assert.equal((await replacement.wait(is('voice'))).data,candidate.replace('42','55'));
   for(const p of [legacy,c,other])assert.equal(p.queue.some(is('voice')),false);
   assert.equal(legacy.queue.some(is('voiceRoster')),false);
 }finally{await app.close();}
});

test('a full voice room can exchange 15 offers and trickle ICE without starving game inputs',async()=>{
 const app=makeServer({pagesOrigin:'http://127.0.0.1:5173',autoTick:false,now:()=>0});
 await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+app.http.address().port;
 const clients=Array.from({length:16},()=>client(base)),[a,...others]=clients;
 try{
   await Promise.all(clients.map(p=>p.open));
   a.send({type:'create',capacity:16,voice:1});
   const {code}=await a.wait(is('joined'));
   a.send({type:'voiceReady'});
   for(const p of others)p.send({type:'join',code,maxSeats:16,voice:1});
   const {members}=await a.wait(m=>m.type==='voiceRoster'&&m.members.length===16);
   const data='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=x-'+ 'x'.repeat(1800)+'\r\n';
   for(const {id:to} of members.slice(1)){
     a.send({type:'voice',kind:'offer',to,data});
     for(let i=0;i<12;i++)a.send({type:'voice',kind:'ice',to,data:'candidate:'+i+' 1 udp 42 192.0.2.1 54321 typ host'});
   }
   a.send(input(5,1,false));a.send({type:'ping'});await a.wait(is('pong'));
   for(const p of others){
     await p.wait(m=>m.kind==='ice'&&m.data.startsWith('candidate:11 '));
     assert.equal(p.queue.filter(is('voice')).length,12);
   }
   assert.equal(a.ws.readyState,WebSocket.OPEN);
   assert.equal(a.queue.some(is('error')),false);
 }finally{await app.close();}
});
