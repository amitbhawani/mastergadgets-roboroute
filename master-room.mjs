// A re-buildable survey. No pose, saved floor, controller state or motor
// command is ever written from this module. Each pass keeps its own origin.
import fs from 'node:fs';
import path from 'node:path';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {RoomBook,SurveyLayer} from './room-book.mjs';
import {Atlas} from './atlas.mjs';
import {validateKeyframes} from './visual-localization.mjs';
import {alignScans,inverse,zero} from './scan-match.mjs';
import {project} from './local-map-frame.mjs';
import {dist,wrap,validPose} from './navigation.mjs';
const asPoint=([x,z])=>({x,z});
function load(book,id){
 const file=book.store(id).file,layer=new SurveyLayer(file),atlas=new Atlas(file);
 if(layer.error||atlas.error||!layer.count)return null;
 let frames=[];
 try{const v=JSON.parse(fs.readFileSync(file+'.visual-local-v1','utf8'));if(v.format===1&&validateKeyframes(v.frames))frames=v.frames;}catch{}
 const features=[...atlas.cells.values()].filter(q=>q[4]>=2||q[5]>=2).map(q=>({x:q[0]*.1+.05,z:q[1]*.1+.05}));
 return {id,layer,atlas,frames,features,echoes:[...layer.echoes.values()].map(asPoint),anchor:layer.point(0,0)};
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
export function buildMaster(root,active,cache=new Map()){
 const book=new RoomBook(root);
 if(!active||book.active!==active)return null;
 const scans=[active,...book.names.filter(n=>n!==active)].map(id=>load(book,id)).filter(Boolean);
 if(scans[0]?.id!==active)return null;
 const known=loadLinks(book.dir,scans);
 const poses=new Map([[active,zero]]),links=[],conflicts=new Set();
 // Breadth first, allowing an overlapping third pass to join two older passes.
 for(let depth=0;depth<4;depth++){
  const sources=scans.filter(u=>poses.has(u.id));let added=0;
  for(const child of scans){
   if(poses.has(child.id)||conflicts.has(child.id))continue;
   const choices=[];
   for(const parent of sources){
    const [a,b]=child.id<parent.id?[child,parent]:[parent,child];
    const key=a.id+'|'+b.id;
    const version=[a,b].map(v=>[v.layer.echoes.size,v.features.length,v.frames.length].join('-')).join('/');
    let m=cache.get(key);
    if(!m||m.version!==version){m={version,result:alignScans(a,b)};cache.set(key,m);}
    const prior=known.get(key);
    if(prior&&m.result&&(dist(prior.result.a,m.result.a)>.24||Math.abs(wrap(prior.result.a.yaw-m.result.a.yaw))>.12)){
     conflicts.add(child.id);continue;
    }
    const match=prior?.result||m.result;
    if(!match)continue;
    const rel=child===a?match.a:inverse(match.a);
    choices.push({id:child.id,parent:parent.id,method:match.method,count:match.count,pose:project(rel,poses.get(parent.id)),
       proof:prior||{left:a.id,right:b.id,a:witness(a),b:witness(b),result:match}});
   }
   if(!choices.length||conflicts.has(child.id))continue;
   const best=choices[0];
   if(choices.some(c=>dist(c.pose,best.pose)>.28||Math.abs(wrap(c.pose.yaw-best.pose.yaw))>.12)){conflicts.add(child.id);continue;}
   poses.set(child.id,best.pose);
   const {proof,...edge}=best;
   known.set(proof.left+'|'+proof.right,proof);
   links.push(edge);added++;
  }
  if(!added)break;
 }
 const joined=scans.filter(u=>poses.has(u.id));
 const pending=scans.filter(u=>!poses.has(u.id)).map(u=>({id:u.id,metres:u.layer.metres,positions:u.layer.count,reason:conflicts.has(u.id)?'conflicting':'unplaced',outline:evenly(u.layer.tracks.flat(),160)}));
 const history=joined.slice(1);
 const base={format:1,room:active,links,pending,joined:joined.length,passes:scans.length,unread:book.names.length-scans.length,
 previousMetres:history.reduce((n,v)=>n+v.layer.metres,0),previousPositions:history.reduce((n,v)=>n+v.layer.count,0)};
 const full={...base,established:[...known.values()],...bundle(joined,poses),
  unplaced:scans.filter(u=>!poses.has(u.id)).map(u=>({id:u.id,tracks:u.layer.tracks,echoes:[...u.layer.echoes.values()],cells:[...u.atlas.cells.values()]}))};
 const dest=path.join(book.dir,'master-room.json'),tmp=dest+'.tmp';
 if(JSON.parse(fs.readFileSync(book.index,'utf8'))!==active)return null;
 fs.writeFileSync(tmp,JSON.stringify(full),{mode:0o600});fs.renameSync(tmp,dest);
 // The dashboard draws the live scan separately to keep it responsive.
 const past=bundle(history,poses);
 const step=Math.max(1,Math.ceil(base.previousPositions/16000));
 return {...base,tracks:past.tracks.map(seg=>seg.filter((_,i)=>i%step===0||i===seg.length-1)),echoes:evenly(past.echoes,6000),cells:evenly(past.cells,16000)};
}
if(!isMainThread&&workerData?.masterRoom){
 const cache=new Map();let prior='';
 parentPort.on('message',({root,room,files})=>{
  try{
   const key=room+'|'+files.map(file=>['.survey','.atlas','.visual-local-v1'].map(ext=>fs.statSync(file+ext,{throwIfNoEntry:false})?.mtimeMs||0).join(',')).join('|');
   if(key===prior){parentPort.postMessage({same:true});return;}
   const result=buildMaster(root,room,cache);
   if(result){prior=key;parentPort.postMessage({room,data:JSON.stringify(result)});}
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
    this.data={room:m.room,json:m.data||JSON.stringify({room:m.room,failed:true})};this.serial++;
   });
   w.on('error',()=>{this.data={room,json:JSON.stringify({room,failed:true})};this.serial++;});
   w.on('exit',()=>{this.busy=false;this.worker=null;});w.unref();
  }
  this.busy=true;this.worker.postMessage({root:path.dirname(this.book.dir),room,files:this.book.names.map(n=>this.book.store(n).file)});
 }
}
