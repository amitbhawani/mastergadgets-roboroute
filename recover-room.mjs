// Recover a single independent camera session locally, once. No personal
// geometry is bundled. Never treat a prior sonar return as verified floor.
import fs from 'node:fs';
import path from 'node:path';
import {SurveyLayer,installSeed} from './room-book.mjs';
import {LOCAL_FRAME} from './local-map-frame.mjs';
import {validPose,wrap} from './navigation.mjs';
export function recoverRoom(book,root){
 if(book.names.length||fs.existsSync(path.join(book.dir,'checked.json')))return;
 const inputs=fs.readdirSync(root).filter(n=>/^private-sensor-trace-\d+\.jsonl$/.test(n)).sort().reverse().slice(0,12);
 let best=null,total=0;
 for(const n of inputs){
  const file=path.join(root,n),stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.size>21e6||total+stat.size>65e6)continue;
  total+=stat.size;const layers=new Map();
  for(const line of fs.readFileSync(file,'utf8').split('\n')){
   if(!line||line.length>500000)continue;
   let r;try{r=JSON.parse(line);}catch{continue;}
   if(r?.kind==='disconnect'){for(const a of layers.values())a.layer.cut=true;continue;}
   const v=r?.sample;if(r?.kind!=='telemetry'||!v||v.board!=='RTR_520'||!Number.isFinite(r.ms)||!/^[-a-f0-9]{32,36}$/i.test(v.session))continue;
   if(!layers.has(v.session)){if(layers.size>=20)continue;layers.set(v.session,{layer:new SurveyLayer(null),prev:null});}
   const a=layers.get(v.session),prev=a.prev;
   const good=!!(v.tracking&&validPose(v.pose)&&v.mapFrame===LOCAL_FRAME&&v.landmarkState==='local-tracking');
   const rate=good&&prev&&v.poseCaptureMs>prev.poseCaptureMs?Math.abs(wrap(v.pose.yaw-prev.pose.yaw))*1000/(v.poseCaptureMs-prev.poseCaptureMs):Infinity;
   const p=good?{x:v.pose.x,z:v.pose.z,yaw:v.pose.yaw}:null;
   a.layer.observe({phone:v,tracking:good,mapReady:good,pose:p,angularSpeed:rate},v,r.ms);
   a.prev=good?v:null;
  }
  for(const {layer} of layers.values())if(layer.metres>.5&&layer.metres>(best?.metres||0))best=layer;
 }
 if(best){
  const seed=path.join(book.dir,'recovered-'+Date.now()+'.survey');
  fs.writeFileSync(seed,JSON.stringify({format:1,...best.view()}),{mode:0o600,flag:'wx'});
  installSeed(book,seed);
 }
 fs.writeFileSync(path.join(book.dir,'checked.json'),JSON.stringify({imported:!!best}),{mode:0o600,flag:'wx'});
 return best?.summary();
}
