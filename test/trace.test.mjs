import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {once} from 'node:events';
import {SensorTrace} from '../sensor-trace.mjs';import {auditTrace} from '../scripts/audit-sensor-trace.mjs';import {SensorWorld} from '../sensor-model.mjs';
test('opt-in local trace is bounded, private, and excludes keys and images',async t=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'rr-trace-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));const file=path.join(d,'local.jsonl');let ms=0;const tr=new SensorTrace(file,{maxBytes:2048,clock:()=>ms});await once(tr.stream,'open');
 tr.sample({type:'telemetry',seq:1,session:'x',pin:'123',key:'secret',image:'jpeg',pose:{x:1,z:2,yaw:0}});ms+=100;tr.command({l:0,r:0,mode:'disarmed',key:'secret'});tr.close();await once(tr.stream,'close');
 const content=fs.readFileSync(file,'utf8');assert.ok(!content.includes('secret')&&!content.includes('jpeg')&&!content.includes('123'));assert.equal(fs.statSync(file).mode&0o777,0o600);
 const t2=new SensorTrace(path.join(d,'bound.jsonl'),{maxBytes:200});await once(t2.stream,'open');assert.equal(t2.sample({type:'telemetry',points:Array(200).fill([1,2,'floor'])}),false);await once(t2.stream,'close');
});
test('offline audit reports raw depth coverage and does not convert observations to hardware acceptance',()=>{
 const p={x:.075,z:.075,yaw:0},points=new SensorWorld().depth(p);
 const rows=[1,2,3].map((n)=>({kind:'telemetry',ms:n*100,sample:{session:'a',tracking:true,pose:p,poseAge:0,depthId:n===3?2:n,depthAge:0,points,sonar:250,sonarAge:n===3?900:0}}));
 const r=auditTrace(rows);assert.equal(r.freshUniqueDepth,2);assert.equal(r.duplicateDepth,1);assert.equal(r.staleSonar,1);assert.equal(r.fullFootprints,0);assert.match(r.hardwareAcceptance,/NOT ESTABLISHED/);
});

test('drive after localization failure is reported separately from actual depth coverage',()=>{
 const v={tracking:true,pose:{x:0,z:0,yaw:0},poseAge:0,trackingState:'tracking',depthState:'waiting-fresh-depth',floorSource:'waiting'};
 const a=auditTrace([{kind:'telemetry',sample:v,ms:0},{kind:'command',ms:500,sample:{l:1,r:1}},
 {kind:'telemetry',ms:14700,sample:{...v,tracking:false,trackingState:'anchor-paused',rpm:[45,45],rpmAge:5}},
 {kind:'command',ms:14800,sample:{l:1,r:1}}]);
 assert.equal(a.msToTrackingLoss,14200);assert.equal(a.depthPackets,0);assert.equal(a.commandsWhileUntracked,1);
 assert.equal(a.wheelReportsWithoutPose,1);assert.equal(a.fullFootprints,0);
});
test('near-floor diagnostic requires distinct frames, rejects isolated outliers and expires',async()=>{
 const {FloorView}=await import('../floor-view.mjs');const v=new FloorView(),p={x:1,z:0,yaw:0};
 const points=[-.20,0,.20].flatMap(z=>[1.08,1.40,1.42,1.45].map(x=>[x,z,'floor']));
 for(let i=0;i<5;i++)v.observe(points,p,1,i*20);
 assert.deepEqual(v.state(200).cm,[null,null,null]);
 v.observe(points,p,2,200);v.observe(points,p,3,300);
 assert.deepEqual(v.state(400).cm,[42,42,42]);assert.deepEqual(v.state(4000).cm,[null,null,null]);
});
