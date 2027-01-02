'use strict';
const $=x=>document.getElementById(x),id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
let sceneRevision=-1,scenePoints=[],sceneBusy=false,sceneAt=-Infinity;
let view3d=false,spatialRevision=-1,spatialPoints=[],spatialBusy=false,spatialAngle=.65;
let librarySignature='',mapEditing=false,mapTransform=null,mapBusy=false,pointPicking=false;
let s=null,map=[],mapV=-1,seq=Date.now()*1000,timer=null,desired=null,pending=false,busy=false,claimBusy=false,gen=0,toast=null,polling=false,camSeq=null,previewOn=true,obstacle=false,rcConfirmed=false,verifiedClearance=100;
const held=new Map();
function next(){return ++seq;}
async function req(url,v,keepalive=false){const r=await fetch(url,v===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v),keepalive});if(!r.ok){const j=await r.json().catch(()=>({}));throw Error(j.error||'Connection error');}return r.json();}
function error(e){$('toast').textContent=e.message||String(e);$('toast').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('toast').hidden=true,4000);}
async function action(action,v={},quiet=false,keepalive=false){try{await req('/api/action',{action,id,...v},keepalive);return true;}catch(e){if(!quiet)error(e);if(/Control expired|Take control first|Another controller/.test(e.message)){cancel(false);if(s){s={...s,owner:null,armed:false,bench:false};render();}void poll();}return false;}}
// A native window.confirm blocks the 250 ms heartbeat while the user reads it.
// Use a browser dialog that keeps the event loop and safety watchdog running.
function ask(title,message,accept='Confirm'){
 const d=$('confirmDialog');if(d.open||document.hidden)return Promise.resolve(false);
 cancel();$('confirmTitle').textContent=title;$('confirmMessage').textContent=message;$('confirmAccept').textContent=accept;d.returnValue='';
 return new Promise(resolve=>{d.onclose=()=>{const yes=d.returnValue==='yes'&&!document.hidden;d.onclose=null;resolve(yes);};d.showModal();});
}
function own(){return s?.owner===id&&!document.hidden}
function hardwareReady(){return !!(s?.connected&&s.phone?.usb&&s.phone?.board==='RTR_520'&&s.phone?.enabled&&!s.phone?.bumper);}
function trackingHelp(){
 if(s.tracking)return '';
 const r=s.phone?.trackingState;
 if(s.markerless&&!s.persistentFrame)return 'Saved map location not verified yet. No printed marker needed.';
 if(s.persistentRequested&&!s.persistentFrame)return 'Show the fixed, printed home marker to the robot phone camera.';
 return ({'camera-insufficient_light':'Too dark — switch on room lights.','camera-insufficient_features':'Camera needs textured objects — avoid reflections or blank walls.','camera-excessive_motion':'Robot moved too fast for tracking — stop and wait.','camera-camera_unavailable':'Phone camera unavailable — keep RoboRoute foreground.','anchor-paused':'Waiting for original map anchor to relocalize — face previously observed area.','anchor-stopped':'Original map anchor lost — route cannot safely continue.','camera-angle':'Mount phone facing forward, not steeply down.','floor-recovering':'Recovering floor plane — keep the robot stationary. Draft kept.','lens-height-mismatch':'Floor plane no longer agrees with lens height. Keep the robot on the same level floor; on the robot phone use Recheck floor if it persists.','camera-exception':'Camera tracking error — check phone app.','landmark-waiting':'Show the fixed home marker.','landmark-checking':'Hold still while the home marker is verified.','landmark-anchor-paused':'Home anchor paused — wait while stationary.','landmark-shifted':'Home marker moved — restore it to the original mount and reset tracking.','landmark-anchor-lost':'Home anchor lost — reset tracking at the fixed marker.'}[r]||'Tracking unavailable — stop and face a well-lit, previously observed area. Keep phone mounted; do not reset tracking.');
}
let scanData=null,scanBusy=false,scanAt=-Infinity,scanRoom,scanPicking='',scanChoice=null;
let evidence=null,lastAtlasFetch=-Infinity,atlasBusy=false,trailA=null,showEvidence=true;
async function readAtlas(){
 const q=s.scan;
 if(!q?.room||atlasBusy||evidence?.revision===q.atlas.revision||performance.now()-lastAtlasFetch<(s.armed?1200:500))return;
 atlasBusy=true;lastAtlasFetch=performance.now();
 try{
  const r=await req('/api/atlas');
  if(r.room===s?.scan?.room){evidence=r;draw();}
 }catch(e){error(e);}finally{atlasBusy=false;}
}
let master=null,masterRev=-1,masterBusy=false,planStage=false;
function syncMaster(q){
 if(master?.room!==q.room){master=null;masterRev=-1;}
 if(!q.room||!s.masterRev||masterBusy||masterRev===s.masterRev)return;
 const rev=s.masterRev;masterBusy=true;
 req('/api/master-room').then(m=>{
  if(m.room===s?.scan?.room){master=m;masterRev=rev;}
 }).catch(()=>{master={failed:true,room:q.room};}).finally(()=>{masterBusy=false;});
}
let previewRev=-1;
function showOverview(m){
 const box=$('overview');
 box.hidden=planStage||!m?.overview?.length||s.armed;
 if(box.hidden||previewRev===masterRev)return;
 previewRev=masterRev;
 box.replaceChildren();
 for(const g of m.overview){
  const c=document.createElement('canvas');c.width=164;c.height=92;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#0b1825';ctx.fillRect(0,0,164,92);
  ctx.strokeStyle='#b199fa';ctx.lineWidth=1.7;
  for(const path of g.lines){ctx.beginPath();for(const [x,y] of path)ctx.lineTo(x,y);ctx.stroke();}
  const card=document.createElement('span');card.append(c,document.createTextNode(g.passes+' passes · '+g.metres.toFixed(1)+' m'));
  box.append(card);
 }
}
function renderMaster(q,located,ready){
 syncMaster(q);
 const m=master?.room===q.room&&!master?.failed?master:null;
 const busy=s.mode!=='idle'||s.armed||!!s.homeNavigation?.active||!!s.mapDraft||mapEditing||pointPicking||!!scanPicking;
 showOverview(m);
 const pending=m?.pending||[],count=m?.joined||1;
 $('stage').hidden=false;$('stage').disabled=busy;
 $('stage').textContent=planStage?'Back to mapping':'Destinations';
 document.body.classList.toggle('capture',!planStage);
 $('mapDownload').hidden=busy||planStage||!q.positions||!scanData||!m;
 $('mapTitle').textContent=planStage?'Plan a destination':'Master map';
 $('mapState').textContent=q.error||q.atlas.error?'Storage error':s.rcManual?(located?'● Recording':'Position paused'):q.room?'Saved locally':'New room';
 $('masterLine').hidden=false;
 const together=count>1?count+' passes aligned · '+((m.previousMetres||0)+q.metres).toFixed(2)+' m travelled':q.room?'Current pass':'Start anywhere';
 $('masterLine').textContent=master?.failed?'Could not rebuild master map. Check the Mac disk.':
   planStage?'Choose a point on verified floor. Historical markings are for reference only.':
   !q.room?'No Home point needed. Drive to start mapping.':
   together+(pending.length?' · '+pending.length+' awaiting overlap ('+pending.reduce((sum,p)=>sum+p.metres,0).toFixed(2)+' m saved)':q.rooms.length>1&&!m?' · Checking overlap…':'')+(m?.unread?' · '+m.unread+' empty or unreadable':'');
 if(!planStage&&!q.error&&!q.limit){
  if(s.rcManual&&s.rcFrontBlocked&&!s.locked){
   $('status').textContent=s.sonar==null?'Front distance unavailable':s.sonar<=s.rcFrontStop?'Front stop distance reached':'Forward paused. Release arrows before driving.';
  }
  $('scanStats').textContent=(q.metres+(m?.previousMetres||0)).toFixed(2)+' m recorded · '+(q.positions+(m?.previousPositions||0)).toLocaleString()+' positions';
  if(m?.joined>1)$('masterLine').textContent=$('masterLine').textContent.replace(' · '+((m.previousMetres||0)+q.metres).toFixed(2)+' m travelled','');
  if(m?.info&& !planStage){
   const a=m.info;
   $('masterLine').textContent=m.passes===1?'First pass saved':a.groups===1?'All '+m.passes+' passes aligned · '+a.comparisons+' pairs checked':
    m.passes+' passes saved · '+a.comparisons+' pairs checked · '+a.groups+' separate sections · '+count+' in view'+(a.conflicts?' · alignment conflict':'');
   $('scanStats').textContent=(a.totalMetres-m.currentMetres+q.metres).toFixed(2)+' m total travel · '+q.metres.toFixed(2)+' m this pass';
  }
  $('rcManual').textContent='Drive & map';
  $('mapNote').textContent='Blue · this pass    /    Violet · aligned passes    /    Amber · sonar    /    Coral · repeated obstacle estimates';
  if(!planStage&&m?.info?.slam){
   const a=m.info.slam;
   $('masterLine').textContent+=' · '+a.frames+' new keyframes · '+a.loops+' loop constraints · '+a.cycles+' closed scan cycles';
   if(a.activeLoops)$('mapNote').textContent='Mint · corrected path    /    Blue · original    /    Violet · previous passes';
  }
  if(m?.info?.evidence){
   const ev=m.info.evidence;
   $('historyCoverage').textContent='Saved floor · '+ev.passesWithFloor+' of '+m.passes+' passes have floor cells. '+ev.passesWithClearCentre+' have space for a full robot footprint. Live clearance is checked separately.';
   if(!planStage&&!ev.passesWithClearCentre)$('masterLine').textContent+=' · No full floor footprint yet';
  }else $('historyCoverage').textContent='';
  if(q.slamError)$('masterLine').textContent='Visual log failed. Park and check Mac storage.';
  if(q.log&&q.log!=='recording')$('masterLine').textContent+=' · Raw sensor log '+q.log;
  if(!q.atlas.error&&!q.atlas.full)$('atlasMeter').textContent=q.ranges+' sonar points · '+q.atlas.frames+' camera scans this pass';
  if(s.connected&&ready&&s.phone?.mapper&&!s.phone?.bumper&&!s.phone?.localStop&&!s.mapInvalidated&&!q.atlas.error&&!s.homeNavigation?.active&&s.mode==='idle'){
   const range=s.sonar,cut=s.rcFrontStop||60;
   let hint='';
   if(!q.canStart&&!s.armed)hint='Keep the robot parked while the camera finds its position.';
   else if(s.rcManual&&!located)hint='Position lost. Release the arrows and wait for tracking.';
   else if(range==null)hint='Forward paused. No fresh sonar reading. Release the arrows and check the sensor and cable.';
   else if(range<=cut)hint='Forward paused. Sonar reads '+Math.round(range)+' cm within the '+cut+' cm stop distance. Release the arrows.';
   else if(s.rcFrontBlocked||s.phone.directHold)hint='Release all arrows. Check the path before pressing again.';
   else if(!s.locked&&!s.speedGovernor)hint=s.rcManual?(pending.length?'Drive back past familiar furniture to connect saved passes automatically.':'Hold ↑ to drive. Add ← or → to steer. Release to stop.'):'Drive & map saves each pass and checks for overlap automatically.';
   if(s.tablet?.active){
    if(s.tablet.waiting)hint='iPad paused. Release the arrow and wait for tracking.';
    else if(range>cut&&!s.rcFrontBlocked&&!s.phone.directHold)hint='iPad has control · Stay beside the switch. STOP ends the session.';
   }
   else if(s.tablet?.present&&!s.armed)hint=s.owner&&!own()?'Release the other controller.':!q.canStart?'iPad connected. Wait for stationary tracking.':!(range>100)?'iPad connected. Wait for live sonar above 100 cm.':'iPad connected. An adult can now select Enable iPad.';
   if(s.tablet?.reason&&!s.armed&&s.tablet.present)hint=s.tablet.reason+' '+hint;
   if(hint)$('nextStep').textContent=hint;
  }
 }
}
$('mapDownload').onclick=()=>{
 if(!s||s.armed||planStage||!scanData||!master||master.room!==s.scan?.room)return;
 const src=$('map'),out=document.createElement('canvas');out.width=src.width;out.height=src.height+112;
 const g=out.getContext('2d');g.fillStyle='#111f2c';g.fillRect(0,0,out.width,out.height);
 g.fillStyle='#ecf4ff';g.font='bold 19px system-ui';g.fillText('Master Gadgets   /   Room survey',18,29);
 g.font='13px system-ui';g.fillStyle='#a5dfd7';g.fillText($('scanStats').textContent+'   ·   '+master.pending.length+' passes outside this view',18,52);
 g.drawImage(src,0,64);g.fillStyle='#d3e3ee';g.fillText('Blue  Current pass     Violet  Earlier passes     Amber  Sonar     ·     Estimated coverage only',18,out.height-19);
 const link=document.createElement('a');link.href=out.toDataURL('image/png');link.download='Master-Gadgets-Room-Map.png';link.click();
};
$('stage').onclick=()=>{if(!s||s.armed||s.mode!=='idle')return;planStage=!planStage;view3d=false;render();};
function priorLayer(){
 return master&&master.room===s?.scan?.room&&!master.failed&&master.joined>1&&!view3d&&!scanPicking&&!mapEditing?master:null;
}
function drawHistory(ctx,k,tx,tz,line){
 const m=priorLayer();if(!m)return;
 ctx.save();
 if(showEvidence){
  for(const [i,j,ray,echo,feature,depth] of m.cells){
   ctx.fillStyle=depth?'#96a8be70':feature?'#1b948d88':echo?'#ffb8425a':'#21556a63';
   ctx.fillRect(tx(i*.1),tz(j*.1),k*.1+.25,k*.1+.25);
  }
  ctx.fillStyle='#daa552aa';for(const [x,z] of m.echoes)ctx.fillRect(tx(x)-2,tz(z)-2,4,4);
 }
 for(const seg of m.tracks)line(seg,'#b19af2',3);
 ctx.restore();
}

