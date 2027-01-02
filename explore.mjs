import {CELL,dist,wrap} from './navigation.mjs';
// This is a bounded supervised exploration, not a whole-home SLAM guarantee.
// Never use historical floor, unknown cells, or a stale floor cell as clearance.
export const EXPLORE_RADIUS=2,EXPLORE_METERS=4,EXPLORE_MS=60000,EXPLORE_SONAR=100,EXPLORE_FRESH_MS=5000;
const idx=p=>[Math.floor(p.x/CELL),Math.floor(p.z/CELL)];
const center=(i,j)=>({x:(i+.5)*CELL,z:(j+.5)*CELL});
export function freshFootprint(grid,p,now){
 const [i,j]=idx(p),n=Math.ceil((grid.radius+CELL*.35)/CELL);
 for(let di=-n;di<=n;di++)for(let dj=-n;dj<=n;dj++){
  if(Math.hypot(di,dj)*CELL>grid.radius+CELL*.35)continue;
  const v=grid.cells.get((i+di)+','+(j+dj));
  if(v?.kind!=='floor'||!Number.isFinite(v.at)||now-v.at>EXPLORE_FRESH_MS)return false;
 }
 return true;
}
export function freshSegment(grid,a,b,now){
 const n=Math.max(1,Math.ceil(dist(a,b)/(CELL/3)));
 for(let i=0;i<=n;i++){let t=i/n;if(!freshFootprint(grid,{x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t},now))return false;}
 return true;
}
export const visitKey=p=>idx(p).join(',');
export function chooseExploreTarget(grid,p,origin,visited,now){
 if(!freshFootprint(grid,p,now))return null;
 let best=null;
 for(let off=-Math.PI;off<=Math.PI+.01;off+=Math.PI/8)for(const d of [.45,.65,.85]){
  const a=p.yaw+off,q={x:p.x+d*Math.cos(a),z:p.z+d*Math.sin(a)};
  if(dist(q,origin)>EXPLORE_RADIUS||visited.has(visitKey(q))||!freshSegment(grid,p,q,now))continue;
  // Prefer a forward step to a new boundary of the currently verified floor.
  const [i,j]=idx(q);let unknown=0;
  for(let x=-3;x<=3;x++)for(let z=-3;z<=3;z++)if(!grid.cells.has((i+x)+','+(j+z)))unknown++;
  const score=unknown*.1+d-Math.abs(wrap(a-p.yaw))*.55;
  if(!best||score>best.score)best={...q,score};
 }
 return best;
}
