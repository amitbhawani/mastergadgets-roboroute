// Physical measurements only. Driving the same curve twice does not establish location.
import {wrap,dist} from './navigation.mjs';
import {project,alignment} from './local-map-frame.mjs';
import {matchVisual} from './visual-localization.mjs';
export const zero={x:0,z:0,yaw:0};
export const inverse=a=>alignment(a,zero);
const same=(a,b,p=zero)=>dist(project(p,a),project(p,b))<.24&&Math.abs(wrap(a.yaw-b.yaw))<.105;
function thin(points,n){
 if(points.length<=n)return points;
 return Array.from({length:n},(_,i)=>points[Math.floor(i*points.length/n)]);
}
function centre(points){
 let x=0,z=0;for(const p of points){x+=p.x;z+=p.z;}return {x:x/points.length,z:z/points.length,yaw:0};
}
function key(x,z){return x*100000+z;}
function neighbours(points){
 const grid=new Map();
 for(const p of points){
  const id=key(Math.floor(p.x/.16),Math.floor(p.z/.16));
  if(!grid.has(id))grid.set(id,[]);grid.get(id).push(p);
 }
 return (src,a,tol)=>{
  const used=new Map();
  for(const p of src){
   const r=project(p,a),i=Math.floor(r.x/.16),j=Math.floor(r.z/.16);
   let best=null,d=tol*tol;
   for(let x=i-1;x<=i+1;x++)for(let z=j-1;z<=j+1;z++){
    const bin=grid.get(key(x,z));if(!bin)continue;
    for(const q of bin){const v=(q.x-r.x)**2+(q.z-r.z)**2;if(v<d){d=v;best=q;}}
   }
   if(best&&(!used.has(best)||used.get(best).d>d))used.set(best,{p,q:best,d});
  }
  return [...used.values()];
 };
}
function fit(pairs){
 const a=centre(pairs.map(r=>r.p)),b=centre(pairs.map(r=>r.q));
 let dot=0,cross=0;
 for(const {p,q} of pairs){
  const x=p.x-a.x,z=p.z-a.z,X=q.x-b.x,Z=q.z-b.z;
  dot+=x*X+z*Z;cross+=x*Z-z*X;
 }
 return alignment(a,{...b,yaw:Math.atan2(cross,dot)});
}
function spread(pairs){
 const pts=pairs.map(r=>r.p),m=centre(pts);let xx=0,xz=0,zz=0;
 const zones=new Set();
 for(const p of pts){
  const x=p.x-m.x,z=p.z-m.z;xx+=x*x;zz+=z*z;xz+=x*z;
  zones.add(key(Math.floor(x/.45),Math.floor(z/.45)));
 }
 return zones.size>=8&&(xx+zz)/pts.length>.6&&(xx+zz-Math.hypot(xx-zz,2*xz))/(2*pts.length)>.09;
}
// Each separated pair votes for a rigid transform. Score candidates independently
// on the full cloud with unique nearest returns, then reject near-tied placements.
export function geometric(first,second,type='sonar'){
 const flip=first.length>second.length,src=thin(flip?second:first,300),dst=thin(flip?first:second,1500);
 const min=type==='sonar'?19:34;
 if(src.length<min)return null;
 const index=new Map(),votes=new Map(),origin=centre(src),search=neighbours(dst);
 function pairs(a,fn){
  for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){
   const p=a[i],q=a[j],d=dist(p,q);if(d<1.05||d>7)continue;
   fn(p,q,d,Math.atan2(q.z-p.z,q.x-p.x));
  }
 }
 pairs(thin(dst,210),(p,q,d,yaw)=>{
  const id=Math.floor(d*8);if(!index.has(id))index.set(id,[]);
  index.get(id).push({p,q,d,yaw});
 });
 pairs(thin(src,54),(p,q,d,ang)=>{
  const bin=Math.floor(d*8);
  for(let k=bin-1;k<=bin+1;k++){
   const list=index.get(k);if(!list)continue;
   for(let i=0;i<list.length;i+=Math.ceil(list.length/450)){
    const v=list[i];if(Math.abs(v.d-d)>.105)continue;
    for(let rev=0;rev<2;rev++){
     const b=rev?v.q:v.p,yaw=v.yaw-ang+rev*Math.PI,c=Math.cos(yaw),s=Math.sin(yaw);
     const x=b.x+c*(origin.x-p.x)-s*(origin.z-p.z),z=b.z+c*(origin.z-p.z)+s*(origin.x-p.x);
     const code=key(Math.round(x*6),Math.round(z*6))*128+((Math.round(yaw*16/Math.PI)%32+32)%32);
     let bucket=votes.get(code);
     if(!bucket){if(votes.size>200000)return;bucket={n:0,x:0,z:0,c:0,s:0};votes.set(code,bucket);}
     bucket.n++;bucket.x+=x;bucket.z+=z;bucket.c+=c;bucket.s+=s;
    }
   }
  }
 });
 const fits=[];
 for(const b of [...votes.values()].filter(b=>b.n>=6).sort((a,b)=>b.n-a.n).slice(0,80)){
  let a=alignment(origin,{x:b.x/b.n,z:b.z/b.n,yaw:Math.atan2(b.s,b.c)});
  for(const tolerance of [.16,.135,.115]){
   const set=search(src,a,tolerance);if(set.length<9)break;
   a=fit(set);
  }
  const set=search(src,a,.11);
  if(set.length<12||!spread(set))continue;
  const rms=Math.sqrt(set.reduce((n,m)=>n+m.d,0)/set.length);
  fits.push({a,score:set.length*(1-rms*3),count:set.length,rms,type});
 }
 fits.sort((a,b)=>b.score-a.score);
 const top=fits[0];
 if(!top||top.count<min||top.count/src.length<.58||top.rms>.068)return null;
 if(fits.some(f=>f.score>top.score*.78&&!same(top.a,f.a,origin)))return {ambiguous:true};
 if(flip)top.a=inverse(top.a);
 return top;
}
function visual(a,b){
 if(a.length<2||b.length<2)return null;
 const matches=[];
 for(const f of thin(a,12)){
  const hit=matchVisual(f,b);
  if(hit.status==='candidate')matches.push({a:alignment(f.pose,hit.pose),p:f.pose,type:'landmarks',count:hit.score});
 }
 if(matches.some(m=>!same(m.a,matches[0].a,m.p)))return {ambiguous:true};
 return matches.find(m=>matches.some(n=>dist(m.p,n.p)>.5))||null;
}
export function alignScans(a,b){
 const v=visual(a.frames,b.frames),s=geometric(a.echoes,b.echoes),c=geometric(a.features,b.features,'camera');
 const hits=[v,s,c].filter(m=>m?.a);
 if(!hits.length||v?.ambiguous)return null;
 if(hits.some(m=>!same(m.a,hits[0].a,a.anchor)))return null;
 if(!v&&[s,c].some(m=>m?.ambiguous))return null;
 return {a:hits[0].a,method:hits.map(m=>m.type).join(' + '),count:hits[0].count};
}
