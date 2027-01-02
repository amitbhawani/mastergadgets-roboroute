import test from 'node:test';
import assert from 'node:assert/strict';
import {CELL,Grid,dist,wrap} from '../navigation.mjs';
import {findLocation,MatchConsensus} from '../relocalize.mjs';
import {liveClear, freshProfile} from '../map-first.mjs';
const centre={x:1.575,z:1.575,yaw:Math.PI/2};
function sampleRoom(offset=0){
 const entries=[],scan=[];
 for(let i=0;i<44;i++)for(let j=0;j<36;j++){
  const obstacle=i===0||i===43||j===0||j===35||
   (i>=5&&i<=15&&j===25)||(i===5&&j>=18&&j<=25)||(i>=18&&i<=22&&j>=17&&j<=19)||(i===25&&j>=18&&j<=23)||(i>=6&&i<=10&&j===15);
  entries.push([i+offset,j,obstacle?1:0]);
  const x=(i+.5)*CELL-centre.x,z=(j+.5)*CELL-centre.z;
  // Forward-only camera, no synthetic all-round lidar.
  const f=z,l=-x;
  if(f>.35&&f<3.2&&Math.abs(l)<f*.80&&((obstacle)||((i+j)%3===0)))scan.push([f,l,obstacle?'obstacle':'floor']);
 }
 return {entries,scan};
}
test('stationary forward camera depth can identify distinctive translated and rotated location in synthetic map',()=>{
 const {entries,scan}=sampleRoom();
 const r=findLocation(entries,.32,scan);
 console.log('match',r);assert.equal(r.status,'candidate');assert.ok(dist(r.pose,centre)<.20);assert.ok(Math.abs(wrap(r.pose.yaw-centre.yaw))<.12);
});
test('duplicated room geometry produces ambiguity rather than false location',()=>{
 const {entries,scan}=sampleRoom(),other=sampleRoom(50);
 const r=findLocation([...entries,...other.entries],.32,scan);
 assert.equal(r.status,'ambiguous');assert.ok(r.margin<.1);
});
test('flat wall or no floor does not relocalize',()=>{
 const {entries}=sampleRoom();const scan=Array.from({length:20},(_,i)=>[2,(i-10)*.15,'obstacle']);
 assert.equal(findLocation(entries,.32,scan).status,'insufficient-features');
});
test('two distinct scan matches required and pose shift rejects consensus',()=>{
 const c=new MatchConsensus(),r={status:'candidate',pose:centre,score:.93,margin:.14},p={x:0,z:0,yaw:0};
 assert.equal(c.observe(r,0,p,1).status,'checking');
 assert.equal(c.observe(r,900,p,2).status,'candidate-confirmed');
 assert.equal(c.observe(r,1800,{...p,x:.2},3).status,'checking');
 assert.equal(c.observe({status:'ambiguous'},2400,p,4).status,'ambiguous');
 assert.equal(c.observe(r,3200,p,5).status,'checking');
});
test('real forward-only field of view is not treated as a complete observed footprint',()=>{
 const p={x:.075,z:.075,yaw:0},g=new Grid(.32),nav=freshProfile(p,5),pts=[];
 for(let i=0;i<20;i++)for(let j=-10;j<10;j++){const x=(i+.5)*CELL,z=(j+.5)*CELL;if(x>p.x+.25&&Math.abs(z-p.z)<(x-p.x)*.8)pts.push([x,z,'floor']);}
 g.evidence(pts,100);assert.equal(liveClear(g,p,nav,new Set(),100),false);
});
test('read-only worker result never enables tracking or overwrites routes',async()=>{
 const {entries,scan}=sampleRoom(),g=new Grid(.32);
 for(const [i,j,v] of entries)g.cells.set(i+','+j,{kind:v?'obstacle':'floor',at:0});
 const {LocationFinder}=await import('../location-finder.mjs');
 let t=0;const e={persistentRequested:true,persistentFrame:null,mapInvalidated:false,armed:false,mode:'idle',connected:true,session:'a'.repeat(32),phone:{landmarkState:'landmark-waiting',usb:true,board:'RTR_520',bumper:false,rpmFresh:true,rpm:[0,0]},mapVersion:0,store:{loadPersistent:()=>({grid:g})}};
 const f=new LocationFinder(e);
 try{
  for(let id=1;id<=2;id++){
   t+=1000;f.observe({localizationProbeLive:true,localizationProbe:{id,age:0,local:{x:0,z:0,yaw:0},points:scan}},t);
   for(let i=0;f.worker&&i<100;i++)await new Promise(r=>setTimeout(r,20));
  }
  assert.equal(f.state(t).status,'candidate-confirmed');assert.equal(e.persistentFrame,null);assert.equal(e.armed,false);assert.equal(e.pose,undefined);assert.equal(f.map().length,entries.length);
  e.armed=true;f.observe({},t+100);assert.equal(f.state(t+100).pose,undefined);
 }finally{f.reset();}
});

test('branch-and-bound preserves exhaustive winner and distinct runner on shifted, duplicate and incomplete rooms',()=>{
 for(const offset of [-51,-6,0,17,64]){
  const {entries,scan}=sampleRoom(offset);
  if(offset===17)entries.push(...sampleRoom(-48).entries);
  if(offset===-6)scan.splice(0,30);
  const stats={};
  const a=findLocation(entries,.32,scan,{stats}),b=findLocation(entries,.32,scan,{exhaustive:true});
  assert.deepEqual(a,b);
  assert.ok(stats.evaluated<stats.total*.75);
 }
});
