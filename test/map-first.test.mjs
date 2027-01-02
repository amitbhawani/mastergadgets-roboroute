import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {Grid,CELL,dist,wrap} from '../navigation.mjs';
import {planPoint,planFrontier,freshProfile,liveClear,liveSegment,cellKey,sonarRisk} from '../map-first.mjs';
import {RobotEngine} from '../engine.mjs';import {RouteStore,HOME_FRAME} from '../route-store.mjs';
const id='a'.repeat(32),session='1'.repeat(32),origin={x:.075,z:.075,yaw:0};
const checks={supervised:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true};
const route=[origin,{x:.475,z:.075,yaw:0},{x:.875,z:.075,yaw:0}];
function observed(radius=5,block=false,center=origin){
 const a=[];for(let i=-12;i<=38;i++)for(let j=-14;j<=14;j++){const x=(i+.5)*CELL,z=(j+.5)*CELL;if(Math.hypot(x-center.x,z-center.z)>radius)continue;
 const obs=block&&x>.95&&x<1.45&&Math.abs(z)<.40;a.push([x,z,obs?'obstacle':'floor']);}return a;
}
function fixture(t,{range=5,versions=true}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-map-first-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const store=new RouteStore(path.join(dir,'routes.json'));
 if(versions){const routes={kitchen:{session,points:route}};store.savePersistent(HOME_FRAME,session,routes,new Grid(),{versions:[{id:1,routes},{id:2,routes}],selectedVersion:2},[]);}
 let now=0,n=0,p={...origin},cmd={l:0,r:0},blocked=false,sonar=250;const sent=[],positions=[];
 const e=new RobotEngine({store,now:()=>now,send:c=>{cmd=c;sent.push(c);}});e.claim(id);e.newPhone();
 function report(extra={},advance=false,beat=true){
  now+=100;if(advance){p.yaw=wrap(p.yaw+(cmd.l-cmd.r)*.035);const v=(cmd.l+cmd.r)*.0125;p.x+=Math.cos(p.yaw)*v;p.z+=Math.sin(p.yaw)*v;positions.push({...p});}
  if(beat)e.heartbeat(id);
  e.report({seq:++n,session,enabled:true,usb:true,board:'RTR_520',parts:['s','v','b','wf','wb'],sonar,sonarSample:n,sonarAge:0,voltage:12.1,voltageAge:0,rpm:[cmd.l*70,cmd.r*70],rpmAge:0,rpmCaptureMs:now,tracking:true,pose:{...p},poseAge:0,poseCaptureMs:now,anchoredPoseSupported:true,persistentRequested:true,mapFrame:HOME_FRAME,landmarkState:'landmark-locked',depthSupported:true,depthState:'ready',depthId:n,depthAge:0,points:observed(range,blocked,p),phoneBattery:80,mapNavigationSupported:true,directManualSupported:true,rcPower80Supported:true,...extra});e.tick();
 }
 report();e.confirmMap(id);for(let i=0;i<6;i++)report();return {e,report,store,sent,positions,get pose(){return p;},set blocked(v){blocked=v;},set sonar(v){sonar=v;}};
}
test('global frontier beyond RC26 2m radius, boundary and unknown enforced',()=>{
 const g=new Grid(.32),p=freshProfile(origin,5);g.evidence(observed(5),100);
 const f=planFrontier(g,origin,p,new Set());assert.ok(f.path?.length>3);assert.ok(f.path.every(q=>dist(q,p.origin)+.32<=5));
 assert.ok(planPoint(g,origin,{x:3.075,z:.075},p,new Set()));assert.equal(planPoint(g,origin,{x:5.9,z:0},p,new Set()),null);
 assert.equal(planPoint(new Grid(),origin,{x:1,z:0},p,new Set()),null);
 assert.equal(liveClear(g,origin,p,new Set(),5200),false);
});
test('new obstacle induces real alternative global path, never through occupied cells',()=>{
 const g=new Grid(),p=freshProfile(origin,5),goal={x:3.075,z:.075};g.evidence(observed(5,false),100);
 const before=planPoint(g,origin,goal,p,new Set());g.evidence(observed(5,true),300);
 const after=planPoint(g,origin,goal,p,new Set());assert.ok(before&&after);assert.ok(after.some(q=>Math.abs(q.z)>.75));assert.notDeepEqual(before,after);
 for(const q of after)assert.ok(liveClear(g,q,p,new Set(),300));
 const risk=sonarRisk(origin,100,.32);assert.ok(risk.size>0);assert.ok(!risk.has(cellKey(origin)));
});
test('map pins and selected radius persist independently of V1/V2',t=>{
 const f=fixture(t);const {e,store}=f;e.homeNav.configure(id,10);e.homeNav.plan(id,{x:2.075,z:.075});e.homeNav.saveTarget(id,'kitchen');
 const nav=store.loadHomeNavigation();assert.equal(nav.radius,10);assert.equal(nav.targets.kitchen.x,2.075);assert.deepEqual(store.loadPersistent(HOME_FRAME,session,1000).versions.map(v=>v.id),[1,2]);
 const restored=new RobotEngine({store,now:()=>1000});restored.homeNav.restore();assert.deepEqual(restored.homeNav.profile,nav);
});
test('actual simulated point mission with no recorded routes: steering, tracked arrival, zero output',t=>{
 const f=fixture(t,{versions:false});const {e,report,sent}=f;e.homeNav.plan(id,{x:1.575,z:.075});e.homeNav.saveTarget(id,'kitchen');e.homeNav.begin(id,'point',checks,'kitchen');
 for(let i=0;i<850&&e.homeNav.active;i++)report({},true);
 assert.equal(e.homeNav.active,null,e.status);assert.match(e.status,/Destination reached/,e.status);assert.ok(dist(f.pose,{x:1.575,z:.075})<.18);assert.equal(sent.at(-1).l,0);assert.equal(sent.at(-1).r,0);assert.equal(e.routeVersions.length,0);
});
test('simulated survey sends movement, accumulates new observations, survives stop and preserves V1/V2',t=>{
 const f=fixture(t,{range:1.85});const {e,report,store,sent}=f;const before=e.grid.cells.size;e.homeNav.configure(id,5);e.homeNav.begin(id,'survey',checks);
 for(let i=0;i<1400&&e.homeNav.active&&e.homeNav.active.meters<3.0;i++)report({},true);
 assert.ok((e.homeNav.active?.meters??e.homeNav.last?.meters??0)>=3,'survey must travel at least 3 m in the software model');
 assert.ok(sent.some(c=>c.mode==='map-nav'&&c.l!==0));assert.ok(e.grid.cells.size>before,'map should grow as simulated sensor moves');
 if(e.homeNav.active)e.homeNav.stop(id);assert.equal(e.armed,false);assert.deepEqual(store.loadPersistent(HOME_FRAME,session,1000).versions.map(v=>v.id),[1,2]);
});
test('map mission sensor loss, bumper, stale depth and bad boundary refuse driving',t=>{
 const f=fixture(t);const {e,report,sent}=f;e.homeNav.plan(id,{x:1.575,z:.075});assert.throws(()=>e.homeNav.begin(id,'point',{...checks,physical:false}));e.homeNav.begin(id,'point',checks);report({},true);report({depthState:'floor-not-recognized',points:[]},true);
 assert.equal(e.armed,false);assert.deepEqual(e.cmd,{l:0,r:0});assert.equal(sent.at(-1).mode,'disarmed');
});
test('map mission local unknown cannot be authorized by historical observations',t=>{
 const f=fixture(t);const {e}=f;e.homeNav.plan(id,{x:1.575,z:.075});e.historyGrid=e.grid;e.grid=new Grid(.32);
 assert.throws(()=>e.homeNav.begin(id,'point',checks),/footprint/);assert.equal(e.armed,false);
});
test('simulated point mission replans around a new blocked corridor and reaches pin',t=>{
 const f=fixture(t);const {e,report,positions}=f;const dest={x:2.675,z:.075};e.homeNav.plan(id,dest);e.homeNav.begin(id,'point',checks);
 for(let i=0;i<20&&e.homeNav.active;i++)report({},true);
 f.blocked=true;
 for(let i=0;i<1600&&e.homeNav.active;i++)report({},true);
 assert.match(e.status,/Destination reached/,e.status);assert.ok(dist(f.pose,dest)<.18);
 assert.ok(e.homeNav.last.replans>0,'expected new plan');
 assert.ok(positions.some(p=>Math.abs(p.z)>.7),'expected detour');
 for(const p of positions)assert.ok(!(p.x>1.0&&p.x<1.4&&Math.abs(p.z)<.38),'synthetic obstacle collision');
});

