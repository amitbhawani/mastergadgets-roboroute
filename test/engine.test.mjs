import test from 'node:test';
import assert from 'node:assert/strict';
import {RobotEngine} from '../engine.mjs';
const id='a'.repeat(32),other='b'.repeat(32),session='1'.repeat(32),all={physical:true,lifted:true,direction:true,stop:true,loss:true,sonar:true,clear:true};
function fixture(){
 let clock=0,seq=0,pose={x:0,z:0,yaw:0},sonar=25,voltage=12,voltageAge=0,sonarAge=0,enabled=true,usb=true,bumper=false,tracking=true,depth=true,rcManualSupported=false,directManualSupported=true,rcPower80Supported=true,anchoredPoseSupported=true,captureTime=null,rpm=[0,0],directHold=false,sid=session;
 const sent=[],e=new RobotEngine({now:()=>clock,send:c=>sent.push(c)});e.claim(id);e.newPhone();
 const report=(points=Array.from({length:24},(_,i)=>[5+i*.15,5,'floor']))=>e.report({seq:++seq,session:sid,enabled,usb,board:'RTR_520',parts:['s','v','b','lf','lb','ls','i','wf','wb'],sonar,sonarSample:seq,sonarAge,voltage,voltageAge,low:9,rpm,rpmAge:0,bumper,tracking,pose,poseAge:0,depthSupported:depth,depthId:seq,depthAge:0,points,phoneBattery:80,directManualSupported,rcManualSupported,rcPower80Supported,anchoredPoseSupported,directHold,poseCaptureMs:captureTime??clock});
 const step=(ms,updates=true,heart=true)=>{for(let i=0;i<ms;i+=50){clock+=Math.min(50,ms-i);if(updates)report();if(heart){try{e.heartbeat(id);}catch{}}e.tick();}};
 const set=v=>{if(v.pose)pose=v.pose;if(v.sonar!==undefined)sonar=v.sonar;if(v.voltage!==undefined)voltage=v.voltage;if(v.voltageAge!==undefined)voltageAge=v.voltageAge;if(v.sonarAge!==undefined)sonarAge=v.sonarAge;if(v.enabled!==undefined)enabled=v.enabled;if(v.usb!==undefined)usb=v.usb;if(v.bumper!==undefined)bumper=v.bumper;if(v.tracking!==undefined)tracking=v.tracking;if(v.depth!==undefined)depth=v.depth;if(v.directManualSupported!==undefined)directManualSupported=v.directManualSupported;if(v.rcManualSupported!==undefined)rcManualSupported=v.rcManualSupported;if(v.rcPower80Supported!==undefined)rcPower80Supported=v.rcPower80Supported;if(v.anchoredPoseSupported!==undefined)anchoredPoseSupported=v.anchoredPoseSupported;if(v.captureTime!==undefined)captureTime=v.captureTime;if(v.rpm!==undefined)rpm=v.rpm;if(v.directHold!==undefined)directHold=v.directHold;if(v.session)sid=v.session;report();};
 report();step(100);set({sonar:150});step(100);return{e,sent,step,set,report};
}
test('arm floor accepts verified sonar, fresh hardware and physical checks',()=>{const f=fixture();assert.equal(f.e.sonarVerified,true);assert.throws(()=>f.e.arm(id,'floor',{}));f.e.arm(id,'floor',all);assert.equal(f.e.armed,true);});
test('manual deadman, emergency stop, stale sequence, cap',()=>{const f=fixture(),e=f.e;e.arm(id,'floor',all);assert.throws(()=>e.manual(id,1,1,1));e.manual(id,.65,.65,2);assert.throws(()=>e.manual(id,.65,.65,2));f.step(350);assert.deepEqual(e.cmd,{l:0,r:0});e.manual(id,.65,.65,3);e.stop();assert.equal(e.locked,true);assert.deepEqual(f.sent.at(-1).l,0);});
test('sonar, battery, USB and bumper interlocks stop',()=>{for(const param of [{sonar:20},{voltage:8.9},{usb:false},{bumper:true}]){const f=fixture(),e=f.e;e.arm(id,'floor',all);e.manual(id,.65,.65,1);f.set(param);f.step(100);assert.equal(e.armed,false,JSON.stringify(param));assert.equal(e.cmd.l,0);}});
test('missed telemetry or lost controller lease stops',()=>{for(const [updates,heart] of [[false,true],[true,false]]){const f=fixture();f.e.arm(id,'floor',all);f.e.manual(id,.65,.65,1);f.step(1200,updates,heart);assert.equal(f.e.armed,false);assert.equal(f.e.cmd.l,0);}});
test('independent controller lease, release disarms',()=>{const f=fixture(),e=f.e;e.arm(id,'floor',all);assert.throws(()=>e.claim(other));e.releaseOwner(id);e.claim(other);assert.equal(e.armed,false);assert.equal(e.owner,other);});
test('bench cannot record or run, caps at .8, times out',()=>{const f=fixture(),e=f.e;assert.throws(()=>e.arm(id,'bench',{physical:true}));e.arm(id,'bench',all);assert.throws(()=>e.manual(id,1,1,1));e.manual(id,.8,.8,2);assert.throws(()=>e.begin(id,'kitchen'));f.step(30100);assert.equal(e.armed,false);});
test('spatial record and playback use pose, new session invalidates routes',()=>{const f=fixture(),e=f.e;e.arm(id,'floor',all);e.begin(id,'kitchen');for(let i=1;i<=8;i++){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:0}});}f.step(100);e.save(id);assert.ok(e.routes.kitchen.points.length>=3);assert.throws(()=>e.mission(id,'kitchen'));for(let i=7;i>=0;i--){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:0}});}f.step(100);for(let i=-7;i<16;i++)for(let j=-7;j<=7;j++)e.grid.add((i+.5)*.15,(j+.5)*.15,'floor',0);e.mission(id,'kitchen');f.step(100);assert.equal(e.mode,'mission');assert.ok(e.planned.length);f.set({session:'2'.repeat(32)});assert.equal(e.armed,false);assert.deepEqual(e.routes,{});});
test('no fake arrival if map is unknown, mission blocks',()=>{const f=fixture(),e=f.e;e.arm(id,'floor',all);e.routes.kitchen={session,points:[{x:0,z:0,yaw:0},{x:.35,z:0,yaw:0},{x:.7,z:0,yaw:0}]};e.mission(id,'kitchen');f.step(100);assert.equal(e.mode,'blocked');assert.equal(e.cmd.l,0);});
test('expired disarmed owner disappears and original tab can reclaim and clear stop',()=>{
 const f=fixture(),e=f.e;e.stop();f.step(1100,true,false);
 assert.equal(e.state().owner,null);assert.equal(e.locked,true);
 assert.throws(()=>e.reset(id),/Control expired/);
 e.claim(id);assert.equal(e.state().owner,id);e.reset(id);assert.equal(e.locked,false);assert.equal(e.armed,false);
 e.arm(id,'bench',all);e.manual(id,.8,.8,1);assert.equal(e.cmd.l,.8);
});
test('expired armed owner is stopped and cannot re-arm by reclaim or old heartbeat',()=>{
 const f=fixture(),e=f.e;e.arm(id,'bench',all);e.manual(id,.8,.8,1);f.step(1100,true,false);
 assert.equal(e.state().owner,null);assert.equal(e.armed,false);assert.equal(e.locked,true);assert.equal(e.cmd.l,0);
 assert.throws(()=>e.heartbeat(id),/Control expired/);e.claim(id);assert.equal(e.armed,false);assert.equal(e.locked,true);
 assert.throws(()=>e.manual(id,.8,.8,2));e.reset(id);assert.equal(e.armed,false);
});
test('taking control after timeout does not revive previous motion even before tick',()=>{
 let t=0;const sent=[],e=new RobotEngine({now:()=>t,send:c=>sent.push(c)});e.claim(id);
 e.armed=true;e.cmd={l:.8,r:.8};t=1001;e.claim(id);
 assert.equal(e.armed,false);assert.equal(e.locked,true);assert.equal(e.state().owner,id);assert.equal(sent.at(-1).l,0);
});
test('explicit foreground release frees controller for a different tab',()=>{
 const f=fixture(),e=f.e;e.arm(id,'bench',all);e.manual(id,.8,.8,1);
 e.releaseOwner(id);assert.equal(e.state().owner,null);assert.equal(e.cmd.l,0);assert.equal(e.armed,false);
 e.claim(other);assert.equal(e.state().owner,other);assert.throws(()=>e.heartbeat(id),/Control expired/);
});

