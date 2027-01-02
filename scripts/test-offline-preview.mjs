// Browser acceptance of the exact distributable single-file preview.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const file=path.resolve(process.argv[2]||'dist/RoboRoute-Interactive-Preview.html');
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1440,height:960}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const outbound=[];page.on('request',r=>{if(/^https?:/.test(r.url()))outbound.push(r.url());});
const base=pathToFileURL(file).href;
const screenshot=async name=>{fs.mkdirSync('preview-evidence',{recursive:true});await page.screenshot({path:'preview-evidence/'+name+'.png',fullPage:true});};
try{
 await page.goto(base);await page.waitForFunction(()=>window.demoState?.().homeNavigation?.profile?.targets?.kitchen);
 await page.waitForFunction(()=>!document.getElementById('mapKitchen').disabled);
 await screenshot('01-ready');
 await page.locator('#mapKitchen').click();
 await page.waitForFunction(()=>window.demoState().homeNavigation.active?.kind==='point');
 await page.locator('#simObstacle').click();
 await page.waitForFunction(()=>window.demoState().homeNavigation.active?.replans>0);
 await screenshot('02-detour');
 await page.waitForFunction(()=>/Destination reached/.test(window.demoState().homeNavigation.last?.reason??''),null,{timeout:45000});
 const delivery=await page.evaluate(()=>window.demoState().homeNavigation.last);
 assert.ok(delivery.replans>=1);await screenshot('03-arrived');
 await page.locator('#simObstacle').click();
 await page.waitForFunction(()=>!document.getElementById('mapHome').disabled);
 await page.locator('#mapHome').click();
 await page.waitForFunction(()=>window.demoState().homeNavigation.active?.kind==='point');
 await page.waitForFunction(()=>!window.demoState().homeNavigation.active&&/Destination reached/.test(window.demoState().homeNavigation.last?.reason??''),null,{timeout:45000});
 await screenshot('04-returned');
 const ret=await page.evaluate(()=>window.demoState().homeNavigation.last);
 await page.goto(base+'#forward-camera');await page.reload();
 await page.waitForFunction(()=>window.demoState?.().homeNavigation?.profile);
 assert.equal(await page.locator('#survey').isDisabled(),true);await screenshot('05-forward-camera-limit');
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 console.log(JSON.stringify({delivery,return:ret,forwardCameraBlocked:true,networkRequests:outbound.length},null,2));
}finally{await browser.close();}
