// Fixed acceptance tests for docs/tasks/020-speaker-labels.md: Lecturer / Student labels from who
// speaks when, by the user's rule; nothing is labelled when no one clearly leads or a cue is unsure.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {mkdtemp,rm,readFile} from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';
import {parseSrt} from '../lib/core.mjs';
import {labelCues,labelled} from '../lib/asr/speakers.mjs';
import {components} from '../lib/asr/catalog.mjs';
import {wav} from './helpers/wav.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const turn=(s,e,speaker)=>({startMs:s*1000,endMs:e*1000,speaker});
const cue=(s,e)=>({startMs:s*1000,endMs:e*1000,text:'words'});

test('the speaker with clearly the most speech is the Lecturer; other clear speakers are Students',()=>{
 const turns=[turn(0,60,0),turn(60,70,1),turn(70,130,0),turn(130,131,2)];
 const {labels,summary}=labelCues([cue(1,5),cue(61,65),cue(58,63),cue(130,131),cue(200,205)],turns);
 assert.deepEqual(labels,['Lecturer','Student',null,null,null],'mixed cue, a 1 s "speaker" and a cue in silence get no label');
 assert.equal(summary.lecturer,true);assert.equal(summary.students,1);assert.equal(summary.speakers,2);assert.equal(summary.labelled,2);
 assert.deepEqual(labelled([cue(1,5),cue(6,7)],['Lecturer',null]).map(c=>c.text),['Lecturer: words','words']);
});

test('when no speaker clearly leads, nothing is labelled',()=>{
 const even=labelCues([cue(1,5),cue(61,65)],[turn(0,60,0),turn(60,110,1)]);
 assert.deepEqual(even.labels,[null,null]);assert.equal(even.summary.lecturer,false);
 const close=labelCues([cue(1,5)],[turn(0,60,0),turn(60,100,1),turn(100,101,2)]);
 assert.deepEqual(close.labels,[null],'60% of speech but not twice the next speaker');
 const one=labelCues([cue(1,5)],[turn(0,60,0)]);
 assert.deepEqual(one.labels,['Lecturer'],'a single speaker is the Lecturer');
 assert.deepEqual(labelCues([cue(1,2)],[]).labels,[null]);
});

test('the speaker models are pinned and need no other download',()=>{
 const c=components('win32','x64').find(x=>x.id==='speakers');
 assert(c.supported);assert.deepEqual(c.files.map(f=>f.path),['segmentation.onnx','embedding.onnx']);
 for(const f of c.files){assert.match(f.sha256,/^[0-9a-f]{64}$/);assert(f.size>1e6);}
});

test('a recognised recording gets Lecturer / Student labels in its subtitles, marked as the machine\'s',async()=>{
 const temp=await mkdtemp(path.join(os.tmpdir(),'classroom-speakers-')),asrDir=await mkdtemp(path.join(os.tmpdir(),'classroom-speakers-asr-'));
 const turns=[turn(0,7,0),turn(7.5,11,1),turn(11,12,0)];
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:temp,CLASSROOM_ASR_DIR:asrDir,CLASSROOM_ASR_FAKE:'1',CLASSROOM_ASR_FAKE_SPEAKERS:JSON.stringify(turns),PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<100&&!log.includes('http://');i++)await pause(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>{const r=await fetch(base+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const text=await r.text();if(!r.ok)throw Error(text);return JSON.parse(text);};
  let p=await call('/api/projects',{name:'Speakers'});const route='/api/projects/'+p.id;
  const sid=(await call(route+'/sessions',{title:'Lecture'})).session.id;
  const r=await fetch(base+route+'/audio-upload',{method:'POST',headers:{'X-File-Name':'Lecture.wav','X-Session-Id':sid},body:wav({seconds:12,bursts:[[1,1.5],[4,2],[8,1]]})});assert(r.ok,await r.text());
  assert.equal((await call('/api/asr')).speakers.installed,false,'the real models are not downloaded here');
  await call(route+'/process',{mode:'transcribe',sessionId:sid});
  let task;for(let i=0;i<400;i++){p=await call(route);task=p.tasks?.['transcribe:'+sid];if(task&&!['queued','running'].includes(task.status))break;await pause(50);}
  assert.equal(task.status,'complete',JSON.stringify(task));
  assert.match(task.stage,/已标出讲师和 1 位学生/);
  const file=p.files.find(f=>f.id===p.sessions.find(s=>s.id===sid).srtId);
  const cues=parseSrt(await readFile(path.join(temp,'classes',p.id,'Source',file.stored),'utf8'));
  assert.deepEqual(cues.map(c=>c.text.split(':')[0]),['Lecturer','Lecturer','Student']);
  assert.equal(file.origin.kind,'asr');assert.equal(file.origin.speakers.lecturer,true);assert.equal(file.origin.speakers.students,1);
 }finally{child.kill();await rm(temp,{recursive:true,force:true});await rm(asrDir,{recursive:true,force:true});}
});
