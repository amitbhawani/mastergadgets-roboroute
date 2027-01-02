import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {RobotEngine} from '../engine.mjs';import {RouteStore,HOME_FRAME} from '../route-store.mjs';
import {LOCAL_FRAME,alignment,project,projectDepth} from '../local-map-frame.mjs';
import {Grid,CELL,dist,wrap} from '../navigation.mjs';
import {freshProfile} from '../map-first.mjs';
const id='a'.repeat(32),session='1'.repeat(32);
function make(t,store=null){
 let now=0,seq=0;
 if(!store){const d=fs.mkdtempSync(path.join(os.tmpdir(),'rr-localmap-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));store=new RouteStore(path.join(d,'routes'));}
 const sent=[],e=new RobotEngine({store,now:()=>now,send:c=>sent.push(c)});e.newPhone();t.after(()=>e.locationFinder.reset());
 function report(p={x:2,z:3,yaw:Math.PI/2},extra={},dt=100){
  now+=dt;if(e.owner===id)e.heartbeat(id);
  e.report({session,seq:++seq,usb:true,enabled:true,board:'RTR_520',parts:['s','v','b','wf','wb'],sonar:200,sonarAge:0,sonarSample:seq,voltage:12,voltageAge:0,rpm:[0,0],rpmAge:0,rpmCaptureMs:now,tracking:true,pose:p,poseAge:0,poseCaptureMs:now,anchoredPoseSupported:true,persistentRequested:true,mapFrame:LOCAL_FRAME,landmarkState:'local-tracking',markerlessSupported:true,mapNavigationSupported:true,depthSupported:true,depthState:'ready',...extra});
 }
 return {e,store,sent,report,now:()=>now};
}
test('rigid alignment rotates camera, yaw and depth together',()=>{
 const a=alignment({x:2,z:3,yaw:Math.PI/2},{x:0,z:0,yaw:0});const p=project({x:2,z:4,yaw:Math.PI/2},a);assert.ok(dist(p,{x:1,z:0})<1e-8);assert.ok(Math.abs(p.yaw)<1e-8);assert.ok(Math.abs(projectDepth([[2,4,'floor']],a)[0][0]-1)<1e-8);
});
test('first map needs stationary real local tracking, no marker, creates persistent separate frame without motion',t=>{
 const {e,report,store,sent}=make(t);
 report();assert.equal(e.localMapAction,null);assert.throws(()=>e.confirmLocalMap(id,'create'));
 for(let i=0;i<9;i++)report();
 assert.equal(e.localMapAction,'create');assert.equal(e.mapReady,false);e.confirmLocalMap(id,'create');assert.equal(e.persistentFrame,LOCAL_FRAME);assert.equal(e.mapReady,true);assert.ok(dist(e.pose,{x:0,z:0})<1e-8);
 assert.ok(store.hasPersistent(LOCAL_FRAME));assert.equal(store.hasPersistent(HOME_FRAME),false);assert.ok(dist(store.loadHomeNavigation(LOCAL_FRAME).targets.home,{x:0,z:0})<1e-8);assert.ok(sent.every(c=>!c.l&&!c.r));
 const points=Array.from({length:30},(_,i)=>[2+i*.15,4,'floor']);report(undefined,{depthId:1,depthAge:0,points});assert.ok(e.grid.cells.size);assert.ok(e.grid.cells.has('6,0')||e.grid.cells.has('6,-1'));assert.equal(e.armed,false);
});
test('restart with saved markerless map never creates or aligns from an arbitrary pose',t=>{
 const {e,report,store}=make(t);store.savePersistent(LOCAL_FRAME,session,{},new Grid(),{versions:[],selectedVersion:null},[]);store.saveHomeNavigation(freshProfile({x:4,z:5}),LOCAL_FRAME);
 for(let i=0;i<10;i++)report();
 assert.equal(e.localMapAction,null);assert.equal(e.mapReady,false);assert.throws(()=>e.confirmLocalMap(id,'create'));assert.throws(()=>e.confirmLocalMap(id,'restore'));assert.equal(e.pose,null);
 assert.deepEqual(store.loadHomeNavigation(LOCAL_FRAME).targets.home,{x:4,z:5});
});
for(const useRaw of [false,true])test('real matcher consensus restores map from '+(useRaw?'ordinary measured depth':'dedicated probe')+'; requires review and fresh clearance',async t=>{
 const {e,report,store}=make(t);const g=new Grid(.32),scan=[],center={x:1.575,z:1.575,yaw:Math.PI/2};
 for(let i=0;i<44;i++)for(let j=0;j<36;j++){
  const obstacle=i===0||i===43||j===0||j===35||(i>=5&&i<=15&&j===25)||(i===5&&j>=18&&j<=25)||(i>=18&&i<=22&&j>=17&&j<=19)||(i===25&&j>=18&&j<=23)||(i>=6&&i<=10&&j===15);
  g.cells.set(i+','+j,{kind:obstacle?'obstacle':'floor',at:0});const x=(i+.5)*CELL-center.x,z=(j+.5)*CELL-center.z,f=z,l=-x;if(f>.35&&f<3.2&&Math.abs(l)<f*.8&&(obstacle||(i+j)%3===0))scan.push([f,l,obstacle?'obstacle':'floor']);
 }
 store.savePersistent(LOCAL_FRAME,session,{},g,{versions:[],selectedVersion:null},[]);store.saveHomeNavigation(freshProfile({x:1,z:1}),LOCAL_FRAME);
 const local={x:2,z:3,yaw:.1};
 for(let i=0;i<10;i++)report(local,{localizationProbeLive:!useRaw});
 for(let n=1;n<=2;n++){
  for(let i=0;i<9;i++)report(local,{localizationProbeLive:!useRaw});
  const cos=Math.cos(local.yaw),sin=Math.sin(local.yaw),points=scan.map(([x,z,k])=>[local.x+x*cos-z*sin,local.z+x*sin+z*cos,k]);
  report(local,useRaw?{localizationProbeLive:false,depthId:n,depthAge:0,points}:{localizationProbeLive:true,localizationProbe:{id:n,age:0,local,points:scan}});
  for(let i=0;e.locationFinder.worker&&i<150;i++)await new Promise(r=>setTimeout(r,20));
 }
 assert.equal(e.locationFinder.state(0).status,'candidate-confirmed');assert.equal(e.mapReady,false);assert.equal(e.armed,false);assert.equal(e.localMapAction,'restore');e.confirmLocalMap(id,'restore');
 assert.ok(dist(e.pose,center)<.20);assert.ok(Math.abs(wrap(e.pose.yaw-center.yaw))<.12);assert.equal(e.depthFresh,false);assert.equal(e.homeNav.state(0).localClear,false);assert.deepEqual(e.homeNav.profile.targets.home,{x:1,z:1});
 assert.equal(e.armed,false);
});

test('same primary map checkpoints continuously and flushes before losing coordinates',t=>{
 const {e,report,store,sent}=make(t);
 for(let i=0;i<10;i++)report();
 e.confirmLocalMap(id,'create');
 const frames=(z,kind)=>Array.from({length:30},(_,i)=>[2+i*.15,z,kind]);
 report(undefined,{},600);report(undefined,{depthId:1,depthAge:0,points:frames(4,'floor')},500);
 const first=store.loadPersistent(LOCAL_FRAME,session,0);
 assert.ok(first.grid.cells.size>10);
 report(undefined,{},600);report(undefined,{depthId:2,depthAge:0,points:frames(5,'obstacle')},500);
 const updated=store.loadPersistent(LOCAL_FRAME,session,0);
 assert.ok(updated.grid.cells.size>first.grid.cells.size);
 assert.ok([...updated.grid.cells.values()].some(c=>c.kind==='obstacle'));
 report(undefined,{depthId:3,depthAge:0,points:frames(6,'floor')});
 e.invalidateMap('Anchor lost');
 const flushed=store.loadPersistent(LOCAL_FRAME,session,0);
 assert.ok(flushed.grid.cells.size>updated.grid.cells.size);
 assert.ok(sent.every(c=>!c.l&&!c.r));
});
test('explicit original-home recovery works without depth match and retains saved map but not clearance',t=>{
 const {e,report,store,sent}=make(t);
 const g=new Grid(.32);g.add(1,1,'obstacle',0);g.add(2,2,'floor',0);
 store.savePersistent(LOCAL_FRAME,session,{},g,{versions:[],selectedVersion:null},[]);
 store.saveHomeNavigation(freshProfile({x:0,z:0}),LOCAL_FRAME);
 assert.throws(()=>e.recoverAtOriginalHome(id,true));
 const raw={x:9,z:-4,yaw:.8};
 for(let i=0;i<10;i++)report(raw,{depthState:'waiting-fresh-depth'});
 assert.equal(e.localHomeRecoveryReady,true);
 assert.equal(e.localMapAction,null);
 assert.equal(e.locationFinder.state(0).savedStats.observedCells,2);
 assert.throws(()=>e.recoverAtOriginalHome(id,false));
 e.recoverAtOriginalHome(id,true);
 assert.equal(e.mapReady,true);assert.ok(dist(e.pose,{x:0,z:0})<1e-7);
 assert.equal(e.depthFresh,false);assert.equal(e.homeNav.state(0).localClear,false);
 assert.equal(e.mergedHomeGrid().cells.size,2);
 assert.ok(e.historyGrid.cells.size===2);
 assert.ok(sent.every(c=>!c.l&&!c.r));
});