test('brief negative USB sample age does not refresh valid battery timestamp or falsely stop bench',()=>{
 const f=fixture(),e=f.e;e.arm(id,'bench',all);e.manual(id,.8,.8,1);const original=e.batteryAt;
 f.set({voltageAge:-10});f.step(400);assert.equal(e.armed,true);assert.equal(e.batteryAt,original);assert.equal(e.state().batteryReady,true);
 f.set({voltageAge:0});f.step(100);assert.equal(e.armed,true);assert.ok(e.batteryAt>original);
});
test('continued malformed sample ages still stop at original 1500 ms deadline',()=>{
 const f=fixture(),e=f.e;e.arm(id,'bench',all);f.set({voltageAge:-10});f.step(1450);assert.equal(e.armed,true);f.step(100);assert.equal(e.armed,false);assert.match(e.status,/stale or missing/);assert.equal(e.cmd.l,0);
});
test('negative age cannot conceal low voltage or accept a higher reading',()=>{
 const f=fixture(),e=f.e;e.arm(id,'bench',all);f.set({voltageAge:-10,voltage:12.5});assert.equal(e.phone.voltage,12);f.set({voltage:9.1});f.step(50);assert.equal(e.armed,false);assert.match(e.status,/Robot battery low/);
});
test('negative age without prior valid sample or across AR session cannot enable bench',()=>{
 const f=fixture(),e=f.e;f.set({session:'3'.repeat(32),voltageAge:-5});assert.equal(e.state().batteryReady,false);assert.throws(()=>e.arm(id,'bench',all));assert.equal(e.armed,false);
});
test('negative sonar age never hides closer obstacle or refreshes verification',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);e.manual(id,.65,.65,1);const old=e.sonarAt;f.set({sonarAge:-10,sonar:20});assert.equal(e.sonarAt,old);f.step(50);assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
});

test('single Start driving action claims and clears stopped, prepared hardware but never moves',()=>{
 const f=fixture(),e=f.e,verified={...all,clearArea:true};e.stop();e.releaseOwner(id);e.startDrive(other,verified);
 assert.equal(e.owner,other);assert.equal(e.armed,true);assert.equal(e.locked,false);assert.equal(e.cmd.l,0);
 assert.throws(()=>e.startDrive(id,verified));assert.equal(e.cmd.l,0);
});
test('single Start driving refuses actual bumper, insufficient sonar samples and unchecked preflight',()=>{
 for(const blocker of ['bumper','sonar','checks']){const f=fixture(),e=f.e,verified={...all,clearArea:true};e.stop();
 if(blocker==='bumper')f.set({bumper:true});
 if(blocker==='sonar'){e.sonarVerified=false;e.sonarSamples=[];}
 if(blocker==='checks')verified.loss=false;
 assert.throws(()=>e.startDrive(id,verified));assert.equal(e.armed,false);assert.equal(e.cmd.l,0);assert.equal(e.locked,true);}
});
test('first floor-braking pulse does not require prior braking, cannot record or hold-repeat and automatically disarms',()=>{
 const f=fixture(),e=f.e,verified={...all,clear:false,clearArea:true};
 assert.throws(()=>e.startDrive(id,verified));
 e.startDrive(id,verified,'floor-check');assert.equal(e.cmd.l,.65);assert.equal(e.mode,'floor-check');assert.equal(e.armed,true);
 assert.throws(()=>e.begin(id,'kitchen'));assert.throws(()=>e.manual(id,.65,.65,1));f.step(250);
 assert.equal(e.armed,false);assert.equal(e.cmd.l,0);assert.match(e.status,/verify the robot stopped safely/);
});
test('floor-braking pulse demands one metre clearance and stops on obstacle or lost phone',()=>{
 for(const blocker of [{sonar:80},{sonar:20},{enabled:false}]){const f=fixture(),e=f.e,verified={...all,clear:false,clearArea:true};
 if(blocker.sonar===80){f.set(blocker);assert.throws(()=>e.startDrive(id,verified,'floor-check'));assert.equal(e.armed,false);continue;}
 e.startDrive(id,verified,'floor-check');f.set(blocker);f.step(50);assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
 }
});

