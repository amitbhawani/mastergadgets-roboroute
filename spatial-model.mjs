// Persistent measured 3-D voxels, separate from the navigation occupancy map.
// Never invent a wall/floor surface or treat a sparse point cloud as clear space.
import fs from 'node:fs';
import path from 'node:path';
import {finite,dist} from './navigation.mjs';
import {project} from './local-map-frame.mjs';
const CELL=.12,MAX=30000;
const valid=q=>Array.isArray(q)&&q.length===3&&finite(q[0],-100,100)&&finite(q[1],-.3,3.5)&&finite(q[2],-100,100);
export class SpatialModel {
 constructor(e){this.e=e;this.reset();}
 reset(){this.voxels=new Map();this.loaded=false;this.readFailed=false;this.lastId=-1;this.received=0;this.accepted=0;this.rejected=0;this.status='waiting for measured depth';this.lastAcceptedAt=null;this.lastSave=-Infinity;this.revision=0;this.dirty=false;}
 get file(){return this.e.store?.file?this.e.store.file+'.spatial-local-v1':null;}
 load(){if(this.loaded)return;this.loaded=true;if(!this.file)return;try{const a=JSON.parse(fs.readFileSync(this.file,'utf8'));if(a.format!==1||!Array.isArray(a.points)||a.points.length>MAX||!a.points.every(valid)){this.readFailed=true;return;}for(const q of a.points)this.add(q);this.dirty=false;}catch(e){if(e.code!=='ENOENT')this.readFailed=true;}}
 add(q){const key=q.map(x=>Math.floor(x/CELL)).join(',');if(this.voxels.has(key)||this.voxels.size>=MAX)return;this.voxels.set(key,q.map(x=>Math.round(x*1000)/1000));this.dirty=true;this.revision++;}
 observe(v,t){const e=this.e;if(!e.markerless||!e.persistentRequested)return;this.load();
  const p=v.spatialPoints, fresh=Number.isSafeInteger(v.spatialId)&&v.spatialId>this.lastId;
  if(fresh){this.lastId=v.spatialId;this.received++;}
  const reject=reason=>{this.status=reason;if(fresh)this.rejected++;};
  if(this.readFailed)return reject('saved 3D data unreadable');
  if(!e.tracking)return reject('tracking paused');
  if(!e.mapReady||!e.localTransform||e.mapInvalidated)return reject('waiting for localization');
  if(!fresh){if(this.lastAcceptedAt===null||t-this.lastAcceptedAt>2500)this.status='waiting for measured depth';return;}
  if(!finite(v.spatialAge,0,800)||!finite(v.poseAge,0,700)||Math.abs(v.spatialAge-v.poseAge)>250)return reject('depth timing mismatch');
  if(!Array.isArray(p)||p.length>900)return reject('invalid depth sample');
  const measured=p.filter(valid);if(measured.length<12)return reject('too few valid depth points');
  let count=0;
  for(const q of measured){const w=project({x:q[0],z:q[2]},e.localTransform);if(e.homeNav.profile&&dist(w,e.homeNav.profile.origin)>e.homeNav.profile.radius+1)continue;const world=[w.x,q[1],w.z];if(valid(world)){this.add(world);count++;}}
  if(!count)return reject('outside map boundary');
  this.accepted++;this.lastAcceptedAt=t;this.status='measured depth received';
  if(t-this.lastSave>2500)this.flush(t);
 }
 flush(t){if(!this.file||!this.dirty||this.readFailed)return;try{fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify({format:1,points:[...this.voxels.values()]}),{mode:0o600});fs.renameSync(tmp,this.file);this.dirty=false;this.lastSave=t;}catch{this.lastSave=t;this.status='3D storage error';}}
 state(){return {count:this.voxels.size,revision:this.revision,readFailed:this.readFailed,status:this.status,received:this.received,accepted:this.accepted,rejected:this.rejected};}
 points(){return [...this.voxels.values()];}
}
