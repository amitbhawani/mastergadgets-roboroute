// Off-robot diagnostic. Rotate the simulated FOV, never send commands.
import {Grid} from '../navigation.mjs';
import {SensorWorld} from '../sensor-model.mjs';
import {freshProfile,coverage} from '../map-first.mjs';
const rows=[];
for(const nearFloor of [.40,.25,.15])for(const offset of [0,.05,.10]){
 const p={x:offset,z:offset,yaw:0},g=new Grid(.32),world=new SensorWorld({nearFloor});
 let first=null;
 for(let n=0;n<36;n++){
  const q={...p,yaw:n*Math.PI/18};
  g.evidence(world.depth(q),n*100);
  if(n===0)first=coverage(g,p,freshProfile(p),null,0);
 }
 const sweep=coverage(g,p,freshProfile(p),null,3500);
 rows.push({nearFloor,offset,first:first.clear,total:sweep.total,afterSweep:sweep.clear,unseen:sweep.unseen,verified:sweep.verified});
}
console.table(rows);