test('held manual floor input ramps gradually and decelerates without compounding on each sensor report',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);
 e.manual(id,.65,.65,1);assert.ok(Math.abs(e.cmd.l-.30)<1e-9);
 f.step(150);e.manual(id,.65,.65,2);assert.ok(e.cmd.l>.30&&e.cmd.l<.65);
 f.step(150);e.manual(id,.65,.65,3);assert.ok(e.cmd.l>.345&&e.cmd.l<.65);
 const before=e.cmd.l;
 f.step(150);e.poseSpeed=.40;e.manual(id,.65,.65,4);assert.ok(e.cmd.l<before);assert.equal(e.armed,true);
 const reduced=e.cmd.l;e.manual(id,.65,.65,5);assert.equal(e.cmd.l,reduced);
 e.release(id,6);assert.equal(e.cmd.l,0);assert.equal(e.manualDemand.l,0);
});
test('a single short-window AR speed spike immediately outputs zero but does not latch or replay released input',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);e.manual(id,.65,.65,1);
 f.set({pose:{x:.045,z:0,yaw:0}});f.step(50);
 assert.equal(e.cmd.l,0);assert.equal(e.armed,true);assert.equal(e.locked,false);
 e.manual(id,.65,.65,2);assert.equal(e.cmd.l,0);
 e.release(id,3);f.step(500);assert.equal(e.cmd.l,0);
 e.manual(id,.65,.65,4);assert.ok(e.cmd.l>0);
});
test('confirmed sustained speed above 0.65 m/s latches and held key cannot restart it',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);e.manual(id,.65,.65,1);
 for(let i=1;i<=7&&e.armed;i++){f.set({pose:{x:i*.05,z:0,yaw:0}});f.step(50);if(e.armed)e.manual(id,.65,.65,i+1);}
 assert.equal(e.armed,false);assert.equal(e.locked,true);assert.equal(e.cmd.l,0);
 assert.match(e.status,/Measured speed exceeded/);assert.throws(()=>e.manual(id,.65,.65,10),/Measured speed exceeded/);
});
test('front sonar at 46 cm gives a meaningful zero, not 2% motor output; 44 cm still latches',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);e.manual(id,.65,.65,1);
 for(let i=0;i<5;i++){f.step(150);e.manual(id,.65,.65,i+2);}
 const open=e.cmd.l;
 f.set({sonar:65});assert.ok(e.cmd.l<open);const slow=e.cmd.l;
 f.step(150);e.manual(id,.65,.65,8);assert.ok(e.cmd.l<=slow+1e-9);assert.equal(e.armed,true);
 f.set({sonar:46});e.manual(id,.65,.65,9);assert.equal(e.cmd.l,0);assert.match(e.speedGovernor,/Obstacle too close/);
 f.set({sonar:44});assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
 f.set({sonar:150});assert.throws(()=>e.manual(id,.65,.65,10));assert.equal(e.cmd.l,0);
});
test('stop preserves route draft and rearm requires explicit resume from same tracked position',()=>{
 const f=fixture(),e=f.e,verified={...all,clearArea:true};e.startDrive(id,verified);e.begin(id,'kitchen');f.step(100);f.set({pose:{x:.12,z:0,yaw:0}});f.step(100);
 e.stop();assert.equal(e.armed,false);assert.equal(e.mode,'idle');assert.ok(e.pausedRecord.points.length>=2);
 assert.throws(()=>e.resumeRecord(id));e.startDrive(id,{physical:true,clearArea:true});assert.equal(e.armed,true);assert.equal(e.record,null);e.resumeRecord(id);assert.equal(e.mode,'recording');assert.equal(e.pausedRecord,null);
 e.stop();f.set({session:'a'.repeat(32)});assert.equal(e.pausedRecord,null);assert.equal(e.commissioned,false);
});
test('paused draft cannot resume at a different pose or silently start a second recording',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,{...all,clearArea:true});e.begin(id,'kitchen');e.stop();f.step(100);f.set({pose:{x:.25,z:0,yaw:0}});f.step(200);e.startDrive(id,{physical:true,clearArea:true});
 assert.throws(()=>e.resumeRecord(id),/paused position/);assert.throws(()=>e.begin(id,'kitchen'),/Resume or discard/);e.discardRecord(id);assert.equal(e.pausedRecord,null);
});
test('commissioning remembers confirmed checks only for current hardware link and requires explicit adult/area confirmation',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,{...all,clearArea:true});e.stop();
 assert.throws(()=>e.startDrive(id,{physical:false,clearArea:true}));
 assert.throws(()=>e.startDrive(id,{physical:true,clearArea:false}));
 e.startDrive(id,{physical:true,clearArea:true});assert.equal(e.armed,true);f.set({usb:false});assert.equal(e.commissioned,false);assert.equal(e.armed,false);
});
test('sustained strong command with zero wheel RPM and no tracked progress is stopped',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);for(let i=1;i<=45&&e.armed;i++){e.manual(id,.65,.65,i);f.step(100);}
 assert.equal(e.armed,false);assert.equal(e.cmd.l,0);assert.match(e.status,/Wheels not moving/);
});
test('phone preview toggle leaves motion and tracking interlocks intact; rear lights brighten on release',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);e.aux(id,{preview:false});assert.equal(f.sent.at(-1).preview,false);
 e.manual(id,.65,.65,1);e.release(id,2);assert.equal(f.sent.at(-1).back,.8);assert.equal(f.sent.at(-1).l,0);
 f.step(1150);assert.notEqual(f.sent.at(-1).back,.8);
});
test('mission begins at regulated output, center stop stops autonomous delivery',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);e.routes.kitchen={session,points:[{x:0,z:0,yaw:0},{x:.35,z:0,yaw:0},{x:.7,z:0,yaw:0}]};
 for(let i=-7;i<=15;i++)for(let j=-7;j<=7;j++)e.grid.add((i+.5)*.15,(j+.5)*.15,'floor',0);
 e.mission(id,'kitchen');f.step(50);assert.equal(e.mode,'mission');assert.ok(Math.max(Math.abs(e.cmd.l),Math.abs(e.cmd.r))<=.4);e.release(id,1);assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
});
test('one-tap delivery is allowed only after commissioning, at route start, clear operator/floor and fresh depth',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,{...all,clearArea:true});e.stop('Normal completion',false);
 e.routes.kitchen={session,points:[{x:0,z:0,yaw:0},{x:.35,z:0,yaw:0},{x:.7,z:0,yaw:0}]};
 const checks={physical:true,clearArea:true};assert.throws(()=>e.dispatchMission(id,'kitchen',{physical:false,clearArea:true}));assert.equal(e.armed,false);
 f.set({depth:false});assert.throws(()=>e.dispatchMission(id,'kitchen',checks));assert.equal(e.armed,false);
 f.set({depth:true});f.step(100);e.dispatchMission(id,'kitchen',checks);assert.equal(e.mode,'mission');assert.equal(e.armed,true);e.stop();assert.throws(()=>e.dispatchMission(id,'kitchen',checks),/safety stop/);
});

