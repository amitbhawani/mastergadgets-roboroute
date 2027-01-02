// Isolated browser preview transport. Uses production research planner and
// simulator, not server, sockets, phone, filesystem, or pairing credentials.
import {RobotEngine} from 'rr/engine.mjs';
import {Simulator} from 'rr/simulator.mjs';
const realistic=location.hash==='#forward-camera',sim=true;
let now=0,simulator;
const engine=new RobotEngine({now:()=>now,live:false,send:c=>simulator?.command(c)});
simulator=new Simulator(engine,{realistic,idealObstacle:{x0:.81,x1:1.16,z0:-.17,z1:.17}});
engine.newPhone();
const tick=()=>{now+=100;simulator.tick();engine.tick();};
for(let i=0;i<8;i++)tick();
let seeded=false;
const reseed=id=>{
 if(seeded||!engine.tracking||!engine.persistentFrame)return;
 engine.confirmMap(id,false);
 if(!realistic){engine.homeNav.plan(id,{x:1.65,z:0});engine.homeNav.saveTarget(id,'kitchen');engine.homeNav.preview=null;}
 seeded=true;
 engine.status=realistic?'Forward-camera model — map has blind zones; unverified motion blocked.':'Sample map ready. Choose a destination or start mapping.';
};
const result=(value,code=200)=>new Response(JSON.stringify(value),{status:code,headers:{'Content-Type':'application/json'}});
/* DISPATCH */
window.fetch=async(url,options={})=>{
 try{
  const u=new URL(url,'http://demo.local');
  if(u.origin!=='http://demo.local')return result({error:'Offline demo: no network'},403);
  if(u.pathname==='/api/state'){return result({...engine.state(Number(u.searchParams.get('map'))!==engine.mapVersion),camera:null});}
  if(u.pathname==='/api/action'){
   const {action,id,...v}=JSON.parse(options.body||'{}');
   dispatchLocal(action,id,v);
   if(action==='claim')reseed(id);
   return result({ok:true});
  }
  if(u.pathname==='/api/login')return result({ok:true});
  return result({error:'Offline demo: route unavailable'},404);
 }catch(e){return result({error:e.message},400);}
};
setInterval(tick,50);
document.getElementById('demoMode').value=realistic?'forward-camera':'ideal';
document.getElementById('demoMode').onchange=e=>{location.hash=e.target.value==='forward-camera'?'forward-camera':'ideal';location.reload();};
document.getElementById('demoReset').onclick=()=>location.reload();
window.demoState=()=>engine.state(true);
