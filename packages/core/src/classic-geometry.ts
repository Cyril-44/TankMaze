import type {V} from './index.ts';

// Classic GameTank turret silhouettes, expressed in the prototype's forward/right axes.
// Colors and rendering stay separate from collision. Curves are sampled into short segments.
const SHAPES={
  bullet:{height:32.395,width:18.81,outlines:[[[8.883,-3.135],[22.99,-3.135],[22.99,3.135],[8.883,3.135],[0.0,0.0],[8.883,-3.135]]]},
  laser:{height:36.575,width:20.022,outlines:[[[20.879,0.752],[20.879,10.032],[20.837,10.032],[20.816,10.032],[19.878,9.939],[18.984,9.688],[18.136,9.28],[17.333,8.713],[16.575,7.988],[15.863,7.106],[15.466,6.502],[15.111,5.875],[14.797,5.225],[14.526,4.552],[14.296,3.855],[14.108,3.135],[13.982,2.508],[13.899,2.09],[13.815,1.254],[13.794,1.045],[13.752,0.021],[13.794,-1.045],[13.815,-1.254],[13.899,-2.09],[13.982,-2.508],[14.108,-3.135],[14.296,-3.847],[14.526,-4.535],[14.797,-5.199],[15.111,-5.838],[15.466,-6.453],[15.863,-7.043],[16.546,-7.903],[17.273,-8.613],[18.042,-9.175],[18.854,-9.588],[19.709,-9.853],[20.607,-9.969],[20.879,-9.99],[20.879,-0.732],[20.879,0.752]],[[20.879,-0.732],[20.9,-0.732],[20.9,-0.752],[27.17,-0.251],[27.149,0.167],[27.17,0.251],[20.9,0.752],[20.879,0.752],[20.879,-0.732]]]},
  frag:{height:33.44,width:18.81,outlines:[[[10.45,-4.18],[24.035,-4.18],[24.035,4.18],[10.45,4.18],[10.45,-4.18]]]},
  fragSpent:{height:22.969,width:18.81,outlines:[]},
  gatling:{height:37.599,width:18.81,outlines:[[[24.014,2.613],[24.014,4.18],[10.45,4.18],[10.45,2.613],[24.014,2.613]],[[10.45,2.613],[10.45,0.0],[24.014,0.0],[24.014,2.613],[10.45,2.613]],[[10.45,0.0],[10.45,-2.613],[24.014,-2.613],[24.014,0.0],[10.45,0.0]],[[10.45,-2.613],[10.45,-4.18],[24.014,-4.18],[24.014,-2.613],[10.45,-2.613]]]},
  homing:{height:36.805,width:18.81,outlines:[[[19.75,3.198],[19.75,0.0],[27.4,0.0],[19.75,3.198]],[[19.75,0.0],[19.75,3.198],[14.63,3.198],[9.51,3.198],[9.51,-3.198],[14.63,-3.198],[19.75,-3.198],[19.75,0.0]],[[19.75,0.0],[19.75,-3.198],[27.4,0.0],[19.75,0.0]]]},
  homingSpent:{height:22.05,width:18.81,outlines:[]},
  deathRay:{height:32.5,width:18.81,outlines:[[[21.025,4.18],[21.025,5.747],[21.013,5.958],[20.974,6.159],[20.91,6.348],[20.821,6.528],[20.706,6.697],[20.566,6.855],[20.407,6.996],[20.238,7.111],[20.059,7.2],[19.869,7.264],[19.669,7.302],[19.458,7.315],[19.247,7.302],[19.047,7.264],[18.857,7.2],[18.678,7.111],[18.509,6.996],[18.35,6.855],[18.21,6.697],[18.095,6.528],[18.005,6.348],[17.941,6.159],[17.903,5.958],[17.89,5.747],[17.89,4.18],[17.89,-4.18],[17.89,-5.747],[17.903,-5.958],[17.941,-6.159],[18.005,-6.348],[18.095,-6.528],[18.21,-6.697],[18.35,-6.855],[18.509,-6.996],[18.678,-7.111],[18.857,-7.2],[19.047,-7.264],[19.247,-7.302],[19.458,-7.315],[19.669,-7.302],[19.869,-7.264],[20.059,-7.2],[20.238,-7.111],[20.407,-6.996],[20.566,-6.855],[20.706,-6.697],[20.821,-6.528],[20.91,-6.348],[20.974,-6.159],[21.013,-5.958],[21.025,-5.747],[21.025,-4.18],[21.025,4.18]],[[16.323,4.18],[16.323,5.789],[16.304,5.993],[16.263,6.186],[16.198,6.369],[16.109,6.542],[15.998,6.704],[15.863,6.855],[15.705,6.996],[15.536,7.111],[15.356,7.2],[15.166,7.264],[14.966,7.302],[14.755,7.315],[14.545,7.302],[14.344,7.264],[14.155,7.2],[13.975,7.111],[13.806,6.996],[13.648,6.855],[13.513,6.704],[13.402,6.542],[13.313,6.369],[13.248,6.186],[13.206,5.993],[13.188,5.789],[13.188,4.18],[13.188,-4.18],[13.188,-5.789],[13.206,-5.993],[13.248,-6.186],[13.313,-6.369],[13.402,-6.542],[13.513,-6.704],[13.648,-6.855],[13.806,-6.996],[13.975,-7.111],[14.155,-7.2],[14.344,-7.264],[14.545,-7.302],[14.755,-7.315],[14.966,-7.302],[15.166,-7.264],[15.356,-7.2],[15.536,-7.111],[15.705,-6.996],[15.863,-6.855],[15.998,-6.704],[16.109,-6.542],[16.198,-6.369],[16.263,-6.186],[16.304,-5.993],[16.323,-5.789],[16.323,-4.18],[16.323,4.18]],[[17.89,4.18],[16.323,4.18],[16.323,-4.18],[17.89,-4.18],[17.89,4.18]],[[21.025,-4.18],[23.095,-4.18],[23.095,4.18],[21.025,4.18],[21.025,-4.18]]]},
  mine:{height:20.984,width:23.951,outlines:[]},
  remote:{height:41.382,width:18.81,outlines:[[[19.75,3.198],[15.738,3.198],[15.738,-3.198],[19.75,-3.198],[19.75,0.0],[19.75,3.198]],[[19.75,3.198],[19.75,0.0],[27.4,0.0],[19.75,3.198]],[[19.75,0.0],[19.75,-3.198],[27.4,0.0],[19.75,0.0]],[[15.738,-3.198],[15.738,3.198],[14.63,3.198],[9.51,7.022],[8.235,7.022],[9.51,3.198],[9.51,-3.198],[8.235,-7.022],[9.51,-7.022],[14.63,-3.198],[15.738,-3.198]]]},
  remoteSpent:{height:26.627,width:18.81,outlines:[]},
} as const;
export type TurretMode=keyof typeof SHAPES;
export const CLASSIC_BODY={x:0,y:0,w:81*.0055*76,h:61*.0055*76} as const;
export const turretShapes=(mode:TurretMode)=>SHAPES[mode].outlines;
export const worldPoint=(p:V&{angle:number},x:number,y:number)=>({
  x:p.x+x*Math.cos(p.angle)-y*Math.sin(p.angle),
  y:p.y+x*Math.sin(p.angle)+y*Math.cos(p.angle),
});
export function localPoint(p:V&{angle:number},u:V){
  const x=u.x-p.x,y=u.y-p.y,c=Math.cos(p.angle),s=Math.sin(p.angle);
  return {x:x*c+y*s,y:-x*s+y*c};
}
function inPolygon(x:number,y:number,p:readonly (readonly number[])[]){
  let inside=false;
  for(let i=0,j=p.length-1;i<p.length;j=i++){
    const [a,b]=p[i],[c,d]=p[j];
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside;
  }
  return inside;
}
// Cheap broad phase for distant bullets and for each laser sample. The
// enclosing radius is derived from the actual hull and turret vertices.
const reach=Math.ceil(Math.max(Math.hypot(CLASSIC_BODY.w/2,CLASSIC_BODY.h/2),
  ...Object.values(SHAPES).flatMap(s=>s.outlines.flatMap(line=>line.map(([x,y])=>Math.hypot(x,y))))));
