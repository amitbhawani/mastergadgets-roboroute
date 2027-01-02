import test from 'node:test';
import assert from 'node:assert/strict';
import {Tablet} from '../tablet.mjs';
function fixture(){
 let t=0;
 const e={mode:'idle',tracking:true,mapReady:true,phone:{rpmFresh:true,rpm:[0,0],sonar:151},
  rcFrontProblem(){return null;},startDrive(id,checks,mode){assert.equal(mode,'rc');assert.equal(checks.frontStop,100);this.armed=this.rcManual=true;this.owner=id;},
  releaseOwner(){this.owner=null;},heartbeat(){},manual(id,l,r){this.output=[l,r];},release(){this.output=[0,0];},
  stop(){this.armed=false;this.output=[0,0];}};
 const p=new Tablet(e,()=>t),tab='a'.repeat(32),poll=()=>p.receive({action:'poll',tab});
 return {e,p,tab,poll,tick:d=>{t+=d;p.check();}};
}
test('guest has no arm action, one tablet per session, commands expire and a late move cannot follow release',()=>{
 const {e,p,tab,poll,tick}=fixture();
 assert.equal(poll().active,false);
 assert.throws(()=>p.receive({action:'start',tab,seq:1}));
 assert.throws(()=>p.receive({action:'poll',tab:'c'.repeat(32)}));
 p.start('mac',{});const {ticket}=poll();
 const m={action:'move',tab,ticket,dir:'up',seq:1};
 p.receive(m);assert.deepEqual(e.output,[.8,.8]);
 p.receive({...m,action:'release',seq:3});
 assert.throws(()=>p.receive({...m,seq:2}));assert.deepEqual(e.output,[0,0]);
 tick(460);assert.throws(()=>p.receive({...m,seq:4}));assert.deepEqual(e.output,[0,0]);
 p.receive({...m,ticket:poll().ticket,seq:5});tick(910);
 assert.deepEqual(e.output,[0,0]);assert.equal(poll().active,false);
 p.start('mac',{});assert.throws(()=>p.receive(m));
 e.tracking=false;p.check();assert.equal(poll().waiting,true);tick(660);assert.equal(poll().active,false);
});
test('front distance and stopped wheels required at grant, stop cancels session',()=>{
 const {p,e,poll,tab}=fixture();poll();e.phone.sonar=null;assert.throws(()=>p.start('mac',{}));
 e.phone.sonar=170;e.phone.rpm=[5,5];assert.throws(()=>p.start('mac',{}));
 e.phone.rpm=[0,0];p.start('mac',{});p.receive({tab,action:'stop'});assert.equal(poll().active,false);
});
test('short pose gaps and pause keep the same controller but require fresh input',()=>{
 const {p,e,poll,tab,tick}=fixture();poll();p.start('mac',{});
 const {ticket,generation}=poll();const m={action:'move',tab,ticket,dir:'up',seq:1};
 p.receive(m);e.tracking=false;tick(45);assert.deepEqual(e.output,[0,0]);
 assert.equal(poll().ticket,null);tick(250);e.tracking=true;
 const next=poll();assert.ok(next.active);assert.notEqual(next.generation,generation);
 assert.throws(()=>p.receive({...m,seq:3}));assert.deepEqual(e.output,[0,0]);
 p.receive({...m,seq:4,ticket:next.ticket});assert.deepEqual(e.output,[.8,.8]);
 p.receive({action:'pause',tab,seq:5});assert.deepEqual(e.output,[0,0]);
 assert.throws(()=>p.receive({...m,seq:6,ticket:next.ticket}));
 for(let i=0;i<2000;i++){tick(150);assert.ok(poll().active);}
 assert.deepEqual(e.output,[0,0]);
});
test('preview requires active grant, matching tab and explicit request, and cannot sustain a lease',()=>{
 const {p,e,poll,tab,tick}=fixture();
 const watch=()=>p.receive({action:'poll',tab,preview:true});
 watch();assert.equal(p.cameraAllowed(tab),false);p.start('mac',{});watch();
 assert.equal(p.cameraAllowed(tab),true);assert.equal(p.cameraAllowed('a'),false);
 poll();assert.equal(p.cameraAllowed(tab),false);watch();
 tick(905);assert.equal(p.cameraAllowed(tab),false);assert.equal(e.tabletPreview,false);
 assert.match(poll().reason,/interrupted/);
});