$('padStart').onclick=async()=>{
 if(s?.tablet?.active){cancel(false);await action('stop');await poll();return;}
 if(!s?.tablet?.present||s.armed||held.size)return;
 if(!await ask('Enable supervised iPad drive','The iPad will receive the robot camera preview. An adult must stay at the physical power switch. Verify a clear level area away from people, pets and edges, an unloaded robot, direction, braking, release, STOP and link-loss stopping. Up to 80% command. Front stop 1 m. No rear protection.','Enable iPad'))return;
 await action('start-tablet',{checks:{physical:true,clearArea:true,direction:true,stop:true,loss:true}});await poll();
};
function renderAtlas(q,located,canSelect,ready,frontWarning){
 const a=q.atlas;
 if(!a)return;
 document.body.classList.add('mapper');
 $('atlasTools').hidden=false;
 $('mapTitle').textContent='Room map';
 $('pickScanHome').textContent=scanPicking==='pin'?'Cancel pin':'Set Home';
 $('pickScanHome').hidden=!q.positions||s.armed;
 $('freshScan').hidden=!(q.room&&q.canAlign&&(q.error||q.limit||a.error||a.full));
 $('alignFirst').hidden=!['align','pin'].includes(scanPicking);
 $('alignScan').textContent=scanPicking==='align'?'Cancel match':'Match saved position';
 $('previewTrail').disabled=!canSelect||q.positions<2;
 $('previewTrail').hidden=!q.positions||s.armed;
 $('previewTrail').textContent=scanPicking==='draft'?'Cancel route':'Plan a route';
 $('clearTrail').hidden=!a.planned||s.armed||!!scanPicking;
 $('toggleLayer').hidden=!a.cells;
 $('toggleLayer').textContent=showEvidence?'Path only':'Show room';
 $('toggleLayer').disabled=view3d;
 $('atlasMeter').textContent=a.error?'Map write failed':a.full?'Room detail limit reached':a.frames.toLocaleString()+' camera scans · '+a.cells.toLocaleString()+' observed cells';
 if(!scanPicking)trailA=null;
 const sketch=scanPicking==='draft';
 $('mapNote').textContent=sketch?(trailA?'Choose B on the same path.':'Choose A anywhere on your blue path.'):scanPicking==='pin'?'Select the new Home on the blue line. This does not move the robot.':scanPicking==='align'?'Choose a known spot and check the recorded heading.':view3d?'Drag to rotate the measured scene.':'Blue path · teal camera features · amber sonar · grey estimated surfaces';
 if(!s.homeNavigation?.active&&!s.depthFresh){
  $('pointInfo').textContent=a.planned?'Purple is a saved preview. Autonomous travel needs verified floor.':'You can plan along a recorded path. Automatic driving needs verified floor.';
  $('surveyStats').textContent=sketch?$('mapNote').textContent:a.source==='camera-only'?'Camera estimates only · position uncertain':s.rcManual?'Recording · release arrows to pause':'Home is optional. Drive to add observations.';
 }
 if(located&&!s.armed&&!scanPicking&&ready&&!frontWarning&&!s.locked&&!q.limit&&!q.error)$('nextStep').textContent='Ready to extend this room. Drive & map adds to the saved path.';
 if(!s.armed&&!located&&q.room&&q.canAlign&&s.localMapAction!=='restore'&&ready&&!s.locked&&!scanPicking)
  $('nextStep').textContent='Drive from here to start a new scan, or match a saved position to extend this one.';
 if(!s.armed&&!q.room&&q.canAlign&&ready&&!frontWarning&&!s.locked)$('nextStep').textContent='Ready. Start anywhere and steer with the arrow keys.';
 if(s.rcManual&&!frontWarning&&located&&!s.speedGovernor&&!s.locked)$('nextStep').textContent='Recording your drive. Hold ↑ with ← or → to steer. Release to stop.';
 if(s.locked&&s.phone?.stopReason)$('nextStep').textContent=s.phone.stopReason;
 $('rcManual').textContent=s.rcManual?'Mapping in progress':q.room&&!located?'Drive from here':'Drive & map';
 if(a.error){$('rcManual').disabled=true;$('nextStep').textContent='Check storage on the Mac. Room detail could not be saved.';}
 if(!s.depthFresh&&a.frames)$('sceneState').textContent=a.frames.toLocaleString()+' scans';
 if(!q.positions&&q.canAlign)$('placeState').textContent='Ready';
 if(s.connected&&!s.phone?.mapper)$('nextStep').textContent='Open RoboRoute 1.6 on the OnePlus for independent camera capture.';
 $('atlasTools').classList.toggle('recording',!!s.rcManual);
 renderMaster(q,located,ready);
 void readAtlas();
}
$('previewTrail').onclick=()=>{trailA=null;selectScanPoint('draft');};
$('toggleLayer').onclick=()=>{showEvidence=!showEvidence;render();};
$('clearTrail').onclick=async()=>{
 const room=s.scan.room;if(await mapIdle()&&await action('preview-trail',{room,start:null,end:null})){evidence=null;await poll();}
};
async function draftPoint(hit){
 if(!trailA){trailA=hit;render();return;}
 const room=s.scan.room,start=trailA;
 if(!await mapIdle()||s.scan.room!==room)return;
 if(await action('preview-trail',{room,start,end:hit})){
  evidence=null;scanPicking='';trailA=null;lastAtlasFetch=-Infinity;await poll();
 }
}
function renderEvidence(ctx,k,tx,tz){
 if(!evidence||!showEvidence)return;
 const size=.1*k;
 for(const [i,j,rays,returns,features,depth] of evidence.cells){
  ctx.fillStyle=depth>=2?'#a2afc7ac':features>=2?'#22c1b2bf':returns>=2?'#d79f48b0':features?'#33877d88':depth?'#7890aa70':rays?'#24546d65':'#a8834644';
  ctx.fillRect(tx(i*.1),tz(j*.1),size+.2,size+.2);
 }
 ctx.fillStyle='#bc93e3';
 for(const p of evidence.bridge){ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),2,0,2*Math.PI);ctx.fill();}
}
function drawPlan(ctx,line,tx,tz){
 const plan=evidence?.plan;
 const pin=(p,label)=>{
  if(!p)return;
  ctx.fillStyle='#cda9ff';ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),10,0,2*Math.PI);ctx.fill();
  ctx.fillStyle='#201833';ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.fillText(label,tx(p.x),tz(p.z)+4);
 };
 if(scanPicking==='draft'){if(trailA)pin(scanData?.tracks[trailA[0]]?.[trailA[1]],'A');return;}
 if(!plan||s.armed||scanPicking||pointPicking||mapEditing||s.homeNavigation?.preview)return;
 ctx.save();ctx.setLineDash([7,4]);line(plan,'#dfbaff',5);ctx.restore();
 pin(plan[0],'A');pin(plan.at(-1),'B');
}

