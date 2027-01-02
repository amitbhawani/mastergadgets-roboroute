// A re-buildable survey. No pose, saved floor, controller state or motor
// command is ever written from this module. Each pass keeps its own origin.
import {correctScan} from './slam.mjs';
import {optimize} from './pose-graph.mjs';
import {matchDepth} from './depth-match.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {RoomBook,SurveyLayer} from './room-book.mjs';
import {Atlas} from './atlas.mjs';
import {validateKeyframes} from './visual-localization.mjs';
import {alignScans,inverse,zero} from './scan-match.mjs';
import {project,LOCAL_FRAME} from './local-map-frame.mjs';
import {clearAt} from './map-first.mjs';
import {CELL} from './navigation.mjs';
import {dist,wrap,validPose} from './navigation.mjs';
const asPoint=([x,z])=>({x,z});
function load(book,id){
 const file=book.store(id).file,layer=new SurveyLayer(file),atlas=new Atlas(file);
 if(layer.error||atlas.error)throw Error('Cannot read source survey. Previous master kept.');
 if(!layer.count)return null;
 let frames=[];
 try{const v=JSON.parse(fs.readFileSync(file+'.visual-local-v1','utf8'));if(v.format===1&&validateKeyframes(v.frames))frames=v.frames;}catch{}
 let voxels=[];
 const depth=file+'.spatial-local-v1';
 if(fs.existsSync(depth)){
  const data=JSON.parse(fs.readFileSync(depth,'utf8'));
  if(data.format!==1||!Array.isArray(data.points)||data.points.length>30000||!data.points.every(q=>Array.isArray(q)&&q.length===3&&q.every(x=>Number.isFinite(x)&&Math.abs(x)<=100)))throw Error('Invalid depth file');
  voxels=data.points;
 }
 const features=[...atlas.cells.values()].filter(q=>q[4]>=2||q[5]>=2).map(q=>({x:q[0]*.1+.05,z:q[1]*.1+.05}));
 // Preserve per-pass planning evidence separately from the corrected display.
 // Never project historical cells through an unverified frame or mark them fresh.
 const grid=book.store(id).loadPersistent(LOCAL_FRAME,'archive',0)?.grid;
 const planning=grid?.display()||[];
 let floor=0,centres=0;
 for(const [i,j,value] of planning)if(!value){
  floor++;
  if(clearAt(grid,{x:(i+.5)*CELL,z:(j+.5)*CELL},null,null))centres++;
 }
 const coverage={floor,centres,obstacles:planning.length-floor,gridAvailable:!!grid};
 return {id,layer,atlas,voxels,frames,features,planning,coverage,echoes:[...layer.echoes.values()].map(asPoint),anchor:layer.point(0,0)};
}
const evenly=(a,n)=>a.length<=n?a:Array.from({length:n},(_,i)=>a[Math.floor(i*a.length/n)]);
function bundle(src,t){
 const cells=new Map(),echoes=new Map(),tracks=[];
 for(const u of src){
  const a=t.get(u.id);
  for(const seg of u.layer.tracks)tracks.push(seg.map(p=>project(p,a)));
  for(const p of u.echoes){
   const q=project(p,a);echoes.set([Math.round(q.x*10),Math.round(q.z*10)].join(','),[q.x,q.z]);
  }
  for(const [i,j,...counts] of u.atlas.cells.values()){
   const p=project({x:i*.1+.05,z:j*.1+.05},a);
   const x=Math.floor(p.x*10),z=Math.floor(p.z*10),key=x+','+z;
   let cell=cells.get(key);if(!cell){cell=[x,z,0,0,0,0];cells.set(key,cell);}
   counts.forEach((c,k)=>cell[k+2]=Math.min(255,cell[k+2]+c));
  }
 }
 return {cells:[...cells.values()],tracks,echoes:[...echoes.values()]};
}
// If a later pass explores new territory, a validated overlap must not
// vanish just because it becomes a small fraction of the longer recording.
// Store a short witness of the append-only frame. Never load links into navigation.
function witness(scan){
 return {first:scan.anchor,echoes:scan.echoes.slice(0,12),points:scan.layer.count};
}
function remains(scan,w){
 return w&&w.points<=scan.layer.count&&JSON.stringify(w.first)===JSON.stringify(scan.anchor)&&
  Array.isArray(w.echoes)&&JSON.stringify(w.echoes)===JSON.stringify(scan.echoes.slice(0,w.echoes.length));
}
function loadLinks(dir,scans){
 const links=new Map(),byId=new Map(scans.map(s=>[s.id,s]));
 try{
  const prior=JSON.parse(fs.readFileSync(path.join(dir,'master-room.json'),'utf8'));
  for(const l of prior.established||[]){
   const a=byId.get(l.left),b=byId.get(l.right);
   if(a&&b&&l.left<l.right&&validPose(l.result?.a)&&remains(a,l.a)&&remains(b,l.b))
    links.set(l.left+'|'+l.right,l);
  }
 }catch{}
 return links;
}
// One vertex per saved pass. A pair is compared even when neither side
// currently localizes the robot. The active frame is only a display choice.
export function solveGroups(ids,edges){
 const adj=new Map(ids.map(id=>[id,[]]));
 for(const e of edges){
  adj.get(e.right).push([e.left,e.result.a,e]);
  adj.get(e.left).push([e.right,inverse(e.result.a),e]);
 }
 const groups=[],seen=new Set(),conflicts=new Set();
 for(const origin of [...ids].sort()){
  if(seen.has(origin))continue;
  const poses=new Map([[origin,zero]]),queue=[origin],tree=[];
  let bad=false;
  for(const parent of queue){
   seen.add(parent);
   for(const [child,a,edge] of adj.get(parent)){
    const p=project(a,poses.get(parent)),old=poses.get(child);
    if(!old){poses.set(child,p);queue.push(child);tree.push(edge);continue;}
    if(dist(old,p)>.28||Math.abs(wrap(old.yaw-p.yaw))>.12)bad=true;
   }
  }
  // A contradictory loop has no trustworthy winning edge. Keep measurements
  // separate until the inconsistency is resolved. Never splice a path.
  if(bad)for(const id of queue){
   conflicts.add(id);groups.push({origin:id,poses:new Map([[id,zero]]),tree:[]});
   }else{
   const keys=new Map(queue.map((id,i)=>[id,i]));
   const graph=edges.filter(e=>keys.has(e.left)&&keys.has(e.right)).map(e=>({
    i:keys.get(e.right),j:keys.get(e.left),m:e.result.a,
    s:e.result.method?.includes('landmarks')?.045:.08,r:.045
   }));
   const cycles=graph.length-tree.length;
   if(cycles>0){
    const adjusted=optimize(queue.map(id=>poses.get(id)),graph);
    queue.forEach((id,i)=>poses.set(id,adjusted.poses[i]));
   }
   groups.push({origin,poses,tree,cycles});
  }
 }
 return {groups,conflicts};
}

