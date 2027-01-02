import fs from 'node:fs';
import {dist,wrap,validPose,finite} from './navigation.mjs';
import {alignment,project} from './local-map-frame.mjs';
import {registerKeyframe,validKeyframe,transformKeyframe} from './visual-localization.mjs';
import {between,optimize} from './pose-graph.mjs';

const turn=(a,b)=>Math.abs(wrap(a.yaw-b.yaw));
const limit=(a,n)=>a.length<=n?a:Array.from({length:n},(_,i)=>a[Math.round(i*(a.length-1)/(n-1))]);
function readLog(layer){
 const file=layer.file+'.slam.jsonl',rows=[];
 if(!fs.existsSync(file))return rows;
 // Ignore an unfinished last write. The next refresh will see the full record.
 const lines=fs.readFileSync(file,'utf8').split('\n');lines.pop();
 for(const line of lines){
  if(!line)continue;
  let row;
  try{row=JSON.parse(line);}catch{continue;} // interrupted append after power loss
  const p=layer.point(row.seg,row.idx);
  if(!p||!validPose(row.anchor)||dist(row.anchor,p)>.001||turn(row.anchor,p)>.001)continue;
  if(row.frame&&!validKeyframe(row.frame))throw Error('Damaged visual measurement');
  rows.push(row);
 }
 return rows;
}
// Two separated views must support a consistent correction. An apparent
// revisit to two incompatible places is not a closure.
export function closures(view){
 const candidates=[];
 for(let j=0;j<view.length;j++){
  const v=view[j];
  const near=view.slice(0,j).filter(u=>v.travel-u.travel>2&&dist(u.frame.pose,v.frame.pose)<2.6&&turn(u.frame.pose,v.frame.pose)<1.45)
   .sort((a,b)=>dist(a.frame.pose,v.frame.pose)-dist(b.frame.pose,v.frame.pose)).slice(0,18);
  const hits=[];
  for(const u of near){
   const hit=registerKeyframe(v.frame,u.frame);if(!hit)continue;
   hits.push({u,v,fix:alignment(v.frame.pose,hit.pose),...hit});
  }
  hits.sort((a,b)=>b.score-a.score||a.rmse-b.rmse);
  const top=hits[0];
  if(!top||dist(top.pose,v.frame.pose)>.95||turn(top.pose,v.frame.pose)>.38)continue;
  if(hits.some(a=>a.score>=top.score*.72&&(dist(a.pose,top.pose)>.24||turn(a.pose,top.pose)>.14)))continue;
  candidates.push(top);
 }
 return candidates.filter(a=>candidates.some(b=>
   Math.abs(a.u.travel-b.u.travel)>.18&&Math.abs(a.v.travel-b.v.travel)>.18&&
   Math.abs(a.u.travel-b.u.travel)<3&&Math.abs(a.v.travel-b.v.travel)<3&&
   dist(a.u.frame.pose,b.u.frame.pose)>.15&&dist(a.v.frame.pose,b.v.frame.pose)>.15&&
   turn(a.fix,b.fix)<.08&&dist(a.pose,project(a.v.frame.pose,b.fix))<.12));
}
function sensors(a,b,m){
 const g=a?.gyro,h=b?.gyro;
 const dt=(b?.ms-a?.ms)/1000;
 if(!(dt>0&&dt<.38))return null;
 let yaw=m.yaw,x=m.x,z=m.z,gyro=false,wheel=false;
 if(g&&h&&g[0]===h[0]&&g[1]===h[1]&&Math.abs(g[1])===1){
  const di=wrap((h[2]-g[2])*g[1]);
  if(Math.abs(wrap(di-m.yaw))<.09){yaw=di;gyro=true;}
 }
 if(finite(a.speed,-2,2)&&finite(b.speed,-2,2)&&Math.abs(yaw)<.18){
  const travel=(a.speed+b.speed)*dt*.5;
  if(Math.abs(travel)>.012&&travel*m.x>0&&Math.abs(travel-m.x)<.045&&Math.abs(z)<.035){
   x=travel*Math.cos(yaw/2);z=travel*Math.sin(yaw/2);wheel=true;
  }
 }
 return gyro||wheel?{m:{x,z,yaw},s:wheel?.065:1e4,r:gyro?.035:1e4,gyro,wheel}:null;
}
export function correctScan(scan,rows=readLog(scan.layer)){
 const raw=scan.layer.tracks,offsets=[],nodes=[],travel=[],samples=new Map(),views=[];
 let metres=0;
 for(const seg of raw){
  offsets.push(nodes.length);
  for(let i=0;i<seg.length;i++){
   if(i)metres+=dist(seg[i-1],seg[i]);nodes.push(seg[i]);travel.push(metres);
  }
 }
 for(const row of rows){
  const i=offsets[row.seg]+row.idx;
  if(!samples.has(i))samples.set(i,row);
  if(row.frame)views.push({i,travel:travel[i],frame:row.frame});
 }
 const matches=closures(limit(views,320));
 const stats={frames:views.length,loops:0,gyro:0,wheel:0,shift:0};
 const frames=()=>limit([...scan.frames,...views.map(v=>v.frame)],96);
 if(!matches.length)return {...scan,frames:frames(),stats};
 const keys=new Set(views.map(v=>v.i)),split=new Set(offsets),ids=[];
 for(let i=0;i<nodes.length;i++){
  const prev=ids.at(-1);
  if(split.has(i)||split.has(i+1)||keys.has(i)||i===nodes.length-1||i-prev>=3||turn(nodes[prev],nodes[i])>.25)ids.push(i);
 }
 const graph=ids.map(i=>nodes[i]),edges=[],index=new Map(ids.map((n,i)=>[n,i]));
 for(let j=1;j<ids.length;j++){
  const i=j-1,m=between(graph[i],graph[j]),gap=split.has(ids[j]);
  // A tracking gap contributes no measured motion. Retain a loose prior
  // on the original frame placement, never connect the drawn tracks.
  if(gap){edges.push({i:0,j,m:between(graph[0],graph[j]),s:.18,r:.09});continue;}
  edges.push({i,j,m,s:.022,r:.014});
  const extra=sensors(samples.get(ids[i]),samples.get(ids[j]),m);
  if(extra){edges.push({i,j,...extra});if(extra.gyro)stats.gyro++;if(extra.wheel)stats.wheel++;}
 }
 const constraints=matches.map(({u,v,fix,score,rmse})=>({
  i:index.get(u.i),j:index.get(v.i),m:between(nodes[u.i],project(nodes[v.i],fix)),
  s:Math.max(.033,rmse),r:.022,score,rmse
 }));
 const solution=optimize(graph,edges.concat(constraints)),opt=solution.poses;
 if(solution.loss>solution.initial||constraints.some(({i,j,m})=>{
  const b=between(opt[i],opt[j]);return dist(b,m)>.13||turn(b,m)>.09;
 })||opt.some((p,i)=>dist(p,graph[i])>1||turn(p,graph[i])>.38))
  return {...scan,frames:frames(),stats:{...stats,rejected:matches.length}};
 const fixes=graph.map((p,i)=>alignment(p,opt[i]));
 let j=0;
 const corrections=nodes.map((p,i)=>{
  while(j+1<ids.length&&ids[j+1]<=i)j++;
  if(i===ids[j])return fixes[j];
  const a=project(p,fixes[j]),b=project(p,fixes[j+1]),h=(i-ids[j])/(ids[j+1]-ids[j]);
  return alignment(p,{x:a.x+h*(b.x-a.x),z:a.z+h*(b.z-a.z),yaw:wrap(a.yaw+h*wrap(b.yaw-a.yaw))});
 });
 const tracks=raw.map((seg,k)=>seg.map((p,i)=>project(p,corrections[offsets[k]+i])));
 stats.loops=matches.length;stats.shift=Math.max(...opt.map((p,i)=>dist(p,graph[i])));
 // Correct only time-associated measurements. Old aggregate bins have
 // no timestamps, so their positions remain in the original frame.
 const hits=new Map(),cloud=[];
 for(const row of rows){
  const t=corrections[offsets[row.seg]+row.idx];
  if(row.hit){
   const [x,z]=row.hit;hits.set([Math.round(x*10)/10,Math.round(z*10)/10].join(','),project({x,z},t));
  }
  for(const [x,y,z] of row.points||[]){const p=project({x,z},t);cloud.push([p.x,y,p.z]);}
 }
 const echoes=scan.echoes.map(p=>hits.get([p.x,p.z].join(','))||p);
 return {...scan,stats,layer:{...scan.layer,tracks},echoes,
  frames:limit([...scan.frames,...views.map(v=>transformKeyframe(v.frame,corrections[v.i]))],96),
  solution:{tracks,echoes,cloud,constraints,ids,initial:solution.initial,loss:solution.loss}};
}
