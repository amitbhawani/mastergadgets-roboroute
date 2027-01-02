import {Worker} from 'node:worker_threads';
import {MatchConsensus,normalizeProbe} from './relocalize.mjs';
import {finite,validPose} from './navigation.mjs';
import {HOME_FRAME} from './route-store.mjs';
import {LOCAL_FRAME,stationaryMatch} from './local-map-frame.mjs';
// Candidate is isolated from navigation, pose and persistence. No implicit rescue.
export class LocationFinder {
 constructor(e){this.e=e;this.worker=null;this.reset();}
 reset(){if(this.worker){this.worker.terminate();this.worker=null;}this.generation=(this.generation||0)+1;this.consensus=new MatchConsensus();this.saved=null;this.last=-1;this.lastAt=-Infinity;this.checkedAt=-Infinity;this.result={status:'waiting'};this.hasLoaded=false;this.live=false;this.confirmed=null;}
 observe(v,t){
  const e=this.e,f=e.phone;
  const eligible=e.persistentRequested&&!e.persistentFrame&&!e.mapInvalidated&&!e.armed&&e.mode==='idle'&&['landmark-waiting','local-tracking'].includes(f?.landmarkState)&&f.usb&&f.board==='RTR_520'&&!f.bumper&&f.rpmFresh&&f.rpm?.every(n=>Math.abs(n)<3);
  if(!eligible){if(this.live||this.worker||this.saved){this.reset();e.mapVersion++;}return;}
  if(!this.hasLoaded){this.hasLoaded=true;this.saved=e.store?.loadPersistent?.(e.markerless?LOCAL_FRAME:HOME_FRAME,e.session,t)||null;e.mapVersion++;}
  if(!this.saved){this.result={status:e.store?.hasPersistent?.(e.markerless?LOCAL_FRAME:HOME_FRAME)?'map-read-error':'no-saved-map'};return;}
  this.live=v.localizationProbeLive===true;
  if(!this.live){if(this.worker){this.worker.terminate();this.worker=null;}this.consensus=new MatchConsensus();this.confirmed=null;this.result={status:'waiting-for-depth'};return;}
  const p=v.localizationProbe;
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
 state(t){if(this.e.persistentFrame||!this.e.connected)return {status:'inactive'};const r=this.result;return {...r,...((r.pose&&(!this.live||t-this.lastAt>5000))?{pose:null,status:'waiting-for-depth'}:{}),historicCells:this.saved?.grid.cells.size||0};}
 map(){return this.saved?.grid.display().map(([i,j,b])=>[i,j,b?1:2])||null;}
}
