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
function setup(t,mode){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-lap-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const store=new RouteStore(path.join(dir,'routes'));let now=0,seq=0,cmd={l:0,r:0};
 const e=new RobotEngine({now:()=>now,store,send:c=>cmd=c}),w=new SensorWorld();e.newPhone();
 function report(p=home,extra={}){
  now+=100;if(e.owner===id)e.heartbeat(id);
  const points=mode==='none'?null:mode==='camera'?w.depth(p):floor;
  e.report({session:'c'.repeat(32),seq:++seq,usb:true,enabled:true,board:'RTR_520',parts:['s','v','b','wf','wb'],rpmAge:0,rpmCaptureMs:now,rpm:[cmd.l*50,cmd.r*50],sonar:235,sonarAge:0,sonarSample:seq,voltage:12,voltageAge:0,tracking:true,pose:p,poseAge:0,poseCaptureMs:now,markerlessSupported:true,persistentRequested:true,anchoredPoseSupported:true,mapFrame:LOCAL_FRAME,landmarkState:'local-tracking',mapNavigationSupported:true,depthSupported:true,depthState:points?'ready':'waiting-fresh-depth',depthAge:0,depthId:seq,points,directManualSupported:true,rcPower80Supported:true,...extra});e.tick();
 }
 for(let i=0;i<10;i++)report();
 e.confirmLocalMap(id,'create');for(let i=0;i<7;i++)report();
 e.startDrive(id,checks,'rc');
 function circle(gap=false){
  for(let i=0;i<=160;i++){
   const a=i*Math.PI/80;
   report({x:.76*Math.sin(a),z:.76*(1-Math.cos(a)),yaw:wrap(a)},gap&&i===80?{tracking:false,landmarkState:'local-waiting'}:{});
  }
  for(let n=0;n<7;n++)report();e.finishManual(id);
 }
 return {e,report,circle,cmd:()=>cmd};
}
test('zero depth with actual manual output cannot create floor or authorize navigation',t=>{
 const {e,report}=setup(t,'none');
 for(let i=1;i<=25;i++){e.manual(id,.8,.8,i);report({x:i*.05,z:0,yaw:0});}
 assert.ok(e.cmd.l>0);assert.ok(e.journal.current.meters>1);
 assert.equal(e.grid.cells.size,0);assert.equal(e.depthFresh,false);
 report(home,{tracking:false,landmarkState:'local-waiting'});e.stop();
 assert.equal(e.journal.last.gaps,1);assert.equal(e.journal.saved,null);
});
test('interrupted circle never joins gaps or replaces last continuous lap',t=>{
 const {e,circle}=setup(t,'ideal');circle();const before=e.journal.saved;assert.ok(before);
 e.startDrive(id,checks,'rc');circle(true);e.journal.restore();
 assert.deepEqual(e.journal.saved,before);assert.equal(e.journal.last.segments.length,2);assert.equal(e.journal.last.gaps,1);
});
test('forward-only camera coverage is tested separately and fails closed when footprint is unseen',t=>{
 const {e,circle,cmd}=setup(t,'camera');circle();assert.ok(e.journal.saved);assert.ok(e.grid.cells.size>100);
 assert.throws(()=>e.homeNav.begin(id,'lap',checks),/footprint|unknown|fresh/);
 assert.equal(cmd().l,0);assert.equal(e.armed,false);
});
test('ideal full-coverage lap goes around before reaching its own starting point and stops',t=>{
 const {e,report,circle,cmd}=setup(t,'ideal');circle();
 e.homeNav.begin(id,'lap',checks);
 let p={...home},far=0;
 for(let i=0;i<1600&&e.homeNav.active;i++){
  const c=cmd();p.yaw=wrap(p.yaw+(c.l-c.r)*.035);const d=(c.l+c.r)*.0125;
  p.x+=Math.cos(p.yaw)*d;p.z+=Math.sin(p.yaw)*d;
  far=Math.max(far,dist(p,home));report({...p});
 }
 assert.match(e.status,/Lap completed/);assert.ok(far>1.3);assert.ok(dist(p,home)<.16);assert.equal(cmd().l,0);assert.equal(cmd().r,0);
});
test('direct mapping loss zeroes output, disarms, releases the stale frame and retains the interrupted drive',t=>{
 const {e,report,cmd}=setup(t,'none');
 e.manual(id,.8,.8,1);report({x:.1,z:0,yaw:0});
 assert.equal(cmd().status,'record'); // phone independently holds when tracking is lost
 const loss={tracking:false,landmarkState:'local-waiting',trackingState:'anchor-paused'};
 report(home,loss);assert.equal(cmd().l,0);
 assert.throws(()=>e.manual(id,.8,.8,2),/paused/);
 for(let i=0;i<24;i++)report(home,loss);
 assert.equal(e.armed,false);assert.equal(e.persistentFrame,null);
 assert.equal(e.journal.last.gaps,1);assert.equal(e.journal.saved,null);
 assert.ok(e.store.hasPersistent(LOCAL_FRAME));assert.equal(cmd().mode,'disarmed');
});
test('markerless return along recent measured camera corridor',t=>{
 const {e,report,cmd}=setup(t,'camera');
 const w=new SensorWorld();const p={...home};
 function read(){report({...p},{sonar:w.sonar(p),points:w.depth(p)});}
 for(let i=0;i<40;i++){p.x-=.05;read();}
 for(let i=0;i<28;i++){p.x+=.05;read();}
 for(let i=0;i<7;i++)read();
 e.finishManual(id);
 const before=dist(p,home);
 e.homeNav.begin(id,'point',checks,'home');
 for(let i=0;i<400&&e.homeNav.active;i++){
  const c=cmd();p.yaw=wrap(p.yaw+(c.l-c.r)*.035);const d=(c.l+c.r)*.0125;
  p.x+=Math.cos(p.yaw)*d;p.z+=Math.sin(p.yaw)*d;
  read();
 }
 assert.match(e.status,/Destination reached/);assert.ok(before>.55);assert.ok(dist(p,home)<.16);assert.equal(cmd().l,0);assert.equal(cmd().r,0);
});
test('live floor expires when parked and blocking Home cannot press on with old points',t=>{
 const {e,report,cmd}=setup(t,'camera');
 const p={...home};
 for(let i=0;i<40;i++){p.x-=.05;report({...p});}
 for(let i=0;i<28;i++){p.x+=.05;report({...p});}
 for(let i=0;i<7;i++)report({...p});
 e.finishManual(id);
 assert.ok(e.homeNav.state(e.now()).coverage.verified);
 for(let i=0;i<60;i++)report({...p});
 assert.ok(e.homeNav.state(e.now()).coverage.stale>0);
 assert.throws(()=>e.homeNav.begin(id,'point',checks,'home'),/footprint/);
 assert.equal(cmd().l,0);assert.equal(cmd().r,0);
});
