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
 const e=new RobotEngine({now:()=>now,store,book:new RoomBook(dir),send:c=>cmd=c}),w=new SensorWorld();e.newPhone();
 function report(p=home,extra={}){
  now+=100;if(e.owner===id)e.heartbeat(id);
  const points=mode==='none'?null:mode==='camera'?w.depth(p):floor;
  e.report({session:'c'.repeat(32),seq:++seq,usb:true,enabled:true,board:'RTR_520',parts:['s','v','b','wf','wb'],rpmAge:0,rpmCaptureMs:now,rpm:[cmd.l*50,cmd.r*50],sonar:235,sonarAge:0,sonarSample:seq,voltage:12,voltageAge:0,tracking:true,pose:p,poseAge:0,poseCaptureMs:now,markerlessSupported:true,persistentRequested:true,anchoredPoseSupported:true,mapFrame:LOCAL_FRAME,landmarkState:'local-tracking',mapNavigationSupported:true,depthSupported:true,depthState:points?'ready':'waiting-fresh-depth',depthAge:0,depthId:seq,points,directManualSupported:true,rcPower80Supported:true,...extra});e.tick();
 }
 for(let i=0;i<10;i++)report();

 return {e,dir,report}
}
test('start anywhere, save a past position after parking without floor, preserve on disk',t=>{
 const {e,dir,report}=setup(t);
 assert.ok(e.localMapReady);e.startDrive(id,checks,'rc');
 assert.equal(e.homeNav.profile.targets.home,null);
 for(let i=0;i<=24;i++)report({...home,x:.05*i});
 const p={...home,x:1.2};for(let i=0;i<10;i++)report(p);
 assert.ok(e.rcManual);e.finishManual(id);
 const old=e.book.active;
 assert.ok(e.layer.metres>1);assert.ok(e.layer.echoes.size>1);
 assert.equal(e.depthFresh,false);assert.equal(e.state(id).homeNavigation.ready,false);
 e.saveScanPin(id,old,0,2);
 const book=new RoomBook(dir),store=book.store();
 assert.deepEqual(store.loadHomeNavigation(LOCAL_FRAME).targets.home,{x:e.layer.point(0,2).x,z:e.layer.point(0,2).z});
 assert.equal(new SurveyLayer(store.file).count,e.layer.count);
 assert.throws(()=>e.saveScanPin(id,old,0,999));
 assert.throws(()=>e.switchRoom(id,'../'));
});
test('persist two drives in one survey, align after tracking reset, and isolate a second scan',t=>{
 const {e,dir,report}=setup(t);
 e.startDrive(id,checks,'rc');
 const name=e.book.active;
 for(let i=0;i<20;i++)report({...home,x:.05*i});
 e.finishManual(id);
 const old=e.layer.count;
 for(let i=0;i<12;i++)report({...home,x:.95});
 e.startDrive(id,checks,'rc');
 for(let i=0;i<20;i++)report({...home,x:.95+.05*i});
 e.finishManual(id);const before=e.layer.count;
 assert.ok(before>old);assert.equal(e.book.active,name);assert.equal(e.book.names.length,1);
 const again=new RobotEngine({book:new RoomBook(dir)});
 assert.equal(again.layer.count,before);
 e.newPhone();for(let i=0;i<15;i++)report(home,{session:'a'.repeat(32)});
 assert.ok(e.localMapReady);assert.throws(()=>e.startDrive(id,checks,'rc'),/Align/);
 assert.throws(()=>e.alignScan(id,name,0,1,false));
 e.alignScan(id,name,0,1,true);assert.equal(e.armed,false);
 assert.equal(e.homeNav.profile.targets.home,null);assert.ok(dist(e.pose,e.layer.point(0,1))<.001);
 for(let i=0;i<6;i++)report(home,{session:'a'.repeat(32)});
 assert.ok(e.layer.count>before);assert.equal(e.book.names.length,1);
 e.newPhone();for(let i=0;i<15;i++)report(home,{session:'d'.repeat(32)});
 e.claim(id);e.startRoom(id,true);
 assert.equal(e.layer.count,0);assert.notEqual(e.book.active,name);
 e.switchRoom(id,name);assert.ok(e.layer.count>before);assert.equal(e.armed,false);
});
test('missing tracking splits the path and cannot fabricate floor or restore movement',t=>{
 const {e,report}=setup(t);e.startDrive(id,checks,'rc');
 report();report({...home,x:.1});report(home,{tracking:false,landmarkState:'local-waiting'});
 report({...home,x:.2});assert.ok(e.layer.tracks.length>=2);
 for(let i=0;i<12;i++)report(home,{tracking:false,landmarkState:'local-waiting'});
 assert.ok(!e.armed);assert.ok(!e.depthFresh);assert.ok(e.layer.count>=3);
});
test('colour and spatial observations build a display without floor clearance',t=>{
 const {e,report}=setup(t);e.startDrive(id,checks,'rc');
 const cloud=Array.from({length:40},(_,i)=>[.1*i,.8,1]);
 for(let i=0;i<16;i++)report({...home,x:i*.04},{spatialId:i+1,spatialAge:0,spatialPoints:cloud,sceneId:i+1,sceneAge:0,sceneCm:cloud.map(([x,y,z])=>[Math.round(x*100),80,100,0x729326])});
 e.finishManual(id);assert.ok(e.spatialModel.state().count>10);assert.ok(e.roomScene.state().count>10);assert.equal(e.depthFresh,false);
});
import {installSeed} from '../room-book.mjs';
test('private seed is imported once, preserves later additions and does not grant a route',t=>{
 const {dir}=setup(t),book=new RoomBook(dir),file=path.join(dir,'sample.survey');
 fs.writeFileSync(file,JSON.stringify({format:1,tracks:[[home]],metres:0,echoes:[[.2,.5]]}));
 installSeed(book,file);
 const initial=book.active;
 assert.equal(book.store().loadHomeNavigation(LOCAL_FRAME).targets.home,null);
 const layer=new SurveyLayer(book.store().file);assert.equal(layer.count,1);
 layer.observe({tracking:true,mapReady:true,phone:{usb:true},pose:home},{tracking:true,poseAge:0},10);layer.flush(11);
 const b=new RoomBook(dir);installSeed(b,file);
 assert.equal(b.active,initial);assert.equal(new SurveyLayer(b.store().file).count,2);assert.equal(b.names.length,1);
 assert.equal(new RobotEngine({book:b}).state().armed,false);
});
