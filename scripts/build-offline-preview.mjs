// Build a portable HTML from the actual current research modules and UI.
// No dependencies, network requests, credentials, live capabilities, APK or install.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const code=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const mods=['engine.mjs','drive-journal.mjs','local-map-frame.mjs','visual-map.mjs','motion-fusion.mjs','spatial-model.mjs','visual-localization.mjs','home-navigation.mjs','location-finder.mjs','map-first.mjs','navigation.mjs','odometry.mjs','explore.mjs','relocalize.mjs','route-store.mjs','simulator.mjs','sensor-model.mjs'];
const imports=Object.fromEntries(mods.map(p=>['rr/'+p,code(read(p).replace(/(['"])\.\/(\w[\w.-]*\.mjs)\1/g,"'rr/$2'"))]));
for(const m of ['node:fs','node:path'])imports[m]=code('export default new Proxy({}, {get(){throw Error("Filesystem unavailable in offline demo")}});');
imports['node:worker_threads']=code('export class Worker {constructor(){throw Error("Relocalization worker available on Mac only")}}');
const server=read('server.mjs'),dispatch=server.slice(server.indexOf('function dispatch('),server.indexOf('const server=http.createServer'));
let transport=read('preview/offline-transport.mjs').replace('/* DISPATCH */',dispatch.replace('function dispatch(','function dispatchLocal('));
let app=read('public/app.js');
// No false physical confirmations: replace only dialog text in demo copy.
// The original deployed UI and hardware checks remain intact.
const start=app.indexOf('function ask('),end=app.indexOf('function own()',start);
app=app.slice(0,start)+`function ask(title,message,accept='Confirm'){if(document.hidden)return Promise.resolve(false);cancel();return Promise.resolve(true);}\n`+app.slice(end);
app=app.replace("'● Robot connected'","'● Virtual robot ready'").replace("'Simulation: no camera'","'Camera preview unavailable in offline simulation'");
let html=read('public/index.html').replace('<link rel="stylesheet" href="/style.css"><script src="/app.js" defer></script>',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' data:; style-src \'unsafe-inline\'; img-src data:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">'+
  '<style>'+read('public/style.css')+'\n'+read('preview/offline.css')+'</style><script type="importmap">'+JSON.stringify({imports})+'</script>');
html=html.replace('<main id="main" hidden>','<main id="main" hidden>\n<div class="demo-controls"><div><strong>Interactive simulation</strong><small>No hardware connection · sample floor, not your home</small></div><label>Sensor model <select id="demoMode"><option value="ideal">Ideal sensors</option><option value="forward-camera">Forward camera + sonar</option></select></label><button id="demoReset">Reset demo</button></div>');
html=html.replace(/<a href="\/marker.html"[^>]*>Print home marker<\/a>/,'');
html=html.replace('</body>', '<script type="module">'+transport+'\n'+app+'</script></body>');
const dest=process.argv[2]||path.join(root,'dist','RoboRoute-Interactive-Preview.html');fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,html);
console.log(dest);
