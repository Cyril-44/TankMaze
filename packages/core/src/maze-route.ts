import {CFG,firstWall,type MapData,type V} from './index.ts';

type Grid={cols:number;rows:number;centers:V[];edges:number[][]};
const graphs=new WeakMap<MapData,Grid>();
const radius=()=>CFG.ballRadius+1;
function clear(map:MapData,a:V,b:V){
  return !firstWall(a,{x:b.x-a.x,y:b.y-a.y},radius(),map.walls);
}
function grid(map:MapData){
  const cached=graphs.get(map);if(cached)return cached;
  const c=map.cell, cols=Math.floor(map.width/c), rows=Math.floor(map.height/c);
  const centers=Array.from({length:cols*rows},(_,i)=>({x:(i%cols+.5)*c,y:(Math.floor(i/cols)+.5)*c}));
  const edges=centers.map((p,i)=>{
    const x=i%cols,y=Math.floor(i/cols);
    return [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]
      .filter(([u,v])=>u>=0&&u<cols&&v>=0&&v<rows)
      .map(([u,v])=>v*cols+u).filter(j=>clear(map,p,centers[j]));
  });
  const g={cols,rows,centers,edges};graphs.set(map,g);return g;
}
export function chasePoint(map:MapData,from:V,to:V):V|null{
  if(clear(map,from,to))return to;
  const {cols,rows,centers,edges}=grid(map),c=map.cell;
  if(!centers.length)return null;
  const cell=(p:V)=>Math.min(rows-1,Math.max(0,Math.floor(p.y/c)))*cols
    +Math.min(cols-1,Math.max(0,Math.floor(p.x/c)));
  const start=cell(from),goal=cell(to),parent=Array<number>(centers.length).fill(-1);
  const q=[start];parent[start]=start;
  for(let i=0;i<q.length&&parent[goal]<0;i++)for(const next of edges[q[i]]){
    if(parent[next]<0){parent[next]=q[i];q.push(next);}
  }
  if(parent[goal]<0)return null;
  // Prefer the furthest reachable point on this route without clipping a wall corner.
  for(let at=goal;;at=parent[at]){
    const p=centers[at];
    if(Math.hypot(p.x-from.x,p.y-from.y)>.05&&clear(map,from,p))return p;
    if(at===start)break;
  }
  return null;
}