test('rear running lights and turn indicators can be disabled without disabling braking or stop status',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);e.aux(id,{rearLight:false,turnLights:false,light:0});
 e.manual(id,.65,-.65,1);assert.equal(f.sent.at(-1).indicator,0);assert.equal(f.sent.at(-1).front,0);assert.equal(f.sent.at(-1).back,0);
 e.release(id,2);assert.equal(f.sent.at(-1).back,.8);f.step(1100);assert.equal(f.sent.at(-1).back,0);
 e.stop();assert.equal(f.sent.at(-1).status,'stop');assert.equal(f.sent.at(-1).l,0);
});

const rcChecks={physical:true,clearArea:true,direction:true,stop:true,loss:true};
test('Direct RC is independent of tracking and honors direction-specific sonar protection',()=>{
 const f=fixture(),e=f.e;f.set({tracking:false,sonar:150});e.stop('Previous speed stop.',true);
 assert.throws(()=>e.startDrive(id,{...rcChecks,clearArea:false},'rc'));assert.equal(e.locked,true);
 e.startDrive(id,rcChecks,'rc');assert.ok(e.rcManual);assert.equal(e.locked,false);
 e.manual(id,.8,.8,1);assert.ok(e.cmd.l>0);assert.equal(f.sent.at(-1).mode,'direct');
 f.set({sonar:100});assert.equal(e.armed,true);assert.match(e.status,/Front sonar/);assert.equal(f.sent.at(-1).l,0);
 e.manual(id,-.8,.8,2);assert.ok(e.cmd.r>0);e.release(id,3);
 f.set({sonar:null});e.manual(id,-.8,-.8,4);assert.ok(e.cmd.l<0);e.release(id,5);
 assert.throws(()=>e.manual(id,.8,.8,6),/Front sonar unavailable/);assert.equal(e.armed,true);assert.deepEqual(e.cmd,{l:0,r:0});
});
test('Direct RC requires matched Android, battery, USB and supervision',()=>{
 for(const blocker of [{directManualSupported:false},{rcPower80Supported:false},{voltage:8.9},{bumper:true},{usb:false}]){
  const f=fixture();f.set(blocker);assert.throws(()=>f.e.startDrive(id,rcChecks,'rc'));assert.equal(f.e.armed,false);
 }
});
test('Direct RC stops on bumper, USB, battery, phone control, capability or link/lease loss',()=>{
 for(const blocker of [{bumper:true},{usb:false},{voltage:8.9},{enabled:false},{directManualSupported:false},{rcPower80Supported:false}]){
  const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.manual(id,.8,.8,1);f.set(blocker);f.step(100);assert.equal(e.armed,false);assert.equal(e.rcManual,false);assert.equal(e.cmd.l,0);assert.throws(()=>e.manual(id,.8,.8,2));
 }
 for(const [updates,heart] of [[false,true],[true,false]]){const f=fixture();f.e.startDrive(id,rcChecks,'rc');f.e.manual(id,.8,.8,1);f.step(1200,updates,heart);assert.equal(f.e.armed,false);}
});
test('RC can teach without sonar commissioning, but cannot start autonomous playback',()=>{
 const f=fixture(),e=f.e;f.set({rcManualSupported:true,sonar:150});e.sonarVerified=false;e.nearSeen=false;
 e.startDrive(id,rcChecks,'rc');assert.equal(e.state().teachingReady,true);assert.equal(e.commissioned,false);
 e.begin(id,'kitchen');assert.equal(e.mode,'recording');e.manual(id,.8,.8,1);
 for(let i=1;i<=8;i++){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:0}});e.manual(id,.8,.8,i+1);}
 assert.equal(f.sent.at(-1).mode,'direct');e.release(id,10);e.save(id);assert.ok(e.routes.kitchen.points.length>=3);assert.equal(e.sonarVerified,false);
 assert.throws(()=>e.dispatchMission(id,'kitchen',rcChecks));assert.throws(()=>e.mission(id,'kitchen'));
 e.finishManual(id);assert.equal(e.armed,false);assert.equal(e.locked,false);assert.throws(()=>e.dispatchMission(id,'kitchen',rcChecks));
 assert.throws(()=>e.startDrive(id,{...all,sonar:false,clearArea:true},'floor'),/physical checks/);
 e.startDrive(id,{...all,clearArea:true},'floor');assert.equal(e.sonarVerified,true);assert.equal(e.cmd.l,0);
});
test('direct-teach to protected autonomous handoff follows recorded waypoints only after commissioning',()=>{
 const f=fixture(),e=f.e;e.sonarVerified=false;e.nearSeen=false;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');
 for(let i=1;i<=8;i++){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:0}});}
 e.save(id);e.finishManual(id);
 for(let i=7;i>=0;i--){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:0}});}
 assert.throws(()=>e.dispatchMission(id,'kitchen',rcChecks));
 f.step(300);assert.equal(e.sonarVerified,false);assert.equal(e.sonarLive,true);
 e.startDrive(id,{...all,clearArea:true},'floor');assert.equal(e.sonarVerified,true);
 for(let i=-7;i<=15;i++)for(let j=-7;j<=7;j++)e.grid.add((i+.5)*.15,(j+.5)*.15,'floor',0);
 e.dispatchMission(id,'kitchen',rcChecks);f.step(100);assert.equal(e.mode,'mission');assert.equal(f.sent.at(-1).mode,'auto');assert.ok(e.planned.length);
 for(let i=1;i<=8&&e.run;i++){f.step(400);f.set({pose:{x:i*.1,z:0,yaw:0}});}
 f.step(100);assert.equal(e.location,'kitchen');assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
});
test('V1 remains immutable when V2 outbound is recorded; opposite direction completes selected version',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');
 e.begin(id,'kitchen');for(let i=1;i<=8;i++){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:0}});}e.save(id);
 const v1=JSON.stringify(e.routes.kitchen);assert.equal(e.selectedVersion,1);
 e.begin(id,'home');for(let i=7;i>=0;i--){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:Math.PI}});}e.save(id);assert.equal(e.selectedVersion,1);
 e.begin(id,'kitchen');for(let i=1;i<=8;i++){f.step(300);f.set({pose:{x:i*.1,z:.1,yaw:0}});}e.save(id);assert.equal(e.selectedVersion,2);assert.equal(e.routeVersions.length,2);assert.equal(JSON.stringify(e.routeVersions[0].routes.kitchen),v1);assert.ok(!e.routes.home);
 e.selectVersion(id,1);assert.equal(JSON.stringify(e.routes.kitchen),v1);assert.ok(e.routes.home);
 e.manual(id,.8,.8,1);assert.throws(()=>e.selectVersion(id,2));e.release(id,2);e.selectVersion(id,2);assert.equal(e.cmd.l,0);
});
test('practice is explicit, version-specific, subject to live depth and tracks arrivals',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');for(let i=1;i<=8;i++){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:0}});}e.save(id);e.finishManual(id);
 for(let i=7;i>=0;i--){f.step(300);f.set({pose:{x:i*.1,z:0,yaw:0}});}
 e.startDrive(id,{...all,clearArea:true},'floor');
 for(let i=-7;i<=15;i++)for(let j=-7;j<=7;j++)e.grid.add((i+.5)*.15,(j+.5)*.15,'floor',0);
 assert.throws(()=>e.dispatchMission(id,'kitchen',rcChecks,2,true));f.set({depth:false});assert.throws(()=>e.dispatchMission(id,'kitchen',rcChecks,1,true));f.set({depth:true});f.step(100);
 e.dispatchMission(id,'kitchen',rcChecks,1,true);assert.equal(e.run.practice,true);assert.equal(e.run.version,1);
 for(let i=1;i<=8&&e.run;i++){f.step(400);f.set({pose:{x:i*.1,z:0,yaw:0}});}f.step(100);
 assert.equal(e.location,'kitchen');assert.equal(e.armed,false);assert.deepEqual(e.state().versions[0].practice.kitchen,{attempts:1,arrivals:1,last:'arrived'});
});
test('autonomous sonar commissioning accepts regular fresh reports and measured confirmation, never stale or missing data',()=>{
 const f=fixture(),e=f.e;e.sonarVerified=false;e.nearSeen=false;f.step(200);assert.ok(e.sonarLive);assert.throws(()=>e.startDrive(id,{...all,sonar:false,clearArea:true},'floor'));e.startDrive(id,{...all,clearArea:true},'floor');assert.ok(e.sonarVerified);e.stop();
 f.set({usb:false});f.set({usb:true,sonarAge:2000});assert.equal(e.sonarLive,false);assert.throws(()=>e.startDrive(id,{...all,clearArea:true},'floor'));assert.equal(e.armed,false);
});
test('map-first planning uses only known clear cells; never moves until explicit autonomous dispatch',()=>{
 const f=fixture(),e=f.e;f.step(100);
 assert.throws(()=>e.planOnMap(id,'kitchen',[{x:1,z:0}]),/No known-clear path/);
 for(let i=-6;i<=18;i++)for(let j=-6;j<=6;j++)e.grid.add((i+.5)*.15,(j+.5)*.15,'floor',0);
 e.planOnMap(id,'kitchen',[{x:1,z:0},{x:1.65,z:.3}]);assert.equal(e.armed,false);assert.equal(e.cmd.l,0);assert.ok(e.mapDraft.points.length>3);
 assert.throws(()=>e.startDrive(id,rcChecks,'rc'),/map plan/);e.saveMapRoute(id);assert.equal(e.selectedVersion,1);assert.ok(e.routes.kitchen.points.length>3);assert.equal(e.armed,false);assert.equal(e.mapDraft,null);
});
test('map plan is rejected if depth is lost, a mapped obstacle appears, or the robot moves',()=>{
 for(const failure of ['depth','obstacle','moved']){
  const f=fixture(),e=f.e;for(let i=-6;i<=18;i++)for(let j=-6;j<=6;j++)e.grid.add((i+.5)*.15,(j+.5)*.15,'floor',0);
  e.planOnMap(id,'kitchen',[{x:1,z:0}]);if(failure==='depth')f.set({depth:false});if(failure==='obstacle')e.grid.add(.45,0,'obstacle',0);if(failure==='moved'){f.step(300);f.set({pose:{x:.2,z:0,yaw:0}});}
  assert.throws(()=>e.saveMapRoute(id));assert.equal(e.armed,false);assert.equal(e.cmd.l,0);assert.equal(e.routeVersions.length,0);
 }
});
test('RC25 recording holds on transient sensors but hard faults disarm and never resume motion',()=>{
 for(const blocker of [{tracking:false},{sonarAge:999},{bumper:true},{usb:false}]){
  const f=fixture(),e=f.e;e.sonarVerified=false;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');e.manual(id,.8,.8,1);
  f.step(100);f.set(blocker);const recoverable=blocker.tracking===false||!!blocker.sonarAge;assert.equal(e.armed,recoverable);assert.equal(e.locked,!recoverable);assert.equal(e.cmd.l,0);assert.ok(e.pausedRecord);assert.equal(e.record,null);
  assert.throws(()=>e.resumeRecord(id));
 }
});
test('RC teaching requires tracking and fresh sonar at start, and stationary commands before finishing manual',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');f.set({tracking:false});assert.equal(e.armed,true);assert.throws(()=>e.begin(id,'kitchen'));
 f.set({tracking:true,sonarAge:999});assert.throws(()=>e.begin(id,'kitchen'));
 f.set({sonarAge:0});e.manual(id,.8,.8,1);assert.throws(()=>e.begin(id,'kitchen'));assert.throws(()=>e.finishManual(id));e.release(id,2);
 e.begin(id,'kitchen');assert.throws(()=>e.finishManual(id));
});
test('RC recording invalidates draft and stored routes on a camera position jump',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');e.manual(id,.8,.8,1);
 f.step(100);f.set({pose:{x:2,z:0,yaw:0},captureTime:e.speedHistory.at(-1).t+100});
 assert.equal(e.armed,false);assert.equal(e.locked,true);assert.equal(e.record,null);assert.equal(e.pausedRecord,null);assert.deepEqual(e.routes,{});
});
test('RC recording can resume the same paused route at its last pose after explicit start',()=>{
 const f=fixture(),e=f.e;e.sonarVerified=false;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');f.step(300);f.set({pose:{x:.12,z:0,yaw:0}});e.stop();
 assert.ok(e.pausedRecord);e.startDrive(id,rcChecks,'rc');e.resumeRecord(id);assert.equal(e.mode,'recording');assert.equal(e.pausedRecord,null);
});

