import fs from 'node:fs';
import path from 'node:path';
import {Grid, finite, validateRoute, validPose, dist} from './navigation.mjs';
import {validateProfile} from './map-first.mjs';
const SLOTS=['kitchen','home'];
export const MAX_VERSIONS=40;
export const HOME_FRAME='mg-home-landmark-v1';
export function validDraft(a){return a?.format===1&&a.frame===HOME_FRAME&&SLOTS.includes(a.slot)&&Number.isSafeInteger(a.version)&&a.version>=1&&a.version<=MAX_VERSIONS&&Array.isArray(a.points)&&a.points.length>=1&&a.points.length<=1000&&a.points.every(validPose)&&a.points.slice(1).every((p,i)=>dist(p,a.points[i])<=1);}

function reframe(versions,session){return versions.map(v=>({...v,routes:Object.fromEntries(Object.entries(v.routes).map(([k,r])=>[k,{...r,session}]))}));}
function validRoutes(routes,session){
 if(!routes||typeof routes!=='object'||Array.isArray(routes))return null;
 const result={};
 for(const k of SLOTS)if(routes[k]){
  if(routes[k].session!==session||!validateRoute(routes[k].points))return null;
  result[k]={session,points:routes[k].points};
 }
 return result;
}
export class RouteStore {
 constructor(file){this.file=file;}
 get navFile(){return this.file+'.navigation-home-v1';}
 loadHomeNavigation(){try{const p=JSON.parse(fs.readFileSync(this.navFile,'utf8'));return validateProfile(p)?p:null;}catch{return null;}}
 saveHomeNavigation(p){if(!validateProfile(p))throw Error('Invalid home navigation settings.');fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});const tmp=this.navFile+'.tmp';fs.writeFileSync(tmp,JSON.stringify(p),{mode:0o600});fs.renameSync(tmp,this.navFile);}
 get draftFile(){return this.file+'.draft-home-v1';}
 loadDraft(session){try{const a=JSON.parse(fs.readFileSync(this.draftFile,'utf8'));return validDraft(a)?{slot:a.slot,version:a.version,points:a.points,session,autoContinue:false,pauseReason:'Restored draft — confirm home marker and return to last tracked point.'}:null;}catch{return null;}}
 saveDraft(draft){const a={format:1,frame:HOME_FRAME,slot:draft.slot,version:draft.version,points:draft.points};if(!validDraft(a))throw Error('Invalid draft coordinates.');fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});const tmp=this.draftFile+'.tmp';fs.writeFileSync(tmp,JSON.stringify(a),{mode:0o600});fs.renameSync(tmp,this.draftFile);}
 clearDraft(archive=false){try{if(archive)fs.renameSync(this.draftFile,this.draftFile+'.archived-'+Date.now());else fs.unlinkSync(this.draftFile);}catch(e){if(e.code!=='ENOENT')throw e;}}

 loadPersistent(frame,session,now){
  if(frame!==HOME_FRAME)return null;
  const saved=new RouteStore(this.file+'.home-v1').load(frame,now);if(!saved)return null;
  const versions=reframe(saved.versions,session);
  return {...saved,versions,routes:versions.find(v=>v.id===saved.selectedVersion)?.routes||{}};
 }
 savePersistent(frame,session,routes,grid,versionState,calibration){
  if(frame!==HOME_FRAME)throw Error('Home marker frame not verified.');
  if(versionState.versions.some(v=>!validRoutes(v.routes,session)))throw Error('Route coordinates do not match the current session.');
  const versions=reframe(versionState.versions,frame);
  new RouteStore(this.file+'.home-v1').save(frame,versions.find(v=>v.id===versionState.selectedVersion)?.routes||{},grid,{versions,selectedVersion:versionState.selectedVersion,calibration});
 }
 load(session,now){
  try{
   const a=JSON.parse(fs.readFileSync(this.file,'utf8'));
   if(![1,2].includes(a.version)||a.session!==session||!finite(a.radius,.22,.65)||!Array.isArray(a.map)||a.map.length>24000)return null;
   let versions=[],selectedVersion=null;
   if(a.version===1){
    const routes=validRoutes(a.routes,session);if(!routes)return null;
    if(Object.keys(routes).length){versions=[{id:1,routes}];selectedVersion=1;}
   }else{
    if(!Array.isArray(a.versions)||a.versions.length>MAX_VERSIONS)return null;
    const ids=new Set();
    for(const v of a.versions){
     const routes=validRoutes(v.routes,session);
     if(!Number.isSafeInteger(v.id)||v.id<1||v.id>MAX_VERSIONS||ids.has(v.id)||!routes||!Object.keys(routes).length)return null;
     ids.add(v.id);
     const practice={};
     for(const k of SLOTS){const p=v.practice?.[k];if(p&&routes[k]&&Number.isSafeInteger(p.attempts)&&p.attempts>=0&&Number.isSafeInteger(p.arrivals)&&p.arrivals>=0&&p.arrivals<=p.attempts)practice[k]={attempts:p.attempts,arrivals:p.arrivals,last:p.last==='arrived'?'arrived':'stopped'};}
     versions.push({id:v.id,routes,practice});
    }
    versions.sort((a,b)=>a.id-b.id);
    selectedVersion=a.selectedVersion;
    if(versions.length?!ids.has(selectedVersion):selectedVersion!==null)return null;
   }
   const grid=new Grid(a.radius);
   for(const p of a.map){
    if(!Array.isArray(p)||p.length!==3||!Number.isInteger(p[0])||!Number.isInteger(p[1])||Math.abs(p[0])>667||Math.abs(p[1])>667||![0,1].includes(p[2]))return null;
    grid.cells.set(p[0]+','+p[1],{kind:p[2]?'obstacle':'floor',at:now,clearCount:0,lastClear:-Infinity});
   }
   return {routes:versions.find(v=>v.id===selectedVersion)?.routes||{},versions,selectedVersion,grid,calibration:Array.isArray(a.calibration)?a.calibration.filter(x=>finite(x,.001,2)).slice(-15):[]};
  }catch{return null;}
 }
 save(session,routes,grid,versionState){
  const tmp=this.file+'.tmp';
  fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});
  // Keep old coordinate sessions as non-replayable archives instead of silently overwriting them.
  try{const old=JSON.parse(fs.readFileSync(this.file,'utf8'));if(old.session!==session)fs.copyFileSync(this.file,this.file+'.archived-'+Date.now(),fs.constants.COPYFILE_EXCL);else if(old.version===1&&versionState)fs.copyFileSync(this.file,this.file+'.legacy-v1-'+Date.now(),fs.constants.COPYFILE_EXCL);}catch(e){if(e.code!=='ENOENT')throw e;}
  const base={session,radius:grid.radius,map:grid.display(),savedAt:new Date().toISOString()};
  fs.writeFileSync(tmp,JSON.stringify(versionState?{...base,version:2,versions:versionState.versions,selectedVersion:versionState.selectedVersion,calibration:versionState.calibration}:{...base,version:1,routes}),{mode:0o600});
  fs.renameSync(tmp,this.file);
 }
 invalidate(session){
  // Retain an archive for inspection, never permit an invalidated coordinate frame to drive.
  try{const a=JSON.parse(fs.readFileSync(this.file,'utf8'));if(a.session===session)fs.renameSync(this.file,this.file+'.invalidated-'+Date.now());}catch(e){if(e.code!=='ENOENT')throw e;}
 }
}
