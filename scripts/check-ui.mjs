import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {generateMaze} from '../packages/core/src/maze.ts';
import {makeMap,newGame} from '../packages/core/src/index.ts';
import {equip,WEAPONS} from '../packages/core/src/weapons.ts';
const html=await readFile('dist/frontend/index.html','utf8');
assert.ok(!/<script[^>]+src=/i.test(html),'bundle should work offline');
const ids=[...html.slice(0,html.indexOf('<script>')).matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length);
const nodes=new Map(ids.map(id=>[id,{dataset:{},checked:false,style:{setProperty(key,value){this[key]=value;}},textContent:'',value:'',hidden:['scoreboard','round-overlay','telemetry','room-panel'].includes(id),setAttribute(){},toggleAttribute(){},addEventListener(){}}]));
const canvas={focus(){},setAttribute(){},addEventListener(){}};
const selectors=(s)=>s==='canvas'?canvas:nodes.get(s.slice(1))??null;
const listeners={};
function mockNode(){
  return {style:{setProperty(){}},getContext(){},dataset:{},classList:{toggle(){}},append(){},replaceChildren(){},setAttribute(){},querySelector:mockNode};
}
nodes.get('map-canvas').getBoundingClientRect=()=>({width:0,height:0});
globalThis.floorBuffers=[];
globalThis.layerScales=[];
for(const id of ['board-rows','chat-latest','chat-history'])nodes.get(id).replaceChildren=()=>{};
nodes.get('radio-list').append=()=>{};
nodes.get('chat-input').focus=()=>{};
nodes.get('capacity').append=()=>{};nodes.get('capacity').value='2';
nodes.get('room-actions').close=()=>{};
for(const id of ['create-form','join-form'])nodes.get(id).querySelector=mockNode;
nodes.get('saved-servers').replaceChildren=()=>{};
nodes.get('saved-servers').append=()=>{};
globalThis.document={querySelector:selectors,createElement:mockNode,addEventListener(){}};
globalThis.window={innerWidth:1280,innerHeight:800,addEventListener(k,fn){listeners[k]=fn;}};
globalThis.HTMLButtonElement=class{};
globalThis.HTMLInputElement=class{};
const storage=new Map([['tank-nickname-v1','山雀']]);
globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
globalThis.drawLog=[];globalThis.drawLayers=[];globalThis.layers=[];globalThis.crateLoads=[];
const inner='const surface=(type)=>{let depth=0;const g=new Proxy({}, {get(_,kind){return (...args)=>{ if(kind==="setScale")globalThis.layerScales.push([depth,...args]); if(kind==="generateTexture")globalThis.floorBuffers.push(args.slice(1)); if(kind==="setDepth"){depth=args[0];globalThis.layers.push([type,depth]);} if(kind==="lineStyle"||kind==="lineBetween"||kind==="strokePoints"||kind==="fillStyle"||kind==="fillCircle")globalThis.drawLog.push([kind,...args]); if(kind==="fillCircle")globalThis.drawLayers.push([depth,...args]); if(args.some(x=>typeof x==="number"&&!Number.isFinite(x)))throw Error("nonfinite draw");return g;}}});return g;};export default {Scene:class{constructor(){this.add={graphics:()=>surface("graphics"),image:()=>surface("image")};this.textures={create:()=>({add(){}}),remove(){}};this.scale={resize:(w,h)=>globalThis.testSize=[w,h]};this.cameras={main:{setOrigin(){},setViewport:(...v)=>globalThis.testViewport=v,shake(){}}};this.load={svg:(...args)=>globalThis.crateLoads.push(args)};this.game={canvas:globalThis.testCanvas};}},Game:class{constructor(c){globalThis.testScaleMode=c.scale.mode;globalThis.testScene=new c.scene();globalThis.testScene.preload();globalThis.testScene.create();}},CANVAS:1,Scale:{NONE:0}}';
globalThis.testCanvas=canvas;
let mockSeed=0;
globalThis.mockMaze=()=>{
 const w=8,h=6;
 const map=makeMap(w,h,[[2,2+(mockSeed%2),1]],[],[{x:38,y:38,angle:0},{x:570,y:418,angle:Math.PI}]);
 return {...map,seed:++mockSeed};
};
globalThis.location=new URL('http://localhost:4173');
let mock=null;
globalThis.WebSocket=class{
  static OPEN=1;
  events={};sent=[];readyState=1;
  constructor(url){assert.equal(url,'ws://127.0.0.1:4173/ws');mock=this;}
  addEventListener(k,fn){this.events[k]=fn;}
  send(msg){this.sent.push(JSON.parse(msg));}
  emit(k,data){this.events[k]?.(k==='message'?{data:JSON.stringify(data)}:data);}
  close(){this.emit('close');}
};
const bundled=await build({entryPoints:['apps/web/main.ts'],bundle:true,write:false,format:'iife',plugins:[{name:'phaser-mock',setup(b){b.onResolve({filter:/^\.\.\/\.\.\/packages\/core\/src\/maze$/},()=>({path:'maze',namespace:'mock'}));b.onLoad({filter:/^maze$/,namespace:'mock'},()=>({contents:'export const fittedMaze = (...args)=>globalThis.mockMaze(...args);',loader:'js'}));b.onResolve({filter:/^phaser$/},()=>({path:'phaser',namespace:'mock'}));b.onLoad({filter:/^phaser$/,namespace:'mock'},()=>({contents:inner,loader:'js'}));}}]});
new Function(bundled.outputFiles[0].text)();
assert.equal(nodes.get('game').dataset.view,'home');
const nickFields=['home-nick','settings-nick','nickname','room-nick'];
for(const id of nickFields)assert.equal(nodes.get(id).value,'山雀');
function editNick(id,value){
  const field=nodes.get(id);field.value=value;field.oninput({isComposing:false});field.onblur();
}
editNick('home-nick','  小满  ');
assert.equal(storage.get('tank-nickname-v1'),'小满');
for(const id of nickFields)assert.equal(nodes.get(id).value,'小满');
editNick('settings-nick','  ');
assert.equal(storage.has('tank-nickname-v1'),false);
for(const id of nickFields)assert.equal(nodes.get(id).value,'');
nodes.get('local-mode').onclick();
assert.equal(nodes.get('game').dataset.view,'play');
assert.equal(nodes.get('match-state').textContent,'交战中');
assert.equal(testScaleMode,0,'CSS is the only display fit');
assert.match(html,/#arena canvas\{[^}]*width:100%!important;height:100%!important/);
assert.deepEqual(testViewport,[0,0,608,456]);
assert.match(html,/#arena canvas\{[^}]*image-rendering:auto/);
assert.match(html,/#landscape\{[^}]*image-rendering:pixelated/);
nodes.get('map-canvas').getBoundingClientRect=()=>({width:960,height:720});
window.devicePixelRatio=2;
testScene.draw();
assert.deepEqual(testViewport,[0,0,1920,1440]);
assert.deepEqual(floorBuffers.at(-1),[1920,1440]);
assert.deepEqual(layerScales.slice(-2),[[0,1920/608,1440/456],[2,1920/608,1440/456]]);
const cachedFloors=floorBuffers.length;
testScene.draw();assert.equal(floorBuffers.length,cachedFloors);
window.devicePixelRatio=4;
testScene.draw();assert.ok(testSize[0]*testSize[1]<8410000);
nodes.get('map-canvas').getBoundingClientRect=()=>({width:0,height:0});
window.devicePixelRatio=1;
testScene.draw();assert.deepEqual(testViewport,[0,0,608,456]);
assert.equal(nodes.get('round-overlay').hidden,true);
assert.deepEqual([0,1].map(i=>[0,1,2,3,4].map(j=>nodes.get('key-'+i+'-'+j).textContent)),[['E','D','S','F','Q'],['↑','↓','←','→','M']]);
listeners.keydown({code:'Escape',preventDefault(){}});
assert.equal(nodes.get('game').dataset.view,'pause');
listeners.keydown({code:'Escape',preventDefault(){}});
assert.equal(nodes.get('game').dataset.view,'play');
nodes.get('debug').onclick();
assert.equal(nodes.get('telemetry').hidden,false);
globalThis.drawLog.length=0;globalThis.testScene.draw();
const outlined=globalThis.drawLog.filter(op=>op[0]==='strokePoints');
assert.equal(outlined.length,2,'one rectangular chassis for each live tank');
assert.equal(new Set(crateLoads.map(([key])=>key)).size,7);
for(const [,src] of crateLoads){
 assert.ok(src.startsWith('data:image/svg+xml;base64,'));
 const svg=atob(src.split(',')[1]);
 assert.ok(svg.startsWith('<svg ')&&svg.endsWith('</svg>'));
 assert.match(svg,/<clipPath id="crate-mask"/);
 assert.ok(!svg.includes('#ff0000'),'the red Flash mask is not drawn');
}
assert.ok(outlined.every(op=>op[1].length===4),'rotating hull rectangles');

assert.equal(nodes.get('round-code').textContent,'ROUND 01');
const event=(code)=>({code,preventDefault(){}});
listeners.keydown(event('Tab'));assert.equal(nodes.get('scoreboard').hidden,false);
assert.equal(nodes.get('board-p2p').hidden,true,'no P2P column in offline debug');
listeners.keyup(event('Tab'));assert.equal(nodes.get('scoreboard').hidden,true);
listeners.keydown(event('KeyE'));
listeners.keydown(event('ArrowUp'));
globalThis.testScene.update(0,1000/60);
assert.match(nodes.get('telemetry').textContent,/41,38.*\d+,\d+/);
listeners.keyup(event('KeyE'));
listeners.keyup(event('ArrowUp'));
nodes.get('restart').onclick();
listeners.keydown(event('KeyM'));
globalThis.testScene.update(0,1000/60);
assert.match(nodes.get('telemetry').textContent,/1 发/);
listeners.keyup(event('KeyM'));
nodes.get('restart').onclick();
listeners.keydown(event('KeyQ'));
for(let i=0;i<750&&!nodes.get('match-state').textContent.includes('尚未结算');i++)globalThis.testScene.update(0,1000/60);
assert.equal(nodes.get('match-state').textContent,'尚未结算 · 3 秒');
assert.equal(nodes.get('round-overlay').hidden,true);
assert.equal(nodes.get('score1').textContent,'0');
nodes.get('restart').onclick();
assert.equal(nodes.get('round-code').textContent,'ROUND 03');
for(let i=0;i<1000&&nodes.get('round-overlay').hidden;i++)globalThis.testScene.update(0,1000/60);
assert.notEqual(nodes.get('round-title').textContent,'');
assert.equal(nodes.get('round-overlay').hidden,false);
assert.equal(nodes.get('score1').textContent,'1');
assert.equal(nodes.get('hud-score1').textContent,'1');
for(let i=0;i<135&&nodes.get('round-overlay').hidden===false;i++)globalThis.testScene.update(0,1000/60);
assert.equal(nodes.get('round-overlay').hidden,true);
assert.equal(nodes.get('score1').textContent,'1');
assert.equal(nodes.get('round-code').textContent,'ROUND 04');
assert.equal(nodes.get('hud-round').textContent,'ROUND 04');
nodes.get('reset').onclick();
assert.equal(nodes.get('score1').textContent,'0');
editNick('settings-nick','向日葵');
nodes.get('solo-mode').onclick();
assert.equal(nodes.get('pause-name').textContent,'向日葵');
assert.equal(nodes.get('play-mode').textContent,'单人陪练');
assert.equal(nodes.get('player2-name').textContent,'陪练');
listeners.keydown(event('KeyE'));
for(let i=0;i<40;i++)globalThis.testScene.update(0,1000/60);
assert.match(nodes.get('telemetry').textContent,/38,38/);
assert.doesNotMatch(nodes.get('telemetry').textContent,new RegExp((testSize[0]-38)+','+(testSize[1]-38)));
listeners.keyup(event('KeyE'));
listeners.keydown(event('ArrowUp'));
globalThis.testScene.update(0,1000/60);
assert.match(nodes.get('telemetry').textContent,/41,38/);
listeners.keyup(event('ArrowUp'));
nodes.get('local-mode').onclick();
assert.equal(nodes.get('play-mode').textContent,'本地双人');
assert.equal(nodes.get('game').dataset.view,'play');
assert.equal(nodes.get('pause-name').textContent,'薄荷');
editNick('nickname','星空');
assert.equal(nodes.get('room-nick').value,'星空');
editNick('room-nick','银河');
assert.equal(storage.get('tank-nickname-v1'),'银河');
nodes.get('create-form').onsubmit({preventDefault(){}});mock.emit('open');
const {device,...createPacket}=mock.sent.pop();
assert.match(device,/^[a-f0-9]{32}$/);
assert.deepEqual(createPacket,{v:1,type:'create',capacity:2,nick:'银河',listed:false,name:'',maxSeats:16,compact:true,packets:1,seedVersion:1});
mock.emit('message',{v:1,type:'joined',code:'ABC234',seat:0,chat:true});
assert.equal(nodes.get('share-code').value,'ABC234');
assert.equal(nodes.get('match-state').textContent,'等待玩家');
mock.emit('message',{v:1,type:'state',game:newGame(generateMaze(100)),round:1,ready:0});
listeners.keydown(event('Tab'));
assert.equal(nodes.get('board-p2p').hidden,false,'online debug shows P2P even when voice is unavailable');
listeners.keydown(event('Backquote'));
assert.equal(nodes.get('board-p2p').hidden,true,'toggling debug updates a visible board');
listeners.keydown(event('Backquote'));
assert.equal(nodes.get('board-p2p').hidden,false);
listeners.keyup(event('Tab'));
const previewGame=newGame(generateMaze(100)), laser=WEAPONS.laser.color;
mock.emit('message',{v:1,type:'state',game:previewGame,round:1,ready:0});
globalThis.testScene.draw();
assert.deepEqual(testSize,[previewGame.map.width,previewGame.map.height]);
const {map:cachedMap,...smallState}=newGame(generateMaze(100));
mock.emit('message',{v:1,type:'state',game:{...smallState,tick:3},round:1,ready:0});
globalThis.testScene.draw();
assert.deepEqual(testSize,[cachedMap.width,cachedMap.height]);

for(const [w,h] of [[4,10],[12,4],[4,5]]){
  const c=76,m=makeMap(w,h,[],[],[{x:38,y:38,angle:0},{x:150,y:150,angle:Math.PI}]);
  mock.emit('message',{v:1,type:'state',game:newGame(m),round:1,ready:0});
  globalThis.testScene.draw();
  assert.deepEqual(testViewport,[0,0,w*c,h*c]);
  assert.equal(nodes.get('arena').style['--arena-ratio'],String(w/h));
}
const drawsPreview=()=>{
 globalThis.drawLog.length=0;globalThis.testScene.draw();
 const index=globalThis.drawLog.findIndex(op=>op[0]==='lineStyle'&&op[1]===1.5&&op[2]===laser&&op[3]===.62);
 return index>=0&&globalThis.drawLog[index+1]?.[0]==='lineBetween'&&globalThis.drawLog[index+2]?.[0]==='lineBetween';
};
previewGame.tanks[1].equipment=equip('laser');
mock.emit('message',{v:1,type:'state',game:previewGame,round:1,ready:0});
assert.equal(drawsPreview(),false,'no opponent preview in an online game');
previewGame.tanks[0].equipment=equip('laser');
mock.emit('message',{v:1,type:'state',game:previewGame,round:1,ready:0});
assert.equal(drawsPreview(),true,'local weapon uses successive dashed draws');


const overlapGame=newGame(generateMaze(42));
overlapGame.arsenal.crates=[{x:90,y:90,kind:'laser'}];
overlapGame.balls=[{x:90,y:90,vx:171,vy:0,life:300,armed:true,owner:0}];
mock.emit('message',{v:1,type:'state',game:overlapGame,round:1,ready:0});
drawLayers.length=0;
globalThis.testScene.draw();
assert.ok(layers.some(([type,d])=>type==='image'&&d===0));
assert.ok(layers.some(([type,d])=>type==='image'&&d===1));
assert.ok(layers.some(([type,d])=>type==='graphics'&&d===2));
assert.ok(drawLayers.some(([depth,x,y,r])=>depth===2&&x===90&&y===90&&Math.abs(r-3.8)<1e-6),'bullet draws above the overlapping crate');
const plumeGame=newGame(generateMaze(51));
plumeGame.balls.push({x:90,y:90,vx:171,vy:0,life:300,armed:true,kind:'homing',owner:0,spawned:0});
const smokeTints=()=>{
 globalThis.drawLog.length=0;globalThis.testScene.draw();
 return globalThis.drawLog.filter(op=>op[0]==='fillStyle'&&Math.abs(op[2]-.76)<1e-9).map(op=>op[1]);
};
plumeGame.tick=118;mock.emit('message',{v:1,type:'state',game:plumeGame,round:1,ready:0});
assert.ok(smokeTints().includes(0x8c8984));
plumeGame.tick=121;plumeGame.balls[0].homeTarget=1;mock.emit('message',{v:1,type:'state',game:plumeGame,round:1,ready:0});
assert.ok(smokeTints().includes(0xf18860),'the target, not the shooter, colors the new smoke');

const count=mock.sent.length;
listeners.keydown(event('KeyE'));listeners.keydown(event('KeyQ'));
assert.equal(mock.sent.length,count);
listeners.keydown(event('ArrowUp'));assert.equal(mock.sent.at(-1).throttle,1);
listeners.keyup(event('ArrowUp'));assert.equal(mock.sent.at(-1).throttle,0);
listeners.keydown(event('KeyM'));assert.equal(mock.sent.at(-1).fire,true);
listeners.keyup(event('KeyM'));assert.equal(mock.sent.at(-1).fire,false);
listeners.keydown(event('KeyW'));listeners.keydown(event('Space'));
assert.equal(mock.sent.at(-1).throttle,1);assert.equal(mock.sent.at(-1).fire,true);
listeners.keydown(event('KeyT'));
assert.equal(nodes.get('chat-panel').hidden,false);
assert.equal(mock.sent.at(-1).throttle,0);assert.equal(mock.sent.at(-1).fire,false);
const beforeTyping=mock.sent.length;
listeners.keyup(event('KeyT'));
for(const key of ['KeyR','KeyB','KeyM','ArrowUp','Space','Tab'])listeners.keydown(event(key));
assert.equal(mock.sent.length,beforeTyping);
const field=nodes.get('chat-input');
field.value='  你好  ';
listeners.keydown({...event('Enter'),target:field,isComposing:true});
assert.equal(mock.sent.length,beforeTyping);
listeners.keydown({...event('Enter'),target:field});
assert.deepEqual(mock.sent.at(-1),{v:1,type:'chat',text:'你好'});
assert.equal(nodes.get('chat-panel').hidden,true);
listeners.keydown(event('KeyB'));listeners.keydown(event('Digit5'));
assert.deepEqual(mock.sent.at(-1),{v:1,type:'radio',id:5});
assert.equal(nodes.get('radio-panel').hidden,true);
for(const key of ['KeyB','KeyT']){
  listeners.keydown(event(key));listeners.keydown(event('Escape'));
  assert.equal(nodes.get('game').dataset.view,'play');
}
nodes.get('restart').onclick();assert.equal(mock.sent.at(-1).type,'ready');
// Leave room while the tab is hidden. The next polling timer should not keep Node alive.
globalThis.document.hidden=true;
const schedule=globalThis.setInterval;
globalThis.setInterval=(...args)=>schedule(...args).unref();
nodes.get('leave-room').onclick();assert.equal(nodes.get('play-mode').textContent,'本地双人');
globalThis.setInterval=schedule;
console.log('Offline shell and mocked UI passed: draw, keys, overlay, local restart, online create, input, rematch, leave.');

// The picker, favourites, directory and invitation parser all use endpoint().
const picker=await build({entryPoints:['apps/web/servers.ts'],bundle:true,write:false,format:'cjs'});
const mod={exports:{}};
new Function('module','exports',picker.outputFiles[0].text)(mod,mod.exports);
const parse=mod.exports.endpoint;
assert.equal(parse('127.0.0.1:4173/server1'),'ws://127.0.0.1:4173/server1/ws');
assert.equal(parse('https://example.com/'),'wss://example.com/ws');
for(const raw of ['example.com/duel','example.com/duel/','https://example.com/duel/ws','wss://example.com/duel/ws/']){
  assert.equal(parse(raw),'wss://example.com/duel/ws');
}
for(const raw of ['example.com/a/b','example.com/healthz','example.com/ws/ws','example.com/../ws','example.com/%2Fws','example.com/a?b']){
  assert.throws(()=>parse(raw));
}

// A failed peer or a late microphone grant must never keep a room alive.
const voiceBuild=await build({entryPoints:['apps/web/voice.ts'],bundle:true,write:false,format:'cjs'});
const voiceModule={exports:{}};
let grant,requests=0,stopped=0,closed=0,configuration,rtc;
globalThis.isSecureContext=true;
globalThis.AudioContext=class{state='running';async close(){}};
globalThis.RTCPeerConnection=class{
  connectionState='connecting';
  constructor(config){configuration=config;rtc=this;}
  close(){closed++;}
};
window.setInterval=(...args)=>schedule(...args).unref();
Object.defineProperty(globalThis.navigator,'mediaDevices',{value:{
  getUserMedia(){
    requests++;
    return new Promise(resolve=>{grant=()=>resolve({getTracks:()=>[{stop(){stopped++;}}]});});
  }
}});
new Function('module','exports',voiceBuild.outputFiles[0].text)(voiceModule,voiceModule.exports);
const {voice}=voiceModule.exports;
const connection={voice(){assert.fail('never signal a microphone grant from another session');}};
const voiceRoster={v:1,type:'voiceRoster',members:[
  {seat:0,id:'1111111111111111',ready:true},{seat:1,id:'2222222222222222',ready:false}
]};
assert.equal(voice.prepare(),true);
voice.join(connection,1);voice.receive(voiceRoster);
assert.equal(requests,0);
assert.deepEqual(configuration.iceServers,[
  {urls:['stun:stun.miwifi.com:3478','stun:stun.chat.bilibili.com:3478']}
],'room voice uses only the two domestic STUN endpoints');
assert.equal(voice.connectionState(1),'self');
assert.equal(voice.connectionState(2),'absent');
assert.equal(voice.connectionState(0),'connecting');
rtc.connectionState='connected';
assert.equal(voice.connectionState(0),'connected');
voice.toggle(0);voice.toggleAll();
assert.equal(voice.connectionState(0),'connected','muting audio leaves the P2P link intact');
rtc.iceConnectionState='disconnected';
assert.equal(voice.connectionState(0),'disconnected');
rtc.iceConnectionState='connected';
assert.equal(voice.connectionState(0),'connected');
voice.toggle(0);voice.toggleAll();
rtc.connectionState='failed';
voice.toggleAll();voice.toggleAll();
assert.equal(closed,1);assert.equal(voice.status(0),'failed');
voice.toggle(0);assert.equal(voice.status(0),'muted');
voice.toggleAll();voice.toggleAll();assert.equal(voice.status(0),'muted');
nodes.get('voice-open').onclick();
assert.equal(requests,1);assert.equal(storage.get('tank-voice-mode-v1'),'open');
voice.leave();grant();await Promise.resolve();
assert.equal(stopped,1);
navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('denied','NotAllowedError');};
voice.prepare();voice.join(connection,1);
voice.receive({...voiceRoster,members:voiceRoster.members.map(p=>({...p,ready:false}))});
assert.equal(voice.connectionState(0),'idle');
voice.receive(voiceRoster);rtc.connectionState='failed';await Promise.resolve();
assert.equal(voice.status(1),'error');assert.equal(voice.status(0),'failed');
voice.leave();
nodes.get('voice-network').checked=false;
assert.equal(voice.prepare(),false);
assert.equal(voice.connectionState(0),'disabled');
console.log('Voice controls passed including STUN-only setup, connection failure, denial, privacy and late grants.');