test('RC reaches and maintains 80% on held arrows regardless of reported encoder motion; release stops immediately',()=>{
 const f=fixture(),e=f.e;f.set({rcManualSupported:true,sonar:150,rpm:[133,153]});e.startDrive(id,rcChecks,'rc');
 assert.throws(()=>e.manual(id,.9,.9,1));
 e.manual(id,.8,.8,2);assert.ok(Math.abs(e.cmd.l-.65)<1e-9);
 for(let i=3;i<42;i++){f.step(100);e.manual(id,.8,.8,i);if(i>=4)assert.ok(Math.abs(e.cmd.l-.8)<1e-9);assert.equal(e.armed,true);}
 assert.equal(f.sent.at(-1).mode,'direct');assert.equal(f.sent.at(-1).l,.8);
 e.release(id,42);assert.equal(e.cmd.l,0);assert.equal(f.sent.at(-1).l,0);
 e.manual(id,-.8,.8,43);f.step(100);e.manual(id,-.8,.8,44);f.step(100);e.manual(id,-.8,.8,45);
 assert.deepEqual(e.cmd,{l:-.8,r:.8});e.release(id,46);assert.equal(e.cmd.l,0);
});
test('Physical RC12 stop trace: 0.67 m/s with RPM -1100/-1177 during turn, then tracking loss; direct command continues while held',()=>{
 const f=fixture(),e=f.e;f.set({rpm:[-1100,-1177]});e.startDrive(id,rcChecks,'rc');
 const t0=e.speedHistory.at(-1).t;
 for(let i=1;i<=5;i++){e.manual(id,-.8,.8,i);f.step(100,false);f.set({captureTime:t0+i*100,pose:{x:i*.067,z:0,yaw:i*.001745}});}
 assert.equal(e.cmd.r,.8);assert.equal(e.armed,true);assert.ok(e.poseSpeed>.65);
 f.set({tracking:false,rpm:[0,0]});
 for(let i=6;i<=45;i++){f.step(100);e.manual(id,-.8,.8,i);assert.equal(e.cmd.r,.8);}
 e.release(id,46);assert.equal(e.cmd.r,0);assert.equal(e.armed,true);
});
test('Physical RC12 1.09 m/s with zero RPM, invalid samples and position jump do not cut direct manual; map invalidates',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');const t0=e.speedHistory.at(-1).t;
 for(let i=1;i<=5;i++){e.manual(id,.8,.8,i);f.step(100,false);f.set({captureTime:t0+i*100,pose:{x:i*.109,z:0,yaw:0}});}
 assert.ok(e.armed);assert.equal(e.cmd.l,.8);assert.ok(e.poseSpeed>1);
 e.routes.kitchen={session,points:[{x:0,z:0,yaw:0},{x:.7,z:0,yaw:0}]};
 f.set({captureTime:t0+600,pose:{x:1.2,z:0,yaw:0}});assert.equal(e.armed,true);assert.equal(e.cmd.l,.8);assert.deepEqual(e.routes,{});
 f.set({captureTime:t0+400});assert.equal(e.armed,true);assert.equal(e.cmd.l,.8);
 f.set({bumper:true});assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
});
test('RC status distinguishes expired hold input from sensor governor without extending the deadman deadline',()=>{
 const f=fixture(),e=f.e;f.set({rcManualSupported:true});e.startDrive(id,rcChecks,'rc');e.manual(id,.65,.65,1);f.step(350);assert.equal(e.cmd.l,0);assert.match(e.speedGovernor,/input expired/);assert.ok(e.armed);
});
test('bursty Wi-Fi delivery uses phone capture intervals rather than arrival gaps',()=>{
 const f=fixture(),e=f.e;f.set({rcManualSupported:true,rpm:[150,150]});
 const t0=e.speedHistory.at(-1).t;e.arm(id,'floor',all);e.manual(id,.65,.65,1);
 // 4 cm of real motion per 100 ms is 0.4 m/s, even if packets arrive 10 ms apart.
 for(let i=1;i<=7;i++){f.step(10);f.set({captureTime:t0+i*100,pose:{x:i*.04,z:0,yaw:0}});assert.ok(e.armed);assert.ok(Math.abs(e.poseSpeed-.4)<1e-8||e.poseSpeed<.4);e.manual(id,.65,.65,i+1);}
 assert.equal(e.lastMotionStop,null);
 e.release(id,9);assert.equal(e.cmd.l,0);
});
test('anchored real sustained overspeed is still stopped and evidence survives subsequent stationary samples',()=>{
 const f=fixture(),e=f.e;f.set({rcManualSupported:true,rpm:[215,220]});const t0=e.speedHistory.at(-1).t;e.arm(id,'floor',all);e.manual(id,.65,.65,1);
 for(let i=1;e.armed&&i<9;i++){f.step(10);f.set({captureTime:t0+i*100,pose:{x:i*.09,z:0,yaw:i*.1}});if(e.armed)e.manual(id,.65,.65,i+1);}
 assert.equal(e.armed,false);assert.equal(e.cmd.l,0);assert.equal(e.lastMotionStop.reason,'overspeed');assert.ok(e.lastMotionStop.speed>.65);assert.ok(e.lastMotionStop.angular>0);assert.ok(e.lastMotionStop.anchored);
 const captured={...e.lastMotionStop};f.step(100);assert.deepEqual(e.lastMotionStop,captured);assert.equal(e.state().lastMotionStop.reason,'overspeed');
});
test('a position jump still invalidates routes and preserves actual triggering camera displacement',()=>{
 const f=fixture(),e=f.e;f.set({rcManualSupported:true,rpm:[100,100]});const t0=e.speedHistory.at(-1).t;e.arm(id,'floor',all);e.manual(id,.65,.65,1);
 f.set({captureTime:t0+100,pose:{x:.5,z:0,yaw:.2}});assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
 assert.equal(e.lastMotionStop.reason,'position-jump');assert.equal(e.lastMotionStop.delta,.5);assert.equal(e.lastMotionStop.seconds,.1);
});

