'use strict';
const $=x=>document.getElementById(x),id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
let s=null,map=[],mapV=-1,seq=Date.now()*1000,timer=null,dir=null,busy=false,claimBusy=false,gen=0,toast=null,polling=false,camSeq=null,previewOn=true,obstacle=false;
function next(){return ++seq;}
async function req(url,v,keepalive=false){const r=await fetch(url,v===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v),keepalive});if(!r.ok){const j=await r.json().catch(()=>({}));throw Error(j.error||'Connection error');}return r.json();}
function error(e){$('toast').textContent=e.message||String(e);$('toast').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('toast').hidden=true,4000);}
async function action(action,v={},quiet=false,keepalive=false){try{await req('/api/action',{action,id,...v},keepalive);return true;}catch(e){if(!quiet)error(e);if(/Control expired|Take control first|Another controller/.test(e.message)){cancel(false);if(s){s={...s,owner:null,armed:false,bench:false};render();}void poll();}return false;}}
function own(){return s?.owner===id&&!document.hidden}
function hardwareReady(){return !!(s?.connected&&s.phone?.usb&&s.phone?.board==='RTR_520'&&s.phone?.enabled&&!s.phone?.bumper);}
function render(){
 $('login').hidden=true;$('main').hidden=false;$('mode').textContent=s.live?'LIVE':'SIMULATION';$('link').textContent=s.connected?'● Robot connected':'○ Phone offline';$('armed').textContent=s.locked?'Stop latched':s.bench?'Bench test · '+s.benchRemaining+'s':s.armed?'Enabled':'Disarmed';$('status').textContent=s.status;
 $('sonar').textContent=s.sonar==null?'—':Math.round(s.sonar)+' cm';$('battery').textContent=s.voltage==null?'—':s.voltage.toFixed(2)+' V';$('batteryDetail').textContent=s.batteryCutoff==null?'Waiting for voltage':(s.batteryReady?'Ready':s.voltage==null?'Stale':'Low')+' · cutoff '+s.batteryCutoff.toFixed(2)+' V'+(s.batteryAge==null?'':' · '+s.batteryAge+' ms');$('rpm').textContent=s.phone?.rpm?.map(Math.round).join(' / ')||'—';$('tracking').textContent=s.tracking?'Tracking':'Unavailable';$('depth').textContent=s.depthFresh?'Live':'Unavailable';$('phoneBattery').textContent=s.phone?.phoneBattery==null?'—':Math.round(s.phone.phoneBattery)+'%';$('mapState').textContent=s.tracking?(s.live?'AR session active':'Simulated map'):'Tracking unavailable';
 const names={v:'voltage',s:'sonar',i:'turn indicators',b:'bumpers',wf:'front RPM',wb:'rear RPM',wm:'middle RPM',lf:'headlights',lb:'rear LEDs',ls:'status LEDs'};
 $('hardware').textContent=s.phone?.board?(s.phone.board+' · USB '+(s.phone.usb?'connected':'offline')+' · '+(s.phone.parts.map(p=>names[p]||p).join(', ')||'Awaiting features')):'Waiting for RTR-520 firmware feature report';
 $('motor').textContent='Motor request: '+Math.round(s.cmd.l*100)+'% / '+Math.round(s.cmd.r*100)+'%';
 const o=own(),idle=s.mode==='idle',ready=hardwareReady(),manual=o&&s.armed&&!s.locked&&['idle','recording'].includes(s.mode);
 $('controlState').textContent=o?'You have control':s.owner?'Another controller active':'Click Take control';
 $('controlState').className=o?'control-active':'control-wait';
 $('phoneReady').textContent=ready?'Phone control enabled':s.phone?.board==='RTR_520'?'On Huawei, tap Enable control.':'Connect RTR-520 by USB and allow RoboRoute access.';
 $('claim').disabled=!!s.owner;$('claim').textContent=o?'Control active':s.owner?'Controller in use':'Take control';$('releaseOwner').disabled=!o;$('stop').disabled=false;$('reset').disabled=!(o&&s.locked);$('enable').disabled=!(o&&idle&&ready&&!s.armed&&!s.locked&&s.sonarVerified&&s.tracking&&s.batteryReady&&s.sonar>=45);$('commission').disabled=!o;$('bench').disabled=!(o&&idle&&!s.armed&&!s.locked&&ready&&s.batteryReady);
 document.querySelectorAll('[data-dir]').forEach(b=>b.disabled=!manual);$('zero').disabled=!o;
 for(const k of ['home','kitchen']){const rt=s.routes[k];$(k+'Info').textContent=rt?rt.meters.toFixed(1)+' m · '+rt.points.length+' spatial points':'Teach this route first';$(k).disabled=!(o&&s.armed&&!s.bench&&idle&&rt&&s.tracking&&s.depthFresh);}
 $('record').disabled=!(o&&s.armed&&!s.bench&&idle&&s.tracking);$('save').disabled=!(o&&s.mode==='recording');$('slot').disabled=!idle||!o;$('recordInfo').textContent=s.record?s.record.points.length+' points · recording':s.mission?'Waypoint '+s.mission.index+'/'+s.mission.total:'Ready';
 $('sonarCheck').textContent=s.sonarVerified?'Sonar near/far check passed. Confirm actual measured distance.':s.nearSeen?'Now remove the object and leave 60 cm clear.':'Hold a flat object 20–30 cm in front of sonar, then remove it.';
 $('simControls').hidden=s.live;$('sound').textContent=s.sound?'Sound on':'Sound off';$('light').disabled=!o;$('sound').disabled=!o;$('beep').disabled=!o;
 $('togglePreview').textContent=previewOn?'Hide preview':'Show preview';$('togglePreview').setAttribute('aria-pressed',String(previewOn));
 if(!previewOn){camSeq=null;$('camera').hidden=true;$('camera').removeAttribute('src');$('cameraPlaceholder').hidden=false;$('cameraPlaceholder').textContent='Mac preview paused · phone tracking active';$('camState').textContent='Preview off';}
 else if(s.camera!=null){if(s.camera!==camSeq){camSeq=s.camera;$('camera').src='/api/camera?v='+camSeq;}$('camera').hidden=false;$('cameraPlaceholder').hidden=true;$('camState').textContent='Live';}
 else{$('camera').hidden=true;$('cameraPlaceholder').hidden=false;$('cameraPlaceholder').textContent=s.live?'No live camera':'Simulation: no camera';$('camState').textContent=s.live?'Waiting for image':'Simulation';}
 draw();
}
function draw(){const c=$('map'),ctx=c.getContext('2d'),w=c.width,h=c.height,cell=s.cell;
 ctx.fillStyle='#101e28';ctx.fillRect(0,0,w,h);let pts=map.map(a=>({x:(a[0]+.5)*cell,z:(a[1]+.5)*cell}));for(const r of Object.values(s.routes))if(r)pts.push(...r.points);if(s.record)pts.push(...s.record.points);if(s.pose)pts.push(s.pose);if(!pts.length){ctx.fillStyle='#a9bdcc';ctx.font='18px system-ui';ctx.textAlign='center';ctx.fillText('Waiting for spatial data',w/2,h/2);return;}
 const minX=Math.min(...pts.map(p=>p.x))-.4,maxX=Math.max(...pts.map(p=>p.x))+.4,minZ=Math.min(...pts.map(p=>p.z))-.4,maxZ=Math.max(...pts.map(p=>p.z))+.4,k=Math.min(w/(maxX-minX),h/(maxZ-minZ)),tx=x=>(x-(minX+maxX)/2)*k+w/2,tz=z=>(z-(minZ+maxZ)/2)*k+h/2;
 for(const [i,j,b] of map){ctx.fillStyle=b?'#e97757':'#36566b';ctx.fillRect(tx(i*cell),tz(j*cell),cell*k+.3,cell*k+.3);}
 function line(points,color,width){if(!points?.length)return;ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineJoin='round';points.forEach((p,i)=>i?ctx.lineTo(tx(p.x),tz(p.z)):ctx.moveTo(tx(p.x),tz(p.z)));ctx.stroke();}
 for(const [slot,r] of Object.entries(s.routes)){if(r){line(r.points,slot==='kitchen'?'#55aaff':'#ca9aff',3);let p=r.points.at(-1);ctx.fillStyle='#f4fbff';ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),6,0,2*Math.PI);ctx.fill();ctx.font='bold 14px system-ui';ctx.textAlign='left';ctx.fillText(slot==='kitchen'?'Kitchen':'Living room',tx(p.x)+9,tz(p.z)-9);}}
 line(s.record?.points,'#ffc777',3);line(s.planned,'#53e6a8',4);
 if(s.pose){const p=s.pose;ctx.save();ctx.translate(tx(p.x),tz(p.z));ctx.rotate(p.yaw);ctx.fillStyle='#f6b15e';ctx.beginPath();ctx.arc(0,0,Math.max(6,s.radius*k),0,2*Math.PI);ctx.strokeStyle='#f6b15e';ctx.lineWidth=2;ctx.stroke();ctx.beginPath();ctx.moveTo(12,0);ctx.lineTo(-7,-8);ctx.lineTo(-7,8);ctx.closePath();ctx.fill();ctx.restore();}
}
async function poll(){if(polling)return;polling=true;try{const v=await req('/api/state?map='+mapV);if(v.map){map=v.map;mapV=v.mapVersion;}s=v;render();}catch(e){if(!s){$('login').hidden=false;$('main').hidden=true;}else{$('link').textContent='○ Dashboard link lost';$('status').textContent='Robot should stop. Use physical power cutoff if needed.';cancel(false);document.querySelectorAll('[data-dir],.mission,#record,#enable,#claim,#reset,#bench').forEach(b=>b.disabled=true);}}finally{polling=false;}}
$('loginForm').onsubmit=async e=>{e.preventDefault();try{await req('/api/login',{pin:$('pin').value.trim()});await action('claim');await poll();}catch(e){$('loginError').textContent=e.message;}};
$('togglePreview').onclick=()=>{previewOn=!previewOn;if(s)render();};
$('claim').onclick=async()=>{if(await action('claim'))await poll();};$('releaseOwner').onclick=async()=>{cancel(false);if(await action('release-owner'))await poll();};$('stop').onclick=()=>{cancel(false);action('stop');};$('reset').onclick=()=>action('reset');$('commission').onclick=()=>$('setup').showModal();$('closeSetup').onclick=()=>$('setup').close();
function checks(){return {physical:$('physical').checked,lifted:$('lifted').checked,direction:$('direction').checked,stop:$('stopTest').checked,loss:$('loss').checked,sonar:$('sonarTest').checked,clear:$('clear').checked};}
$('saveChecks').onclick=()=>$('setup').close();$('applyRadius').onclick=()=>action('geometry',{radius:Number($('radius').value)/100});$('bench').onclick=async()=>{if(await action('arm',{mode:'bench',checks:checks()}))$('setup').close();};$('enable').onclick=async()=>{if(!Object.entries(checks()).filter(([k])=>k!=='lifted').every(([,v])=>v)){$('setup').showModal();return;}await action('arm',{mode:'floor',checks:checks()});};
$('record').onclick=()=>action('record',{slot:$('slot').value});$('save').onclick=()=>{cancel(false);action('save');};for(const k of ['home','kitchen'])$(k).onclick=()=>action('mission',{slot:k});
$('light').onchange=()=>action('aux',{light:Number($('light').value)/100});$('sound').onclick=()=>action('aux',{sound:!s.sound});$('beep').onclick=()=>action('aux',{tone:true});$('simObstacle').onclick=()=>{obstacle=!obstacle;action('sim-obstacle',{enabled:obstacle});};
const dirs={up:[1,1],down:[-1,-1],left:[-1,1],right:[1,-1]};
async function drive(g){if(busy||!dir||g!==gen)return;busy=true;const [l,r]=dirs[dir],p=s?.bench?.8:.65;const ok=await action('manual',{l:l*p,r:r*p,seq:next()},false);busy=false;if(!ok&&g===gen)cancel();}
function start(d,b){if(b.disabled||dir)return;dir=d;const g=++gen;b.classList.add('active');drive(g);timer=setInterval(()=>drive(g),100);}
function cancel(send=true){const was=dir;dir=null;gen++;clearInterval(timer);document.querySelectorAll('.active').forEach(b=>b.classList.remove('active'));if(send&&was)action('release',{seq:next()},true,true);}
document.querySelectorAll('[data-dir]').forEach(b=>{b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);start(b.dataset.dir,b);};for(const k of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(k,()=>cancel());b.onkeydown=e=>{if([' ','Enter'].includes(e.key)&&!e.repeat){e.preventDefault();start(b.dataset.dir,b);}};b.onkeyup=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();cancel();}};});
$('zero').onclick=()=>{cancel(false);action('release',{seq:next()});};
// On hide, cancel all local motion and release the actual owner. No auto-rearm.
function suspend(){cancel(false);if(s?.owner===id){action('release-owner',{},true,true);}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else void poll();});
window.addEventListener('pagehide',suspend);window.addEventListener('blur',()=>cancel());
(async()=>{await poll();if(s&&!s.owner&&!document.hidden)await action('claim');setInterval(poll,350);setInterval(async()=>{if(!claimBusy&&own()&&!document.hidden){claimBusy=true;await action('heartbeat',{},true);claimBusy=false;}},250);})();
