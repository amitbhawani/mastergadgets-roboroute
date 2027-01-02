import {DriveHistory} from './drive-history.mjs';
import {SlamCapture,snapshot} from './slam-capture.mjs';
import {Tablet} from './tablet.mjs';
import {MasterRoom} from './master-room.mjs';
import {recoverRoom} from './recover-room.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {WebSocketServer,WebSocket} from 'ws';
import {RoomBook,installSeed} from './room-book.mjs';
import {RobotEngine} from './engine.mjs';
import {SensorTrace} from './sensor-trace.mjs';
import {Simulator} from './simulator.mjs';
import {RouteStore} from './route-store.mjs';
import {lanAddresses,pairingLines} from './network.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),args=process.argv.slice(2),sim=args.includes('--simulate')||args.includes('--simulate-realistic'),port=Number(process.env.MG_PORT||8081),data=process.env.MG_DATA_DIR||path.join(root,'data');
if(!sim&&!args.includes('--research-live'))throw Error('Research branch is simulation-only by default. Use --simulate-realistic for a forward-camera model. Hardware validation requires an explicit research-live launch and an attending operator.');
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid port');
fs.mkdirSync(data,{recursive:true,mode:0o700});
const keyFile=path.join(data,'phone-key.txt');
const key=fs.existsSync(keyFile)?fs.readFileSync(keyFile,'utf8').trim():crypto.randomBytes(24).toString('hex');
if(!/^[0-9a-f]{48}$/.test(key))throw Error('Invalid private pairing key');
if(!fs.existsSync(keyFile))fs.writeFileSync(keyFile,key+'\n',{mode:0o600,flag:'wx'});
const pin=process.env.MG_PIN||String(crypto.randomInt(100,1000)),cookie=crypto.randomBytes(32).toString('hex');
let bot=null,simulator=null,frame=null,frameAt=0,frameSeq=0;
const mapper=args.includes('--room-mapper'),detailed=mapper||args.includes('--free-scan');
const trace=!sim&&(mapper||args.includes('--trace-sensors'))?new SensorTrace(path.join(data,'private-sensor-trace-'+Date.now()+'.jsonl'),detailed?{detailed:true,continuous:mapper,maxBytes:mapper?64_000_000:256_000_000}:{}):null;
const book=!sim&&detailed?new RoomBook(data):null;
if(book)book.mapper=mapper;
if(book&&mapper)snapshot(book);
const capture=book&&mapper?new SlamCapture():null;
if(book&&mapper)try{
 const restored=recoverRoom(book,data);
 if(restored)console.log('Recovered a previous path on this Mac ('+restored.metres.toFixed(2)+' m). No Home required.');
}catch{console.warn('Could not recover earlier logs. Original files are unchanged.');}
if(book&&!mapper)installSeed(book,path.join(root,'recovered.survey'));
const engine=new RobotEngine({live:!sim,book,store:sim?null:new RouteStore(path.join(data,'live-routes.json')),send:c=>{
 trace?.command(c);
 if(sim)simulator?.command(c);
 else if(bot?.readyState===WebSocket.OPEN){if(bot.bufferedAmount>16384){bot.terminate();return;}bot.send(JSON.stringify(c));}
}});
if(sim){simulator=new Simulator(engine,{realistic:args.includes('--simulate-realistic')});simulator.start();}
const privateIP=ip=>/^(?:127\.0\.0\.1|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test((ip||'').replace(/^::ffff:/,''))||ip==='::1';
const auth=req=>String(req.headers.cookie||'').split(/;\s*/).includes('mg_session='+cookie);
const send=(res,status,v,extra={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra});res.end(JSON.stringify(v));};
const read=async req=>{if(!String(req.headers['content-type']).startsWith('application/json'))throw Error('JSON required.');let s='';for await(const b of req){s+=b;if(s.length>20000)throw Error('Request too large.');}return JSON.parse(s||'{}');};
const attempts=new Map();
let failedLogins=0;
function dispatch(a,id,v){
 switch(a){
 case 'preview-trail':return engine.previewTrail(id,v.room,v.start,v.end);
 case 'open-room':return engine.switchRoom(id,v.room);
 case 'align-scan':return engine.alignScan(id,v.room,v.segment,v.index,v.confirmed);
 case 'fresh-scan':if(!book||!v.room||book.active!==v.room||v.confirmed!==true)throw Error('Select a room first.');return engine.startRoom(id,true);
 case 'scan-pin':return engine.saveScanPin(id,v.room,v.segment,v.index);
 case 'local-home-recover':return engine.recoverAtOriginalHome(id,v.confirmed);case 'local-map':return engine.confirmLocalMap(id,v.kind);case 'confirm-map':return engine.confirmMap(id,v.teachFromHome===true);case 'claim':return engine.claim(id);case 'heartbeat':return engine.heartbeat(id);case 'release-owner':return engine.releaseOwner(id);
 case 'arm':return engine.arm(id,v.mode,v.checks);case 'start-drive':return engine.startDrive(id,v.checks,v.mode);case 'reset':return engine.reset(id);case 'stop':return engine.stop();
 case 'finish-manual':return engine.finishManual(id);case 'geometry':return engine.setGeometry(id,v.radius);case 'manual':return engine.manual(id,v.l,v.r,v.seq);case 'release':return engine.release(id,v.seq);
 case 'repeat-lap':return engine.homeNav.begin(id,'lap',v.checks);
 case 'map-radius':return engine.homeNav.configure(id,v.radius);case 'map-home':return engine.homeNav.setHome(id);case 'map-target':return engine.homeNav.plan(id,v.target);case 'map-pin':return engine.homeNav.saveTarget(id,v.name);case 'map-survey':return engine.homeNav.begin(id,'survey',v.checks);case 'map-go':return engine.homeNav.begin(id,'point',v.checks,v.name);case 'map-stop':return engine.homeNav.stop(id);
 case 'explore':return engine.startExplore(id,v.checks);case 'stop-explore':return engine.finishExplore(id);case 'plan-map':return engine.planOnMap(id,v.slot,v.targets);case 'save-map':return engine.saveMapRoute(id);case 'discard-map':return engine.discardMapRoute(id);case 'select-version':return engine.selectVersion(id,v.version);case 'record':return engine.begin(id,v.slot);case 'resume-record':return engine.resumeRecord(id);case 'discard-record':return engine.discardRecord(id);case 'save':return engine.save(id);case 'mission':return engine.mission(id,v.slot);case 'straight-test':return engine.startStraightTest(id,v.slot,v.checks);case 'dispatch-delivery':return engine.dispatchMission(id,v.slot,v.checks,v.version,v.practice);case 'aux':return engine.aux(id,v);
 case 'sim-obstacle':if(!sim)throw Error('Simulation only');engine.own(id);return simulator.obstacle(v.enabled===true);
 default:throw Error('Unknown action.');
 }
}
const master=book&&mapper?new MasterRoom(book):null;
const tablet=master?new Tablet(engine):null;
const history=master?new DriveHistory(data):null;
if(history)history.checkpoint(book.dir);
let pendingMap=false;
function trackControl(){
 if(!history)return;
 history.lowSpace=trace?.lowSpace===true;
 history.control(engine,tablet);
 if(pendingMap&&!engine.armed){pendingMap=false;history.checkpoint(book.dir);}
}
let padPin;do{padPin=String(crypto.randomInt(100,1000));}while(padPin===pin);
const local=req=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const server=http.createServer(async(req,res)=>{
 try{
  if(!privateIP(req.socket.remoteAddress)){send(res,403,{error:'Private LAN only'});return;}
  const u=new URL(req.url,'http://local');
  if(req.method==='GET'&&!u.pathname.startsWith('/api/')){
   const files={'/drive':'drive.html','/drive.css':'drive.css','/drive.js':'drive.js','/':'index.html','/app.js':'app.js','/style.css':'style.css','/marker.html':'marker.html','/marker.css':'marker.css','/home-marker.png':'home-marker.png'},f=files[u.pathname];if(!f){res.writeHead(404);res.end();return;}
   res.writeHead(200,{'Content-Type':f.endsWith('.png')?'image/png':f.endsWith('.js')?'text/javascript; charset=utf-8':f.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'"});const asset=fs.readFileSync(path.join(root,'public',f));res.end(mapper&&f==='index.html'?asset.toString().replaceAll('MAP PILOT 1.4 · VALIDATION','MASTER MAP 1.6.2'):asset);return;
  }
  if(req.method==='POST'&&req.headers.origin&&req.headers.origin!=='http://'+req.headers.host){send(res,403,{error:'Cross-origin request blocked'});return;}
  if(tablet&&req.method==='POST'&&u.pathname==='/api/tablet'){
   if(!tablet.session||!String(req.headers.cookie||'').split(/;\s*/).includes('mg_tablet='+tablet.session)){send(res,401,{error:'Enter the iPad code.'});return;}
   const v=await read(req);
   if(!String(req.headers.cookie||'').split(/;\s*/).includes('mg_tablet='+tablet.session)){send(res,401,{error:'Session expired.'});return;}
   if(v.action==='frame'){
    // Camera requests cannot extend a controller lease or read a prior run.
    tablet.check();
    if(!tablet.cameraAllowed(v.tab)){send(res,403,{error:'No active iPad preview.'});return;}
    const age=Date.now()-frameAt;
    if(!frame||age<0||age>1000||performance.now()-age<=tablet.startedAt||v.seen===frameSeq){
     res.writeHead(204,{'Cache-Control':'no-store'});res.end();return;
    }
    res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Frame-Seq':String(frameSeq),'X-Frame-Age':String(age),'X-Content-Type-Options':'nosniff'});
    res.end(frame);return;
   }
   const result=tablet.receive(v);
   if(['exit','pause','stop'].includes(v.action))history?.log('tablet','iPad · '+v.action);
   trackControl();send(res,200,result);return;
  }
  const padLogin=!!tablet&&u.pathname==='/api/tablet-login';
  if(req.method==='POST'&&(u.pathname==='/api/login'||padLogin)){
   if(failedLogins>=5||((attempts.get(req.socket.remoteAddress)||0)>=3)){send(res,429,{error:'Too many incorrect codes. Stop robot and restart the Mac app to unlock login.'});return;}
   const v=await read(req);if(failedLogins>=5||((attempts.get(req.socket.remoteAddress)||0)>=3)){send(res,429,{error:'Login locked. Restart the Mac app after stopping the robot.'});return;}if(v.pin!==(padLogin?padPin:pin)){failedLogins++;attempts.set(req.socket.remoteAddress,(attempts.get(req.socket.remoteAddress)||0)+1);send(res,401,{error:'Incorrect access code.'});return;}
   attempts.delete(req.socket.remoteAddress);
   if(padLogin){send(res,200,{ok:true},{'Set-Cookie':'mg_tablet='+tablet.login()+'; HttpOnly; SameSite=Strict; Path=/api/tablet'});return;}
   send(res,200,{ok:true},{'Set-Cookie':'mg_session='+cookie+'; HttpOnly; SameSite=Strict; Path=/'});return;
  }
  if(!auth(req)){send(res,401,{error:'Enter access code'});return;}
  if(req.method==='GET'&&u.pathname==='/api/history'&&history&&local(req)){
   send(res,200,{events:history.recent,serial:history.serial,id:history.id});return;
  }
  if(req.method==='GET'&&u.pathname==='/api/master-room'&&master){
   if(!master.data||master.data.room!==book.active){send(res,200,{});return;}
   res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(master.data.json);return;
  }
  if(req.method==='GET'&&u.pathname==='/api/state'){const state=engine.state(Number(u.searchParams.get('map'))!==engine.mapVersion);if(master&&master.data?.room===book.active)state.masterRev=master.serial;if(tablet&&local(req))state.tablet={present:tablet.present,active:tablet.active,waiting:tablet.pausedAt!==null,reason:tablet.reason};
  if(history&&local(req))state.recordLog={serial:history.serial,id:history.id,
    warning:trace?.lowSpace?'Low disk space · raw logging paused':history.failed?'History write failed':trace?.closed||trace?.failed?'Raw logging stopped':capture?.failed?'Visual recording failed':master?.data?.failed||engine.layer?.error?'Map storage error':''};
  if(state.scan&&capture)state.scan.slamError=capture.failed;if(state.scan&&trace)state.scan.log=trace.failed?'failed':trace.closed?'full':'recording';send(res,200,{...state,camera:!sim&&frame&&Date.now()-frameAt<2000?frameSeq:null});return;}
  if(req.method==='GET'&&u.pathname==='/api/atlas'&&engine.atlas){send(res,200,{room:book.active,...engine.atlas.view()});return;}
  if(req.method==='GET'&&u.pathname==='/api/survey'&&book){send(res,200,{room:book.active,...engine.layer.view()});return;}
  if(req.method==='GET'&&u.pathname==='/api/room'){send(res,200,{room:book?.active,revision:engine.roomScene.revision,points:engine.markerless?engine.roomScene.points():[]});return;}
  if(req.method==='GET'&&u.pathname==='/api/spatial'){send(res,200,{room:book?.active,revision:engine.spatialModel.revision,points:engine.spatialModel.points()});return;}
  if(req.method==='GET'&&u.pathname==='/api/camera'){if(!frame||Date.now()-frameAt>2000){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(frame);return;}
  if(req.method==='POST'&&u.pathname==='/api/action'){const {action,id,...v}=await read(req);if(action==='start-tablet'&&tablet&&local(req))tablet.start(id,v.checks);
   else{dispatch(action,id,v);tablet?.check();}
   if(history&&!['manual','release','heartbeat','claim'].includes(action)&&/^[a-z-]{1,32}$/.test(action))history.log('action','Mac · '+action.replaceAll('-',' '));
   trackControl();send(res,200,{ok:true});return;}
  send(res,404,{error:'Not found'});
 }catch(e){send(res,400,{error:String(e.message).slice(0,180)});}
});
const wss=new WebSocketServer({noServer:true,maxPayload:500000,perMessageDeflate:false});
server.on('upgrade',(req,socket,head)=>{
 if(sim||req.url!=='/robot/'+key||!privateIP(req.socket.remoteAddress)||req.headers.origin||bot){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
 wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
});
wss.on('connection',ws=>{
 if(bot){ws.terminate();return;}bot=ws;frame=null;history?.link(true);trace?.event('connect');engine.newPhone();console.log('Android robot link connected.');
 let alive=true;ws.on('pong',()=>alive=true);const ping=setInterval(()=>{if(!alive){ws.terminate();return;}alive=false;ws.ping();},4000);
 ws.on('message',(data,binary)=>{
  if(shutting)return;
  if(binary){if(data.length>300&&data.length<300000&&data[0]===255&&data[1]===216&&data.at(-2)===255&&data.at(-1)===217){frame=Buffer.from(data);frameAt=Date.now();frameSeq++;}return;}
  try{const v=JSON.parse(data.toString());if(v.type==='telemetry'){engine.report(v);tablet?.check();history?.sample(v,engine,tablet,book.active);if(capture)try{capture.observe(engine,v);}catch{capture.failed=true;}trace?.sample(v,book?{room:book.active,transform:engine.mapReady?engine.localTransform:null,located:!!(engine.tracking&&engine.mapReady&&engine.localTransform),mode:engine.mode}:null);}}
  catch(e){console.warn('Invalid phone message; closing link.');ws.terminate();}
 });
 ws.on('error',()=>ws.terminate());ws.on('close',()=>{clearInterval(ping);if(bot===ws){bot=null;frame=null;engine.disconnect();if(!shutting)history?.link(false);trace?.event('disconnect');console.log('Robot link disconnected.');}});
});
if(master){
 let serial=0,count='';
 console.log('Private master file: '+path.join(book.dir,'master-room.json'));
 master.refresh();
 setInterval(()=>{
  master.refresh();
  if(!master.data||serial===master.serial)return;
  serial=master.serial;
  if(master.data.failed){history?.log('map-error','Map rebuild failed. Prior scans retained.');console.warn('Master rebuild failed. Original scans kept.');return;}
  pendingMap=true;
  const label=master.data.label;
  if(label&&label!==count){console.log(label);count=label;}
 },1500).unref();
}
const timer=setInterval(()=>{try{engine.tick();tablet?.check();trackControl();}catch(e){engine.stop('Controller error — stopped.',true);console.error(e.message);}},50);
server.listen(port,'0.0.0.0',()=>{
 console.log('\nMaster Gadgets RoboRoute '+(mapper?'Master Map 1.6.2':'Map Pilot 1.4')+' (Mac) — '+(sim?'SIMULATION (no hardware commands)':'LIVE · initially disarmed'));
 console.log('Access code: '+pin+'\nMac: http://localhost:'+port);
 let interfacesList={};try{interfacesList=os.networkInterfaces();}catch{}
 const addresses=lanAddresses(interfacesList,process.env.MG_LAN_IP);
 if(tablet)for(const ip of addresses)console.log('iPad drive only: http://'+ip+':'+port+'/drive   iPad code: '+padPin);
 for(const line of pairingLines(addresses,port,key,sim))if(!tablet||!line.startsWith('iPad:'))console.log(line);
 console.log('Keep this private. No port forwarding. Physical stop operator required.');
});
let shutting=false;function shutdown(){if(shutting)return;shutting=true;clearInterval(timer);engine.stop('Server stopped.',true);simulator?.close();trace?.event('shutdown');trace?.close();capture?.close();
 if(history){trackControl();history.log('shutdown','Mac server stopped');}
 setTimeout(async()=>{bot?.terminate();server.close();if(history){history.checkpoint(book.dir);await history.close();}process.exit(0);},250);
 setTimeout(()=>process.exit(1),5000).unref();}
server.on('error',e=>{console.error(e.message);shutdown();});process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);process.on('uncaughtException',e=>{console.error(e);shutdown();});
