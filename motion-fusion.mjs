// Bounded wheel and inertial prediction through short visual gaps.
// Predicted position is explicitly non-authoritative: no clearance, no motor command,
// no map update. Camera (or a multi-frame visual relocalization) anchors the map.
import {finite,validPose,dist,wrap} from './navigation.mjs';
const imuValid=i=>i&&finite(i.age,0,250)&&finite(i.capture,0,Number.MAX_SAFE_INTEGER)&&finite(i.yaw,-1e5,1e5)&&finite(i.rate,-20,20)&&finite(i.accel,0,60)&&finite(i.tilt,0,Math.PI)&&Number.isSafeInteger(i.epoch);
export class MotionFusion {
 constructor(){this.reset();}
 reset(){this.anchor=null;this.estimate=null;this.previous=null;this.imu=null;this.status='waiting';this.uncertainty=null;this.disagreement=null;this.imuSign=null;this.signVotes=[];this.wheelSign=null;this.wheelVotes=[];}
 observe(v,t,pose,scale){
  const i=imuValid(v.imu)?v.imu:null,r=Array.isArray(v.rpm)&&v.rpm.length===2&&v.rpm.every(n=>finite(n,-10000,10000))&&finite(v.rpmAge,0,700)&&finite(v.rpmCaptureMs,0,Number.MAX_SAFE_INTEGER)?v.rpm:null;
  this.imu=i;const p=validPose(pose)?pose:null;
  if(p){
   if(i&&this.anchor?.imu&&i.epoch===this.anchor.imu.epoch){
    const dy=wrap(p.yaw-this.anchor.pose.yaw),di=i.yaw-this.anchor.imu.yaw;
    if(Math.abs(di)>.025&&Math.abs(di)<.6&&Math.abs(dy)>.025&&Math.abs(Math.abs(dy)-Math.abs(di))<.12){this.signVotes.push(Math.sign(dy*di));this.signVotes=this.signVotes.slice(-12);const votes=this.signVotes.reduce((a,b)=>a+b,0);if(Math.abs(votes)>=5)this.imuSign=Math.sign(votes);}
   }
   if(r&&this.anchor&&this.previous&&v.rpmCaptureMs>this.previous.at){
    const along=(p.x-this.anchor.pose.x)*Math.cos(this.anchor.pose.yaw)+(p.z-this.anchor.pose.z)*Math.sin(this.anchor.pose.yaw),sum=r[0]+r[1];
    if(Math.abs(along)>.012&&Math.abs(wrap(p.yaw-this.anchor.pose.yaw))<.06&&r[0]*r[1]>0&&Math.abs(sum)>20){this.wheelVotes.push(Math.sign(along*sum));this.wheelVotes=this.wheelVotes.slice(-12);const votes=this.wheelVotes.reduce((a,b)=>a+b,0);if(Math.abs(votes)>=5)this.wheelSign=Math.sign(votes);}
   }
   this.disagreement=this.estimate?{meters:dist(p,this.estimate),radians:Math.abs(wrap(p.yaw-this.estimate.yaw))}:null;
   this.anchor={pose:{...p},t,imu:i};this.estimate={...p};this.previous=r?{r,at:v.rpmCaptureMs}:null;this.uncertainty=.04;this.status='camera-anchored';return;
  }
  // Without measured wheel scale and learned gyro direction, refuse to guess motion.
  if(!this.anchor?.imu||!i||i.epoch!==this.anchor.imu.epoch||!this.imuSign||!this.wheelSign||!finite(scale,.001,2)||!r||!this.previous||t-this.anchor.t>2000||i.accel>4||i.tilt>.25){
   this.estimate=null;this.status='unlocalized';this.uncertainty=null;return;
  }
  if(!this.estimate)return;
  const dt=(v.rpmCaptureMs-this.previous.at)/1000;
  if(dt<0||dt>.65){this.estimate=null;this.status='unlocalized';this.uncertainty=null;return;}
  const yaw=wrap(this.anchor.pose.yaw+this.imuSign*(i.yaw-this.anchor.imu.yaw));
  if(dt>0){
   const metres=this.wheelSign*scale*(this.previous.r[0]+this.previous.r[1]+r[0]+r[1])/240*dt;
   const mid=wrap(this.estimate.yaw+wrap(yaw-this.estimate.yaw)/2);
   if(Math.abs(metres)>.30){this.estimate=null;this.status='unlocalized';this.uncertainty=null;return;}
   this.estimate={x:this.estimate.x+metres*Math.cos(mid),z:this.estimate.z+metres*Math.sin(mid),yaw};
   this.previous={r,at:v.rpmCaptureMs};
  }else this.estimate.yaw=yaw;
  this.status='estimated-only';this.uncertainty=.04+(t-this.anchor.t)/1000*.12;
 }
 state(){return {status:this.status,estimatedPose:this.status==='estimated-only'?this.estimate:null,uncertainty:this.uncertainty,imuFresh:!!this.imu,gyroCalibrated:!!this.imuSign,rate:this.imu?.rate??null,tilt:this.imu?.tilt??null,accel:this.imu?.accel??null,disagreement:this.disagreement};}
}