// A persistent return is evidence of a possible obstacle, including furniture.
// One scan gets one vote per 10 cm bin. A ray through it or a driven centreline
// counts against it. No raised surface is promoted to a navigable wall.
export function repeatedReturns(scans,poses){
 const all=new Map();
 for(const s of scans){
  const a=poses.get(s.id),hits=new Set(),misses=new Set();
  function bin(p){const q=project(p,a);return Math.round(q.x*10)+','+Math.round(q.z*10);}
  for(const p of s.echoes)hits.add(bin(p));
  for(const [i,j,ray,hit,,surface] of s.atlas.cells.values()){
   const k=bin({x:i*.1+.05,z:j*.1+.05});
   if(hit||surface>=2)hits.add(k);
   if(ray>=2&&!hit)misses.add(k);
  }
  for(const seg of s.layer.tracks)for(const p of seg)misses.add(bin(p));
  for(const [set,col] of [[hits,0],[misses,1]])for(const k of set){
   if(!all.has(k))all.set(k,[0,0]);
   all.get(k)[col]++;
  }
 }
 const out=[];
 for(const [k,[hit,miss]] of all)if(hit>=2&&miss===0){
  const [x,z]=k.split(',').map(Number);out.push([x/10,z/10,hit]);
 }
 return out;
}
export function buildMaster(root,active,cache=new Map()){
 const book=new RoomBook(root);
 if(!active||book.active!==active)return null;
 const originals=[active,...book.names.filter(n=>n!==active)].map(id=>load(book,id)).filter(Boolean);
 if(originals[0]?.id!==active)return null;
 const raw=new Map(originals.map(s=>[s.id,s]));
 const scans=originals.map(u=>correctScan(u));
 const known=loadLinks(book.dir,originals),edges=[],disputed=new Set();
 const byId=new Map(scans.map(s=>[s.id,s]));
 const ids=[...byId.keys()].sort();
 const version=new Map(scans.map(s=>[s.id,createHash('sha256').update(JSON.stringify([s.anchor,s.echoes,s.features,s.frames,s.voxels])).digest('hex')]));
 let comparisons=0;
 for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
  const a=byId.get(ids[i]),b=byId.get(ids[j]),key=a.id+'|'+b.id;
  const stamp=version.get(a.id)+version.get(b.id);
  let m=cache.get(key);
  if(!m||m.version!==stamp){
   const base=alignScans(a,b),depth=matchDepth(a,b);
   const clash=base&&depth&&(dist(base.a,depth.a)>.24||Math.abs(wrap(base.a.yaw-depth.a.yaw))>.12);
   m={version:stamp,result:clash?null:base||depth,clash};cache.set(key,m);}
  comparisons++;
  const prior=known.get(key);
  if(m.clash){disputed.add(a.id);disputed.add(b.id);continue;}
  if(prior&&m.result&&(dist(prior.result.a,m.result.a)>.24||Math.abs(wrap(prior.result.a.yaw-m.result.a.yaw))>.12)){
   disputed.add(a.id);disputed.add(b.id);continue;
  }
  if(prior||m.result)edges.push(prior||{left:a.id,right:b.id,a:witness(raw.get(a.id)),b:witness(raw.get(b.id)),result:m.result});
 }
 const {groups,conflicts}=solveGroups(ids,edges.filter(e=>!disputed.has(e.left)&&!disputed.has(e.right)));
 for(const id of disputed)conflicts.add(id);
 for(const e of edges)if(!conflicts.has(e.left)&&!conflicts.has(e.right))known.set(e.left+'|'+e.right,e);
 const current=groups.find(g=>g.poses.has(active));
 const relative=inverse(current.poses.get(active));
 const poses=new Map([...current.poses].map(([id,p])=>[id,id===active?zero:project(p,relative)]));
 const links=current.tree.map(e=>({id:e.left,parent:e.right,method:e.result.method,count:e.result.count,pose:poses.get(e.left)}));
 const sections=groups.map(g=>{
  const parts=[...g.poses.keys()].map(id=>byId.get(id));
  return {origin:g.origin,transforms:Object.fromEntries(g.poses),passes:parts.length,
   metres:parts.reduce((t,s)=>t+s.layer.metres,0),positions:parts.reduce((t,s)=>t+s.layer.count,0),
   repeated:parts.length>1?repeatedReturns(parts,g.poses):[]};
 }).sort((a,b)=>b.passes-a.passes||b.metres-a.metres);
 const slam={frames:scans.reduce((n,s)=>n+s.stats.frames,0),loops:scans.reduce((n,s)=>n+s.stats.loops,0),
  legacyFrames:originals.reduce((n,s)=>n+s.frames.length,0),cycles:groups.reduce((n,g)=>n+(g.cycles||0),0),
  activeLoops:scans[0].stats.loops,activeFrames:scans[0].stats.frames,
  maxShift:Math.max(...scans.map(s=>s.stats.shift))};
 const evidence={passesWithFloor:0,passesWithClearCentre:0,floorCells:0,obstacleCells:0};
 for(const u of originals){
  evidence.passesWithFloor+=Number(u.coverage.floor>0);
  evidence.passesWithClearCentre+=Number(u.coverage.centres>0);
  evidence.floorCells+=u.coverage.floor;evidence.obstacleCells+=u.coverage.obstacles;
 }
 const info={evidence,slam,comparisons,groups:sections.length,aligned:scans.length-sections.length,
  largest:sections[0].passes,totalMetres:sections.reduce((t,s)=>t+s.metres,0),
  totalPositions:sections.reduce((t,s)=>t+s.positions,0),conflicts:conflicts.size};
 const repeated=sections.find(g=>g.origin===current.origin).repeated.map(([x,z,n])=>{
  const p=project({x,z},relative);return [p.x,p.z,n];
 });
 const joined=scans.filter(u=>poses.has(u.id));
 const pending=scans.filter(u=>!poses.has(u.id)).map(u=>({id:u.id,metres:u.layer.metres,positions:u.layer.count,reason:conflicts.has(u.id)?'conflicting':'unplaced',outline:evenly(u.layer.tracks.flat(),160)}));
 const history=joined.slice(1);
 const base={format:1,info,currentMetres:scans[0].layer.metres,room:active,links,pending,joined:joined.length,passes:scans.length,unread:book.names.length-scans.length,
 previousMetres:history.reduce((n,v)=>n+v.layer.metres,0),previousPositions:history.reduce((n,v)=>n+v.layer.count,0)};
 // Preserve original geometry so this private file is a complete survey
 // even if an alignment is later withdrawn. No images, PINs or pairing tokens.
 const sources=originals.map(u=>({id:u.id,metres:u.layer.metres,tracks:u.layer.tracks,
  echoes:[...u.layer.echoes.values()],cells:[...u.atlas.cells.values()],bridge:u.atlas.bridge,voxels:u.voxels,planning:u.planning,coverage:u.coverage}));
 // Materialize each connected section in a stable coordinate frame.
 for(const g of sections)if(g.passes>1){
  const t=new Map(Object.entries(g.transforms));g.geometry=bundle([...t.keys()].map(id=>byId.get(id)),t);
 }
 const corrections=scans.filter(u=>u.solution).map(u=>({id:u.id,...u.solution,stats:u.stats}));
 const full={...base,revision:3,corrections,savedAt:new Date().toISOString(),sections,sources,established:[...known.values()],...bundle(joined,poses),
  unplaced:scans.filter(u=>!poses.has(u.id)).map(u=>({id:u.id,tracks:u.layer.tracks,echoes:[...u.layer.echoes.values()],cells:[...u.atlas.cells.values()]}))};
 const dest=path.join(book.dir,'master-room.json'),tmp=dest+'.tmp';
 if(JSON.parse(fs.readFileSync(book.index,'utf8'))!==active)return null;
 // Do not shrink a survey if a source was deleted or became unreadable.
 if(fs.existsSync(dest)){
  const old=JSON.parse(fs.readFileSync(dest,'utf8'));
  if(old.sources?.some(s=>s.tracks.flat().length>(byId.get(s.id)?.layer.count??0)||
   s.echoes.length>(byId.get(s.id)?.echoes.length??0)||s.cells.length>(byId.get(s.id)?.atlas.cells.size??0)||(s.voxels?.length||0)>(raw.get(s.id)?.voxels.length??0))){
   if(!fs.existsSync(dest+'.before-shrink'))fs.copyFileSync(dest,dest+'.before-shrink',fs.constants.COPYFILE_EXCL);
   if(old.sources.some(s=>raw.has(s.id)&&JSON.stringify(s.tracks[0][0])===JSON.stringify(raw.get(s.id).anchor)&&
    (s.tracks.flat().length>raw.get(s.id).layer.count||s.echoes.length>raw.get(s.id).echoes.length||s.cells.length>raw.get(s.id).atlas.cells.size||(s.voxels?.length||0)>raw.get(s.id).voxels.length)))
    throw Error('Incomplete survey. Previous master kept.');
  }
  const oldIds=old.sources?.map(s=>s.id)||[old.room,...(old.pending||[]).map(p=>p.id),...(old.established||[]).flatMap(e=>[e.left,e.right])];
  if(oldIds.some(id=>!byId.has(id)))throw Error('Missing saved survey. Previous master kept.');
  if(old.revision!==3&&!fs.existsSync(dest+'.before-1.6.0'))fs.copyFileSync(dest,dest+'.before-1.6.0',fs.constants.COPYFILE_EXCL);
 }
 fs.writeFileSync(tmp,JSON.stringify(full),{mode:0o600});
 if(JSON.parse(fs.readFileSync(book.index,'utf8'))!==active){fs.unlinkSync(tmp);return null;}
 fs.renameSync(tmp,dest);
 // The dashboard draws the live scan separately to keep it responsive.
 const past=bundle(history,poses);
 const step=Math.max(1,Math.ceil(base.previousPositions/16000));
 // Disconnected matches get individual thumbnails with independent axes.
 const overview=sections.filter(g=>g.passes>1&&!g.transforms[active]).map(g=>{
  const paths=Object.entries(g.transforms).flatMap(([id,t])=>byId.get(id).layer.tracks.map(seg=>evenly(seg,80).map(p=>project(p,t))));
  let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity;
  for(const seg of paths)for(const p of seg){x=Math.min(x,p.x);z=Math.min(z,p.z);X=Math.max(X,p.x);Z=Math.max(Z,p.z);}
  const k=Math.min(154/Math.max(.1,X-x),82/Math.max(.1,Z-z));
  return {passes:g.passes,metres:g.metres,lines:evenly(paths,100).map(seg=>seg.map(p=>[Math.round(82+(p.x-(X+x)/2)*k),Math.round(46+(p.z-(Z+z)/2)*k)]))};
 });
 return {...base,overview,corrected:scans[0].solution?.tracks,correctedCloud:evenly(scans[0].solution?.cloud||[],4000),repeated:evenly(repeated,8000),tracks:past.tracks.map(seg=>seg.filter((_,i)=>i%step===0||i===seg.length-1)),echoes:evenly(past.echoes,6000),cells:evenly(past.cells,16000)};
}
if(!isMainThread&&workerData?.masterRoom){
 const cache=new Map();let prior='';
 parentPort.on('message',({root,room,files})=>{
  try{
   const key=room+'|'+files.map(file=>['.survey','.atlas','.local-v1','.visual-local-v1','.spatial-local-v1','.survey.slam.jsonl'].map(ext=>fs.statSync(file+ext,{throwIfNoEntry:false})?.mtimeMs||0).join(',')).join('|');
   if(key===prior){parentPort.postMessage({same:true});return;}
   const result=buildMaster(root,room,cache);
   if(result){
    prior=key;
    const label='Saved '+result.passes+' passes in one file · '+result.info.comparisons+' pairs checked · '+result.info.groups+' separate map sections';
    parentPort.postMessage({room,label,data:JSON.stringify(result)});
   }
   else parentPort.postMessage({same:true});
  }catch{parentPort.postMessage({room,failed:true});}
 });
}
export class MasterRoom {
 constructor(book){this.book=book;this.worker=null;this.busy=false;this.data=null;this.serial=0;this.at=-Infinity;}
 refresh(){
  const room=this.book.active;
  if(!room||this.busy||performance.now()-this.at<4200)return;
  this.at=performance.now();
  if(!this.worker){
   const w=this.worker=new Worker(new URL(import.meta.url),{workerData:{masterRoom:true}});
   w.on('message',m=>{
    this.busy=false;
    if(m.same||this.book.active!==m.room)return;
    this.data={room:m.room,label:m.label,failed:!!m.failed,json:m.data||JSON.stringify({room:m.room,failed:true})};this.serial++;
   });
   w.on('error',()=>{this.data={room,json:JSON.stringify({room,failed:true})};this.serial++;});
   w.on('exit',()=>{this.busy=false;this.worker=null;});w.unref();
  }
  this.busy=true;this.worker.postMessage({root:path.dirname(this.book.dir),room,files:this.book.names.map(n=>this.book.store(n).file)});
 }
}
