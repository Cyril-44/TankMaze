import {CELL,makeMap,MAX_ROOM_PLAYERS,type MapData,type V} from './index.ts';

type Edge={a:number;b:number;x:number;y:number;axis:'v'|'h'};

export type SeededMaze=MapData & {seed:number};
// Spread tanks across the connected part of the maze. Late arrivals also
// keep their distance from live projectiles and mines.
export function openSpawn(map:MapData,avoid:V[]){
  const c=map.cell,cols=map.width/c;
  let best=-1,spot={x:0,y:0};
  for(const i of map.playableCells??[]){
    const x=(i%cols+.5)*c,y=(Math.floor(i/cols)+.5)*c;
    let gap=Infinity;
    for(const p of avoid)gap=Math.min(gap,(p.x-x)**2+(p.y-y)**2);
    if(gap>best){best=gap;spot={x,y};}
  }
  return best>=c*c*.5?spot:null;
}
export function generateMaze(seed:number,capacity=2):SeededMaze{
  if(!Number.isInteger(capacity)||capacity<2||capacity>MAX_ROOM_PLAYERS)throw new RangeError('Invalid room capacity');
  let state=seed>>>0;
  const rand=()=>{
    state=(state+0x6D2B79F5)>>>0;
    let v=Math.imul(state^(state>>>15),state|1);
    v^=v+Math.imul(v^(v>>>7),v|61);
    return ((v^(v>>>14))>>>0)/4294967296;
  };
  // Draw each axis independently. Reserve space for connected spawns
  // without clamping random rolls to a single size in high-capacity rooms.
  const minSide=capacity===2?4:Math.ceil(Math.sqrt(capacity*5));
  const COLS=minSide+Math.floor(rand()*(capacity===2?9:7));
  const ROWS=minSide+Math.floor(rand()*(capacity===2?7:6));
  const N=COLS*ROWS;
  // Classic chooses one of four wall directions at each grid junction.
  const edges:Edge[]=[];
  for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
    const a=y*COLS+x;
    if(x+1<COLS)edges.push({a,b:a+1,x:x+1,y,axis:'v'});
    if(y+1<ROWS)edges.push({a,b:a+COLS,x,y:y+1,axis:'h'});
  }
  let walls:Edge[]=[],playableCells:number[]=[],a=0;
  for(;;){
    const stubs=Array.from({length:(COLS+1)*(ROWS+1)},()=>Math.floor(rand()*4));
    const stub=(x:number,y:number)=>stubs[y*(COLS+1)+x];
    const wall=(e:Edge)=>e.axis==='v'?stub(e.x,e.y)===1||stub(e.x,e.y+1)===3:
      stub(e.x,e.y)===2||stub(e.x+1,e.y)===0;
    walls=edges.filter(wall);
    const links=Array.from({length:N},()=>[] as number[]);
    for(const e of edges)if(!wall(e)){links[e.a].push(e.b);links[e.b].push(e.a);}
    a=Math.floor(rand()*N);
    playableCells=[a];const seen=new Set(playableCells);
    for(let i=0;i<playableCells.length;i++)for(const j of links[playableCells[i]])if(!seen.has(j)){
      seen.add(j);playableCells.push(j);
    }
    if(playableCells.length>=(capacity===2?4:capacity*4))break;
  }
  const group=(axis:'v'|'h')=>walls.filter(e=>e.axis===axis)
    .sort((a,b)=>a.y-b.y||a.x-b.x).map(e=>[e.x,e.y,1]);
  const b=playableCells[1+Math.floor(rand()*(playableCells.length-1))];
  const spawn=(i:number)=>({x:(i%COLS+.5)*CELL,y:(Math.floor(i/COLS)+.5)*CELL,angle:Math.floor(rand()*36)*Math.PI/18});
  const map={...makeMap(COLS,ROWS,group('v'),group('h'),[spawn(a),spawn(b)],CELL,Math.min(692/(COLS+.125),400/(ROWS+.125))),seed:seed>>>0,classic:true,playableCells};
  if(capacity>2){
    map.spawns.length=1;
    while(map.spawns.length<capacity){
      const spot=openSpawn(map,map.spawns)!;
      map.spawns.push({...spot,angle:Math.floor(rand()*36)*Math.PI/18});
    }
  }
  return map;
}
export function layoutKey(map:MapData){
  return map.width+'x'+map.height+':'+map.walls.map(w=>[w.x,w.y,w.w,w.h].join(',')).join(';');
}
export function nextMaze(seed:number,previous?:MapData,capacity=2){
  const key=previous?layoutKey(previous):null;
  let map=generateMaze(seed,capacity);
  while(layoutKey(map)===key)map=generateMaze(++seed,capacity);
  return map;
}

// Keep the original maze generator and choose a layout close to the display ratio.
export function fittedMaze(seed:number,previous?:MapData,ratio=1.65,capacity=2){
  const target=Math.max(.45,Math.min(2.8,ratio));
  let best=nextMaze(seed,previous,capacity);
  const error=(m:MapData)=>Math.abs(Math.log((m.width/m.height)/target));
  for(let i=1;i<48&&error(best)>.065;i++){
    const candidate=nextMaze((seed+i)>>>0,previous,capacity);
    if(error(candidate)<error(best))best=candidate;
  }
  return best;
}
