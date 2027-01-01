'use strict';
const $=x=>document.getElementById(x),id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
let s=null,map=[],mapV=-1,seq=Date.now()*1000,timer=null,desired=null,pending=false,busy=false,claimBusy=false,gen=0,toast=null,polling=false,camSeq=null,previewOn=true,obstacle=false,rcConfirmed=false,verifiedClearance=100;
const held=new Map();
function next(){return ++seq;}
async function req(url,v,keepalive=false){const r=await fetch(url,v===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v),keepalive});if(!r.ok){const j=await r.json().catch(()=>({}));throw Error(j.error||'Connection error');}return r.json();}
function error(e){$('toast').textContent=e.message||String(e);$('toast').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('toast').hidden=true,4000);}
async function action(action,v={},quiet=false,keepalive=false){try{await req('/api/action',{action,id,...v},keepalive);return true;}catch(e){if(!quiet)error(e);if(/Control expired|Take control first|Another controller/.test(e.message)){cancel(false);if(s){s={...s,owner:null,armed:false,bench:false};render();}void poll();}return false;}}
function own(){return s?.owner===id&&!document.hidden}
function hardwareReady(){return !!(s?.connected&&s.phone?.usb&&s.phone?.board==='RTR_520'&&s.phone?.enabled&&!s.phone?.bumper);}
function render(){
 $('login').hidden=true;$('main').hidden=false;$('mode').textContent=s.live?'LIVE':'SIMULATION';$('link').textContent=s.connected?'● Robot connected':'○ Phone offline';$('armed').textContent=s.locked?'Stop latched':s.bench?'Bench test · '+s.benchRemaining+'s':s.mode==='floor-check'?'Braking test':s.armed?(s.rcManual?'Direct RC ready · 80% max':'Driving enabled'):'Disarmed';$('status').textContent=s.status;
 $('sonar').textContent=s.sonar==null?'—':Math.round(s.sonar)+' cm';$('battery').textContent=s.voltage==null?'—':s.voltage.toFixed(2)+' V';$('batteryDetail').textContent=s.batteryCutoff==null?'Waiting for voltage':(s.batteryReady?'Ready':s.voltage==null?'Stale':'Low')+' · cutoff '+s.batteryCutoff.toFixed(2)+' V'+(s.batteryAge==null?'':' · '+s.batteryAge+' ms');$('rpm').textContent=s.phone?.rpm?.map(Math.round).join(' / ')||'—';$('tracking').textContent=s.tracking?'Tracking':'Unavailable';$('depth').textContent=s.depthFresh?'Live':({'floor-not-recognized':'Floor not recognized','waiting-fresh-depth':'Waiting for fresh depth','sparse-depth':'Too few valid points','unsupported':'Unsupported','depth-error':'Depth error'}[s.phone?.depthState]||'Unavailable');$('phoneBattery').textContent=s.phone?.phoneBattery==null?'—':Math.round(s.phone.phoneBattery)+'%';$('mapState').textContent=s.tracking?(s.live?'AR session active':'Simulated map'):'Tracking unavailable';
 const names={v:'voltage',s:'sonar',i:'turn indicators',b:'bumpers',wf:'front RPM',wb:'rear RPM',wm:'middle RPM',lf:'headlights',lb:'rear LEDs',ls:'status LEDs'};
 $('hardware').textContent=s.phone?.board?(s.phone.board+' · USB '+(s.phone.usb?'connected':'offline')+' · '+(s.phone.parts.map(p=>names[p]||p).join(', ')||'Awaiting features')):'Waiting for RTR-520 firmware feature report';
 const last=s.lastMotionStop;
 $('motionMetrics').textContent=s.tracking?'Camera '+Number(s.poseSpeed||0).toFixed(2)+' m/s · turn '+Math.round((s.angularSpeed||0)*180/Math.PI)+'°/s':'Tracking unavailable';
 $('lastMotionStop').hidden=!last;
 $('lastMotionStop').textContent=last?'Last motion stop: '+last.reason+' · '+last.speed.toFixed(2)+' m/s · '+Math.round(last.angular*180/Math.PI)+'°/s · '+Math.round(last.seconds*1000)+' ms · request '+Math.round(Math.max(Math.abs(last.demand.l),Math.abs(last.demand.r))*100)+'% · RPM '+(last.rpm?.map(Math.round).join('/')||'—'):'No motion stop captured in this session.';
 $('motor').textContent='Motor output: '+Math.round(s.cmd.l*100)+'% / '+Math.round(s.cmd.r*100)+'%';
 const o=own(),idle=s.mode==='idle',ready=hardwareReady(),available=!s.owner||o,manual=o&&s.armed&&!s.locked&&['idle','recording'].includes(s.mode);
 $('controlState').textContent=o?'You have control':s.owner?'Another controller active':'Click Take control';
 $('controlState').className=o?'control-active':'control-wait';
 $('phoneReady').textContent=s.phone?.bumper?'Bumper event — inspect and enable on Huawei':ready?'Phone ready':s.phone?.localStop?'Phone STOP latched — inspect and reset locally':s.phone?.board==='RTR_520'?(s.phone?.autoReconnectSupported?'Preparing automatically':'On Huawei, tap Connect / prepare robot.'):'Connect RTR-520 by USB and allow RoboRoute access.';
 const cutoff=s.rcFrontStop||100,frontWarning=s.sonar!=null&&s.sonar<=cutoff?'Front sonar '+Math.round(s.sonar)+' cm / '+cutoff+' cm stop · forward blocked. Reverse or turn away when clear.':null;
 const nextStep=s.rcManual?(frontWarning||s.speedGovernor||(s.rcFrontBlocked?'Release the arrows, then press again.':s.mode==='recording'?'Recording your route — drive manually, release arrows at the destination, then Save route.':s.teachingReady?'Ready to teach — select the direction and click Record.':'Manual driving ready; Record requires live tracking and sonar.')) :!s.connected?'Waiting for Huawei to reconnect automatically (RC15). Keep RoboRoute open.':s.phone?.bumper?'Bumper activated. Inspect rods and cables, then prepare robot on Huawei.':!ready?(s.phone?.localStop?'Phone STOP latched — inspect and reset locally.':s.phone?.autoReconnectSupported?'Preparing robot automatically — please wait.':'On Huawei tap Connect / prepare robot.'):!s.batteryReady?'Waiting for a fresh, sufficient robot battery reading.':!s.sonarVerified?((s.phone?.rcPower80Supported&&s.phone?.directManualSupported)?'Start driving, then Record. Sonar commissioning is needed only before autonomous delivery.':s.nearSeen?'Sonar: remove the object until the reading is at least 60 cm.':'Sonar: hold a flat object 20–30 cm in front for a moment, then remove it.'):!s.tracking?(s.phone?.directManualSupported?'Direct RC available; camera tracking needed only for route mode.':'Wait for phone tracking; point at a well-lit textured area.'):s.sonar==null?'No fresh sonar reading. Point at a clear, measurable area.':s.sonar<45?((s.phone?.rcPower80Supported&&s.phone?.directManualSupported)?'Front sonar close. Direct RC requires clear front clearance.':'Clear at least 45 cm in front of the robot.'):!available?'Another controller has control; release it on that device.':s.armed?(s.bench?'Lifted wheels only — press and hold arrows.':s.mode==='floor-check'?'Observe the short floor pulse and physical stop.':s.speedGovernor||((s.sonar<75+Math.min(45,Math.max(0,s.poseSpeed||0)*65)&&!s.bench?'Obstacle ahead — slowing. Keep the path clear.':'Drive manually or record your route.'))):s.locked?'Robot stopped. Inspect it, then click Start driving.':'Ready — click Start driving.';
 $('nextStep').textContent=nextStep;
 $('claim').disabled=!!s.owner;$('claim').textContent=o?'Control active':s.owner?'Controller in use':'Take control';$('releaseOwner').disabled=!o;$('stop').disabled=false;$('reset').disabled=!(o&&s.locked);$('enable').hidden=!Object.values(s.routes).some(Boolean)||!!s.pausedRecord;$('enable').disabled=!(available&&idle&&(!s.armed||s.rcManual&&o&&!held.size&&!s.cmd.l&&!s.cmd.r));$('enable').textContent=s.armed&&!s.rcManual?'Autonomous driving ready':'Prepare autonomous delivery';$('rcManual').disabled=!(available&&idle&&!s.armed&&ready&&s.batteryReady&&(s.phone?.rcPower80Supported&&s.phone?.directManualSupported));$('rcManual').textContent=s.rcManual?'Direct RC ready · 80% max':'Start driving';$('rcInfo').textContent=(s.phone?.rcPower80Supported&&s.phone?.directManualSupported)?'80% max motor command · '+(s.rcManual?cutoff:$('frontClearance').value||60)+' cm front stop · adult beside robot.':'Requires RC13 or newer Android.';$('commission').disabled=!(available&&!s.armed);$('bench').disabled=!(available&&idle&&!s.armed&&ready&&s.batteryReady);$('pulse').disabled=!(available&&idle&&!s.armed&&ready&&s.batteryReady&&s.tracking&&s.sonarVerified&&s.sonar>=100);
 $('frontClearance').disabled=!!s.armed; if(s.rcManual)$('frontClearance').value=String(cutoff);
 if(!manual&&held.size)cancel();
 document.querySelectorAll('[data-dir]').forEach(b=>b.disabled=!manual);$('zero').disabled=!o;
 for(const k of ['home','kitchen']){const rt=s.routes[k];$(k+'Info').textContent=rt?(!s.depthFresh?'Waiting for live depth':rt.meters.toFixed(1)+' m · ready'):'Teach this route first';$(k).disabled=!(o&&(s.armed||s.commissioned)&&!s.locked&&!s.bench&&!s.rcManual&&idle&&rt&&!s.pausedRecord&&s.tracking&&s.depthFresh);}
 $('record').disabled=!(o&&s.teachingReady&&idle&&!held.size&&!s.cmd.l&&!s.cmd.r);$('record').textContent=s.pausedRecord?'Resume recording':'● Record';$('discardDraft').hidden=!s.pausedRecord;$('discardDraft').disabled=!o||!idle||held.size>0;$('save').disabled=!(o&&s.mode==='recording');$('slot').disabled=!idle||!o||!!s.pausedRecord;if(s.pausedRecord)$('slot').value=s.pausedRecord.slot;$('recordInfo').textContent=s.record?s.record.points.length+' points · recording':s.pausedRecord?'Paused · progress kept':s.mission?'Waypoint '+s.mission.index+'/'+s.mission.total:s.teachingReady?'Ready to record':s.armed&&!s.tracking?'Waiting for tracking':s.armed&&s.sonar==null?'Waiting for sonar':'Start driving first';
 $('sonarCheck').textContent=s.sonarVerified?'Sonar near/far check passed. Confirm actual measured distance.':s.nearSeen?'Now remove the object and leave 60 cm clear.':'Hold a flat object 20–30 cm in front of sonar, then remove it.';
 $('simControls').hidden=s.live;$('sound').textContent=s.sound?'Sound on':'Sound off';$('autoLight').disabled=!o||!s.phone?.previewControl;$('autoLight').textContent=!s.phone?.previewControl?'Auto lights need RC7 phone':s.autoLight?'Auto headlights on':'Auto headlights off';if(s.autoLight)$('light').value=Math.round(s.light*100);$('light').disabled=!o;$('sound').disabled=!o;$('rearLight').disabled=!o;$('rearLight').textContent=s.rearLight?'Rear lights on':'Rear lights off';$('turnLights').disabled=!o;$('turnLights').textContent=s.turnLights?'Turn indicators auto':'Turn indicators off';$('beep').disabled=!o;
 $('togglePreview').textContent=previewOn?'Hide preview':'Show preview';$('togglePreview').setAttribute('aria-pressed',String(previewOn));
 if(!previewOn){camSeq=null;$('camera').hidden=true;$('camera').removeAttribute('src');$('cameraPlaceholder').hidden=false;$('cameraPlaceholder').textContent=s.phone?.previewControl&&s.phone?.previewEnabled===false?'Phone video paused · tracking active':'Mac preview paused · tracking active';$('camState').textContent='Preview off';}
 else if(s.camera!=null){if(s.camera!==camSeq){camSeq=s.camera;$('camera').src='/api/camera?v='+camSeq;}$('camera').hidden=false;$('cameraPlaceholder').hidden=true;$('camState').textContent='Live';}
 else{$('camera').hidden=true;$('cameraPlaceholder').hidden=false;$('cameraPlaceholder').textContent=s.live?'No live camera':'Simulation: no camera';$('camState').textContent=s.live?'Waiting for image':'Simulation';}
 draw();
}
function draw(){const c=$('map'),ctx=c.getContext('2d'),w=c.width,h=c.height,cell=s.cell;
 ctx.fillStyle='#101e28';ctx.fillRect(0,0,w,h);let pts=map.map(a=>({x:(a[0]+.5)*cell,z:(a[1]+.5)*cell}));for(const r of Object.values(s.routes))if(r)pts.push(...r.points);if(s.record)pts.push(...s.record.points);if(s.pausedRecord)pts.push(...s.pausedRecord.points);if(s.pose)pts.push(s.pose);if(!pts.length){ctx.fillStyle='#a9bdcc';ctx.font='18px system-ui';ctx.textAlign='center';ctx.fillText('Waiting for spatial data',w/2,h/2);return;}
 const minX=Math.min(...pts.map(p=>p.x))-.4,maxX=Math.max(...pts.map(p=>p.x))+.4,minZ=Math.min(...pts.map(p=>p.z))-.4,maxZ=Math.max(...pts.map(p=>p.z))+.4,k=Math.min(w/(maxX-minX),h/(maxZ-minZ)),tx=x=>(x-(minX+maxX)/2)*k+w/2,tz=z=>(z-(minZ+maxZ)/2)*k+h/2;
 for(const [i,j,b] of map){ctx.fillStyle=b?'#e97757':'#36566b';ctx.fillRect(tx(i*cell),tz(j*cell),cell*k+.3,cell*k+.3);}
 function line(points,color,width){if(!points?.length)return;ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineJoin='round';points.forEach((p,i)=>i?ctx.lineTo(tx(p.x),tz(p.z)):ctx.moveTo(tx(p.x),tz(p.z)));ctx.stroke();}
 for(const [slot,r] of Object.entries(s.routes)){if(r){line(r.points,slot==='kitchen'?'#55aaff':'#ca9aff',3);let p=r.points.at(-1);ctx.fillStyle='#f4fbff';ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),6,0,2*Math.PI);ctx.fill();ctx.font='bold 14px system-ui';ctx.textAlign='left';ctx.fillText(slot==='kitchen'?'Kitchen':'Living room',tx(p.x)+9,tz(p.z)-9);}}
 line(s.record?.points||s.pausedRecord?.points,'#ffc777',3);line(s.planned,'#53e6a8',4);
 if(s.pose){const p=s.pose;ctx.save();ctx.translate(tx(p.x),tz(p.z));ctx.rotate(p.yaw);ctx.fillStyle='#f6b15e';ctx.beginPath();ctx.arc(0,0,Math.max(6,s.radius*k),0,2*Math.PI);ctx.strokeStyle='#f6b15e';ctx.lineWidth=2;ctx.stroke();ctx.beginPath();ctx.moveTo(12,0);ctx.lineTo(-7,-8);ctx.lineTo(-7,8);ctx.closePath();ctx.fill();ctx.restore();}
}
async function poll(){if(polling)return;polling=true;try{const v=await req('/api/state?map='+mapV);if(v.map){map=v.map;mapV=v.mapVersion;}if(!s&&v.phone?.previewControl)previewOn=v.preview!==false;s=v;render();}catch(e){if(!s){$('login').hidden=false;$('main').hidden=true;}else{$('link').textContent='○ Dashboard link lost';$('status').textContent='Robot should stop. Use physical power cutoff if needed.';cancel(false);document.querySelectorAll('[data-dir],.mission,#record,#enable,#rcManual,#claim,#reset,#bench').forEach(b=>b.disabled=true);}}finally{polling=false;}}
$('loginForm').onsubmit=async e=>{e.preventDefault();try{await req('/api/login',{pin:$('pin').value.trim()});await action('claim');await poll();}catch(e){$('loginError').textContent=e.message;}};
$('togglePreview').onclick=()=>{previewOn=!previewOn;if(s){if(own()&&s.phone?.previewControl)void action('aux',{preview:previewOn});render();}};
$('claim').onclick=async()=>{if(await action('claim'))await poll();};$('releaseOwner').onclick=async()=>{cancel(false);if(await action('release-owner'))await poll();};$('stop').onclick=()=>{cancel(false);action('stop');};$('reset').onclick=()=>action('reset');$('commission').onclick=()=>{cancel();document.querySelector('.controller-details').open=false;$('setup').showModal();};$('closeSetup').onclick=()=>$('setup').close();
function checks(){const pre=$('preflight').checked,clearArea=$('clearArea').checked;return {physical:$('physical').checked,lifted:$('lifted').checked,direction:pre,stop:pre,loss:pre,sonar:pre,clearArea,clear:clearArea&&$('brake').checked};}
function checkedForFloor(){const c=checks();return c.physical&&c.direction&&c.stop&&c.loss&&c.sonar&&c.clear;}
async function startFloor(){if(s?.commissioned){$('preflight').checked=true;$('brake').checked=true;}if(!checkedForFloor()){if(!$('setup').open)$('setup').showModal();return;}if(await action('start-drive',{mode:'floor',checks:checks()})){$('setup').close();await poll();}}

