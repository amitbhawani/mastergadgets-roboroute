// Global yaw search on gravity-aligned metric voxels. Height constrains votes.
// Re-fit on unique correspondences, check shape and an independent sonar channel.
import {alignment,project} from './local-map-frame.mjs';
import {dist,wrap} from './navigation.mjs';
import {inverse} from './scan-match.mjs';
function centre(a){
 let x=0,z=0;for(const p of a){x+=p.x;z+=p.z;}
 return {x:x/a.length,z:z/a.length,yaw:0};
}
const sample=(a,n)=>a.length<=n?a:Array.from({length:n},(_,i)=>a[Math.floor(i*a.length/n)]);
const code=(x,z)=>x*8192+z;
function index(a){
 const cells=new Map();
 for(const p of a){const id=code(Math.floor(p.x*5),Math.floor(p.z*5));if(!cells.has(id))cells.set(id,[]);cells.get(id).push(p);}
 return (src,t,r)=>{
  const used=new Map();
  for(const p of src){
   const v=project(p,t),i=Math.floor(v.x*5),j=Math.floor(v.z*5);
   let best,d=r*r;
   for(let x=i-1;x<=i+1;x++)for(let z=j-1;z<=j+1;z++){
    const bin=cells.get(code(x,z));if(!bin)continue;
    for(const q of bin){
     const e=(q.x-v.x)**2+(q.z-v.z)**2+((q.y||0)-(p.y||0))**2;
     if(e<d){best=q;d=e;}
    }
   }
   if(best&&(!used.has(best)||used.get(best).d>d))used.set(best,{p,q:best,d});
  }
  return [...used.values()];
 };
}
function fit(pairs){
 const a=centre(pairs.map(m=>m.p)),b=centre(pairs.map(m=>m.q));
 let d=0,t=0;
 for(const {p,q} of pairs){
  const x=p.x-a.x,z=p.z-a.z,X=q.x-b.x,Z=q.z-b.z;d+=x*X+z*Z;t+=x*Z-z*X;
 }
 return alignment(a,{...b,yaw:Math.atan2(t,d)});
}
function peaks(src,dst,origin){
 const pairs=[];
 for(const p of sample(src,185))for(const q of sample(dst,420))
  if(Math.abs(p.y-q.y)<.075)pairs.push([p.x-origin.x,p.z-origin.z,q.x,q.z]);
 const grid=new Int32Array(256*256),peaks=[];
 for(let n=0;n<160;n++){
  const t=n*Math.PI/80,c=Math.cos(t)/.105,s=Math.sin(t)/.105;
  grid.fill(0);
  for(const v of pairs){
   const i=128+Math.round(v[2]/.105-c*v[0]+s*v[1]),j=128+Math.round(v[3]/.105-s*v[0]-c*v[1]);
   if(i>1&&i<254&&j>1&&j<254)grid[i*256+j]++;
  }
  for(let k=0;k<2;k++){
   let best=0,id=0;
   for(let u=257;u<65279;u++){
    if(!grid[u])continue;
    const score=4*grid[u]+2*(grid[u-1]+grid[u+1]+grid[u-256]+grid[u+256])+grid[u-257]+grid[u-255]+grid[u+255]+grid[u+257];
    if(score>best){best=score;id=u;}
   }
   if(best<38)break;
   const a=alignment(origin,{x:((id>>8)-128)*.105,z:((id&255)-128)*.105,yaw:wrap(t)});
   peaks.push({a,best});
   for(let i=-3;i<=3;i++)grid.fill(0,Math.max(0,id+256*i-3),Math.max(0,id+256*i+4));
  }
 }
 return peaks.sort((a,b)=>b.best-a.best).slice(0,105);
}
export function matchDepth(a,b){
 if(!a.voxels||!b.voxels)return null;
 const high=s=>sample(s.voxels.filter(q=>q[1]>.11&&q[1]<2.6).map(([x,y,z])=>({x,y,z})),850);
 let x=high(a),y=high(b);
 if(Math.min(x.length,y.length)<50)return null;
 const flip=x.length>y.length;
 if(flip){[x,y]=[y,x];[a,b]=[b,a];}
 const origin=centre(x),search=index(y),fits=[];
 for(const peak of peaks(x,y,origin)){
  let t=peak.a;
  for(const r of [.19,.15,.125,.11,.11]){
   const h=search(x,t,r);if(h.length<14)break;t=fit(h);
  }
  const h=search(x,t,.11);
  if(h.length<18)continue;
  const score=h.reduce((n,v)=>n+1-v.d/.0144,0);
  fits.push({t,h,score});
 }
 fits.sort((u,v)=>v.score-u.score);
 const top=fits[0];if(!top)return null;
 const {t,h,score}=top;
 const rival=fits.find(v=>dist(project(origin,t),project(origin,v.t))>.32||Math.abs(wrap(t.yaw-v.t.yaw))>.17);
 const margin=(rival?.score||0)/score;
 const mid=centre(h.map(v=>v.p));let xx=0,xz=0,zz=0;
 for(const {p} of h){xx+=(p.x-mid.x)**2;zz+=(p.z-mid.z)**2;xz+=(p.x-mid.x)*(p.z-mid.z);}
 const minor=(xx+zz-Math.hypot(xx-zz,2*xz))/(2*h.length);
 const sonar=index(b.echoes)(a.echoes,t,.15).length;
 const rms=Math.sqrt(h.reduce((v,p)=>v+p.d,0)/h.length);
 if(h.length<42||h.length/x.length<.30||margin>.84||minor<.025||rms>.074||sonar<7)return null;
 return {a:flip?inverse(t):t,method:'3D depth + sonar',count:h.length,rms,sonar,margin};
}
