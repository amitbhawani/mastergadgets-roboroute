import fs from 'node:fs';
import path from 'node:path';
import {Worker} from 'node:worker_threads';
import {finite,validPose,dist,wrap} from './navigation.mjs';
import {stationaryMatch} from './local-map-frame.mjs';
import {MatchConsensus} from './relocalize.mjs';
import {validKeyframe,validateKeyframes,transformKeyframe,addKeyframe} from './visual-localization.mjs';
export class VisualMap {
 constructor(e){this.e=e;this.reset();}
 reset(){this.worker?.terminate();this.worker=null;this.generation=(this.generation||0)+1;this.frames=[];this.loaded=false;this.readFailed=false;this.lastId=-1;this.lastAt=-Infinity;this.lastSave=-Infinity;this.result={status:'waiting'};this.consensus=new MatchConsensus();this.confirmed=null;}
 cancelRecognition(){
  this.worker?.terminate();this.worker=null;this.generation++;
  this.consensus=new MatchConsensus();this.confirmed=null;this.result={status:'waiting'};
 }
 get file(){return this.e.store?.file?this.e.store.file+'.visual-local-v1':null;}
 load(){if(this.loaded)return;this.loaded=true;const f=this.file;if(!f)return;try{const a=JSON.parse(fs.readFileSync(f,'utf8'));if(a.format===1&&validateKeyframes(a.frames))this.frames=a.frames;else this.readFailed=true;}catch(e){if(e.code!=='ENOENT')this.readFailed=true;}}
 save(){if(!this.file||this.readFailed)return false;try{fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify({format:1,frames:this.frames}),{mode:0o600});fs.renameSync(tmp,this.file);return true;}catch{return false;}}
 observe(v,t){
  const e=this.e,f=e.phone;
  if(!e.localMapReady&&!e.mapReady&&(this.worker||this.confirmed||this.consensus.last))this.cancelRecognition();
  if(!e.markerless||!e.persistentRequested||!f?.usb||f.bumper||!e.localInput||e.mapInvalidated)return;
  this.load();
  const probe=v.visualKeyframe;
  if(!probe||!Number.isSafeInteger(probe.id)||probe.id<=this.lastId||!finite(probe.age,0,800)||!validKeyframe(probe)||dist(probe.pose,e.localInput.pose)>.08||Math.abs(wrap(probe.pose.yaw-e.localInput.pose.yaw))>.12)return;
  this.lastId=probe.id;this.lastAt=t;
  if(e.mapReady&&e.localTransform&&e.tracking){
   // Real measured scene landmarks, stamped in the *same* local AR coordinate
   // system as the current pose; never collect during localization or a jump.
   if(e.poseSpeed>.80||e.angularSpeed>1.1){this.result={status:'learning-motion-too-fast'};return;}
   if(t-this.lastSave<700||this.readFailed)return;
   const k=transformKeyframe(probe,e.localTransform),next=addKeyframe(this.frames,k,e.homeNav.profile?.targets.home);
   if(next!==this.frames){const old=this.frames;this.frames=next;if(!this.save()&&this.file){this.frames=old;this.result={status:'map-write-error'};return;}this.lastSave=t;this.result={status:'learned'};}
   return;
  }
  if(!e.localMapReady||!this.frames.length||this.worker||e.armed)return;
  const w=new Worker(new URL('./visual-worker.mjs',import.meta.url),{workerData:{probe,frames:this.frames}});this.worker=w;w.unref();
  const gen=this.generation,session=e.session;
  const timeout=setTimeout(()=>finish({status:'match-timeout'}),4500);timeout.unref();
  const finish=result=>{
   clearTimeout(timeout);if(this.worker!==w)return;this.worker=null;w.terminate();
   if(gen!==this.generation||session!==e.session||!e.localMapReady||e.armed||!stationaryMatch(probe.pose,e.localInput?.pose))return;
   this.result=this.consensus.observe(result,t,probe.pose,probe.id);
   this.confirmed=this.result.status==='candidate-confirmed'?{local:probe.pose,pose:this.result.pose,at:t,session}:null;
  };
  w.once('message',finish);w.once('error',()=>finish({status:'match-error'}));w.once('exit',()=>finish({status:'match-error'}));
 }
 alignment(t,local){const c=this.confirmed;return c&&this.e.localMapReady&&c.session===this.e.session&&t-c.at<=3500&&stationaryMatch(c.local,local)?c:null;}
 state(t){return {keyframes:this.frames.length,status:this.result.status,source:this.result.source||null,score:this.result.score??null,pose:this.alignment(t,this.e.localInput?.pose)?.pose??null,readFailed:!!this.readFailed};}
}
