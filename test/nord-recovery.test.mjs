import test from 'node:test';
import assert from 'node:assert/strict';
import {RobotEngine} from '../engine.mjs';
import {RouteStore} from '../route-store.mjs';
import {RoomBook} from '../room-book.mjs';
import {LOCAL_FRAME} from '../local-map-frame.mjs';
import {Tablet} from '../tablet.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
test('iPad after parked recovery needs fresh phone permission, leaves prior passes intact and rejects stale presses', t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-nord-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const book=new RoomBook(dir);book.mapper=true;
 const old=book.create();book.select(old);
 const original=path.join(book.dir,old,'kept.txt');fs.writeFileSync(original,'saved pass');
 let now=0,n=0,command={l:0,r:0};
 const e=new RobotEngine({now:()=>now,store:new RouteStore(path.join(dir,'routes')),book,send:x=>command=x});
 const pad=new Tablet(e,()=>now),tab='a'.repeat(32),mac='b'.repeat(32);
 const checks={physical:true,direction:true,stop:true,loss:true,clearArea:true};
 const poll=()=>pad.receive({tab,action:'poll',preview:true});
 e.newPhone();pad.login();
 function feed(locked,tracking,session='c',x=0){
  now+=100;
  e.report({seq:++n,session:session.repeat(32),phoneModel:'CPH2717',roomMapper:15,
   board:'RTR_520',parts:['v','s','b','wf','wb'],usb:true,enabled:!locked,bumper:locked,localStop:locked,
   bumperCode:'lf',bumperEvents:1,bumperRecent:false,stopReason:locked?'Stopped · Front left (lf)':'',
   sonar:118,sonarSample:n,sonarAge:10,voltage:12.05,voltageAge:12,rpm:[0,0],rpmCaptureMs:now,rpmAge:5,
   tracking,pose:{x,z:0,yaw:0},poseAge:0,poseCaptureMs:now,markerlessSupported:true,persistentRequested:true,
   anchoredPoseSupported:true,mapFrame:LOCAL_FRAME,landmarkState:tracking?'local-tracking':'local-waiting',
   mapNavigationSupported:true,depthSupported:true,depthState:'waiting-fresh-depth',
   directManualSupported:true,rcManualSupported:true,rcPower80Supported:true,autoReconnectSupported:true});
  e.tick();pad.check();return poll();
 }
 for(let i=0;i<10;i++)feed(true,false);
 for(let i=0;i<30;i++)feed(true,true,'d');
 assert.throws(()=>pad.start(mac,checks));assert.equal(command.l,0);
 e.newPhone();
 for(let i=0;i<20;i++)feed(false,true,'d');
 assert.equal(e.state(false).scan.canStart,true);
 pad.start(mac,checks);const ticket=poll().ticket;
 assert.ok(ticket);assert.equal(command.l,0);
 pad.receive({action:'move',dir:'up',seq:1,ticket,tab});feed(false,true,'d',.025);
 assert.ok(command.l>0&&command.l<=.8&&command.r===command.l);
 feed(true,true,'d',.05);assert.equal(command.l,0);assert.equal(pad.active,false);
 assert.throws(()=>pad.receive({action:'move',dir:'up',seq:2,ticket,tab}));
 assert.ok(book.names.includes(old));assert.equal(fs.readFileSync(original,'utf8'),'saved pass');
});
