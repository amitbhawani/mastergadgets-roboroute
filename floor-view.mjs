// Estimate the closest repeatedly visible floor in three strips. This is a
// diagnostic in the camera frame. Only the footprint grid can clear motion.
import {finite,validPose} from './navigation.mjs';
export class FloorView{
 constructor(){this.reset();}
 reset(){this.samples=[];this.last=-1;}
 observe(points,pose,id,at){
  if(!validPose(pose)||!Number.isSafeInteger(id)||id<=this.last||!Number.isFinite(at)||!Array.isArray(points)||points.length>3000)return;
  this.last=id;
  const cos=Math.cos(pose.yaw),sin=Math.sin(pose.yaw),bands=[[],[],[]];
  for(const q of points){
   if(!Array.isArray(q)||q[2]!=='floor'||!finite(q[0])||!finite(q[1]))continue;
   const dx=q[0]-pose.x,dz=q[1]-pose.z,forward=cos*dx+sin*dz,side=-sin*dx+cos*dz;
   if(forward<.03||forward>2||Math.abs(side)>.33)continue;
   bands[side<-.11?0:side>.11?2:1].push(forward);
  }
  // Suppress isolated closest pixels, then use the median across independent frames.
  const values=bands.map(a=>a.length<3?null:a.sort((x,y)=>x-y)[2]);
  this.samples.push({at,values});this.samples=this.samples.slice(-12);
 }
 state(now){
  const recent=this.samples.filter(f=>now>=f.at&&now-f.at<=3000);
  const cm=[0,1,2].map(i=>{
   const vals=recent.map(f=>f.values[i]).filter(v=>v!==null).sort((a,b)=>a-b);
   return vals.length>=3&&vals.length>=recent.length*.6?Math.round(vals[Math.floor(vals.length/2)]*100):null;
  });
  return {frames:recent.length,cm};
 }
}
