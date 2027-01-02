import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {once} from 'node:events';
import {gunzipSync} from 'node:zlib';
import {DriveHistory} from '../drive-history.mjs';
import {SensorTrace} from '../sensor-trace.mjs';
function temp(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'room-log-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;
}
test('acknowledgements, repeated hits, held bumper, zero voltage and sight loss are distinct across reconnects',async t=>{
 const d=temp(t),h=new DriveHistory(d),session='a'.repeat(32);
 const e={session,tracking:true,mapReady:true,pose:{x:.75,z:.4,yaw:0},mode:'idle',rcFrontStop:100},pad={active:false};
 const v={session,poseAge:2,tracking:true,usb:true,voltage:12,voltageAge:23,sonar:212,sonarAge:95,bumper:false,bumperEvents:0,secret:'private-token'};
 const observe=x=>h.sample(Object.assign(v,x),e,pad,'room-1');
 h.link(true);observe({});observe({localStop:true,stopReason:'Phone emergency stop.',voltage:0});
 observe({sonar:32,bumper:true,bumperCode:'lf',bumperEvents:1,bumperAge:55});
 observe({bumperAge:155});h.link(false);h.link(true);observe({bumperAge:4000});
 observe({tracking:false,bumperEvents:3,bumperCode:'??',bumperAge:60});
 observe({bumper:false,localStop:false,stopReason:''});
 await h.close();
 const contacts=h.recent.filter(r=>r.kind==='contact');
 assert.equal(contacts.length,2);assert.deepEqual(contacts[1].position,e.pose);
 assert.equal(contacts[0].reports,2);assert.equal(contacts[0].position,null);
 for(const k of ['Phone emergency stop','0 V reported','Bumper stop acknowledged','Object within front limit','Camera tracking lost'])assert.ok(h.recent.some(r=>r.text.includes(k)),k);
 const h2=new DriveHistory(d);assert.equal(h2.recent.filter(r=>r.kind==='contact').length,2);
 assert.ok(!JSON.stringify(h2.recent).includes('private-token'));await h2.close();
});
test('history preserves complete compressed maps, deduplicates and never edits originals',async t=>{
 const d=temp(t),h=new DriveHistory(d),file=path.join(d,'master-room.json');
 const map={room:'room-2',passes:2,info:{totalMetres:5},sources:[{tracks:[[1]],planning:[[2,3,1]]}]};
 fs.writeFileSync(file,JSON.stringify(map));h.checkpoint(d);h.checkpoint(d);await h.close();
 const files=fs.readdirSync(h.dir).filter(x=>x.endsWith('.gz'));assert.equal(files.length,1);
 const archive=path.join(h.dir,files[0]);
 assert.deepEqual(JSON.parse(gunzipSync(fs.readFileSync(archive))),map);
 assert.equal(fs.statSync(archive).mode&0o777,0o600);assert.deepEqual(JSON.parse(fs.readFileSync(file)),map);
});
test('continuous sensor trace rolls over at the part limit and keeps contact details without credentials or JPEGs',async t=>{
 const d=temp(t),tr=new SensorTrace(path.join(d,'local.jsonl'),{continuous:true,detailed:true,maxBytes:1400});
 const streams=[tr.stream];
 for(let seq=0;seq<14;seq++){
  assert.ok(tr.sample({type:'telemetry',seq,bumper:true,bumperCode:'cf',bumperEvents:seq,bumperAge:4,localStop:true,stopReason:'check ws://private-token',camera:'private-token',pin:'private-token'}));
  if(tr.stream!==streams.at(-1))streams.push(tr.stream);
 }
 tr.close();await Promise.all(streams.map(s=>s.closed?null:once(s,'close')));
 assert.ok(streams.length>1);
 const rows=streams.flatMap(s=>{
  const str=fs.readFileSync(s.path,'utf8');assert.ok(!str.includes('private-token'));assert.ok(str.length<=1400);
  return str.trim().split('\n').map(JSON.parse).filter(r=>r.sample).map(r=>r.sample);
 });
 assert.deepEqual(rows.map(v=>v.bumperEvents),Array.from({length:14},(_,i)=>i));
 assert.ok(rows.every(v=>v.bumperCode==='cf'&&v.localStop));
});
