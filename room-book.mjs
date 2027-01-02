// Locally stored, independent room coordinate frames. Only verified alignment
// allows a visit to extend an earlier room. No synthetic floor or odometry.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {LOCAL_FRAME} from './local-map-frame.mjs';
import {Grid,dist,wrap,finite,validPose} from './navigation.mjs';
import {RouteStore} from './route-store.mjs';
const okName=n=>typeof n==='string'&&/^room-[0-9]{13}-[a-f0-9]{8}$/.test(n);
function atomic(file,data){
 const temp=file+'.tmp';
 fs.writeFileSync(temp,JSON.stringify(data),{mode:0o600});
 fs.renameSync(temp,file);
}
export class RoomBook {
 constructor(root){
  this.dir=path.join(root,'room-scans');fs.mkdirSync(this.dir,{recursive:true,mode:0o700});
  this.index=path.join(this.dir,'current.json');
  this.names=fs.readdirSync(this.dir,{withFileTypes:true}).filter(d=>d.isDirectory()&&okName(d.name)).map(d=>d.name).sort().reverse();
  this.active=null;
  if(fs.existsSync(this.index)){const id=JSON.parse(fs.readFileSync(this.index,'utf8'));this.store(id);this.active=id;}
 }
 store(id=this.active){
  if(id===null)return null;
  if(!this.names.includes(id)||!okName(id))throw Error('Unknown room');
  return new RouteStore(path.join(this.dir,id,'map.json'));
 }
 create(){
  const id='room-'+Date.now()+'-'+randomUUID().slice(0,8);
  fs.mkdirSync(path.join(this.dir,id),{mode:0o700});this.names.unshift(id);return id;
 }
 select(id){this.store(id);atomic(this.index,id);this.active=id;}
}
// Evidence for review only. Sonar endpoints are approximate rays relative
// to the phone. Neither they nor the driven path can grant route clearance.
export class SurveyLayer{
 constructor(file){
  this.file=file?file+'.survey':null;this.tracks=[];this.echoes=new Map();this.count=0;this.metres=0;
  this.rev=0;this.dirty=false;this.lastSave=-Infinity;this.lastTime=-Infinity;this.lastSample=-1;
  this.error=false;this.limit=false;this.cut=true;
  if(!this.file)return;
  try{
   const v=JSON.parse(fs.readFileSync(this.file,'utf8'));
   if(v.format!==1||!Array.isArray(v.tracks)||v.tracks.length>12000||!v.tracks.every(seg=>Array.isArray(seg)&&seg.length>0&&seg.every(validPose))||v.tracks.flat().length>12000||!Array.isArray(v.echoes)||v.echoes.length>5000||!v.echoes.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>finite(x)))||!finite(v.metres,0,6000))throw Error();
   this.tracks=v.tracks;this.count=this.tracks.flat().length;this.limit=this.count>=12000;this.metres=v.metres;
   for(const q of v.echoes)this.echoes.set(q.join(','),q);
  }catch(e){if(e.code!=='ENOENT')this.error=true;}
 }
 observe(e,v,t){
  if(this.error||!e.mapReady||!e.tracking||!v.tracking||!e.phone?.usb||e.phone.bumper||!validPose(e.pose)||!finite(v.poseAge,0,350)){this.cut=true;return;}
  const p=e.pose,a=this.tracks.at(-1),prev=a?.at(-1),d=prev?dist(p,prev):0;
  const split=this.cut||!prev||t-this.lastTime>450||d>.32;
  this.lastTime=t;this.cut=false;
  if(this.count>=12000)this.limit=true;
  if(!this.limit&&(split||d>=.04||Math.abs(wrap(p.yaw-prev.yaw))>=.17)){
   if(split)this.tracks.push([{...p}]);else{a.push({...p});this.metres+=d;}
   this.count++;this.dirty=true;this.rev++;
  }
  if(Number.isSafeInteger(v.sonarSample)&&v.sonarSample!==this.lastSample&&finite(v.sonarAge,0,180)&&Math.abs(v.sonarAge-v.poseAge)<130&&finite(v.sonar,10,280)&&Math.abs(e.angularSpeed)<.55){
   this.lastSample=v.sonarSample;
   const q=[p.x+Math.cos(p.yaw)*v.sonar/100,p.z+Math.sin(p.yaw)*v.sonar/100].map(x=>Math.round(x*10)/10);
   const key=q.join(',');
   if(this.echoes.size<5000&&!this.echoes.has(key)&&q.every(x=>finite(x))){this.echoes.set(key,q);this.dirty=true;this.rev++;}
  }
  if(t-this.lastSave>=1500)this.flush(t);
 }
 flush(t){
  if(!this.file||!this.dirty||this.error)return;
  try{atomic(this.file,{format:1,...this.view()});this.lastSave=t;this.dirty=false;}catch{this.error=true;}
 }
 summary(){return {revision:this.rev,metres:this.metres,positions:this.count,segments:this.tracks.length,ranges:this.echoes.size,error:this.error,limit:this.limit};}
 view(){return {...this.summary(),tracks:this.tracks,echoes:[...this.echoes.values()]};}
 point(i,j){return Number.isSafeInteger(i)&&Number.isSafeInteger(j)?this.tracks[i]?.[j]:null;}
}

// An optional user-private seed carries geometry only. It is never served as
// a static file, never merged across unrelated rooms, and never reinstalled.
export function installSeed(book,file){
 if(!fs.existsSync(file))return;
 const stamp=path.join(book.dir,'seed-v1.json');
 if(fs.existsSync(stamp))return;
 const content=JSON.parse(fs.readFileSync(file,'utf8'));
 const name=book.create(),store=book.store(name);
 atomic(store.file+'.survey',content);
 const layer=new SurveyLayer(store.file);
 if(layer.error||!layer.count)throw Error('Invalid private survey.');
 store.saveHomeNavigation({format:1,radius:10,origin:{x:0,z:0},targets:{home:null,kitchen:null}},LOCAL_FRAME);
 store.savePersistent(LOCAL_FRAME,LOCAL_FRAME,{},new Grid(),{versions:[],selectedVersion:null},[]);
 if(!book.active)book.select(name);
 atomic(stamp,{name});
}
