import test from 'node:test';
import assert from 'node:assert/strict';
import {RobotEngine} from '../engine.mjs';
import {RouteStore} from '../route-store.mjs';
import {LOCAL_FRAME} from '../local-map-frame.mjs';
import {SensorWorld} from '../sensor-model.mjs';
import {dist,wrap} from '../navigation.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const id='1'.repeat(32),checks={supervised:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true};
const home={x:0,z:0,yaw:0};
const floor=Array.from({length:31*31},(_,i)=>[(i%31-15.5)*.15,(Math.floor(i/31)-10.5)*.15,'floor']);
import {RoomBook,SurveyLayer} from '../room-book.mjs';
function setup(t,mode='none'){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-lap-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const store=new RouteStore(path.join(dir,'routes'));let now=0,seq=0,cmd={l:0,r:0};
 const e=new RobotEngine({now:()=>now,store,book:Object.assign(new RoomBook(dir),{mapper:true}),send:c=>cmd=c}),w=new SensorWorld();e.newPhone();
 function report(p=home,extra={}){
  now+=100;if(e.owner===id)e.heartbeat(id);
  const points=mode==='none'?null:mode==='camera'?w.depth(p):floor;
  e.report({session:'c'.repeat(32),seq:++seq,roomMapper:15,surveyCamera:{...p,ms:now,age:0},surveyCloudMs:now,surveyCloud:[[60,90,110,90],[80,80,100,70]],usb:true,enabled:true,board:'RTR_520',parts:['s','v','b','wf','wb'],rpmAge:0,rpmCaptureMs:now,rpm:[cmd.l*50,cmd.r*50],sonar:235,sonarAge:0,sonarSample:seq,voltage:12,voltageAge:0,tracking:true,pose:p,poseAge:0,poseCaptureMs:now,markerlessSupported:true,persistentRequested:true,anchoredPoseSupported:true,mapFrame:LOCAL_FRAME,landmarkState:'local-tracking',mapNavigationSupported:true,depthSupported:true,depthState:points?'ready':'waiting-fresh-depth',depthAge:0,depthId:seq,points,directManualSupported:true,rcPower80Supported:true,...extra});e.tick();
 }
 for(let i=0;i<10;i++)report();

 return {e,dir,report}
}
import {recoverRoom} from '../recover-room.mjs';
test('survey without floor, preview and Home survive restart with no arming',t=>{
 const {e,dir,report}=setup(t);
 e.startDrive(id,checks,'rc');
 for(let i=0;i<=40;i++)report({...home,x:i*.05});
 e.finishManual(id);
 assert.ok(e.atlas.fromCloud>0);assert.ok(e.atlas.cells.size>20);assert.ok(!e.depthFresh);
 assert.equal(e.homeNav.profile.targets.home,null);
 e.previewTrail(id,e.book.active,[0,1],[0,28]);e.saveScanPin(id,e.book.active,0,0);
 const book=Object.assign(new RoomBook(dir),{mapper:true});
 const e2=new RobotEngine({store:book.store(),book});
 assert.equal(e2.atlas.plan.length,28);assert.equal(e2.armed,false);
 assert.equal(e2.atlas.cells.size,e.atlas.cells.size);
 assert.ok(book.store().loadHomeNavigation(LOCAL_FRAME).targets.home);
});
test('overlapping laps extend the same scan, anchor gap stays separate',t=>{
 const {e,report}=setup(t);e.startDrive(id,checks,'rc');const room=e.book.active;
 for(let i=0;i<=800;i++){
  const a=i*Math.PI/80;
  report({x:.76*Math.sin(a),z:.76*(1-Math.cos(a)),yaw:wrap(a)},i===418?{tracking:false,landmarkState:'local-waiting',trackingState:'anchor-paused'}:{});
 }
 assert.ok(e.atlas.bridge.length);assert.ok(e.layer.metres>22);assert.equal(e.book.active,room);
 e.finishManual(id);assert.ok(e.layer.tracks.length>=2);
 assert.throws(()=>e.previewTrail(id,room,[0,0],[1,0]),/gap/);
 assert.equal(e.atlas.plan,null);
});
test('explicit drive from an unknown session keeps the previous scan intact',t=>{
 const {e,report}=setup(t);e.startDrive(id,checks,'rc');
 for(let i=0;i<=21;i++)report({...home,x:.05*i});e.finishManual(id);
 const name=e.book.active;const metres=e.layer.metres;
 e.newPhone();for(let i=0;i<15;i++)report(home,{session:'a'.repeat(32)});
 e.startDrive(id,checks,'rc');assert.notEqual(e.book.active,name);
 assert.equal(new SurveyLayer(e.book.store(name).file).metres,metres);
});
test('local log recovery is non-destructive, single-session and idempotent',t=>{
 const {e,dir}=setup(t);
 const file=path.join(dir,'private-sensor-trace-1234567890123.jsonl');
 const lines=Array.from({length:31},(_,i)=>JSON.stringify({kind:'telemetry',ms:i*100,sample:{board:'RTR_520',session:'a'.repeat(32),tracking:true,pose:{...home,x:i*.05},poseAge:1,poseCaptureMs:i*100,mapFrame:LOCAL_FRAME,landmarkState:'local-tracking',usb:true}})).join('\n')+'\npartial';
 fs.writeFileSync(file,lines);recoverRoom(e.book,dir);const old=e.book.active;
 assert.ok(old);assert.ok(new SurveyLayer(e.book.store().file).metres>1.4);
 recoverRoom(e.book,dir);assert.equal(old,e.book.active);assert.equal(e.book.names.length,1);
 assert.equal(fs.readFileSync(file,'utf8'),lines);
});
