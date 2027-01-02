import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {RoomBook} from '../room-book.mjs';
import {buildMaster} from '../master-room.mjs';
import {geometric,alignScans} from '../scan-match.mjs';
import {dist} from '../navigation.mjs';
import {project} from '../local-map-frame.mjs';
const tf={x:2.1,z:-1.3,yaw:1.27};
const sample=n=>Array.from({length:n},(_,i)=>({x:Math.round(20*Math.cos(i*3)*Math.sin(89*i))*.1,z:Math.round(28*Math.sin(i*1.7))*.1}));
const rotated=pts=>pts.map(p=>project(p,tf)).map(p=>({x:Math.round(p.x*10)/10,z:Math.round(p.z*10)/10}));
function write(b,id,pts){
 const file=b.store(id).file;
 fs.writeFileSync(file+'.survey',JSON.stringify({format:1,metres:1,tracks:[pts.slice(0,9).map(p=>({...p,yaw:0}))],echoes:pts.map(p=>[p.x,p.z])}));return file;
}
test('quantized sonar, different origins, repeated sessions, disconnected passes and no edits to sources',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rr-master-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const b=new RoomBook(root),a=b.create(),c=b.create(),d=b.create(),pts=sample(185);
 const old=write(b,a,pts),next=write(b,c,rotated(pts.slice(0,37)));
 write(b,d,pts.slice(0,5));b.select(c);const before=fs.readFileSync(old+'.survey');
 const result=buildMaster(root,c);assert.equal(result.joined,2);assert.equal(result.pending.length,1);
 assert.ok(dist(result.tracks[0][0],project(pts[0],tf))<.07);
 const file=path.join(b.dir,'master-room.json'),merged=()=>JSON.parse(fs.readFileSync(file));
 assert.equal(merged().tracks.length,2);assert.equal(merged().pending[0].id,d);assert.equal(merged().unplaced[0].echoes.length,5);
 assert.equal(buildMaster(root,c).joined,2);assert.equal(merged().tracks.length,2);
 assert.deepEqual(fs.readFileSync(old+'.survey'),before);assert.ok(!fs.existsSync(next));assert.equal(new RoomBook(root).active,c);
 write(b,d,rotated(pts.slice(0,41)));assert.equal(buildMaster(root,c).joined,3);assert.equal(merged().tracks.length,3);
});
test('reject straight walls, ambiguous twin clusters, small samples and scattered noise',()=>{
 const wall=sample(45).map((p,i)=>({...p,x:i*.1,z:1})),u=sample(35);
 assert.ok(!geometric(wall,rotated(wall))?.a);
 assert.ok(!geometric(u,[...u,...u.map(p=>({...p,x:p.x+6}))])?.a);
 assert.ok(!geometric(u.slice(0,12),u));
 assert.ok(!geometric(u,sample(90).slice(35))?.a);
});
test('geometry disagreement rejects a conflicting sonar placement',()=>{
 const q=sample(60),u={anchor:q[0],echoes:q,frames:[],features:q};
 assert.ok(!alignScans(u,{...u,features:rotated(q)}));
 assert.ok(alignScans({...u,echoes:[]},{...u,features:rotated(q)})?.a);
});
test('a confirmed join survives expansion beyond the original matched area and a restart',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rr-grow-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const b=new RoomBook(root),x=b.create(),y=b.create(),u=sample(185),v=rotated(u.slice(0,37));
 write(b,x,u);write(b,y,v);b.select(y);
 assert.equal(buildMaster(root,y).joined,2);
 const otherRoom=sample(335).slice(220).map(p=>({x:p.x+5,z:p.z-6}));
 write(b,y,v.concat(otherRoom));
 assert.equal(buildMaster(root,y).joined,2);
 b.select(x);assert.equal(buildMaster(root,x).joined,2);
 write(b,y,otherRoom.slice(0,8));assert.equal(buildMaster(root,x).joined,1);
});
test('a second stronger but inconsistent placement pauses an earlier link',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rr-conflict-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const b=new RoomBook(root),x=b.create(),y=b.create(),u=sample(185),v=rotated(u.slice(0,37));
 write(b,x,u);write(b,y,v);b.select(y);
 assert.equal(buildMaster(root,y).joined,2);
 write(b,y,v.concat(u.slice(0,115).map(p=>({x:p.x+5,z:p.z-6}))));
 const r=buildMaster(root,y);assert.equal(r.joined,1);assert.equal(r.pending[0].reason,'conflicting');
});

import {solveGroups,repeatedReturns} from '../master-room.mjs';
test('all 91 pairs, older merges visible and saved even when current pass is isolated',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rr-all-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const b=new RoomBook(root),u=sample(185),a=b.create(),c=b.create();
 write(b,a,u);write(b,c,rotated(u.slice(0,37)));
 for(let i=0;i<11;i++)write(b,b.create(),u.slice(0,5));
 const last=b.create();write(b,last,u.slice(0,6));b.select(last);
 const f=path.join(b.dir,'master-room.json'),read=()=>JSON.parse(fs.readFileSync(f));
 const cache=new Map(),r=buildMaster(root,last,cache);
 assert.equal(r.info.comparisons,91);assert.equal(cache.size,91);
 assert.equal(r.joined,1);assert.equal(r.overview[0].passes,2);
 assert.equal(read().sources.length,14);assert.equal(read().sections.length,13);
 assert.equal(read().established.length,1);assert.equal(read().info.totalMetres,14);
 assert.ok(read().sections[0].repeated.length);
 assert.ok(!Object.hasOwn(read().sections[0].transforms,last));
 assert.equal(buildMaster(root,last).info.groups,13);
 write(b,last,rotated(u.slice(0,41)));assert.equal(buildMaster(root,last,cache).joined,3);
 assert.equal(read().sources.length,14);
 const prior=fs.readFileSync(f);
 fs.renameSync(b.store(a).file+'.survey',b.store(a).file+'.survey.bak');
 assert.throws(()=>buildMaster(root,last,cache),/Missing saved survey/);
 assert.deepEqual(fs.readFileSync(f),prior);
});
test('long overlap chain, loop conflict and no guessed placements',()=>{
 const link=(left,right,x)=>({left,right,result:{a:{x,z:0,yaw:0}}});
 const ids=[...'abcdefg'],edges=ids.slice(1).map((v,i)=>link(v,ids[i],1));
 const {groups}=solveGroups(ids,edges);
 assert.equal(groups.length,1);assert.equal(groups[0].poses.get('g').x,6);
 assert.equal(solveGroups(ids,[...edges,link('g','a',6)]).groups.length,1);
 assert.equal(solveGroups(ids,[...edges,link('g','a',4)]).conflicts.size,7);
});
test('multiple observations in one pass count once and a travelled cell cancels barrier evidence',()=>{
 const p={x:1,z:2},q={x:0,z:0,yaw:0},a={id:1,layer:{tracks:[[q]]},atlas:{cells:new Map()},echoes:[p,p,p]},b={...a,id:2};
 const poses=new Map([[1,q],[2,q]]);
 assert.deepEqual(repeatedReturns([a],poses),[]);
 assert.deepEqual(repeatedReturns([a,b],poses),[[1,2,2]]);
 assert.deepEqual(repeatedReturns([a,{...b,layer:{tracks:[[q,p]]}}],poses),[]);
});
