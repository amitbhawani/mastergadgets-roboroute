// Sparse planar pose graph. Constraints are in the coordinate frame of i.
// Fix the first pose, reweight outliers with a Huber loss, and never invert
// a dense matrix. Run only on the background survey worker.
import {wrap,validPose} from './navigation.mjs';
import {project} from './local-map-frame.mjs';
import {inverse} from './scan-match.mjs';
export const between=(p,q)=>project(q,inverse(p));
function linearize(p,edges,rows){
 let cost=0;
 for(const {i,j,m,s=.05,r=.035} of edges){
  const a=p[i],b=p[j],c=Math.cos(a.yaw),d=Math.sin(a.yaw);
  const x=c*(b.x-a.x)+d*(b.z-a.z),z=c*(b.z-a.z)-d*(b.x-a.x);
  const dx=x-m.x,dz=z-m.z,dy=wrap(b.yaw-a.yaw-m.yaw);
  const n=Math.hypot(dx/s,dz/s,dy/r),w=Math.min(1,2.5/Math.max(n,1e-12));
  cost+=n<=2.5?n*n:5*n-6.25;
  if(rows){
   rows.push([i*3,j*3,w/(s*s),dx,-c,-d,z,c,d,0],
    [i*3,j*3,w/(s*s),dz,d,-c,-x,-d,c,0],
    [i*3,j*3,w/(r*r),dy,0,0,-1,0,0,1]);
  }
 }
 return cost;
}
function step(n,rows){
 const vec=()=>new Float64Array(n),x=vec(),b=vec(),diag=vec(),dir=vec(),y=vec();
 for(const row of rows){
  for(let k=0;k<6;k++){
   const i=row[k<3?0:1]+k%3,h=row[4+k];
   b[i]-=row[2]*h*row[3];diag[i]+=row[2]*h*h;
  }
 }
 let dot=0;
 for(let i=3;i<n;i++){dir[i]=b[i]/(diag[i]+1e-5);dot+=dir[i]*b[i];}
 const tol=Math.max(1e-14,dot*1e-12);
 for(let k=0;k<Math.min(260,n)&&dot>tol;k++){
  y.fill(0);
  for(const a of rows){
   const i=a[0],j=a[1];
   const h=a[2]*(a[4]*dir[i]+a[5]*dir[i+1]+a[6]*dir[i+2]+a[7]*dir[j]+a[8]*dir[j+1]+a[9]*dir[j+2]);
   y[i]+=h*a[4];y[i+1]+=h*a[5];y[i+2]+=h*a[6];
   y[j]+=h*a[7];y[j+1]+=h*a[8];y[j+2]+=h*a[9];
  }
  let den=0;
  for(let i=3;i<n;i++){y[i]+=1e-5*dir[i];den+=dir[i]*y[i];}
  if(!(den>0))break;
  const scale=dot/den;let next=0;
  for(let i=3;i<n;i++){x[i]+=dir[i]*scale;b[i]-=y[i]*scale;next+=b[i]*b[i]/(diag[i]+1e-5);}
  for(let i=3;i<n;i++)dir[i]=b[i]/(diag[i]+1e-5)+dir[i]*next/dot;
  dot=next;
 }
 return x;
}
export function optimize(input,edges){
 if(!input.every(validPose)||edges.some(({i,j,m,s=.05,r=.035})=>!input[i]||!input[j]||i===j||!validPose(m)||!(s>0&&r>0)))throw Error('Invalid survey graph');
 let poses=input,initial=linearize(poses,edges),loss=initial;
 for(let t=0;t<10&&loss>1e-10;t++){
  const rows=[];linearize(poses,edges,rows);
  const dx=step(poses.length*3,rows);
  const before=loss;
  for(let h=1;h>=1/32;h/=2){
   const next=poses.map((p,i)=>i?{x:p.x+dx[3*i]*h,z:p.z+dx[3*i+1]*h,yaw:wrap(p.yaw+dx[3*i+2]*h)}:p);
   const value=linearize(next,edges);
   if(value<loss&&next.every(validPose)){poses=next;loss=value;break;}
  }
  if(before-loss<1e-7)break;
 }
 return {poses,initial,loss};
}
