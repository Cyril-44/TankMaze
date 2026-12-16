import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CFG,DT,driveTank,idle,makeMap} from '../src/index.ts';
import {tankOverlaps,TANK_TREADS,turnTank} from '../src/tank-shape.ts';
const length=TANK_TREADS[0].w,front=TANK_TREADS[0].x+length/2;
const map=makeMap(4,4,[],[],[{x:38,y:38,angle:0},{x:266,y:266,angle:0}]);
const wall={x:100,y:0,w:8,h:200};
const forward={...idle,throttle:1},back={...idle,throttle:-1};
const close=(actual:number,expected:number,tol=.001)=>assert.ok(Math.abs(actual-expected)<tol,`${actual} vs ${expected}`);

test('parallel contact, direct stop and immediate retreat do not share a slowdown coefficient',()=>{
  const frame={...map,walls:[wall]};
  const north={x:100-13,y:100,angle:-Math.PI/2};
  const slid=driveTank(north,forward,frame);close(slid.x,north.x);close(slid.y,north.y-CFG.speed*DT);
  const headOn={x:100-front,y:100,angle:0};
  let stopped=headOn;
  for(let i=0;i<100;i++)stopped=driveTank(stopped,forward,frame);
  close(stopped.x,headOn.x);close(stopped.y,headOn.y);
  const retreat=driveTank(stopped,back,frame);
  close(retreat.x,stopped.x-CFG.reverse*DT);close(retreat.y,stopped.y);
  assert.deepEqual(driveTank(headOn,idle,frame),headOn);
});
test('wall-constrained turn finds a small legal clearance rather than pinning the tank',()=>{
  const frame={...map,walls:[wall]};
  const start={x:100-front-.00002,y:100,angle:0};
  assert.ok(turnTank(start,CFG.turn*DT,frame.walls)<.002);
  let p=start;
  for(let i=0;i<12;i++){
    const next=driveTank(p,{...idle,turn:1},frame);
    assert.ok(next.angle>=p.angle&&next.angle-p.angle<=CFG.turn*DT+1e-7);
    assert.ok(Math.hypot(next.x-p.x,next.y-p.y)<.901);
    assert.equal(tankOverlaps(next,frame.walls),false);
    p=next;
  }
  assert.ok(p.angle>.65&&p.x<start.x-2);
});
test('turning away while holding forward escapes an inside corner without crossing either wall',()=>{
  const frame={...map,walls:[wall,{x:0,y:52,w:100,h:8}]};
  const start={x:100-front-.00002,y:73.00002,angle:0};let p=start;
  for(let i=0;i<38;i++){
    p=driveTank(p,i<24?{...forward,turn:1}:forward,frame);
    assert.equal(tankOverlaps(p,frame.walls),false);
  }
  assert.ok(p.y>start.y+35);assert.ok(p.angle>1.25);
});
test('wall clearance never pushes a nearby opponent or permits chassis overlap',()=>{
  const frame={...map,walls:[wall]};
  const p={x:100-front-.00002,y:100,angle:0};
  const other={x:p.x-length-.02,y:100,angle:0};
  const snapshot={...other};
  let advanced=p;
  for(let i=0;i<30;i++){
    advanced=driveTank(advanced,{...idle,turn:1},frame,other);
    assert.equal(tankOverlaps(advanced,frame.walls,other),false);
  }
  assert.deepEqual(other,snapshot);
});

test('unobstructed turning matches five Flash turn-then-move substeps per frame',()=>{
 const start={x:100,y:100,angle:.17};
 for(const [turn,throttle,speed] of [[1,1,CFG.speed],[-1,-1,-CFG.reverse]]){
   let actual={...start}, ref={...start};
   for(let i=0;i<25;i++){
     ref.angle+=turn*2*Math.PI/180;
     ref.x+=Math.cos(ref.angle)*speed/125;ref.y+=Math.sin(ref.angle)*speed/125;
   }
   for(let i=0;i<12;i++)actual=driveTank(actual,{...idle,throttle,turn},map);
   close(actual.x,ref.x);close(actual.y,ref.y);close(actual.angle,ref.angle);
 }
});