test('Direct RC 100cm cutoff stops forward curves, requires a fresh release before driving again, and permits reverse',()=>{
 const f=fixture(),e=f.e;f.set({sonar:150});e.startDrive(id,rcChecks,'rc');
 e.manual(id,.65,.8,1);f.step(100);e.manual(id,.65,.8,2);f.step(100);e.manual(id,.65,.8,3);
 assert.deepEqual(e.cmd,{l:.65,r:.8});
 f.set({sonar:101});assert.equal(e.cmd.r,.8);
 f.set({sonar:100});assert.deepEqual(e.cmd,{l:0,r:0});assert.equal(e.armed,true);
 f.set({sonar:150});assert.throws(()=>e.manual(id,.65,.8,4),/release the arrows/);assert.equal(e.cmd.r,0);
 e.release(id,5);e.manual(id,.65,.8,6);assert.ok(e.cmd.r>0);
 f.set({sonar:99});assert.deepEqual(e.cmd,{l:0,r:0});assert.throws(()=>e.manual(id,.8,.65,7),/100 cm/);
 e.manual(id,-.65,-.8,8);assert.ok(e.cmd.l<0&&e.cmd.r<0);e.release(id,9);
});

test('RC15 observed 98cm blocks default forward but 75cm requires explicit verified braking choice',()=>{
 const f=fixture(),e=f.e;f.set({sonar:98});e.startDrive(id,rcChecks,'rc');
 assert.throws(()=>e.manual(id,.8,.8,1),/100 cm/);assert.equal(e.armed,true);assert.equal(e.cmd.l,0);
 e.release(id,2);e.stop();
 assert.throws(()=>e.startDrive(id,{...rcChecks,frontStop:75},'rc'),/Verify actual stopping distance/);
 e.startDrive(id,{...rcChecks,frontStop:75,shorterBrakingVerified:true},'rc');assert.equal(e.state().rcFrontStop,75);
 e.manual(id,.8,.8,3);f.step(100);e.manual(id,.8,.8,4);f.step(100);e.manual(id,.8,.8,5);assert.equal(e.cmd.l,.8);
 f.set({sonar:75});assert.equal(e.cmd.l,0);assert.equal(e.armed,true);assert.throws(()=>e.manual(id,.8,.8,6),/75 cm/);
 e.release(id,7);e.manual(id,-.8,-.8,8);assert.ok(e.cmd.l<0);
});
test('RC15 lost link clears active drive and only new explicit Mac Start permits motion',()=>{
 const f=fixture(),e=f.e;f.set({sonar:150});e.startDrive(id,rcChecks,'rc');e.manual(id,.8,.8,1);
 e.disconnect();assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
 e.newPhone();f.report();assert.equal(e.armed,false);assert.equal(e.cmd.l,0);
 assert.throws(()=>e.manual(id,.8,.8,2));e.startDrive(id,rcChecks,'rc');assert.equal(e.cmd.l,0);
 e.manual(id,.8,.8,3);assert.ok(e.cmd.l>0);
});

