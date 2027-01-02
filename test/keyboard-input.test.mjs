import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
const source=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function harness(){
 const element=(direction)=>({dataset:direction?{dir:direction}:{},disabled:false,open:false,listeners:{},classList:{add(){},remove(){}},addEventListener(k,f){this.listeners[k]=f;},setPointerCapture(){},showModal(){this.open=true},close(value){this.returnValue=value;this.open=false;this.onclose?.()}});
 const buttons=Object.fromEntries(['up','down','left','right','upLeft','upRight','downLeft','downRight'].map(k=>[k,element(k)])),els={},listeners={},windowListeners={},requests=[],intervals=new Map();let nextInterval=0;
 const doc={hidden:false,getElementById(k){return els[k]??=element();},querySelectorAll(q){return q.startsWith('[data-dir]')?Object.values(buttons):[]},querySelector(q){return buttons[q.match(/data-dir="(.*?)"/)?.[1]]},addEventListener(k,f){listeners[k]=f}};
 const context=vm.createContext({crypto:webcrypto,document:doc,window:{addEventListener(k,f){windowListeners[k]=f}},fetch(url,opts){if(!opts?.body)return new Promise(()=>{});requests.push(JSON.parse(opts.body));return Promise.resolve({ok:true,json:async()=>({ok:true})});},setInterval(f){const i=++nextInterval;intervals.set(i,f);return i;},clearInterval(i){intervals.delete(i);},clearTimeout(){},setTimeout(){},console});
 vm.runInContext(source,context);vm.runInContext('s={owner:id,armed:true,bench:false,mode:"idle",locked:false}',context);
 const event=(key,extra={})=>({key,repeat:false,target:{closest:()=>null},preventDefault(){this.prevented=true},...extra});
 const key=(kind,k,extra)=>{const e=event(k,extra);listeners[kind](e);return e;};
 const flush=()=>new Promise(r=>setImmediate(r));
 return {key,doc,els,buttons,context,requests,intervals,flush,windowListeners,listeners};
}
test('arrow keys sustain drive while held and release immediately with a newer sequence',async()=>{
 const h=harness();h.key('keydown','ArrowUp');await h.flush();
 assert.equal(h.requests[0].action,'manual');assert.deepEqual([h.requests[0].l,h.requests[0].r],[.65,.65]);
 for(const f of h.intervals.values())f();await h.flush();
 assert.equal(h.requests[1].action,'manual');
 h.key('keydown','ArrowUp',{repeat:true});assert.equal(h.intervals.size,1);
 h.key('keyup','ArrowUp');await h.flush();
 assert.equal(h.intervals.size,0);assert.equal(h.requests.at(-1).action,'release');assert.ok(h.requests.at(-1).seq>h.requests[1].seq);
});
test('four arrows use the same motion commands as on-screen controls',async()=>{
 const h=harness();for(const [key,l,r] of [['ArrowUp',.65,.65],['ArrowDown',-.65,-.65],['ArrowLeft',-.65,.65],['ArrowRight',.65,-.65]]){
 h.key('keydown',key);await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[l,r]);h.key('keyup',key);await h.flush();
 }
});
test('held forward plus steering changes both motors without dropping throttle; releasing steering restores straight',async()=>{
 const h=harness();vm.runInContext('s.rcManual=true',h.context);
 h.key('keydown','ArrowUp');await h.flush();
 h.key('keydown','ArrowLeft');await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[.65,.8]);
 for(const f of h.intervals.values())f();await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[.65,.8]);
 h.key('keyup','ArrowLeft');await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[.8,.8]);
 h.key('keydown','ArrowRight');await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[.8,.65]);
 h.key('keyup','ArrowRight');await h.flush();h.key('keyup','ArrowUp');await h.flush();
 assert.equal(h.requests.at(-1).action,'release');assert.equal(h.intervals.size,0);
});
test('reverse curves, diagonal pointer controls, keyboard plus touch, and blur stop',async()=>{
 const h=harness();vm.runInContext('s.rcManual=true',h.context);
 h.key('keydown','ArrowDown');await h.flush();h.buttons.left.onpointerdown({button:0,pointerId:1,preventDefault(){}});await h.flush();
 assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[-.65,-.8]);
 h.buttons.right.listeners.pointerup({pointerId:99});assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[-.65,-.8]);
 h.buttons.left.listeners.pointerup({pointerId:1});await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[-.8,-.8]);
 h.key('keyup','ArrowDown');await h.flush();h.buttons.upRight.onpointerdown({button:0,pointerId:2,preventDefault(){}});await h.flush();
 assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[.8,.65]);
 h.windowListeners.blur();assert.equal(h.requests.at(-1).action,'release');assert.equal(h.intervals.size,0);
});
test('opposing keys command zero and do not replace the throttle with a pivot',async()=>{
 const h=harness();h.key('keydown','ArrowUp');await h.flush();h.key('keydown','ArrowDown');await h.flush();
 assert.equal(h.requests.at(-1).action,'release');assert.equal(h.intervals.size,0);
 h.key('keydown','ArrowLeft');await h.flush();assert.equal(h.requests.at(-1).action,'release');
 h.key('keyup','ArrowDown');await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[.65*.8125,.65]);
 h.key('keyup','ArrowLeft');await h.flush();h.key('keyup','ArrowUp');await h.flush();assert.equal(h.requests.at(-1).action,'release');
});
test('multi-touch steering retains throttle when the steering finger is released; cancel stops everything',async()=>{
 const h=harness();vm.runInContext('s.rcManual=true',h.context);
 h.buttons.up.onpointerdown({button:0,pointerId:1,preventDefault(){}});await h.flush();
 h.buttons.left.onpointerdown({button:0,pointerId:2,preventDefault(){}});await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[.65,.8]);
 h.buttons.left.listeners.pointerup({pointerId:2});await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[.8,.8]);
 h.buttons.up.listeners.pointercancel({pointerId:1});await h.flush();assert.equal(h.requests.at(-1).action,'release');assert.equal(h.intervals.size,0);
});
test('no keyboard motion while editing, hidden, disabled or setup dialog is open',()=>{
 const h=harness();h.key('keydown','ArrowUp',{target:{closest:()=>true}});h.doc.hidden=true;h.key('keydown','ArrowUp');h.doc.hidden=false;h.buttons.up.disabled=true;h.key('keydown','ArrowUp');h.buttons.up.disabled=false;h.els.setup.open=true;h.key('keydown','ArrowUp');assert.equal(h.requests.length,0);
});
test('RC keyboard demand is 80% through repeats and all four directions',async()=>{
 const h=harness();vm.runInContext('s.rcManual=true',h.context);
 for(const [key,l,r] of [['ArrowUp',.8,.8],['ArrowDown',-.8,-.8],['ArrowLeft',-.8,.8],['ArrowRight',.8,-.8]]){
  h.key('keydown',key);await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[l,r]);
  for(const f of h.intervals.values())f();await h.flush();assert.deepEqual([h.requests.at(-1).l,h.requests.at(-1).r],[l,r]);
  h.key('keyup',key);await h.flush();assert.equal(h.requests.at(-1).action,'release');
 }
});

