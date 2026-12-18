import assert from 'node:assert/strict';
import {test} from 'node:test';
import {movedTank} from '../src/index.ts';
import {generateMaze,nextMaze,layoutKey} from '../src/maze.ts';
test('256 random mazes share a playable connected component and keep the other areas intact',()=>{
 const signatures=new Set<string>(), dimensions=new Set<string>(), startAngles=new Set<number>(); let disconnected=0;
 for(let seed=0;seed<256;seed++){
   const m=generateMaze(seed), c=m.cell, [p0,p1]=m.spawns;
   const at=(x:number,y:number)=>x+','+y;
   const reachable=new Set([at(p0.x,p0.y)]), q=[p0];
   const can=(x:number,y:number,dx:number,dy:number)=>{
     const q=movedTank({x,y,angle:Math.atan2(dy,dx)},{x:dx,y:dy},m.walls);
     return Math.hypot(q.x-x-dx,q.y-y-dy)<1e-3;
   };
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
   const cols=m.width/c, rows=m.height/c;
   assert.ok(cols>=4&&cols<=12&&rows>=4&&rows<=10);
   dimensions.add(cols+'×'+rows);
   assert.equal(reachable.size,m.playableCells!.length);
   assert.ok(reachable.size>=4);
   if(reachable.size<cols*rows)disconnected++;
   for(const i of m.playableCells!)assert.ok(reachable.has(at((i%cols+.5)*c,(Math.floor(i/cols)+.5)*c)));
   assert.ok(reachable.has(at(p1.x,p1.y)));
   assert.notEqual(at(p0.x,p0.y),at(p1.x,p1.y));
   startAngles.add(p0.angle);
   assert.ok(Math.abs(p0.angle/(Math.PI/18)-Math.round(p0.angle/(Math.PI/18)))<1e-8);
   const possible=(cols-1)*rows+(rows-1)*cols;
   assert.ok(links/2>=reachable.size-1&&links/2<=possible);
   signatures.add(layoutKey(m));
 }
 assert.equal(signatures.size,256);assert.ok(disconnected>0);assert.equal(startAngles.size,36);
 assert.ok(dimensions.size>=50&&dimensions.has('4×4')&&dimensions.has('12×10'));
});
test('a seed is reproducible, but consecutive rounds reject the same wall layout',()=>{
 const a=generateMaze(12345);
 assert.deepEqual(a,generateMaze(12345));
 assert.notEqual(layoutKey(a),layoutKey(nextMaze(12345,a)));
 assert.deepEqual(nextMaze(12345,a),nextMaze(12345,a));
});

test('room dimensions vary independently across all capacities, including square and portrait maps',()=>{
 for(let capacity=2;capacity<=16;capacity++){
   const sizes=new Set<string>(),shapes=new Set<number>();
   for(let seed=0;seed<96;seed++){
     const map=generateMaze(seed,capacity);
     assert.equal(map.spawns.length,capacity);
     assert.ok(map.playableCells!.length>=(capacity===2?4:4*capacity));
     sizes.add(map.width+'x'+map.height);
     shapes.add(Math.sign(map.width-map.height));
   }
   assert.ok(sizes.size>=25,'map variety at capacity '+capacity);
   assert.equal(shapes.size,3);
 }
});