test('RC16 shorter indoor clearances are opt-in with verified braking; 30 and disabled are rejected',()=>{
 for(const stop of [45,60]){
  const f=fixture(),e=f.e;f.set({sonar:72});
  assert.throws(()=>e.startDrive(id,{...rcChecks,frontStop:stop},'rc'),/Verify actual stopping distance/);
  e.startDrive(id,{...rcChecks,frontStop:stop,shorterBrakingVerified:true},'rc');
  e.manual(id,.8,.65,1);assert.ok(e.cmd.l>0);
  f.set({sonar:stop});assert.deepEqual(e.cmd,{l:0,r:0});assert.equal(e.armed,true);
  e.release(id,2);e.manual(id,-.8,-.8,3);assert.ok(e.cmd.l<0);
 }
 for(const stop of [0,30,44]){
  const f=fixture();assert.throws(()=>f.e.startDrive(id,{...rcChecks,frontStop:stop,shorterBrakingVerified:true},'rc'),/supported front clearance/);
 }
});

test('RC19 last-known pose is display-only and resume is gated by recovered position',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');
 f.step(200);f.set({pose:{x:.15,z:0,yaw:0}});
 f.set({tracking:false});assert.equal(e.state().pose,null);assert.deepEqual(e.state().lastKnownPose,{x:.15,z:0,yaw:0});
 assert.equal(e.state().depthFresh,false);assert.equal(e.state().resumeReady,false);assert.ok(e.pausedRecord);
 assert.equal(e.armed,true);f.step(500);f.set({pose:{x:.5,z:0,yaw:0},tracking:true});assert.equal(e.state().resumeReady,false);
 assert.throws(()=>e.resumeRecord(id),/paused position/);
 f.step(500);f.set({pose:{x:.15,z:0,yaw:0}});f.step(500);assert.equal(e.mode,'recording');assert.equal(e.pausedRecord,null);assert.deepEqual(e.cmd,{l:0,r:0});
});
test('RC19 can explicitly switch stationary protected floor to direct RC without auto-motion',()=>{
 const f=fixture(),e=f.e;e.arm(id,'floor',all);e.manual(id,.65,.65,1);
 assert.throws(()=>e.finishManual(id));e.release(id,2);e.finishManual(id);assert.equal(e.armed,false);
 assert.deepEqual(e.cmd,{l:0,r:0});e.startDrive(id,rcChecks,'rc');assert.equal(e.rcManual,true);assert.deepEqual(e.cmd,{l:0,r:0});
});

