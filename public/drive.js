'use strict';
const $=id=>document.getElementById(id),buttons=[...document.querySelectorAll('[data-dir]')];
const tab=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
let held=null,ticket=null,seq=0,moving=false,polling=false,since=0,epoch=0,blocked=true;
let show=true,enabled=false,frameBusy=false,seen=-1,validUntil=0,version=0,url='',generation=-1;
function clearVideo(msg){
 if(url){URL.revokeObjectURL(url);url='';}
 $('camera').hidden=true;$('camera').removeAttribute('src');
 $('placeholder').hidden=false;$('placeholder').textContent=msg;
 $('cameraState').classList.remove('fresh');
 $('cameraState').textContent=show?'Camera waiting':'Camera off';
 validUntil=0;
}
function camera(on){
 if(enabled===on)return;
 enabled=on;version++;seen=-1;
 clearVideo(!show?'Camera off':enabled?'Connecting camera…':'Preview paused');
}
$('toggle').onclick=()=>{
 show=!show;$('toggle').textContent=show?'Hide camera':'Show camera';
 $('toggle').setAttribute('aria-pressed',String(show));
 camera(false);clearVideo(show?'Waiting for camera…':'Camera off');
 void poll();
};
async function frame(){
 if(!enabled||frameBusy||document.hidden)return;
 const ver=version,start=performance.now(),abort=new AbortController();
 const timeout=setTimeout(()=>abort.abort(),1000);
 frameBusy=true;
 try{
  const r=await fetch('/api/tablet',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({tab,action:'frame',seen}),signal:abort.signal,cache:'no-store'});
  if(r.status!==200||r.headers.get('Content-Type')!=='image/jpeg')return;
  const deadline=start+1200-Number(r.headers.get('X-Frame-Age'));
  const src=URL.createObjectURL(await r.blob());
  const probe=new Image();probe.src=src;
  try{await probe.decode();}catch{URL.revokeObjectURL(src);return;}
  if(ver!==version||document.hidden||performance.now()>=deadline){URL.revokeObjectURL(src);return;}
  if(url)URL.revokeObjectURL(url);
  url=src;seen=Number(r.headers.get('X-Frame-Seq'));validUntil=deadline;
  $('camera').src=src;$('camera').hidden=false;$('placeholder').hidden=true;
  $('cameraState').textContent='● Front preview';$('cameraState').classList.add('fresh');
 }catch{}finally{clearTimeout(timeout);frameBusy=false;}
}
setInterval(()=>{if(validUntil&&performance.now()>validUntil)clearVideo('Waiting for a fresh image…');},100);
setInterval(frame,300);

const post=async(data,url='/api/tablet')=>{
 const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tab,...data}),keepalive:['exit','stop','release'].includes(data.action)});
 const v=await r.json();if(!r.ok){if(r.status===401){$('login').hidden=false;$('remote').hidden=true;}throw Error(v.error);}
 return v;
};
function send(action){void post({action,seq:++seq}).catch(()=>{});}
function lift(){
 if(!held)return;
 held.button.classList.remove('on');held=null;send('release');
}
function pause(msg){
 camera(false);
 lift();ticket=null;buttons.forEach(b=>b.disabled=true);$('message').textContent=msg;
}
function stop(){epoch++;pause('Stopped. Ask the adult at the Mac to restart.');send('stop');}
$('stop').onclick=stop;
function brake(){
 epoch++;lift();ticket=null;buttons.forEach(b=>b.disabled=true);
 send('pause');$('message').textContent='Paused. Press an arrow to drive.';
}
$('halt').onpointerdown=e=>{e.preventDefault();brake();};
$('halt').onclick=e=>{if(!e.detail)brake();};
function forward(d){return ['up','ul','ur'].includes(d);}
async function poll(){
 if(polling||document.hidden)return;
 polling=true;const cycle=epoch,at=performance.now();
 try{
  const v=await post({action:'poll',preview:show});
  if(cycle!==epoch||document.hidden||performance.now()-at>430)return;
  since=at;$('remote').hidden=false;$('login').hidden=true;$('stop').disabled=false;
  if(generation!==v.generation){lift();generation=v.generation;}
  seq=Math.max(seq,v.last||0);
  $('message').classList.toggle('warn',!!v.waiting||!!v.blocked||!!v.reason);
  $('range').classList.toggle('alert',v.blocked);
  $('range').textContent=v.active&&v.sonar!=null?'Front '+Math.round(v.sonar)+' cm':'Front —';
  $('travel').textContent=v.active?v.metres.toFixed(2)+' m this pass':'This pass —';
  $('halt').disabled=!v.active;
  if(!v.active){pause((v.reason||'Connected.')+' Select Enable iPad on the Mac.');return;}
  camera(show);
  if(v.waiting){lift();ticket=null;buttons.forEach(b=>b.disabled=true);$('message').textContent='Tracking paused. Lift your finger and wait.';return;}
  blocked=v.blocked;ticket=v.ticket;
  if(held&&blocked&&forward(held.dir))lift();
  buttons.forEach(b=>b.disabled=blocked&&forward(b.dataset.dir));
  $('message').textContent=blocked?(v.sonar==null?'Forward paused. Waiting for sonar.':'Forward paused. Check clearance and release the arrow.'):'Ready to map · Hold an arrow to drive';
 }catch(e){pause(e.message);}finally{polling=false;}
}
async function move(){
 if(!held||moving||!ticket||document.hidden)return;
 const press=held;moving=true;
 try{await post({action:'move',dir:press.dir,ticket,seq:++seq});}
 catch(e){if(held===press)pause(e.message);}finally{moving=false;}
}
for(const b of buttons){
 b.disabled=true;
 b.onpointerdown=e=>{
  if(held||!ticket||e.button!==0||b.disabled||performance.now()-since>400)return;
  e.preventDefault();b.setPointerCapture(e.pointerId);held={button:b,dir:b.dataset.dir,id:e.pointerId};
  b.classList.add('on');void move();
 };
 for(const k of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(k,e=>{if(held?.id===e.pointerId)lift();});
 b.oncontextmenu=e=>e.preventDefault();
}
$('login').onsubmit=async e=>{
 e.preventDefault();
 try{await post({pin:$('pin').value.trim()},'/api/tablet-login');$('pin').value='';$('login').hidden=true;void poll();}
 catch(err){$('message').textContent=err.message;}
};
function leave(){epoch++;pause('Drive paused');send('exit');}
window.addEventListener('pagehide',leave);
window.addEventListener('blur',()=>{if(!document.hidden&&(held||ticket))brake();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)leave();else void poll();});
setInterval(()=>{if($('login').hidden)void poll();},150);
setInterval(()=>{if(ticket&&performance.now()-since>400)pause('Checking link…');else void move();},90);
void poll();