async function updateSurvey(){
 const q=s.scan;
 if(!q?.room||scanBusy||scanData?.revision===q.revision||performance.now()-scanAt<500)return;
 scanBusy=true;scanAt=performance.now();
 try{
  const data=await req('/api/survey');
  if(data.room===s?.scan?.room){scanData=data;draw();}
 }catch(e){error(e);}finally{scanBusy=false;}
}
function renderSurvey(available,frontWarning,ready,profile){
 const q=s.scan,located=!!(s.mapConfirmed&&s.mapReady&&s.tracking);
 if(scanRoom!==q.room){
  scanRoom=q.room;scanData=null;evidence=null;lastAtlasFetch=-Infinity;trailA=null;scanPicking='';scanChoice=null;scanAt=-Infinity;
  mapTransform=null;sceneRevision=spatialRevision=-1;scenePoints=[];spatialPoints=[];view3d=false;
  const list=$('roomList');list.replaceChildren();
  for(const name of q.rooms){
   const date=new Date(Number(name.split('-')[1]));
   const o=document.createElement('option');o.value=name;o.textContent='Scan · '+date.toLocaleString();list.appendChild(o);
  }
  list.value=q.room||'';
 }
 if(s.armed||view3d||pointPicking||mapEditing||(scanPicking==='align'&&located)){scanPicking='';scanChoice=null;}
 const parked=available&&!s.armed&&s.mode==='idle'&&!s.mapDraft&&!mapEditing&&!pointPicking&&!view3d;
 const canSelect=parked&&!!scanData?.tracks.length&&!q.error;
 $('scanTools').hidden=false;$('roomList').hidden=q.rooms.length<2;$('roomList').disabled=!parked;
 $('scanStats').textContent=q.error?'Scan storage error. Stop and check your Mac.':q.limit?'Scan full. Stop and start a separate scan.':q.metres.toFixed(2)+' m recorded · '+q.positions+' positions · '+q.ranges+' sonar points'+(q.log&&q.log!=='recording'?' · Raw log '+q.log:'');
 $('scanStats').className=q.error||q.limit?'warning':'';
 $('pickScanHome').hidden=!q.positions;$('pickScanHome').disabled=!canSelect;
 $('pickScanHome').textContent=scanPicking==='pin'?'Cancel pin':'Pin Home on path';
 $('alignScan').hidden=!q.positions||!!s.persistentFrame;
 $('alignScan').disabled=!canSelect||!q.canAlign;
 $('alignScan').textContent=scanPicking==='align'?'Cancel alignment':'Match position';
 $('freshScan').hidden=!q.room||!!s.persistentFrame;$('freshScan').disabled=!parked||!q.canAlign;
 $('alignFirst').hidden=!scanPicking;$('alignFirst').disabled=!canSelect;
 $('alignFirst').textContent=scanPicking==='align'?'Use first position':'Pin first position';
 $('confirmMap').hidden=s.localMapAction!=='restore';$('recoverHome').hidden=true;
 $('findStatus').hidden=true;$('markerHelp').hidden=true;
 $('mapTitle').textContent='Room scan';$('mapState').textContent=q.error?'Storage error':located?'Adding to this room':q.room?'Saved scan':'New room';
 $('mapNote').textContent=view3d?'Drag to rotate measured surfaces.':scanPicking?'Click a point on the blue path. The arrow shows the recorded direction.':'Blue path · amber dots are approximate sonar returns. Gaps stay open.';
 $('map').classList.toggle('planning',!!scanPicking||mapEditing||pointPicking);
 $('setHome').disabled=!(parked&&located&&q.stationary);
 $('rcManual').textContent=s.rcManual?(located?'Scanning · use arrows':'Tracking paused'):'Drive & scan';
 $('rcManual').disabled ||= !q.canStart||!!scanPicking||q.error||q.limit;
 if(!profile?.targets?.home)$('mapHomeInfo').textContent='Pin Home whenever you’re ready';
 $('survey').parentElement.hidden=!s.homeNavigation?.active&&!(located&&s.depthFresh);
 if(!s.depthFresh&&!s.homeNavigation?.active)$('surveyStats').textContent=q.positions?'Path saved · waiting for verified floor to plan routes':'Manual scans save automatically. Home is optional.';
 if(!s.homeNavigation?.active&&s.depthFresh)$('survey').textContent='Auto scan';
 if(!s.depthFresh&&q.positions&&!s.scene?.count&&!s.spatial?.count)$('sceneState').textContent='Path and sonar';
 if(!s.mapConfirmed&&s.localMapAction!=='restore')$('mapState').textContent=q.room?'Saved scan':'Start anywhere';
 if(!located)$('placeState').textContent=q.room?'Unmatched':'Start anywhere';
 if(!located||!s.depthFresh)$('pointInfo').textContent='Path and sonar are saved separately. Route planning needs verified floor.';
 if(!s.homeNavigation?.active&&s.mode==='idle'){
  $('nextStep').textContent=q.error||q.limit?$('scanStats').textContent:!s.connected?'Connect the robot phone.':s.phone?.bumper||s.phone?.localStop||!ready?$('phoneReady').textContent:
  s.mapInvalidated?'Tracking interrupted. Restart phone tracking, then match a saved position.':
  scanPicking?$('mapNote').textContent:
  !s.markerless?'Enable persistent mapping in the phone app.':
  located||!q.room&&q.canStart?frontWarning||(s.rcManual?'Use the arrows. Finish drive when parked.':'Drive & scan records from your current position.'):
  s.localMapAction==='restore'?'Verify the purple position and confirm location.':
  q.canAlign&&q.room?'Match position at a known spot on this path, or start a separate scan.':'Wait for stable camera tracking while parked.';
 }
 renderAtlas(q,located,canSelect,ready,frontWarning);
 void updateSurvey();
}
function selectScanPoint(kind){
 scanPicking=scanPicking===kind?'':kind;scanChoice=null;pointPicking=false;view3d=false;render();
}
async function saveScanPoint(segment,index,kind){
 const room=s.scan.room,p=segment===null?s.pose:scanData?.tracks[segment]?.[index];
 if(!p||!room||mapBusy)return;
 mapBusy=true;scanChoice=p;draw();
 try{
  if(!(await mapIdle())||room!==s.scan.room)return;
  const align=kind==='align';
  const heading=['right','down-right','down','down-left','left','up-left','up','up-right'][(8+Math.round(p.yaw*4/Math.PI))%8];
  const question=align?'Confirm only when parked at this exact recorded spot, facing the same direction. On the map the arrow points '+heading+'. If unsure, cancel and choose Separate scan.':'Save this position as Home? Existing observations stay in place. No motion starts.';
  if(await ask(align?'Match this position':'Save Home',question,align?'Same spot and direction':'Save Home')){
   if(await action(align?'align-scan':'scan-pin',{room,segment,index,confirmed:true}))scanPicking='';
  }
 }finally{scanChoice=null;mapBusy=false;await poll();}
}
$('pickScanHome').onclick=()=>selectScanPoint('pin');
$('alignScan').onclick=()=>selectScanPoint('align');
$('alignFirst').onclick=()=>saveScanPoint(0,0,scanPicking);
$('roomList').onchange=async e=>{
 const room=e.target.value;e.target.value=s.scan.room;
 if(await mapIdle()&&await action('open-room',{room}))await poll();
};
$('freshScan').onclick=async()=>{
 const room=s.scan.room;
 if(await mapIdle()&&await ask('Start a separate scan','The current scan stays in your list. This creates a different room without Home.','Separate scan')){
  if(await action('fresh-scan',{room,confirmed:true}))await poll();
 }
};
function pickOnSurvey(e){
 const m=mapTransform,b=$('map').getBoundingClientRect();
 if(!m||!scanData||mapBusy||!b.width||!b.height)return;
 const x=((e.clientX-b.left)*m.w/b.width-m.w/2)/m.k+m.x,z=((e.clientY-b.top)*m.h/b.height-m.h/2)/m.k+m.z;
 let best=.22,hit;
 scanData.tracks.forEach((a,i)=>a.forEach((p,j)=>{const d=Math.hypot(p.x-x,p.z-z);if(d<best){best=d;hit=[i,j];}}));
 if(hit&&scanPicking==='draft')return draftPoint(hit);
 if(hit)return saveScanPoint(...hit,scanPicking);
 error(Error('Choose a point closer to the blue line.'));
}

