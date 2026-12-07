// Review follow-up for card 018: switching between uploaded and recognised subtitles keeps the
// recording alignment the user set for each, and replacing the recording drops old progress.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {mkdtemp,rm,readdir} from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';
import {wav} from './helpers/wav.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));

test('subtitle switching keeps each file’s alignment; a new recording clears old recognition progress',async()=>{
 const temp=await mkdtemp(path.join(os.tmpdir(),'classroom-asr-switch-')),asrDir=await mkdtemp(path.join(os.tmpdir(),'classroom-asr-c-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:temp,CLASSROOM_ASR_DIR:asrDir,CLASSROOM_ASR_FAKE:'1',PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<100&&!log.includes('http://');i++)await pause(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>{const r=await fetch(base+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const t=await r.text();assert(r.ok,t);return JSON.parse(t);};
  let p=await call('/api/projects',{name:'Switch'});const route='/api/projects/'+p.id,dir=path.join(temp,'classes',p.id);
  const sid=(await call(route+'/sessions',{title:'Lecture'})).session.id;
  const upload=(action,name,bytes)=>fetch(base+route+'/'+action,{method:'POST',headers:{'X-File-Name':encodeURIComponent(name),'X-Session-Id':sid,'X-File-Role':'srt'},body:bytes}).then(r=>r.json());
  p=await upload('upload','Mine.srt','1\n00:00:01,000 --> 00:00:02,000\nMine\n');const mine=p.sessions[0].srtId;
  await upload('audio-upload','a.wav',wav({seconds:6,bursts:[[1,1],[3,1]]}));
  p=await call(route+'/audio-binding',{sessionId:sid,bindCurrent:true,offsetMs:3200});
  await call(route+'/process',{mode:'transcribe',sessionId:sid});
  let task;for(let i=0;i<200;i++){p=await call(route);task=p.tasks['transcribe:'+sid];if(task?.status==='complete')break;await pause(50);}
  assert.equal(task.status,'complete');
  assert.equal(p.sessions[0].audio.offsetMs,3200,'recognition did not touch the uploaded subtitles’ alignment');
  p=await call(route+'/session-srt',{sessionId:sid,fileId:task.result.fileId});
  assert.equal(p.sessions[0].audio.offsetMs,0);assert.equal(p.sessions[0].audio.srtId,task.result.fileId);
  p=await call(route+'/session-srt',{sessionId:sid,fileId:mine});
  assert.equal(p.sessions[0].audio.srtId,mine);assert.equal(p.sessions[0].audio.offsetMs,3200,'switching back restores the user’s offset');
  assert.equal((await readdir(path.join(dir,'Parsed','asr',sid))).length,1);
  p=await upload('audio-upload','b.wav',wav({seconds:4,bursts:[[1,1]]}));
  assert.deepEqual(await readdir(path.join(dir,'Parsed','asr',sid)),[],'progress of the replaced recording is gone');
 }finally{child.kill();await new Promise(r=>child.once('exit',r));await rm(temp,{recursive:true,force:true});await rm(asrDir,{recursive:true,force:true});}
});
