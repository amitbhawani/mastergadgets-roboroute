// Local path journal. Camera poses are never floor clearance. A missing pose
// splits the path; no interpolation, gap filling or command-based replay.
import fs from 'node:fs';
import {dist,wrap,validPose} from './navigation.mjs';
import {LOCAL_FRAME} from './local-map-frame.mjs';
const MAX=1500;
export function validLap(a){
 if(!a||a.format!==1||a.frame!==LOCAL_FRAME||a.gaps!==0||a.truncated||!Array.isArray(a.segments)||a.segments.length!==1)return false;
 const p=a.segments[0];
 if(!Array.isArray(p)||p.length<10||p.length>MAX||!p.every(validPose)||dist(p[0],p.at(-1))>.18)return false;
 let length=0,far=0;
 for(let i=1;i<p.length;i++){
  const step=dist(p[i],p[i-1]);if(step>.32)return false;
  far=Math.max(far,dist(p[i],p[0]));length+=step;
 }
 return far>=.65&&length>=2&&length<=30;
}
export class DriveJournal{
 constructor(e){this.e=e;this.current=null;this.last=null;this.saved=null;this.failed=false;this.capture=-1;this.lastWrite=-Infinity;}
 get file(){return this.e.store?.file?this.e.store.file+'.drive-local-v1':null;}
 restore(){
  this.saved=null;this.last=null;this.failed=false;
  if(!this.file)return;
  try{
   const data=JSON.parse(fs.readFileSync(this.file,'utf8'));
   if(data.saved&&!validLap(data.saved))throw Error('Invalid saved lap');
   if(data.last&&(!Array.isArray(data.last.segments)||data.last.segments.length>MAX||!data.last.segments.every(a=>Array.isArray(a)&&a.every(validPose))||data.last.segments.flat().length>MAX))throw Error('Invalid draft');
   this.saved=data.saved;this.last=data.last;
  }catch(err){this.failed=err.code!=='ENOENT';}
 }
 begin(){
  const e=this.e;if(!e.markerless||!e.mapReady||!e.tracking||e.persistentFrame!==LOCAL_FRAME)return;
  this.current={format:1,frame:LOCAL_FRAME,segments:[[{...e.pose}]],gaps:0,meters:0,count:1,truncated:false};
  this.capture=-1;this.gap=false;this.lastWrite=-Infinity;
 }
 write(t){
  if(!this.file||this.failed)return;
  try{
   const tmp=this.file+'.tmp';
   fs.writeFileSync(tmp,JSON.stringify({saved:this.saved,last:this.current||this.last}),{mode:0o600});
   fs.renameSync(tmp,this.file);this.lastWrite=t;
  }catch{this.failed=true;}
 }
 observe(v,t){
  const a=this.current,e=this.e;if(!a||a.truncated)return;
  const split=()=>{if(!this.gap){this.gap=true;a.gaps++;this.write(t);}};
  if(!e.mapReady||!e.tracking||!Number.isFinite(v.poseCaptureMs)||v.poseAge>350||!e.phone?.usb||e.phone.bumper){split();return;}
  const at=v.poseCaptureMs;if(at===this.capture)return;
  if(this.capture>=0&&(at<this.capture||at-this.capture>450))split();
  this.capture=at;
  const p=e.pose,prev=a.segments.at(-1).at(-1),step=dist(prev,p);
  if(step>.32)split();
  if(a.count>=MAX){a.truncated=true;this.write(t);return;}
  if(this.gap){a.segments.push([{...p}]);this.gap=false;}
  else{
   if(step<.085&&Math.abs(wrap(p.yaw-prev.yaw))<.28)return;
   a.segments.at(-1).push({...p});a.meters+=step;
  }
  a.count++;if(t-this.lastWrite>=750)this.write(t);
 }
 finish(clean){
  const a=this.current;if(!a)return;
  this.current=null;if(a.count<2&&!a.gaps)return;
  this.last=a;
  if(clean&&validLap(a))this.saved=a;
  this.write(this.e.now());
 }
 state(){
  const a=this.current||this.last;
  return {segments:a?.segments||[],meters:a?.meters||0,gaps:a?.gaps||0,truncated:!!a?.truncated,recording:!!this.current,failed:this.failed,closed:!!this.saved&&!this.failed,latestClosed:!!a&&!!this.saved&&JSON.stringify(a)===JSON.stringify(this.saved)};
 }
}
