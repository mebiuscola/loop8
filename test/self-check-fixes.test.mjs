// Fixed acceptance test for card 023 (docs/tasks/023-self-check-fixes.md): problems found in the
// self-check after PR 14–18 were merged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {transcribe} from '../lib/asr/transcribe.mjs';
import {speakerTurns} from '../lib/asr/speakers.mjs';
import {wav} from './helpers/wav.mjs';

const pause=ms=>new Promise(r=>setTimeout(r,ms));
function pdf(words){const content='BT /F1 12 Tf 50 700 Td ('+words+') Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];let text='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=Buffer.byteLength(text);text+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(text);}

test('a reading passage with a footnote number can be filed in the concept index, as the reader shows it',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-023-concepts-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await pause(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,value)=>{const r=await fetch(base+url,value===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await r.json();if(!r.ok)throw Error(data.error||JSON.stringify(data));return data;};
  const course=await api('/api/courses',{name:'Gothic'});
  const p=await api('/api/projects',{courseId:course.id,week:1});const route='/api/projects/'+p.id;
  const up=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Reading.pdf'},body:pdf('x')});assert.equal(up.status,201);
  const ref=(await up.json()).files.find(f=>f.role==='reading');
  // MinerU's form of a raised note number (lib/inline-math.mjs); the reader shows "era.¹ They".
  const raw='The uncanny belongs to the modern era. $^{1}$ They returned home at night.';
  assert.equal((await fetch(base+route+'/parsed?source='+ref.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text:raw}])})).status,200);
  const entry=await api('/api/concepts',{type:'concept',name:'uncanny'});
  // Selected in the reader: the footnote number as the reader shows it.
  await api('/api/concepts/'+entry.id+'/hits',{projectId:p.id,anchor:{kind:'reading',sourceId:ref.id,quote:'modern era.¹ They returned',pageIndex:0}});
  // A passage filed while the reader still showed the LaTeX is found as well.
  await api('/api/concepts/'+entry.id+'/hits',{projectId:p.id,anchor:{kind:'reading',sourceId:ref.id,quote:'era. $^{1}$ They',pageIndex:0}});
  const detail=await api('/api/concepts/'+entry.id);
  assert.deepEqual(detail.manual.map(h=>h.status),['found','found']);
  // Excerpts show the text as the reader does, never the LaTeX.
  for(const excerpt of [...detail.hits,...detail.manual].map(h=>h.excerpt)){assert.doesNotMatch(excerpt,/\$\^\{1\}\$/);assert.match(excerpt,/modern era\.¹ They/);}
 }finally{child.kill();await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});

test('a finished recognition does not start the recogniser again (labelling Whisper subtitles)',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-023-asr-'));
 try{
  const audioPath=path.join(dir,'a.wav');await writeFile(audioPath,wav({seconds:4,bursts:[[1,1]]}));
  const checkpoint=path.join(dir,'cp');await mkdir(checkpoint,{recursive:true});
  await writeFile(path.join(checkpoint,'state.json'),JSON.stringify({schema:1,audioSha256:'abc',model:'whisper-turbo',done:true,durationMs:4000}));
  await writeFile(path.join(checkpoint,'segments.jsonl'),JSON.stringify({startMs:1000,endMs:2000,text:'Hello there.'})+'\n');
  let opened=0;
  const engine=async()=>{opened++;throw Error('the recogniser must not start');};
  const result=await transcribe({audioPath,audioSha256:'abc',model:'whisper-turbo',dir:checkpoint,engine});
  assert.equal(opened,0);assert.equal(result.segments.length,1);assert.equal(result.durationMs,4000);
  // Not finished yet: the recogniser is opened once, when it is needed.
  await writeFile(path.join(checkpoint,'state.json'),JSON.stringify({schema:1,audioSha256:'abc',model:'whisper-turbo',done:false}));
  const fake=(await import('../lib/asr/engines/fake.mjs')).createEngine;
  const counted=async()=>{opened++;return fake();};
  const again=await transcribe({audioPath,audioSha256:'abc',model:'whisper-turbo',dir:checkpoint,engine:counted});
  assert.equal(opened,1);assert(again.segments.length>=1);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('the speaker separation process is stopped when the app exits',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-023-speakers-'));
 const killed=[];
 const spawnImpl=()=>{
  const child=new EventEmitter();
  Object.assign(child,{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill(){killed.push(true);setImmediate(()=>{child.emit('exit',null);child.emit('close',null);});return true;}});
  return child;
 };
 try{
  const before=process.listenerCount('exit');
  const running=speakerTurns({file:path.join(dir,'speakers.json'),key:'k',runtimeDir:dir,segmentation:'s',embedding:'e',audioPath:'a',ffmpeg:null,spawnImpl});
  await pause(20);
  assert.equal(process.listenerCount('exit'),before+1,'an exit hook stops the child with the app');
  process.listeners('exit').at(-1)();
  assert.equal(killed.length,1);
  await assert.rejects(running,/区分说话人没有完成/);
  assert.equal(process.listenerCount('exit'),before,'the hook is removed when the child ends');
 }finally{await rm(dir,{recursive:true,force:true});}
});
