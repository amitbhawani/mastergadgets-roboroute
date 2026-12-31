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
