import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {registerKeyframe,matchVisual,transformKeyframe,addKeyframe} from '../visual-localization.mjs';
import {MotionFusion} from '../motion-fusion.mjs';
import {RobotEngine} from '../engine.mjs';
import {RouteStore} from '../route-store.mjs';
import {LOCAL_FRAME,alignment,project} from '../local-map-frame.mjs';
import {Grid,dist,wrap} from '../navigation.mjs';
import {freshProfile} from '../map-first.mjs';
const pose={x:.4,z:.4,yaw:.30};
const descriptor=i=>crypto.createHash('sha256').update('test feature '+i).digest('hex').slice(0,32);
function frame(n=32,base=0){return {pose:{...pose},features:Array.from({length:n},(_,i)=>[.3+(i%6)*.24,Math.sin(i*.78)*.4,1+Math.floor(i/6)*.24+Math.sin(i*2)*.08,descriptor(i+base)])};}
function inverse(f,a){const undo={yaw:-a.yaw,x:-Math.cos(a.yaw)*a.x-Math.sin(a.yaw)*a.z,z:Math.sin(a.yaw)*a.x-Math.cos(a.yaw)*a.z};const p=transformKeyframe(f,undo);p.features=p.features.map(([x,y,z,h],i)=>[x+Math.sin(i)*.012,y+.23,z+Math.cos(i)*.012,h]);return p;}
test('recognizes Home from measured natural landmarks in a different coordinate frame, with noise and unmatched features',()=>{
 const original=frame(),a={x:3,z:-2,yaw:.73},probe=inverse(original,a);probe.features.push(...frame(8,100).features);
 const match=registerKeyframe(probe,original);assert.ok(match);assert.ok(dist(match.pose,pose)<.035);assert.ok(Math.abs(wrap(match.pose.yaw-pose.yaw))<.05);assert.ok(match.score>=30);
});
test('appearance alone cannot authorize location: inconsistent geometry and repeated room rejected',()=>{
 const f=frame(),bad={pose,features:f.features.map(([x,y,z,d],i)=>[x+Math.sin(i*8)*.65,y+Math.cos(i*3)*.7,z+Math.sin(i*2)*.8,d])};
 assert.equal(registerKeyframe(bad,f),null);
 const second=transformKeyframe(f,{x:4,z:1,yaw:0});assert.equal(matchVisual(f,[f,second]).status,'ambiguous');
 assert.equal(matchVisual(frame(32,100),[f]).status,'no-confident-match');
});
test('keyframe retention keeps original Home and limits duplicate views',()=>{
 const f=frame();let frames=addKeyframe([],f,pose);assert.equal(frames.length,1);
 assert.equal(addKeyframe(frames,frame(),pose),frames);
 for(let i=1;i<120;i++)frames=addKeyframe(frames,transformKeyframe(f,{x:i*.55,z:0,yaw:0}),pose);
 assert.ok(frames.length<=96);assert.ok(frames.some(f=>dist(f.pose,pose)<.001));
});
test('independent gyro and signed wheel evidence predicts a short gap, then expires; never a camera pose',()=>{
 const f=new MotionFusion(),scale=.03;let t=0,x=0,yaw=0,imu=0;
 const r=(signed=100)=>({rpm:[signed,signed],rpmAge:0,rpmCaptureMs:t,imu:{capture:t,age:0,yaw:imu,rate:.4,accel:.3,tilt:.01,epoch:1}});
 for(let n=0;n<12;n++){t+=100;x+=.02;f.observe(r(-100),t,{x,z:0,yaw:0},scale);}
 for(let n=0;n<12;n++){t+=100;yaw+=.04;imu-=.04;f.observe(r(0),t,{x,z:0,yaw},scale);}
 assert.equal(f.state().gyroCalibrated,true);t+=100;imu-=.04;f.observe(r(-100),t,null,scale);assert.equal(f.state().status,'estimated-only');assert.ok(f.state().estimatedPose.x>=x);
 t+=2200;f.observe(r(),t,null,scale);assert.equal(f.state().estimatedPose,null);assert.equal(f.state().status,'unlocalized');
});
function engine(t){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'rr-vis-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 const sent=[],store=new RouteStore(path.join(folder,'routes')),now={t:0};let seq=0,session='1'.repeat(32);
 const e=new RobotEngine({store,now:()=>now.t,send:c=>sent.push(c)});e.newPhone();t.after(()=>{e.visualMap.reset();e.locationFinder.reset();});
 function report(p,extra={},dt=100){now.t+=dt;e.report({session,seq:++seq,usb:true,enabled:true,board:'RTR_520',parts:['v','s','b','wf','wb'],sonar:220,sonarAge:0,sonarSample:seq,voltage:12,voltageAge:0,rpm:[0,0],rpmAge:0,rpmCaptureMs:now.t,tracking:true,pose:p,poseAge:0,poseCaptureMs:now.t,persistentRequested:true,mapFrame:LOCAL_FRAME,landmarkState:'local-tracking',markerlessSupported:true,anchoredPoseSupported:true,depthSupported:true,depthState:'waiting-fresh-depth',...extra});}
 return {e,store,sent,report,session:v=>{session=v;},now};
}
test('two independently captured natural views restore same map after restart without depth, no motion or authorization',async t=>{
 const {e,store,sent,report,session,now}=engine(t);const p=pose,original=frame();
 for(let i=0;i<10;i++)report(p);
 e.confirmLocalMap('a'.repeat(32),'create');
 report(p,{visualKeyframe:{id:1,age:0,...original}},800);
 assert.equal(e.visualMap.frames.length,1);
 const old=store.loadPersistent(LOCAL_FRAME,e.session,now.t);assert.ok(old);const saved=e.visualMap.frames[0];
 const probe=inverse(saved,{x:2,z:-1,yaw:.55});
 session('2'.repeat(32));
 for(let i=0;i<10;i++)report(probe.pose);
 assert.equal(e.mapReady,false);assert.equal(e.localMapAction,null);
 for(let n=1;n<=2;n++){
  for(let i=0;i<7;i++)report(probe.pose);report(probe.pose,{visualKeyframe:{id:n,age:0,...probe}});
  for(let i=0;e.visualMap.worker&&i<200;i++)await new Promise(r=>setTimeout(r,10));
 }
 report(probe.pose);
 assert.equal(e.mapReady,true);assert.equal(e.armed,false);assert.ok(dist(e.pose,saved.pose)<.05);assert.equal(e.depthFresh,false);assert.ok(sent.every(c=>c.l===0&&c.r===0));assert.ok(dist(store.loadHomeNavigation(LOCAL_FRAME).targets.home,{x:0,z:0})<1e-6);
});
test('invalid or duplicated live visual observations cannot create clearance or overwrite old map',async t=>{
 const {e,store,sent,report,session}=engine(t),original=frame();
 const g=new Grid();g.add(1,2,'obstacle',0);store.savePersistent(LOCAL_FRAME,'a'.repeat(32),{},g,{versions:[],selectedVersion:null},[]);
 store.saveHomeNavigation(freshProfile({x:0,z:0}),LOCAL_FRAME);
 fs.writeFileSync(store.file+'.visual-local-v1',JSON.stringify({format:1,frames:[original]}));
 for(let i=0;i<10;i++)report(pose);
 report(pose,{visualKeyframe:{id:1,age:0,...original}});
 for(let i=0;e.visualMap.worker&&i<200;i++)await new Promise(r=>setTimeout(r,10));
 for(let i=0;i<12;i++)report(pose,{visualKeyframe:{id:1,age:0,...original}},100);
 assert.equal(e.mapReady,false);assert.equal(e.depthFresh,false);assert.ok(sent.every(c=>!c.l&&!c.r));assert.equal(store.loadPersistent(LOCAL_FRAME,e.session,0).grid.cells.size,1);
});
test('measured 3D geometry shares the saved map frame; loss of tracking cannot append synthetic points',t=>{
 const {e,store,report,session}=engine(t);
 for(let i=0;i<10;i++)report(pose);
 e.confirmLocalMap('a'.repeat(32),'create');
 const points=Array.from({length:20},(_,i)=>[pose.x+.5+i*.12,.45+(i%3)*.25,pose.z+1]);
 report(pose,{spatialId:1,spatialAge:0,spatialPoints:points});
 assert.ok(e.spatialModel.voxels.size>=12);const saved=e.spatialModel.points();
 e.stop('Stopped',false);assert.ok(fs.existsSync(store.file+'.spatial-local-v1'));
 report(pose,{tracking:false,landmarkState:'local-waiting',spatialId:2,spatialAge:0,spatialPoints:points.map(([x,y,z])=>[x+10,y,z])});
 assert.deepEqual(e.spatialModel.points(),saved);
 session('2'.repeat(32));report(pose);
 assert.deepEqual(e.spatialModel.points(),saved);
 assert.equal(e.mapReady,false);
});
test('prolonged camera pause suspends alignment but preserves the saved map and never commands motion',t=>{
 const {e,store,report,sent}=engine(t);for(let i=0;i<10;i++)report(pose);
 e.confirmLocalMap('a'.repeat(32),'create');report(pose,{visualKeyframe:{id:1,age:0,...frame()}});
 assert.ok(e.visualMap.frames.length>0);
 for(let i=0;i<23;i++)report(pose,{tracking:false,landmarkState:'local-waiting'});
 assert.equal(e.mapReady,false);assert.equal(e.persistentFrame,null);assert.ok(store.hasPersistent(LOCAL_FRAME));assert.ok(sent.every(c=>!c.l&&!c.r));
});
test('prolonged anchor pause preserves the map even before any natural landmarks were learned',t=>{
 const {e,store,report,sent}=engine(t);for(let i=0;i<10;i++)report(pose);
 e.confirmLocalMap('a'.repeat(32),'create');
 assert.equal(e.visualMap.frames.length,0);
 const saved=store.loadPersistent(LOCAL_FRAME,e.session,0);assert.ok(saved);
 for(let i=0;i<23;i++)report(pose,{tracking:false,landmarkState:'local-waiting'});
 assert.equal(e.mapReady,false);assert.equal(e.persistentFrame,null);
 assert.deepEqual(store.loadPersistent(LOCAL_FRAME,e.session,0).grid.display(),saved.grid.display());
 assert.ok(sent.every(c=>!c.l&&!c.r));
});
test('3D reports disclose invalid depth and never count an untracked observation',t=>{
 const {e,report}=engine(t);for(let i=0;i<10;i++)report(pose);
 e.confirmLocalMap('a'.repeat(32),'create');
 const points=Array.from({length:20},(_,i)=>[pose.x+.5+i*.12,.45,pose.z+1]);
 report(pose,{spatialId:1,spatialAge:0,spatialPoints:[[0,999,0],...points]});
 assert.equal(e.spatialModel.state().accepted,1);
 report(pose,{spatialId:2,spatialAge:0,spatialPoints:[[0,999,0]]});
 assert.equal(e.spatialModel.state().status,'too few valid depth points');
 report(pose,{tracking:false,landmarkState:'local-waiting',spatialId:3,spatialAge:0,spatialPoints:points});
 assert.equal(e.spatialModel.state().status,'tracking paused');
 assert.equal(e.spatialModel.state().accepted,1);
 assert.equal(e.spatialModel.state().rejected,2);
});
test('carried while parked: quarantine displaced pose before learning or updating Home',t=>{
 const {e,store,report,sent}=engine(t);
 for(let i=0;i<10;i++)report(pose);
 e.confirmLocalMap('a'.repeat(32),'create');
 for(let i=0;i<12;i++)report(pose);
 const old=store.loadPersistent(LOCAL_FRAME,e.session,0).grid.display();
 report({...pose,x:pose.x+.26},{depthId:4242,depthAge:0,points:Array(30).fill([1,1,'floor'])});
 assert.equal(e.mapReady,false);assert.equal(e.pose,null);assert.equal(e.armed,false);
 assert.deepEqual(store.loadPersistent(LOCAL_FRAME,e.session,0).grid.display(),old);
 assert.ok(sent.every(c=>!c.l&&!c.r));
});
test('multi-view RGB room projection survives restart and cannot create a single drivable cell',t=>{
 const {e,report,session,store}=engine(t);
 for(let i=0;i<10;i++)report(pose);e.confirmLocalMap('a'.repeat(32),'create');
 const scan=id=>({sceneId:id,sceneAge:0,sceneCm:Array.from({length:48},(_,i)=>[100+i*5,50+(i%4)*10,70,0xbadcfe])});
 report(pose,scan(1));report(pose,scan(2),500);assert.equal(e.roomScene.state().count,0);
 const p={...pose,x:pose.x+.10};
 report(p,scan(2),500);report(p,{...scan(3),sceneAge:400},500);assert.equal(e.roomScene.state().count,0);
 report(p,scan(4),500);const points=e.roomScene.points();assert.ok(points.length>12);
 assert.equal(points[0][3],0xbadcfe);assert.equal(e.grid.cells.size,0);
 assert.equal(e.homeNav.ready,false);assert.equal(e.spatialModel.state().count,0);
 e.stop('Save session',false);session('4'.repeat(32));report(p,scan(5));
 assert.deepEqual(e.roomScene.points(),points);
 const other=new RobotEngine({store,now:()=>10,send:()=>{}});assert.deepEqual(other.roomScene.points(),points);
 assert.equal(other.grid.cells.size,0);
});
