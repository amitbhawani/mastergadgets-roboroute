import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmark} from '../scripts/room-benchmark.mjs';
import {RobotEngine} from '../engine.mjs';
import {LOCAL_FRAME} from '../local-map-frame.mjs';
import {wrap,dist} from '../navigation.mjs';
// The supplied survey and movement response are synthetic. Report failures
// explicitly. Never lower clearance or change the success radius between cases.
for(const [range,nearFloor,arrives,deadband] of [[.61,.40,true,0],[1.85,.40,false,0],[1.85,.32,true,0],[1.85,.32,false,.75]]){
test('furnished room, forward view starts at '+nearFloor+' m, handoff below '+range+' m, deadband '+deadband+', expect '+(arrives?'arrival':'safe stop'),()=>{
 const id='9'.repeat(32),sent=[];
 let now=0,n=0,cmd={l:0,r:0},started=false;
 const e=new RobotEngine({now:()=>now,send:c=>{sent.push(c);cmd=c;}});
 const checks={supervised:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true};
 const report=(p,w)=>{
  now+=100;if(e.owner===id)e.heartbeat(id);
  e.report({session:'d'.repeat(32),seq:++n,usb:true,enabled:true,board:'RTR_520',parts:['s','v','b','wf','wb'],rpmAge:0,rpmCaptureMs:now,rpm:[cmd.l,cmd.r].map(m=>Math.abs(m)<deadband?0:m*50),sonar:w.sonar(p),sonarAge:0,sonarSample:n,voltage:12,voltageAge:0,tracking:true,pose:{...p},poseAge:0,poseCaptureMs:now,markerlessSupported:true,persistentRequested:true,anchoredPoseSupported:true,mapFrame:LOCAL_FRAME,landmarkState:'local-tracking',mapNavigationSupported:true,depthSupported:true,depthState:'ready',depthAge:0,depthId:n,points:w.depth(p,{dropEvery:13,frame:n}),directManualSupported:true,rcPower80Supported:true});e.tick();
 };
 e.newPhone();
 let autonomous=false,stopped=false,finish=null;
 const stats=benchmark((p,w,home,last)=>{
  if(autonomous)return;
  if(!started){
   for(let i=0;i<10;i++)report(home,w);
   e.confirmLocalMap(id,'create');for(let i=0;i<7;i++)report(home,w);
   e.startDrive(id,checks,'rc');started=true;
  }
  report(p,w);
  if(last&&dist(p,home)<=range){
   assert.ok(e.armed,e.status);
   for(let i=0;i<7;i++)report(p,w);
   e.finishManual(id);
   e.homeNav.begin(id,'point',checks,'home');
   autonomous=true;
   const actual={...p};
   for(let i=0;i<160&&e.homeNav.active;i++){
    actual.yaw=wrap(actual.yaw+(cmd.l-cmd.r)*.035);
    const step=Math.max(Math.abs(cmd.l),Math.abs(cmd.r))<deadband?0:(cmd.l+cmd.r)*.0125;
    actual.x+=Math.cos(actual.yaw)*step;actual.z+=Math.sin(actual.yaw)*step;
    assert.equal(w.collides(actual,.32),false);
    report(actual,w);
   }
   stopped=!e.armed&&!cmd.l&&!cmd.r;finish=dist(actual,home);
   console.log('Home experiment',e.status,finish);
  }
 },nearFloor);
 assert.ok(stats.fraction>.9&&stats.missed>0);assert.equal(stats.objects,3);assert.equal(stats.falseFree,0);
 assert.ok(autonomous&&stopped,e.status);
 if(arrives){assert.ok(finish<.16,e.status);assert.equal(e.location,'home');}
 else{assert.ok(finish>.16);assert.notEqual(e.location,'home');assert.match(e.status,/freshly verified|progress|stationary|stall|encoder/i);}
 assert.ok(sent.some(c=>c.mode==='map-nav'&&c.l>0));
});
}
