// Fixed acceptance test for card 018 (docs/tasks/018-transcription-parakeet.md): a class recording
// becomes the class's subtitles through the background task, without touching the original, and a
// paused run continues to the same result.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';
import {parseSrt} from '../lib/core.mjs';
import {wav} from './helpers/wav.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));

test('recognising a class recording: subtitles, alignment, pause and resume, uploaded subtitles kept',async()=>{
 const temp=await mkdtemp(path.join(os.tmpdir(),'classroom-asr-')),asrDir=await mkdtemp(path.join(os.tmpdir(),'classroom-asr-components-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:temp,CLASSROOM_ASR_DIR:asrDir,CLASSROOM_ASR_FAKE:'1',CLASSROOM_ASR_FAKE_DELAY_MS:'150',PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<100&&!log.includes('http://');i++)await pause(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>{const r=await fetch(base+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const text=await r.text();if(!r.ok)throw Object.assign(Error(text),{status:r.status});return JSON.parse(text);};
  let p=await call('/api/projects',{name:'Recognition'});const route='/api/projects/'+p.id,dir=path.join(temp,'classes',p.id);
  const session=async title=>(await call(route+'/sessions',{title})).session;
  const upload=(action,sid,name,bytes)=>fetch(base+route+'/'+action,{method:'POST',headers:{'X-File-Name':encodeURIComponent(name),'X-Session-Id':sid,'X-File-Role':'srt'},body:bytes}).then(async r=>{assert(r.ok,await r.clone().text());return r.json();});
  const finished=async key=>{for(let i=0;i<400;i++){p=await call(route);const t=p.tasks?.[key];if(t&&!['queued','running'].includes(t.status))return t;await pause(50);}throw Error('task did not finish: '+JSON.stringify(p.tasks?.[key]));};
  const srtOf=async sid=>{p=await call(route);const s=p.sessions.find(x=>x.id===sid),f=p.files.find(x=>x.id===s.srtId);return {session:s,file:f,text:await readFile(path.join(dir,'Source',f.stored),'utf8')};};

  const status=await call('/api/asr');
  assert(status.models.some(m=>m.id==='fake'&&!m.missing.length));
  assert(status.models.some(m=>m.id==='parakeet-v3'&&m.missing.length),'the real model still needs downloads');
  assert(status.components.some(c=>c.id==='parakeet-v3'&&c.license==='CC-BY-4.0'&&!c.installed));

  // 1. A class with only a recording: the result becomes its subtitles, aligned to the recording.
  const audio=wav({seconds:12,bursts:[[1,1.5],[4,2],[8,1]]});
  const first=await session('Lecture');
  p=await upload('audio-upload',first.id,'Lecture.wav',audio);
  const audioFile=p.files.find(f=>f.role==='audio'&&f.sessionId===first.id);
  await assert.rejects(call(route+'/process',{mode:'transcribe',sessionId:first.id,model:'nope'}),/没有这个识别模型/);
  await call(route+'/process',{mode:'transcribe',sessionId:first.id});
  let task=await finished('transcribe:'+first.id);
  assert.equal(task.status,'complete',JSON.stringify(task));
  assert.equal(task.result.cues,3);assert.equal(task.result.adopted,true);
  let got=await srtOf(first.id);
  const cues=parseSrt(got.text);
  assert.equal(cues.length,3);
  assert.match(cues[0].text,/^Speech at 1\.0 seconds/);assert.match(cues[1].text,/^Speech at 4\.0 seconds/);
  assert.equal(got.file.origin.kind,'asr');assert.equal(got.file.origin.audioId,audioFile.id);
  assert.match(got.file.name,/自动识别/);
  assert.deepEqual({fileId:got.session.audio.fileId,srtId:got.session.audio.srtId,offsetMs:got.session.audio.offsetMs},{fileId:audioFile.id,srtId:got.file.id,offsetMs:0});
  assert.deepEqual(await readFile(path.join(dir,'Source',audioFile.stored)),audio,'the original recording is unchanged');
  const vtt=await fetch(base+route+'/subtitle-export?id='+got.file.id+'&format=vtt');assert.equal(vtt.status,200);assert.match(await vtt.text(),/^WEBVTT\n\n00:00:01\.000 --> /);
  const txt=await (await fetch(base+route+'/subtitle-export?id='+got.file.id+'&format=txt')).text();assert.equal(txt.split('\n').filter(Boolean).length,3);
  const reference=got.text;

  // 2. Paused after the first segment, continued later: same subtitles, finished segments not redone.
  const second=await session('Seminar');
  await upload('audio-upload',second.id,'Lecture.wav',audio);
  await call(route+'/process',{mode:'transcribe',sessionId:second.id});
  const checkpoint=path.join(dir,'Parsed','asr',second.id);
  for(let i=0;i<200;i++){
   const files=await readdir(checkpoint,{recursive:true}).catch(()=>[]),seg=files.find(f=>f.endsWith('segments.jsonl'));
   if(seg&&(await readFile(path.join(checkpoint,seg),'utf8')).trim())break;
   await pause(20);
  }
  await assert.rejects(upload('audio-upload',second.id,'Other.wav',wav({seconds:2,bursts:[[0,1]]})),/使用|任务/,'the recording cannot change while it is recognised');
  await call(route+'/task-pause',{key:'transcribe:'+second.id});
  task=await finished('transcribe:'+second.id);assert.equal(task.status,'paused');
  const segFile=(await readdir(checkpoint,{recursive:true})).find(f=>f.endsWith('segments.jsonl'));
  const kept=(await readFile(path.join(checkpoint,segFile),'utf8')).trim().split('\n').length;
  assert(kept>=1&&kept<3,'some but not all segments were kept: '+kept);
  await call(route+'/task-resume',{key:'transcribe:'+second.id});
  task=await finished('transcribe:'+second.id);assert.equal(task.status,'complete',JSON.stringify(task));
  got=await srtOf(second.id);
  assert.equal(got.text,reference,'resumed run gives the same subtitles');

  // 3. A class with uploaded subtitles keeps them; the recognised ones can be switched to.
  const third=await session('Discussion');
  p=await upload('upload',third.id,'Mine.srt','1\n00:00:01,000 --> 00:00:02,000\nMy own subtitles\n');
  const mine=p.sessions.find(s=>s.id===third.id).srtId;
  await upload('audio-upload',third.id,'Lecture.wav',audio);
  await call(route+'/process',{mode:'transcribe',sessionId:third.id});
  task=await finished('transcribe:'+third.id);
  assert.equal(task.status,'complete');assert.equal(task.result.adopted,false);
  got=await srtOf(third.id);assert.equal(got.file.id,mine,'uploaded subtitles stay in use');
  p=await call(route+'/session-srt',{sessionId:third.id,fileId:task.result.fileId});
  const switched=p.sessions.find(s=>s.id===third.id);
  assert.equal(switched.srtId,task.result.fileId);assert.equal(switched.audio.srtId,task.result.fileId);assert.equal(switched.audio.offsetMs,0);
  await assert.rejects(call(route+'/session-srt',{sessionId:third.id,fileId:got.file.id+'x'}),/没有这份字幕/);
  p=await call(route+'/session-srt',{sessionId:third.id,fileId:mine});
  assert.equal(p.sessions.find(s=>s.id===third.id).srtId,mine);

  // 4. Without a recording there is nothing to recognise.
  const empty=await session('Empty');
  await assert.rejects(call(route+'/process',{mode:'transcribe',sessionId:empty.id}),/上传录音/);
 }finally{child.kill();await new Promise(r=>child.once('exit',r));await rm(temp,{recursive:true,force:true});await rm(asrDir,{recursive:true,force:true});}
});
