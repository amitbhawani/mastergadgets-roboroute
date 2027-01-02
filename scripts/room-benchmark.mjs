// Synthetic room with furniture, independent ground truth and sensor occlusion.
// No network, hardware, or personal files. A survey trajectory is supplied.
import {Grid,CELL,wrap} from '../navigation.mjs';
import {coverage,freshProfile,planPoint} from '../map-first.mjs';
import {SensorWorld} from '../sensor-model.mjs';
import {pathToFileURL} from 'node:url';
export function benchmark(observer,nearFloor=.40){
 const bounds={minX:-3,maxX:3,minZ:-2.25,maxZ:2.25};
 const world=new SensorWorld({bounds,nearFloor,walls:[
  {x0:-.6,x1:.6,z0:-.45,z1:.45},
  {x0:2.1,x1:3,z0:.3,z1:1.05},
  {x0:-3,x1:-2.4,z0:-1.05,z1:.60}
 ]});
 const grid=new Grid(.32),profile=freshProfile({x:0,z:0},5);
 const home={x:-1.5,z:-1.35,yaw:0};
 const path=[home,{x:1.5,z:-1.35},{x:1.5,z:1.35},{x:-1.5,z:1.35},home];
 let now=0,frame=0,cornerClear=0,clearFrames=0;
 const read=(p,last=false)=>{
  observer?.(p,world,home,last);
  if(world.collides(p,grid.radius))throw Error('Survey intersects a fixture');
  grid.evidence(world.depth(p,{dropEvery:13,frame:++frame}),now);
  if(coverage(grid,p,profile,null,now).verified)clearFrames++;
  now+=100;
 };
 let p={...home};
 for(const target of path.slice(1)){
  const delta={x:target.x-p.x,z:target.z-p.z},yaw=Math.atan2(delta.z,delta.x);
  const start={...p},n=Math.ceil(Math.hypot(delta.x,delta.z)/.035);
  // Slow full turn at each corner to expose surrounding geometry.
  const arc=2*Math.PI+wrap(yaw-start.yaw),steps=Math.ceil(arc/.08);
  for(let i=1;i<=steps;i++){p={...start,yaw:wrap(start.yaw+arc*i/steps)};read(p);}
  if(coverage(grid,p,profile,null,now).verified)cornerClear++;
  for(let i=1;i<=n;i++){p={x:start.x+delta.x*i/n,z:start.z+delta.z*i/n,yaw};read(p,target===home);}
 }
 let free=0,mapped=0,falseFree=0,objects=0,missedObjects=0;
 for(let i=-20;i<20;i++)for(let j=-15;j<15;j++){
  const blocked=world.occupied((i+.5)*CELL,(j+.5)*CELL),v=grid.cells.get(i+','+j);
  if(blocked){if(v?.kind==='floor')falseFree++;}else{free++;if(v?.kind==='floor')mapped++;}
 }
 for(const w of world.walls){
  const seen=[...grid.cells].some(([k,v])=>{
   const [i,j]=k.split(',').map(Number),x=(i+.5)*CELL,z=(j+.5)*CELL;
   return v.kind==='obstacle'&&x>=w.x0-CELL&&x<=w.x1+CELL&&z>=w.z0-CELL&&z<=w.z1+CELL;});
  if(seen)objects++;else missedObjects++;
 }
 const other=path[2],canPlan=!!planPoint(grid,other,home,profile,new Set());
 return {input:'scripted survey, synthetic forward depth, no pose noise',frame,free,mapped,missed:free-mapped,
    fraction:+(mapped/free).toFixed(4),falseFree,objects,missedObjects,cornerClear,clearFrames,canPlan,hardwareAcceptance:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(benchmark());
