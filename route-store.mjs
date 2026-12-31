import fs from 'node:fs';
import path from 'node:path';
import {Grid, finite, validateRoute} from './navigation.mjs';
export class RouteStore {
 constructor(file){this.file=file;}
 load(session,now){
  try{
   const a=JSON.parse(fs.readFileSync(this.file,'utf8'));
   if(a.version!==1||a.session!==session||!finite(a.radius,.22,.65)||!Array.isArray(a.map)||a.map.length>24000)return null;
   const routes={};
   for(const k of ['kitchen','home'])if(a.routes?.[k]){
    if(a.routes[k].session!==session||!validateRoute(a.routes[k].points))return null;
    routes[k]=a.routes[k];
   }
   const grid=new Grid(a.radius);
   for(const p of a.map){
    if(!Array.isArray(p)||p.length!==3||!Number.isInteger(p[0])||!Number.isInteger(p[1])||Math.abs(p[0])>667||Math.abs(p[1])>667||![0,1].includes(p[2]))return null;
    grid.cells.set(p[0]+','+p[1],{kind:p[2]?'obstacle':'floor',at:now,clearCount:0,lastClear:-Infinity});
   }
   return {routes,grid};
  }catch{return null;}
 }
 save(session,routes,grid){
  const tmp=this.file+'.tmp';
  fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});
  fs.writeFileSync(tmp,JSON.stringify({version:1,session,radius:grid.radius,routes,map:grid.display(),savedAt:new Date().toISOString()}),{mode:0o600});
  fs.renameSync(tmp,this.file);
 }
 invalidate(session){
  // Retain an archive for inspection, never permit an invalidated coordinate frame to drive.
  try{const a=JSON.parse(fs.readFileSync(this.file,'utf8'));if(a.session===session)fs.renameSync(this.file,this.file+'.invalidated-'+Date.now());}catch(e){if(e.code!=='ENOENT')throw e;}
 }
}
