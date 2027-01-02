import {validLap} from './drive-journal.mjs';
import {dist,wrap,finite,POSE_TTL,SONAR_TTL} from './navigation.mjs';
import {HOME_FRAME} from './route-store.mjs';
import {coverage,SURVEY_RADII,FORWARD_CLEAR,PIVOT_CLEAR,validPoint,clearAt,validateProfile,freshProfile,inBoundary,liveClear,liveSegment,cellKey,planPoint,planFrontier,nextLiveTarget,sonarRisk,mapStats} from './map-first.mjs';
const check=(v,m)=>{if(!v)throw Error(m);},zero=()=>({l:0,r:0}),motion=c=>c.l!==0||c.r!==0;
export class HomeNavigation{
 constructor(e){this.e=e;this.profile=null;this.active=null;this.preview=null;this.last=null;this.risk=new Map();this.lastSonar=null;this.stats=null;this.statsAt=-Infinity;}
 reset(){this.profile=null;this.active=null;this.preview=null;this.risk.clear();this.lastSonar=null;this.stats=null;this.statsAt=-Infinity;}
 restore(){this.reset();const p=this.e.store?.loadHomeNavigation?.(this.e.persistentFrame);if(validateProfile(p))this.profile=p;}
 confirm(){if(this.profile)return;const e=this.e,p=e.routes.kitchen?.points[0]||e.routes.home?.points.at(-1)||e.pose;this.write(freshProfile(p));}
 write(p){check(validateProfile(p),'Invalid map settings.');this.e.store?.saveHomeNavigation?.(p,this.e.persistentFrame);this.profile=p;this.statsAt=-Infinity;}
 stationary(){const e=this.e;return e.mode==='idle'&&!e.armed&&e.mapReady&&e.persistentRequested&&e.tracking&&e.recordStationary&&!e.mapDraft&&!motion(e.cmd)&&!motion(e.manualDemand);}
 prepare(id){this.e.own(id);check(this.stationary(),'Stop and confirm the Home marker; wait for stationary tracking.');check(this.profile,'Confirm the Home reference first.');}
 configure(id,radius){this.prepare(id);check(SURVEY_RADII.includes(radius),'Choose a 2, 5 or 10 metre mapping radius.');this.write({...this.profile,radius});this.preview=null;this.e.status='Mapping boundary set to '+radius+' m around Home. Existing map and routes retained.';}
 setHome(id){this.prepare(id);const e=this.e;check(e.depthFresh&&liveClear(e.grid,e.pose,{...this.profile,origin:e.pose},this.riskSet(e.now()),e.now()),'Home needs a live observed clear footprint.');this.write({...this.profile,origin:{x:e.pose.x,z:e.pose.z},targets:{...this.profile.targets,home:{x:e.pose.x,z:e.pose.z}}});this.preview=null;e.status='Home start updated. Existing versioned routes retained.';}
 get healthy(){const e=this.e,f=e.phone;return !!(this.profile&&e.persistentRequested&&e.mapReady&&e.tracking&&e.depthFresh&&e.floorHardwareHealthy()&&f?.mapNavigationSupported&&f.parts.includes('b')&&(f.parts.includes('wf')||f.parts.includes('wb'))&&f.rpmFresh&&f.rpm&&f.sonar>=PIVOT_CLEAR);}
 get ready(){return this.healthy&&this.e.recordStationary&&this.e.phone.rpm.every(n=>Math.abs(n)<3)&&inBoundary(this.e.pose,this.profile,this.e.grid.radius+.10);}
 observe(v,t){const e=this.e,f=e.phone;if(!this.profile||!e.mapReady||!e.tracking||!f||!Number.isSafeInteger(v.sonarSample)||v.sonarSample===this.lastSonar||!finite(v.sonarAge,0,180)||!finite(v.poseAge,0,180)||Math.abs(v.poseAge-v.sonarAge)>180||e.angularSpeed>.5||!finite(f.sonar,45,200))return;
  this.lastSonar=v.sonarSample;for(const k of sonarRisk(e.pose,f.sonar,e.grid.radius))this.risk.set(k,t+5000);
 }
 riskSet(t){for(const [k,at] of this.risk)if(at<t)this.risk.delete(k);return new Set(this.risk.keys());}
 plan(id,target){this.prepare(id);const e=this.e;check(validPoint(target)&&inBoundary(target,this.profile,e.grid.radius+.10),'Select a destination inside the mapping boundary.');const path=planPoint(e.mergedHomeGrid(),e.pose,{x:target.x,z:target.z},this.profile,this.riskSet(e.now()));check(path&&dist(e.pose,target)>=.25,'No known-clear route to that point. Select observed floor farther away, or extend the map.');this.preview={target:{x:target.x,z:target.z},path};e.status='Planned destination — review green route; no motion yet.';}
 saveTarget(id,name){this.prepare(id);check(['home','kitchen'].includes(name)&&this.preview,'Select a planned map destination first.');this.write({...this.profile,targets:{...this.profile.targets,[name]:this.preview.target}});this.e.status=(name==='home'?'Living room':'Kitchen')+' pin saved to Home map; old routes unchanged.';}
 get lapReady(){
  const e=this.e,a=e.journal.saved;
  if(!e.markerless||!this.ready||e.journal.failed||!validLap(a))return false;
  const first=a.segments[0][0];
  return dist(first,e.pose)<=.16&&Math.abs(wrap(first.yaw-e.pose.yaw))<=.4;
 }
 lapPath(){
  const e=this.e;
  check(this.lapReady,'Return to the saved lap start and heading first.');
  const samples=e.journal.saved.segments[0],g=e.mergedHomeGrid(),risk=this.riskSet(e.now());
  let prev=e.pose;
  for(const p of samples){
   const n=Math.max(1,Math.ceil(dist(prev,p)/.04));
   for(let j=1;j<=n;j++){
    const q={x:prev.x+(p.x-prev.x)*j/n,z:prev.z+(p.z-prev.z)*j/n};
    check(clearAt(g,q,this.profile,risk),'Lap crosses unknown or blocked floor. Scan the missing area first.');
   }
   prev=p;
  }
  return samples.map(p=>({...p}));
 }
 begin(id,kind,checks,name){this.prepare(id);const e=this.e,t=e.now();check(this.ready,'Need live depth, tracking, wheel encoders, clear sonar and stationary robot.');check(checks?.supervised===true&&['physical','direction','stop','loss','sonar','clearArea','clear'].every(k=>checks[k]===true),'Confirm the adult operator, actual braking, direction, disconnect and sonar checks. No stairs, people or pets.');const risk=this.riskSet(t);
  check(liveClear(e.grid,e.pose,this.profile,risk,t),'Starting footprint not freshly verified. Reveal the nearby floor with supervised manual movement first.');
  let goal=null,path=null,frontiers=0;
  if(kind==='lap'){
   path=this.lapPath();goal=path.at(-1);
   check(nextLiveTarget(e.grid,e.pose,path.slice(1),this.profile,risk,t),'Lap needs fresh measured floor ahead.');
  }else if(kind==='point'){goal=name?this.profile.targets[name]:this.preview?.target;check(validPoint(goal)&&dist(goal,e.pose)>=.25,'Choose a destination pin first.');path=planPoint(e.mergedHomeGrid(),e.pose,goal,this.profile,risk);check(path&&nextLiveTarget(e.grid,e.pose,path,this.profile,risk,t),'A planned path exists only through verified floor. Reveal the first segment before driving.');}
  else{check(kind==='survey','Invalid navigation mode.');const r=planFrontier(e.mergedHomeGrid(),e.pose,this.profile,risk);path=r.path;frontiers=r.frontiers;check(path&&nextLiveTarget(e.grid,e.pose,path,this.profile,risk,t),'No reachable freshly verified frontier. Reveal nearby floor manually; no unobserved movement.');}
  // A saved recording stays saved; survey never resumes a manual draft.
  if(e.pausedRecord)e.pausedRecord.autoContinue=false;
  e.startDrive(id,checks,'floor');this.active={kind,name:name||null,goal:goal||path.at(-1),path,cursor:0,started:t,meters:0,lastPose:{...e.pose},lastProgress:{...e.pose},progressAt:t,planAt:t,checkpointAt:t,visited:new Set(),frontiers,steps:0,replans:0,blockedAt:null};
  e.mode=kind==='survey'?'surveying':'point-navigation';e.planned=path;e.status=kind==='survey'?'Exploring mapped frontiers — stay beside robot.':'Navigating to map pin — stay beside robot.';e.transmit(true);
 }
 stop(id){this.e.own(id);check(this.active,'No active map navigation.');this.e.stop('Map navigation stopped — saving verified observations.',false);}
 afterStop(reason){const a=this.active;if(!a)return;this.active=null;this.last={kind:a.kind,meters:a.meters,steps:a.steps,replans:a.replans,reason};this.preview=null;const e=this.e;if(e.mapReady&&e.tracking)try{e.persistVersions(e.routeVersions,e.selectedVersion,e.routes);}catch{e.status+=' Map checkpoint failed.';}}
 tick(t){const e=this.e,a=this.active,p=e.pose;if(!a)return;
  if(!this.healthy||!e.floorHealthy()){e.stop('Map navigation stopped — live sensor, tracking or clearance lost.',true);return;}
  if(e.poseSpeed>.32||e.rawPoseSpeed>.42||e.angularSpeed>.65||e.wheelCalibration.summary(e.phone.rpm).estimatedSpeed>.35){e.stop('Map navigation stopped — measured speed exceeded safe envelope.',true);return;}
  a.meters+=dist(a.lastPose,p);a.lastPose={...p};
  if(!inBoundary(p,this.profile,e.grid.radius+.10)||t-a.started>180000||a.meters>Math.min(30,this.profile.radius*3)){e.stop('Mapping session boundary or time reached — observations saved.',false);return;}
  if(t-a.checkpointAt>=5000){try{e.persistVersions(e.routeVersions,e.selectedVersion,e.routes);a.checkpointAt=t;}catch{e.stop('Map storage unavailable — stopped.',true);return;}}
  const risk=this.riskSet(t);
  if(a.kind==='lap'){
   // Sequential advancement prevents a closed loop from being mistaken for
   // arrival at startup or shortcutting through an intersection.
   while(a.cursor+1<a.path.length&&dist(p,a.path[a.cursor+1])<.115)a.cursor++;
   if(dist(p,a.path[a.cursor])>.34){e.stop('Lap stopped — off the recorded path.',true);return;}
  }
  if(a.goal&&dist(p,a.goal)<.16&&(a.kind!=='lap'||a.cursor===a.path.length-1)){
   e.cmd=zero();e.transmit(true);
   if(a.kind==='point'||a.kind==='lap'){if(e.poseSpeed>.05||e.phone.rpm.some(n=>Math.abs(n)>=3))return;e.location=a.name||'unknown';e.stop(a.kind==='lap'?'Lap completed in recorded order. Check physical arrival.':'Destination reached within tracked tolerance — verify physical arrival.',false);return;}
   a.visited.add(cellKey(a.goal));a.steps++;a.goal=null;a.path=null;a.cursor=0;
  }
  // Every plan is a zero-output checkpoint; the solver may never hold motion
  // while evaluating old topology. Global paths are only suggestions.
  // Follow continuously. Replan only when the remaining route is blocked or
  // local evidence will not authorize a next step, never on a fixed 1 s timer.
  if(a.path&&a.kind!=='lap'){while(a.cursor+1<a.path.length&&dist(p,a.path[a.cursor+1])<dist(p,a.path[a.cursor]))a.cursor++;}
  if(a.blockedAt!==null&&t-a.blockedAt>=8000){e.stop('No freshly verified local alternative — stopped; map/route retained.',false);return;}
  const remaining=a.path?.slice(a.cursor)||[];
  let blockedAhead=false;if(t-a.planAt>=650&&t-(a.lastCheckAt||0)>=250){const g=e.mergedHomeGrid();blockedAhead=remaining.slice(0,16).some(q=>!clearAt(g,q,this.profile,risk));a.lastCheckAt=t;}
  if(a.kind==='lap'&&blockedAhead){e.stop('Recorded lap blocked. Saved path retained.',false);return;}
  if(a.kind!=='lap'&&(!a.goal||t-a.planAt>=650&&(!a.path||blockedAhead||a.blockedAt!==null))){
   e.cmd=zero();e.transmit(true);const g=e.mergedHomeGrid();
   if(!a.goal){const f=planFrontier(g,p,this.profile,risk,a.visited);a.path=f.path;a.frontiers=f.frontiers;if(a.path)a.goal=a.path.at(-1);}
   else{const path=planPoint(g,p,a.goal,this.profile,risk);if(path&&a.path&&path.map(cellKey).join(';')!==a.path.map(cellKey).join(';'))a.replans++;a.path=path;
    if(!path&&a.kind==='survey'){a.visited.add(cellKey(a.goal));a.goal=null;const f=planFrontier(g,p,this.profile,risk,a.visited);a.path=f.path;a.frontiers=f.frontiers;if(a.path)a.goal=a.path.at(-1);}
   }
   a.planAt=t;a.cursor=0;e.planned=a.path||[];
   if(!a.path&&a.kind==='point'){a.blockedAt??=t;e.status='No known-clear path; waiting for map update.';}
   if(!a.path&&a.kind==='survey'){e.stop('No reachable unvisited mapped frontier — partial survey saved. Unknown areas are not mapped.',false);return;}
   // Allow stationary sensing to update; never issue motion in same tick as planning.
   return;
  }
  let target=nextLiveTarget(e.grid,p,a.kind==='lap'?a.path.slice(a.cursor+1,a.cursor+3):a.path?.slice(a.cursor),this.profile,risk,t);
  // A grid route to a pin can oscillate around cell centres. For a
  // straight final approach, aim along the actual bearing to the pin.
  // Keep the full planned and fresh swept corridors, including the margins.
  if(target&&a.kind==='point'&&a.goal&&dist(p,a.goal)<=this.profile.radius*2){
   const length=dist(p,a.goal),u=Math.min(length,.40)/length;
   const direct={x:p.x+(a.goal.x-p.x)*u,z:p.z+(a.goal.z-p.z)*u};
   if(remaining.length&&remaining.every(q=>{
    const along=((q.x-p.x)*(a.goal.x-p.x)+(q.z-p.z)*(a.goal.z-p.z))/(length*length);
    const r=Math.max(0,Math.min(1,along));
    return dist(q,{x:p.x+r*(a.goal.x-p.x),z:p.z+r*(a.goal.z-p.z)})<=.16;
   })&&liveSegment(e.grid,p,direct,this.profile,risk,t))target=direct;
  }
  const angle=target?wrap(Math.atan2(target.z-p.z,target.x-p.x)-p.yaw):0,turning=!!target&&Math.abs(angle)>.20;
  const ahead={x:p.x+Math.cos(p.yaw)*.20,z:p.z+Math.sin(p.yaw)*.20};
  const permitted=target&&liveClear(e.grid,p,this.profile,risk,t)&&(turning?e.phone.sonar>=PIVOT_CLEAR:e.phone.sonar>=FORWARD_CLEAR&&liveSegment(e.grid,p,ahead,this.profile,risk,t));
  if(!permitted){e.cmd=zero();e.transmit(true);a.blockedAt??=t;e.status='Waiting for fresh local clearance; replanning mapped alternatives.';
   if(t-a.blockedAt>=8000)e.stop('No freshly verified local alternative — stopped; map/route retained.',false);return;}
  if(a.blockedAt!==null){a.progressAt=t;a.lastProgress={...p};}a.blockedAt=null;
  if(dist(p,a.lastProgress)>.045||Math.abs(wrap(p.yaw-a.lastProgress.yaw))>.12){a.progressAt=t;a.lastProgress={...p};}
  if(t-a.progressAt>4000){e.stop('No measured progress at safe motor command — stopped.',true);return;}
  const direction=turning?(angle>0?{l:1,r:-1}:{l:-1,r:1}):{l:1,r:1};
  const previous=Math.max(Math.abs(e.cmd.l),Math.abs(e.cmd.r)),same=motion(e.cmd)&&Math.sign(direction.l)===Math.sign(e.cmd.l)&&Math.sign(direction.r)===Math.sign(e.cmd.r);
  const cap=turning?.48:.65,tooFast=e.poseSpeed>=.18||e.angularSpeed>=.30;
  // Keep the power ramp through zero-output planning intervals. Never apply
  // stored demand after changing direction or local clearance.
  if(!same&&a.direction!==direction.l+','+direction.r)a.power=.30;
  if(t-(a.adjustAt||0)>=150){a.power=tooFast?Math.max(0,(a.power||.30)-.10):Math.min(cap,(a.power||.30)+.045);a.adjustAt=t;}
  a.direction=direction.l+','+direction.r;
  const power=tooFast?0:Math.min(cap,a.power||.30);e.cmd={l:direction.l*power,r:direction.r*power};
  e.status=(a.kind==='lap'?'Repeating lap · '+a.cursor+' / '+(a.path.length-1):a.kind==='survey'?'Surveying · '+a.meters.toFixed(1)+' m · '+a.steps+' frontiers':'Navigating to '+(a.name==='home'?'living room':a.name==='kitchen'?'kitchen':'selected point')+' · '+dist(p,a.goal).toFixed(1)+' m remaining')+(a.replans?' · path updated':'');e.transmit();
 }
 state(t){const e=this.e;if(this.profile&&t-this.statsAt>1000){this.stats=mapStats(e.mergedHomeGrid(),this.profile);this.statsAt=t;}const a=this.active;return {coverage:this.profile&&e.tracking?coverage(e.grid,e.pose,this.profile,this.riskSet(t),t):null,profile:this.profile,lapReady:this.lapReady,ready:this.ready,localClear:!!(this.profile&&e.tracking&&liveClear(e.grid,e.pose,this.profile,this.riskSet(t),t)),preview:this.preview,last:this.last,stats:this.stats,risk:[...this.riskSet(t)].map(k=>k.split(',').map(Number)),active:a?{kind:a.kind,meters:a.meters,steps:a.steps,replans:a.replans,frontiers:a.frontiers,goal:a.goal}:null};}
}