export function classicTankHit(p:V&{angle:number;turret?:TurretMode},u:V){
  if(Math.abs(p.x-u.x)>reach||Math.abs(p.y-u.y)>reach)return false;
  const {x,y}=localPoint(p,u);
  if(Math.abs(x)<=CLASSIC_BODY.w/2&&Math.abs(y)<=CLASSIC_BODY.h/2)return true;
  return turretShapes(p.turret??'bullet').some(outline=>inPolygon(x,y,outline));
}
export function classicBodyHit(p:V&{angle:number},u:V){
  const {x,y}=localPoint(p,u);
  return Math.abs(x)<=CLASSIC_BODY.w/2&&Math.abs(y)<=CLASSIC_BODY.h/2;
}
const ax=CLASSIC_BODY.w/2, ay=CLASSIC_BODY.h/2;
// GameTank sprite 69 uses four front probes, five on each other edge,
// and a different set of extra front probes for the active turret.
const nose=[-1,-.5,.5,1].map(k=>[ax,k*ay]);
const tail=[-1,-.5,0,.5,1].map(k=>[-ax,k*ay]);
const flanks=[2/3,1/3,0,-1/3,-2/3];
const left=flanks.map(k=>[k*ax,-ay]);
const right=flanks.map(k=>[k*ax,ay]);
export function classicWallProbeGroups(mode:TurretMode){
  const s=SHAPES[mode];
  let front=nose;
  if(mode==='laser')front=[...nose,[s.height*11.5/16,0],[s.height*9/16,0],
    [1.2*ax,-ay/2],[1.2*ax,ay/2]];
  else if(mode!=='homingSpent'&&mode!=='remoteSpent'&&mode!=='fragSpent'){
    const tip=s.height*11/(mode==='gatling'||mode==='deathRay'?17:16);
    front=[...nose,[tip,-s.width/6],[tip,s.width/6]];
  }
  return {front,rear:tail,left,right};
}
export function classicWallPoints(mode:TurretMode){
  const g=classicWallProbeGroups(mode);
  return [...g.front,...g.rear,...g.left,...g.right];
}
