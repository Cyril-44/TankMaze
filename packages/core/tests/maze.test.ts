import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CFG,wallHit} from '../src/index.ts';
import {generateMaze,nextMaze,layoutKey} from '../src/maze.ts';
test('256 random mazes connect all cells, allow both starts, and have optional paths',()=>{
 const signatures=new Set<string>();
 for(let seed=0;seed<256;seed++){
   const m=generateMaze(seed), c=m.cell, [p0,p1]=m.spawns;
   const at=(x:number,y:number)=>x+','+y;
   const reachable=new Set([at(p0.x,p0.y)]), q=[p0];
   const can=(x:number,y:number,dx:number,dy:number)=>!m.walls.some(w=>wallHit({x,y},{x:dx,y:dy},CFG.radius,w));
   let links=0;
   for(let i=0;i<q.length;i++){
     const {x,y}=q[i];
     for(const [dx,dy] of [[c,0],[-c,0],[0,c],[0,-c]]){
       const nx=x+dx,ny=y+dy,id=at(nx,ny);
       if(nx<0||ny<0||nx>=m.width||ny>=m.height||!can(x,y,dx,dy))continue;
       links++;
       if(!reachable.has(id)){reachable.add(id);q.push({x:nx,y:ny,angle:0});}
     }
   }
   assert.equal(reachable.size,48);
   assert.ok(reachable.has(at(p1.x,p1.y)));
   assert.ok(can(p0.x,p0.y,c,0)&&can(p1.x,p1.y,-c,0));
   assert.ok(links/2>=58&&links/2<=61);
   signatures.add(layoutKey(m));
 }
 assert.equal(signatures.size,256);
});
test('a seed is reproducible, but consecutive rounds reject the same wall layout',()=>{
 const a=generateMaze(12345);
 assert.deepEqual(a,generateMaze(12345));
 assert.notEqual(layoutKey(a),layoutKey(nextMaze(12345,a)));
 assert.deepEqual(nextMaze(12345,a),nextMaze(12345,a));
});
