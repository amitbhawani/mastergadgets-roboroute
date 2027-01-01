// Encoder-to-ground calibration is learned only from supervised, straight,
// tracked movement. RTR-520 firmware RPM is not assumed to be wheel-shaft RPM.
// Never substitute these diagnostics for a valid, freshly anchored camera pose.
import {dist,wrap,finite} from './navigation.mjs';
export class WheelCalibration {
 constructor(samples=[]){this.samples=Array.isArray(samples)?samples.filter(n=>finite(n,.001,2)).slice(-15):[];this.segment=null;this.previous=null;}
 reset(){this.segment=null;this.previous=null;}
 observe(p,poseMs,rpm,rpmMs,cmd,enabled){
  if(!enabled||!Array.isArray(rpm)||rpm.length!==2||!finite(poseMs,0,Number.MAX_SAFE_INTEGER)||!finite(rpmMs,0,Number.MAX_SAFE_INTEGER)||Math.abs(poseMs-rpmMs)>300||!rpm.every(n=>finite(Math.abs(n),2,10000))||rpm[0]*rpm[1]<=0||cmd.l*cmd.r<=0||Math.abs(cmd.l-cmd.r)>.08||Math.min(Math.abs(cmd.l),Math.abs(cmd.r))<.25||Math.abs(rpm[0]-rpm[1])>Math.max(Math.abs(rpm[0]),Math.abs(rpm[1]))*.25){this.reset();return;}
  const sample={p:{...p},t:poseMs,rpm:(Math.abs(rpm[0])+Math.abs(rpm[1]))/2,sign:Math.sign(cmd.l)},prev=this.previous;
  if(prev&&poseMs===prev.t)return;
  if(!prev||poseMs-prev.t>600||poseMs<prev.t||prev.sign!==sample.sign||Math.abs(wrap(p.yaw-prev.p.yaw))>.12||dist(p,prev.p)>.45){
   this.segment={p:{...p},t:poseMs,revs:0};this.previous=sample;return;
  }
  const s=this.segment,dt=(poseMs-prev.t)/1000;this.previous=sample;
  if(!s||Math.abs(wrap(p.yaw-s.p.yaw))>.15){this.reset();return;}
  s.revs+=(prev.rpm+sample.rpm)/120*dt;
  const meters=dist(p,s.p);
  // Disallow lateral slip / phone movement and require meaningful translation.
  const along=(p.x-s.p.x)*Math.cos(s.p.yaw)+(p.z-s.p.z)*Math.sin(s.p.yaw);
  if(meters>.12&&(Math.abs(along)<meters*.9||Math.sign(along)!==sample.sign)){this.reset();return;}
  if(meters>=.30&&poseMs-s.t>=700&&s.revs>0){
   const factor=meters/s.revs;if(finite(factor,.001,2)){this.samples.push(factor);this.samples=this.samples.slice(-15);}
   this.segment={p:{...p},t:poseMs,revs:0};
  }else if(poseMs-s.t>5000)this.reset();
 }
 summary(rpm){
  const n=this.samples.length,sorted=[...this.samples].sort((a,b)=>a-b),m=sorted[Math.floor(n/2)]??null;
  const consistent=m!==null?sorted.filter(v=>Math.abs(v-m)<=m*.20).length:0;
  const factor=n>=3&&consistent>=Math.max(3,Math.ceil(n*.75))?m:null;
  return {samples:n,metersPerReportedRevolution:factor,estimatedSpeed:factor&&rpm?factor*Math.abs(rpm[0]+rpm[1])/120:null};
 }
}
