import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {once} from 'node:events';
import {SlamCapture,snapshot} from '../slam-capture.mjs';
import {RoomBook,SurveyLayer} from '../room-book.mjs';
import {buildMaster,solveGroups} from '../master-room.mjs';
import {correctScan} from '../slam.mjs';
import {matchDepth} from '../depth-match.mjs';
import {project} from '../local-map-frame.mjs';
import {dist,wrap} from '../navigation.mjs';
import {transformKeyframe} from '../visual-localization.mjs';

const zero={x:0,z:0,yaw:0};
function lap(){
 const p=[],rows=[];
 for(let i=0;i<=72;i++){
  const a=i*Math.PI/32,drift=i*.004;
  const actual={x:Math.sin(a),z:1-Math.cos(a),yaw:wrap(a)};
  const anchor={...actual,x:actual.x+drift};
  p.push(anchor);
  const row={seg:0,idx:i,ms:i*100,anchor,speed:.98,gyro:[1,1,a],hit:[anchor.x+1,anchor.z],points:[[anchor.x,1,anchor.z]]};
  if(i%4===0){
   const features=Array.from({length:24},(_,k)=>[k%5*.25,Math.cos(k),1+Math.floor(k/5)*.22,createHash('sha256').update('scene'+(i%64)+'-'+k).digest('hex').slice(0,32)]);
   row.frame=transformKeyframe({pose:actual,features},{...zero,x:drift});
  }
  rows.push(row);
 }
 return {rows,scan:{layer:{tracks:[p]},frames:[],echoes:[]}};
}
test('timed revisits correct a drifting circuit, including depth, without overwriting the source',()=>{
 const {scan,rows}=lap(),before=JSON.stringify(scan);
 const a=correctScan(scan,rows);
 assert.equal(a.stats.loops,3);
 assert.ok(a.stats.gyro>0&&a.stats.wheel>0);
 const error=dist(a.layer.tracks[0][0],a.layer.tracks[0][64]);
 assert.ok(error<.055);assert.ok(Math.abs(a.solution.cloud[64][0])<.055);
 assert.equal(JSON.stringify(scan),before);
 assert.ok(a.solution.loss<a.solution.initial);
 console.log('Synthetic circuit error (m)',dist(scan.layer.tracks[0][0],scan.layer.tracks[0][64]),error);
 assert.equal(correctScan(scan,rows.slice(0,65)).stats.loops,0);
 assert.equal(correctScan(scan,rows.map(r=>({...r,frame:null}))).stats.loops,0);
});
test('scanner saves revisits separately and replays without modifying originals or exporting descriptors',async t=>{
 const {rows}=lap();
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rr-lap-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const b=new RoomBook(root),id=b.create();b.select(id);
 const layer=new SurveyLayer(b.store().file),capture=new SlamCapture();
 const e={layer,tracking:true,mapReady:true,localTransform:zero,phone:{usb:true},angularSpeed:0};
 for(const row of rows){
  const v={poseAge:0,poseCaptureMs:row.ms,tracking:true,session:'unit',
   visualKeyframe:row.frame&&{...row.frame,id:row.idx,age:0}};
  e.pose=row.anchor;layer.observe(e,v,row.ms);capture.observe(e,v);
 }
 layer.flush(7800);const done=once(capture.output,'finish');capture.close();await done;
 const original=fs.readFileSync(layer.file);snapshot(b);
 const r=buildMaster(root,id);
 assert.equal(r.info.slam.frames,19);assert.equal(r.info.slam.loops,3);
 assert.equal(JSON.stringify(r).includes(rows[0].frame.features[0][3]),false);
 assert.deepEqual(fs.readFileSync(layer.file),original);
 assert.deepEqual(fs.readFileSync(path.join(root,'room-scans-before-slam-v1',id,'map.json.survey')),original);
 const m=JSON.parse(fs.readFileSync(path.join(b.dir,'master-room.json')));
 assert.equal(m.corrections.length,1);assert.deepEqual(m.sources[0].tracks,layer.tracks);
 assert.deepEqual(buildMaster(root,id).corrected,r.corrected);
});
test('joint scan cycle optimization distributes residual error and holds origin',()=>{
 const edge=(left,right,x)=>({left,right,result:{a:{...zero,x}}});
 const [g]=solveGroups(['a','b','c'],[edge('b','a',1),edge('c','b',1),edge('c','a',2.12)]).groups;
 assert.equal(g.cycles,1);assert.equal(g.poses.get('a').x,0);
 assert.ok(Math.abs(g.poses.get('b').x-1.04)<.002);
 assert.ok(Math.abs(g.poses.get('c').x-2.08)<.002);
});
test('metric cloud match needs sonar support and non-degenerate geometry',()=>{
 const voxels=Array.from({length:114},(_,i)=>[Math.sin(i*2)*2,.2+(i*21%31)/20,Math.cos(i*.71)*2]);
 const echoes=voxels.slice(0,30).map(([x,,z])=>({x,z}));
 const a={voxels,echoes},tf={x:1.2,z:-2.5,yaw:1.23};
 const b={voxels:voxels.map(([x,y,z])=>{const p=project({x,z},tf);return [p.x,y,p.z];}),echoes:echoes.map(p=>project(p,tf))};
 const result=matchDepth(a,b);assert.ok(result&&dist(tf,result.a)<.01);
 assert.equal(matchDepth(a,{...b,echoes:[]}),null);
 const flat={voxels:voxels.map(([x,y])=>[x,y,0]),echoes};
 assert.equal(matchDepth(flat,flat),null);
});
