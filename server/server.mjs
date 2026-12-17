import { createServer } from 'node:http';
import { randomInt, randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { WebSocketServer, WebSocket } from 'ws';
import { CFG, DT, idle, newGame, newClassicRound, tick } from '../packages/core/src/index.ts';
import { fittedMaze } from '../packages/core/src/maze.ts';

const V=1, ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const codePattern=/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;
const seed=()=>randomBytes(4).readUInt32LE();
const zero=()=>({...idle,at:-Infinity,seq:-1});
export function makeServer({name='坦克迷宫',autoTick=true,pagesOrigin,now=()=>performance.now(),selectMap=fittedMaze,discovery=true}={}){
  if(!pagesOrigin)throw Error('Missing frontend origin');
  const rooms=new Map(), sessions=new Map();
  const http=createServer((req,res)=>{
    const path=req.url?.split('?')[0];
    if(path==='/healthz'&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('ok');return;
    }
    res.writeHead(404,{'Content-Type':'text/plain'});res.end('Not found');
  });
  const wss=new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false});
  http.on('upgrade',(req,socket,head)=>{
    const origin=req.headers.origin;
    if(req.url!=='/ws'||origin!==pagesOrigin){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
    // Allow a few short status queries even when all player seats are taken.
    if(sessions.size>=48){socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');return;}
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
  });
  const send=(ws,m)=>{
    if(ws?.readyState!==WebSocket.OPEN)return;
    if(ws.bufferedAmount>256*1024){ws.close(1013,'Slow connection');return;}
    ws.send(JSON.stringify({v:V,...m}));
  };
  const sendAll=(r,m)=>{for(const s of r.seats)if(s)send(s.ws,m);};
  const waiting=r=>sendAll(r,{type:'waiting'});
  const state=r=>{
    const {map,...live}=r.game;
    const common={type:'state',round:r.round,ready:r.ready.size,ack:r.seats.map(s=>s?.input.seq??-1)};
    const data={...live,events:r.events};
    for(const s of r.seats){
      if(!s)continue;
      const needsMap=!s.compact||s.mapRound!==r.round;
      send(s.ws,{...common,game:needsMap?{...data,map}:data});
      s.mapRound=r.round;
    }
    r.events=[];
  };
  function start(r){
    const map=selectMap(seed(),r.game?.map);
    r.nextRoundAt=null;
    r.game=r.game?newClassicRound(map,r.game):newGame(map,r.score);r.events=[];r.round++;r.ready.clear();
    for(const s of r.seats)if(s)s.input=zero();
    state(r);
  }
  function enter(s,r,seat,compact){
    r.seats[seat]=s;s.room=r;s.seat=seat;s.input=zero();s.compact=compact;s.mapRound=-1;
    send(s.ws,{type:'joined',code:r.code,seat});
    if(r.seats.every(Boolean))start(r);
    else waiting(r);
  }
  function leave(s){
    const r=s.room;
    if(!r)return;
    r.seats[s.seat]=null;s.room=null;s.input=zero();
    r.game=null;r.events=[];r.nextRoundAt=null;r.ready.clear();
    if(r.seats.every(p=>!p))rooms.delete(r.code);
    else {for(const p of r.seats)if(p)p.input=zero(); waiting(r);}
  }
  function uniqueCode(){
    let code;
    do{code=Array.from({length:6},()=>ALPHABET[randomInt(ALPHABET.length)]).join('');}while(rooms.has(code));
    return code;
  }
  const fail=(s,reason)=>send(s.ws,{type:'error',reason});
  function receive(s,data,binary){
    const at=now();
    if(at-s.rateAt>=1000){s.rateAt=at;s.rate=0;}
    if(++s.rate>180){s.ws.close(1008,'Message limit');return;}
    if(binary)return fail(s,'invalid_message');
    let m;try{m=JSON.parse(data.toString());}catch{return fail(s,'invalid_message');}
    if(!m||typeof m!=='object'||m.v!==V||typeof m.type!=='string')return fail(s,'invalid_message');
    switch(m.type){
      case 'ping': {
        let players=0;
        for(const session of sessions.values())if(session.room)players++;
        const info={type:'pong',name,players,rooms:rooms.size,maxPlayers:40};
        if(m.list===true){
          info.discovery=discovery;
          info.openRooms=discovery?Array.from(rooms.values())
            .filter(r=>r.listed&&r.seats.some(p=>!p))
            .map(r=>({code:r.code,name:r.name})):[];
        }
        send(s.ws,info);
        return;
      }
      case 'create': {
        if(s.room)return fail(s,'already_in_room');
        if(rooms.size>=20)return fail(s,'server_full');
        const code=uniqueCode(),r={code,
          listed:discovery&&m.listed===true,
          name:typeof m.name==='string'?m.name.replace(/[\p{C}]/gu,'').trim().slice(0,24):'',
          seats:[null,null],ready:new Set(),round:0,score:[0,0],game:null,events:[],nextRoundAt:null};
        rooms.set(code,r);enter(s,r,0,m.compact===true);return;
      }
      case 'join': {
        if(s.room)return fail(s,'already_in_room');
        if(typeof m.code!=='string'||!codePattern.test(m.code))return fail(s,'bad_code');
        const r=rooms.get(m.code);
        if(!r)return fail(s,'missing_room');
        const slot=r.seats.findIndex(p=>!p);
        if(slot===-1)return fail(s,'room_full');
        enter(s,r,slot,m.compact===true);return;
      }
      case 'input': {
        if(!s.room?.game)return;
        if(!Number.isSafeInteger(m.seq)||m.seq<0||![-1,0,.375,1].includes(m.throttle)||![-1,0,1].includes(m.turn)||typeof m.fire!=='boolean')
          return fail(s,'invalid_input');
        if(m.seq<=s.input.seq)return;
        s.input={seq:m.seq,throttle:m.throttle,turn:m.turn,fire:m.fire,at};return;
      }
      case 'ready': {
        if(!s.room?.game||s.room.game.settleAt!==null)return;
        s.room.ready.add(s.seat);
        if(s.room.ready.size===2)start(s.room);
        else state(s.room);
        return;
      }
      default:return fail(s,'invalid_message');
    }
  }
  wss.on('connection',ws=>{
    const s={ws,room:null,seat:-1,input:zero(),alive:true,rate:0,rateAt:now()};
    const timeout=setTimeout(()=>{if(!s.room)ws.terminate();},10000);
    ws.once('close',()=>clearTimeout(timeout));
    sessions.set(ws,s);ws.on('message',(data,binary)=>receive(s,data,binary));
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
        tick(r.game,r.seats.map(s=>s&&at-s.input.at<=500?s.input:idle));
        r.events.push(...r.game.events);
        if(r.game.result!==null){r.score=[...r.game.score];r.nextRoundAt=ticks+CFG.roundPauseTicks;}
      }
      if(oldSettleAt===null&&r.game.settleAt!==null)r.ready.clear();
      if(ticks%3===0||old!==r.game.result||oldSettleAt!==r.game.settleAt)state(r);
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
  return {http,step,close:async()=>{
    if(timer)clearInterval(timer);
    clearInterval(heartbeat);
    for(const ws of sessions.keys())ws.terminate();
    await new Promise(resolve=>wss.close(()=>resolve()));
    if(http.listening)await new Promise(resolve=>http.close(()=>resolve()));
  }};
}

