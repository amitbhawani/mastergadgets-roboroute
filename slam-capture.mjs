// Private time-indexed observations, independent of the Home recognition cache.
// Frames at revisits must survive even if Home already has a similar keyframe.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {finite,validPose,dist,wrap} from './navigation.mjs';
import {project} from './local-map-frame.mjs';
import {validKeyframe,transformKeyframe} from './visual-localization.mjs';

export function snapshot(book){
 const dest=path.join(path.dirname(book.dir),'room-scans-before-slam-v1');
 if(!book.names.length||fs.existsSync(dest))return;
 const tmp=fs.mkdtempSync(dest+'.tmp-'),hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 function copy(src,out){
  for(const entry of fs.readdirSync(src,{withFileTypes:true})){
   const f=path.join(src,entry.name),g=path.join(out,entry.name);
   if(entry.isDirectory()){fs.mkdirSync(g,{mode:0o700});copy(f,g);}
   else if(entry.isFile()){fs.copyFileSync(f,g,fs.constants.COPYFILE_EXCL);if(hash(g)!==hash(f))throw Error('Scan backup mismatch');}
   else throw Error('Unexpected special file in private survey');
  }
 }
 copy(book.dir,tmp);fs.renameSync(tmp,dest);
}
export class SlamCapture {
 constructor(){this.failed=false;}
 close(){this.output?.end();this.output=null;}
 observe(e,v){
  const layer=e.layer,p=e.pose,T=e.localTransform;
  if(this.failed||!layer?.file||layer.cut||layer.limit||layer.error||!e.tracking||!e.mapReady||e.mapInvalidated||
   !v.tracking||!validPose(T)||!validPose(p)||!e.phone?.usb||e.phone.bumper||!finite(v.poseAge,0,350)||!Number.isSafeInteger(v.poseCaptureMs))return;
  const seg=layer.tracks.length-1,idx=layer.tracks[seg]?.length-1,anchor=layer.point(seg,idx);
  if(!anchor||dist(anchor,p)>.05||Math.abs(wrap(anchor.yaw-p.yaw))>.18)return;
  const file=layer.file+'.slam.jsonl';
  if(this.file!==file||this.session!==v.session||!this.output){
   this.close();this.file=file;this.session=v.session;this.count=-1;this.lastFeature=null;this.lastDepth=null;this.lastSonar=null;this.visual=this.echo=this.cloud=this.depth=-1;
   this.output=fs.createWriteStream(file,{flags:'a',mode:0o600});
   this.output.on('error',()=>{this.failed=true;});this.output.write('\n');
  }
  const row={seg,idx,anchor,ms:v.poseCaptureMs};
  const moved=q=>!q||q.seg!==seg||dist(q.pose,p)>.045||Math.abs(wrap(q.pose.yaw-p.yaw))>.09;
  const sample={pose:{...p},seg};
  let record=this.count!==layer.count;
  const f=v.visualKeyframe;
  if(validKeyframe(f)&&Number.isSafeInteger(f.id)&&f.id>this.visual&&finite(f.age,0,500)&&Math.abs(v.poseAge-f.age)<220){
   const k=transformKeyframe(f,T);
   if(moved(this.lastFeature)&&validKeyframe(k)&&dist(k.pose,p)<.26&&Math.abs(wrap(k.pose.yaw-p.yaw))<.42){
    this.lastFeature=sample;row.frame=k;row.time=v.poseCaptureMs+v.poseAge-f.age;this.visual=f.id;record=true;
   }
  }
  if((moved(this.lastSonar)||Math.abs(this.distance-v.sonar)>8)&&Number.isSafeInteger(v.sonarSample)&&this.echo!==v.sonarSample&&finite(v.sonar,10,280)&&finite(v.sonarAge,0,180)&&Math.abs(v.sonarAge-v.poseAge)<130&&Math.abs(e.angularSpeed)<.55){
   this.lastSonar=sample;this.distance=v.sonar;row.hit=[p.x+Math.cos(p.yaw)*v.sonar/100,p.z+Math.sin(p.yaw)*v.sonar/100];this.echo=v.sonarSample;record=true;
  }
  if(moved(this.lastDepth)&&Number.isSafeInteger(v.spatialId)&&v.spatialId>this.depth&&finite(v.spatialAge,0,350)&&Math.abs(v.spatialAge-v.poseAge)<200&&Array.isArray(v.spatialPoints)&&v.spatialPoints.length<=900){
   this.lastDepth=sample;row.points=[];
   for(const q of v.spatialPoints){
    if(!Array.isArray(q)||q.length!==3||!q.every(Number.isFinite)||!finite(q[1],.11,2.6))continue;
    const w=project({x:q[0],z:q[2]},T);
    if(dist(p,w)<5.5)row.points.push([w.x,q[1],w.z]);
   }
   this.depth=v.spatialId;record=true;
  }
  if(!record)return;
  this.count=layer.count;
  const imu=e.fusion?.imu;
  if(imu&&e.fusion.imuSign&&imu.tilt<.25&&imu.accel<4&&Math.abs(imu.age-v.poseAge)<100)
   row.gyro=[imu.epoch,e.fusion.imuSign,imu.yaw];
  const scale=e.wheelCalibration?.summary(e.phone.rpm)?.metersPerReportedRevolution;
  if(e.fusion?.wheelSign&&finite(scale,.001,2)&&finite(v.rpmAge,0,260)&&Math.abs(v.rpmAge-v.poseAge)<130&&Array.isArray(v.rpm)&&v.rpm.length===2&&v.rpm.every(n=>finite(n,-10000,10000)))
   row.speed=(v.rpm[0]+v.rpm[1])*scale*e.fusion.wheelSign/120;
  if(this.output.writableLength>2**20){this.failed=true;this.close();return;}
  this.output.write(JSON.stringify(row)+'\n');
 }
}
