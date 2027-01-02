// Read-only authenticated snapshot of the old local server. Never actuates hardware.
import fs from 'node:fs';
import path from 'node:path';
import {createInterface} from 'node:readline/promises';
import {validDraft} from './payload/route-store.mjs';
const target=process.argv[2];if(!target)throw Error('Missing RoboRoute folder.');
const rl=createInterface({input:process.stdin,output:process.stdout});let pin;
try{pin=(await rl.question('Enter the CURRENT three-digit code from the old RoboRoute Terminal: ')).trim();}finally{rl.close();}
if(!/^\d{3}$/.test(pin))throw Error('Expected three digits. The old server remains running.');
const login=await fetch('http://127.0.0.1:8081/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin}),signal:AbortSignal.timeout(4000)});
if(!login.ok)throw Error('Access code rejected. The old server remains running.');
const cookie=login.headers.get('set-cookie')?.split(';')[0];if(!cookie)throw Error('No authenticated session.');
const response=await fetch('http://127.0.0.1:8081/api/state',{headers:{Cookie:cookie},signal:AbortSignal.timeout(4000)});if(!response.ok)throw Error('Cannot read current route draft.');
const s=await response.json();if(!s.live||s.armed||s.cmd?.l!==0||s.cmd?.r!==0||s.mode!=='idle')throw Error('Stop and disarm the robot first. Do not restart the server.');
const d=s.pausedRecord;if(!d){console.log('No unsaved route draft found. Existing saved routes are untouched.');process.exit(0);}
if(s.mapInvalidated||s.persistentFrame!=='mg-home-landmark-v1')throw Error('Draft coordinate frame not confirmed. Do not restart; contact support.');
const backup={format:1,frame:s.persistentFrame,slot:d.slot,version:d.version,points:d.points};
if(!validDraft(backup))throw Error('Draft failed coordinate validation. Do not restart.');
const file=path.join(target,'data','live-routes.json.draft-home-v1');
if(!s.mapConfirmed){
 const old=JSON.parse(fs.readFileSync(file,'utf8'));
 if(!validDraft(old)||old.version!==backup.version||old.slot!==backup.slot||JSON.stringify(old.points)!==JSON.stringify(backup.points))throw Error('Unconfirmed draft differs from its durable checkpoint. Stop; no data changed.');
}
if(fs.existsSync(file))fs.copyFileSync(file,file+'.backup-'+Date.now(),fs.constants.COPYFILE_EXCL);
fs.writeFileSync(file+'.tmp',JSON.stringify(backup),{mode:0o600});fs.renameSync(file+'.tmp',file);
if(!validDraft(JSON.parse(fs.readFileSync(file,'utf8'))))throw Error('Draft readback failed. Do not restart.');
console.log('V'+d.version+' draft backed up locally: '+d.points.length+' verified waypoint(s). No untracked path added.');