test('home confirmation stays nonblocking and sends exactly one stationary confirm action',async()=>{
 const h=harness();vm.runInContext('s.armed=false;s.owner=null',h.context);
 const pending=h.els.confirmMap.onclick();assert.equal(h.els.confirmDialog.open,true);
 assert.equal(h.requests.length,0);h.key('keydown','ArrowUp');assert.equal(h.requests.length,0);
 h.els.confirmDialog.close('yes');await h.flush();assert.deepEqual(h.requests.map(x=>x.action),['confirm-map']);
});
test('closing or hiding confirmation sends no action',async()=>{
 const h=harness();vm.runInContext('s.armed=false;s.owner=null',h.context);
 void h.els.confirmMap.onclick();h.els.confirmDialog.close('cancel');await h.flush();assert.equal(h.requests.length,0);
 void h.els.confirmMap.onclick();h.doc.hidden=true;h.listeners.visibilitychange();await h.flush();assert.equal(h.requests.length,0);
});
test('camera model is viewable while Return Home remains disabled with unknown floor',async()=>{
 const {RobotEngine}=await import('../engine.mjs');
 const {context,doc,els}=harness(),engine=new RobotEngine({send:()=>{},now:()=>0});
 const fake=()=>{};
 const g=new Proxy({},{get:()=>fake});
 const setup=v=>Object.assign(v,{width:700,height:430,append:fake,removeAttribute:fake,getContext:()=>g,setAttribute:fake,replaceChildren:fake,classList:{toggle:fake,add:fake,remove:fake}});
 const get=doc.getElementById;doc.getElementById=id=>setup(get(id));
 doc.createElement=()=>setup({});context.performance={now:()=>0};
 context.input={...engine.state(true),connected:true,phone:{usb:true,board:'RTR_520',parts:[]},markerless:true,mapReady:true,tracking:true,pose:{x:2,z:1,yaw:0},scene:{revision:1,count:8},homeNavigation:{profile:{origin:{x:0,z:0},targets:{home:{x:0,z:0}},radius:5},ready:false,localClear:false}};
 vm.runInContext('s=input;sceneRevision=1;scenePoints=[[1,0,1,65535],[1,1,1,0]];render()',context);
 assert.equal(els.mapHome.disabled,true);assert.equal(els.floorState.textContent,'No live depth');
 els.view3d.onclick();assert.equal(els.spatialView.hidden,false);assert.equal(els.map.hidden,true);
 els.view3d.onclick();assert.equal(els.map.hidden,false);
});
