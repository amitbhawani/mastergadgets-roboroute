'use strict';
const $=id=>document.getElementById(id),buttons=[...document.querySelectorAll('[data-dir]')];
const tab=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
let held=null,ticket=null,seq=0,moving=false,polling=false,since=0,epoch=0,blocked=true;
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
 lift();ticket=null;buttons.forEach(b=>b.disabled=true);$('message').textContent=msg;
}
function stop(){epoch++;pause('Stopped. Ask the adult at the Mac to restart.');send('stop');}
$('halt').onclick=$('stop').onclick=stop;
function forward(d){return ['up','ul','ur'].includes(d);}
async function poll(){
 if(polling||document.hidden)return;
 polling=true;const cycle=epoch,at=performance.now();
 try{
  const v=await post({action:'poll'});
  if(cycle!==epoch||document.hidden||performance.now()-at>430)return;
  since=at;$('remote').hidden=false;$('login').hidden=true;$('stop').disabled=false;
  if(!v.active){pause('Connected. Ask an adult to select Enable iPad on the Mac.');return;}
  blocked=v.blocked;ticket=v.ticket;
  if(held&&blocked&&forward(held.dir))lift();
  buttons.forEach(b=>b.disabled=blocked&&forward(b.dataset.dir));
  $('message').textContent=blocked?'Forward paused. Check clearance.':'Mapping  ·  '+v.metres.toFixed(2)+' m this pass';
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
window.addEventListener('blur',()=>{if(held||ticket)leave();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)leave();else void poll();});
setInterval(()=>{if($('login').hidden)void poll();},150);
setInterval(()=>{if(ticket&&performance.now()-since>400)pause('Checking link…');else void move();},90);
void poll();
