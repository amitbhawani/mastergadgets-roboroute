import {Atlas} from './atlas.mjs';
import {SurveyLayer} from './room-book.mjs';
import {FloorView} from './floor-view.mjs';
import {RoomScene} from './room-scene.mjs';
import {DriveJournal} from './drive-journal.mjs';
import {LOCAL_FRAME,alignment,project,projectDepth,stationaryMatch} from './local-map-frame.mjs';
import {LocationFinder} from './location-finder.mjs';
import {HomeNavigation} from './home-navigation.mjs';
import { Grid, CELL, LIMIT, CLEAR, POSE_TTL, DEPTH_TTL, SONAR_TTL, LINK_TTL, LEASE, validPose, finite, dist, wrap, steering, validateRoute } from './navigation.mjs';
import { MAX_VERSIONS, HOME_FRAME } from './route-store.mjs';
import {WheelCalibration} from './odometry.mjs';
import {VisualMap} from './visual-map.mjs';
import {MotionFusion} from './motion-fusion.mjs';
import {SpatialModel} from './spatial-model.mjs';
import {EXPLORE_RADIUS,EXPLORE_METERS,EXPLORE_MS,EXPLORE_SONAR,freshFootprint,freshSegment,chooseExploreTarget,visitKey} from './explore.mjs';
const ZERO={l:0,r:0},motion=c=>c.l!==0||c.r!==0,slots=['kitchen','home'];
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
// RC2 phone samples its loop clock before USB writes; a serial callback may
// provide a newer reading before the JSON is sent, yielding a small negative age.
// Do not treat such a report as a new valid sample. Retain only an already
// validated timestamp on the same live link, and never hide a lower value.
function timedSensor(value,age,previous,previousAt,t,sameLink){
 if(value===null)return {value:null,at:-Infinity};
 if(finite(age,0,5000))return {value,at:t-age};
 if(sameLink&&finite(age,-250,-Number.EPSILON)&&Number.isFinite(previous)&&Number.isFinite(previousAt))
  return {value:Math.min(value,previous),at:previousAt};
 return {value:null,at:-Infinity};
}
const BATTERY_TTL=1500;
// Floor mode: ramp command until movement is measured, then reduce output
// before reaching the existing hard speed stop. No higher power or speed cap.
const FLOOR_START=.30,FLOOR_STEP=.045,FLOOR_ADJUST_MS=150,FLOOR_TARGET=.25,FLOOR_SLOW=.32,FLOOR_MAX_SPEED=.65;
const RC_LIMIT=.80,RC_START=.65,RC_STEP=.075,RC_ADJUST_MS=100,RC_FRONT_STOP=100;
const SPEED_WINDOW_MIN=200,SPEED_WINDOW_MAX=450,SPEED_HOLD_MS=300,USEFUL_POWER=.25;
// Conservative front-sonar approach envelope, given measured floor speed.
// It limits command only: it never claims the robot can stop at an exact distance.
function sonarPower(sonar,speed){
 const begin=75+Math.min(45,Math.max(0,speed)*65);
 const cap=LIMIT*Math.max(0,Math.min(1,(sonar-CLEAR)/(begin-CLEAR)));
 // Do not churn the motors at a few percent when sonar calls for a stop.
 return cap<USEFUL_POWER?0:cap;
}
// Only a short, previously driven straight segment qualifies for a supervised
// stop-only proof. Never turn/reverse or invent clearance from absent depth.
function straightGeometry(points){
 if(!validateRoute(points))return null;const a=points[0],b=points.at(-1),len=dist(a,b);
 if(len<.6||len>2)return null;const yaw=Math.atan2(b.z-a.z,b.x-a.x),ux=Math.cos(yaw),uz=Math.sin(yaw);
 let last=-Infinity;for(const p of points){const dx=p.x-a.x,dz=p.z-a.z,along=dx*ux+dz*uz;if(along<last-.02||Math.abs(-dx*uz+dz*ux)>.08||Math.abs(wrap(p.yaw-yaw))>.15)return null;last=along;}
 return {a,b,len,yaw,ux,uz};
}
function governedPower(request,previous,speed,elapsed,same){
 if(speed>=FLOOR_MAX_SPEED)return 0;
 if(!same||previous===0)return speed>=FLOOR_SLOW?0:Math.min(request,FLOOR_START);
 if(speed>=FLOOR_SLOW)return elapsed<FLOOR_ADJUST_MS?Math.min(request,previous):Math.min(request,Math.max(0,previous-Math.min(.12,.04+(speed-FLOOR_TARGET)*.25)));
 if(elapsed<FLOOR_ADJUST_MS||speed>=FLOOR_TARGET)return Math.min(request,previous);
 return Math.min(request,previous+FLOOR_STEP);
}
export class RobotEngine{
 constructor({now=()=>performance.now(),send=()=>{},live=true,store=null,book=null}={}){
  this.book=book;if(book)store=book.store();
  this.atlas=book?.mapper?new Atlas(store?.file):null;
  this.layer=book?new SurveyLayer(store?.file):null;
  Object.assign(this,{now,send,live,store});this.grid=new Grid();this.owner=null;this.beat=-Infinity;this.session=null;this.phone=null;this.lastRx=-Infinity;this.lastSeq=-1;this.lastDepth=-1;this.pose=null;this.lastKnownPose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;this.sonarAt=-Infinity;this.batteryAt=-Infinity;this.poseSpeed=0;this.rawPoseSpeed=0;this.speedHistory=[];this.angularSpeed=0;this.lastMotionStop=null;this.speedHoldUntil=-Infinity;this.speedGovernor='';this.nearSeen=false;this.sonarVerified=false;this.sonarSamples=[];this.armed=false;this.locked=false;this.mode='idle';this.bench=false;this.rcManual=false;this.rcFrontBlocked=false;this.rcFrontStop=RC_FRONT_STOP;this.benchUntil=0;this.floorCheckUntil=0;this.cmd={...ZERO};this.holdUntil=0;this.manualDemand={...ZERO};this.manualAdjustAt=-Infinity;this.routes={};this.routeVersions=[];this.selectedVersion=null;this.mapDraft=null;this.record=null;this.pausedRecord=null;this.run=null;this.exploration=null;this.lastExplore=null;this.location='unknown';this.status='Connect the Android robot app.';this.light=.30;this.sound=true;this.tone=0;this.txSeq=0;this.lastTx=-Infinity;this.lastTick=now();this.lastDriveSeq=-1;this.planned=[];this.mapVersion=0;this.checks={};this.commissioned=false;this.stall=null;this.preview=true;this.autoLight=true;this.rearLight=true;this.turnLights=true;this.darkSince=null;this.brightSince=null;this.brakeUntil=0;this.announcement=null;this.announcementSeq=0;this.wasTransmittedMoving=false;this.cap=LIMIT;this.journal=new DriveJournal(this);this.homeNav=new HomeNavigation(this);this.locationFinder=new LocationFinder(this);this.visualMap=new VisualMap(this);this.fusion=new MotionFusion();this.floorView=new FloorView();this.roomScene=new RoomScene(store?.file);this.spatialModel=new SpatialModel(this);this.resetMapIdentity();
 }
 // A timed-out owner must be visibly released, even while already disarmed.
 // Expire before validating ANY motion/claim/heartbeat, not just on the periodic tick.
 expireOwner(){
  if(!this.owner||this.now()-this.beat<=LEASE)return false;
  const wasArmed=this.armed;this.owner=null;this.beat=-Infinity;this.lastDriveSeq=-1;
  this.stop('Control session expired — stopped. Click Take control.',wasArmed);
  return true;
 }
 claim(id){
  check(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id),'Invalid controller.');
  this.expireOwner();if(this.owner&&this.owner!==id)throw Error('Another controller is active. Release it first.');
  if(this.owner!==id){this.stop(this.locked?'Control active — click Clear stop after checking the robot.':'Control active — robot disarmed.',false);this.lastDriveSeq=-1;}
  this.owner=id;this.beat=this.now();
 }
 own(id){this.expireOwner();check(this.owner!==null&&this.owner===id,'Control expired. Click Take control.');}
 heartbeat(id){this.own(id);this.beat=this.now();}
 releaseOwner(id){this.own(id);this.stop('Control released — robot disarmed.',false);this.owner=null;this.beat=-Infinity;this.lastDriveSeq=-1;}
 newPhone(){this.localInput=null;this.localStableAt=-Infinity;this.fusion.reset();this.clearSpeed();this.announcement=null;this.commissioned=false;this.stop('Phone connected — disarmed.',false);this.lastRx=-Infinity;this.lastSeq=-1;this.lastDepth=-1;this.lastSonarSample=null;this.phone=null;this.sonarVerified=false;this.nearSeen=false;this.sonarSamples=[];}
 disconnect(){this.fusion.reset();this.localInput=null;this.localStableAt=-Infinity;this.locationFinder.reset();this.clearSpeed();this.commissioned=false;this.stop('Robot connection lost. Use physical cutoff if needed.',true);this.phone=null;this.lastRx=-Infinity;this.sonarVerified=false;this.nearSeen=false;this.sonarSamples=[];this.pose=null;}
 resetMapIdentity(){this.floorView.reset();this.restReference=null;this.lastMovingAt=-Infinity;this.locationFinder.reset();this.visualMap.reset();this.fusion.reset();this.spatialModel.reset();this.roomScene.reset();this.homeNav.reset();this.persistentRequested=false;this.persistentFrame=null;this.markerless=false;this.localTransform=null;this.localInput=null;this.localStableAt=-Infinity;this.localLostAt=null;this.mapConfirmed=false;this.mapInvalidated=false;this.historyGrid=null;this.restored=false;this.checkpointAt=-Infinity;this.checkpointRevision=-1;this.draftCheckpointAt=-Infinity;this.wheelCalibration=new WheelCalibration();}
 get mapReady(){return !this.persistentRequested||this.mapConfirmed&&!this.mapInvalidated&&(this.persistentFrame===HOME_FRAME&&this.phone?.landmarkState==='landmark-locked'||this.persistentFrame===LOCAL_FRAME&&!!this.localTransform&&this.phone?.landmarkState==='local-tracking');}
 bindHomeFrame(frame=HOME_FRAME){
  this.locationFinder.reset();
  this.stop('Home marker acquired. Confirm its fixed location and phone mount.',false);
  this.persistentFrame=frame;this.mapConfirmed=false;this.grid=new Grid(this.grid.radius);this.routes={};this.routeVersions=[];this.selectedVersion=null;this.pausedRecord=null;this.pose=null;this.lastKnownPose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;this.lastDepth=-1;this.clearSpeed();this.mapVersion++;
  const saved=this.store?.loadPersistent?.(frame,this.session,this.now());
  if(frame===LOCAL_FRAME&&saved)this.journal.restore();
  if(saved){this.restored=true;this.routes=saved.routes;this.routeVersions=saved.versions;this.selectedVersion=saved.selectedVersion;this.historyGrid=saved.grid;this.grid=new Grid(saved.grid.radius);
   // Historical floor is NOT live clearance. Retain old obstacles conservatively;
   // only independent fresh floor evidence may clear them.
   for(const [k,v] of saved.grid.cells)if(v.kind==='obstacle')this.grid.cells.set(k,{...v});
   this.wheelCalibration=new WheelCalibration(saved.calibration);
   this.status=frame===LOCAL_FRAME?'Saved home map restored. Verify live clearance.':'Saved home routes restored. Confirm the marker and mount before using them.';
  }
  if(frame===LOCAL_FRAME&&!saved)this.homeNav.reset();else this.homeNav.restore();
  const draft=this.store?.loadDraft?.(this.session,frame);
  if(draft&&(draft.version===Math.max(0,...this.routeVersions.map(v=>v.id))+1||this.routeVersions.some(v=>v.id===draft.version&&!v.routes[draft.slot]))){
   this.pausedRecord=draft;this.status='Draft V'+draft.version+' restored — confirm the original marker, then return to its last tracked point.';
  }

 }
 // Separate storage per room. A missing match never changes an old room.
 switchRoom(id,name){
  this.own(id);check(this.book&&!this.armed&&this.mode==='idle'&&!this.mapDraft&&!this.record,'Finish driving first.');
  const store=this.book.store(name);check(store,'Choose an existing scan.');
  this.stop('Opening saved scan. Waiting for location.',false);
  this.book.select(name);this.store=store;this.wheelCalibration=new WheelCalibration();
  this.roomScene=new RoomScene(store.file);this.journal=new DriveJournal(this);
  this.atlas=this.book.mapper?new Atlas(store.file):null;this.layer=new SurveyLayer(store.file);this.resetMapIdentity();this.clearSpeed();
  this.grid=new Grid(this.grid.radius);this.routes={};this.routeVersions=[];this.selectedVersion=null;
  this.pose=null;this.lastKnownPose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;
  this.lastDepth=-1;this.pausedRecord=null;this.commissioned=false;this.location='unknown';this.mapVersion++;
 }
 alignScan(id,room,i,j,confirmed){
  this.own(id);
  check(this.book&&room&&this.book.active===room&&confirmed===true&&this.localMapReady&&!this.mapDraft&&!this.pausedRecord&&!this.layer.error,'Wait for stationary tracking at the chosen point.');
  const target=this.layer.point(i,j),input=this.localInput;
  check(validPose(target)&&this.store.loadPersistent(LOCAL_FRAME,this.session,this.now())&&this.store.loadHomeNavigation(LOCAL_FRAME),'Select a position on an intact scan.');
  const transform=alignment(input.pose,target);
  this.bindHomeFrame(LOCAL_FRAME);this.localTransform=transform;this.fusion.reset();
  this.pose=project(input.pose,transform);this.lastKnownPose={...this.pose};this.poseAt=input.at;
  this.mapConfirmed=true;this.depthAt=-Infinity;this.layer.cut=true;this.mapVersion++;
  this.status='Aligned by operator. Check the position before extending this room.';
 }
 startRoom(id,forceNew=false){
  check(!this.book?.active||forceNew,'Align to a known point on this scan or choose a separate room.');

  check(this.book&&this.localMapReady&&!this.pausedRecord&&!this.mapDraft,'Wait for a stationary camera position before starting a scan.');
  const input=this.localInput;
  this.own(id);
  this.switchRoom(id,this.book.create());
  this.markerless=true;this.persistentRequested=true;this.localInput=input;
  this.bindHomeFrame(LOCAL_FRAME);
  this.localTransform=alignment(input.pose,{x:0,z:0,yaw:0});this.fusion.reset();
  this.pose=project(input.pose,this.localTransform);this.lastKnownPose={...this.pose};
  this.poseAt=input.at;this.mapConfirmed=true;
  this.homeNav.write({format:1,radius:10,origin:{x:0,z:0},targets:{home:null,kitchen:null}});
  this.persistVersions([],null,{});
  this.status='Scanning from here. Choose Home later.';this.mapVersion++;
 }
 previewTrail(id,room,start,end){
  this.own(id);check(this.atlas&&room&&room===this.book.active&&!this.armed&&this.mode==='idle'&&!this.mapDraft,'Park and select the saved room.');
  this.atlas.draft(this.layer,start,end,this.now());
  this.status=this.atlas.plan?'Saved preview along recorded path. No motion.':'Preview cleared.';
 }
 saveScanPin(id,room,segment,index){
  this.own(id);
  check(this.book&&room&&this.book.active===room&&!this.armed&&this.mode==='idle'&&!this.mapDraft&&!this.layer.error,'Finish driving and select the active scan.');
  let p;
  if(segment===null){
   check(this.tracking&&this.mapReady&&this.recordStationary&&this.phone?.rpmFresh&&this.phone.rpm?.every(x=>Math.abs(x)<3),'Wait for a stationary position.');
   p=this.pose;
  }else p=this.layer.point(segment,index);
  check(validPose(p),'Select a previously visited position.');
  const profile=this.homeNav.profile||this.store.loadHomeNavigation(LOCAL_FRAME);
  check(profile,'This room has no saved map.');
  const home={x:p.x,z:p.z};
  const next={...profile,origin:home,targets:{...profile.targets,home}};
  if(this.persistentFrame===LOCAL_FRAME)this.homeNav.write(next);
  else {this.store.saveHomeNavigation(next,LOCAL_FRAME);this.locationFinder.reset();}
  this.homeNav.preview=null;this.mapVersion++;this.status='Home pin saved. Navigation still requires live floor and location.';
 }
 get localMapReady(){const t=this.now();return !!(this.markerless&&!this.mapInvalidated&&!this.persistentFrame&&!this.armed&&this.mode==='idle'&&this.connected&&this.phone?.usb&&this.phone.board==='RTR_520'&&!this.phone.bumper&&this.phone.rpmFresh&&this.phone.rpm?.every(n=>Math.abs(n)<3)&&this.localInput&&t-this.localInput.at<=POSE_TTL&&Number.isFinite(this.localStableAt)&&t-this.localStableAt>=650);}
 // The original markerless map origin is the physically confirmed start pose.
 // A fixed reference recovery is explicit, never inferred from an arbitrary click.
 get localHomeRecoveryReady(){
  if(this.book||!this.localMapReady)return false;
  return !!(this.locationFinder.saved&&this.locationFinder.savedProfile);
 }
 recoverAtOriginalHome(id,confirmed){
  this.expireOwner();check(!this.owner||this.owner===id,'Another controller is active.');
  check(confirmed===true&&this.localHomeRecoveryReady,'Physically verify the exact original map start position and direction; keep robot stationary.');
  const input=this.localInput,a=alignment(input.pose,{x:0,z:0,yaw:0});
  this.claim(id);this.bindHomeFrame(LOCAL_FRAME);this.localTransform=a;this.fusion.reset();
  this.pose=project(input.pose,a);this.lastKnownPose={...this.pose};this.poseAt=input.at;this.mapConfirmed=true;
  // Historical geometry remains a planning hint; never convert it to live floor.
  this.depthAt=-Infinity;
  try{this.homeNav.confirm();this.persistVersions(this.routeVersions,this.selectedVersion,this.routes);}
  catch(e){this.mapConfirmed=false;this.stop('Map save failed — stopped.',true);throw e;}
  this.status='Original Home reference restored. Drive to add fresh observations to the same saved map; no automatic motion.';
  this.mapVersion++;
 }
 get localMapAction(){if(!this.localMapReady)return null;const present=this.store?.hasPersistent?.(LOCAL_FRAME)||!!this.store?.loadPersistent?.(LOCAL_FRAME,this.session,this.now());if(!present)return 'create';return this.confirmedLocalAlignment(this.now(),this.localInput.pose)?'restore':null;}
 confirmedLocalAlignment(t,local){
  const visual=this.visualMap.alignment(t,local),depth=this.locationFinder.confirmedAlignment(t,local);
  if(visual&&depth&&(dist(visual.pose,depth.pose)>.30||Math.abs(wrap(visual.pose.yaw-depth.pose.yaw))>.20))return null;
  return visual||depth;
 }
 confirmLocalMap(id,kind){
  check(!this.book||kind==='restore','Use manual driving to start a new room.');
  this.expireOwner();check(!this.owner||this.owner===id,'Another controller is active. Release it first.');check(this.localMapReady&&this.localMapAction===kind,'Wait for stationary live tracking or a confident saved-map match.');const input=this.localInput,old=this.confirmedLocalAlignment(this.now(),input.pose);
  const target=kind==='create'?{x:0,z:0,yaw:0}:old?.pose;
  check(validPose(target),'Saved-map match expired. Keep the robot still.');const a=alignment(kind==='create'?input.pose:old.local,target);
  this.claim(id);this.bindHomeFrame(LOCAL_FRAME);this.localTransform=a;this.pose=project(input.pose,a);this.lastKnownPose={...this.pose};this.poseAt=input.at;this.mapConfirmed=true;
  try{this.homeNav.confirm();this.persistVersions(this.routeVersions,this.selectedVersion,this.routes);}catch(e){this.mapConfirmed=false;this.status='Map save failed — no motion authorized.';throw e;}
  this.status=kind==='create'?'New home map started at current robot position. Reveal nearby floor, then Scan home.':'Saved map location confirmed. Fresh floor evidence required before navigation.';this.mapVersion++;
 }
 restoreRecognizedLocation(){
  if(!this.localMapReady||!this.visualMap.alignment(this.now(),this.localInput.pose))return false;
  if(this.locationFinder.live&&['ambiguous','checking','match-error','match-timeout'].includes(this.locationFinder.result.status))return false;
  const input=this.localInput,match=this.confirmedLocalAlignment(this.now(),input.pose);
  if(!match||!validPose(match.pose)||!this.locationFinder.saved||!this.locationFinder.savedProfile)return false;
  const a=alignment(match.local,match.pose);
  // Recognition restores coordinates only; it neither claims a controller nor
  // clears any stop latch. A previous journey is never silently restarted.
  this.bindHomeFrame(LOCAL_FRAME);this.localTransform=a;this.fusion.reset();
  this.pose=project(input.pose,a);this.lastKnownPose={...this.pose};this.poseAt=input.at;this.mapConfirmed=true;this.depthAt=-Infinity;
  try{this.homeNav.confirm();this.persistVersions(this.routeVersions,this.selectedVersion,this.routes);}
  catch{this.mapConfirmed=false;this.stop('Recognized location but map storage failed — stopped.',true);return false;}
  this.status='Recognized saved location from independent camera landmarks. Map restored; verify live clearance before navigating.';
  this.mapVersion++;return true;
 }
 confirmMap(id,teachFromHome=false){
  this.expireOwner();check(!this.owner||this.owner===id,'Another controller is active. Release it first.');check(this.persistentRequested&&this.persistentFrame===HOME_FRAME&&!this.mapInvalidated&&this.phone?.landmarkState==='landmark-locked'&&this.tracking,'Show the fixed home marker to the robot phone camera first.');
  check(!this.armed&&this.mode==='idle'&&!this.bench&&!this.mapDraft&&!motion(this.cmd)&&!motion(this.manualDemand)&&this.poseSpeed<.05,'Stop and disarm before confirming the home marker.');
  // Confirming a stationary map is not an arm. Atomically claim a free/expired lease
  // after rechecking the landmark; an existing other owner is never overridden.
  this.claim(id);
  this.mapConfirmed=true;this.status=this.pausedRecord?'Draft V'+this.pausedRecord.version+' restored. Return to last tracked point and heading.':this.restored?'Home map restored — verify live clearance before delivery.':'Home map ready. Teach your first route.';this.mapVersion++;
  try{this.persistVersions(this.routeVersions,this.selectedVersion,this.routes);this.homeNav.confirm();}catch(e){this.mapConfirmed=false;this.status='Home map storage error. Inspect Mac storage before proceeding.';throw e;}
  // Capture the *robot pose*, not the marker's wall coordinates, before any turn.
  // Never overwrite a restored draft or saved version.
  if(teachFromHome&&this.pausedRecord&&this.resumeAtEndpoint){this.pausedRecord.autoContinue=true;this.status='V'+this.pausedRecord.version+' restored at Home. Start driving once to continue.';}
  else if(teachFromHome&&!this.pausedRecord&&!this.routeVersions.length){this.pausedRecord={slot:'kitchen',version:1,points:[{...this.pose}],started:this.now(),session:this.session,autoContinue:true,pauseReason:'Home start recorded'};this.checkpointDraft(true);this.status='Home start recorded for V1. Start driving once, then turn toward kitchen.';}

 }
 invalidateMap(message){
  this.checkpointLocalMap(true);
  this.mapInvalidated=true;this.mapConfirmed=false;try{this.store?.clearDraft?.(true,this.persistentFrame);}catch{}this.pose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;this.lastKnownPose=null;this.pausedRecord=null;this.clearSpeed();this.wheelCalibration.reset();this.mapVersion++;this.stop(message,true);this.pausedRecord=null;
 }
 suspendLocalAlignment(){
  if(this.persistentFrame!==LOCAL_FRAME||!this.mapConfirmed||this.armed)return false;
  if(!this.checkpointLocalMap(true)){this.stop('Map recovery held: checkpoint failed.',true);return false;}
  // Existing map and route library are already durably checkpointed. Drop the
  // transform, not the map. Reacquire from natural views or measured geometry.
  this.floorView.reset();this.restReference=null;this.localTransform=null;this.persistentFrame=null;this.mapConfirmed=false;this.localInput=null;this.localStableAt=-Infinity;
  this.lastKnownPose=null;this.pose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;this.lastDepth=-1;this.clearSpeed();
  this.locationFinder.reset();this.visualMap.cancelRecognition();this.fusion.reset();this.homeNav.reset();
  this.localLostAt=null;this.mapVersion++;this.status='Tracking paused — locating robot on existing saved map. No motion authorized.';
  return true;
 }
 mergedHomeGrid(){
  const grid=new Grid(this.grid.radius);if(this.historyGrid)for(const [k,v] of this.historyGrid.cells)grid.cells.set(k,{...v});
  for(const [k,v] of this.grid.cells)if(grid.cells.has(k)||grid.cells.size<24000)grid.cells.set(k,{...v});
  return grid;
 }
 displayMap(){
  if(this.persistentRequested&&!this.persistentFrame&&this.locationFinder.saved)return this.locationFinder.map();
  if(!this.historyGrid)return this.grid.display();
  const cells=new Map();for(const [i,j,v] of this.historyGrid.display())cells.set(i+','+j,[i,j,v===0?2:1]);
  for(const [i,j,v] of this.grid.display())cells.set(i+','+j,[i,j,v]);
  return [...cells.values()];
 }
 changedSession(session){this.clearSpeed();this.stop(this.atlas?'Camera session changed. Prior scan saved. Waiting for matching.':'New AR session. Teach the routes again.',false);this.session=session;this.resetMapIdentity();this.pausedRecord=null;this.commissioned=false;this.grid=new Grid(this.grid.radius);this.mapVersion++;this.routes={};this.routeVersions=[];this.selectedVersion=null;this.pose=null;this.lastKnownPose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;this.lastDepth=-1;this.location='unknown';this.lastSonarSample=null;this.sonarVerified=false;this.nearSeen=false;this.sonarSamples=[];const saved=this.store?.load(session,this.now());if(saved){this.routes=saved.routes;this.routeVersions=saved.versions||[];this.selectedVersion=saved.selectedVersion??null;this.grid=saved.grid;this.status='Saved routes restored in the same AR session. Recheck hardware and start position.';}}
 report(v){
  const t=this.now();if(!v||typeof v.session!=='string'||!/^[-a-f0-9]{32,36}$/i.test(v.session)||!Number.isSafeInteger(v.seq)||v.seq<=this.lastSeq)return;
  this.lastSeq=v.seq;this.lastRx=t;
  const sessionChanged=v.session!==this.session;if(sessionChanged)this.changedSession(v.session);
  const old=sessionChanged?null:this.phone;const capabilities=Array.isArray(v.parts)?v.parts.filter(k=>['v','s','i','b','wf','wb','wm','lf','lb','ls'].includes(k)):[];this.phone={enabled:v.enabled===true,usb:v.usb===true,board:v.board==='RTR_520'?'RTR_520':null,parts:capabilities,sonar:finite(v.sonar,0,300)?v.sonar:null,voltage:finite(v.voltage,0,20)?v.voltage:null,low:finite(v.low,6,12.6)?v.low:9,rpm:Array.isArray(v.rpm)&&v.rpm.length===2&&v.rpm.every(x=>finite(x,-10000,10000))&&finite(v.rpmAge??0,0,1200)?v.rpm:null,bumper:v.bumper===true,tracking:v.tracking===true,depthSupported:v.depthSupported===true,phoneBattery:finite(v.phoneBattery,0,100)?v.phoneBattery:null,stopReason:typeof v.stopReason==="string"?v.stopReason.slice(0,160):"",directManualSupported:v.directManualSupported===true,rcManualSupported:v.rcManualSupported===true,rcPower80Supported:v.rcPower80Supported===true,anchoredPoseSupported:v.anchoredPoseSupported===true,autoReconnectSupported:v.autoReconnectSupported===true,localStop:v.localStop===true,previewControl:v.previewControl===true,previewEnabled:v.previewEnabled!==false,straightTestSupported:v.straightTestSupported===true,exploreSupported:v.exploreSupported===true,mapNavigationSupported:v.mapNavigationSupported===true,directHold:v.directHold===true,rpmFresh:finite(v.rpmAge,0,700)&&finite(v.rpmCaptureMs,0,Number.MAX_SAFE_INTEGER),depthState:["floor-recovering","waiting","unsupported","floor-not-recognized","waiting-fresh-depth","sparse-depth","ready","depth-error","confidence-mismatch","tracking-lost"].includes(v.depthState)?v.depthState:null,trackingState:typeof v.trackingState==="string"&&/^[a-z_-]{1,64}$/.test(v.trackingState)?v.trackingState:null,depthPoints:finite(v.depthPoints,0,3000)?v.depthPoints:null,depthFloorPoints:finite(v.depthFloorPoints,0,3000)?v.depthFloorPoints:null,sceneLuma:finite(v.sceneLuma,0,255)?v.sceneLuma:null};
  this.phone.mapper=v.roomMapper===15;
  this.phone.depthCounters=Array.isArray(v.depthCounters)&&v.depthCounters.length===10&&v.depthCounters.every(Number.isSafeInteger)?v.depthCounters:null;
  this.phone.landmarkState=typeof v.landmarkState==='string'&&/^[a-z-]{1,48}$/.test(v.landmarkState)?v.landmarkState:null;
  this.phone.floorSource=["waiting","tracked-plane","measured-raw-depth"].includes(v.floorSource)?v.floorSource:null;this.phone.phoneModel=typeof v.phoneModel==="string"?v.phoneModel.slice(0,80):null;
  this.phone.usbDescription=typeof v.usbDescription==='string'?v.usbDescription.slice(0,180):null;
  this.persistentRequested=this.persistentRequested||v.persistentRequested===true;
  if(v.markerlessSupported===true&&this.persistentRequested)this.markerless=true;
  if(this.markerless){
   // A local AR origin can outlive a pickup. Refuse to project the new view
   // into stored coordinates if the chassis moved with stationary encoders.
   const wheelsStill=this.phone.rpmFresh&&this.phone.rpm?.every(n=>Math.abs(n)<3);
   if(this.armed||!wheelsStill||motion(this.cmd)||motion(this.manualDemand)){
    this.restReference=null;this.lastMovingAt=t;
   }
   const validLocal=v.mapFrame===LOCAL_FRAME&&this.phone.landmarkState==='local-tracking'&&this.phone.tracking&&validPose(v.pose)&&finite(v.poseAge,0,POSE_TTL)&&finite(v.poseCaptureMs,0,Number.MAX_SAFE_INTEGER);
   if(['local-anchor-lost','landmark-anchor-lost'].includes(this.phone.landmarkState)&&!this.mapInvalidated)this.invalidateMap('Local AR anchor lost — restart tracking and find the saved map. No automatic motion.');
   if(validLocal&&!this.armed&&this.persistentFrame===LOCAL_FRAME&&this.mapConfirmed&&wheelsStill&&t-this.lastMovingAt>900){
    const ref=this.restReference;
    if(ref&&(dist(ref,v.pose)>.18||Math.abs(wrap(ref.yaw-v.pose.yaw))>.35)){
     this.stop('Unexpected movement while parked. Checking location.',true);
     if(!this.suspendLocalAlignment()){this.mapInvalidated=true;this.mapConfirmed=false;}
     this.pose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;return;
    }
    this.restReference??={...v.pose};
   }
   if(validLocal)this.localLostAt=null;
   else this.localLostAt??=t;
   // A direct-drive command previously kept the phone ineligible for
   // recovery forever. Freeze the partial journal before disarming.
   if(!validLocal&&this.journal.current&&this.rcManual&&t-this.localLostAt>=650){
    this.journal.observe(v,t);this.stop('Tracking lost. Drive interrupted. Finding location again.',true);
   }
   if(!validLocal&&this.localLostAt!==null&&t-this.localLostAt>=1800&&!this.armed&&this.mapConfirmed&&!this.mapInvalidated&&this.store?.hasPersistent?.(LOCAL_FRAME))this.suspendLocalAlignment();
   if(validLocal&&!this.mapInvalidated){
    const raw={x:v.pose.x,z:v.pose.z,yaw:v.pose.yaw},at=t-v.poseAge;
    const stopped=!this.armed&&this.phone.rpmFresh&&this.phone.rpm?.every(n=>Math.abs(n)<3);
    if(!stopped||!this.localInput||!stationaryMatch(raw,this.localInput.reference)||this.localInput.capture>v.poseCaptureMs||at-this.localInput.at>POSE_TTL){this.localStableAt=stopped?t:-Infinity;this.localInput={pose:raw,reference:raw,at,capture:v.poseCaptureMs};}
    else if(v.poseCaptureMs>this.localInput.capture){this.localInput={...this.localInput,pose:raw,at,capture:v.poseCaptureMs};if(!Number.isFinite(this.localStableAt))this.localStableAt=t;}
    if(this.persistentFrame===LOCAL_FRAME&&this.localTransform){v={...v,pose:project(raw,this.localTransform),points:Array.isArray(v.points)?projectDepth(v.points,this.localTransform):v.points};}
    else this.phone.tracking=false;
   }else{this.localInput=null;this.localStableAt=-Infinity;this.phone.tracking=false;}
  }else if(this.persistentRequested){
   const locked=v.mapFrame===HOME_FRAME&&this.phone.landmarkState==='landmark-locked';
   if(!this.mapInvalidated&&['landmark-shifted','landmark-anchor-lost'].includes(this.phone.landmarkState))this.invalidateMap('Home marker moved or anchor lost — restart tracking at the fixed marker. Saved routes kept.');
   if(!this.mapInvalidated&&v.mapFrame&&v.mapFrame!==HOME_FRAME)this.invalidateMap('Unexpected map frame — restart at the fixed home marker.');
   if(!this.mapInvalidated&&locked&&this.phone.tracking&&validPose(v.pose)&&finite(v.poseAge,0,POSE_TTL)&&!this.persistentFrame)this.bindHomeFrame();
   if(!locked||this.mapInvalidated||!this.persistentFrame)this.phone.tracking=false;
  }
  const sameLink=old?.usb===true&&old.board==='RTR_520'&&this.phone.usb&&this.phone.board==='RTR_520';
  if(old?.usb&&!sameLink){this.commissioned=false;this.sonarVerified=false;this.nearSeen=false;this.sonarSamples=[];}
  const sonarSample=timedSensor(this.phone.sonar,v.sonarAge,old?.sonar,this.sonarAt,t,sameLink);
  const batterySample=timedSensor(this.phone.voltage,v.voltageAge,old?.voltage,this.batteryAt,t,sameLink);
  this.phone.sonar=sonarSample.value;this.sonarAt=sonarSample.at;
  this.phone.voltage=batterySample.value;this.batteryAt=batterySample.at;
  if(this.autoLight&&this.phone.sceneLuma!==null){
   if(this.phone.sceneLuma<40){this.darkSince??=t;this.brightSince=null;if(t-this.darkSince>=1200)this.light=.65;}
   else if(this.phone.sceneLuma>75){this.brightSince??=t;this.darkSince=null;if(t-this.brightSince>=1200)this.light=.25;}
   else{this.darkSince=null;this.brightSince=null;}
  }else{this.darkSince=null;this.brightSince=null;}
  if(this.phone.usb&&this.phone.board&&this.phone.parts.includes('s')&&this.phone.sonar!==null&&t-this.sonarAt<=SONAR_TTL&&finite(v.sonarAge,0,SONAR_TTL)&&Number.isSafeInteger(v.sonarSample)&&v.sonarSample!==this.lastSonarSample){
   this.lastSonarSample=v.sonarSample;
   this.sonarSamples=this.sonarSamples.filter(q=>t-q.at<=1500);
   this.sonarSamples.push({id:v.sonarSample,at:t});
   this.sonarSamples=this.sonarSamples.slice(-8);
   // Keep historic near/far evidence compatible, but don't require this special sequence.
   if(!this.armed){if(this.phone.sonar>=10&&this.phone.sonar<=30)this.nearSeen=true;if(this.nearSeen&&this.phone.sonar>=60)this.sonarVerified=true;}
  }
  if(this.phone.tracking&&validPose(v.pose)&&finite(v.poseAge,0,POSE_TTL)){
   const nt=t-v.poseAge,p={x:v.pose.x,z:v.pose.z,yaw:v.pose.yaw};
   // Local arrival-based time is only for freshness; elapsed physical sample
   // time is from the phone's monotonic clock, not Wi-Fi delivery timing.
   const anchored=this.phone.anchoredPoseSupported;
   const sampleTime=anchored&&finite(v.poseCaptureMs,0,Number.MAX_SAFE_INTEGER)?v.poseCaptureMs:anchored?null:nt;
   const previous=this.speedHistory.at(-1);
   if(sampleTime===null||(previous&&sampleTime<previous.t)){
    this.pose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;this.clearSpeed();
    if(this.armed&&!this.bench&&(!this.rcManual||this.mode==='recording'))this.teachingStop('Camera sample timing invalid — stopped.');
   }else{
   if(!previous||sampleTime>=previous.t+30){
    if(previous){
     const delta=dist(previous,p),dt=(sampleTime-previous.t)/1000;
     if(delta>Math.max(.35,dt*1.2)){if(this.persistentRequested){this.invalidateMap(this.markerless?'Map pose jumped — restart tracking to find saved map.':'Home frame position jumped — restart tracking at the fixed marker. Saved routes kept.');return;}if(!this.rcManual||this.mode==='recording'){if(this.armed||!this.lastMotionStop)this.captureMotionStop('position-jump',delta/dt,Math.abs(wrap(p.yaw-previous.yaw))/dt,delta,dt);this.stop('Position jumped — routes invalidated. Teach again.',true);}this.commissioned=false;this.depthAt=-Infinity;this.grid=new Grid(this.grid.radius);this.mapVersion++;this.routes={};this.routeVersions=[];this.selectedVersion=null;this.mapDraft=null;this.pausedRecord=null;this.location='unknown';this.store?.invalidate(this.session);this.clearSpeed();}
     else this.rawPoseSpeed=delta/dt;
    }
    this.speedHistory.push({...p,t:sampleTime});
    this.speedHistory=this.speedHistory.filter(q=>sampleTime-q.t<=SPEED_WINDOW_MAX);
    const base=this.speedHistory.find(q=>sampleTime-q.t>=SPEED_WINDOW_MIN);
    this.poseSpeed=base?dist(p,base)/((sampleTime-base.t)/1000):this.rawPoseSpeed;
    this.angularSpeed=base?Math.abs(wrap(p.yaw-base.yaw))/((sampleTime-base.t)/1000):previous&&sampleTime>previous.t?Math.abs(wrap(p.yaw-previous.yaw))/((sampleTime-previous.t)/1000):0;
    // A single short camera estimate is noisy. Immediately zero output on any
    // above-limit sample; latch only if a longer measured window confirms it.
    if(this.rawPoseSpeed>FLOOR_MAX_SPEED||this.poseSpeed>FLOOR_MAX_SPEED){
     this.speedHoldUntil=t+SPEED_HOLD_MS;
     if(this.armed&&!this.bench&&!this.rcManual){
      if(base&&this.poseSpeed>FLOOR_MAX_SPEED&&(motion(this.cmd)||motion(this.manualDemand)||this.run||this.mode==='floor-check')){
       this.captureMotionStop('overspeed',this.poseSpeed,this.angularSpeed,base?dist(p,base):null,base?(sampleTime-base.t)/1000:null);
       this.stop('Measured speed exceeded 0.65 m/s — stopped. Inspect before restarting.',true);
      }else if(motion(this.cmd)){
       this.cmd={...ZERO};this.manualAdjustAt=t;this.speedGovernor='Speed governor: slowing to a safe speed.';this.transmit(true);
      }
     }
    }
   }
   this.pose=p;this.lastKnownPose={...p};this.poseAt=nt;
   }
  }else{this.pose=null;this.poseAt=-Infinity;this.depthAt=-Infinity;this.clearSpeed();if(this.armed&&!this.bench&&['recording','mission','blocked'].includes(this.mode))this.teachingStop('Tracking lost — stopped.');}
  // Explicit loss of the floor basis must invalidate depth immediately.
  if(['floor-recovering','floor-not-recognized','tracking-lost'].includes(this.phone.depthState))this.depthAt=-Infinity;
  if(this.phone.depthSupported&&!['floor-recovering','floor-not-recognized','tracking-lost'].includes(this.phone.depthState)&&(!this.persistentRequested||[HOME_FRAME,LOCAL_FRAME].includes(this.persistentFrame)&&!this.mapInvalidated)&&Number.isSafeInteger(v.depthId)&&v.depthId>this.lastDepth&&finite(v.depthAge,0,DEPTH_TTL)&&Array.isArray(v.points)&&v.points.length>=20&&v.points.length<=3000&&this.pose){
   if(v.depthState==='ready'&&Math.abs(v.poseAge-v.depthAge)<=200)this.floorView.observe(v.points,this.pose,v.depthId,t-v.depthAge);
   this.lastDepth=v.depthId;this.depthAt=t-v.depthAge;this.grid.evidence(v.points,t-v.depthAge);this.mapVersion++;
  }
  this.journal.observe(v,t);
  if(this.journal.current&&this.rcManual&&(!this.mapReady||!this.tracking)){
   this.cmd={...ZERO};this.manualDemand={...ZERO};this.holdUntil=0;this.transmit(true);
  }
  this.locationFinder.observe(v,t);
  this.visualMap.observe(v,t);
  this.spatialModel.observe(v,t);this.roomScene.observe(this,v,t);
  if(!this.persistentFrame&&this.markerless)this.restoreRecognizedLocation();
  if(this.persistentRequested)this.fusion.observe(v,t,this.tracking&&this.mapReady?this.pose:null,this.wheelCalibration.summary(this.phone.rpm).metersPerReportedRevolution);
  this.homeNav.observe(v,t);
  if(this.layer&&this.book.active&&this.persistentFrame===LOCAL_FRAME){
   this.layer.observe(this,v,t);
   this.atlas?.observe(this,v,t);
  }
  if(this.phone.bumper){if(!this.locked||motion(this.cmd))this.stop('Bumper triggered — inspect robot and clear locally.',true);}
  if(this.armed&&(!this.phone.usb||!this.phone.enabled||!this.phone.board))this.stop(this.phone.stopReason||'Phone disabled or USB lost — stopped.',true);
  if(this.armed&&!this.bench&&!(this.rcManual?this.rcHealthy():this.floorHealthy()))this.stop(this.batteryProblem()||'Hardware or connection interlock — stopped.',true,!this.rcManual&&this.hardware()&&!this.batteryProblem()&&(this.phone.sonar===null||t-this.sonarAt>SONAR_TTL));
  if(this.armed&&this.rcManual){const problem=this.phone.directHold&&motion(this.manualDemand)?'Front sonar or phone sensor hold — release arrows and retry when clear.':this.rcFrontProblem(this.manualDemand.l,this.manualDemand.r);if(problem)this.holdRCFront(problem);else if(!this.rcFrontBlocked&&!motion(this.manualDemand)&&this.status.startsWith('Front sonar ')&&this.phone.sonar>this.rcFrontStop)this.status='Direct RC ready — forward stop at '+this.rcFrontStop+' cm.';}
  if(this.armed&&!this.bench&&!this.rcManual&&['idle','recording'].includes(this.mode)&&motion(this.manualDemand)&&this.phone.sonar<CLEAR){this.stop('Obstacle close — stopped.',true,true);return;}
  if(this.armed&&!this.bench&&!this.rcManual&&['idle','recording','mission'].includes(this.mode)&&motion(this.cmd)){
   if(this.phone.sonar<CLEAR){if(this.mode==='mission'){this.cmd={...ZERO};this.transmit(true);}else this.stop('Obstacle close — stopped.',true,true);}
   else{
    const power=Math.max(Math.abs(this.cmd.l),Math.abs(this.cmd.r));
    const limit=t<this.speedHoldUntil?0:sonarPower(this.phone.sonar,this.poseSpeed);
    if(limit<power){if(limit===0)this.speedGovernor=t<this.speedHoldUntil?'Speed governor: slowing to a safe speed.':'Obstacle too close for useful drive power — waiting for clearance.';const scale=limit/power;this.cmd={l:this.cmd.l*scale,r:this.cmd.r*scale};this.manualAdjustAt=t;this.transmit(true);}
   }
  }
  this.maybeResumeRecord();
  if(this.mode==='recording'&&!this.teachingHealthy()){this.teachingStop('Route recording paused — live tracking or sonar lost.');return;}
  if(this.mode==='recording'&&this.pose&&t-this.poseAt<POSE_TTL){
   const p=this.pose,r=this.record,last=r.points.at(-1);
   if(!last||dist(p,last)>=.11||Math.abs(wrap(p.yaw-last.yaw))>=.27){if(r.points.length>=1000){this.stop('Route too long. Shorten and teach again.',true);return;}r.points.push({...p});this.checkpointDraft();}
   if(!this.markerless)this.grid.markTraversed(p,t);this.mapVersion++;
  }
  if(this.persistentRequested&&this.mapReady&&this.tracking){
   if(!this.markerless&&this.armed&&this.rcManual&&!this.bench&&this.mode==='idle'&&motion(this.cmd)&&this.rcHealthy()&&this.phone.sonar!==null&&t-this.sonarAt<=SONAR_TTL&&this.poseSpeed>.025){
    this.grid.markTraversed(this.pose,t);this.mapVersion++;
   }
   this.wheelCalibration.observe(this.pose,v.poseCaptureMs,this.phone.rpm,v.rpmCaptureMs,this.cmd,this.armed&&!this.bench&&['idle','recording'].includes(this.mode)&&this.rcHealthy());
  }else this.wheelCalibration.reset();
  if(!this.checkpointLocalMap()&&this.armed){this.stop('Home map storage unavailable — stopped.',true);return;}
  if(!old?.usb&&this.phone.usb&&!this.persistentFrame)this.status=this.phone.autoReconnectSupported?'Hardware detected — preparing automatically.':'Hardware detected — complete the safety check.';
 }
 captureMotionStop(reason,speed,angular,delta,seconds){
  // No images or private location are saved. Preserve the measured event
  // after the robot has stopped so we can diagnose instead of guessing.
  this.lastMotionStop={reason,speed,angular,delta,seconds,rawSpeed:this.rawPoseSpeed,cmd:{...this.cmd},demand:{...this.manualDemand},rpm:this.phone?.rpm??null,sonar:this.phone?.sonar??null,anchored:this.phone?.anchoredPoseSupported===true};
 }
 clearSpeed(){this.poseSpeed=0;this.rawPoseSpeed=0;this.angularSpeed=0;this.speedHistory=[];this.speedHoldUntil=-Infinity;this.speedGovernor='';}
 drivePower(want,prev,same,t){
  if(this.rcManual)return this.rcPower(want,prev,same,t);
  if(t<this.speedHoldUntil||this.poseSpeed>=FLOOR_MAX_SPEED){this.speedGovernor='Speed governor: slowing to a safe speed.';return 0;}
  const cap=sonarPower(this.phone.sonar,this.poseSpeed);
  if(cap===0){this.speedGovernor='Obstacle too close for useful drive power — waiting for clearance.';return 0;}
  this.speedGovernor='';
  return Math.min(cap,governedPower(want,prev,this.poseSpeed,t-this.manualAdjustAt,same));
 }
 rcPower(want,prev,same,t){
  // The RTR-520 unit under test needs 80% command to overcome its deadband.
  // Encoder readings are diagnostics, not a reason to cap RC at 30%.
  // Direct RC uses a bounded motor request, not camera-derived ground speed.
  const cap=Math.min(want,RC_LIMIT);
  this.speedGovernor='';
  if(!same||prev===0)return Math.min(cap,RC_START);
  return Math.min(cap,t-this.manualAdjustAt>=RC_ADJUST_MS?Math.round((prev+RC_STEP)*1000)/1000:prev);
 }
 get connected(){return !!this.phone&&this.now()-this.lastRx<=LINK_TTL;}
 get tracking(){return this.connected&&!!this.pose&&this.now()-this.poseAt<=POSE_TTL;}
 get depthFresh(){return this.tracking&&this.phone?.depthSupported&&this.now()-this.depthAt<=DEPTH_TTL;}
 hardware(){return this.connected&&this.phone.usb&&this.phone.board==='RTR_520'&&this.phone.enabled&&!this.phone.bumper;}
 batteryProblem(){const f=this.phone;const a=this.now()-this.batteryAt;
  if(!f||f.voltage===null||!Number.isFinite(a)||a>=BATTERY_TTL)return 'Battery reading stale or missing — stopped. Waiting for fresh USB voltage.';
  if(f.voltage<=f.low+.15)return 'Robot battery low ('+f.voltage.toFixed(2)+' V; cutoff '+(f.low+.15).toFixed(2)+' V) — stopped. Charge robot.';
  return null;
 }
 rcHealthy(){const f=this.phone;return this.hardware()&&f.directManualSupported&&f.rcPower80Supported&&f.parts.includes('v')&&f.parts.includes('b')&&!this.batteryProblem()&&(f.phoneBattery===null||f.phoneBattery>5);}
 rcFrontProblem(l,r){if(l+r<=0)return null;const f=this.phone;if(!f?.parts.includes('s')||f.sonar===null||this.now()-this.sonarAt>SONAR_TTL)return 'Front sonar unavailable — stopped.';return f.sonar<=this.rcFrontStop?'Front sonar '+Math.round(f.sonar)+' cm — forward blocked ('+this.rcFrontStop+' cm). Release, reverse or steer away when clear.':null;}
 teachingStop(reason){
  if(!(this.armed&&this.rcManual&&this.mode==='recording'&&this.record&&this.rcHealthy()&&!this.mapInvalidated)){this.stop(reason,true,true);return;}
  this.cmd={...ZERO};this.manualDemand={...ZERO};this.manualAdjustAt=-Infinity;this.holdUntil=0;this.rcFrontBlocked=true;
  this.pausedRecord={...this.record,autoContinue:true,pauseReason:reason};this.checkpointDraft(true);this.record=null;this.mode='idle';this.status=reason+' V'+this.pausedRecord.version+' kept; resumes at last verified pose without re-arming.';this.transmit(true);
 }
 holdRCFront(problem){this.cmd={...ZERO};this.manualDemand={...ZERO};this.manualAdjustAt=-Infinity;this.rcFrontBlocked=true;this.speedGovernor=problem;this.status=problem;this.transmit(true);}
 get sonarLive(){return this.connected&&!!this.phone?.usb&&this.phone.parts.includes('s')&&this.phone.sonar!==null&&this.now()-this.sonarAt<=SONAR_TTL&&new Set(this.sonarSamples.filter(q=>this.now()-q.at<=1500).map(q=>q.id)).size>=3;}
 floorHardwareHealthy(){const f=this.phone;return this.hardware()&&f.parts.includes('s')&&f.parts.includes('v')&&f.sonar!==null&&this.now()-this.sonarAt<=SONAR_TTL&&!this.batteryProblem()&&(f.phoneBattery===null||f.phoneBattery>5);}
 floorHealthy(){return this.floorHardwareHealthy()&&this.sonarVerified;}
 verifySonar(checks){check(this.sonarVerified||checks?.sonar===true&&this.sonarLive,'Waiting for live sonar samples and confirmed measured distance.');this.sonarVerified=true;}
 // Recording is supervised manual driving plus spatial capture, not autonomy.
 // A fresh real sonar sample is required, but its near/far commissioning ritual
 // remains a prerequisite for autonomous delivery rather than recording.
 teachingHealthy(){return this.mapReady&&this.tracking&&(this.rcManual?this.rcHealthy()&&this.phone.parts.includes('s')&&this.phone.sonar!==null&&this.now()-this.sonarAt<=SONAR_TTL:this.floorHealthy());}
 finishManual(id){this.own(id);check(this.armed&&!this.bench&&this.mode==='idle'&&!motion(this.cmd)&&!motion(this.manualDemand),'Release all directions and finish recording first.');this.stop('Drive mode ended — robot disarmed.',false);}
 arm(id,mode,checks){
  this.own(id);check(this.mode==='idle'&&!this.armed&&!this.locked&&!this.mapDraft&&this.hardware(),'Stop, clear and connect the RTR-520 first.');
  check(checks?.physical===true,'Keep an operator at the physical power switch.');
  if(mode==='bench'){check(!this.batteryProblem(),this.batteryProblem());check(checks.lifted===true,'All wheels must be securely lifted.');this.bench=true;this.benchUntil=this.now()+30000;this.cap=.80;}
  else{check(mode==='floor','Invalid mode.');check(['direction','stop','loss','sonar','clear'].every(k=>checks[k]===true),'Complete physical stop and sonar checks.');check(this.floorHardwareHealthy()&&this.tracking&&this.phone.sonar>=CLEAR,'Live tracking, sonar, sufficient battery and clear path required.');this.verifySonar(checks);this.bench=false;this.cap=LIMIT;}
  this.armed=true;this.status=this.bench?'Lifted-wheel test ready · 30 seconds.':'Supervised floor driving enabled.';this.tone++;
 }
 // An explicit start is the only path that can reclaim and clear a stop.
 // A latched bumper, stale telemetry, or another controller never becomes an arm.
 startDrive(id,checks,mode='floor'){
  this.expireOwner();check(!this.owner||this.owner===id,'Another controller is active. Release it first.');
  check(!this.armed&&this.mode==='idle'&&!this.mapDraft,'Stop the current motion or save/discard the map plan first.');
  check(this.connected&&this.phone?.usb&&this.phone.board==='RTR_520','Connect the Android phone and RTR-520 USB first.');
  check(!this.phone.bumper,'Bumper event: inspect the robot and tap Enable control on the robot phone.');
  check(this.phone.enabled,this.phone.autoReconnectSupported?(this.phone.localStop?'Phone STOP is latched. Inspect locally and tap Connect / reset local stop.':'Waiting for the robot phone to prepare automatically.'): 'On the robot phone tap Enable control after inspecting the robot.');
  check(!this.batteryProblem(),this.batteryProblem());
  check(checks?.physical===true,'Confirm the physical power-stop operator.');
  check(mode==='floor'||mode==='bench'||mode==='floor-check'||mode==='rc','Invalid drive mode.');
  if(mode==='rc'){
   const cutoff=checks?.frontStop??RC_FRONT_STOP;
   check([45,60,75,100,125].includes(cutoff),'Select a supported front clearance.');
   check(cutoff>=RC_FRONT_STOP||checks?.shorterBrakingVerified===true,'Verify actual stopping distance before selecting a shorter clearance.');
   check(checks?.physical===true&&checks?.clearArea===true&&checks?.direction===true&&checks?.stop===true&&checks?.loss===true,'Confirm supervised RC conditions and previously verified stop checks.');
   check(this.rcHealthy(),'Direct RC requires RC13 Android, fresh battery, bumper feature and USB.');
   this.claim(id);if(this.locked)this.reset(id);
   if(this.book){
    check(this.markerless&&this.persistentRequested,'Enable persistent mapping on the phone.');
    if(!this.mapReady)this.startRoom(id,!!this.book.mapper);
    check(!this.atlas?.error,'Scan storage unavailable. Check the Mac disk.');
    check(this.tracking&&this.mapReady&&!this.layer.error&&!this.layer.limit,'Room scan unavailable. Check tracking and local storage.');
   }
   this.rcManual=true;this.armed=true;this.bench=false;this.cap=RC_LIMIT;this.rcFrontStop=cutoff;this.journal.begin();
   this.status='Direct RC ready — forward stop at '+this.rcFrontStop+' cm.';this.tone++;this.maybeResumeRecord();this.transmit(true);return;
  }
  if(mode==='bench')check(checks.lifted===true,'Securely raise all wheels before bench test.');
  else{
   if(this.commissioned&&mode==='floor')checks={...checks,direction:true,stop:true,loss:true,sonar:true,clear:checks.clearArea===true};
   check(['direction','stop','loss','sonar','clearArea'].every(k=>checks[k]===true),'Complete the one-time physical checks first.');
   check(this.tracking&&this.floorHardwareHealthy(),'Live tracking, sonar and sufficient battery required.');
   check(this.sonarVerified||this.sonarLive,'Waiting for fresh sonar samples.');
   check(this.phone.sonar>=(mode==='floor-check'?100:CLEAR),mode==='floor-check'?'Need at least 1 m clear in front for the short braking test.':'Clear the path in front of the robot.');
   if(mode==='floor')check(checks.clear===true,'Verify actual floor braking before normal driving.');
   this.verifySonar(checks);
  }
  this.claim(id);if(this.locked)this.reset(id); 
  if(mode==='floor-check'){
   check(this.poseSpeed<FLOOR_SLOW&&this.now()>=this.speedHoldUntil,'Wait until the robot is stationary before braking test.');
   // One deliberate 250-ms forward pulse using the ordinary phone floor watchdog.
   // No hold-repeat, route recording, or autonomous state is allowed in this mode.
   this.armed=true;this.bench=false;this.mode='floor-check';this.cap=LIMIT;this.floorCheckUntil=this.now()+250;
   this.cmd={l:LIMIT,r:LIMIT};this.holdUntil=this.floorCheckUntil;this.status='Short supervised floor test — observe physical stopping.';this.transmit(true);
  }else {this.arm(id,mode,checks);if(mode==='floor'){this.commissioned=true;this.maybeResumeRecord();}}
 }
 setGeometry(id,radius){this.own(id);check(!this.armed&&this.mode==='idle'&&!Object.keys(this.routes).length,'Set robot footprint before teaching.');check(finite(radius,.22,.65),'Enter the measured enclosing radius between 22 and 65 cm.');this.grid.radius=radius;}
 manual(id,l,r,seq){this.own(id);check(this.armed&&!this.locked&&this.hardware()&&['idle','recording'].includes(this.mode),this.phone?.bumper?'Bumper activated. Inspect before enabling.':this.locked?this.status:'Enable manual driving first.');check(Number.isSafeInteger(seq)&&seq>this.lastDriveSeq,'Old control event.');this.lastDriveSeq=seq;check(finite(l,-this.cap,this.cap)&&finite(r,-this.cap,this.cap),'Invalid command.');
  if(this.rcManual&&this.journal.current&&(l||r)&&(!this.mapReady||!this.tracking))throw Error('Mapping paused. Release direction and wait for tracking.');
  if(this.mode==='recording'&&!this.teachingHealthy()){this.teachingStop('Route recording paused — live tracking or sonar lost.');throw Error(this.status);}
  if(this.rcManual&&this.pausedRecord?.autoContinue&&!this.teachingHealthy())throw Error('Route held — wait for live tracking and sonar.');
  if(this.bench){const problem=this.batteryProblem();if(problem){this.stop(problem,true);throw Error(problem);}}
  if(!this.bench){check(this.rcManual?this.rcHealthy():this.floorHealthy()&&this.tracking&&this.phone.sonar>=CLEAR,'Path blocked or telemetry unavailable.');if(this.rcManual){const problem=this.rcFrontProblem(l,r);if(problem){this.holdRCFront(problem);throw Error(problem);}if(l+r>0&&this.rcFrontBlocked)throw Error('Forward stopped — release the arrows, then press again when clear.');if(l+r<=0)this.rcFrontBlocked=false;}}
  if(this.bench||!l&&!r){this.cmd={l,r};this.manualDemand={...ZERO};this.manualAdjustAt=-Infinity;}
  else {
   const t=this.now(),want=Math.max(Math.abs(l),Math.abs(r)),prev=Math.max(Math.abs(this.cmd.l),Math.abs(this.cmd.r));
   const same=motion(this.manualDemand)&&t<=this.holdUntil&&Math.sign(l)===Math.sign(this.manualDemand.l)&&Math.sign(r)===Math.sign(this.manualDemand.r);
   const power=this.drivePower(want,prev,same,t);
   if(!same||power!==prev)this.manualAdjustAt=t;
   this.manualDemand={l,r};this.cmd={l:(l/want)*power,r:(r/want)*power};if(this.rcManual&&this.status.startsWith('Front sonar '))this.status='Direct RC ready — forward stop at '+this.rcFrontStop+' cm.';
  }
  this.holdUntil=this.now()+300;this.transmit(true);
 }
 release(id,seq){this.own(id);if(Number.isSafeInteger(seq)&&seq>this.lastDriveSeq){this.lastDriveSeq=seq;this.rcFrontBlocked=false;if(this.mode==='floor-check'){this.stop('Floor check cancelled — stopped.',false);}else if(['mission','blocked','exploring','surveying','point-navigation'].includes(this.mode)){this.stop('Delivery or exploration stopped by controller.',true);}else if(['idle','recording'].includes(this.mode)){this.cmd={...ZERO};this.manualDemand={...ZERO};this.manualAdjustAt=-Infinity;this.speedGovernor='';this.transmit(true);}}}
 nextRouteVersion(){return Math.max(0,...this.routeVersions.map(v=>v.id))+1;}
 selectVersion(id,version){this.own(id);check(this.mapReady,'Confirm the home marker first.');check(this.mode==='idle'&&!this.bench&&!this.pausedRecord&&!this.mapDraft&&!motion(this.cmd)&&!motion(this.manualDemand),'Stop movement and finish or discard the recording first.');const v=this.routeVersions.find(v=>v.id===version);check(v,'Saved version not available in this tracking session.');if(this.selectedVersion===version)return;this.persistVersions(this.routeVersions,version,v.routes);this.selectedVersion=version;this.routes=v.routes;this.status='Viewing V'+version+' — select a delivery or practice run.';}
 // Store trusted observations even while driving, and flush the last known-good
 // map on a stop/reconnect. Alignment loss never writes unregistered coordinates.
 checkpointLocalMap(force=false){
  if(this.persistentFrame!==LOCAL_FRAME||!this.mapConfirmed||this.mapInvalidated||!this.store?.savePersistent||this.mapVersion===this.checkpointRevision)return true;
  const now=this.now();
  if(!force&&now-this.checkpointAt<1000)return true;
  try{
   this.store.savePersistent(LOCAL_FRAME,this.session,this.routes,this.mergedHomeGrid(),{versions:this.routeVersions,selectedVersion:this.selectedVersion},this.wheelCalibration.samples);
   this.checkpointAt=now;this.checkpointRevision=this.mapVersion;return true;
  }catch(e){this.checkpointAt=now;this.status='Home map storage unavailable — previous checkpoint retained.';return false;}
 }
 persistVersions(versions,selectedVersion,routes){
  if(this.persistentRequested){check(this.mapReady,'Confirm the fixed home marker before saving.');this.store?.savePersistent?.(this.persistentFrame,this.session,routes,this.mergedHomeGrid(),{versions,selectedVersion},this.wheelCalibration.samples);this.checkpointAt=this.now();this.checkpointRevision=this.mapVersion;}
  else this.store?.save(this.session,routes,this.grid,{versions,selectedVersion});
 }
 begin(id,slot){this.own(id);check(!this.mapDraft,'Save or discard the map plan first.');check(!this.pausedRecord,'Resume or discard the paused route first.');check(this.armed&&!this.locked&&!this.bench&&this.mode==='idle'&&!motion(this.cmd)&&!motion(this.manualDemand)&&this.teachingHealthy()&&slots.includes(slot),'Start driving, release all directions, and wait for live tracking and sonar.');
  const version=!this.selectedVersion||this.routes[slot]?this.nextRouteVersion():this.selectedVersion;check(version<=MAX_VERSIONS,'Route library is full for this tracking session.');
  const other=slot==='kitchen'?'home':'kitchen',existing=version===this.selectedVersion?this.routes[other]:null;if(existing)check(dist(existing.points.at(-1),this.pose)<.45,'Start at the correct endpoint.');
  this.record={slot,version,points:[{...this.pose}],started:this.now(),session:this.session};if(!this.markerless)this.grid.markTraversed(this.pose,this.now());this.mode='recording';this.status='Recording V'+version+' spatial waypoints. Drive manually.';this.checkpointDraft(true);}
 checkpointDraft(force=false){const draft=this.record||this.pausedRecord;if(!draft||!this.persistentRequested||![HOME_FRAME,LOCAL_FRAME].includes(this.persistentFrame)||!this.mapConfirmed||this.mapInvalidated||!this.store?.saveDraft)return;if(!force&&this.now()-this.draftCheckpointAt<1000)return;try{this.store.saveDraft(draft,this.persistentFrame);this.draftCheckpointAt=this.now();}catch{this.status+=' Draft backup failed — inspect Mac storage before restarting.';}}
 get resumeAtEndpoint(){const draft=this.pausedRecord,last=draft?.points.at(-1);return !!(this.mapReady&&this.tracking&&draft?.session===this.session&&last&&dist(last,this.pose)<=.18&&Math.abs(wrap(last.yaw-this.pose.yaw))<=.35);}
 get recordStationary(){const first=this.speedHistory[0],last=this.speedHistory.at(-1);return !motion(this.cmd)&&!motion(this.manualDemand)&&!!first&&!!last&&last.t-first.t>=SPEED_WINDOW_MIN&&this.rawPoseSpeed<.05&&this.poseSpeed<.05&&this.angularSpeed<.2;}
 get pausedSaveReady(){return this.mode==='idle'&&this.mapReady&&this.tracking&&this.pausedRecord?.session===this.session&&this.recordStationary&&validateRoute(this.pausedRecord.points);}
 restoreRecord(){const draft=this.pausedRecord;this.record={slot:draft.slot,version:draft.version,points:draft.points,started:this.now(),session:draft.session};this.pausedRecord=null;this.mode='recording';this.status='Recording V'+draft.version+' continues — drive manually.';}
 maybeResumeRecord(){
  if(this.pausedRecord?.autoContinue&&this.owner&&this.armed&&!this.locked&&!this.bench&&this.mode==='idle'&&this.recordStationary&&this.teachingHealthy()&&this.resumeAtEndpoint)this.restoreRecord();
 }
 resumeRecord(id){this.own(id);const draft=this.pausedRecord;check(this.armed&&!this.locked&&!this.bench&&this.mode==='idle'&&!motion(this.cmd)&&!motion(this.manualDemand)&&this.teachingHealthy()&&draft?.session===this.session,'Start driving at the paused route point first.');check(this.resumeAtEndpoint,'Return to the paused position and heading first.');this.restoreRecord();}
 discardRecord(id){this.own(id);check(this.mode==='idle'&&!motion(this.cmd),'Stop movement before discarding the draft.');if(this.persistentRequested)this.store?.clearDraft?.(false,this.persistentFrame);this.pausedRecord=null;this.status='Paused route discarded.';}
 save(id){this.own(id);const active=this.mode==='recording'&&this.record&&this.teachingHealthy(),paused=this.pausedSaveReady;check(active||paused,'Wait for valid tracking and stop before saving the verified part of the route.');this.cmd={...ZERO};this.manualDemand={...ZERO};this.manualAdjustAt=-Infinity;this.transmit(true);let {slot,version,points}=active?this.record:this.pausedRecord;
  // Paused saves end exactly at the last verified point; never append an
  // untracked segment or infer a shortcut through an obstruction.
  points=active?[...points,{...this.pose}]:[...points];check(validateRoute(points),'Move at least 60 cm with valid tracking before saving.');
  this.saveVersion(version,slot,points);if(this.persistentRequested)this.store?.clearDraft?.(true,this.persistentFrame);this.record=null;this.pausedRecord=null;this.mode='idle';this.location=active?slot:'unknown';this.status='V'+version+' verified route saved. Return to its recorded start to test.';this.tone++;if(paused&&!active)this.stop(this.status,false);}
 saveVersion(version,slot,points){
  const previous=this.routeVersions.find(v=>v.id===version),routes={...previous?.routes,[slot]:{points,session:this.session}};
  check(!previous?.routes?.[slot],'Existing route is immutable; create a new version.');
  const updated={id:version,routes,practice:previous?.practice||{}},versions=[...this.routeVersions.filter(v=>v.id!==version),updated].sort((a,b)=>a.id-b.id);
  this.persistVersions(versions,version,routes);this.routeVersions=versions;this.selectedVersion=version;this.routes=routes;
 }
 // Map planning can never arm or move the robot. Every segment is generated by
 // the same footprint-aware known-free planner used by delivery.
 planOnMap(id,slot,targets){
  this.own(id);check(this.mapReady,'Confirm the home marker first.');check(!this.armed&&this.mode==='idle'&&!this.pausedRecord&&!motion(this.cmd)&&!motion(this.manualDemand)&&this.tracking&&this.depthFresh,'Stop manual driving and wait for a live depth map.');
  check(slots.includes(slot)&&Array.isArray(targets)&&targets.length>=1&&targets.length<=12&&targets.every(p=>finite(p?.x)&&finite(p?.z)),'Choose a valid map destination.');
  const version=!this.selectedVersion||this.routes[slot]?this.nextRouteVersion():this.selectedVersion;check(version<=MAX_VERSIONS,'Route library is full for this tracking session.');
  const other=slot==='kitchen'?'home':'kitchen',existing=version===this.selectedVersion?this.routes[other]:null;if(existing)check(dist(existing.points.at(-1),this.pose)<.45,'Start at the correct endpoint.');
  const origin={...this.pose},points=[origin];let from=origin;
  for(const target of targets){const path=this.grid.path(from,target);check(path?.length,'No known-clear path to this point. Explore more of the area first.');
   for(const cell of path){if(dist(points.at(-1),cell)<.04)continue;check(this.grid.visible(points.at(-1),cell),'Map path became blocked.');points.push({...cell,yaw:0});check(points.length<=1000,'Map route is too long.');}
   from=points.at(-1);
  }
  for(let i=1;i<points.length;i++){const prev=points[i-1],p=points[i];p.yaw=Math.atan2(p.z-prev.z,p.x-prev.x);}
  this.mapDraft={session:this.session,slot,version,origin,targets:targets.map(p=>({x:p.x,z:p.z})),points};this.status='Map preview V'+version+' — no movement. Save when the route is correct.';
 }
 saveMapRoute(id){this.own(id);check(this.mapReady,'Confirm the home marker first.');const d=this.mapDraft;check(d&&d.session===this.session&&!this.armed&&this.mode==='idle'&&this.depthFresh&&this.tracking,'Plan a route with a live depth map first.');check(dist(d.origin,this.pose)<=.12&&Math.abs(wrap(d.origin.yaw-this.pose.yaw))<=.25,'Robot moved from the plan start. Plan again.');
  check(validateRoute(d.points),'Choose a route of at least 60 cm.');check(d.points.slice(1).every((p,i)=>this.grid.visible(d.points[i],p)),'The map changed or path is blocked. Plan again.');this.saveVersion(d.version,d.slot,d.points);this.mapDraft=null;this.location='unknown';this.status='Map route V'+d.version+' saved. Prepare and practice from the recorded start.';
 }
 discardMapRoute(id){this.own(id);check(this.mode==='idle','Stop before discarding a plan.');this.mapDraft=null;this.status='Map plan discarded.';}
 dispatchMission(id,slot,checks,version,practice=false){
  this.own(id);check(this.mapReady,'Confirm the fixed home marker first.');
  check(version===undefined||version===this.selectedVersion,'Select the intended saved version first.');
  check(!this.rcManual,'Prepare autonomous delivery before starting a run.');
  check(!this.locked,'Inspect the robot and explicitly Start driving after a safety stop.');
  check(checks?.physical===true&&checks?.clearArea===true,'Confirm the adult operator and clear floor.');
  check(this.floorHealthy()&&this.tracking&&this.depthFresh,'Live sonar, tracking and depth are required.');
  check(!this.mapDraft,'Save or discard the map plan first.');
  check(!this.pausedRecord,'Resume or discard paused recording first.');
  const route=this.routes[slot];check(route?.session===this.session&&validateRoute(route.points),'Teach this direction first.');
  check(dist(route.points[0],this.pose)<=.35&&Math.abs(wrap(route.points[0].yaw-this.pose.yaw))<=.55,'Place robot at the recorded start and heading.');
  if(!this.armed){check(this.commissioned,'Confirm first-time hardware setup first.');this.startDrive(id,checks,'floor');}
  try{this.mission(id,slot,practice===true);}catch(e){if(this.armed&&this.mode==='idle')this.stop('Delivery did not start — stopped.',false);throw e;}
 }
 get exploreReady(){return !!(this.persistentRequested&&this.mapReady&&this.tracking&&this.depthFresh&&this.floorHardwareHealthy()&&this.phone?.exploreSupported&&this.phone?.rpmFresh&&this.phone?.rpm&&this.phone.sonar>=EXPLORE_SONAR&&this.recordStationary&&this.phone.rpm.every(n=>Math.abs(n)<3)&&!this.pausedRecord&&!this.mapDraft);}
 startExplore(id,checks){
  this.own(id);check(this.mode==='idle'&&!this.armed&&this.exploreReady,'Stop at a confirmed Home map with fresh depth, 1 m sonar clearance, and live wheel encoders.');
  check(checks?.explore===true&&['physical','direction','stop','loss','sonar','clearArea','clear'].every(k=>checks[k]===true),'Confirm actual braking, physical stop, and a level enclosed clear area. Stay beside the robot.');
  // Require measured or previously traversed fresh floor. Never pre-fill a corridor.
  check(freshFootprint(this.grid,this.pose,this.now()),'Starting footprint not confirmed by live map. Explore manually first.');
  this.startDrive(id,checks,'floor');
  const t=this.now(),p={...this.pose};
  this.exploration={origin:p,last:p,started:t,lastProgress:t,progressPose:p,meters:0,target:null,visited:new Set([visitKey(p)]),steps:0,initialCells:this.grid.cells.size};
  this.mode='exploring';this.status='Explore & Map — checking observed floor';this.transmit(true);
 }
 finishExplore(id){this.own(id);check(this.mode==='exploring','No active exploration.');this.stop('Exploration stopped — partial map saved.',false);}
 exploreTick(t){
  const e=this.exploration,p=this.pose;
  if(!e||!p||!this.mapReady||!this.depthFresh||!this.floorHealthy()||!this.phone.exploreSupported||!this.phone.rpmFresh||!this.phone.rpm||this.phone.sonar<EXPLORE_SONAR){this.stop('Exploration stopped — live clearance or sensor lost.',true);return;}
  if(this.poseSpeed>.32||this.rawPoseSpeed>.42||this.angularSpeed>.65||this.wheelCalibration.summary(this.phone.rpm).estimatedSpeed>.35){this.stop('Exploration speed exceeded limit — stopped.',true);return;}
  e.meters+=dist(e.last,p);e.last={...p};
  if(e.meters>=EXPLORE_METERS||dist(e.origin,p)>EXPLORE_RADIUS||t-e.started>=EXPLORE_MS||e.steps>=12){this.stop('Exploration limit reached — partial map saved.',false);return;}
  if(!freshFootprint(this.grid,p,t)){this.stop('Exploration stopped — footprint not freshly verified.',true);return;}
  if(e.target&&dist(p,e.target)<.14){e.visited.add(visitKey(e.target));e.steps++;e.target=null;this.cmd={...ZERO};this.manualAdjustAt=t;this.transmit(true);try{this.persistVersions(this.routeVersions,this.selectedVersion,this.routes);}catch{this.stop('Exploration map could not be saved — stopped.',true);}return;}
  if(!e.target){
   // Pick the next nearby frontier in measured, footprint-clear floor only.
   e.target=chooseExploreTarget(this.grid,p,e.origin,e.visited,t);
   if(!e.target){this.stop('No further verified floor — partial map saved. Move manually to reveal more.',false);return;}
   e.lastProgress=t;e.progressPose={...p};
  }
  if(!freshSegment(this.grid,p,e.target,t)){this.stop('Exploration stopped — no fresh clear path to next point.',true);return;}
  if(dist(p,e.progressPose)>.045||Math.abs(wrap(p.yaw-e.progressPose.yaw))>.12){e.progressPose={...p};e.lastProgress=t;}
  if(t-e.lastProgress>3200){this.stop('Exploration stopped — no measured progress.',true);return;}
  this.planned=[p,e.target];
  const angle=wrap(Math.atan2(e.target.z-p.z,e.target.x-p.x)-p.yaw);
  // Step, turn only in a verified enclosing disk; no blind reverse.
  const turning=Math.abs(angle)>.18, desired=turning?(angle>0?{l:1,r:-1}:{l:-1,r:1}):{l:1,r:1};
  const prev=Math.max(Math.abs(this.cmd.l),Math.abs(this.cmd.r));
  const same=motion(this.cmd)&&Math.sign(desired.l)===Math.sign(this.cmd.l)&&Math.sign(desired.r)===Math.sign(this.cmd.r);
  const cap=turning?.48:.65;
  const power=this.poseSpeed>=.18||this.angularSpeed>=.30?0:Math.min(cap,governedPower(cap,prev,this.poseSpeed,t-this.manualAdjustAt,same));
  if(!same||prev!==power)this.manualAdjustAt=t;
  this.cmd={l:desired.l*power,r:desired.r*power};
  this.status='Exploring safely · '+e.meters.toFixed(1)+' m · '+e.steps+' scans';
  this.transmit();
 }
 straightObstacle(g){for(const [key,value] of this.grid.cells){if(value.kind!=='obstacle')continue;const [i,j]=key.split(',').map(Number),dx=(i+.5)*CELL-g.a.x,dz=(j+.5)*CELL-g.a.z,along=dx*g.ux+dz*g.uz;if(along>=-this.grid.radius&&along<=g.len+this.grid.radius&&Math.abs(-dx*g.uz+dz*g.ux)<=this.grid.radius+CELL)return true;}return false;}
 straightReady(slot){const r=this.routes[slot],g=straightGeometry(r?.points);return !!(g&&r.session===this.session&&this.mapReady&&this.persistentRequested&&this.phone?.straightTestSupported&&this.tracking&&this.phone.rpmFresh&&this.phone.rpm&&this.phone.parts.some(p=>p==='wf'||p==='wb')&&this.phone.sonar>=100&&this.now()-this.sonarAt<=SONAR_TTL&&dist(this.pose,g.a)<=.12&&Math.abs(wrap(this.pose.yaw-g.yaw))<=.12);}
 startStraightTest(id,slot,checks){
  this.own(id);check(this.mode==='idle'&&!this.armed&&!this.mapDraft&&!this.pausedRecord&&this.straightReady(slot)&&this.recordStationary&&this.phone.rpm.every(n=>Math.abs(n)<3),'Stop at the beginning of a saved straight route (0.6–2 m); live pose, wheel RPM, and 1 m sonar clearance required.');
  check(checks?.straight===true&&['physical','direction','stop','loss','sonar','clearArea','clear'].every(k=>checks[k]===true),'Verify adult physical cutoff, braking, sensor response, and entire empty straight corridor including room beyond destination.');
  const g=straightGeometry(this.routes[slot].points);check(!this.straightObstacle(g),'Known obstacle in taught corridor. Remove it and verify with fresh depth.');this.startDrive(id,checks,'floor');const t=this.now();
  this.run={slot,version:this.selectedVersion,practice:true,straight:g,points:this.routes[slot].points,index:1,started:t,stallAt:t,stallPose:{...this.pose},lastAlong:0};this.mode='mission';this.location='unknown';this.status='Supervised straight-route test — stop-only, no detours.';this.transmit(true);
 }
 straightTick(t){
  const r=this.run,g=r.straight,p=this.pose,dx=p.x-g.a.x,dz=p.z-g.a.z,along=dx*g.ux+dz*g.uz,cross=Math.abs(-dx*g.uz+dz*g.ux);
  if(this.straightObstacle(g)||!this.phone?.straightTestSupported||!this.phone.rpmFresh||!this.phone.rpm||this.phone.sonar<100||cross>.12||Math.abs(wrap(p.yaw-g.yaw))>.15||along<-.12||along<r.lastAlong-.08||this.poseSpeed>.40||this.rawPoseSpeed>.45||this.angularSpeed>.4||t-r.started>20000){this.stop('Straight test stopped — clearance, tracking, encoder or speed limit.',true);return;}
  // Do not declare arrival until actual forward progress and measured position.
  if(along>g.len+.15){this.stop('Straight test passed endpoint — stopped.',true);return;}
  if(along>r.lastAlong+.035){r.lastAlong=along;r.stallAt=t;}
  if(t-r.stallAt>3500){this.stop('Straight test: no confirmed forward progress — stopped.',true);return;}
  // Actual encoder-derived speed is cross-checked when calibrated; never invent a pose from RPM.
  const wheel=this.wheelCalibration.summary(this.phone.rpm).estimatedSpeed;
  if(wheel!==null&&wheel>.42){this.stop('Straight test: encoder speed exceeded limit — stopped.',true);return;}
  if(this.phone.rpm[0]*this.phone.rpm[1]<-9){this.stop('Straight test: wheels disagree — stopped.',true);return;}
  if(this.phone.rpm.every(n=>Math.abs(n)>=3))r.motionSeen=true;
  if(along>=g.len-.15&&dist(p,g.b)<=.17&&along>=.45&&r.motionSeen){this.location=r.slot;this.stop('Destination reached within tracked tolerance. Verify actual arrival.',false);return;}
  const prev=this.cmd.l,cap=g.len-along<.35?.48:.65;
  const power=this.poseSpeed>=.25?0:Math.min(cap,governedPower(cap,prev,this.poseSpeed,t-this.manualAdjustAt,prev>0));
  if(power!==prev)this.manualAdjustAt=t;this.cmd={l:power,r:power};this.status='Supervised straight-route test · '+Math.round(Math.max(0,along)*100)+' / '+Math.round(g.len*100)+' cm';this.transmit();
 }
 mission(id,slot,practice=false){this.own(id);check(this.mapReady,'Confirm the fixed home marker first.');check(!this.pausedRecord,'Resume or discard paused recording first.');check(this.armed&&!this.bench&&!this.rcManual&&this.mode==='idle'&&!motion(this.cmd)&&this.floorHealthy()&&this.tracking&&this.depthFresh,'Floor driving, live depth, and tracking are required.');const route=this.routes[slot];check(route?.session===this.session&&validateRoute(route.points),'Teach this direction first.');check(dist(route.points[0],this.pose)<=.35&&Math.abs(wrap(route.points[0].yaw-this.pose.yaw))<=.55,'Place robot at the recorded starting point and heading.');
  this.run={slot,version:this.selectedVersion,practice,points:route.points,index:1,started:this.now(),planAt:-Infinity,stallAt:this.now(),stallPose:{...this.pose},blockedAt:null};this.mode='mission';this.location='unknown';this.status=(practice?'Practicing ':'Navigating ')+'V'+(this.selectedVersion??1)+' to '+(slot==='kitchen'?'kitchen':'living room')+'.';this.tone++;this.transmit(true);
 }
 stop(msg='Emergency stop. Inspect robot.',latch=true,autoContinue=false){const explored=this.exploration;this.exploration=null;const practice=this.run?.practice?this.run:null;if(msg==='Emergency stop. Inspect robot.'&&this.pausedRecord)this.pausedRecord.autoContinue=false;this.cmd={...ZERO};this.manualDemand={...ZERO};this.manualAdjustAt=-Infinity;this.armed=false;this.bench=false;this.rcManual=false;this.rcFrontBlocked=false;this.floorCheckUntil=0;if(this.record&&this.record.session===this.session&&this.record.points.length>0)this.pausedRecord={...this.record,autoContinue,pauseReason:msg};this.checkpointDraft(true);this.record=null;this.mapDraft=null;this.run=null;this.planned=[];this.mode='idle';this.stall=null;this.speedGovernor='';this.locked=latch||this.locked;this.status=msg;this.tone++;this.transmit(true);this.spatialModel.flush(this.now());this.roomScene.flush(this.now());if(this.layer){this.layer.flush(this.now());this.atlas?.flush(this.now());this.layer.cut=true;}this.journal.finish(!latch&&this.tracking&&this.mapReady&&this.recordStationary&&this.phone?.rpmFresh&&this.phone.rpm?.every(n=>Math.abs(n)<3));if(practice)this.recordPractice(practice,msg.startsWith('Destination reached'));this.homeNav.afterStop(msg);this.checkpointLocalMap(true);if(explored){this.lastExplore={meters:explored.meters,steps:explored.steps,reason:msg};if(this.mapReady&&this.tracking)try{this.persistVersions(this.routeVersions,this.selectedVersion,this.routes);}catch(e){this.status+=' Map save failed.';}}}
 recordPractice(run,arrived){const current=this.routeVersions.find(v=>v.id===run.version);if(!current)return;const old=current.practice?.[run.slot]||{attempts:0,arrivals:0};const practice={...current.practice,[run.slot]:{attempts:old.attempts+1,arrivals:old.arrivals+(arrived?1:0),last:arrived?'arrived':'stopped'}};const versions=this.routeVersions.map(v=>v.id===run.version?{...v,practice}:v);this.routeVersions=versions;try{this.persistVersions(versions,this.selectedVersion,this.routes);}catch{this.status+=' Practice result could not be saved.';}}
 reset(id){this.own(id);check(this.mode==='idle'&&!this.armed&&!this.phone?.bumper,'Inspect robot and clear at phone first.');this.locked=false;this.status='Stop cleared. Enable control when ready.';}
 aux(id,v){this.own(id);if(v.light!==undefined){check(finite(v.light,0,1),'Invalid light level.');this.light=v.light;this.autoLight=false;}if(typeof v.autoLight==="boolean"){this.autoLight=v.autoLight;this.darkSince=null;this.brightSince=null;}if(typeof v.rearLight==='boolean')this.rearLight=v.rearLight;if(typeof v.turnLights==='boolean')this.turnLights=v.turnLights;if(typeof v.sound==='boolean')this.sound=v.sound;if(typeof v.preview==='boolean')this.preview=v.preview;if(v.tone===true)this.tone++;this.transmit(true);}
 transmit(force=false){const now=this.now();if(!force&&now-this.lastTx<100)return;this.lastTx=now;let c=this.armed?this.cmd:ZERO;const moving=motion(c);if(this.wasTransmittedMoving&&!moving)this.brakeUntil=now+1000;this.wasTransmittedMoving=moving;this.send({type:'command',seq:++this.txSeq,l:c.l,r:c.r,mode:this.armed?(this.bench?'bench':this.rcManual?'direct':this.homeNav.active?'map-nav':this.mode==='exploring'?'explore':this.mode==='mission'||this.mode==='blocked'?(this.run?.straight?'straight-test':'auto'):'floor'):'disarmed',indicator:this.turnLights?(c.l>c.r+.1?1:c.r>c.l+.1?-1:0):0,front:this.light,back:now<this.brakeUntil?.8:this.rearLight?(moving?Math.max(.25,this.light*.4):.15):0,frontStop:this.rcFrontStop,preview:this.preview||this.tabletPreview===true,announcement:this.sound&&this.announcement&&now<this.announcement.until?this.announcement.slot:null,announcementSeq:this.announcementSeq,status:this.locked?'stop':(this.mode==='recording'||this.rcManual&&this.journal.current)?'record':this.mode==='mission'||this.mode==='exploring'||this.homeNav.active?'mission':this.mode==='blocked'?'blocked':this.armed?'ready':'idle',tone:this.sound?this.tone:0});}
 tick(){
  const t=this.now(),dt=t-this.lastTick;this.lastTick=t;this.expireOwner();
  if(this.armed&&(!this.hardware()||!this.owner||t-this.beat>LEASE||dt>400))this.stop('Safety timeout — stopped.',true);
  if(this.armed&&this.bench){const problem=this.batteryProblem();if(problem)this.stop(problem,true);}
  if(this.journal.current&&this.rcManual&&!this.tracking&&motion(this.cmd)){
   this.journal.observe({},t);
   this.stop('Mapping signal expired. Drive paused.',true);
  }
  if(this.armed&&this.bench&&t>this.benchUntil)this.stop('Lifted-wheel test ended.',false);
  if(this.armed&&!this.bench&&!(this.rcManual?this.rcHealthy():this.floorHealthy()&&this.tracking))this.stop(this.batteryProblem()||'Live hardware telemetry or required tracking lost — stopped.',true,!this.rcManual&&this.hardware()&&!this.batteryProblem()&&(!this.tracking||this.phone.sonar===null||t-this.sonarAt>SONAR_TTL));
  if(this.armed&&this.rcManual){const problem=this.phone.directHold&&motion(this.manualDemand)?'Front sonar or phone sensor hold — release arrows and retry when clear.':this.rcFrontProblem(this.manualDemand.l,this.manualDemand.r);if(problem)this.holdRCFront(problem);else if(!this.rcFrontBlocked&&!motion(this.manualDemand)&&this.status.startsWith('Front sonar ')&&this.phone.sonar>this.rcFrontStop)this.status='Direct RC ready — forward stop at '+this.rcFrontStop+' cm.';}
  if(this.armed&&this.mode==='floor-check'){if(!this.rcManual&&this.phone.sonar<CLEAR){this.stop('Obstacle close — stopped.',true,true);return;}if(t>=this.floorCheckUntil){this.stop('Floor pulse finished — verify the robot stopped safely.',false);return;}}
  if(this.armed&&!this.bench&&['idle','recording'].includes(this.mode)&&motion(this.manualDemand)&&(t>this.holdUntil||(!this.rcManual&&this.phone.sonar<CLEAR))){
   this.cmd={...ZERO};this.manualDemand={...ZERO};this.manualAdjustAt=-Infinity;if(this.rcManual)this.speedGovernor='Direction input expired — hold the arrow to continue.';if(!this.rcManual&&this.phone.sonar<CLEAR){this.stop('Obstacle close — stopped.',true,true);return;}
  }
  if(this.armed&&this.bench&&t>this.holdUntil)this.cmd={...ZERO};
  // Hardware encoder + AR motion cross-check: a held, substantial command with
  // two stationary encoders AND no corresponding body progress is not normal.
  if(this.armed&&!this.bench&&!this.rcManual&&['idle','recording','mission'].includes(this.mode)&&this.pose&&this.phone?.rpm&&Math.max(Math.abs(this.cmd.l),Math.abs(this.cmd.r))>=.55){
   const still=this.phone.rpm.every(r=>Math.abs(r)<3);
   if(!still||!this.stall||dist(this.pose,this.stall.pose)>.055||Math.abs(wrap(this.pose.yaw-this.stall.pose.yaw))>.12)this.stall={pose:{...this.pose},at:t};
   else if(t-this.stall.at>=1600){this.stop('Wheels not moving — check floor contact, obstruction or power.',true);return;}
  }else this.stall=null;
  this.maybeResumeRecord();
  if(this.mode==='recording'&&!this.teachingHealthy()){this.teachingStop('Route recording paused — live tracking or sonar lost.');return;}
  // A stationary wait does not consume a route point or end teaching.
  // Recording is bounded by the existing 1000-point limit, not elapsed time.
  if(this.homeNav.active&&this.armed){this.homeNav.tick(t);return;}
  if(this.exploration&&this.armed){this.exploreTick(t);return;}
  if(this.run&&this.armed){
   if(!this.mapReady){this.stop('Home map no longer verified — stopped.',true);return;}
   const r=this.run,p=this.pose,goal=r.points.at(-1);if(r.straight){this.straightTick(t);return;}if(!this.depthFresh){this.stop('New depth measurements unavailable — stopped.',true);return;}
   if(t-r.started>180000){this.stop('Mission timeout — stopped.',true);return;}
   if(dist(p,goal)<.24&&r.index>=r.points.length-2){this.location=r.slot;this.announcement={slot:r.slot,until:t+1500};this.announcementSeq++;this.stop('Destination reached within tracked tolerance. Verify actual arrival.',false);return;}
   // Stay still when sonar is close. Never turn or reverse blindly.
   if(this.phone.sonar<CLEAR){this.cmd={...ZERO};this.mode='blocked';r.blockedAt??=t;this.status='Obstacle close. Waiting for a clear, mapped alternative.';this.planned=[];if(t-r.blockedAt>12000)this.stop('Obstacle still too close — stopped.',true);this.transmit(true);return;}
   while(r.index<r.points.length-1&&dist(p,r.points[r.index])<.20)r.index++;
   if(t-r.planAt>=400){
    r.planAt=t;let planned=null,chosen=r.index;
    // Try the normal waypoint first. If it is blocked, look ahead for a reachable rejoin point.
    for(let i=r.index;i<Math.min(r.points.length,r.index+20);i+=(i===r.index?2:3)){
     if(i>r.index&&dist(r.points[r.index],r.points[i])>2.5)break;
     const path=this.grid.path(p,r.points[i]);if(path){planned=path;chosen=i;break;}
    }
    this.planned=planned||[];if(planned)r.rejoin=chosen;
   }
   const target=this.grid.lookahead(p,this.planned);
   if(!target||dist(target,p)<.10){this.cmd={...ZERO};this.mode='blocked';r.blockedAt??=t;this.status='No verified free path. Waiting, not guessing.';if(t-r.blockedAt>12000)this.stop('No safe mapped detour — stopped.',true);}
   else{
    const moved=dist(p,r.stallPose)>.12||Math.abs(wrap(p.yaw-r.stallPose.yaw))>.22;if(moved||this.mode==='blocked'){r.stallAt=t;r.stallPose={...p};}
    if(t-r.stallAt>3000){this.stop('No measured progress — stopped.',true);return;}
    this.mode='mission';r.blockedAt=null;
    // Autonomous delivery follows the same acceleration and approach envelope as manual driving.
    const desired=steering(p,target),want=Math.max(Math.abs(desired.l),Math.abs(desired.r)),prev=Math.max(Math.abs(this.cmd.l),Math.abs(this.cmd.r));
    const same=motion(this.cmd)&&Math.sign(desired.l)===Math.sign(this.cmd.l)&&Math.sign(desired.r)===Math.sign(this.cmd.r);
    const power=want?Math.min(this.drivePower(want,prev,same,t),dist(p,goal)<.55?.48:LIMIT):0;
    if(!same||power!==prev)this.manualAdjustAt=t;
    this.cmd=want?{l:desired.l*power/want,r:desired.r*power/want}:{...ZERO};
    if(r.rejoin>r.index&&dist(p,r.points[r.rejoin])<.22)r.index=r.rejoin;
    this.status=r.rejoin>r.index?'Navigating around obstacle; rejoining route.':'Following recorded spatial route.';
   }
  }
  this.transmit();
  if(this.persistentRequested&&this.persistentFrame!==LOCAL_FRAME&&this.mapReady&&this.tracking&&this.mode==='idle'&&!this.bench&&!motion(this.cmd)&&!motion(this.manualDemand)&&this.mapVersion!==this.checkpointRevision&&t-this.checkpointAt>=5000){
   try{this.persistVersions(this.routeVersions,this.selectedVersion,this.routes);}catch(e){this.checkpointAt=t;this.status='Home map could not be saved: '+String(e.message).slice(0,100);}
  }
 }
 state(includeMap=false){
  this.expireOwner();
  const resumeDistance=this.tracking&&this.pausedRecord?dist(this.pose,this.pausedRecord.points.at(-1)):null;const resumeHeading=resumeDistance!==null?Math.abs(wrap(this.pose.yaw-this.pausedRecord.points.at(-1).yaw)):null;
  const routes=Object.fromEntries(slots.map(k=>[k,this.routes[k]?{points:this.routes[k].points,meters:this.routes[k].points.slice(1).reduce((n,p,i)=>n+dist(p,this.routes[k].points[i]),0)}:null]));
  return {scan:this.book?{room:this.book.active,rooms:this.book.names,canAlign:this.localMapReady,atlas:this.atlas?.summary(),canStart:((!this.book.active||this.book.mapper)&&this.localMapReady)||!!(this.persistentFrame===LOCAL_FRAME&&this.mapReady&&this.tracking),stationary:this.recordStationary,...this.layer.summary()}:null,floorView:this.depthFresh?this.floorView.state(this.now()):null,scene:this.markerless?this.roomScene.state():null,journal:this.markerless?this.journal.state():null,spatial:this.spatialModel.state(),visualLocalization:this.visualMap.state(this.now()),fusion:this.fusion.state(),markerless:this.markerless,localHomeRecoveryReady:this.localHomeRecoveryReady,localMapAction:this.localMapAction,localTracking:!!(this.localInput&&this.now()-this.localInput.at<=POSE_TTL),locationFinder:this.locationFinder.state(this.now()),homeNavigation:this.homeNav.state(this.now()),exploreReady:this.exploreReady,exploration:this.exploration?{meters:this.exploration.meters,steps:this.exploration.steps}:null,lastExplore:this.lastExplore,routeStarts:Object.fromEntries(slots.map(k=>[k,this.tracking&&this.routes[k]?{meters:dist(this.pose,this.routes[k].points[0]),heading:Math.abs(wrap(this.pose.yaw-this.routes[k].points[0].yaw))}:null])),straightCandidates:Object.fromEntries(slots.map(k=>[k,{eligible:!!straightGeometry(this.routes[k]?.points),ready:this.straightReady(k)}])),persistentRequested:this.persistentRequested,mapReady:this.mapReady,persistentFrame:this.persistentFrame,mapConfirmed:this.mapConfirmed,mapInvalidated:this.mapInvalidated,restored:this.restored,liveCellCount:this.grid.cells.size,historicalCellCount:this.historyGrid?.cells.size??0,odometry:this.wheelCalibration.summary(this.connected?this.phone?.rpm:null),live:this.live,connected:this.connected,owner:this.owner,armed:this.armed,locked:this.locked,bench:this.bench,rcManual:this.rcManual,rcFrontStop:this.rcFrontStop,rcFrontBlocked:this.rcFrontBlocked,mode:this.mode,status:this.status,location:this.location,phone:this.connected?this.phone:null,sonar:this.connected&&this.now()-this.sonarAt<=SONAR_TTL?this.phone.sonar:null,voltage:this.connected&&this.now()-this.batteryAt<BATTERY_TTL?this.phone.voltage:null,batteryAge:this.connected&&Number.isFinite(this.batteryAt)?Math.round(this.now()-this.batteryAt):null,batteryCutoff:this.connected?this.phone.low+.15:null,batteryReady:this.connected&&!this.batteryProblem(),benchRemaining:this.bench?Math.max(0,Math.ceil((this.benchUntil-this.now())/1000)):0,sonarVerified:this.sonarVerified,sonarLive:this.sonarLive,selectedVersion:this.selectedVersion,mapDraft:this.mapDraft?{slot:this.mapDraft.slot,version:this.mapDraft.version,targets:this.mapDraft.targets,points:this.mapDraft.points}:null,versions:this.routeVersions.map(v=>({id:v.id,practice:v.practice||{},routes:Object.fromEntries(slots.map(k=>[k,v.routes[k]?{meters:v.routes[k].points.slice(1).reduce((n,p,i)=>n+dist(p,v.routes[k].points[i]),0)}:null]))})),teachingReady:!this.bench&&!this.locked&&this.armed&&this.teachingHealthy(),nearSeen:this.nearSeen,tracking:this.tracking,depthFresh:!!this.depthFresh,depthAge:Number.isFinite(this.depthAt)?Math.max(0,Math.round(this.now()-this.depthAt)):null,pose:this.tracking?this.pose:null,lastKnownPose:this.lastKnownPose,resumeDistance,resumeHeading,resumeReady:this.resumeAtEndpoint,pausedSaveReady:this.pausedSaveReady,poseSpeed:this.poseSpeed,rawPoseSpeed:this.rawPoseSpeed,angularSpeed:this.angularSpeed,lastMotionStop:this.lastMotionStop,speedGovernor:this.speedGovernor,cmd:this.cmd,routes,commissioned:this.commissioned,preview:this.preview,pausedRecord:this.pausedRecord?{slot:this.pausedRecord.slot,version:this.pausedRecord.version,points:this.pausedRecord.points,autoContinue:this.pausedRecord.autoContinue,pauseReason:this.pausedRecord.pauseReason}:null,record:this.record?{slot:this.record.slot,version:this.record.version,points:this.record.points}:null,mission:this.run?{slot:this.run.slot,version:this.run.version,practice:this.run.practice,index:this.run.index,total:this.run.points.length}:null,planned:this.planned,radius:this.grid.radius,cell:CELL,mapVersion:this.mapVersion,light:this.light,autoLight:this.autoLight,rearLight:this.rearLight,turnLights:this.turnLights,sound:this.sound,...(includeMap?{map:this.displayMap()}: {})};
 }
}
