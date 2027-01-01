import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {RobotEngine} from '../engine.mjs';
import {RouteStore,HOME_FRAME} from '../route-store.mjs';
import {Grid} from '../navigation.mjs';
import {WheelCalibration} from '../odometry.mjs';
const id='a'.repeat(32),A='1'.repeat(32),B='2'.repeat(32),points=[{x:0,z:0,yaw:0},{x:.4,z:0,yaw:0},{x:.8,z:0,yaw:0}];
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mg-home-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const store=new RouteStore(path.join(dir,'routes.json')),grid=new Grid(.32);
 const routes={kitchen:{session:A,points}};
 grid.add(3,3,'floor',1);grid.add(3,4,'obstacle',1);
 store.save(A,routes,grid); // Legacy route remains separate.
 store.savePersistent(HOME_FRAME,A,routes,grid,{versions:[{id:1,routes,practice:{kitchen:{attempts:2,arrivals:1,last:'stopped'}}}],selectedVersion:1},[.03,.031,.029]);
 return store;
}
function robot(store,session=B){
 let now=0,seq=0;const sent=[],e=new RobotEngine({store,now:()=>now,send:x=>sent.push(x)});e.claim(id);e.newPhone();
 function report(extra={},delta=100,heartbeat=true){now+=delta;if(heartbeat)e.heartbeat(id);e.report({seq:++seq,session,enabled:true,usb:true,board:'RTR_520',parts:['s','v','b','wf','wb'],sonar:150,sonarSample:seq,sonarAge:0,voltage:11.5,voltageAge:0,rpm:[0,0],rpmAge:0,tracking:true,pose:{x:0,z:0,yaw:0},poseAge:0,anchoredPoseSupported:true,poseCaptureMs:now,persistentRequested:true,mapFrame:HOME_FRAME,landmarkState:'landmark-locked',depthSupported:true,phoneBattery:80,directManualSupported:true,rcPower80Supported:true,...extra});e.tick();}
 return {e,report,sent,store};
}
test('persistent route and practice reframe on a fresh process and AR session only after actual marker pose',t=>{
 const store=fixture(t),{e,report,sent}=robot(store);
 report({mapFrame:'',landmarkState:'landmark-waiting',tracking:false});assert.equal(e.state().mapReady,false);assert.equal(e.routeVersions.length,0);assert.throws(()=>e.confirmMap(id));
 report({tracking:false});assert.equal(e.routeVersions.length,0);
 report();assert.equal(e.state().restored,true);assert.deepEqual(e.routes.kitchen,{session:B,points});assert.equal(e.state().versions[0].practice.kitchen.arrivals,1);assert.equal(e.state().mapReady,false);assert.equal(e.armed,false);
 assert.throws(()=>e.dispatchMission(id,'kitchen',{},1),/marker/);assert.throws(()=>e.selectVersion(id,1),/marker/);
 // Historical floor is visible but not in the planner; old obstacles remain.
 assert.ok(e.state(true).map.some(p=>p[2]===2));assert.equal(e.grid.cells.size,1);assert.equal(e.grid.cells.get('20,20'),undefined);assert.equal(e.wheelCalibration.samples.length,3);
 e.confirmMap(id);assert.equal(e.state().mapReady,true);assert.equal(e.armed,false);assert.ok(sent.every(c=>c.l===0&&c.r===0));
 e.grid.add(2,2,'floor',1000);e.persistVersions(e.routeVersions,e.selectedVersion,e.routes);
 const reloaded=store.loadPersistent(HOME_FRAME,A,1000);assert.ok(reloaded.grid.cells.has('20,20'));assert.deepEqual(reloaded.routes.kitchen.points,points);
 assert.deepEqual(store.load(A,0).routes.kitchen.points,points);
});
test('marker shift prevents replay and saving while preserving the stable file',t=>{
 const store=fixture(t),{e,report}=robot(store);report();e.confirmMap(id);
 report({mapFrame:'',landmarkState:'landmark-shifted',tracking:false});assert.equal(e.state().mapInvalidated,true);assert.equal(e.state().mapReady,false);assert.equal(e.armed,false);
 report();assert.equal(e.tracking,false);assert.throws(()=>e.confirmMap(id));assert.throws(()=>e.persistVersions([],null,{}),/marker/);
 assert.equal(store.loadPersistent(HOME_FRAME,A,0).versions.length,1);
});
test('large pose jump invalidates live home frame, not the stored routes',t=>{
 const store=fixture(t),{e,report}=robot(store);report();e.confirmMap(id);report({pose:{x:2,z:0,yaw:0}});assert.equal(e.state().mapInvalidated,true);assert.equal(e.tracking,false);assert.equal(store.loadPersistent(HOME_FRAME,A,0).versions.length,1);
});
test('a paused marker does not permit route dispatch; fresh marker pose restores readiness',t=>{
 const store=fixture(t),{e,report}=robot(store);report();e.confirmMap(id);
 report({mapFrame:'',landmarkState:'landmark-anchor-paused',tracking:false});assert.equal(e.state().mapReady,false);assert.equal(e.tracking,false);
 report();assert.equal(e.state().mapReady,true);assert.equal(e.armed,false);
});
test('unrecognized frame cannot import stored route',t=>{
 const store=fixture(t),{e,report}=robot(store);report({mapFrame:'unknown-marker',landmarkState:'landmark-locked'});assert.equal(e.state().mapInvalidated,true);assert.equal(e.routeVersions.length,0);assert.equal(store.loadPersistent('unknown-marker',B,0),null);
});
test('encoder scale requires multiple measured straight runs and fresh synchronized RPM',()=>{
 const c=new WheelCalibration();
 for(let i=0;i<=36;i++)c.observe({x:i*.04,z:0,yaw:0},i*100,[800,800],i*100,{l:.8,r:.8},true);
 const cal=c.summary([800,800]);assert.ok(cal.samples>=3);assert.ok(Math.abs(cal.estimatedSpeed-.4)<.02);
 const n=c.samples.length;
 for(let i=37;i<80;i++)c.observe({x:i*.04,z:0,yaw:0},i*100,[800,800],i*100-400,{l:.8,r:.8},true);
 assert.equal(c.samples.length,n);
 const bad=new WheelCalibration([.02,.2,.8]);assert.equal(bad.summary([800,800]).estimatedSpeed,null);
});

test('stationary confirmation recovers expired controller without arming; never steals another owner',t=>{
 const store=fixture(t),{e,report,sent}=robot(store);
 report();report({},1200,false);assert.equal(e.state().owner,null);
 e.confirmMap(id);assert.equal(e.mapConfirmed,true);assert.equal(e.owner,id);assert.equal(e.armed,false);
 assert.ok(sent.every(c=>c.l===0&&c.r===0));
 e.releaseOwner(id);e.claim('b'.repeat(32));assert.throws(()=>e.confirmMap(id),/Another controller/);
});
test('stationary confirmation requires live marker and disarmed robot',t=>{
 const store=fixture(t),{e,report}=robot(store);report();e.armed=true;assert.throws(()=>e.confirmMap(id),/disarm/);e.armed=false;
 report({landmarkState:'landmark-anchor-paused',tracking:false,mapFrame:''});assert.throws(()=>e.confirmMap(id),/marker/);assert.equal(e.mapConfirmed,false);
});
