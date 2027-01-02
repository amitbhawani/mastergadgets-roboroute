import {Worker} from 'node:worker_threads';
import {MatchConsensus,normalizeProbe} from './relocalize.mjs';
import {finite,validPose} from './navigation.mjs';
import {HOME_FRAME} from './route-store.mjs';
import {mapStats} from './map-first.mjs';
import {LOCAL_FRAME,stationaryMatch} from './local-map-frame.mjs';
// Candidate is isolated from navigation, pose and persistence. No implicit rescue.
export class LocationFinder {
 constructor(e){this.e=e;this.worker=null;this.reset();}
 reset(){if(this.worker){this.worker.terminate();this.worker=null;}this.generation=(this.generation||0)+1;this.consensus=new MatchConsensus();this.saved=null;this.savedProfile=null;this.savedStats=null;this.depthProbe=null;this.depthId=-1;this.source=null;this.last=-1;this.lastAt=-Infinity;this.checkedAt=-Infinity;this.result={status:'waiting'};this.hasLoaded=false;this.live=false;this.confirmed=null;}
 observe(v,t){
  const e=this.e,f=e.phone;
  const eligible=e.persistentRequested&&!e.persistentFrame&&!e.mapInvalidated&&!e.armed&&e.mode==='idle'&&['landmark-waiting','local-tracking'].includes(f?.landmarkState)&&f.usb&&f.board==='RTR_520'&&!f.bumper&&f.rpmFresh&&f.rpm?.every(n=>Math.abs(n)<3);
  if(!eligible){if(this.live||this.worker||this.saved){this.reset();e.mapVersion++;}return;}
  if(!this.hasLoaded){this.hasLoaded=true;const frame=e.markerless?LOCAL_FRAME:HOME_FRAME;this.saved=e.store?.loadPersistent?.(frame,e.session,t)||null;this.savedProfile=e.store?.loadHomeNavigation?.(frame)||null;this.savedStats=this.saved&&this.savedProfile?mapStats(this.saved.grid,this.savedProfile):null;e.mapVersion++;}
  if(!this.saved){this.result={status:e.store?.hasPersistent?.(e.markerless?LOCAL_FRAME:HOME_FRAME)?'map-read-error':'no-saved-map'};return;}
  // The phone's regular depth stream is also genuine measured evidence.
  // Use it when the separate stationary probe is unavailable; never reuse
  // a duplicate/reprojected frame, or combine two IDs from the same frame.
  if(e.markerless&&e.localMapReady&&v.depthState==='ready'&&Number.isSafeInteger(v.depthId)&&v.depthId>this.depthId&&finite(v.depthAge,0,850)&&finite(v.poseAge,0,700)&&Math.abs(v.depthAge-v.poseAge)<=250&&Array.isArray(v.points)&&v.points.length<=3000&&validPose(v.pose)){
   this.depthId=v.depthId;
   const local={...v.pose},cos=Math.cos(local.yaw),sin=Math.sin(local.yaw),pts=[];
   for(const q of v.points){
    if(!Array.isArray(q)||q.length!==3||!finite(q[0])||!finite(q[1])||!['floor','obstacle'].includes(q[2]))continue;
    const dx=q[0]-local.x,dz=q[1]-local.z,x=cos*dx+sin*dz,z=-sin*dx+cos*dz;
    if(x>=.12&&Math.hypot(x,z)<=4)pts.push([x,z,q[2]]);
   }
   this.depthProbe=normalizeProbe(pts)?{id:v.depthId,local,points:pts,at:t-v.depthAge}:null;
  }
  if(this.depthProbe&&(!e.localInput||t-this.depthProbe.at>1200||!stationaryMatch(this.depthProbe.local,e.localInput.pose)))this.depthProbe=null;
  const regular=this.depthProbe,source=v.localizationProbeLive===true?'probe':regular?'depth':null;
  if(source&&source!==this.source){
   if(this.worker){this.worker.terminate();this.worker=null;}
   this.consensus=new MatchConsensus();this.confirmed=null;this.last=-1;this.checkedAt=-Infinity;this.source=source;
  }
  this.live=!!source;
  if(!this.live){if(this.worker){this.worker.terminate();this.worker=null;}this.consensus=new MatchConsensus();this.confirmed=null;this.result={status:'waiting-for-depth'};return;}
  const p=source==='probe'?v.localizationProbe:regular?{...regular,age:t-regular.at}:null;
  if(!p||!Number.isSafeInteger(p.id)||p.id<=this.last||!finite(p.age,0,1200)||!validPose(p.local)||this.worker||t-this.checkedAt<800)return;
  this.last=p.id;this.lastAt=t;
  if(!normalizeProbe(p.points)){this.result={status:'insufficient-features'};this.consensus=new MatchConsensus();this.confirmed=null;return;}
  this.checkedAt=t;const generation=this.generation,session=e.session,worker=new Worker(new URL('./relocalize-worker.mjs',import.meta.url),{workerData:{entries:this.saved.grid.display(),radius:this.saved.grid.radius,points:p.points}});
  this.worker=worker;worker.unref();
  const timeout=setTimeout(()=>finish({status:'match-timeout'}),4500);timeout.unref();
  const finish=result=>{clearTimeout(timeout);if(this.worker!==worker)return;this.worker=null;worker.terminate();if(this.generation!==generation||e.session!==session||e.armed||e.persistentFrame||!this.live||!e.connected)return;this.result=this.consensus.observe(result,t,p.local,p.id);this.confirmed=this.result.status==='candidate-confirmed'?{local:p.local,pose:this.result.pose,at:t,session}:null;};
  worker.once('message',finish);worker.once('error',()=>finish({status:'match-error'}));worker.once('exit',()=>finish({status:'match-error'}));
 }
 confirmedAlignment(t,local){const c=this.confirmed;return c&&this.live&&c.session===this.e.session&&t-c.at<=4000&&t-this.lastAt<=4000&&stationaryMatch(c.local,local)&&this.result.status==='candidate-confirmed'?c:null;}
 state(t){if(this.e.persistentFrame||!this.e.connected)return {status:'inactive'};const r=this.result;return {...r,...((r.pose&&(!this.live||t-this.lastAt>5000))?{pose:null,status:'waiting-for-depth'}:{}),historicCells:this.saved?.grid.cells.size||0,hasSavedMap:!!this.saved,savedProfile:this.savedProfile,savedStats:this.savedStats};}
 map(){return this.saved?.grid.display().map(([i,j,b])=>[i,j,b?1:2])||null;}
}
