import test from 'node:test';import assert from 'node:assert/strict';
import {RobotEngine} from '../engine.mjs';import {Simulator} from '../simulator.mjs';
const checks={supervised:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true};
function rig(realistic=false){
 let now=0,sim;const e=new RobotEngine({now:()=>now,live:false,send:c=>sim?.command(c)});
 sim=new Simulator(e,{realistic,idealObstacle:{x0:.81,x1:1.16,z0:-.17,z1:.17}});e.newPhone();const id='a'.repeat(32);
 const tick=()=>{now+=100;sim.tick();e.tick();};
 for(let i=0;i<8;i++)tick();e.claim(id);e.confirmMap(id);
 if(!realistic){e.homeNav.plan(id,{x:1.65,z:0});e.homeNav.saveTarget(id,'kitchen');}
 const run=()=>{let i=0;while(e.homeNav.active&&i++<1800){e.heartbeat(id);tick();}assert.equal(e.homeNav.active,null);return e.homeNav.last;};
 return {e,sim,id,tick,run};
}
test('preview simulator: actual kitchen arrival and return',()=>{
 const {e,id,tick,run}=rig();e.homeNav.begin(id,'point',checks,'kitchen');assert.match(run().reason,/Destination reached/);
 for(let i=0;i<6;i++){e.heartbeat(id);tick();}
 e.homeNav.begin(id,'point',checks,'home');assert.match(run().reason,/Destination reached/);
 assert.ok(Math.hypot(e.pose.x,e.pose.z)<.16);
});
test('preview simulator: introduced obstacle produces actual alternative path and arrives',()=>{
 const {e,id,sim,tick,run}=rig();e.homeNav.begin(id,'point',checks,'kitchen');
 for(let i=0;i<10;i++){e.heartbeat(id);tick();}
 sim.obstacle(true);const result=run();assert.match(result.reason,/Destination reached/);assert.ok(result.replans>=1);
});
test('preview simulator: forward camera blind footprint refuses autonomous start',()=>{
 const {e,id}=rig(true);assert.equal(e.homeNav.state(e.now()).localClear,false);assert.throws(()=>e.homeNav.begin(id,'survey',checks),/footprint|depth|sonar/);
});