test('controller release immediately stops map autonomy',t=>{
 const f=fixture(t);const {e,report,sent}=f;e.homeNav.plan(id,{x:1.575,z:.075});e.homeNav.begin(id,'point',checks);report({},true);e.release(id,1);assert.equal(e.armed,false);assert.equal(e.homeNav.active,null);assert.equal(sent.at(-1).l,0);
});
test('point mission does not blindly traverse unknown or a fully blocked corridor',t=>{
 const f=fixture(t);const {e,report,sent}=f;e.homeNav.plan(id,{x:2.675,z:.075});e.homeNav.begin(id,'point',checks);
 for(let i=0;i<15;i++)report({},true);
 for(let i=0;i<100&&e.homeNav.active;i++){const pts=observed(5).map(q=>q[0]>.7&&q[0]<1.1?[q[0],q[1],'obstacle']:q);report({points:pts},true);}
 assert.equal(e.armed,false);assert.equal(sent.at(-1).l,0);assert.doesNotMatch(e.status,/Destination reached/);
});
test('dashboard counts the exact floor cells checked by the motion gate',async()=>{
 const {coverage}=await import('../map-first.mjs');
 const grid=new Grid(.32),profile=freshProfile(origin);
 for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++)grid.add(i*CELL+.075,j*CELL+.075,'floor',600);
 for(const now of [600,5700])for(const risk of [new Set(),new Set(['0,0'])]){
  const r=coverage(grid,origin,profile,risk,now);
  assert.equal(r.total,r.clear+r.blocked+r.unseen+r.stale);
  assert.equal(r.verified,liveClear(grid,origin,profile,risk,now));assert.equal(r.verified,now===600&&!risk.size);
 }
});
