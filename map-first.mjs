// Map-first navigation. Historical observations guide the global planner;
// only recently measured floor authorizes motion. Unknown is not free space.
import {CELL,dist,wrap,finite} from './navigation.mjs';
export const SURVEY_RADII=[2,5,10], FORWARD_CLEAR=100, PIVOT_CLEAR=75;
const ij=p=>[Math.floor(p.x/CELL),Math.floor(p.z/CELL)], key=(i,j)=>i+','+j, center=(i,j)=>({x:(i+.5)*CELL,z:(j+.5)*CELL});
const steps=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
export const validPoint=p=>p&&finite(p.x)&&finite(p.z);
export const cellKey=p=>key(...ij(p));
export function validateProfile(p){return p?.format===1&&SURVEY_RADII.includes(p.radius)&&validPoint(p.origin)&&p.targets&&typeof p.targets==='object'&&!Array.isArray(p.targets)&&['home','kitchen'].every(k=>p.targets[k]==null||validPoint(p.targets[k]));}
export function freshProfile(origin,radius=5){return {format:1,radius,origin:{x:origin.x,z:origin.z},targets:{home:{x:origin.x,z:origin.z},kitchen:null}};}
export function inBoundary(p,profile,margin=0){return validPoint(p)&&dist(p,profile.origin)+margin<=profile.radius;}
export function clearAt(grid,p,profile,risk,now=null,report=null){
 // Measure using actual cell edges, not just their centres: conservative
 // footprint inflation includes uncertainty at the boundary of grid cells.
 if(profile&&!inBoundary(p,profile,grid.radius+.10))return false;
 const [i,j]=ij(p),n=Math.ceil((grid.radius+.12)/CELL);
 for(let a=i-n;a<=i+n;a++)for(let b=j-n;b<=j+n;b++){
  const dx=Math.max(a*CELL-p.x,0,p.x-(a+1)*CELL),dz=Math.max(b*CELL-p.z,0,p.z-(b+1)*CELL);
  if(Math.hypot(dx,dz)>grid.radius+.055)continue;
  const k=key(a,b),v=grid.cells.get(k);
  const unsafe=v?.kind!=='floor'||risk?.has(k)||now!==null&&(!Number.isFinite(v.at)||now-v.at>5000||v.at>now);
  if(report){
   report.total++;
   if(!unsafe)report.clear++;
   else if(v?.kind==='obstacle'||risk?.has(k))report.blocked++;
   else if(v?.kind==='floor')report.stale++;
   else report.unseen++;
  }else if(unsafe)return false;
 }
 return !report||report.total>0&&report.total===report.clear;
}
export function coverage(grid,p,profile,risk,now){
 const r={total:0,clear:0,blocked:0,unseen:0,stale:0};
 r.verified=clearAt(grid,p,profile,risk,now,r);
 return r;
}
export function liveClear(grid,p,profile,risk,now){return clearAt(grid,p,profile,risk,now);}
export function liveSegment(grid,a,b,profile,risk,now){const n=Math.max(1,Math.ceil(dist(a,b)/.045));for(let i=0;i<=n;i++){const t=i/n;if(!liveClear(grid,{x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t},profile,risk,now))return false;}return true;}
class Heap{
 constructor(){this.a=[];}
 push(v){const a=this.a;let i=a.push(v)-1;while(i){let p=(i-1)>>1;if(a[p].f<=a[i].f)break;[a[p],a[i]]=[a[i],a[p]];i=p;}}
 pop(){const a=this.a,r=a[0],v=a.pop();if(a.length){a[0]=v;let i=0;for(;;){let j=i*2+1;if(j>=a.length)break;if(j+1<a.length&&a[j+1].f<a[j].f)j++;if(a[i].f<=a[j].f)break;[a[i],a[j]]=[a[j],a[i]];i=j;}}return r;}
}
function unknownAround(grid,p,profile){const [i,j]=ij(p);let n=0;for(let a=-6;a<=6;a++)for(let b=-6;b<=6;b++){if(a*a+b*b>36||a*a+b*b<9)continue;const q=center(i+a,j+b);if(inBoundary(q,profile)&&!grid.cells.has(key(i+a,j+b)))n++;}return n;}
function graph(grid,start,profile,risk,goal,visited){
 const [si,sj]=ij(start),sk=key(si,sj),gk=goal?cellKey(goal):null,cache=new Map();
 const clear=(i,j)=>{const k=key(i,j);if(!cache.has(k))cache.set(k,clearAt(grid,center(i,j),profile,risk));return cache.get(k);};
 if(!clearAt(grid,start,profile,risk)||!clear(si,sj)||goal&&!clearAt(grid,goal,profile,risk))return null;
 const open=new Heap(),cost=new Map([[sk,0]]),parents=new Map(),closed=new Set();
 const heuristic=(i,j)=>goal?dist(center(i,j),goal)/CELL:0;
 open.push({i:si,j:sj,g:0,f:heuristic(si,sj)});let chosen=null,best=-Infinity,reachable=0,frontiers=0;
 while(open.a.length&&closed.size<22000){
  const c=open.pop(),k=key(c.i,c.j);if(closed.has(k))continue;closed.add(k);reachable++;
  if(goal&&k===gk){chosen=k;break;}
  if(!goal&&(c.i+c.j)%2===0){
   const p=center(c.i,c.j),d=dist(start,p);
   if(d>=.30&&!visited.has(k)){
    const unknown=unknownAround(grid,p,profile);
    if(unknown>=3){frontiers++;const angle=Math.abs(wrap(Math.atan2(p.z-start.z,p.x-start.x)-(start.yaw||0)));const score=unknown*.09-c.g*.055-angle*.2;if(score>best){chosen=k;best=score;}}
   }
  }
  for(const [di,dj] of steps){
   const i=c.i+di,j=c.j+dj,n=key(i,j);if(closed.has(n)||!clear(i,j)||di&&dj&&(!clear(c.i+di,c.j)||!clear(c.i,c.j+dj)))continue;
   const g=c.g+Math.hypot(di,dj);if(g>=(cost.get(n)??Infinity))continue;cost.set(n,g);parents.set(n,k);open.push({i,j,g,f:g+heuristic(i,j)});
  }
 }
 if(!chosen)return {path:null,reachable,frontiers};
 const path=[];for(let k=chosen;k;k=parents.get(k)){const [i,j]=k.split(',').map(Number);path.push(center(i,j));}
 path.reverse();path[0]={x:start.x,z:start.z};if(goal&&dist(path.at(-1),goal)>.015)path.push({...goal});
 return {path,reachable,frontiers};
}
export function planPoint(grid,start,goal,profile,risk){return graph(grid,start,profile,risk,goal,null)?.path||null;}
export function planFrontier(grid,start,profile,risk,visited=new Set()){return graph(grid,start,profile,risk,null,visited)||{path:null,reachable:0,frontiers:0};}
export function nextLiveTarget(grid,p,path,profile,risk,now){
 if(!path||!liveClear(grid,p,profile,risk,now))return null;
 let target=null;for(const q of path){const d=dist(p,q);if(d<.09)continue;if(d>.42||!liveSegment(grid,p,q,profile,risk,now))break;target=q;}
 return target;
}
// Sonar beam does not identify object width or exact location. Overlay an
// uncertainty sector as temporary risk, never infer FREE cells from the beam.
export function sonarRisk(p,cm,footprint){
 const cells=new Set();if(!validPoint(p)||!finite(cm,45,200))return cells;
 const range=cm/100+footprint*.65,angle=p.yaw;
 const q={x:p.x+Math.cos(angle)*range,z:p.z+Math.sin(angle)*range};
 const [i,j]=ij(q),n=5;
 for(let a=i-n;a<=i+n;a++)for(let b=j-n;b<=j+n;b++){
  const c=center(a,b),dx=c.x-p.x,dz=c.z-p.z,along=dx*Math.cos(angle)+dz*Math.sin(angle),cross=-dx*Math.sin(angle)+dz*Math.cos(angle);
  if(Math.abs(along-range)<=.24&&Math.abs(cross)<=.22+.22*range)cells.add(key(a,b));
 }
 return cells;
}
export function mapStats(grid,profile){
 let floor=0,obstacles=0;for(const [k,v] of grid.cells){const [i,j]=k.split(',').map(Number);if(!inBoundary(center(i,j),profile))continue;if(v.kind==='floor')floor++;else obstacles++;}
 return {floorM2:floor*CELL*CELL,obstacleM2:obstacles*CELL*CELL,observedCells:floor+obstacles};
}
