import {HZ,REFERENCE_FPS,type Ball,type Game,type Tank} from '../../packages/core/src/index.ts';

const mix=(a:number,b:number,f:number)=>a+(b-a)*f;
const shortestAngle=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
export class ArenaPresentation {
  private key='';
  private tick=-1;
  private now=0;
  private fromTime=0;
  private interval=0;
  private oldTanks:Tank[]=[];
  private nextTanks:Tank[]=[];
  private oldBalls=new Map<number,Ball>();
  private nextBalls=new Map<number,Ball>();
  advance(dt:number){this.now+=Math.max(0,Math.min(250,dt));}
  capture(g:Game,key:string,remote:boolean){
    if(key!==this.key||g.tick<this.tick){
      this.key=key;this.tick=-1;this.nextTanks=[];this.nextBalls.clear();
    }
    if(g.tick===this.tick)return;
    // A 25 Hz movement frame alternates between two and three 60 Hz ticks.
    // When a packet arrives early continue from the displayed pose, never
    // skip a pending reflection point or extrapolate an unconfirmed hit.
    const gap=g.tick-this.tick;
    const period=remote&&gap>3?Math.min(65,gap*1000/HZ):1000/REFERENCE_FPS;
    if(remote&&this.tick>=0&&this.phase()<1){
      const tanks=this.nextTanks.map(t=>this.tank(t));
      const balls=new Map<number,Ball>();
      for(const [id,b] of this.nextBalls)balls.set(id,b.renderBend?b:this.ball(b));
      this.oldTanks=tanks;this.oldBalls=balls;
    }else{
      this.oldTanks=this.nextTanks;this.oldBalls=this.nextBalls;
    }
    this.interval=this.tick<0?0:period;
    this.fromTime=this.now;this.tick=g.tick;
    this.nextTanks=g.tanks.map(t=>({...t}));
    this.nextBalls=new Map(g.balls.filter(b=>b.uid!==undefined).map(b=>[b.uid!,{...b}]));
  }
  private phase(){
    // Draw just behind the logical state; never extrapolate through walls.
    return this.interval>0?Math.min(1,Math.max(0,(this.now-this.fromTime)/this.interval)):1;
  }
  tank(now:Tank):Tank{
    const p=this.oldTanks.find(t=>t.id===now.id);
    if(!p||!now.alive||!p.alive||Math.hypot(p.x-now.x,p.y-now.y)>24)return now;
    const f=this.phase();
    return {...now,x:mix(p.x,now.x,f),y:mix(p.y,now.y,f),angle:p.angle+shortestAngle(p.angle,now.angle)*f};
  }
  ball(now:Ball):Ball{
    const p=now.uid===undefined?undefined:this.oldBalls.get(now.uid);
    if(!p||Math.hypot(now.x-p.x,now.y-p.y)>30)return now;
    const f=this.phase(), bend=now.renderBend;
    if(!bend)return {...now,x:mix(p.x,now.x,f),y:mix(p.y,now.y,f)};
    const l=Math.hypot(bend.x-p.x,bend.y-p.y),r=Math.hypot(now.x-bend.x,now.y-bend.y);
    if(l+r<1e-6||l+r>30)return now;
    const d=(l+r)*f;
    if(d<l)return {...now,x:mix(p.x,bend.x,d/(l||1)),y:mix(p.y,bend.y,d/(l||1)),vx:p.vx,vy:p.vy};
    return {...now,x:mix(bend.x,now.x,(d-l)/(r||1)),y:mix(bend.y,now.y,(d-l)/(r||1))};
  }
}
