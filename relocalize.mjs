// Independent, read-only correlative depth-to-occupancy-map matcher.
// Search every known clear camera-centre cell and full-circle headings.
// This is a candidate finder, NOT a motion authorization or loop-closure engine.
import {translationSearch} from './correlative-search.mjs';
import {CELL,dist,wrap,finite,Grid} from './navigation.mjs';
const STEP=Math.PI/36, MARGIN=.10, MIN_SCORE=.76;
const key=(i,j)=>i+','+j;
export function normalizeProbe(points){
 if(!Array.isArray(points)||points.length>2200)return null;
 const bins=new Map();
 for(const p of points){if(!Array.isArray(p)||p.length!==3||!finite(p[0],.12,4)||!finite(p[1],-4,4)||Math.hypot(p[0],p[1])>4||!['floor','obstacle'].includes(p[2]))continue;
  const k=key(Math.floor(p[0]/CELL),Math.floor(p[1]/CELL));if(!bins.has(k)||p[2]==='obstacle')bins.set(k,p);
 }
 const obstacle=[...bins.values()].filter(p=>p[2]==='obstacle'),floor=[...bins.values()].filter(p=>p[2]==='floor');
 // Require distinct spatial features rather than a single flat wall or empty floor.
 if(obstacle.length<10||floor.length<12)return null;
 const mx=obstacle.reduce((a,p)=>a+p[0],0)/obstacle.length,mz=obstacle.reduce((a,p)=>a+p[1],0)/obstacle.length;
 let xx=0,zz=0,xz=0;for(const p of obstacle){xx+=(p[0]-mx)**2;zz+=(p[1]-mz)**2;xz+=(p[0]-mx)*(p[1]-mz);}
 xx/=obstacle.length;zz/=obstacle.length;xz/=obstacle.length;
 const minor=(xx+zz-Math.hypot(xx-zz,2*xz))/2;
 if(minor<.0225||xx+zz<.12)return null;
 const cap=(a,n)=>a.length<=n?a:a.sort((a,b)=>a[0]-b[0]||a[1]-b[1]).filter((_,i)=>Math.floor(i*n/a.length)!==Math.floor((i-1)*n/a.length)).slice(0,n);
 return {obstacle:cap(obstacle,40),floor:cap(floor,28)};
}
export function findLocation(entries,radius,points,{exhaustive=false,stats=null}={}){
 const sample=normalizeProbe(points);
 if(!sample)return {status:'insufficient-features'};
 if(!Array.isArray(entries)||entries.length>24000||entries.length<60)return {status:'insufficient-map'};
 const grid=new Grid(radius),obstacles=[];
 let minI=Infinity,maxI=-Infinity,minJ=Infinity,maxJ=-Infinity;
 for(const [i,j,v] of entries){if(!Number.isInteger(i)||!Number.isInteger(j)||Math.abs(i)>667||Math.abs(j)>667||![0,1].includes(v))return {status:'invalid-map'};
  minI=Math.min(i,minI);maxI=Math.max(i,maxI);minJ=Math.min(j,minJ);maxJ=Math.max(j,maxJ);
  grid.cells.set(key(i,j),{kind:v?'obstacle':'floor'});if(v)obstacles.push([i,j]);
 }
 if(obstacles.length<10)return {status:'insufficient-map'};
 const pad=36,w=maxI-minI+1+2*pad,h=maxJ-minJ+1+2*pad;
 if(w*h>500000)return {status:'map-too-large'};
 const at=(i,j)=>(i-minI+pad)*h+j-minJ+pad;
 const occupied=new Uint8Array(w*h),floor=new Uint8Array(w*h),scores=new Float32Array(w*h);
 for(const [i,j,v] of entries){if(v)occupied[at(i,j)]=1;else floor[at(i,j)]=1;}
 for(const [i,j] of obstacles)for(let di=-2;di<=2;di++)for(let dj=-2;dj<=2;dj++){const id=at(i+di,j+dj);scores[id]=Math.max(scores[id],Math.exp(-(di*di+dj*dj)*CELL*CELL/(2*.12*.12)));}
 const centres=entries.filter(([i,j,v])=>v===0&&grid.clear(i,j)).map(([i,j])=>({x:(i+.5)*CELL,z:(j+.5)*CELL,i,j}));
 if(!centres.length)return {status:'insufficient-map'};
 const results=[];
 const min=MIN_SCORE-MARGIN-.03;
 const search=exhaustive?null:translationSearch(scores,floor,h,centres,at,min);
 let evaluated=0;
 if(stats)stats.total=centres.length*72;
 // All translations and angular hypotheses, not just best peak per angle.
 // Keep every distinct contender so identical rooms cannot falsely pass.
 for(let a=0;a<72;a++){
  const yaw=a*STEP-Math.PI,c=Math.cos(yaw),s=Math.sin(yaw);
  const rotate=p=>[Math.floor(.5+(c*p[0]-s*p[1])/CELL),Math.floor(.5+(s*p[0]+c*p[1])/CELL)];
  const obs=sample.obstacle.map(rotate),free=sample.floor.map(rotate);
  const evaluate=centre=>{evaluated++;let hit=0,clear=0,conflict=0;
   for(const [i,j] of obs){const ix=at(centre.i+i,centre.j+j);hit+=scores[ix];if(floor[ix]&&scores[ix]<.35)conflict++;}
   for(const [i,j] of free){const ix=at(centre.i+i,centre.j+j);clear+=floor[ix];if(occupied[ix])conflict++;}
   const score=.74*hit/obs.length+.26*clear/free.length-.35*conflict/(obs.length+free.length);
   if(score>=min)results.push({x:centre.x,z:centre.z,yaw,score});
  };
  if(search)search(obs,free,evaluate);else centres.forEach(evaluate);
 }
 if(stats)stats.evaluated=evaluated;
 results.sort((a,b)=>b.score-a.score);const best=results[0];
 if(!best||best.score<MIN_SCORE)return {status:'no-confident-match',score:best?.score||0};
 const runner=results.find(q=>dist(q,best)>.45||Math.abs(wrap(q.yaw-best.yaw))>.26);
 const margin=best.score-(runner?.score??(MIN_SCORE-MARGIN-.03));
 if(margin<MARGIN)return {status:'ambiguous',score:best.score,margin};
 return {status:'candidate',pose:{x:best.x,z:best.z,yaw:best.yaw},score:best.score,margin};
}
export class MatchConsensus{
 constructor(){this.last=null;}
 observe(result,t,pose,token){
  if(result.status!=='candidate'){this.last=null;return result;}
  const old=this.last;this.last={result,t,pose,token};
  if(!old||token===old.token||t-old.t<300||t-old.t>10000||dist(pose,old.pose)>.06||Math.abs(wrap(pose.yaw-old.pose.yaw))>.08||dist(result.pose,old.result.pose)>.18||Math.abs(wrap(result.pose.yaw-old.result.pose.yaw))>.12)return {...result,status:'checking'};
  return {...result,status:'candidate-confirmed'};
 }
}
