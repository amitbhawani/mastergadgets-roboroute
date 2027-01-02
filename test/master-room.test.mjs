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
