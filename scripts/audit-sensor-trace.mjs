// Offline measurement audit. No HTTP, no USB, no commands to any robot.
import {FloorView} from '../floor-view.mjs';
import fs from 'node:fs';
import {wrap,dist,validPose,finite,Grid,DEPTH_TTL,SONAR_TTL} from '../navigation.mjs';
import {cameraEvidenceStats} from '../sensor-model.mjs';
import {freshProfile,liveClear,liveSegment} from '../map-first.mjs';
export function auditTrace(rows){
 const view=new FloorView();let fullBandFrames=0;
 const stats={telemetry:0,poseSamples:0,freshUniqueDepth:0,duplicateDepth:0,missingDepth:0,staleSonar:0,bumper:0,poseJumps:0,fullFootprints:0,forwardSegments:0,nearFloorMin:null,rawDistance:0,commands:0,nonzeroOutputs:0,largestGapMs:0};
 let firstMove=null,firstLoss=null,lastTracking=null,observedStart=null;
 const trackingStates={},depthStates={},floorSources={};let commandsAfterLoss=0,depthPackets=0,wheelReportsWithoutPose=0;
 const count=(o,k)=>{const key=/^[a-z_-]{1,48}$/.test(k)?k:"unknown";o[key]=(Object.hasOwn(o,key)?o[key]:0)+1;};
 let prior=null,lastDepth=-1,lastSession=null,lastAt=null,grid=new Grid(),profile=null;
 for(const row of rows){
  if(row.kind==='command'){stats.commands++;if(row.sample?.l||row.sample?.r){stats.nonzeroOutputs++;firstMove??=row.ms;if(lastTracking===false)commandsAfterLoss++;}continue;}
  if(row.kind!=='telemetry'||!finite(row.ms,0,3600000)||!row.sample)continue;
  const v=row.sample;stats.telemetry++;if(lastAt!==null)stats.largestGapMs=Math.max(stats.largestGapMs,row.ms-lastAt);lastAt=row.ms;
  if(v.session!==lastSession){view.reset();grid=new Grid();prior=null;lastDepth=-1;lastSession=v.session;profile=null;}
  if(!finite(v.sonarAge,0,SONAR_TTL)||!finite(v.sonar,0,300))stats.staleSonar++;if(v.bumper)stats.bumper++;
  count(trackingStates,v.trackingState);count(depthStates,v.depthState);count(floorSources,v.floorSource);
  if(Array.isArray(v.points)&&v.points.length)depthPackets++;
  lastTracking=!!v.tracking&&validPose(v.pose)&&finite(v.poseAge,0,700);
  if(!lastTracking){
   if(firstMove!==null&&observedStart!==null)firstLoss??=row.ms;
   if(v.rpm?.some(q=>Math.abs(q)>3)&&finite(v.rpmAge,0,700))wheelReportsWithoutPose++;
   prior=null;continue;
  }
  observedStart??=row.ms;
  const p=v.pose;stats.poseSamples++;if(prior){const d=dist(p,prior.pose);if(d>.35||Math.abs(wrap(p.yaw-prior.pose.yaw))>.7)stats.poseJumps++;else stats.rawDistance+=d;}
  prior={pose:p};profile??=freshProfile(p,10);
  if(!Array.isArray(v.points)||!finite(v.depthAge,0,DEPTH_TTL)){stats.missingDepth++;continue;}
  if(!Number.isSafeInteger(v.depthId)||v.depthId<=lastDepth){stats.duplicateDepth++;continue;}
  lastDepth=v.depthId;grid.evidence(v.points,row.ms-v.depthAge);stats.freshUniqueDepth++;
  if(Math.abs(v.depthAge-v.poseAge)<=200&&v.depthState==='ready'){
   view.observe(v.points,p,v.depthId,row.ms-v.depthAge);
   if(view.state(row.ms).cm.every(v=>v!==null))fullBandFrames++;
  }
  const c=cameraEvidenceStats(p,v.points);if(c.nearestFloor!==null)stats.nearFloorMin=stats.nearFloorMin===null?c.nearestFloor:Math.min(stats.nearFloorMin,c.nearestFloor);
  if(liveClear(grid,p,profile,new Set(),row.ms))stats.fullFootprints++;
  if(liveSegment(grid,p,{x:p.x+.20*Math.cos(p.yaw),z:p.z+.20*Math.sin(p.yaw)},profile,new Set(),row.ms))stats.forwardSegments++;
 }
 return {...stats,fullBandFrames,trackingStates,depthStates,floorSources,depthPackets,firstMotionMs:firstMove,firstTrackingLossMs:firstLoss,msToTrackingLoss:firstLoss===null?null:firstLoss-firstMove,commandsWhileUntracked:commandsAfterLoss,wheelReportsWithoutPose,rawDistance:Math.round(stats.rawDistance*100)/100,hardwareAcceptance:'NOT ESTABLISHED: offline observations only'};
}
if(process.argv[1]&&new URL('file://'+process.argv[1]).href===import.meta.url){
 const file=process.argv[2];if(!file||fs.statSync(file).size>20_000_000)throw Error('Provide a local trace under 20 MB.');
 const rows=fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l));
 console.log(JSON.stringify(auditTrace(rows),null,2));
}
