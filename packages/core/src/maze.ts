import {CELL,makeMap,type MapData} from './index.ts';

type Edge={a:number;b:number;x:number;y:number;axis:'v'|'h'};

export type SeededMaze=MapData & {seed:number};
export function generateMaze(seed:number):SeededMaze{
  let state=seed>>>0;
  const rand=()=>{
    state=(state+0x6D2B79F5)>>>0;
    let v=Math.imul(state^(state>>>15),state|1);
    v^=v+Math.imul(v^(v>>>7),v|61);
    return ((v^(v>>>14))>>>0)/4294967296;
  };
  // Flash Classic's standard mode picks each dimension independently.
  const COLS=4+Math.floor(rand()*9), ROWS=4+Math.floor(rand()*7), N=COLS*ROWS;
  // Classic chooses one of four wall directions at each grid junction.
  const stubs=Array.from({length:(COLS+1)*(ROWS+1)},()=>Math.floor(rand()*4));
  const stub=(x:number,y:number)=>stubs[y*(COLS+1)+x];
  const wall=(e:Edge)=>e.axis==='v'?stub(e.x,e.y)===1||stub(e.x,e.y+1)===3:
    stub(e.x,e.y)===2||stub(e.x+1,e.y)===0;
  const parent=Array.from({length:N},(_,i)=>i);
  function root(x:number){
    while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x];}
    return x;
  }
  const edges:Edge[]=[];
  for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
    const a=y*COLS+x;
    if(x+1<COLS)edges.push({a,b:a+1,x:x+1,y,axis:'v'});
    if(y+1<ROWS)edges.push({a,b:a+COLS,x,y:y+1,axis:'h'});
  }
  const closed=edges.filter(wall);
  for(const e of edges)if(!wall(e))parent[root(e.a)]=root(e.b);
  for(let i=closed.length-1;i>0;i--){
    const j=Math.floor(rand()*(i+1));
    [closed[i],closed[j]]=[closed[j],closed[i]];
  }
  // Repair disconnections rather than giving the players inaccessible sectors.
  const walls:Edge[]=[];let opened=edges.length-closed.length;
  for(const e of closed){
    const a=root(e.a),b=root(e.b);
    if(a===b)walls.push(e);
    else {parent[a]=b;opened++;}
  }
  if(opened===N-1&&walls.length)walls.shift(); // at least one alternate route
  const group=(axis:'v'|'h')=>walls.filter(e=>e.axis===axis)
    .sort((a,b)=>a.y-b.y||a.x-b.x).map(e=>[e.x,e.y,1]);
  const a=Math.floor(rand()*N), pick=Math.floor(rand()*(N-1));
  const b=pick>=a?pick+1:pick;
  const spawn=(i:number)=>({x:(i%COLS+.5)*CELL,y:(Math.floor(i/COLS)+.5)*CELL,angle:Math.floor(rand()*36)*Math.PI/18});
  return {...makeMap(COLS,ROWS,group('v'),group('h'),[spawn(a),spawn(b)],CELL,Math.min(692/(COLS+.125),400/(ROWS+.125))),seed:seed>>>0};
}
export function layoutKey(map:MapData){
  return map.width+'x'+map.height+':'+map.walls.map(w=>[w.x,w.y,w.w,w.h].join(',')).join(';');
}
export function nextMaze(seed:number,previous?:MapData){
  const key=previous?layoutKey(previous):null;
  let map=generateMaze(seed);
  while(layoutKey(map)===key)map=generateMaze(++seed);
  return map;
}
