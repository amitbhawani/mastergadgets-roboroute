// Metric occupancy map; unknown cells are not traversable. x/z are ARCore world metres.
export const CELL=.15, LIMIT=.65, CLEAR=45, POSE_TTL=700, DEPTH_TTL=1600, SONAR_TTL=550, LINK_TTL=650, LEASE=1000;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const finite=(x,min=-100,max=100)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const key=(i,j)=>i+','+j, ij=(p)=>[Math.floor(p.x/CELL),Math.floor(p.z/CELL)], pos=(i,j)=>({x:(i+.5)*CELL,z:(j+.5)*CELL});
export function validPose(p){return !!p&&finite(p.x)&&finite(p.z)&&finite(p.yaw,-Math.PI-.01,Math.PI+.01);}
export class Grid{
 constructor(radius=.32){this.cells=new Map();this.radius=radius;this.revision=0;}
 add(x,z,kind,now){
  if(!finite(x)||!finite(z)||!['floor','obstacle'].includes(kind))return;
  const k=key(...ij({x,z})),old=this.cells.get(k);
  if(this.cells.size>=24000&&!old)return;
  // Occupied cells never become free merely because a later sparse frame misses the obstacle.
  // Repeated actual observed floor samples replace a blocked cell only if seen after the obstacle.
  if(kind==='obstacle'){this.cells.set(k,{kind:'obstacle',at:now,clearCount:0,lastClear:-Infinity});this.revision++;return;}
  if(old?.kind==='obstacle'){
   if(now-old.at<500||now-old.lastClear<150)return;
   old.clearCount++;old.lastClear=now;
   if(old.clearCount<3)return;
  }
  this.cells.set(k,{kind:'floor',at:now});this.revision++;
 }
 evidence(points,now){const seen=new Set(),floor=[];for(const p of points||[]){if(!Array.isArray(p)||p.length!==3||!finite(p[0])||!finite(p[1])||!['floor','obstacle'].includes(p[2]))continue;
  const k=key(...ij({x:p[0],z:p[1]}));if(p[2]==='obstacle'){seen.add(k);this.add(p[0],p[1],'obstacle',now);}else floor.push(p);}
  for(const [x,z] of floor){const k=key(...ij({x,z}));if(!seen.has(k)){seen.add(k);this.add(x,z,'floor',now);}}
 }
 markTraversed(p,now){
  // The supervised teacher has physically traversed the disk. Do not erase observed obstacles.
  const [i,j]=ij(p),n=Math.ceil((this.radius+CELL*.8)/CELL);
  for(let di=-n;di<=n;di++)for(let dj=-n;dj<=n;dj++){
   const c=pos(i+di,j+dj);if(dist(c,p)>this.radius+CELL*.9)continue;
   const k=key(i+di,j+dj);if(!this.cells.has(k)&&this.cells.size<24000)this.cells.set(k,{kind:'floor',at:now});
  }
 }
 clear(i,j){
  const n=Math.ceil((this.radius+CELL*.35)/CELL);
  for(let di=-n;di<=n;di++)for(let dj=-n;dj<=n;dj++){
   if(Math.hypot(di,dj)*CELL>this.radius+CELL*.35)continue;
   if(this.cells.get(key(i+di,j+dj))?.kind!=='floor')return false;
  }
  return true;
 }
 path(a,b,{maxNodes=2500}={}){
  const [sx,sz]=ij(a),[gx,gz]=ij(b),sk=key(sx,sz),gk=key(gx,gz);
  if(!this.clear(sx,sz)||!this.clear(gx,gz))return null;
  const h=(i,j)=>Math.hypot(i-gx,j-gz),open=[{i:sx,j:sz,g:0,f:h(sx,sz)}],cost=new Map([[sk,0]]),parents=new Map(),closed=new Set();
  let n=0;
  while(open.length&&n++<maxNodes){
   open.sort((a,b)=>b.f-a.f);const c=open.pop(),k=key(c.i,c.j);if(closed.has(k))continue;closed.add(k);
   if(k===gk){const out=[];let at=k;while(at){const [i,j]=at.split(',').map(Number);out.push(pos(i,j));at=parents.get(at);}return out.reverse();}
   for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
    const i=c.i+di,j=c.j+dj,k2=key(i,j);if(closed.has(k2)||!this.clear(i,j)||di&&dj&&(!this.clear(c.i+di,c.j)||!this.clear(c.i,c.j+dj)))continue;
    const g=c.g+Math.hypot(di,dj);if(g>=(cost.get(k2)??Infinity))continue;cost.set(k2,g);parents.set(k2,k);open.push({i,j,g,f:g+h(i,j)});
   }
  }
  return null;
 }
 visible(a,b){const n=Math.max(1,Math.ceil(dist(a,b)/(CELL/3)));for(let i=0;i<=n;i++){const t=i/n,[x,z]=ij({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});if(!this.clear(x,z))return false;}return true;}
 lookahead(p,path){if(!path?.length)return null;let target=path[0];for(const q of path){if(dist(p,q)>.48||!this.visible(p,q))break;target=q;}return target;}
 display(){return [...this.cells].map(([k,v])=>{const [i,j]=k.split(',').map(Number);return [i,j,v.kind==='obstacle'?1:0];});}
}
export function steering(p,target,power=LIMIT){
 const angle=wrap(Math.atan2(target.z-p.z,target.x-p.x)-p.yaw);
 if(dist(p,target)<.10)return {l:0,r:0};
 // No reverse autonomous drive. Pivot in mapped clearance before moving.
 if(Math.abs(angle)>.22)return angle>0?{l:power,r:-power}:{l:-power,r:power};
 return {l:power,r:power};
}
export function validateRoute(points){return Array.isArray(points)&&points.length>=3&&points.length<=1000&&points.every(validPose)&&points.slice(1).every((p,i)=>dist(p,points[i])<=1)&&points.slice(1).reduce((n,p,i)=>n+dist(p,points[i]),0)>=.6;}
