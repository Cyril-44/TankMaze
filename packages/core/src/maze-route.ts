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
const cellIndex=(p:V,c:number,cols:number,rows:number)=>
  Math.min(rows-1,Math.max(0,Math.floor(p.y/c)))*cols+Math.min(cols-1,Math.max(0,Math.floor(p.x/c)));
export function nearbyMazeRoutes(map:MapData,from:V,maxSteps=2){
  const {cols,rows,centers,edges}=grid(map);
  if(!centers.length)return [];
  const start=cellIndex(from,map.cell,cols,rows);
  const routes=[{index:start,steps:0,first:centers[start]}],marked=new Set([start]);
  for(let i=0;i<routes.length;i++){
    const r=routes[i];
    if(r.steps>=maxSteps)continue;
    for(const index of edges[r.index]){
      if(marked.has(index))continue;
      marked.add(index);routes.push({index,steps:r.steps+1,first:r.steps===0?centers[index]:r.first});
    }
  }
  return routes.map(({index,steps,first})=>({end:centers[index],first,steps}));
}
function path(map:MapData,from:V,to:V):V[]{
  const {cols,rows,centers,edges}=grid(map),c=map.cell;
  if(!centers.length)return [];
  const start=cellIndex(from,c,cols,rows),goal=cellIndex(to,c,cols,rows),parent=Array<number>(centers.length).fill(-1);
  const q=[start];parent[start]=start;
  for(let i=0;i<q.length&&parent[goal]<0;i++)for(const next of edges[q[i]]){
    if(parent[next]<0){parent[next]=q[i];q.push(next);}
  }
  if(parent[goal]<0)return [];
  const out:V[]=[];
  for(let at=goal;;at=parent[at]){
    out.push(centers[at]);if(at===start)return out;
  }
}
export function nextMazeCell(map:MapData,from:V,to:V):V|null{
  const route=path(map,from,to);
  return route.at(-2)??null;
}
export function chasePoint(map:MapData,from:V,to:V,clearance=radius()):V|null{
  const visible=(a:V,b:V)=>!firstWall(a,{x:b.x-a.x,y:b.y-a.y},clearance,map.walls);
  if(visible(from,to))return to;
  // Prefer the furthest reachable point on this route without clipping a wall corner.
  return path(map,from,to).find(p=>Math.hypot(p.x-from.x,p.y-from.y)>.05&&visible(from,p))??null;
}

// Classic's route table uses unit cardinal and sqrt(2) diagonal costs.
// A diagonal is legal only when all four sides of that 2×2 crossing are open.
type ClassicRoutes={edges:number[][];distances:Map<number,number[]>};
const classic=new WeakMap<MapData,ClassicRoutes>();
function classicGraph(map:MapData,g:Grid){
  const saved=classic.get(map);if(saved)return saved;
  const {cols,rows,edges,centers}=g;
  const joined=(i:number,j:number)=>edges[i].includes(j);
  const routable=centers.map((_,i)=>{
    const x=i%cols,y=Math.floor(i/cols);
    const diagonals=[[-1,1],[1,1],[-1,-1],[1,-1]].flatMap(([dx,dy])=>{
      const q=x+dx,r=y+dy;
      if(q<0||q>=cols||r<0||r>=rows)return [];
      const horiz=y*cols+q,vert=r*cols+x,next=r*cols+q;
      return joined(i,horiz)&&joined(i,vert)&&joined(horiz,next)&&joined(vert,next)?[next]:[];
    });
    return [...diagonals,...edges[i]];
  });
  const entry={edges:routable,distances:new Map<number,number[]>()};classic.set(map,entry);return entry;
}
export function classicHomingGuide(map:MapData,from:V,targets:readonly (V&{id:number;alive:boolean})[],owner:number){
  const board=grid(map),{cols,rows,centers}=board;
  const g=classicGraph(map,board);
  const cell=(p:V)=>cellIndex(p,map.cell,cols,rows);
  const start=cell(from);
  let d=g.distances.get(start);
  if(!d){
    d=Array<number>(centers.length).fill(Infinity);d[start]=0;
    const seen=new Uint8Array(centers.length);
    for(let i=0;i<centers.length;i++){
      let best=-1;
      for(let j=0;j<d.length;j++)if(!seen[j]&&(best<0||d[j]<d[best]))best=j;
      if(best<0||!Number.isFinite(d[best]))break;
      seen[best]=1;
      for(const other of g.edges[best]){
        const cost=(best%cols===other%cols||Math.floor(best/cols)===Math.floor(other/cols))?1:Math.SQRT2;
        d[other]=Math.min(d[other],d[best]+cost);
      }
    }
    g.distances.set(start,d);
  }
  let best=Infinity,target:(typeof targets)[number]|undefined, destination=-1;
  for(const t of targets)if(t.alive){
    const at=cell(t),n=d[at];
    if(!Number.isFinite(n))continue;
    if(n<best-1e-8||Math.abs(n-best)<=1e-8&&t.id!==owner){
      best=n;target=t;destination=at;
    }
  }
  if(!target)return null;
  if(destination===start)return {point:{x:target.x,y:target.y},target:target.id,distance:best};
  const edgeCost=(a:number,b:number)=>a%cols===b%cols||Math.floor(a/cols)===Math.floor(b/cols)?1:Math.SQRT2;
  let at=destination;
  while(at!==start){
    let prior=at;
    // Follow an edge that really belongs to a shortest route. Minimum
    // distance alone can choose a more expensive diagonal predecessor.
    for(const j of g.edges[at])if(Math.abs(d[j]+edgeCost(j,at)-d[at])<1e-8){prior=j;break;}
    if(prior===start){
      const next=centers[at];
      // A step that is legal centre-to-centre can cut across a wall end
      // from a point off centre. First return to the open centre in that case.
      const point=map.classic&&firstWall(from,{x:next.x-from.x,y:next.y-from.y},1.5,map.walls)?centers[start]:next;
      return {point,target:target.id,distance:best};
    }
    if(prior===at)return null;
    at=prior;
  }
  return null;
}
