// Opt-in bounded local diagnostics, never uploaded or exposed over HTTP.
// Raw points and map pose can describe a home: retain only in owner-only file.
import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
const SAFE_KEYS=['seq','session','enabled','usb','board','parts','bumper','sonar','sonarAge','sonarSample','voltage','voltageAge','low','rpm','rpmAge','rpmCaptureMs','tracking','pose','poseAge','poseCaptureMs','depthSupported','depthState','depthAge','depthId','points','phoneBattery','persistentRequested','mapFrame','landmarkState','floorSource','trackingState','mapNavigationSupported','anchoredPoseSupported','localizationProbe','localizationProbeLive','imu'];
export class SensorTrace {
 constructor(file,{maxBytes=20_000_000,detailed=false,clock=()=>performance.now()}={}){
  Object.assign(this,{file,maxBytes,detailed,clock,bytes:0,start:clock(),closed:false,failed:false});
  this.stream=fs.createWriteStream(file,{flags:'wx',mode:0o600,highWaterMark:512_000});
  this.stream.on('error',()=>{this.failed=true;this.closed=true;});
  this.write({kind:'meta',format:1,private:true});
 }
 write(row){if(this.closed||this.failed)return false;const line=JSON.stringify({ms:Math.max(0,Math.round(this.clock()-this.start)),...row})+'\n';const count=Buffer.byteLength(line);
  if(this.bytes+count>this.maxBytes||this.stream.writableLength+count>512_000){this.close();return false;}
  this.bytes+=count;this.stream.write(line);return true;
 }
 sample(v,frame=null){if(v?.type!=='telemetry')return false;const entry=Object.fromEntries(SAFE_KEYS.filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]));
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
 command(c){return this.write({kind:'command',sample:{l:c.l,r:c.r,mode:c.mode,status:c.status}});}
 event(kind){if(!['connect','disconnect','shutdown'].includes(kind))return false;return this.write({kind});}
 close(){if(!this.closed){this.closed=true;this.stream.end();}}
}
