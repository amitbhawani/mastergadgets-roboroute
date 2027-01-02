// Supervised, single-tab remote. Its cookie grants no dashboard access.
// Only a signed-in local operator can start a parked RC session.
import crypto from 'node:crypto';
const random=()=>crypto.randomBytes(16).toString('hex');
const axes={up:[.8,.8],down:[-.8,-.8],left:[-.8,.8],right:[.8,-.8],
 ul:[.65,.8],ur:[.8,.65],dl:[-.65,-.8],dr:[-.8,-.65]};
export class Tablet{
 constructor(engine,now=()=>performance.now()){
  this.e=engine;this.now=now;this.until=-Infinity;this.session=null;
  this.tab=null;this.owner=null;this.last=-1;this.tickets=new Map();
 }
 get present(){return !!this.tab&&this.now()<this.until;}
 get active(){return !!this.owner&&this.e.owner===this.owner&&this.e.armed&&this.e.rcManual;}
 check(){
  if(!this.owner)return;
  if(!this.active||!this.present||!this.e.tracking||!this.e.mapReady||this.e.layer?.error||this.e.layer?.limit||this.e.atlas?.error){
   this.end();
  }
 }
 end(){
  if(this.owner&&this.e.owner===this.owner){
   if(this.e.armed)this.e.stop('iPad drive ended. Check robot before restarting.',true);
   if(this.e.owner===this.owner)this.e.releaseOwner(this.owner);
  }
  this.owner=null;this.tickets.clear();
 }
 login(){
  this.check();
  if(this.present||this.owner)throw Error('Another iPad is connected.');
  this.tab=null;this.session=random();return this.session;
 }
 start(id,checks){
  this.check();const e=this.e;
  if(!this.present||this.owner||e.armed||e.mode!=='idle'||e.pausedRecord||e.mapDraft)throw Error('Connect one iPad and park the robot first.');
  if(!e.phone?.rpmFresh||!e.phone.rpm?.every(n=>Math.abs(n)<3)||!e.localMapReady&&!e.tracking)throw Error('Wait for a stationary robot and phone tracking.');
  if(e.rcFrontProblem(1,1)||!(e.phone.sonar>100))throw Error('Wait for fresh sonar and more than 1 m of front clearance.');
  if(e.owner)e.releaseOwner(id);
  const owner=random();
  try{
   e.startDrive(owner,{...checks,frontStop:100},'rc');
   this.owner=owner;this.last=-1;this.tickets.clear();
  }catch(err){if(e.owner===owner)e.releaseOwner(owner);throw err;}
 }
 receive(v){
  this.check();
  if(!/^[a-f0-9]{32}$/.test(v.tab))throw Error('Reload iPad controls.');
  if(this.tab!==v.tab&&this.present)throw Error('Close the other iPad tab.');
  if(v.action==='exit'){
   if(this.tab===v.tab){this.end();this.tab=null;this.until=-Infinity;}
   return {};
  }
  if(v.action==='poll'){
   this.tab=v.tab;this.until=this.now()+900;
   if(this.active)this.e.heartbeat(this.owner);
   const ticket=this.active?random():null;
   for(const [k,t] of this.tickets)if(t<=this.now())this.tickets.delete(k);
   if(ticket)this.tickets.set(ticket,this.now()+450);
   const problem=this.e.rcFrontProblem(1,1);
   return {active:this.active,ticket,blocked:!!problem||this.e.rcFrontBlocked,
    metres:this.e.layer?.metres||0};
  }
  if(v.action==='stop'){this.end();return {};}
  if(!this.active||this.tab!==v.tab||!Number.isSafeInteger(v.seq)||v.seq<=this.last)throw Error('Release and wait for the Mac.');
  this.last=v.seq;
  if(v.action==='release'){this.e.release(this.owner,v.seq);return {};}
  if(v.action!=='move'||!Object.hasOwn(axes,v.dir)||!(this.tickets.get(v.ticket)>this.now())){
   this.e.release(this.owner,v.seq);throw Error('Release and press again.');
  }
  this.e.manual(this.owner,...axes[v.dir],v.seq);
  return {};
 }
}
