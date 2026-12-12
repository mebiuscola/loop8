// Fixed acceptance tests for docs/tasks/024-asr-versions.md: one recognised version per model and
// recording, versions the class or its script still use are kept, deleting takes two steps, and the
// default model can be chosen.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {mkdtemp,rm,readFile,access} from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';
import {markReplaced,prunable,deletePlan} from '../lib/asr/versions.mjs';
import {wav} from './helpers/wav.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));

const asrFile=(id,model,audioId='a1',extra={})=>({id,role:'srt',sessionId:'s1',origin:{kind:'asr',model,modelName:model,audioId,...extra}});

test('a new recognition replaces older versions of the same model and recording; used ones are kept until free',()=>{
 const files=[asrFile('old','m1'),asrFile('other','m2'),asrFile('oldRecording','m1','a0'),{id:'up',role:'srt',sessionId:'s1'},asrFile('new','m1')];
 const session={id:'s1',srtId:'new',sourceSrtId:'old'};
 assert.deepEqual(markReplaced(files,session,files[4]).map(f=>f.id),['old']);
 assert.equal(files[0].origin.replacedBy,'new');assert.equal(files[1].origin.replacedBy,undefined);
 assert.deepEqual(prunable(files,session,'old'),[],'the current script was made from it');
 assert.deepEqual(prunable(files,{...session,sourceSrtId:'new'},'new').map(f=>f.id),['old']);
 const plan=deletePlan(files,session,files[1],'old');assert.equal(plan.deletable,true);
 assert.equal(deletePlan(files,session,files[3],'old').deletable,false,'an uploaded file stays');
 assert.equal(deletePlan(files,session,files[4],'old').deletable,false,'in use');
 assert.equal(deletePlan(files,session,files[0],'old').deletable,false,'the script was made from it');
});

test('recognised versions: one per model, labels replace the old one, delete in two steps, default model',async()=>{
 const temp=await mkdtemp(path.join(os.tmpdir(),'classroom-versions-')),asrDir=await mkdtemp(path.join(os.tmpdir(),'classroom-versions-asr-'));
 const turns=[{startMs:0,endMs:7000,speaker:0},{startMs:7500,endMs:11000,speaker:1},{startMs:11000,endMs:12000,speaker:0}];
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:temp,CLASSROOM_ASR_DIR:asrDir,CLASSROOM_ASR_FAKE:'1',CLASSROOM_ASR_FAKE_SPEAKERS:JSON.stringify(turns),PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<100&&!log.includes('http://');i++)await pause(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const send=async(url,body)=>{const r=await fetch(base+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});return {ok:r.ok,body:JSON.parse(await r.text())};};
  const call=async(url,body)=>{const r=await send(url,body);if(!r.ok)throw Error(JSON.stringify(r.body));return r.body;};
  let p=await call('/api/projects',{name:'Versions'});const route='/api/projects/'+p.id;
  const sid=(await call(route+'/sessions',{title:'Lecture'})).session.id;
  const r=await fetch(base+route+'/audio-upload',{method:'POST',headers:{'X-File-Name':'Lecture.wav','X-Session-Id':sid},body:wav({seconds:12,bursts:[[1,1.5],[4,2],[8,1]]})});assert(r.ok,await r.text());
  const recognise=async body=>{
   await call(route+'/process',{mode:'transcribe',sessionId:sid,...body});
   let task;for(let i=0;i<400;i++){p=await call(route);task=p.tasks?.['transcribe:'+sid];if(task&&!['queued','running'].includes(task.status))break;await pause(50);}
   assert.equal(task.status,'complete',JSON.stringify(task));return task;
  };
  const session=()=>p.sessions.find(s=>s.id===sid);
  const versions=()=>p.files.filter(f=>f.role==='srt'&&f.sessionId===sid);
  const exists=f=>access(path.join(temp,'classes',p.id,'Source',f.stored)).then(()=>true,()=>false);

  const status=await call('/api/asr');assert.deepEqual(status.models.map(m=>m.id).slice(0,2),['fake','fake-2']);
  await recognise({model:'fake',speakers:false});
  const a=versions()[0];assert.equal(a.origin.model,'fake');assert.equal(a.origin.speakers,undefined,'speaker step skipped');
  await recognise({model:'fake-2',speakers:false});
  const b=versions().find(f=>f.origin.model==='fake-2');
  assert.equal(versions().length,2,'another model is kept beside the first');assert.equal(session().srtId,b.id);

  await recognise({model:'fake',labelOnly:true});
  assert.equal(versions().length,2,'labelling replaced the older fake version');
  const a2=versions().find(f=>f.origin.model==='fake');assert.notEqual(a2.id,a.id);assert.equal(a2.origin.speakers.lecturer,true);
  assert.equal(await exists(a),false,'the replaced file is gone from disk');
  assert.equal(session().srtId,b.id,'labelling a version not in use does not switch');
  assert.match(await readFile(path.join(temp,'classes',p.id,'Source',a2.stored),'utf8'),/Lecturer: /);

  await recognise({model:'fake-2'});
  const b2=versions().find(f=>f.origin.model==='fake-2');assert.notEqual(b2.id,b.id);
  assert.equal(session().srtId,b2.id,'the version in use was replaced, so the new one is used');assert.equal(versions().length,2);

  let plan=await call(route+'/subtitle-delete-plan?file='+b2.id);assert.equal(plan.deletable,false);assert.equal(plan.inUse,true);
  plan=await call(route+'/subtitle-delete-plan?file='+a2.id);assert.equal(plan.deletable,true);
  assert.equal((await send(route+'/subtitle-delete',{fileId:a2.id})).ok,false,'needs confirm');
  assert.equal((await send(route+'/subtitle-delete',{fileId:b2.id,confirm:true})).ok,false,'in use');
  p=await call(route+'/subtitle-delete',{fileId:a2.id,confirm:true});
  assert.deepEqual(versions().map(f=>f.id),[b2.id]);assert.equal(await exists(a2),false);

  const up=await fetch(base+route+'/upload',{method:'POST',headers:{'X-File-Name':'mine.srt','X-File-Role':'srt','X-Session-Id':sid},body:'1\n00:00:01,000 --> 00:00:02,000\nHello\n'});assert(up.ok,await up.text());
  p=await call(route);const mine=versions().find(f=>!f.origin);assert.equal(session().srtId,mine.id);
  assert.equal((await call(route+'/subtitle-delete-plan?file='+mine.id)).deletable,false,'uploaded subtitles are originals');
  await recognise({model:'fake-2',speakers:false});
  assert.equal(session().srtId,mine.id,'uploaded subtitles stay in use');

  assert.equal((await send('/api/asr/default',{model:'nope'})).ok,false);
  assert.equal((await call('/api/asr/default',{model:'fake'})).defaultModel,'fake');
  assert.equal(JSON.parse(await readFile(path.join(asrDir,'preferences.json'),'utf8')).defaultModel,'fake');
  assert.equal((await call('/api/asr/default',{model:'fake-2'})).defaultModel,'fake-2');
  const task=await recognise({fresh:true});assert.equal(task.result.model,'fake-2','no model given: the default');
 }finally{child.kill();await rm(temp,{recursive:true,force:true});await rm(asrDir,{recursive:true,force:true});}
});
