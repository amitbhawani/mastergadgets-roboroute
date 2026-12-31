import test from 'node:test';
import assert from 'node:assert/strict';
import {Grid,CELL,steering,validateRoute} from '../navigation.mjs';
function field(g,blocked=false,t=0){for(let i=-10;i<25;i++)for(let j=-10;j<11;j++)g.add((i+.5)*CELL,(j+.5)*CELL,blocked&&i>=7&&i<=10&&Math.abs(j)<=2?'obstacle':'floor',t);}
test('unknown space is never planned',()=>{const g=new Grid();assert.equal(g.path({x:0,z:0},{x:2,z:0}),null);});
test('known free corridor plans around obstacle, no corner cutting',()=>{const g=new Grid();field(g,true);const a={x:.075,z:.075},b={x:3.075,z:.075},r=g.path(a,b);assert.ok(r);assert.ok(r.some(p=>Math.abs(p.z)>.5));for(const p of r)assert.ok(g.clear(Math.floor(p.x/CELL),Math.floor(p.z/CELL)));});
test('a wall across all observed space is impassable',()=>{const g=new Grid();field(g);for(let j=-10;j<11;j++)g.add(1.5,(j+.5)*CELL,'obstacle',1);assert.equal(g.path({x:.075,z:.075},{x:3.075,z:.075}),null);});
test('obstacle not erased by single sparse floor reading or taught footprint',()=>{const g=new Grid();g.add(.075,.075,'obstacle',0);g.markTraversed({x:.075,z:.075},10);g.add(.075,.075,'floor',600);assert.equal(g.cells.get('0,0').kind,'obstacle');g.add(.075,.075,'floor',800);g.add(.075,.075,'floor',1000);assert.equal(g.cells.get('0,0').kind,'floor');});
test('validated metric poses and steering',()=>{assert.equal(validateRoute([{x:0,z:0,yaw:0},{x:.35,z:0,yaw:0},{x:.7,z:0,yaw:0}]),true);assert.equal(validateRoute([{x:0,z:0,yaw:0},{x:8,z:0,yaw:0},{x:9,z:0,yaw:0}]),false);assert.deepEqual(steering({x:0,z:0,yaw:0},{x:1,z:0}),{l:.65,r:.65});assert.deepEqual(steering({x:0,z:0,yaw:0},{x:0,z:1}),{l:.65,r:-.65});});