test('RC22 routine close sonar stops motor output but keeps the same route open, even through a long wait and detour',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');
 const draft=e.record;f.step(300);f.set({pose:{x:.15,z:0,yaw:0}});e.manual(id,.8,.8,1);
 f.set({sonar:40});assert.deepEqual(e.cmd,{l:0,r:0});assert.equal(e.record,draft);assert.equal(e.mode,'recording');
 e.record.started-=181000;f.step(300);assert.equal(e.record,draft);assert.equal(e.armed,true);
 assert.throws(()=>e.manual(id,.8,.8,2));e.release(id,3);
 e.manual(id,-.8,-.8,4);assert.ok(e.cmd.l<0);f.step(300);f.set({pose:{x:.15,z:.15,yaw:.3}});e.release(id,5);
 f.set({sonar:150});e.manual(id,.8,.8,6);assert.ok(e.cmd.l>0);
 for(let i=1;i<=5;i++){f.step(250);f.set({pose:{x:.15+i*.15,z:.15,yaw:.3}});}
 e.release(id,7);assert.equal(e.record,draft);e.save(id);assert.equal(e.selectedVersion,1);assert.ok(e.routes.kitchen.points.some(p=>p.z===.15));
});
test('RC25 stale sonar retains V1 and resumes capture without rearming or motion',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');f.step(300);f.set({pose:{x:.15,z:0,yaw:0}});f.step(500);
 const points=e.record.points;e.manual(id,.8,.8,1);f.set({sonarAge:999});assert.equal(e.armed,true);assert.equal(e.pausedRecord.points,points);assert.equal(e.pausedRecord.autoContinue,true);const before=f.sent.length;
 f.set({sonarAge:0});f.step(500);assert.equal(e.armed,true);assert.equal(e.mode,'recording');assert.equal(e.record.points,points);assert.equal(e.record.version,1);assert.ok(f.sent.slice(before).every(c=>c.l===0&&c.r===0));
});
test('RC22 protected floor obstacle holds a draft, never rearms automatically, and reuses V1 after deliberate restart',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,{...all,clearArea:true});e.begin(id,'kitchen');f.step(300);f.set({pose:{x:.15,z:0,yaw:0}});f.step(500);e.manual(id,.65,.65,1);
 f.set({sonar:20});assert.equal(e.armed,false);assert.equal(e.pausedRecord.autoContinue,true);f.set({sonar:150});f.step(500);assert.equal(e.armed,false);
 e.startDrive(id,{physical:true,clearArea:true});assert.equal(e.mode,'recording');assert.equal(e.record.version,1);assert.deepEqual(e.cmd,{l:0,r:0});
});
test('RC24 saves only verified paused points without claiming current position',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');
 for(let i=1;i<=6;i++){f.step(300);f.set({pose:{x:i*.15,z:0,yaw:0}});}f.step(500);
 const points=e.record.points.map(p=>({...p}));f.set({sonarAge:999});assert.equal(e.armed,true);assert.equal(e.state().pausedSaveReady,true);
 f.set({tracking:false});assert.equal(e.state().pausedSaveReady,false);assert.throws(()=>e.save(id));
 f.set({tracking:true,pose:{x:1.2,z:0,yaw:0}});f.step(500);assert.equal(e.state().pausedSaveReady,true);e.save(id);assert.deepEqual(e.routes.kitchen.points,points);assert.equal(e.location,'unknown');assert.equal(e.armed,false);assert.equal(e.pausedRecord,null);
});
test('RC22 explicit STOP while a sensor draft is held cancels automatic continuation',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.begin(id,'kitchen');f.step(300);f.set({sonarAge:999});assert.equal(e.pausedRecord.autoContinue,true);
 e.stop();assert.equal(e.pausedRecord.autoContinue,false);f.set({sonarAge:0});f.step(500);e.startDrive(id,rcChecks,'rc');f.step(500);assert.equal(e.mode,'idle');assert.ok(e.pausedRecord);assert.deepEqual(e.cmd,{l:0,r:0});
});

test('RC25 phone-local obstacle hold keeps session armed and requires a new input',()=>{
 const f=fixture(),e=f.e;e.startDrive(id,rcChecks,'rc');e.manual(id,.8,.8,1);f.set({directHold:true});assert.equal(e.armed,true);assert.deepEqual(e.cmd,{l:0,r:0});
 f.set({directHold:false});f.step(300);assert.deepEqual(e.cmd,{l:0,r:0});assert.throws(()=>e.manual(id,.8,.8,2),/release/i);e.release(id,3);e.manual(id,.8,.8,4);assert.ok(e.cmd.l>0);
});
