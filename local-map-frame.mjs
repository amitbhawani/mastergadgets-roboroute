// A planar rigid transform maps *one ARCore session* into the saved Home map.
// No heading or position is fabricated from GPS or a click on a map.
import {validPose,finite,wrap,dist} from './navigation.mjs';
export const LOCAL_FRAME='mg-home-local-v1';
export function alignment(local,global){
 if(!validPose(local)||!validPose(global))throw Error('Invalid map alignment');
 const yaw=wrap(global.yaw-local.yaw),c=Math.cos(yaw),s=Math.sin(yaw);
 return {x:global.x-c*local.x+s*local.z,z:global.z-s*local.x-c*local.z,yaw};
}
export function project(p,a){
 const c=Math.cos(a.yaw),s=Math.sin(a.yaw);
 return {x:a.x+c*p.x-s*p.z,z:a.z+s*p.x+c*p.z,yaw:wrap((p.yaw||0)+a.yaw)};
}
export function projectDepth(points,a){
 return points.filter(p=>Array.isArray(p)&&p.length===3&&finite(p[0])&&finite(p[1])&&['floor','obstacle'].includes(p[2])).map(p=>{const q=project({x:p[0],z:p[1]},a);return [q.x,q.z,p[2]];});
}
export function stationaryMatch(a,b){return validPose(a)&&validPose(b)&&dist(a,b)<=.045&&Math.abs(wrap(a.yaw-b.yaw))<=.06;}
