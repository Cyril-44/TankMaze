import {makeMap,type MapData} from './index.ts';
const COLS=8, ROWS=6, CELL=76, N=COLS*ROWS;
type Edge={a:number;b:number;x:number;y:number;axis:'v'|'h'};
const openings=(e:Edge)=>(e.axis==='v'&&((e.x===1&&e.y===0)||(e.x===COLS-1&&e.y===ROWS-1)));
export type SeededMaze=MapData & {seed:number};
export function generateMaze(seed:number):SeededMaze{
  let state=seed>>>0;
  const rand=()=>{
    state=(state+0x6D2B79F5)>>>0;
    let v=Math.imul(state^(state>>>15),state|1);
    v^=v+Math.imul(v^(v>>>7),v|61);
    return ((v^(v>>>14))>>>0)/4294967296;
  };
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
  // Both tanks get an open lane directly ahead at spawn.
  const optional=edges.filter(e=>!openings(e));
  for(const e of edges.filter(openings))parent[root(e.a)]=root(e.b);
  for(let i=optional.length-1;i>0;i--){
    const j=Math.floor(rand()*(i+1));
    [optional[i],optional[j]]=[optional[j],optional[i]];
  }
  const closed:Edge[]=[];
  for(const e of optional){
    const a=root(e.a),b=root(e.b);
    if(a===b)closed.push(e);
    else parent[a]=b;
  }
  // Reopen some cycle edges after completing the spanning tree.
  // That preserves reachability and gives alternate routes instead of a single path.
  const loopCount=11+Math.floor(rand()*4);
  const walls=closed.slice(loopCount);
  const group=(axis:'v'|'h')=>walls.filter(e=>e.axis===axis)
    .sort((a,b)=>a.y-b.y||a.x-b.x).map(e=>[e.x,e.y,1]);
  return {...makeMap(COLS,ROWS,group('v'),group('h'),[
    {x:CELL/2,y:CELL/2,angle:0},
    {x:(COLS-.5)*CELL,y:(ROWS-.5)*CELL,angle:Math.PI}
  ],CELL),seed:seed>>>0};
}
export function layoutKey(map:MapData){
  return map.walls.map(w=>[w.x,w.y,w.w,w.h].join(',')).join(';');
}
export function nextMaze(seed:number,previous?:MapData){
  const key=previous?layoutKey(previous):null;
  let map=generateMaze(seed);
  while(layoutKey(map)===key)map=generateMaze(++seed);
  return map;
}
