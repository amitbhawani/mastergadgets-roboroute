import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {RouteStore} from '../route-store.mjs';
import {Grid} from '../navigation.mjs';
test('atomic route storage restores exact coordinate session only, invalidation prevents reuse',t=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'mg-routes-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const store=new RouteStore(path.join(d,'route.json')),session='1'.repeat(32),grid=new Grid(.31);
 const points=[{x:0,z:0,yaw:0},{x:.4,z:0,yaw:0},{x:.8,z:0,yaw:0}];
 grid.add(.1,.2,'floor',1);grid.add(.6,.3,'obstacle',1);store.save(session,{kitchen:{session,points}},grid);
 const result=store.load(session,10);assert.deepEqual(result.routes.kitchen.points,points);assert.deepEqual(result.grid.display(),grid.display());
 assert.equal(store.load('2'.repeat(32),10),null);store.invalidate(session);assert.equal(store.load(session,10),null);
});

test('legacy RC17 route is imported unchanged as V1 and versions restore with correct selected coordinates',t=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'mg-versions-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const file=path.join(d,'live-routes.json'),store=new RouteStore(file),session='1'.repeat(32),grid=new Grid(.31);
 const p1=[{x:0,z:0,yaw:0},{x:.4,z:0,yaw:0},{x:.8,z:0,yaw:0}],p2=p1.map(p=>({...p,z:.2}));
 store.save(session,{kitchen:{session,points:p1}},grid);
 const legacy=store.load(session,0);assert.equal(legacy.selectedVersion,1);assert.deepEqual(legacy.versions[0].routes.kitchen.points,p1);
 const versions=[...legacy.versions,{id:2,routes:{kitchen:{session,points:p2}},practice:{kitchen:{attempts:2,arrivals:1,last:'stopped'}}}];
 store.save(session,versions[1].routes,grid,{versions,selectedVersion:2});
 const roundtrip=store.load(session,10);assert.equal(roundtrip.selectedVersion,2);assert.deepEqual(roundtrip.routes.kitchen.points,p2);assert.deepEqual(roundtrip.versions[0].routes.kitchen.points,p1);assert.deepEqual(roundtrip.versions[1].practice.kitchen,versions[1].practice.kitchen);
 assert.equal(store.load('2'.repeat(32),10),null);
 store.save('2'.repeat(32),{},grid,{versions:[],selectedVersion:null});assert.ok(fs.readdirSync(d).some(x=>x.includes('.archived-')));
});
