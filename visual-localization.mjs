// Metric natural-landmark relocalization. Descriptor match alone is never a pose;
// a rigid 2-D registration of independently measured 3-D AR feature points is required.
// No image or descriptor is transmitted outside the paired LAN or stored in Git.
import {finite,validPose,dist,wrap} from './navigation.mjs';
import {project} from './local-map-frame.mjs';
const MAX_FRAMES=96,MAX_FEATURES=96;
const POP=new Uint8Array(256);for(let i=1;i<256;i++)POP[i]=POP[i>>1]+(i&1);
export function validFeatures(a){return Array.isArray(a)&&a.length>=12&&a.length<=MAX_FEATURES&&a.every(p=>Array.isArray(p)&&p.length===4&&p.slice(0,3).every(n=>finite(n,-100,100))&&typeof p[3]==='string'&&/^[a-f0-9]{32}$/.test(p[3]));}
export function validKeyframe(f){return !!(f&&validPose(f.pose)&&validFeatures(f.features));}
export function validateKeyframes(a){return Array.isArray(a)&&a.length<=MAX_FRAMES&&a.every(validKeyframe);}
const decode=f=>f.features.map(([x,y,z,h])=>({x,y,z,b:Buffer.from(h,'hex')}));
function hamming(a,b){let d=0;for(let i=0;i<16;i++)d+=POP[a[i]^b[i]];return d;}
function nearest(a,b){let first=-1,d=129,second=129;for(let i=0;i<b.length;i++){const n=hamming(a.b,b[i].b);if(n<d){second=d;d=n;first=i;}else if(n<second)second=n;}return d<=29&&d<second*.76?first:-1;}
function pairs(current,saved){const a=decode(current),b=decode(saved),back=b.map(q=>nearest(q,a));return a.flatMap((p,i)=>{const j=nearest(p,b);return j>=0&&back[j]===i?[{p,q:b[j]}]:[];});}
function transform(p,q,yaw){const c=Math.cos(yaw),s=Math.sin(yaw);return {x:q.x-c*p.x+s*p.z,z:q.z-s*p.x-c*p.z,yaw,y:q.y-p.y};}
const residual=(m,a)=>{const p=project(m.p,a);return Math.hypot(p.x-m.q.x,p.z-m.q.z,m.p.y+a.y-m.q.y);};
function fit(ms){
 let px=0,pz=0,qx=0,qz=0,y=0;for(const {p,q} of ms){px+=p.x;pz+=p.z;qx+=q.x;qz+=q.z;y+=q.y-p.y;}
 const n=ms.length;px/=n;pz/=n;qx/=n;qz/=n;y/=n;
 let c=0,s=0,spread=0;for(const {p,q} of ms){const x=p.x-px,z=p.z-pz,X=q.x-qx,Z=q.z-qz;c+=x*X+z*Z;s+=x*Z-z*X;spread+=x*x+z*z;}
 if(spread/n<.09||Math.hypot(c,s)<.01)return null;
 return transform({x:px,z:pz,y:0},{x:qx,z:qz,y},Math.atan2(s,c));
}
export function registerKeyframe(current,saved){
 if(!validKeyframe(current)||!validKeyframe(saved))return null;
 const ms=pairs(current,saved);if(ms.length<12)return null;
 let best=[];
 // Deterministic exhaustive hypotheses are bounded by MAX_FEATURES.
 for(let i=0;i<ms.length&&best.length<ms.length;i++)for(let j=i+1;j<ms.length&&best.length<ms.length;j++){
  const a=ms[i],b=ms[j],dx=b.p.x-a.p.x,dz=b.p.z-a.p.z,DX=b.q.x-a.q.x,DZ=b.q.z-a.q.z;
  const d=Math.hypot(dx,dz);if(d<.35||Math.abs(d-Math.hypot(DX,DZ))>.13)continue;
  const yaw=wrap(Math.atan2(DZ,DX)-Math.atan2(dz,dx)),model=transform(a.p,a.q,yaw);
  const inside=ms.filter(m=>residual(m,model)<.10);
  if(inside.length>best.length)best=inside;
 }
 if(best.length<12||best.length/ms.length<.72)return null;
 const a=fit(best);if(!a)return null;
 const inliers=ms.filter(m=>residual(m,a)<.085);
 if(inliers.length<12||inliers.length/ms.length<.72)return null;
 // Reject degenerate feature clusters and purely near-identical horizontal positions.
 let diameter=0;for(const m of inliers)for(const n of inliers)diameter=Math.max(diameter,dist(m.p,n.p));
 if(diameter<.65)return null;
 const rmse=Math.sqrt(inliers.reduce((v,m)=>v+residual(m,a)**2,0)/inliers.length);
 if(rmse>.06)return null;
 const pose=project(current.pose,a);
 if(!validPose(pose)||dist(pose,saved.pose)>2.2||Math.abs(wrap(pose.yaw-saved.pose.yaw))>1.20)return null;
 return {status:'candidate',pose,score:inliers.length,rmse,matched:ms.length,source:'visual-landmarks'};
}
export function matchVisual(current,frames){
 if(!validKeyframe(current)||!validateKeyframes(frames))return {status:'insufficient-features',source:'visual-landmarks'};
 const matches=frames.map(f=>registerKeyframe(current,f)).filter(Boolean).sort((a,b)=>b.score-a.score||a.rmse-b.rmse);
 if(!matches.length)return {status:'no-confident-match',source:'visual-landmarks'};
 const best=matches[0],rival=matches.find(m=>dist(m.pose,best.pose)>.32||Math.abs(wrap(m.pose.yaw-best.pose.yaw))>.20);
 if(rival&&rival.score>=best.score*.72)return {status:'ambiguous',source:'visual-landmarks'};
 return best;
}
export function addKeyframe(frames,frame,home){
 if(!validKeyframe(frame)||!validateKeyframes(frames))return frames;
 // Preserve a reference for each heading sector around Home; bounded density elsewhere.
 const same=frames.findIndex(f=>dist(f.pose,frame.pose)<.42&&Math.abs(wrap(f.pose.yaw-frame.pose.yaw))<.35);
 if(same>=0){if(frame.features.length<=frames[same].features.length+5)return frames;const next=frames.slice();next[same]=frame;return next;}
 if(frames.length<MAX_FRAMES)return [...frames,frame];
 const i=frames.findIndex(f=>!home||dist(f.pose,home)>.6);
 if(i<0)return frames;
 return [...frames.slice(0,i),...frames.slice(i+1),frame];
}
export function transformKeyframe(f,a){
 return {pose:project(f.pose,a),features:f.features.map(([x,y,z,h])=>{const q=project({x,z},a);return [q.x,y,q.z,h];})};
}
