// Offline conversion only. Never copy a raw trace to the app or repository.
import fs from 'node:fs';
import {SurveyLayer} from '../room-book.mjs';
import {LOCAL_FRAME} from '../local-map-frame.mjs';
import {validPose,wrap} from '../navigation.mjs';
const layer=new SurveyLayer(null);
let session,prev,first,total=0,usable=0;
for(const line of fs.readFileSync(process.argv[2],'utf8').trim().split('\n')){
 const r=JSON.parse(line);
 if(r.kind==='disconnect'){prev=null;layer.cut=true;}
 if(r.kind!=='telemetry')continue;
 const v=r.sample;total++;
 const ok=v.tracking&&validPose(v.pose)&&v.mapFrame===LOCAL_FRAME&&v.landmarkState==='local-tracking';
 if(ok){
  if(session&&session!==v.session)throw Error('Separate AR sessions must be aligned independently.');
  session=v.session;first??=v.pose;usable++;
 }
 const rate=ok&&prev&&v.poseCaptureMs>prev.poseCaptureMs?Math.abs(wrap(v.pose.yaw-prev.pose.yaw))*1000/(v.poseCaptureMs-prev.poseCaptureMs):Infinity;
 layer.observe({phone:v,tracking:ok,mapReady:ok,pose:v.pose,angularSpeed:rate},v,r.ms);
 prev=ok?v:null;
}
if(!layer.count)throw Error('No valid room samples.');
fs.writeFileSync(process.argv[3],JSON.stringify({format:1,...layer.view()}),{mode:0o600,flag:'wx'});
console.log({total,usable,...layer.summary()});
