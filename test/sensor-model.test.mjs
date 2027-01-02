import test from 'node:test';
import assert from 'node:assert/strict';
import {SensorWorld,cameraEvidenceStats} from '../sensor-model.mjs';
import {Grid,wrap} from '../navigation.mjs';
import {freshProfile,liveClear,liveSegment} from '../map-first.mjs';
const pose={x:.075,z:.075,yaw:0};
test('realistic camera model never sees behind body or through a wall',()=>{
 const world=new SensorWorld({walls:[{x0:1,x1:1.3,z0:-1.9,z1:1.9}]});
 const pts=world.depth(pose);assert.ok(pts.length>=20);
 assert.ok(pts.every(q=>q[0]>=pose.x+.2));assert.ok(pts.every(q=>q[0]<1.31));
 assert.ok(world.sonar(pose)>=90&&world.sonar(pose)<=100);
 assert.ok(pts.some(q=>q[2]==='obstacle'));assert.ok(cameraEvidenceStats(pose,pts).nearestFloor>.38);
});
test('camera and sonar respond to different geometry; side wall may be outside sonar beam',()=>{
 const world=new SensorWorld({walls:[{x0:.5,x1:1.0,z0:.45,z1:.65}]});
 const forward=world.sonar(pose);
 assert.ok(forward>200);assert.ok(world.depth(pose).some(p=>p[2]==='obstacle'&&p[1]>.4));
 const turn={...pose,yaw:Math.PI/3};assert.ok(world.sonar(turn)<100);
});
test('realistic single forward scan is a physical-acceptance blocker, not a false coverage pass',()=>{
 const world=new SensorWorld(),g=new Grid(.32),p=freshProfile(pose,5);
 g.evidence(world.depth(pose),100);
 assert.equal(liveClear(g,pose,p,new Set(),100),false);
 assert.equal(liveSegment(g,pose,{x:.5,z:.075},p,new Set(),100),false);
 // The model must not invent current floor when the camera cannot see it.
 assert.equal(g.cells.has('-1,0'),false);
});
test('camera observations exclude occluded floor; dynamic wall addition and removal affect sonar',()=>{
 const w=new SensorWorld();assert.ok(w.sonar(pose)>250);
 w.walls=[{x0:.7,x1:.9,z0:-1,z1:1}];assert.ok(w.sonar(pose)<70);assert.ok(w.depth(pose).some(p=>p[2]==='obstacle'));
 w.walls=[];assert.ok(w.sonar(pose)>250);
});
