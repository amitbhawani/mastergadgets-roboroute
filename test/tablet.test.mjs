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
 e.tracking=false;p.check();assert.equal(poll().active,false);
});
test('front distance and stopped wheels required at grant, stop cancels session',()=>{
 const {p,e,poll,tab}=fixture();poll();e.phone.sonar=null;assert.throws(()=>p.start('mac',{}));
 e.phone.sonar=170;e.phone.rpm=[5,5];assert.throws(()=>p.start('mac',{}));
 e.phone.rpm=[0,0];p.start('mac',{});p.receive({tab,action:'stop'});assert.equal(poll().active,false);
});
