import {Worker} from 'node:worker_threads';
import {MatchConsensus,normalizeProbe} from './relocalize.mjs';
import {finite,validPose} from './navigation.mjs';
import {HOME_FRAME} from './route-store.mjs';
// Candidate is isolated from navigation, pose and persistence. No implicit rescue.
export class LocationFinder {
 constructor(e){this.e=e;this.worker=null;this.reset();}
 reset(){if(this.worker){this.worker.terminate();this.worker=null;}this.generation=(this.generation||0)+1;this.consensus=new MatchConsensus();this.saved=null;this.last=-1;this.lastAt=-Infinity;this.checkedAt=-Infinity;this.result={status:'waiting'};this.hasLoaded=false;this.live=false;}
 observe(v,t){
  const e=this.e,f=e.phone;
  const eligible=e.persistentRequested&&!e.persistentFrame&&!e.mapInvalidated&&!e.armed&&e.mode==='idle'&&f?.landmarkState==='landmark-waiting'&&f.usb&&f.board==='RTR_520'&&!f.bumper&&f.rpmFresh&&f.rpm?.every(n=>Math.abs(n)<3);
  if(!eligible){if(this.live||this.worker||this.saved){this.reset();e.mapVersion++;}return;}
  if(!this.hasLoaded){this.hasLoaded=true;this.saved=e.store?.loadPersistent?.(HOME_FRAME,e.session,t)||null;e.mapVersion++;}
  if(!this.saved){this.result={status:'no-saved-map'};return;}
  this.live=v.localizationProbeLive===true;
  if(!this.live){if(this.worker){this.worker.terminate();this.worker=null;}this.consensus=new MatchConsensus();this.result={status:'waiting-for-depth'};return;}
  const p=v.localizationProbe;
  if(!p||!Number.isSafeInteger(p.id)||p.id<=this.last||!finite(p.age,0,1200)||!validPose(p.local)||this.worker||t-this.checkedAt<800)return;
  this.last=p.id;this.lastAt=t;
  if(!normalizeProbe(p.points)){this.result={status:'insufficient-features'};this.consensus=new MatchConsensus();return;}
  this.checkedAt=t;const generation=this.generation,session=e.session,worker=new Worker(new URL('./relocalize-worker.mjs',import.meta.url),{workerData:{entries:this.saved.grid.display(),radius:this.saved.grid.radius,points:p.points}});
  this.worker=worker;worker.unref();
  const timeout=setTimeout(()=>finish({status:'match-timeout'}),4500);timeout.unref();
  const finish=result=>{clearTimeout(timeout);if(this.worker!==worker)return;this.worker=null;worker.terminate();if(this.generation!==generation||e.session!==session||e.armed||e.persistentFrame||!this.live||!e.connected)return;this.result=this.consensus.observe(result,t,p.local,p.id);};
  worker.once('message',finish);worker.once('error',()=>finish({status:'match-error'}));worker.once('exit',()=>finish({status:'match-error'}));
 }
 state(t){if(this.e.persistentFrame||!this.e.connected)return {status:'inactive'};const r=this.result;return {...r,...((r.pose&&(!this.live||t-this.lastAt>5000))?{pose:null,status:'waiting-for-depth'}:{}),historicCells:this.saved?.grid.cells.size||0};}
 map(){return this.saved?.grid.display().map(([i,j,b])=>[i,j,b?1:2])||null;}
}