let eventRows=[],logKey='',logBusy=false,logTime=0;
function showEvents(){
 const q=$('filterLog').value.trim().toLowerCase(),out=$('logRows');
 out.replaceChildren();
 for(const v of eventRows){
  const when=new Date(v.at).toLocaleString(),item=document.createElement('div');
  const detail=[v.sonarCm!=null?v.sonarCm+' cm':'',v.volts!=null?v.volts.toFixed(2)+' V':'',v.position?'x '+v.position.x.toFixed(2)+' m, z '+v.position.z.toFixed(2)+' m':v.kind==='contact'?'Position unknown':''].filter(Boolean).join(' · ');
  const title=v.text+(v.reason?' · '+v.reason:'');
  if(![title,v.kind,v.code,v.source,when,detail].join(' ').toLowerCase().includes(q))continue;
  item.dataset.event=v.kind;
  for(const value of [when,title,detail]){const label=document.createElement('span');label.textContent=value;item.append(label);}
  out.append(item);
 }
 if(!out.childElementCount)out.textContent='No matching events';
}
$('filterLog').oninput=showEvents;
$('driveLog').ontoggle=()=>{if($('driveLog').open)showEvents();};
$('exportLog').onclick=()=>{
 const a=document.createElement('a'),link=URL.createObjectURL(new Blob([JSON.stringify(eventRows,null,2)],{type:'application/json'}));
 a.href=link;a.download='private-drive-events-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(link),5000);
};
async function refreshHistory(rec){
 if(logBusy||logKey===rec.id+'-'+rec.serial||Date.now()-logTime<750)return;
 logBusy=true;logTime=Date.now();
 try{
  const data=await req('/api/history');eventRows=data.events;logKey=data.id+'-'+data.serial;
  if($('driveLog').open)showEvents();
 }catch{logKey='';}finally{logBusy=false;}
}
function render(){
 $('login').hidden=true;$('main').hidden=false;$('mode').textContent=s.live?'LIVE':'SIMULATION';$('link').textContent=s.connected?'● Robot connected':'○ Phone offline';$('armed').textContent=s.locked?'Stop latched':s.bench?'Bench test · '+s.benchRemaining+'s':s.mode==='floor-check'?'Braking test':['exploring','surveying'].includes(s.mode)?'Mapping · supervised':s.mode==='point-navigation'?'Navigating · supervised':s.armed?(s.rcManual?'Direct RC ready · 80% max':'Protected delivery mode'):'Disarmed';$('status').textContent=s.status;
 $('sonar').textContent=s.sonar==null?'—':Math.round(s.sonar)+' cm';$('battery').textContent=s.voltage==null?'—':s.voltage.toFixed(2)+' V';$('batteryDetail').textContent=s.batteryCutoff==null?'Waiting for voltage':(s.batteryReady?'Ready':s.voltage==null?'Stale':'Low')+' · cutoff '+s.batteryCutoff.toFixed(2)+' V'+(s.batteryAge==null?'':' · '+s.batteryAge+' ms');$('rpm').textContent=s.phone?.rpm?.map(Math.round).join(' / ')||'—';$('tracking').textContent=s.tracking?'Tracking':s.fusion?.status==='estimated-only'?'Estimated only':'Unavailable';$('tracking').title=trackingHelp();$('depth').textContent=s.depthFresh?'Live':({'floor-recovering':'Floor recheck in progress','floor-not-recognized':'Floor not recognized','waiting-fresh-depth':'Waiting for new depth','sparse-depth':'Too few valid points','confidence-mismatch':'Depth confidence mismatch','tracking-lost':'Tracking lost','unsupported':'Unsupported','depth-error':'Depth error'}[s.phone?.depthState]||'Unavailable');$('phoneBattery').textContent=s.phone?.phoneBattery==null?'—':Math.round(s.phone.phoneBattery)+'%';$('mapState').textContent=s.tracking?(s.live?'AR session active':'Simulated map'):'Tracking unavailable';
 const names={v:'voltage',s:'sonar',i:'turn indicators',b:'bumpers',wf:'front RPM',wb:'rear RPM',wm:'middle RPM',lf:'headlights',lb:'rear LEDs',ls:'status LEDs'};
 $('hardware').textContent=s.phone?.board?(s.phone.board+' · USB '+(s.phone.usb?'connected':'offline')+' · '+(s.phone.parts.map(p=>names[p]||p).join(', ')||'Awaiting features')):'Waiting for RTR-520 firmware feature report';
 const last=s.lastMotionStop;
 $('motionMetrics').textContent=s.tracking?'Camera '+Number(s.poseSpeed||0).toFixed(2)+' m/s · turn '+Math.round((s.angularSpeed||0)*180/Math.PI)+'°/s':'Tracking unavailable';
 if(s.phone?.floorSource&&s.phone.floorSource!=='waiting')$('motionMetrics').textContent+=' · Floor: '+(s.phone.floorSource==='measured-raw-depth'?'Measured raw depth':'Tracked plane');
 if(s.floorView?.frames)$('motionMetrics').textContent+=' · Closest consistent floor (left / middle / right) '+s.floorView.cm.map(v=>v==null?'—':v+' cm').join(' / ');
 if(s.phone?.phoneModel)$('hardware').textContent=s.phone.phoneModel+' · '+$('hardware').textContent;
 if(s.visualLocalization?.keyframes)$('motionMetrics').textContent+=' · '+s.visualLocalization.keyframes+' remembered camera views';
 if(s.fusion?.imuFresh)$('motionMetrics').textContent+=' · IMU live'+(s.fusion.gyroCalibrated?' · heading calibrated':'');
 if(!s.tracking&&s.phone?.trackingState)$('motionMetrics').textContent+=' · '+s.phone.trackingState.replace(/[-_]/g,' ');
 if(s.odometry?.samples)$('motionMetrics').textContent+=' · '+(s.odometry.estimatedSpeed===null?'Encoder calibration learning ('+s.odometry.samples+' segments)':'Encoder estimate '+s.odometry.estimatedSpeed.toFixed(2)+' m/s');
 $('lastMotionStop').hidden=!last;
 $('lastMotionStop').textContent=last?'Last motion stop: '+last.reason+' · '+last.speed.toFixed(2)+' m/s · '+Math.round(last.angular*180/Math.PI)+'°/s · '+Math.round(last.seconds*1000)+' ms · request '+Math.round(Math.max(Math.abs(last.demand.l),Math.abs(last.demand.r))*100)+'% · RPM '+(last.rpm?.map(Math.round).join('/')||'—'):'No motion stop captured in this session.';
 $('motor').textContent='Motor output: '+Math.round(s.cmd.l*100)+'% / '+Math.round(s.cmd.r*100)+'%';
 const mapReady=s.mapReady!==false;const o=own(),idle=s.mode==='idle',ready=hardwareReady(),available=!s.owner||o,manual=o&&s.armed&&!s.locked&&['idle','recording'].includes(s.mode);
 $('padStart').hidden=!s.tablet?.present&&!s.tablet?.active;
 $('padStart').textContent=s.tablet?.active?'Stop iPad':'Enable iPad';
 $('padStart').disabled=!s.tablet?.active&&(!available||!idle||s.armed||!ready||!s.scan?.canStart||!(s.sonar>100));
 $('homeMapActions').hidden=!s.persistentRequested;
 $('confirmMap').hidden=!!s.mapConfirmed;
 $('confirmMap').disabled=!(available&&!document.hidden&&idle&&(!s.armed||s.rcManual&&o)&&s.persistentFrame&&!s.mapInvalidated&&s.tracking&&!s.bench&&!held.size&&!s.cmd.l&&!s.cmd.r);
 $('mapState').textContent=s.persistentRequested?(s.mapInvalidated?'Home map needs relocalization':!s.persistentFrame?'Find home marker':s.tracking?(s.mapConfirmed?'Home map locked':'Confirm home marker'):'Home tracking paused'):$('mapState').textContent;
 $('mapNote').textContent=s.persistentRequested?(s.mapInvalidated?'Saved routes preserved. Restore the original marker and restart tracking on the phone.':!s.persistentFrame?'Print the 18 cm home marker once, fix it upright and point the mounted phone at it.':!s.mapConfirmed?'Confirm the marker is in its original position and the phone mount is unchanged.':(s.restored?'Routes restored. ':'Home map saved automatically. ')+'Muted floor is historical; new depth / supervised exploration confirms clearance.'):'Temporary map: routes only work in this AR session.';
 $('routeStorage').textContent=s.persistentRequested?(s.mapConfirmed?'Saved home map':s.persistentFrame?'Home library · confirm marker':'Home library · waiting for marker'):'Current tracking session';
 if(s.markerless){
  $('markerHelp').hidden=true;$('confirmMap').hidden=!!s.mapConfirmed;
  $('confirmMap').textContent=s.localMapAction==='restore'?'Confirm robot location':s.locationFinder?.hasSavedMap?'Finding robot…':'Create home map';
  $('confirmMap').disabled=!(available&&idle&&!s.armed&&s.localMapAction&&!s.mapInvalidated&&!held.size&&!s.cmd.l&&!s.cmd.r);
  $('mapState').textContent=s.mapInvalidated?'Map tracking lost':s.mapConfirmed?(s.tracking?'Home map active':'Tracking paused'):s.localMapAction==='restore'?'Location match ready':s.localMapAction==='create'?'Ready for new map':s.localTracking?'Finding location':'Waiting for camera tracking';
  $('mapNote').textContent=s.mapInvalidated?'Restart tracking on the phone. Saved map is retained.':s.mapConfirmed?(!s.tracking?'Mapping paused — saved map retained. Movement while tracking is lost is NOT recorded.':!s.depthFresh?'Position tracked; waiting for measured depth. Unknown floor is not mapped.':'Continuous mapping — fresh floor and obstacles update the same saved map as you drive.'):s.localMapAction==='create'?'Create a map at the current stationary location — no printed marker.':s.localMapAction==='restore'?'Review the purple matched position and heading before confirming.':'Keep robot stationary facing a distinctive previously mapped scene; no movement during location recovery.';
  const d=s.phone?.depthCounters;
  if(d)$('motionMetrics').textContent+=' · Depth samples '+d[1]+' of '+d[0]+' · floor frames '+d[8]+' · awaiting floor '+d[7]+' · unavailable '+d[3]+' · errors '+d[5];
  $('routeStorage').textContent=s.mapConfirmed?'Saved home map':'Map waiting for localization';
 }else $('markerHelp').hidden=!s.persistentRequested;
 $('controlState').textContent=s.tablet?.active?'iPad has control':o?'You have control':s.owner?'Another controller active':'Click Take control';
 $('controlState').className=o?'control-active':'control-wait';
 $('phoneReady').textContent=s.phone?.bumper?'Bumper event — inspect and enable on robot phone':ready?'Phone ready':s.phone?.localStop?'Phone STOP latched — inspect and reset locally':s.phone?.board==='RTR_520'?(s.phone?.autoReconnectSupported?'Preparing automatically':'On robot phone, tap Connect / prepare robot.'):(s.phone?.usbDescription||'Connect RTR-520 by USB and allow RoboRoute access.');
 const cutoff=s.rcFrontStop||100,frontWarning=s.sonar!=null&&s.sonar<=cutoff?'Front sonar '+Math.round(s.sonar)+' cm / '+cutoff+' cm stop · forward blocked. Reverse or turn away when clear.':null;
 const nextStep=s.rcManual?(frontWarning||s.speedGovernor||(s.rcFrontBlocked?'Release the arrows, then press again.':s.mode==='recording'?'Recording your route — drive manually, release arrows at the destination, then Save route.':s.teachingReady?'Ready to teach — select the direction and click Record.':'Manual driving ready; Record requires live tracking and sonar.')) :!s.connected?'Waiting for robot phone to reconnect automatically. Keep RoboRoute open.':s.phone?.bumper?'Bumper activated. Inspect rods and cables, then prepare robot on robot phone.':!ready?(s.phone?.localStop?'Phone STOP latched — inspect and reset locally.':s.phone?.autoReconnectSupported?'Preparing robot automatically — please wait.':'On robot phone tap Connect / prepare robot.'):!s.batteryReady?'Waiting for a fresh, sufficient robot battery reading.':!s.sonarVerified?'Start driving, explore or record. Live sonar is checked automatically; confirm physical checks before autonomous use.':!s.tracking?(s.phone?.directManualSupported?'Direct RC available; camera tracking needed only for route mode.':'Wait for phone tracking; point at a well-lit textured area.'):s.sonar==null?'No fresh sonar reading. Point at a clear, measurable area.':s.sonar<45?((s.phone?.rcPower80Supported&&s.phone?.directManualSupported)?'Front sonar close. Direct RC requires clear front clearance.':'Clear at least 45 cm in front of the robot.'):!available?'Another controller has control; release it on that device.':s.armed?(s.bench?'Lifted wheels only — press and hold arrows.':s.mode==='floor-check'?'Observe the short floor pulse and physical stop.':s.speedGovernor||((s.sonar<75+Math.min(45,Math.max(0,s.poseSpeed||0)*65)&&!s.bench?'Obstacle ahead — slowing. Keep the path clear.':'Drive manually or record your route.'))):s.locked?'Robot stopped. Inspect it, then click Start driving.':'Ready — click Start driving.';
 $('nextStep').textContent=['exploring','surveying','point-navigation'].includes(s.mode)?s.status:s.connected&&s.persistentRequested&&!mapReady?(s.mapInvalidated?'Home frame invalid — saved routes kept. Restart tracking at the original marker.':!s.persistentFrame?'Show the fixed home marker to restore routes. Manual driving is available separately.':!s.tracking?trackingHelp():'Confirm fixed home marker to unlock route recording and delivery.'):s.connected&&!s.tracking&&s.pausedRecord?trackingHelp():s.pausedRecord&&s.tracking&&!s.resumeReady?'V'+s.pausedRecord.version+' draft kept. Return to the last tracked point and heading ('+Math.round(s.resumeDistance*100)+' cm away).':s.pausedRecord?.autoContinue?(s.armed?'Recording held — resumes at last verified pose when live tracking and sonar return. Release arrows; no new Start driving required.':'Draft kept — Start driving once to continue this route.'):nextStep;
 $('recoverHome').hidden=!(s.markerless&&s.connected&&!s.persistentFrame&&s.locationFinder?.hasSavedMap);$('recoverHome').disabled=!(available&&s.localHomeRecoveryReady);
 if(s.markerless&&s.connected&&mapReady&&s.tracking&&!s.depthFresh&&!s.locked&&!frontWarning)$('nextStep').textContent='Path only · No fresh floor depth. Room mapping and autonomous driving unavailable.';
 if(s.markerless&&s.connected&&!mapReady)$('nextStep').textContent=s.mapInvalidated?'Restart tracking on the phone — your map remains saved.':s.localMapAction==='create'?'Click Create home map with the robot stationary.':s.localMapAction==='restore'?'Check the matched position and click Confirm robot location.':s.localTracking?'Finding location. If matching stalls, recover at the exact original Home position.':'Point phone at a well-lit textured scene and keep robot stationary.';
 $('claim').disabled=!!s.owner;$('claim').textContent=o?'Control active':s.owner?'Controller in use':'Take control';$('releaseOwner').disabled=!o;$('stop').disabled=false;$('reset').disabled=!(o&&s.locked);$('enable').hidden=!Object.values(s.routes).some(Boolean)||!!s.pausedRecord;$('enable').disabled=!(mapReady&&available&&idle&&(!s.armed||s.rcManual&&o&&!held.size&&!s.cmd.l&&!s.cmd.r));$('enable').textContent=s.armed&&!s.rcManual?'Autonomous driving ready':'Prepare '+(s.selectedVersion?'V'+s.selectedVersion+' ':'')+'autonomous delivery';$('rcManual').disabled=!(available&&idle&&(!s.armed||!s.bench&&!s.rcManual&&o&&!held.size&&!s.cmd.l&&!s.cmd.r)&&ready&&s.batteryReady&&(s.phone?.rcPower80Supported&&s.phone?.directManualSupported));$('rcManual').textContent=s.rcManual?(s.markerless?(!s.tracking||!s.mapReady?'Driving · map PAUSED':!s.depthFresh?'Driving · waiting for depth':'Driving · map updating'):'Direct RC ready · 80% max'):s.armed&&!s.bench?'Switch to direct RC (80%)':s.markerless&&s.mapReady?(s.depthFresh?'Drive & map':'Drive · path only'):'Start driving';$('rcInfo').textContent=(s.phone?.rcPower80Supported&&s.phone?.directManualSupported)?'80% max motor command · '+(s.rcManual?cutoff:$('frontClearance').value||60)+' cm front stop · adult beside robot.':'Requires RC13 or newer Android.';$('commission').disabled=!(available&&!s.armed);$('bench').disabled=!(available&&idle&&!s.armed&&ready&&s.batteryReady);$('pulse').disabled=!(available&&idle&&!s.armed&&ready&&s.batteryReady&&s.tracking&&(s.sonarVerified||s.sonarLive)&&s.sonar>=100);
 $('frontClearance').disabled=!!s.armed; if(s.rcManual)$('frontClearance').value=String(cutoff);
 if(!manual&&held.size)cancel();
 document.querySelectorAll('[data-dir]').forEach(b=>b.disabled=!manual);$('zero').disabled=!o;
 for(const k of ['home','kitchen']){const rt=s.routes[k];$(k+'Info').textContent=rt?('V'+(s.selectedVersion||1)+' · '+rt.meters.toFixed(1)+' m · '+(!mapReady?'Confirm home marker':!s.depthFresh?'Waiting for live depth':'Ready')):'Teach this route first';$(k).disabled=!(mapReady&&o&&(s.armed||s.commissioned)&&!s.locked&&!s.bench&&!s.rcManual&&idle&&rt&&!s.pausedRecord&&!s.mapDraft&&!mapEditing&&s.tracking&&s.depthFresh);}
 const routeSlot=s.routes.kitchen?'kitchen':s.routes.home?'home':null,guide=routeSlot&&s.routeStarts?.[routeSlot];$('startGuide').textContent=guide?'V'+s.selectedVersion+' start: '+Math.round(guide.meters*100)+' cm away · heading '+Math.round(guide.heading*180/Math.PI)+'° '+(guide.meters<=.12&&guide.heading<=.12?'· aligned':'· align with blue Start marker'):routeSlot?'Saved route — confirm Home to locate the robot.':'';
 const candidate=['kitchen','home'].find(k=>s.straightCandidates?.[k]?.eligible);const testButton=$('straightTest');testButton.hidden=!candidate||s.depthFresh||!!s.pausedRecord;testButton.disabled=!(candidate&&s.straightCandidates[candidate].ready&&o&&idle&&!s.armed&&!s.pausedRecord&&!mapEditing&&!held.size);testButton.textContent='Test V'+(s.selectedVersion||1)+' straight route';$('straightHint').hidden=testButton.hidden;$('straightHint').textContent=candidate&&s.straightCandidates[candidate].ready?'Supervised straight-line replay: stop-only, no detours.':'Return to the recorded start facing along the route; 1 m free ahead.';
 $('record').disabled=!(o&&s.teachingReady&&(!s.pausedRecord||s.resumeReady)&&idle&&!s.mapDraft&&!mapEditing&&!held.size&&!s.cmd.l&&!s.cmd.r);$('record').textContent=s.pausedRecord?(s.pausedRecord.autoContinue?'Continue route':'Resume recording'):'● Record';$('discardDraft').hidden=!s.pausedRecord;$('discardDraft').disabled=!o||!idle||held.size>0;$('save').disabled=!(o&&(s.mode==='recording'||s.pausedSaveReady));$('slot').disabled=!idle||!o||!!s.pausedRecord||mapEditing||!!s.mapDraft;if(s.pausedRecord)$('slot').value=s.pausedRecord.slot;$('recordInfo').textContent=s.record?'V'+s.record.version+' · '+s.record.points.length+' points · '+(s.rcFrontBlocked?'recording · obstacle hold':'recording'):s.pausedRecord?'V'+s.pausedRecord.version+' draft kept · '+s.pausedRecord.points.length+' waypoints · '+(!s.tracking?'waiting for tracking':s.resumeReady?(s.pausedRecord.autoContinue?'continues when ready':'resume here'):Math.round(s.resumeDistance*100)+' cm from last point'):s.mission?'Waypoint '+s.mission.index+'/'+s.mission.total:s.teachingReady?'Ready to record':s.armed&&!s.tracking?'Waiting for tracking':s.armed&&s.sonar==null?'Waiting for sonar':'Start driving first';
 $('sonarCheck').textContent=s.sonarLive||s.sonarVerified&&s.sonar!=null?'Live sonar '+Math.round(s.sonar)+' cm. Confirm actual response and distance below.':'Waiting for fresh sonar readings — keep the robot connected.';
 $('activeVersion').textContent=s.selectedVersion?'Selected V'+s.selectedVersion:'No saved route';renderLibrary();
 $('simControls').hidden=s.live;$('sound').textContent=s.sound?'Sound on':'Sound off';$('autoLight').disabled=!o||!s.phone?.previewControl;$('autoLight').textContent=!s.phone?.previewControl?'Auto lights need RC7 phone':s.autoLight?'Auto headlights on':'Auto headlights off';if(s.autoLight)$('light').value=Math.round(s.light*100);$('light').disabled=!o;$('sound').disabled=!o;$('rearLight').disabled=!o;$('rearLight').textContent=s.rearLight?'Rear lights on':'Rear lights off';$('turnLights').disabled=!o;$('turnLights').textContent=s.turnLights?'Turn indicators auto':'Turn indicators off';$('beep').disabled=!o;
 $('togglePreview').textContent=previewOn?'Hide preview':'Show preview';$('togglePreview').setAttribute('aria-pressed',String(previewOn));
 if(!previewOn){camSeq=null;$('camera').hidden=true;$('camera').removeAttribute('src');$('cameraPlaceholder').hidden=false;$('cameraPlaceholder').textContent=s.phone?.previewControl&&s.phone?.previewEnabled===false?'Phone video paused · tracking active':'Mac preview paused · tracking active';$('camState').textContent='Preview off';}
 else if(s.camera!=null){if(s.camera!==camSeq){camSeq=s.camera;$('camera').src='/api/camera?v='+camSeq;}$('camera').hidden=false;$('cameraPlaceholder').hidden=true;$('camState').textContent='Live';}
 else{$('camera').hidden=true;$('cameraPlaceholder').hidden=false;$('cameraPlaceholder').textContent=s.live?'No live camera':'Simulation: no camera';$('camState').textContent=s.live?'Waiting for image':'Simulation';}
 if(mapEditing&&(!mapReady||!o||s.armed||!s.depthFresh||!s.tracking))mapEditing=false;
 $('explore').textContent=s.mode==='exploring'?'Stop & save map':'Explore & Map';
 $('explore').disabled=s.mode==='exploring'?!o:!(available&&mapReady&&idle&&!mapEditing&&!s.mapDraft&&!s.pausedRecord&&s.exploreReady&&(!s.armed||s.rcManual&&o)&&!held.size&&!s.cmd.l&&!s.cmd.r);
 $('exploreInfo').textContent=s.exploration?'Scanning verified floor · '+s.exploration.meters.toFixed(1)+' m · '+s.exploration.steps+' steps. Stay beside robot.':s.exploreReady?'Ready: automatic bounded scan (60 s / 4 m maximum).':!s.phone?.exploreSupported?'Matched Android build required for Explore & Map.':!mapReady?'Confirm the Home marker to scan and save.':!s.depthFresh?'Explore needs measured live floor depth. On phone tap Recheck floor; aim at matte textured floor.':s.sonar==null||s.sonar<100?'Explore needs fresh sonar and at least 100 cm clear ahead.':s.pausedRecord?'Save or keep the paused route before exploring.':s.lastExplore?s.lastExplore.reason:'Stop at a clear floor with fresh wheel and pose readings.';
 $('planMap').disabled=!(mapReady&&o&&idle&&!s.bench&&!s.pausedRecord&&!s.mapDraft&&!mapEditing&&(!s.armed||s.rcManual)&&!held.size&&!s.cmd.l&&!s.cmd.r&&s.depthFresh&&s.tracking);
 $('saveMap').hidden=!s.mapDraft;$('saveMap').disabled=!(mapReady&&o&&!s.armed&&s.depthFresh&&s.tracking);
 $('discardMap').hidden=!(mapEditing||s.mapDraft);$('discardMap').disabled=!o;
 $('mapHelp').textContent=mapEditing?'Click a known-clear destination on the map. Additional clicks add waypoints. Orange shows the preview.':s.mapDraft?'V'+s.mapDraft.version+' preview. Save or cancel; the robot stays stopped.':s.depthFresh?'Map live · '+map.filter(a=>a[2]===0).length+' observed/taught floor cells. Explore or plan a route.':!s.tracking?trackingHelp():'Waiting for new depth'+(s.phone?.depthPoints!=null?' · '+s.phone.depthPoints+' valid points / '+s.phone.depthFloorPoints+' floor points':'')+'. Route recording can continue with valid pose; mapped autonomous detours still need fresh depth.';
 $('map').classList.toggle('planning',mapEditing);
 if(mapEditing||s.mapDraft){$('rcManual').disabled=true;$('enable').disabled=true;}
 const find=s.locationFinder||{},status=$('findStatus');
 status.hidden=!(s.connected&&s.persistentRequested&&!s.persistentFrame);
 status.textContent=({'no-saved-map':'No saved home map yet. Scan the original Home marker to begin.','waiting-for-depth':'Finding robot: waiting for fresh camera depth. Keep it still.','insufficient-features':'Finding robot: not enough distinct depth features. Face a textured, distinctive part of the room.','insufficient-map':'Saved map needs more measured features.','no-confident-match':'Robot location uncertain. Show the original Home marker.','ambiguous':'More than one possible location. Show the original Home marker.','candidate-confirmed':'Possible location found (purple marker). Research preview only; original Home marker still required for driving.','checking':'Checking location against another camera scan.','match-timeout':'Map matching timed out. Original Home marker still available.'})[find.status]||'Finding robot from saved map — no motion during localization.';
 if(s.markerless&&find.status==='no-saved-map')status.textContent='New map: no printed marker needed.';
 if(s.markerless&&['insufficient-features','insufficient-map','no-confident-match','ambiguous','waiting-for-depth','map-read-error','match-timeout','checking','candidate-confirmed'].includes(find.status))status.textContent=({'insufficient-features':'Not enough distinct features. Face textured furniture or walls.','insufficient-map':'Saved map is too sparse for a reliable match.','no-confident-match':'Location not yet recognized.','ambiguous':'Similar locations found — no motion authorized.','waiting-for-depth':'Waiting for fresh camera depth.','map-read-error':'Saved map could not be read — no overwrite.','match-timeout':'Match timed out; keep still.','checking':'Checking independent fresh depth observations.','candidate-confirmed':'Location match ready: verify purple robot position before confirming.'})[find.status];
 if(s.markerless&&!s.persistentFrame&&s.visualLocalization?.keyframes){const vis=s.visualLocalization;status.textContent=vis.status==='checking'?'Recognizing familiar camera landmarks…':vis.status==='ambiguous'?'Similar-looking places — waiting for a unique visual match.':vis.status==='no-confident-match'?'Looking for a remembered view ('+vis.keyframes+' saved).':status.textContent;}
 const nav=s.homeNavigation||{},active=nav.active,profile=nav.profile||find.savedProfile;
 $('view3d').hidden=!s.markerless;
 const scene=s.scene, colored=scene?.count>0, coverage=nav.coverage;
 $('readiness').hidden=!s.markerless;
 if(s.markerless){
  const atHome=profile?.targets?.home&&s.pose&&Math.hypot(profile.targets.home.x-s.pose.x,profile.targets.home.z-s.pose.z)<.16;
  $('placeState').textContent=!s.connected?'Offline':!s.mapReady?s.localMapAction==='create'?'Choose Home':'Finding location':!s.tracking?'Tracking lost':atHome?'At Home':'Located';
  $('sceneState').textContent=scene?.storageError?'Storage problem':scene?.limit?'Storage limit':colored?scene.count.toLocaleString()+' colour points':scene?.frames?'Matching views':s.spatial?.count?'Measured points':'Waiting for depth';
  $('floorState').textContent=!s.tracking?'No position':!s.depthFresh?'No live depth':!coverage?.total?'Outside map':coverage.verified?'Clear':coverage.blocked?'Obstacle nearby':coverage.clear+' of '+coverage.total+' cells clear';
  $('returnState').textContent=active?'Journey active':!s.connected?'Offline':s.locked?'Stopped':!profile?.targets.home?'Set Home':!s.mapReady||!s.tracking?'Need position':atHome?'At Home':!coverage?.verified||!s.depthFresh?'Need clear floor':!nav.ready?'Waiting':'Check route';
  $('floorState').dataset.ok=String(!!s.depthFresh&&!!coverage?.verified);
  $('placeState').dataset.ok=String(!!s.tracking&&!!s.mapReady);
  if(colored&&sceneRevision!==scene.revision&&!sceneBusy&&performance.now()-sceneAt>2000&&!s.armed)void loadScene();
  if(!colored) {scenePoints=[];sceneRevision=-1;}
 }
 $('view3d').disabled=!(s.spatial?.count>0||colored);
 if($('view3d').disabled)view3d=false;
 if(pointPicking||mapEditing||active||s.armed)view3d=false;
 $('view3d').textContent=view3d?'2D map':'3D room';
 $('view3d').setAttribute('aria-pressed',String(view3d));
 $('view3d').hidden=!s.markerless||$('view3d').disabled;
 $('view3d').disabled=!!active||s.armed||pointPicking||mapEditing;
 $('map').hidden=view3d;$('spatialView').hidden=!view3d;
 if(view3d&&spatialRevision!==s.spatial?.revision&&!scenePoints.length)void refreshSpatial();

 const canMap=mapReady&&available&&idle&&s.tracking&&!s.bench&&!held.size&&!s.cmd.l&&!s.cmd.r&&(!s.armed||s.rcManual&&o)&&!mapEditing&&!s.mapDraft;
 $('surveyRadius').disabled=!(canMap&&profile&&!active);if(profile&&document.activeElement!==$('surveyRadius'))$('surveyRadius').value=String(profile.radius);
 $('survey').textContent=active?'Stop & save map':nav.stats?.observedCells?'Continue scan':'Scan home';
 $('survey').disabled=active?!o:!(canMap&&nav.ready&&nav.localClear);
 const st=nav.stats||find.savedStats;$('surveyStats').textContent=active?active.kind==='survey'?'Scanning · '+active.meters.toFixed(1)+' m · '+active.steps+' frontiers · '+(st?.floorM2||0).toFixed(1)+' m² observed floor':'Navigating · '+active.meters.toFixed(1)+' m · '+active.replans+' path updates':st?(st.floorM2.toFixed(1)+' m² mapped (includes legacy tracks) · '+st.obstacleM2.toFixed(1)+' m² observed obstacles · '+profile.radius+' m radius'+(!s.mapReady?' · saved — awaiting location':' · auto-saving')):s.markerless?'Create or restore the map first.':'Confirm Home to begin mapping.';
 const trail=s.journal;
 $('lapStatus').textContent=!trail?'':trail.failed?'Path storage failed. Stop and check Mac storage.':trail.truncated?'Path limit reached. Incomplete lap.':trail.segments.length?trail.meters.toFixed(1)+' m tracked'+(trail.gaps?' · '+trail.gaps+' tracking gap(s) · incomplete':trail.latestClosed?' · Closed lap saved':trail.recording?' · Recording path':' · Partial path saved'):'';
 $('finishLap').hidden=!trail?.recording&&!(s.scan&&s.rcManual);
 $('finishLap').disabled=!o||!!held.size||!!s.cmd.l||!!s.cmd.r||s.mode!=='idle';
 $('repeatLap').hidden=!trail?.closed;
 $('repeatLap').disabled=!(canMap&&nav.ready&&nav.localClear&&nav.lapReady);
 $('pointMode').textContent=pointPicking?'Cancel selection':'Choose destination';$('pointMode').disabled=!canMap||!profile;
 $('setHome').disabled=!(canMap&&profile&&nav.localClear);
 $('pointActions').hidden=!nav.preview||!!active;
 $('goPoint').disabled=!(canMap&&nav.preview&&nav.ready&&nav.localClear);
 $('pinKitchen').disabled=$('pinHome').disabled=!(canMap&&nav.preview);
 $('mapKitchen').disabled=!(canMap&&nav.ready&&nav.localClear&&profile?.targets.kitchen);
 const home=profile?.targets?.home;
 const homeDist=home&&s.pose?Math.hypot(home.x-s.pose.x,home.z-s.pose.z):Infinity;
 $('mapHome').disabled=!(canMap&&nav.ready&&nav.localClear&&home&&homeDist>=.25);
 $('mapKitchenInfo').textContent=profile?.targets.kitchen?'Saved map pin · plan from current position':'Choose and save Kitchen on the map';
 $('mapHomeInfo').textContent=homeDist<.16?'At Home':homeDist<.25?'Already near Home':profile?.targets.home?'Saved Home pin · plan from current position':'Create or restore Home map first';
 $('pointInfo').textContent=pointPicking?'Click observed floor to preview a route. No movement until you confirm Go.':nav.preview?'Green path is a plan; live clearance is checked as the robot moves.':!profile?'Create or restore the Home map first.':!s.phone?.mapNavigationSupported?'Matched Pilot phone build required.':!nav.localClear?(s.mapReady?'Continuous mapping is on. Use Drive & map to reveal nearby floor; Continue scan unlocks with verified clearance.':'Saved map stays intact while locating the robot.'):nav.last?.reason||'Choose a destination or scan more floor.';
 $('navInfo').textContent=active?s.status:'No manual route required. Select a map pin to navigate.';
 if(s.markerless&&!pointPicking&&!nav.preview&&!active&&s.tracking&&profile&&!nav.localClear){
  $('pointInfo').textContent=coverage?.blocked?'An obstacle is close to the robot.':coverage?.total&&s.depthFresh?'The camera has not verified all the floor around the wheels. Return Home is paused.':'Waiting for measured floor. The coloured room view alone cannot guide driving.';
 }
 if(s.markerless&&scenePoints.length&&!view3d&&!s.armed&&!pointPicking&&!mapEditing)$('mapNote').textContent='Grey details are estimated surfaces. Only verified floor can be used for driving.';
 if(s.markerless&&view3d)$('mapNote').textContent='Drag to rotate. Colour shows estimated surfaces. Drive planning uses measured floor only.';
 if(active||!canMap)pointPicking=false;
 $('map').classList.toggle('planning',mapEditing||pointPicking);
 if(s.scan)renderSurvey(available,frontWarning,ready,profile);
 $('driveLog').hidden=!s.recordLog;
 if(s.recordLog){
  $('recordState').textContent=s.recordLog.warning||'● Recording on Mac';
  $('recordState').className=s.recordLog.warning?'warning':'';
  void refreshHistory(s.recordLog);
  if(s.connected&&s.phone?.usb&&s.voltage===0)$('nextStep').textContent='Robot reports 0 V. Check battery power and cables before resetting the stop.';
 }
 draw();
}
function renderLibrary(){
 const versions=s.versions||[],selectable=s.mapReady!==false&&own()&&s.mode==='idle'&&!s.bench&&!s.pausedRecord&&!s.mapDraft&&!mapEditing&&!held.size&&!s.cmd.l&&!s.cmd.r;
 const ready=selectable&&!s.locked&&!s.rcManual&&(s.armed||s.commissioned)&&s.tracking&&s.depthFresh;
 const signature=JSON.stringify([versions,s.selectedVersion,selectable,ready,s.armed,s.rcManual,s.depthFresh]);
 if(signature===librarySignature)return;librarySignature=signature;
 const list=$('routeLibrary');list.replaceChildren();
 if(!versions.length){const p=document.createElement('p');p.textContent='No saved routes yet.';list.append(p);return;}
 for(const v of versions){
  const row=document.createElement('div');row.className='route-version'+(s.selectedVersion===v.id?' selected':'');
  const detail=document.createElement('div'),name=document.createElement('strong');name.textContent='V'+v.id+(s.selectedVersion===v.id?' · Selected':'');detail.append(name);
  for(const k of ['kitchen','home'])if(v.routes[k]){const item=document.createElement('small'),p=v.practice?.[k];item.textContent=(k==='kitchen'?'Living room → kitchen':'Kitchen → living room')+' · '+v.routes[k].meters.toFixed(1)+' m'+(p?' · Practice '+p.arrivals+'/'+p.attempts+' tracked arrivals':'');detail.append(item);}
  row.append(detail);const actions=document.createElement('div');actions.className='route-actions';
  const button=(label,disabled,click,cls='')=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=disabled;b.className=cls;b.onclick=click;actions.append(b);};
  button('View V'+v.id,!selectable||s.selectedVersion===v.id,async()=>{if(await action('select-version',{version:v.id}))await poll();});
  button('Prepare V'+v.id+' autonomous delivery',!selectable,()=>prepareVersion(v.id),'primary');
  for(const k of ['kitchen','home'])if(v.routes[k])button('Practice V'+v.id+(k==='kitchen'?' → kitchen':' → living room'),!ready||s.selectedVersion!==v.id,()=>dispatch(k,true,v.id),'green');
  row.append(actions);list.append(row);
 }
}
function draw(){const c=$('map'),ctx=c.getContext('2d'),w=c.width,h=c.height,cell=s.cell;
 ctx.fillStyle='#0d1923';ctx.fillRect(0,0,w,h);
 for(let x=0;x<w;x+=21)for(let y=0;y<h;y+=21){ctx.fillStyle='#203340';ctx.fillRect(x,y,1.2,1.2);}
 let pts=map.map(a=>({x:(a[0]+.5)*cell,z:(a[1]+.5)*cell}));if(s.markerless&&!s.armed&&!pointPicking&&!mapEditing&&scenePoints.length){
  for(const [x,y,z] of scenePoints)if(y>.15&&y<2.2)pts.push({x,z});
 }
 if(evidence&&showEvidence){for(const [i,j] of evidence.cells)pts.push({x:(i+.5)*.1,z:(j+.5)*.1});pts.push(...evidence.bridge);}
 const historical=priorLayer();
 if(historical){
  for(const a of historical.tracks)for(const p of a)pts.push(p);
  if(showEvidence){for(const [x,z] of historical.echoes)pts.push({x,z});for(const [i,j] of historical.cells)pts.push({x:(i+.5)*.1,z:(j+.5)*.1});}
 }
 if(scanData){for(const a of scanData.tracks)pts.push(...a);for(const [x,z] of scanData.echoes)pts.push({x,z});}
 for(const seg of s.journal?.segments||[])pts.push(...seg);for(const r of Object.values(s.routes))if(r)pts.push(...r.points);if(s.record)pts.push(...s.record.points);if(s.pausedRecord)pts.push(...s.pausedRecord.points);if(s.mapDraft)pts.push(...s.mapDraft.points);if(s.pose||s.lastKnownPose)pts.push(s.pose||s.lastKnownPose);const nav=s.homeNavigation||{},profile=nav.profile||s.locationFinder?.savedProfile;if(profile){pts.push(profile.origin);for(const p of Object.values(profile.targets))if(p)pts.push(p);}if(!pts.length){mapTransform=null;ctx.fillStyle='#a9bdcc';ctx.font='18px system-ui';ctx.textAlign='center';ctx.fillText('Waiting for spatial data',w/2,h/2);return;}
 let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
 for(const p of pts){minX=Math.min(minX,p.x-.48);maxX=Math.max(maxX,p.x+.48);minZ=Math.min(minZ,p.z-.48);maxZ=Math.max(maxZ,p.z+.48);}
 const k=Math.min(w/(maxX-minX),h/(maxZ-minZ)),tx=x=>(x-(minX+maxX)/2)*k+w/2,tz=z=>(z-(minZ+maxZ)/2)*k+h/2;mapTransform={w,h,k,x:(minX+maxX)/2,z:(minZ+maxZ)/2};
 if(s.markerless&&!s.armed&&!pointPicking&&!mapEditing&&scenePoints.length){
  ctx.fillStyle='#8d9da858';const size=Math.max(1,k*.07);
  for(const [x,y,z] of scenePoints)if(y>.15&&y<2.2)ctx.fillRect(tx(x)-size/2,tz(z)-size/2,size,size);
 }
 drawHistory(ctx,k,tx,tz,line);
 renderEvidence(ctx,k,tx,tz);
 for(const [i,j,b] of map){ctx.fillStyle=b===2?'#263744':b===1?'#e97757':'#36566b';ctx.fillRect(tx(i*cell),tz(j*cell),cell*k+.3,cell*k+.3);}
 if(showEvidence&&historical?.repeated&&!planStage){
  ctx.fillStyle='#ff805e';for(const [x,z] of historical.repeated){
   const d=Math.max(4,k*.1);ctx.fillRect(tx(x)-d/2,tz(z)-d/2,d,d);
  }
 }
 if(profile){ctx.save();ctx.strokeStyle='#668eaa';ctx.setLineDash([7,5]);ctx.beginPath();ctx.arc(tx(profile.origin.x),tz(profile.origin.z),profile.radius*k,0,2*Math.PI);ctx.stroke();ctx.restore();}
 for(const [i,j] of nav.risk||[]){ctx.fillStyle='#e9a04d70';ctx.fillRect(tx(i*cell),tz(j*cell),cell*k+.3,cell*k+.3);}
 function line(points,color,width){if(!points?.length)return;ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineJoin='round';points.forEach((p,i)=>i?ctx.lineTo(tx(p.x),tz(p.z)):ctx.moveTo(tx(p.x),tz(p.z)));ctx.stroke();}
 for(const [slot,r] of Object.entries(s.routes)){if(r){line(r.points,slot==='kitchen'?'#55aaff':'#ca9aff',3);const start=r.points[0];ctx.fillStyle='#50d7ad';ctx.beginPath();ctx.arc(tx(start.x),tz(start.z),6,0,2*Math.PI);ctx.fill();ctx.font='bold 14px system-ui';ctx.textAlign='left';ctx.fillText('Start · '+(slot==='kitchen'?'Living room':'Kitchen'),tx(start.x)+9,tz(start.z)-9);ctx.save();ctx.translate(tx(start.x),tz(start.z));ctx.rotate(start.yaw);ctx.strokeStyle='#50d7ad';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(17,0);ctx.stroke();ctx.restore();let p=r.points.at(-1);ctx.fillStyle='#f4fbff';ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),6,0,2*Math.PI);ctx.fill();ctx.font='bold 14px system-ui';ctx.textAlign='left';ctx.fillText(slot==='kitchen'?'Kitchen':'Living room',tx(p.x)+9,tz(p.z)-9);}}
 if(scanData){
  ctx.fillStyle='#f7b950bd';for(const [x,z] of scanData.echoes){ctx.beginPath();ctx.arc(tx(x),tz(z),3.5,0,Math.PI*2);ctx.fill();}
  for(const a of scanData.tracks){
   line(a,'#51b3ff',4);ctx.fillStyle='#97d6ff';
   for(const p of [a[0],a.at(-1)]){ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),5,0,Math.PI*2);ctx.fill();}
  }
  for(const row of eventRows){
   if(row.kind!=='contact'||!row.position||row.room!==s.scan?.room)continue;
   ctx.save();ctx.strokeStyle='#ff5969';ctx.lineWidth=3;ctx.beginPath();ctx.arc(tx(row.position.x),tz(row.position.z),9,0,2*Math.PI);ctx.stroke();ctx.restore();
  }
  const first=scanData.tracks[0]?.[0];
  if(first){ctx.fillStyle='#c2e4ff';ctx.font='bold 14px system-ui';ctx.textAlign='center';ctx.fillText('First',tx(first.x),tz(first.z)+20);}
  if(scanChoice||scanPicking==='align'&&first){
   const p=scanChoice||first;
   ctx.save();ctx.translate(tx(p.x),tz(p.z));ctx.rotate(p.yaw);ctx.strokeStyle='#fff';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(-10,0);ctx.lineTo(20,0);ctx.lineTo(11,-8);ctx.moveTo(20,0);ctx.lineTo(11,8);ctx.stroke();ctx.restore();
  }
 }
 if(!planStage&&master?.room===s.scan?.room&&master?.corrected){
  ctx.fillStyle='#9fffe07a';
  for(const [x,,z] of master.correctedCloud||[])ctx.fillRect(tx(x)-1,tz(z)-1,2,2);
  for(const seg of master.corrected)line(seg,'#65f7bc',2.5);
 }else for(const seg of s.journal?.segments||[])line(seg,'#f3ba63',3);
 drawPlan(ctx,line,tx,tz);
 line(s.record?.points||s.pausedRecord?.points,'#ffc777',3);line(s.planned,'#53e6a8',4);line(s.mapDraft?.points,'#ffc777',4);line(nav.preview?.path,'#53e6a8',3);
 if(profile)for(const [name,p] of Object.entries(profile.targets)){if(!p)continue;ctx.fillStyle=name==='home'?'#50d7ad':'#67b8ff';ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),6,0,Math.PI*2);ctx.fill();ctx.font='bold 14px system-ui';ctx.textAlign='left';ctx.fillText(name==='home'?'Home':'Kitchen',tx(p.x)+8,tz(p.z)-8);}
 if(nav.preview?.target){const p=nav.preview.target;ctx.strokeStyle='#fefefe';ctx.lineWidth=2;ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),8,0,Math.PI*2);ctx.stroke();}
 
 if(s.fusion?.estimatedPose&&!s.pose){const p=s.fusion.estimatedPose;ctx.save();ctx.strokeStyle='#e6b86b';ctx.setLineDash([3,5]);ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),Math.max(9,(s.fusion.uncertainty||.15)*k),0,2*Math.PI);ctx.stroke();ctx.restore();}
 if(s.locationFinder?.pose&&s.locationFinder.status==='candidate-confirmed'&&!s.pose){const p=s.locationFinder.pose;ctx.save();ctx.strokeStyle='#cd96ff';ctx.setLineDash([5,5]);ctx.lineWidth=3;ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),Math.max(12,s.radius*k),0,2*Math.PI);ctx.stroke();ctx.restore();ctx.fillStyle='#cd96ff';ctx.font='bold 14px system-ui';ctx.fillText('Possible location · unverified',tx(p.x)+12,tz(p.z)-12);}
 if(s.pose||s.lastKnownPose){const p=s.pose||s.lastKnownPose;ctx.save();if(!s.pose)ctx.globalAlpha=.4;ctx.translate(tx(p.x),tz(p.z));ctx.rotate(p.yaw);ctx.fillStyle='#f6b15e';ctx.beginPath();ctx.arc(0,0,Math.max(6,s.radius*k),0,2*Math.PI);ctx.strokeStyle='#f6b15e';ctx.lineWidth=2;ctx.stroke();ctx.beginPath();ctx.moveTo(12,0);ctx.lineTo(-7,-8);ctx.lineTo(-7,8);ctx.closePath();ctx.fill();ctx.restore();if(!s.pose){ctx.fillStyle='#c4d3dd';ctx.font='bold 13px system-ui';ctx.fillText('Last known · not live',tx(p.x)+12,tz(p.z)-12);}}
 if(s.pausedRecord?.points?.length){const p=s.pausedRecord.points.at(-1);ctx.strokeStyle='#ffc777';ctx.lineWidth=3;ctx.beginPath();ctx.arc(tx(p.x),tz(p.z),9,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#ffc777';ctx.font='bold 12px system-ui';ctx.fillText('Resume here',tx(p.x)+12,tz(p.z)+20);}
}
async function poll(){if(polling)return;polling=true;try{const v=await req('/api/state?map='+mapV);if(v.map){map=v.map;mapV=v.mapVersion;}if(!s&&v.phone?.previewControl)previewOn=v.preview!==false;s=v;render();}catch(e){if(!s){$('login').hidden=false;$('main').hidden=true;}else{$('link').textContent='○ Dashboard link lost';$('status').textContent='Robot should stop. Use physical power cutoff if needed.';cancel(false);document.querySelectorAll('[data-dir],.mission,#record,#enable,#rcManual,#claim,#confirmMap,#recoverHome,#reset,#bench,#straightTest,#explore,#survey,#pointMode,#setHome,#goPoint,#pinKitchen,#pinHome,#mapKitchen,#mapHome,#routeLibrary button').forEach(b=>b.disabled=true);}}finally{polling=false;}}
$('loginForm').onsubmit=async e=>{e.preventDefault();try{await req('/api/login',{pin:$('pin').value.trim()});await action('claim');await poll();}catch(e){$('loginError').textContent=e.message;}};
$('togglePreview').onclick=()=>{previewOn=!previewOn;if(s){if(own()&&s.phone?.previewControl)void action('aux',{preview:previewOn});render();}};
$('claim').onclick=async()=>{if(await action('claim'))await poll();};$('releaseOwner').onclick=async()=>{cancel(false);if(await action('release-owner'))await poll();};$('stop').onclick=()=>{cancel(false);action('stop');};$('reset').onclick=()=>action('reset');$('commission').onclick=()=>{cancel();document.querySelector('.controller-details').open=false;$('setup').showModal();};$('closeSetup').onclick=()=>$('setup').close();
$('recoverHome').onclick=async()=>{if(!s?.localHomeRecoveryReady)return;if(await ask('Recover existing map','Only confirm if the stopped robot is physically at the EXACT spot and facing the SAME direction where you first clicked Create home map. This preserves the original map and pins. It does not start the motors.','Confirm original Home')){await action('local-home-recover',{confirmed:true});await poll();}};
$('confirmMap').onclick=async()=>{if(s?.markerless){const kind=s.localMapAction;if(!kind)return;if(kind==='restore'&&!await ask('Confirm robot location','Compare the purple map match with the robot’s actual location and heading. Confirm only if it matches; no movement starts.','Confirm location'))return;if(await action('local-map',{kind}))await poll();return;}if(s?.rcManual){if(!(await action('finish-manual')))return;await poll();}if(!await ask('Save home reference','Confirm the printed marker is fixed at the original location, 18 cm wide, and the camera lens has the measured height and same position/forward orientation relative to the chassis. Robot stationary.','Confirm Home & keep route'))return;if(await action('confirm-map',{teachFromHome:false}))await poll();};
$('explore').onclick=async()=>{
 if(s?.mode==='exploring'){await action('stop-explore');await poll();return;}
 if(!s?.exploreReady||held.size||desired)return;
 if(!await ask('Explore & Map','Robot unloaded on a level enclosed floor, no stairs, people or pets. Stay beside the physical power switch. Confirm direction, braking, sensor response, USB/Wi-Fi loss and the starting footprint were physically checked. Scans only fresh verified floor for up to 60 seconds or 4 m; no unobserved travel.','Start supervised scan'))return;
 if(!own()&&!(await action('claim')))return;
 if(s?.armed){if(!(await action('finish-manual')))return;await poll();}
 if(await action('explore',{checks:{explore:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true}}))await poll();
};
$('planMap').onclick=async()=>{if(s?.rcManual){if(held.size||desired||!(await action('finish-manual')))return;s={...s,armed:false,rcManual:false};}mapEditing=true;if(s)render();};
async function mapIdle(){if(!own()&&!(await action('claim')))return false;if(s?.armed){if(held.size||desired||!(await action('finish-manual')))return false;await poll();}return true;}
 async function mapRun(name,survey=false){if(!(await mapIdle()))return;const n=s?.homeNavigation;if(!n?.ready||!n.localClear)return error(Error('Wait for stationary live map and sensors.'));if(!await ask(survey?'Scan home':'Navigate to destination','Unloaded robot on level enclosed floor; adult beside physical switch, no stairs, people or pets. Confirm physical direction, braking, sensor and USB/Wi-Fi stop checks have actually been performed. It will plan only through verified floor, stop on uncertainty and save observed data.','Start supervised '+(survey?'scan':'drive')))return;
 if(await action(survey?'map-survey':'map-go',{name,checks:{supervised:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true}}))await poll();}
 $('finishLap').onclick=async()=>{if(!held.size&&!desired&&await action('finish-manual'))await poll();};
 $('repeatLap').onclick=async()=>{if(!s?.homeNavigation?.lapReady||!(await mapIdle()))return;
 if(await ask('Repeat last complete lap','Follow the saved path in order. Stay beside the physical stop on a clear, flat enclosed floor. Confirm braking, direction, sonar and disconnect stops were verified.','Start supervised lap')){await action('repeat-lap',{checks:{supervised:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true}});await poll();}};
 $('surveyRadius').onchange=async()=>{const radius=Number($('surveyRadius').value);if(await mapIdle()&&await action('map-radius',{radius}))await poll();};
 $('survey').onclick=async()=>{if(s?.homeNavigation?.active){await action('map-stop');await poll();}else await mapRun(null,true);};
 $('pointMode').onclick=async()=>{if(pointPicking){pointPicking=false;render();return;}if(await mapIdle()){pointPicking=true;render();}};
 $('setHome').onclick=async()=>{if(s?.scan)return saveScanPoint(null,null,'pin');if(await mapIdle()&&await ask('Set Home here','Use the stationary robot’s current verified position as Home and center of the survey. Existing recorded routes are unchanged.','Set Home')){await action('map-home');await poll();}};
 $('goPoint').onclick=()=>mapRun(null,false);$('mapKitchen').onclick=()=>mapRun('kitchen');$('mapHome').onclick=()=>mapRun('home');
 $('pinKitchen').onclick=async()=>{if(await action('map-pin',{name:'kitchen'}))await poll();};$('pinHome').onclick=async()=>{if(await action('map-pin',{name:'home'}))await poll();};
 $('map').onclick=async e=>{if(scanPicking)return pickOnSurvey(e);if(pointPicking&&mapTransform&&own()&&!mapBusy){const b=$('map').getBoundingClientRect(),m=mapTransform,point={x:((e.clientX-b.left)*m.w/b.width-m.w/2)/m.k+m.x,z:((e.clientY-b.top)*m.h/b.height-m.h/2)/m.k+m.z};mapBusy=true;try{if(await action('map-target',{target:point})){pointPicking=false;await poll();}}finally{mapBusy=false;}return;}if(!mapEditing||mapBusy||!mapTransform||!s?.depthFresh||!own())return;const b=$('map').getBoundingClientRect(),m=mapTransform,point={x:( (e.clientX-b.left)*m.w/b.width-m.w/2)/m.k+m.x,z:((e.clientY-b.top)*m.h/b.height-m.h/2)/m.k+m.z};mapBusy=true;try{if(await action('plan-map',{slot:$('slot').value,targets:[...(s?.mapDraft?.targets||[]),point]}))await poll();}finally{mapBusy=false;}};
$('saveMap').onclick=async()=>{if(await action('save-map')){mapEditing=false;await poll();}};
$('discardMap').onclick=async()=>{if(await action('discard-map')){mapEditing=false;await poll();}};
function checks(){const pre=$('preflight').checked,clearArea=$('clearArea').checked;return {physical:$('physical').checked,lifted:$('lifted').checked,direction:pre,stop:pre,loss:pre,sonar:pre,clearArea,clear:clearArea&&$('brake').checked};}
function checkedForFloor(){const c=checks();return c.physical&&c.direction&&c.stop&&c.loss&&c.sonar&&c.clear;}
async function startFloor(){if(s?.commissioned){$('preflight').checked=true;$('brake').checked=true;}if(!checkedForFloor()){if(!$('setup').open)$('setup').showModal();return;}if(await action('start-drive',{mode:'floor',checks:checks()})){$('setup').close();await poll();}}

$('saveChecks').onclick=async()=>{if(!checkedForFloor()){error(Error('Confirm the physical, floor and braking checks first.'));return;}await startFloor();};$('applyRadius').onclick=async()=>{if(!own()&&!(await action('claim')))return;await action('geometry',{radius:Number($('radius').value)/100});};$('bench').onclick=async()=>{if(await action('start-drive',{mode:'bench',checks:checks()})){$('lifted').checked=false;$('setup').close();await poll();}};$('pulse').onclick=async()=>{if(await action('start-drive',{mode:'floor-check',checks:checks()})){$('setup').close();await poll();}};async function prepareVersion(version){
 if(held.size||desired)return;
 if(version!=null&&version!==s?.selectedVersion){if(!(await action('select-version',{version})))return;await poll();}
 if(s?.rcManual){if(!(await action('finish-manual')))return;await poll();}
 else if(s?.armed&&!s.bench){if(!s.depthFresh)error(Error('Route selected. Waiting for fresh camera depth before playback.'));return;}
 await startFloor();
}
$('enable').onclick=()=>prepareVersion(s?.selectedVersion);

$('frontClearance').onchange=()=>{if(s)render();};
$('rcManual').onclick=async()=>{
 const frontStop=Number($('frontClearance').value||60);
 if(held.size||desired)return;
 if(s?.armed&&!s.rcManual){if(!(await action('finish-manual')))return;await poll();}
 if(!rcConfirmed||frontStop<verifiedClearance){
  const clearance=frontStop<100?' Confirm measured stopping distance with ample margin below '+frontStop+' cm at this setting.':'';
  if(!await ask('Ready to drive','Robot stationary and unloaded; adult at physical switch; clear floor; direction, release/STOP and USB/Wi-Fi loss physically verified.'+clearance+' Maximum motor command 80%, not a calibrated speed.','Start driving'))return;
  rcConfirmed=true;verifiedClearance=Math.min(verifiedClearance,frontStop);
 }
 if(await action('start-drive',{mode:'rc',checks:{physical:true,clearArea:true,direction:true,stop:true,loss:true,frontStop,shorterBrakingVerified:frontStop>=verifiedClearance}}))await poll();
};

$('record').onclick=()=>s?.pausedRecord?action('resume-record'):action('record',{slot:$('slot').value});$('discardDraft').onclick=async()=>{if(await ask('Discard paused route?','This removes only the unsaved paused recording.','Discard'))action('discard-record');};$('save').onclick=async()=>{cancel();if(s?.pausedRecord&&!await ask('Save verified section','Save only the previously tracked waypoints, ending at the last verified position. Missing travel will not be added.','Save V'+s.pausedRecord.version))return;await action('save');};async function dispatch(k,practice=false,version=s?.selectedVersion){if(!checks().physical||!checks().clearArea){$('setup').showModal();return;}await action('dispatch-delivery',{slot:k,checks:checks(),version,practice});}
for(const k of ['home','kitchen'])$(k).onclick=()=>dispatch(k);
$('straightTest').onclick=async()=>{const k=['kitchen','home'].find(k=>s.straightCandidates?.[k]?.ready);if(!k)return;if(!await ask('Supervised straight route test','Adult beside physical cutoff; robot unloaded; verify braking, direction, USB/Wi-Fi loss and sonar response. Entire short flat corridor must be empty, including at least 1 m beyond the destination, no stairs, pets or people. This mode does not turn or avoid obstacles and stops on sonar, tracking, encoder or speed faults. Confirm only if all checks were physically performed.','Start test'))return;await action('straight-test',{slot:k,checks:{straight:true,physical:true,direction:true,stop:true,loss:true,sonar:true,clearArea:true,clear:true}});};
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
 if(b.disabled||held.has(source)||document.hidden||$('setup').open||$('confirmDialog').open||!own()||!vectors[d])return;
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
 const d=arrowKeys[e.key];if(!d||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||editing(e.target)||$('setup').open||$('confirmDialog').open||document.hidden||!own())return;
 const b=document.querySelector('[data-dir="'+d+'"]');if(!b||b.disabled)return;
 e.preventDefault();if(!e.repeat)start(d,b,'arrow:'+e.key);
});
document.addEventListener('keyup',e=>{if(arrowKeys[e.key]&&held.has('arrow:'+e.key)){e.preventDefault();releaseInput('arrow:'+e.key);}});
document.addEventListener('focusin',e=>{if(editing(e.target)&&held.size)cancel();});
$('zero').onclick=()=>{cancel(false);action('release',{seq:next()});};
// On hide, cancel all local motion and release the actual owner. No auto-rearm.
function suspend(){if($('confirmDialog').open)$('confirmDialog').close('cancel');cancel(false);if(s?.owner===id){action('release-owner',{},true,true);}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else {void (async()=>{await poll();if(s&&!s.owner&&!document.hidden)await action('claim');})();}});
window.addEventListener('pagehide',suspend);window.addEventListener('blur',()=>cancel());
(async()=>{await poll();if(s&&!s.owner&&!document.hidden)await action('claim');setInterval(poll,350);setInterval(async()=>{if(!claimBusy&&own()&&!document.hidden){claimBusy=true;await action('heartbeat',{},true);claimBusy=false;}},250);})();

