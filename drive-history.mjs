// Local, append-only observation log. No motor, mapping or controller authority.
import fs from 'node:fs';
import path from 'node:path';
import {gzip} from 'node:zlib';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
const pack=promisify(gzip);
const sides={lf:'Front left',rf:'Front right',cf:'Front centre',bf:'Front left and right',af:'All front',lb:'Rear left',rb:'Rear right',bb:'Both rear'};
const field=v=>typeof v==='string'&&/^[a-zA-Z0-9._?-]{1,40}$/.test(v)?v:null;
const num=v=>Number.isFinite(v)?v:null;
const pose=p=>p&&[p.x,p.z,p.yaw].every(Number.isFinite)?{x:p.x,z:p.z,yaw:p.yaw}:null;
const readable=s=>typeof s==='string'?s.replace(/(?:https?|wss?):\/\/\S+|[0-9a-f]{32,}/gi,'[private]').slice(0,150):'';
export class DriveHistory{
 constructor(data){
  this.dir=path.join(data,'drive-history');this.id=Date.now()+'-'+randomUUID().slice(0,8);
  this.recent=[];this.serial=0;this.last={};this.context={};this.failed=false;this.pending=Promise.resolve();
  try{
   fs.mkdirSync(this.dir,{mode:0o700,recursive:true});
   // Recover the recent timeline without loading entire drives or credentials.
   const previous=fs.readdirSync(this.dir).filter(n=>/^events-\d+-[a-f0-9]{8}\.jsonl$/.test(n)).sort().reverse().slice(0,8);
   for(const name of previous){
    const file=path.join(this.dir,name),st=fs.lstatSync(file);if(!st.isFile())continue;
    const b=Buffer.alloc(Math.min(st.size,65536)),fd=fs.openSync(file,'r');
    try{fs.readSync(fd,b,0,b.length,st.size-b.length);}finally{fs.closeSync(fd);}
    for(const line of b.toString().split('\n').reverse()){
     if(!line)continue;
     try{const row=JSON.parse(line);if(row.at&&row.text)this.recent.push(row);}catch{}
     if(this.recent.length>=60)break;
    }
    if(this.recent.length>=60)break;
   }
   this.out=fs.createWriteStream(path.join(this.dir,'events-'+this.id+'.jsonl'),{flags:'wx',mode:0o600});
   this.out.on('error',()=>this.failed=true);
   this.log('server','History started');
  }catch{this.failed=true;}
 }
 log(kind,text,details={}){
  try{
   const row={at:new Date().toISOString(),n:++this.serial,kind,text,...this.context,...details};
   this.recent.unshift(row);if(this.recent.length>60)this.recent.pop();
   if(!this.out||this.out.destroyed||this.out.writableLength>1024*1024){this.failed=true;return;}
   this.out.write(JSON.stringify(row)+'\n');
  }catch{this.failed=true;}
 }
 edge(k,v,text,first=true,extra={}){
  if(this.last[k]===v)return;
  if(this.last[k]!==undefined||first)this.log(k,text,{state:v,...extra});
  this.last[k]=v;
 }
 link(up){
  if(up){this.context={};this.last={};}
  this.log('connection',up?'Phone connected':'Phone disconnected');
  if(!up)this.context={};
 }
 control(e,pad){
  this.edge('controller',pad.active?'iPad':pad.present?'present':'offline',pad.active?'iPad driving':pad.present?'iPad connected, parked':'iPad offline',pad.present);
  this.edge('armed',!!e.armed,e.armed?'Drive enabled':'Drive stopped',!!e.armed,{reason:readable(e.status)});
  this.edge('stop',!!e.locked,e.locked?'Stop latched':'Stop cleared',!!e.locked,{reason:readable(e.status)});
  this.edge('hold',!!e.rcFrontBlocked,e.rcFrontBlocked?'Forward motion blocked':'Front hold ended',!!e.rcFrontBlocked);
 }
 sample(v,e,pad,room){
  try{
   const ok=!!(room&&e.mapReady&&e.tracking&&!e.mapInvalidated&&v.tracking&&v.poseAge>=0&&v.poseAge<=350&&e.session===v.session);
   this.context={room:field(room),position:ok?pose(e.pose):null,volts:num(v.voltage),sonarCm:num(v.sonar),rpm:Array.isArray(v.rpm)?v.rpm.slice(0,2).map(num):null,phone:field(v.phoneModel),mode:field(e.mode),source:pad.active?'iPad':e.armed?'controller':'parked'};
   const cut=e.rcFrontStop||100;
   this.edge('room',room,room?'Active survey changed':'Awaiting a survey',!!room);
   this.edge('usb',!!v.usb,v.usb?'USB connected':'USB disconnected');
   const battery=!Number.isFinite(v.voltage)||!(v.voltageAge>=0&&v.voltageAge<1500)?'missing':v.voltage===0?'zero':v.voltage<=(num(v.low)??9)+.15?'low':'ready';
   this.edge('battery',battery,{zero:'0 V reported · check power and cables',missing:'Battery reading unavailable',low:'Battery below cutoff',ready:'Battery reading ready'}[battery]);
   const proximity=!Number.isFinite(v.sonar)||!(v.sonarAge>=0&&v.sonarAge<=550)?'missing':v.sonar<=cut?'near':'clear';
   this.edge('sonar',proximity,proximity==='missing'?'Sonar unavailable':proximity==='near'?'Object within front limit':'Front range clear',proximity!=='clear',{cutoffCm:cut});
   if(Array.isArray(v.points)){
    const obstacles=v.points.filter(p=>Array.isArray(p)&&p[2]==='obstacle').length;
    this.edge('depth-obstacles',!!obstacles,obstacles?'Depth detected obstacle points':'No obstacle points in this depth frame',!!obstacles,{obstacles});
   }
   const code=field(v.bumperCode)||'??',count=Number.isSafeInteger(v.bumperEvents)&&v.bumperEvents>=0?v.bumperEvents:null;
   const was=this.count;
   const delta=count===null?0:was==null||count<was?count:count-was;
   const newHit=delta>0||(!this.last.bumper&&v.bumper&&(count===null||this.last.seen||count!==was));
   if(newHit){
    // An event received after reconnect has no verified contact location.
    const age=num(v.bumperAge),fresh=this.last.seen&&delta===1&&age!==null&&age>=0&&age<=350&&this.previousSession===v.session;
    this.log('contact',(sides[code]||'Unidentified')+' bumper'+(delta>1?' · '+delta+' reports, latest side shown':'')+(this.last.seen?'':' · reported on connection'),
     {code,count,reports:delta||1,ageMs:age,position:fresh?this.context.position:null,observedLive:!!fresh});
   }
   this.count=count;this.last.seen=true;
   if(this.previousSession&&this.previousSession!==v.session)this.log('frame','Camera coordinate frame changed',{position:null});
   this.previousSession=v.session;
   this.edge('bumper',!!v.bumper,v.bumper?'Bumper stop held':'Bumper stop acknowledged',!!v.bumper);
   this.edge('local',!!v.localStop,v.localStop?(v.bumper?'Phone locked after contact':v.stopReason==='Phone emergency stop.'?'Phone emergency stop':'Phone inspection required'):'Phone stop cleared',!!v.localStop,{reason:readable(v.stopReason)});
   this.edge('tracking',!!v.tracking,v.tracking?'Camera tracking restored':'Camera tracking lost',true,{detail:field(v.trackingState)});
   this.edge('located',!!this.context.position,this.context.position?'Position linked to survey':'Position unverified',false);
   this.edge('ready',!!v.enabled,v.enabled?'Phone ready':'Phone drive unavailable',!!v.enabled);
   const match=e.locationFinder?.result;
   if(match&&field(match.status))this.edge('localization',match.status,'Saved position · '+match.status.replaceAll('-',' '),false,{score:num(match.score),margin:num(match.margin)});
   this.control(e,pad);
  }catch{this.failed=true;}
 }
 // The master file remains independent. Historical snapshots are never loaded into navigation.
 snapshot(json){
  if(!json||json===this.latest||this.lowSpace)return;
  this.latest=json;
  this.pending=this.pending.then(async()=>{
   const hash=createHash('sha256').update(json.replace(/"savedAt":"[^"]+"/g,'')).digest('hex');
   if(hash===this.lastHash)return;this.lastHash=hash;
   const file='map-'+hash+'.json.gz',out=path.join(this.dir,file);
   const data=JSON.parse(json);if(data.failed||!Number.isInteger(data.passes))return;
   if(!fs.existsSync(out)){
    const tmp=out+'.'+this.id+'.tmp';
    await fs.promises.writeFile(tmp,await pack(json),{flag:'wx',mode:0o600});
    await fs.promises.rename(tmp,out);
   }
   this.log('map','Map saved · '+data.passes+' passes',{room:data.room,position:null,file,metres:data.info?.totalMetres,groups:data.info?.groups,evidence:data.info?.evidence});
  }).catch(()=>{this.failed=true;});
 }
 checkpoint(dir){
  if(this.lowSpace)return;
  const file=path.join(dir,'master-room.json');
  this.reading=(this.reading||Promise.resolve()).then(async()=>{
   try{this.snapshot(await fs.promises.readFile(file,'utf8'));}
   catch(e){if(e.code!=='ENOENT')this.failed=true;}
  });
 }
 async close(){
  await this.reading;
  await this.pending;this.log('server','History closed');
  if(this.out&&!this.out.destroyed)await new Promise(resolve=>this.out.end(resolve));
 }
}
