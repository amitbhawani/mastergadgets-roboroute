// Private segmented local diagnostics, never uploaded or exposed over HTTP.
// Raw points and map pose can describe a home: retain only in owner-only file.
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
const SAFE_KEYS=['seq','session','enabled','usb','board','parts','bumper','bumperCode','bumperEvents','bumperAge','bumperRecent','localStop','directHold','phoneModel','sonar','sonarAge','sonarSample','voltage','voltageAge','low','rpm','rpmAge','rpmCaptureMs','tracking','pose','poseAge','poseCaptureMs','depthSupported','depthState','depthAge','depthId','points','phoneBattery','persistentRequested','mapFrame','landmarkState','floorSource','trackingState','mapNavigationSupported','anchoredPoseSupported','localizationProbe','localizationProbeLive','imu'];
export class SensorTrace {
 constructor(file,{maxBytes=20_000_000,detailed=false,continuous=false,clock=()=>performance.now()}={}){
  Object.assign(this,{file,maxBytes,detailed,clock,bytes:0,start:clock(),closed:false,failed:false});
  this.continuous=continuous;this.part=0;this.checkAt=0;this.runningCheck=false;
  this.openPart();
 }
 openPart(){
  const file=this.part?this.file.replace(/\.jsonl$/,'.part-'+String(this.part).padStart(5,'0')+'.jsonl'):this.file;
  this.stream=fs.createWriteStream(file,{flags:'wx',mode:0o600,highWaterMark:512_000});
  this.stream.on('error',()=>{this.failed=true;this.closed=true;});
  this.write({kind:'meta',format:1,private:true,part:this.part,at:new Date().toISOString()});
 }
 write(row){if(this.closed||this.failed)return false;const line=JSON.stringify({ms:Math.max(0,Math.round(this.clock()-this.start)),...row})+'\n';const count=Buffer.byteLength(line);
  if(this.continuous&&this.clock()>=this.checkAt&&!this.runningCheck){
   this.runningCheck=true;this.checkAt=this.clock()+10000;
   fs.statfs(path.dirname(this.file),(err,st)=>{
    this.runningCheck=false;
    if(!err&&st.bavail*st.bsize<1024**3){this.lowSpace=true;this.close();}
   });
  }
  if(this.stream.writableLength+count>1_500_000||count>this.maxBytes){this.failed=true;this.close();return false;}
  if(this.bytes+count>this.maxBytes){
   if(!this.continuous||row.kind==='meta'){this.close();return false;}
   this.stream.end();this.bytes=0;this.part++;this.openPart();
   if(this.closed||this.bytes+count>this.maxBytes){this.failed=true;this.close();return false;}
  }
  this.bytes+=count;this.stream.write(line);return true;
 }
 sample(v,frame=null){if(v?.type!=='telemetry')return false;const entry=Object.fromEntries(SAFE_KEYS.filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]));
  if(typeof v.stopReason==='string')entry.stopReason=v.stopReason.replace(/(?:https?|wss?):\/\/\S+|[0-9a-f]{32,}/gi,'[private]').slice(0,160);
  if(Array.isArray(v.depthCounters)&&v.depthCounters.length===10&&v.depthCounters.every(Number.isSafeInteger))entry.depthCounters=v.depthCounters;
  entry.spatialCount=Array.isArray(v.spatialPoints)?v.spatialPoints.length:0;entry.spatialId=Number.isSafeInteger(v.spatialId)?v.spatialId:null;entry.spatialAge=Number.isFinite(v.spatialAge)?v.spatialAge:null;entry.visualCount=Array.isArray(v.visualKeyframe?.features)?v.visualKeyframe.features.length:0;
  if(this.detailed){
   // Whitelist sensor arrays, never include camera frames or pairing credentials.
   for(const [name,cap] of [['spatialPoints',900],['sceneCm',1200]]){
    if(Array.isArray(v[name])&&v[name].length<=cap)entry[name]=v[name];
   }
   entry.sceneId=v.sceneId;entry.sceneAge=v.sceneAge;entry.frame=frame;
   if(v.surveyCamera)entry.surveyCamera=v.surveyCamera;
   if(Array.isArray(v.surveyCloud)&&v.surveyCloud.length<=450){entry.surveyCloud=v.surveyCloud;entry.surveyCloudMs=v.surveyCloudMs;}
   if(v.roomMapper===15)entry.roomMapper=15;
  }
  return this.write({kind:'telemetry',sample:entry});
 }
 command(c){return this.write({kind:'command',sample:{l:c.l,r:c.r,mode:c.mode,status:c.status,frontStop:c.frontStop,indicator:c.indicator,front:c.front,back:c.back,tone:c.tone}});}
 event(kind){if(!['connect','disconnect','shutdown'].includes(kind))return false;return this.write({kind});}
 close(){if(!this.closed){this.closed=true;this.stream.end();}}
}
