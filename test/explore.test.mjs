import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {Grid,CELL} from '../navigation.mjs';
import {freshFootprint,freshSegment,chooseExploreTarget,visitKey} from '../explore.mjs';
import {RobotEngine} from '../engine.mjs';import {RouteStore,HOME_FRAME} from '../route-store.mjs';
const id='a'.repeat(32),session='1'.repeat(32),origin={x:.075,z:.075,yaw:0};
const checks={explore:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true};
const points=[origin,{x:.475,z:.075,yaw:0},{x:.875,z:.075,yaw:0}];
function floorPoints(){const out=[];for(let i=-5;i<=10;i++)for(let j=-5;j<=5;j++)out.push([(i+.5)*CELL,(j+.5)*CELL,'floor']);return out;}
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-explore-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const store=new RouteStore(path.join(dir,'routes.json')),routes={kitchen:{session,points}};
 store.savePersistent(HOME_FRAME,session,routes,new Grid(),{versions:[{id:1,routes},{id:2,routes}],selectedVersion:2},[]);
 let now=0,n=0,p=origin;const sent=[];const e=new RobotEngine({store,now:()=>now,send:x=>sent.push(x)});e.claim(id);e.newPhone();
 function report(extra={},delta=100,beat=true){now+=delta;if(beat)e.heartbeat(id);if(extra.pose)p=extra.pose;e.report({seq:++n,session,enabled:true,usb:true,board:'RTR_520',parts:['s','v','b','wf','wb'],sonar:180,sonarSample:n,sonarAge:0,voltage:12.1,voltageAge:0,rpm:[0,0],rpmAge:0,rpmCaptureMs:now,tracking:true,pose:p,poseAge:0,poseCaptureMs:now,anchoredPoseSupported:true,persistentRequested:true,mapFrame:HOME_FRAME,landmarkState:'landmark-locked',depthSupported:true,depthState:'ready',depthId:n,depthAge:0,points:floorPoints(),phoneBattery:80,exploreSupported:true,directManualSupported:true,rcPower80Supported:true,...extra});e.tick();}
 report();e.confirmMap(id);for(let i=0;i<5;i++)report();
 return {e,report,sent,store};
}
test('fresh frontier refuses unknown, stale, and occupied clearance',()=>{
 const g=new Grid(.32);assert.equal(freshFootprint(g,origin,100),false);
 g.evidence(floorPoints(),100);assert.ok(freshFootprint(g,origin,100));
 const q=chooseExploreTarget(g,origin,origin,new Set([visitKey(origin)]),100);assert.ok(q);assert.ok(freshSegment(g,origin,q,100));
 assert.equal(chooseExploreTarget(g,origin,origin,new Set(),5200),null);
 g.add(.375,.075,'obstacle',105);assert.equal(freshFootprint(g,origin,105),false);assert.equal(chooseExploreTarget(g,origin,origin,new Set(),105),null);
});
test('Explore checks, independent mode, stop on missing depth, preserve both route versions',t=>{
 const {e,report,sent,store}=fixture(t);assert.equal(e.exploreReady,true);
 assert.throws(()=>e.startExplore(id,{...checks,physical:false}));
 e.startExplore(id,checks);assert.equal(e.mode,'exploring');
 report();assert.ok(sent.some(x=>x.mode==='explore'&&Math.abs(x.l)>0));
 report({depthState:'floor-not-recognized',points:[]});assert.equal(e.armed,false);assert.equal(e.exploration,null);assert.deepEqual(e.cmd,{l:0,r:0});assert.equal(sent.at(-1).mode,'disarmed');
 const saved=store.loadPersistent(HOME_FRAME,session,1000);assert.deepEqual(saved.versions.map(v=>v.id),[1,2]);assert.deepEqual(saved.routes.kitchen.points,points);
});
test('Explore refuses missing encoder, unsupported APK, stale sonar or no depth',t=>{
 const {e,report}=fixture(t);for(const extra of [{rpmAge:1000},{exploreSupported:false},{sonar:99},{depthState:'floor-not-recognized',points:[]}]){report(extra);assert.throws(()=>e.startExplore(id,checks));assert.equal(e.armed,false);}
});
test('Explore stops immediately on obstacle or bumper, with zero output',t=>{
 for(const obstacle of [{sonar:70},{bumper:true}]){const {e,report,sent}=fixture(t);e.startExplore(id,checks);report();report(obstacle);assert.equal(e.armed,false);assert.deepEqual(e.cmd,{l:0,r:0});assert.equal(sent.at(-1).l,0);}
});
test('Explore refuses an unverified footprint despite a fresh sparse frame',t=>{
 const {e,report}=fixture(t);e.grid=new Grid();report({points:Array.from({length:20},(_,i)=>[2+i*.01,2,'floor'])});e.grid.add(origin.x,origin.z,'obstacle',e.now());assert.throws(()=>e.startExplore(id,checks));assert.equal(e.armed,false);
});
test('Explore times out on lost browser heartbeat',t=>{
 const {e,report,sent}=fixture(t);e.startExplore(id,checks);report();for(let i=0;i<12;i++)report({},100,false);assert.equal(e.armed,false);assert.equal(sent.at(-1).mode,'disarmed');
});

test('Stop & save exploration leaves robot disarmed without an emergency latch',t=>{
 const {e,report,sent,store}=fixture(t);e.startExplore(id,checks);report();e.finishExplore(id);
 assert.equal(e.armed,false);assert.equal(e.locked,false);assert.equal(sent.at(-1).l,0);
 assert.deepEqual(store.loadPersistent(HOME_FRAME,session,1000).versions.map(v=>v.id),[1,2]);
});
