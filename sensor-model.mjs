// Deterministic software-only forward camera + front sonar model.
// A conservative approximation for regression, not a model of OnePlus optics.
import {CELL,dist,wrap} from './navigation.mjs';
export class SensorWorld {
 constructor({walls=[],bounds={minX:-2,maxX:5,minZ:-2,maxZ:2},cameraHalfAngle=Math.PI/5,cameraRange=3.5,nearFloor=.40,sonarHalfAngle=Math.PI/12,sonarRange=3}={}){
  Object.assign(this,{walls:[...walls],bounds,cameraHalfAngle,cameraRange,nearFloor,sonarHalfAngle,sonarRange});
 }
 occupied(x,z){const b=this.bounds;if(x<=b.minX||x>=b.maxX||z<=b.minZ||z>=b.maxZ)return true;return this.walls.some(w=>x>=w.x0&&x<=w.x1&&z>=w.z0&&z<=w.z1);}
 distanceToObstacle(p,angle,max){for(let d=.05;d<=max;d+=.025){if(this.occupied(p.x+d*Math.cos(angle),p.z+d*Math.sin(angle)))return d;}return max;}
 depth(p,{dropEvery=0,frame=0,max=2000}={}){
  const bins=new Map(),round=n=>Math.round(n*1000)/1000;
  let i=0;
  for(let a=-this.cameraHalfAngle;a<=this.cameraHalfAngle+.0001;a+=Math.PI/90){
   const yaw=p.yaw+a,hit=this.distanceToObstacle(p,yaw,this.cameraRange);
   for(let d=this.nearFloor;d<hit-.13&&d<this.cameraRange;d+=.10){
    const x=round(p.x+d*Math.cos(yaw)),z=round(p.z+d*Math.sin(yaw));if(dropEvery&&(i++ +frame)%dropEvery===0)continue;
    if(this.occupied(x,z))continue;
    const key=Math.floor(x/CELL)+','+Math.floor(z/CELL);if(!bins.has(key))bins.set(key,[x,z,'floor']);
   }
   if(hit<this.cameraRange){const x=round(p.x+hit*Math.cos(yaw)),z=round(p.z+hit*Math.sin(yaw)),key=Math.floor(x/CELL)+','+Math.floor(z/CELL);if(!dropEvery||(i++ +frame)%dropEvery!==0)bins.set(key,[x,z,'obstacle']);}
  }
  return [...bins.values()].slice(0,max);
 }
 sonar(p){
  let nearest=this.sonarRange;for(let a=-this.sonarHalfAngle;a<=this.sonarHalfAngle+.0001;a+=Math.PI/90)nearest=Math.min(nearest,this.distanceToObstacle(p,p.yaw+a,this.sonarRange));return Math.round(nearest*100);
 }
 collides(p,radius){
  for(let i=-radius;i<=radius;i+=.025)for(let j=-radius;j<=radius;j+=.025)if(i*i+j*j<=radius*radius&&this.occupied(p.x+i,p.z+j))return true;return false;
 }
}
export function cameraEvidenceStats(p,points){
 const front=points.filter(q=>q[2]==='floor'&&Math.abs(wrap(Math.atan2(q[1]-p.z,q[0]-p.x)-p.yaw))<Math.PI/2);
 return {floor:front.length,nearestFloor:front.length?Math.min(...front.map(q=>dist(p,{x:q[0],z:q[1]}))):null,obstacles:points.filter(q=>q[2]==='obstacle').length};
}