$('saveChecks').onclick=async()=>{if(!checkedForFloor()){error(Error('Confirm the physical, floor and braking checks first.'));return;}await startFloor();};$('applyRadius').onclick=async()=>{if(!own()&&!(await action('claim')))return;await action('geometry',{radius:Number($('radius').value)/100});};$('bench').onclick=async()=>{if(await action('start-drive',{mode:'bench',checks:checks()})){$('lifted').checked=false;$('setup').close();await poll();}};$('pulse').onclick=async()=>{if(await action('start-drive',{mode:'floor-check',checks:checks()})){$('setup').close();await poll();}};$('enable').onclick=async()=>{if(s?.rcManual){if(held.size||desired)return;if(!(await action('finish-manual')))return;await poll();}await startFloor();};
$('frontClearance').onchange=()=>{if(s)render();};
$('rcManual').onclick=async()=>{
 const frontStop=Number($('frontClearance').value||60);
 if(!rcConfirmed){
  if(!confirm('Confirm: robot stationary and unloaded, adult at physical switch, clear floor in every direction, and direction/release/STOP and USB/Wi-Fi loss physically verified. RC uses up to 80% motor command, not a calibrated speed.'))return;
  rcConfirmed=true;
 }
 if(frontStop<verifiedClearance){
  if(!confirm(frontStop+' cm reduces the clearance from 100 cm. Confirm that, in an open area at this motor command, you measured stopping distance with ample margin below '+frontStop+' cm. Do not confirm based only on prior movement. Keep an adult at the cutoff.'))return;
  verifiedClearance=frontStop;
 }
 if(await action('start-drive',{mode:'rc',checks:{physical:true,clearArea:true,direction:true,stop:true,loss:true,frontStop,shorterBrakingVerified:frontStop>=verifiedClearance}}))await poll();
};

