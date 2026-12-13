// Week names are display text: question marks and quotes stay as typed (card 034, design review round 1 P0-3);
// only the folder id is cleaned for the file system.
import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('a new week keeps ? and quotes in its name, and the id stays file-system safe',async()=>{
 const data=await mkdtemp(path.join(os.tmpdir(),'week-name-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:data,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<300&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const name='What Is Comparative Literature? Freud, "The Uncanny"';
  const p=await (await fetch(base+'/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})})).json();
  assert.equal(p.name,name);
  assert.match(p.id,/^Week_[\w\-\u0080-￿]+$/);
  const again=await (await fetch(base+'/api/projects/'+encodeURIComponent(p.id))).json();
  assert.equal(again.name,name);
 }finally{child.kill();await rm(data,{recursive:true,force:true});}
});
