// Display-only, bounded local colour reconstruction. No references to Grid,
// clearance, steering, or command output. Coordinates in the saved Home frame.
import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {finite,dist,validPose,wrap} from './navigation.mjs';
import {project} from './local-map-frame.mjs';
const MAX=36000, CELL=.08;
const idOf=([x,y,z])=>[x,y,z].map(v=>Math.floor(v/CELL)).join(',');
const valid=q=>Array.isArray(q)&&q.length===4&&finite(q[0])&&finite(q[1],-.25,3.5)&&finite(q[2])&&Number.isSafeInteger(q[3])&&q[3]>=0&&q[3]<=0xffffff;
function blend(a,b){
 let c=0;for(let s=0;s<24;s+=8)c|=Math.round((((a>>s)&255)*3+((b>>s)&255))/4)<<s;
 return c;
}
export class RoomScene{
 constructor(file){this.file=file?file+'.room-display-v1':null;this.cells=new Map();this.revision=0;this.pending=new Map();this.last=-1;this.saved=-Infinity;this.dirty=false;this.blocked=false;this.inputs=0;this.writeError=false;
  if(!this.file)return;
  try{
   const data=JSON.parse(readFileSync(this.file,'utf8'));
   if(data.format!==1||!Array.isArray(data.points)||data.points.length>MAX||!data.points.every(valid))throw Error('Invalid scene');
   for(const q of data.points)this.cells.set(idOf(q),q);
   this.revision++;
  }catch(e){if(e.code!=='ENOENT')this.blocked=true;}
 }
 reset(){this.pending.clear();this.last=-1;this.inputs=0;this.revision++;}
 observe(e,v,t){
  if(!e.mapReady||!e.tracking||!e.markerless||!e.localTransform||e.mapInvalidated||!e.phone?.usb||e.phone.bumper||!validPose(e.pose)){this.pending.clear();return;}
  if(this.blocked||!Number.isSafeInteger(v.sceneId)||v.sceneId<=this.last)return;
  this.last=v.sceneId;
  if(!finite(v.sceneAge,0,350)||!finite(v.poseAge,0,350)||Math.abs(v.sceneAge-v.poseAge)>200||
     e.poseSpeed>.85||e.angularSpeed>1.3||!Array.isArray(v.sceneCm)||v.sceneCm.length<24||v.sceneCm.length>1200)return;
  const frame=new Map(),profile=e.homeNav.profile;
  for(const q of v.sceneCm){
   if(!Array.isArray(q)||q.length!==4||!q.every(Number.isSafeInteger))continue;
   const p=project({x:q[0]/100,z:q[2]/100},e.localTransform);
   const value=[Math.round(p.x*100)/100,q[1]/100,Math.round(p.z*100)/100,q[3]];
   if(!valid(value)||dist(p,e.pose)>5.5||profile&&dist(p,profile.origin)>profile.radius+1)continue;
   frame.set(idOf(value),value);
  }
  if(frame.size<12)return;
  this.inputs++;
  let changed=false;
  for(const [key,q] of frame){
   const hit=this.pending.get(key);
   if(!hit||t-hit.t>20000){this.pending.set(key,{t,pose:e.pose,q});continue;}
   if(t-hit.t<250||dist(hit.pose,e.pose)<.065&&Math.abs(wrap(hit.pose.yaw-e.pose.yaw))<.14)continue;
   this.pending.delete(key);
   const old=this.cells.get(key);
   if(!old&&this.cells.size>=MAX)continue;
   const next=(old||q).slice();next[3]=blend((old||hit.q)[3],q[3]);
   this.cells.set(key,next);changed=true;
  }
  while(this.pending.size>14000)this.pending.delete(this.pending.keys().next().value);
  if(changed){this.dirty=true;this.revision++;}
  if(t-this.saved>=5000&&!e.armed)this.flush(t);
 }
 points(){return [...this.cells.values()];}
 flush(t){
  if(!this.dirty||this.blocked||!this.file)return;
  this.saved=t;
  try{
   mkdirSync(dirname(this.file),{recursive:true,mode:0o700});
   const tmp=this.file+'.tmp';
   writeFileSync(tmp,JSON.stringify({format:1,points:this.points()}),{mode:0o600});
   renameSync(tmp,this.file);this.dirty=false;this.writeError=false;
  }catch{this.writeError=true;}
 }
 state(){return {revision:this.revision,count:this.cells.size,frames:this.inputs,limit:this.cells.size>=MAX,storageError:this.blocked||this.writeError};}
}