$('record').onclick=()=>s?.pausedRecord?action('resume-record'):action('record',{slot:$('slot').value});$('discardDraft').onclick=()=>{if(confirm('Discard the paused route?'))action('discard-record');};$('save').onclick=()=>{cancel();action('save');};for(const k of ['home','kitchen'])$(k).onclick=()=>{if(!checks().physical||!checks().clearArea){$('setup').showModal();return;}action('dispatch-delivery',{slot:k,checks:checks()});};
$('autoLight').onclick=()=>action('aux',{autoLight:!s.autoLight});$('light').onchange=()=>action('aux',{light:Number($('light').value)/100});$('rearLight').onclick=()=>action('aux',{rearLight:!s.rearLight});$('turnLights').onclick=()=>action('aux',{turnLights:!s.turnLights});$('sound').onclick=()=>action('aux',{sound:!s.sound});$('beep').onclick=()=>action('aux',{tone:true});$('simObstacle').onclick=()=>{obstacle=!obstacle;action('sim-obstacle',{enabled:obstacle});};
// Each held physical input owns its own direction. Compose the translation
// and steering axes; never replace a held key with a second key.
const vectors={up:[1,0],down:[-1,0],left:[0,-1],right:[0,1],upLeft:[1,-1],upRight:[1,1],downLeft:[-1,-1],downRight:[-1,1]};
const arrowKeys={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right'};
function mix(){
 const directions=new Set([...held.values()].map(v=>v.d));
 let forward=false,back=false,left=false,right=false;
 for(const d of directions){const [t,r]=vectors[d];forward||=t>0;back||=t<0;left||=r<0;right||=r>0;}
 // Conflicting acceleration or steering is neutral, never an unexpected pivot.
 if(forward&&back||left&&right)return null;
 const t=Number(forward)-Number(back),r=Number(right)-Number(left);
 if(!t&&!r)return null;
 if(!t)return [r,-r];                 // Steering alone: rotate in place.
 if(!r)return [t,t];                   // Straight forward or reverse.
 const inner=.8125;                    // 65% versus 80% at full RC demand.
 return r<0?[t*inner,t]:[t,t*inner];   // Both wheels move in the same direction.
}
async function drive(g){
 if(busy||!desired||g!==gen)return;
 busy=true;pending=false;
 const [l,r]=desired,p=(s?.bench||s?.rcManual)?.8:.65;
 const ok=await action('manual',{l:l*p,r:r*p,seq:next()},false);
 busy=false;
 if(!ok&&g===gen){cancel();return;}
 if(pending&&desired)void drive(gen);
}
function refreshInputs(){
 document.querySelectorAll('[data-dir]').forEach(b=>b.classList.remove('active'));
 for(const v of held.values())v.b.classList.add('active');
 const mixed=mix();
 if(!mixed){
  const was=desired;desired=null;pending=false;gen++;clearInterval(timer);timer=null;
  if(was)void action('release',{seq:next()},true,true);
  return;
 }
 desired=mixed;pending=true;
 if(timer===null){const g=++gen;timer=setInterval(()=>drive(g),100);}
 void drive(gen);
}
function start(d,b,source){
 if(b.disabled||held.has(source)||document.hidden||$('setup').open||!own()||!vectors[d])return;
 held.set(source,{d,b});refreshInputs();
}
function cancel(send=true){
 const was=desired;held.clear();desired=null;pending=false;gen++;clearInterval(timer);timer=null;
 document.querySelectorAll('[data-dir]').forEach(b=>b.classList.remove('active'));
 if(send&&was)void action('release',{seq:next()},true,true);
}
function releaseInput(source){if(held.delete(source))refreshInputs();}
document.querySelectorAll('[data-dir]').forEach(b=>{
 b.onpointerdown=e=>{if(e.button!==0||b.disabled)return;e.preventDefault();b.setPointerCapture(e.pointerId);start(b.dataset.dir,b,'pointer:'+e.pointerId);};
 b.addEventListener('pointerup',e=>releaseInput('pointer:'+e.pointerId));
 for(const k of ['pointercancel','lostpointercapture'])b.addEventListener(k,e=>{if(held.has('pointer:'+e.pointerId))cancel();});
 b.onkeydown=e=>{if([' ','Enter'].includes(e.key)&&!e.repeat){e.preventDefault();start(b.dataset.dir,b,'button:'+b.dataset.dir+':'+e.key);}};
 b.onkeyup=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();releaseInput('button:'+b.dataset.dir+':'+e.key);}};
});
const editing=target=>!!target?.closest?.('input,textarea,select,[contenteditable="true"],[role="textbox"]');
document.addEventListener('keydown',e=>{
 const d=arrowKeys[e.key];if(!d||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||editing(e.target)||$('setup').open||document.hidden||!own())return;
 const b=document.querySelector('[data-dir="'+d+'"]');if(!b||b.disabled)return;
 e.preventDefault();if(!e.repeat)start(d,b,'arrow:'+e.key);
});
document.addEventListener('keyup',e=>{if(arrowKeys[e.key]&&held.has('arrow:'+e.key)){e.preventDefault();releaseInput('arrow:'+e.key);}});
document.addEventListener('focusin',e=>{if(editing(e.target)&&held.size)cancel();});
$('zero').onclick=()=>{cancel(false);action('release',{seq:next()});};
// On hide, cancel all local motion and release the actual owner. No auto-rearm.
function suspend(){cancel(false);if(s?.owner===id){action('release-owner',{},true,true);}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else void poll();});
window.addEventListener('pagehide',suspend);window.addEventListener('blur',()=>cancel());
(async()=>{await poll();if(s&&!s.owner&&!document.hidden)await action('claim');setInterval(poll,350);setInterval(async()=>{if(!claimBusy&&own()&&!document.hidden){claimBusy=true;await action('heartbeat',{},true);claimBusy=false;}},250);})();
