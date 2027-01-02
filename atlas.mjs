// Room Mapper. This module only writes survey observations. It never imports the
// drive grid, issues an actuator command, or asserts traversability.
import {finite,dist,validPose,wrap} from './navigation.mjs';
import {alignment,project} from './local-map-frame.mjs';
import fs from 'node:fs';
const CELL=.10,MAX=20000;
const validRow=q=>Array.isArray(q)&&q.length===6&&q.every(Number.isSafeInteger)&&Math.abs(q[0])<=1000&&Math.abs(q[1])<=1000&&q.slice(2).every(n=>n>=0&&n<=255);
export class Atlas{
 constructor(file){
  this.file=file?file+'.atlas':null;this.cells=new Map();this.revision=0;this.lastSave=-Infinity;this.error=false;this.dirty=false;
  this.plan=null;this.frames=0;this.fromCloud=0;this.fromDepth=0;this.bridge=[];this.lastRay=-1;this.lastT=-Infinity;this.lastAt=-Infinity;
  this.source='waiting';this.cam=null;this.xform=null;this.lastCloud=-1;this.session=null;
  if(!this.file)return;
  try{
   const v=JSON.parse(fs.readFileSync(this.file,'utf8'));
   if(v.format!==1||!Array.isArray(v.cells)||v.cells.length>MAX||!v.cells.every(validRow))throw Error();
   for(const row of v.cells)this.cells.set(row[0]+','+row[1],row);
   for(const k of ['frames','fromCloud','fromDepth'])if(Number.isSafeInteger(v[k]))this[k]=v[k];
   if(Array.isArray(v.bridge)&&v.bridge.length<=2000&&v.bridge.every(validPose))this.bridge=v.bridge;
   if(Array.isArray(v.plan)&&v.plan.length<=12000&&v.plan.every(validPose))this.plan=v.plan;
  }catch(e){if(e.code!=='ENOENT')this.error=true;}
 }
 reset(){this.cam=null;this.xform=null;this.lastT=-Infinity;this.lastAt=-Infinity;this.source='waiting';this.lastRay=this.lastCloud=-1;}
 mark(x,z,k){
  if(!finite(x)||!finite(z))return;
  const i=Math.floor(x/CELL),j=Math.floor(z/CELL),id=i+','+j;
  let q=this.cells.get(id);
  if(!q){if(this.cells.size>=MAX)return;this.cells.set(id,q=[i,j,0,0,0,0]);}
  if(q[k]<255){q[k]++;this.dirty=true;}
 }
 observe(e,v,t){
  if(this.session!==v.session){this.reset();this.session=v.session;}
  if(this.error||!e.phone?.usb||e.phone.bumper||e.mapInvalidated){this.reset();return;}
  const good=!!(e.mapConfirmed&&e.tracking&&e.mapReady&&validPose(e.pose)&&e.localTransform&&finite(v.poseAge,0,350));
  const c=v.surveyCamera,valid=validPose(c)&&finite(c.age,0,260)&&Number.isSafeInteger(c.ms)&&c.ms>0;
  if(!valid||t-this.lastT>420||this.cam&&(c.ms<this.cam.ms||c.ms-this.cam.ms>420||dist(this.cam,c)>.30||Math.abs(wrap(c.yaw-this.cam.yaw))>.65))this.reset();
  if(valid){
   if(good&&Math.abs(v.poseCaptureMs-c.ms)<75){this.xform=alignment(c,e.pose);this.lastAt=t;}
   this.cam=c;this.lastT=t;
  }
  const provisional=!good&&this.cam&&this.xform&&t-this.lastAt<=1600&&v.trackingState==='anchor-paused';
  const p=good?e.pose:provisional?project(c,this.xform):null;
  if(!p){this.source='waiting';return;}
  this.source=good?'position':'camera-only';
  if(provisional&&this.bridge.length<2000&&(!this.bridge.length||dist(this.bridge.at(-1),p)>.045)){this.bridge.push(p);this.dirty=true;}
  // 2 = sonar ray, 3 = return, 4 = elevated camera feature, 5 = surface.
  // A ray below an obstacle does not prove that wheels or a tray fit there.
  if(good&&Number.isSafeInteger(v.sonarSample)&&v.sonarSample!==this.lastRay&&finite(v.sonar,10,295)&&finite(v.sonarAge,0,180)&&Math.abs(v.sonarAge-v.poseAge)<130&&Math.abs(e.angularSpeed)<.55){
   this.lastRay=v.sonarSample;
   const r=v.sonar/100,dx=Math.cos(p.yaw),dz=Math.sin(p.yaw);
   for(let d=.1;d<r-.12;d+=.10)this.mark(p.x+d*dx,p.z+d*dz,2);
   this.mark(p.x+dx*r,p.z+dz*r,3);
  }
  const seen=new Set();
  const add=(x,z,h,a,k)=>{
   if(!finite(x)||!finite(z)||!finite(h,.11,2.6))return;
   const world=project({x,z},a);if(dist(p,world)>5.5)return;
   const key=[Math.floor(world.x/CELL),Math.floor(world.z/CELL),k].join(',');
   if(seen.has(key))return;seen.add(key);this.mark(world.x,world.z,k);
   if(k===4)this.fromCloud++;else this.fromDepth++;
  };
  if(valid&&this.xform&&Number.isSafeInteger(v.surveyCloudMs)&&v.surveyCloudMs>this.lastCloud&&Math.abs(c.ms-v.surveyCloudMs)<320&&Array.isArray(v.surveyCloud)&&v.surveyCloud.length<=450){
   this.lastCloud=v.surveyCloudMs;
   for(const q of v.surveyCloud)if(Array.isArray(q)&&q.length===4&&q.every(Number.isSafeInteger)&&finite(q[3],50,100))add(q[0]/100,q[2]/100,q[1]/100,this.xform,4);
  }
  if(good){
   if(Array.isArray(v.spatialPoints)&&v.spatialPoints.length<=900&&finite(v.spatialAge,0,350)&&Math.abs(v.spatialAge-v.poseAge)<230)
    for(const q of v.spatialPoints)if(Array.isArray(q)&&q.length===3&&q.every(Number.isFinite))add(q[0],q[2],q[1],e.localTransform,5);
   if(Array.isArray(v.sceneCm)&&v.sceneCm.length<=1200&&finite(v.sceneAge,0,350)&&Math.abs(v.sceneAge-v.poseAge)<230)
    for(const q of v.sceneCm)if(Array.isArray(q)&&q.length===4&&q.every(Number.isSafeInteger))add(q[0]/100,q[2]/100,q[1]/100,e.localTransform,5);
  }
  if(seen.size)this.frames++;
  if(this.dirty){this.revision++;if(t-this.lastSave>=2000)this.flush(t);}
 }
 summary(){return {revision:this.revision,cells:this.cells.size,frames:this.frames,cloud:this.fromCloud,depth:this.fromDepth,source:this.source,error:this.error,full:this.cells.size>=MAX,planned:this.plan?.length||0};}
 view(){return {format:1,cells:[...this.cells.values()],frames:this.frames,fromCloud:this.fromCloud,fromDepth:this.fromDepth,bridge:this.bridge,plan:this.plan,revision:this.revision};}
 flush(t){
  if(!this.dirty||this.error||!this.file)return;
  try{fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.view()),{mode:0o600});fs.renameSync(this.file+'.tmp',this.file);this.lastSave=t;this.dirty=false;}catch{this.error=true;}
 }
 draft(layer,start,end,t){
  if(this.error||layer.error)throw Error('Check local storage.');
  if(start===null&&end===null)this.plan=null;
  else {
   if(![start,end].every(a=>Array.isArray(a)&&a.length===2&&a.every(Number.isSafeInteger)&&layer.point(...a)))throw Error('Select two recorded positions.');
   // Only consecutive measured travel in the same segment is eligible.
   // Never connect unrelated points just because two paths appear close.
   if(start[0]!==end[0])throw Error('Tracking gap between points. Choose two points on one continuous line.');
   const a=start[1],b=end[1],line=layer.tracks[start[0]].slice(Math.min(a,b),Math.max(a,b)+1);
   if(line.length<2||line.some((p,i)=>i&&dist(p,line[i-1])>.32))throw Error('Choose two different positions on a continuous path.');
   this.plan=a>b?line.reverse():line;
  }
  this.revision++;this.dirty=true;this.flush(t);
  if(this.error)throw Error('Could not save preview.');
 }
}