async function loadScene(){
 sceneBusy=true;sceneAt=performance.now();
 try{const r=await req('/api/room');if(s?.markerless&&s.scene?.count&&r.room===s.scan?.room){scenePoints=r.points;sceneRevision=r.revision;if(view3d)drawSpatial();}}
 catch(e){error(e);}finally{sceneBusy=false;}
}
async function refreshSpatial(){
 if(!view3d||spatialBusy)return;
 if(!scenePoints.length&&spatialRevision!==s.spatial?.revision){spatialBusy=true;try{const res=await req('/api/spatial');if(res.room!==s.scan?.room)return;spatialRevision=res.revision;spatialPoints=res.points;}catch(e){error(e);}finally{spatialBusy=false;}}
 drawSpatial();
}
function drawSpatial(){
 const c=$('spatialView'),g=c.getContext('2d'),w=c.width,h=c.height;g.fillStyle='#101e28';g.fillRect(0,0,w,h);if(!spatialPoints.length&&!scenePoints.length)return;
 const p=scenePoints.length?scenePoints:spatialPoints,angle=spatialAngle,cs=Math.cos(angle),sn=Math.sin(angle);
 const transform=([x,y,z])=>[cs*x-sn*z,.48*(sn*x+cs*z)-y,.88*(sn*x+cs*z)+.36*y];
 const q=p.map(v=>({p:transform(v),h:v[1],rgb:v[3]})).sort((a,b)=>b.p[2]-a.p[2]);
 let a=Infinity,b=Infinity,d=-Infinity,e=-Infinity;for(const {p:[x,y]} of q){a=Math.min(a,x);b=Math.min(b,y);d=Math.max(d,x);e=Math.max(e,y);}
 const k=Math.min((w-48)/Math.max(.4,d-a),(h-65)/Math.max(.4,e-b)),X=x=>w/2+(x-(a+d)/2)*k,Y=y=>h/2+(y-(b+e)/2)*k;
 for(const {p:[x,y],h:height,rgb} of q){g.fillStyle=rgb!==undefined?'#'+rgb.toString(16).padStart(6,'0'):height<.06?'#658695':height<.45?'#f5b87c':height<1.2?'#83c6ba':'#7fa3d7';g.globalAlpha=.92;const size=Math.max(3,Math.min(9,k*.074));g.fillRect(X(x)-size/2,Y(y)-size/2,size,size);}
 g.globalAlpha=1;g.font='13px system-ui';g.fillStyle='#c5d5df';g.fillText(scenePoints.length?'Estimated colour model · drag to rotate':'Measured points · drag to rotate',14,21);
}
$('view3d').onclick=()=>{view3d=!view3d;render();if(view3d)drawSpatial();};
let spaceDrag=null;
$('spatialView').addEventListener('pointerdown',e=>{spaceDrag=e.clientX;$('spatialView').setPointerCapture(e.pointerId);});
$('spatialView').addEventListener('pointermove',e=>{if(spaceDrag===null)return;spatialAngle+=(e.clientX-spaceDrag)*.012;spaceDrag=e.clientX;drawSpatial();});
$('spatialView').addEventListener('pointerup',()=>spaceDrag=null);
$('spatialView').addEventListener('pointercancel',()=>spaceDrag=null);
