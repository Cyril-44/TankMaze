import {encodeRoundPacket,SEED_VERSION} from '../packages/core/src/round-packet.ts';
import { PACKET_VERSION, PacketStream, decodeInputPacket } from '../packages/core/src/packets.ts';
import { flashStep } from '../packages/core/src/classic-motion.ts';
import { validSignal } from '../packages/core/src/voice.ts';
import { cleanChat, validRadio } from '../packages/core/src/comms.ts';
import { createServer } from 'node:http';
import { randomInt, randomBytes, createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { WebSocketServer, WebSocket } from 'ws';
import { CFG, DT, HZ, MAX_REALM_PLAYERS, MAX_REALM_ROOMS, MAX_ROOM_PLAYERS, idle, newGame, newClassicRound, tick } from '../packages/core/src/index.ts';
import { generateMaze, openSpawn } from '../packages/core/src/maze.ts';

const V=1, ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const codePattern=/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;
const seed=()=>randomBytes(4).readUInt32LE();
const zero=()=>({...idle,at:-Infinity,seq:-1});
// One public listener. Only the exact game and health routes are forwarded.
export function publicHttp(resolve){
  const http=createServer((req,res)=>{
    const path=req.url.split('?')[0];
    if(req.method==='GET'&&!path.startsWith('//')&&path.endsWith('/healthz')&&resolve(path.slice(0,-8)||'/')){
      res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('ok');return;
    }
    res.writeHead(404,{'Content-Type':'text/plain'});res.end('Not found');
  });
  http.on('upgrade',(req,socket,head)=>{
    const path=req.url;
    const route=path.endsWith('/ws')?path.slice(0,-3)||'/':path;
    const realm=resolve(route);
    if(!realm||path==='/'||path.startsWith('//')){
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');return;
    }
    realm.upgrade(req,socket,head);
  });
  return http;
}

// Standalone host used by embedders and the protocol tests.
export function makeServer({name='TankMaze',pagesOrigin,discovery=true,...options}={}){
  if(!pagesOrigin)throw Error('Missing frontend origin');
  const realm=createRealm({name,origins:[pagesOrigin],discovery,bans:[]},options);
  const http=publicHttp(path=>path==='/'?realm:null);
  return {http,step:realm.step,async close(){
    await realm.close();
    if(http.listening)await new Promise(resolve=>http.close(resolve));
  }};
}

const hash=value=>createHash('sha256').update(value).digest('hex');
const uniqueId=()=>randomBytes(8).toString('hex');
export function createRealm(config,{autoTick=true,now=()=>performance.now(),selectMap=generateMaze,
  clientIP=req=>req.socket.remoteAddress}={}){
  const rooms=new Map(), sessions=new Map();
  const wss=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
  function upgrade(req,socket,head){
    const origin=req.headers.origin;
    if(!config.origins.includes(origin)){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
    if(sessions.size>=MAX_REALM_PLAYERS+8){socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');return;}
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,origin,clientIP(req)));
  }
  const sendFrame=(ws,frame)=>{
    if(ws?.readyState!==WebSocket.OPEN)return;
    if(ws.bufferedAmount>256*1024){ws.close(1013,'Slow connection');return;}
    ws.send(frame);
  };
  const send=(ws,m)=>sendFrame(ws,JSON.stringify({v:V,...m}));
  const sendAll=(r,m)=>{for(const s of r.seats)if(s)send(s.ws,m);};
  const count=r=>r.seats.filter(Boolean).length;
  const online=()=>Array.from(sessions.values()).filter(s=>s.room).length;
  const waiting=r=>sendAll(r,{type:'waiting',players:count(r),capacity:r.seats.length});
  // A seat is stable across rounds. Empty seats never get a live tank.
  const roster=r=>{
    const text=JSON.stringify({v:V,type:'roster',players:r.seats.map((p,i)=>p&&{
      nick:p.nick,playing:r.playing.has(i)
    })});
    for(const s of r.seats)if(s){
      if(!s.seeded||s.lastRoster!==text)sendFrame(s.ws,text);
      s.lastRoster=text;
    }
  };
  const flush=r=>{
    const bytes=r.stream?.flush(r.game,r.round,r.ready.size);
    if(bytes)for(const s of r.seats)if(s?.packets)sendFrame(s.ws,bytes);
  };
  // Roster changes alter seats outside tick(). Establish a fresh baseline.
  const sync=(r,starting)=>{
    if(!r.seats.some(s=>s?.packets)){r.stream=null;return;}
    r.stream??=new PacketStream();
    const packet=r.stream.snapshot(r.game,r.round,r.ready.size);
    const seedFrame=starting&&r.seats.some(s=>s?.seeded)?encodeRoundPacket(r.game,r.round):null;
    let full,compact;
    for(const s of r.seats)if(s?.packets){
      if(seedFrame&&s.seeded)sendFrame(s.ws,seedFrame);
      else if(s.mapRound===r.round){
        compact??=JSON.stringify({...packet,game:{...packet.game,map:undefined}});
        sendFrame(s.ws,compact);
      }else sendFrame(s.ws,full??=JSON.stringify(packet));
      s.mapRound=r.round;
    }
  };
  const state=(r,reset=false,starting=false)=>{
    if(reset)sync(r,starting);
    if(!r.seats.some(s=>s&&!s.packets)){r.events=[];return;}
    const {map,...live}=r.game;
    const common={type:'state',round:r.round,ready:r.ready.size,ack:r.seats.map(s=>s?.input.seq??-1)};
    const data={...live,events:r.events};
    // All clients share a snapshot. Serialize at most once per map variant.
    let full,compact;
    for(const s of r.seats){
      if(!s||s.packets)continue;
      const needsMap=!s.compact||s.mapRound!==r.round;
      if(needsMap)sendFrame(s.ws,full??=JSON.stringify({v:V,...common,game:{...data,map}}));
      else sendFrame(s.ws,compact??=JSON.stringify({v:V,...common,game:data}));
      s.mapRound=r.round;
    }
    r.events=[];
  };
  function start(r){
    const map=selectMap(seed(),r.seats.length);
    r.nextRoundAt=null;
    r.game=r.game?newClassicRound(map,r.game):newGame(map,r.score);r.events=[];r.round++;r.ready.clear();
    r.playing.clear();r.locked=false;r.stream=null;
    r.game.stats=r.stats;
    r.seats.forEach((p,i)=>{
      if(p){p.input=zero();r.playing.add(i);r.stats[i]??={kills:0,deaths:0};}
      else r.game.tanks[i].alive=false;
    });
    roster(r);state(r,true,true);
  }
  function voiceRoster(r){
    const peers=r.seats.filter(p=>p?.voice);
    const members=peers.map(p=>({id:p.voice,seat:p.seat,ready:!!p.voiceReady}));
    for(const p of peers)send(p.ws,{type:'voiceRoster',members});
  }
  function enter(s,r,seat,m){
    r.seats[seat]=s;s.room=r;s.seat=seat;s.input=zero();s.compact=m.compact===true;s.mapRound=-1;
    s.chatTimes=[];s.packets=m.packets===PACKET_VERSION;s.resyncAt=-Infinity;
    s.seeded=s.packets&&m.seedVersion===SEED_VERSION&&selectMap===generateMaze;
    if(m.voice===1)s.voice=uniqueId();
    send(s.ws,{type:'joined',code:r.code,seat,capacity:r.seats.length,chat:true,...(s.voice?{voice:1}:{}),...(s.packets?{packets:PACKET_VERSION}:{})});
    if(s.voice)voiceRoster(r);
    if(!r.game){
      if(count(r)>=2)start(r);
      else waiting(r);
      return;
    }
    const g=r.game;
    if(!r.locked&&g.result===null&&g.settleAt===null){
      const spot=openSpawn(g.map,[...g.tanks.filter(t=>t.alive),...g.balls,...g.arsenal.mines]);
      if(spot){
        Object.assign(g.tanks[seat],spot,{alive:true});
        r.playing.add(seat);r.stats[seat]={kills:0,deaths:0};
      }
    }
    r.ready.clear();roster(r);state(r,true);
  }
  function leave(s){
    const r=s.room;
    if(!r)return;
    const i=s.seat;
    r.seats[i]=null;s.room=null;s.input=zero();r.ready.clear();
    if(s.voice)voiceRoster(r);
    r.score[i]=0;r.stats[i]=null;
    if(!count(r)){rooms.delete(r.code);return;}
    if(count(r)<2){
      r.game=null;r.events=[];r.nextRoundAt=null;
      for(const p of r.seats)if(p)p.input=zero();
      waiting(r);return;
    }
    if(r.playing.delete(i)){
      r.locked=true;
      r.game.tanks[i].alive=false;
    }
    r.game.score[i]=0;
    roster(r);state(r,true);
  }
  function uniqueCode(){
    let code;
    do{code=Array.from({length:6},()=>ALPHABET[randomInt(ALPHABET.length)]).join('');}while(rooms.has(code));
    return code;
  }
  const fail=(s,reason)=>send(s.ws,{type:'error',reason});
  function receive(s,data,binary){
    const at=now();
    if(at-s.rateAt>=1000){s.rateAt=at;s.rate=0;s.voiceRate=0;s.voiceBytes=0;}
    let m;
    try{
      if(!binary)m=JSON.parse(data.toString());
      else if(s.packets)m={v:V,...decodeInputPacket(data)};
    }catch{}
    // A full room can generate 15 simultaneous handshakes on a single socket.
    // Keep trickled candidates out of the gameplay message budget.
    if(s.voice&&s.room&&m?.v===V&&m.type==='voice'){
      if(++s.voiceRate>320){s.ws.close(1008,'Signal limit');return;}
      s.voiceBytes+=data.length;
      if(s.voiceBytes>96*1024)return;
    }else if(++s.rate>180){s.ws.close(1008,'Message limit');return;}
    if(!m||typeof m!=='object'||m.v!==V||typeof m.type!=='string')return fail(s,'invalid_message');
    // Only WebRTC session descriptions can exceed the normal 1 KiB limit.
    if(data.length>1024&&m.type!=='voice')return fail(s,'invalid_message');
    if(!s.room&&(m.type==='create'||m.type==='join')){
      s.nick=typeof m.nick==='string'?Array.from(m.nick.replace(/[\p{C}]/gu,'').trim()).slice(0,12).join(''):'';
      s.device=typeof m.device==='string'&&/^[a-f0-9]{32}$/.test(m.device)?m.device:null;
      if(isBanned(s))return disconnect(s,'banned');
    }
    const {name,discovery}=config;
    switch(m.type){
      case 'ping': {
        const players=online(),modern=Number.isInteger(m.maxSeats)&&m.maxSeats>2;
        const info={type:'pong',name,players,rooms:rooms.size,maxPlayers:MAX_REALM_PLAYERS};
        if(m.list===true){
          info.discovery=discovery;
          info.maxSeats=MAX_ROOM_PLAYERS;
          info.openRooms=discovery&&players<MAX_REALM_PLAYERS?Array.from(rooms.values())
            .filter(r=>r.listed&&(r.seats.length===2||modern&&m.maxSeats>=r.seats.length)&&r.seats.some(p=>!p))
            .map(r=>({code:r.code,name:r.name,...(modern?{players:count(r),capacity:r.seats.length}:{})})):[];
        }
        send(s.ws,info);
        return;
      }
      case 'create': {
        if(s.room)return fail(s,'already_in_room');
        if(rooms.size>=MAX_REALM_ROOMS||online()>=MAX_REALM_PLAYERS)return fail(s,'server_full');
        const capacity=m.capacity??2;
        if(!Number.isInteger(capacity)||capacity<2||capacity>MAX_ROOM_PLAYERS)return fail(s,'invalid_message');
        const code=uniqueCode(),r={code,id:uniqueId(),created:Date.now(),
          listed:discovery&&m.listed===true,
          name:typeof m.name==='string'?m.name.replace(/[\p{C}]/gu,'').trim().slice(0,24):'',
          seats:Array(capacity).fill(null),stats:Array(capacity).fill(null),playing:new Set(),ready:new Set(),round:0,score:Array(capacity).fill(0),game:null,events:[],nextRoundAt:null};
        rooms.set(code,r);enter(s,r,0,m);return;
      }
      case 'join': {
        if(s.room)return fail(s,'already_in_room');
        if(typeof m.code!=='string'||!codePattern.test(m.code))return fail(s,'bad_code');
        const r=rooms.get(m.code);
        if(!r)return fail(s,'missing_room');
        const slot=r.seats.findIndex(p=>!p);
        if(slot===-1)return fail(s,'room_full');
        if(online()>=MAX_REALM_PLAYERS)return fail(s,'server_full');
        if(r.seats.length>2&&(!Number.isInteger(m.maxSeats)||m.maxSeats<r.seats.length))return fail(s,'invalid_message');
        enter(s,r,slot,m);return;
      }
      case 'voiceReady':
        // A one-time announcement, never a per-frame speaking indicator.
        if(s.room&&s.voice&&!s.voiceReady){
          s.voiceReady=true;
          voiceRoster(s.room);
        }
        return;
      case 'voice': {
        if(!s.room||!s.voice||typeof m.to!=='string'||m.to===s.voice)return;
        const target=s.room.seats.find(p=>p?.voice===m.to);
        if(!target||!(s.voiceReady||target.voiceReady))return;
        if(!validSignal(m))return;
        if(m.kind!=='ice'&&(s.seat<target.seat)!==(m.kind==='offer'))return;
        send(target.ws,{type:'voice',from:s.voice,kind:m.kind,data:m.data});
        return;
      }
      case 'chat':
      case 'radio': {
        if(!s.room?.game)return fail(s,'not_playing');
        const radio=m.type==='radio',text=radio?'':cleanChat(m.text);
        if(radio?!validRadio(m.id):!text)return fail(s,'invalid_chat');
        // Share one rolling limit between typed messages and radio calls.
        s.chatTimes=s.chatTimes.filter(t=>at-t<5000);
        if(s.chatTimes.length>=4){
          // Return rejected text to this sender only, so the draft can be retried.
          send(s.ws,{type:'error',reason:'chat_limit',...(radio?{}:{draft:text})});
          return;
        }
        s.chatTimes.push(at);
        sendAll(s.room,{type:m.type,seat:s.seat,...(radio?{id:m.id}:{text})});
        return;
      }
      case 'resync': {
        const r=s.room;
        if(!s.packets||!r?.game||!r.stream)return;
        if(m.fullMap===true)s.seeded=false;
        // Repeated divergence (e.g. incompatible engines) falls back to v1.
        // A peer cannot trigger unlimited full-room broadcasts.
        if(at-s.resyncAt<3000){
          s.packets=false;s.mapRound=-1;
          if(!r.seats.some(p=>p?.packets))r.stream=null;
          send(s.ws,{type:'state',round:r.round,ready:r.ready.size,game:{...r.game,events:[]}});
          s.mapRound=r.round;
        }else{
          s.resyncAt=at;flush(r);
          send(s.ws,r.stream.snapshot(r.game,r.round,r.ready.size));
        }
        return;
      }
      case 'input': {
        if(!s.room?.game||!s.room.game.tanks[s.seat].alive)return;
        if(!Number.isSafeInteger(m.seq)||m.seq<0||![-1,0,.375,1].includes(m.throttle)||![-1,0,1].includes(m.turn)||typeof m.fire!=='boolean')
          return fail(s,'invalid_input');
        if(m.seq<=s.input.seq)return;
        s.input={seq:m.seq,throttle:m.throttle,turn:m.turn,fire:m.fire,at};return;
      }
      case 'ready': {
        if(!s.room?.game||s.room.game.settleAt!==null)return;
        if(s.room.ready.has(s.seat))return;
        s.room.ready.add(s.seat);
        if(s.room.ready.size===count(s.room))start(s.room);
        else {flush(s.room);state(s.room);}
        return;
      }
      default:return fail(s,'invalid_message');
    }
  }
  wss.on('connection',(ws,origin,ip)=>{
    const s={ws,id:uniqueId(),origin,ip,room:null,seat:-1,input:zero(),alive:true,rate:0,voiceRate:0,voiceBytes:0,rateAt:now()};
    const timeout=setTimeout(()=>{if(!s.room)ws.terminate();},10000);
    ws.once('close',()=>clearTimeout(timeout));
    sessions.set(ws,s);ws.on('message',(data,binary)=>{if(!s.removed)receive(s,data,binary);});
    ws.on('pong',()=>s.alive=true);
    ws.on('error',()=>ws.terminate());
    ws.on('close',()=>{leave(s);sessions.delete(ws);});
  });
  let ticks=0;
  function step(){
    ++ticks;
    for(const r of rooms.values()){
      if(!r.game)continue;
      if(r.nextRoundAt!==null&&ticks>=r.nextRoundAt){start(r);continue;}
      const old=r.game.result, oldSettleAt=r.game.settleAt, at=now();
      if(old===null){
        const inputs=r.seats.map(s=>s&&at-s.input.at<=500?s.input:idle);
        tick(r.game,inputs);
        r.stream?.record(inputs,r.game);
        r.events.push(...r.game.events);
        if(!r.locked&&r.game.tanks.some(t=>r.playing.has(t.id)&&!t.alive))r.locked=true;
        if(r.game.result!==null){r.score=[...r.game.score];r.nextRoundAt=ticks+CFG.roundPauseTicks;}
      }
      if(oldSettleAt===null&&r.game.settleAt!==null)r.ready.clear();
      const transition=old!==r.game.result||oldSettleAt!==r.game.settleAt;
      if(r.stream&&old===null&&(transition||r.stream.due(r.game,flashStep(r.game.tick))))flush(r);
      if(ticks%3===0||transition)state(r);
    }
  }
  let last=now(), debt=0;
  const timer=autoTick?setInterval(()=>{
    const t=now();debt+=Math.max(0,Math.min(t-last,100));last=t;
    while(debt>=DT*1000){step();debt-=DT*1000;}
  },8):null;
  const heartbeat=setInterval(()=>{
    for(const s of sessions.values()){
      if(!s.alive){s.ws.terminate();continue;}s.alive=false;s.ws.ping();
    }
  },15000);
  function disconnect(s,reason){
    if(s.removed)return;
    s.removed=true;
    fail(s,reason);leave(s);s.ws.close(4001,reason);
  }
  function isBanned(s){
    if(!config.bans.length)return false;
    const keys={};
    return config.bans.some(({kind,key})=>s[kind]&&(keys[kind]??=hash(s[kind]))===key);
  }
  function apply(next){
    config=next;
    for(const s of sessions.values()){
      if(!config.origins.includes(s.origin))disconnect(s,'origin_removed');
      else if(s.room&&isBanned(s))disconnect(s,'banned');
    }
  }
  function lookup(id){
    const room=[...rooms.values()].find(r=>r.id===id);
    if(!room)throw Error('该房间已关闭，请刷新。');
    return room;
  }
  function moderate({action,room,player,kind}){
    const r=lookup(room);
    if(action==='close'){
      for(const s of r.seats.slice())if(s)disconnect(s,'room_closed');
      return;
    }
    const s=r.seats.find(p=>p?.id===player);
    if(!s)throw Error('该玩家已离开，操作已取消。');
    if(action==='kick'){disconnect(s,'kicked');return;}
    if(!['device','ip','nick'].includes(kind)||!s[kind])throw Error('该玩家不支持此封禁方式。');
    return {id:uniqueId(),kind,key:hash(s[kind]),nick:s.nick||'玩家 '+(s.seat+1),at:Date.now()};
  }
  function describe(r,detail){
    const g=r.game;
    const info={id:r.id,code:r.code,name:r.name,created:r.created,listed:config.discovery&&r.listed,
      capacity:r.seats.length,count:count(r),round:r.round,ready:r.ready.size,
      phase:!g?'等待中':g.result!==null?'已结束':g.settleAt!==null?'结算中':'对战中'};
    if(!detail)return info;
    info.players=r.seats.flatMap((p,i)=>{
      if(!p)return [];
      const tank=g?.tanks[i],stats=r.stats[i];
      return [{id:p.id,seat:i+1,nick:p.nick||'玩家 '+(i+1),origin:p.origin,
        kinds:[...(p.device?['device']:[]),...(p.ip?['ip']:[]),...(p.nick?['nick']:[])],
        state:!g?'等待':!r.playing.has(i)?'候场':tank.alive?'存活':'出局',
        kills:stats?.kills??0,deaths:stats?.deaths??0,score:g?.score[i]??r.score[i],
        weapon:tank?.equipment?.kind??'bullet',ready:r.ready.has(i)}];
    });
    if(g){
      const {width,height,cell,walls}=g.map;
      info.match={seconds:Math.floor(g.tick/HZ),result:g.result,width,height,cell,walls,
        tanks:g.tanks.filter(t=>t.alive).map(({id,x,y,angle})=>({id,x,y,angle})),
        balls:g.balls.map(b=>[b.x,b.y]),crates:g.arsenal.crates.map(c=>[c.x,c.y])};
    }
    return info;
  }
  return {upgrade,step,apply,moderate,online,
    rooms:()=>Array.from(rooms.values(),r=>describe(r,false)),
    inspect:id=>describe(lookup(id),true),
    shutdown(reason){for(const s of sessions.values())disconnect(s,reason);},
    close:async()=>{
      if(timer)clearInterval(timer);
      clearInterval(heartbeat);
      for(const ws of sessions.keys())ws.terminate();
      await new Promise(resolve=>wss.close(()=>resolve()));
    }
  };
}
