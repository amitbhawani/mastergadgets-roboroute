import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
test('random three-digit login code, lockout after three failures',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboroute-pin-'));const env={...process.env,MG_PORT:'18089',MG_DATA_DIR:dir};delete env.MG_PIN;
 const p=spawn(process.execPath,['server.mjs','--simulate'],{cwd:new URL('..',import.meta.url),env});t.after(()=>{p.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true});});let log='';p.stdout.on('data',c=>log+=c);p.stderr.on('data',c=>log+=c);
 for(let n=0;n<100&&!log.includes('Access code:');n++)await new Promise(r=>setTimeout(r,30));
 const match=log.match(/Access code: (\d{3})\b/);assert.ok(match,log);
 const login=pin=>fetch('http://127.0.0.1:18089/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin})});
 assert.equal((await login(match[1])).status,200);
 for(let n=0;n<3;n++)assert.equal((await login('wrong')).status,401);
 assert.equal((await login(match[1])).status,429);
});
