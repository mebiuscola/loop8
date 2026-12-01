import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {testPdf} from '../lib/diagnostics.mjs';
import {contentListDocument} from '../lib/materials.mjs';
import {referenceProgress} from '../lib/reference-study.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {go,openApp,waitFor,waitText} from './helpers/app.mjs';

async function until(check,label){
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  const value=await check();
  if(value)return value;
  await sleep(25);
 }
 assert.fail('Timed out: '+label);
}

async function fixture(t){
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-task-state-'));
 let child;
 t.after(async()=>{
  if(child&&child.exitCode===null&&child.signalCode===null){
   const exited=once(child,'exit');
   child.kill();
   await exited;
  }
  await rm(data,{recursive:true,force:true,maxRetries:5,retryDelay:50});
 });
 const write=async(file,value)=>{
  const filename=path.join(data,file);
  await mkdir(path.dirname(filename),{recursive:true});
  await writeFile(filename,value);
 };
 const writeJson=(file,value)=>write(file,JSON.stringify(value));
 const project=(id,fields={})=>({
  id,name:id,created:'2026-12-01T08:00:00.000Z',status:'idle',schemaVersion:2,sourceLayoutVersion:1,
  outputStorageVersion:1,revision:1,materialRevision:1,bbText:'',files:[],sessions:[],chat:[],...fields
 });
 async function start(){
  child=spawn(process.execPath,['--import',new URL('./fixtures/task-state-services.mjs',import.meta.url).href,'server.mjs'],{
   cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:data,PORT:'0',CLASSROOM_TEST_COPY:'1'},
   windowsHide:true,stdio:['ignore','pipe','pipe']
  });
  let log='';
  child.stdout.on('data',chunk=>log+=chunk);
  child.stderr.on('data',chunk=>log+=chunk);
  const origin=await until(()=>{
   assert.equal(child.exitCode,null,log);
   return log.match(/Classroom Local: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
  },'server startup');
  const request=async(url,options)=>{
   const response=await fetch(origin+url,options),value=await response.json();
   assert(response.ok,value.error);
   return value;
  };
  const post=(url,body)=>request(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  return {origin,request,post};
 }
 return {data,write,writeJson,project,start};
}

test('two concurrent PDF parses record independent success and failure',async t=>{
 const {data,write,start}=await fixture(t);
 const {request,post}=await start();
 await post('/api/settings',{mineruToken:'fixture-token',uploadConcurrency:2});
 const {id}=await post('/api/projects',{name:'Parallel PDF parses'});
 const route='/api/projects/'+id;
 async function upload(name){
  const body=Buffer.concat([testPdf(),Buffer.from('% '+name+'\n')]);
  const {files}=await request(route+'/upload',{method:'POST',headers:{'x-file-name':name,'x-file-role':'reading'},body});
  return files.find(f=>f.name===name).id;
 }
 const first=await upload('first.pdf'),second=await upload('second.pdf');
 const firstKey='reading:'+first,secondKey='reading:'+second;
 const parse=sourceId=>post(route+'/process',{mode:'reading',sourceId,engine:'mineru'});
 const firstStart=(await parse(first)).tasks[firstKey];
 assert.equal(firstStart.status,'running');
 const both=await parse(second);
 assert.deepEqual(both.tasks[firstKey],firstStart);
 assert.equal(both.tasks[secondKey].status,'running');
 assert.deepEqual(both.job,{mode:'reading',sourceId:second});

 await write('first.pdf.release','');
 const afterFirst=await until(async()=>{
  const p=await request(route);
  return p.tasks[firstKey].status==='complete'&&p;
 },'first PDF complete');
 assert.equal(afterFirst.status,'running');
 assert.equal(afterFirst.error,'');
 assert.deepEqual(afterFirst.job,{mode:'reading',sourceId:second});
 assert.equal(afterFirst.tasks[secondKey].status,'running');
 assert.equal(afterFirst.files.find(f=>f.id===first).parseStatus,'ready');

 await write('second.pdf.release','');
 const final=await until(async()=>{
  const p=await request(route);
  return p.tasks[secondKey].status==='error'&&p;
 },'second PDF failed');
 assert.deepEqual(final.tasks[firstKey],afterFirst.tasks[firstKey]);
 assert.equal(final.tasks[firstKey].started,firstStart.started);
 assert.equal(final.tasks[secondKey].started,both.tasks[secondKey].started);
 assert.ok(final.tasks[secondKey].finished);
 assert.equal(final.tasks[secondKey].failedStage,both.tasks[secondKey].stage);
 assert.match(final.tasks[secondKey].error,/MinerU 解析失败/);
 assert.equal(final.files.find(f=>f.id===second).parseStatus,'failed');
 assert.equal(final.status,'error');
 assert.equal(final.error,final.tasks[secondKey].error);
 const saved=JSON.parse(await readFile(path.join(data,'classes',id,'project.json'),'utf8'));
 assert.deepEqual(saved.tasks,final.tasks);
 assert.deepEqual(saved.job,{mode:'reading',sourceId:second});
});

test('a PDF result restores its missing task record',async t=>{
 const {write,writeJson,project,start}=await fixture(t);
 const id='Week_MissingTask',root='classes/'+id,route='/api/projects/'+id;
 const file={id:'pdf',name:'first.pdf',stored:'first.pdf',role:'reading',parseStatus:'pending'};
 await write(root+'/Source/'+file.stored,testPdf());
 await writeJson(root+'/project.json',project(id,{files:[file]}));
 const {request,post}=await start();
 await post('/api/settings',{mineruToken:'fixture-token'});
 const started=await post(route+'/process',{mode:'reading',sourceId:file.id,engine:'mineru'});
 const key='reading:'+file.id,startTime=started.tasks[key].started;
 // The fixture keeps MinerU's result pending until the saved task map is removed.
 delete started.tasks;
 await writeJson(root+'/project.json',started);
 await write('first.pdf.release','');
 const final=await until(async()=>{
  const p=await request(route);
  return p.tasks?.[key]?.status==='complete'&&p;
 },'PDF result recorded after the task was lost');
 assert.equal(final.tasks[key].started,startTime);
 assert.ok(final.tasks[key].finished);
 assert.equal(final.files[0].parseStatus,'ready');
 assert.equal(final.status,'done');
});

test('generation reports success from its own record even when the week shows another error',async t=>{
 const {writeJson,project,start}=await fixture(t);
 const id='Week_OwnOutcome',route='/api/projects/'+id;
 // Keep the unrelated failure the most recently ended task, even after this run finishes.
 const failure={status:'error',stage:'PDF 解析未完成',error:'Independent PDF failure',finished:'9999-01-01T00:00:00.000Z'};
 await writeJson('classes/'+id+'/project.json',project(id,{bbText:'Fixture course introduction.',tasks:{'reading:other':failure}}));
 const {request,post}=await start();
 await post('/api/settings/editor',{section:'model',profile:{id:'gpt',name:'Fixture GPT',model:'fixture-model',provider:'chatgpt-plan'}});
 await post('/api/settings/editor',{section:'models',defaultProfileId:'gpt'});
 const started=await post(route+'/process',{mode:'preparation'});
 assert.equal(started.status,'running');
 assert.ok(started.chatgptJobId);
 const job=await until(async()=>{
  const j=await request('/api/chatgpt/jobs/'+started.chatgptJobId);
  return j.status!=='running'&&j;
 },'generation job outcome');
 assert.equal(job.status,'success',job.message);
 const p=await request(route);
 assert.equal(p.status,'error');
 assert.deepEqual(p.tasks['reading:other'],failure);
 assert.equal(p.tasks.preparation.status,'complete');
 assert.equal(p.tasks.preparation.started,started.tasks.preparation.started);
 assert.equal(p.tasks.preparation.parallelSummary.completed,1);
 assert.equal(p.tasks.preparation.parallel,undefined);
 assert.ok(p.preparation.generation);
});

test('startup pauses each running task and restores PDF files and saved translation progress',async t=>{
 const {data,write,writeJson,project,start}=await fixture(t);
 const id='Week_Restart',root='classes/'+id,started='2026-12-01T09:00:00.000Z';
 const ref={id:'ref',name:'Reference.pdf',stored:'Reference.pdf',role:'reading',parsed:'ref/blocks.json',parseStatus:'ready'};
 const fresh={id:'fresh',name:'First parse.pdf',stored:'First parse.pdf',role:'reading',parseStatus:'running',progress:'Uploading'};
 const retry={id:'retry',name:'Reparse.pdf',stored:'Reparse.pdf',role:'reading',parsed:'retry/blocks.json',parseStatus:'running',progress:'Uploading'};
 const srt={id:'subtitles',name:'Lesson.srt',stored:'Lesson.srt',role:'srt',sessionId:'lesson',parseStatus:'ready'};
 const run={status:'running',started,stage:'In progress'};
 const p=project(id,{status:'done',stage:'Previously complete',files:[ref,fresh,retry,srt],
  sessions:[{id:'lesson',type:'Lecture',title:'Restart fixture lesson',revision:1,srtId:srt.id}],
  tasks:{'script:lesson':{...run,runId:'script-run',parallel:{completed:1,total:2}},'reference:ref':{...run,runId:'reference-run',phase:'translation',waitingSince:started,progress:{total:2,completed:0,blocked:0,reused:0}},
   'reading:fresh':{...run},'reading:retry':{...run}}});
 const blocks=contentListDocument([
  {type:'text',text:'The first fixture paragraph.',page_idx:0},
  {type:'text',text:'The second fixture paragraph.',page_idx:1}
 ],ref);
 for(const file of [ref,fresh,retry])await write(root+'/Source/'+file.stored,testPdf());
 await write(root+'/Source/'+srt.stored,'1\n00:00:00,000 --> 00:00:02,000\nFixture speech.\n');
 await writeJson(root+'/Parsed/'+ref.parsed,blocks);
 await writeJson(root+'/Parsed/'+retry.parsed,contentListDocument([{type:'text',text:'Existing parse.',page_idx:0}],retry));
 const {paragraphs}=await referenceProgress(p,ref,path.join(data,root));
 assert.equal(paragraphs.length,2);
 await writeJson(root+'/Parsed/ref/reference-translation.json',{entries:{[paragraphs[0].key]:{chinese:'已保存的译文',status:'complete'}}});
 await writeJson(root+'/project.json',p);
 const {origin,request}=await start();
 const recovered=await request('/api/projects/'+id);
 assert.equal(recovered.status,'interrupted');
 for(const [key,task] of Object.entries(recovered.tasks)){
  assert.equal(task.status,'paused',key);
  assert.equal(task.endReason,'service_interrupted',key);
  assert.equal(task.started,started,key);
  assert.ok(task.paused,key);
  assert.match(task.stage,/已暂停.*可继续/,key);
 }
 assert.deepEqual(recovered.tasks['script:lesson'].parallel,{completed:1,total:2});
 const reference=recovered.tasks['reference:ref'];
 assert.equal(reference.runId,'reference-run');
 assert.equal(reference.waitingSince,undefined);
 assert.deepEqual(reference.progress,{total:2,completed:1,blocked:0,reused:0});
 const restoredFiles=Object.fromEntries(recovered.files.map(f=>[f.id,f]));
 assert.equal(restoredFiles.fresh.parseStatus,'pending');
 assert.equal(restoredFiles.retry.parseStatus,'ready');
 assert.equal(restoredFiles.fresh.progress,undefined);
 assert.equal(restoredFiles.retry.progress,undefined);
 assert.equal(restoredFiles.retry.parsed,retry.parsed);
 const reader=await request('/api/projects/'+id+'/reference-reader?source=ref');
 assert.equal(reader.paragraphs[0].chinese,'已保存的译文');

 await t.test('the classroom shows the pause and offers to continue',async t=>{
  try{await browserExecutable();}catch{t.skip('Browser unavailable');return;}
  const ui=await launchRenderer(origin,{});
  try{
   await openApp(ui,'/w/'+id+'/class/lesson');
   await waitText(ui,'服务重启时已暂停，可继续','main');
   await waitFor(ui,`[...document.querySelectorAll('main button')].some(b=>b.textContent.trim()==='继续'&&!b.disabled)`,
    {label:'enabled continue button'});
  }finally{await ui.close();}
 });
});

test('legacy shared reading keys and week-only statuses still load',async t=>{
 const {writeJson,project,start}=await fixture(t);
 const reading=project('Week_LegacyReading',{tasks:{reading:{status:'error',stage:'旧 PDF 解析未完成',error:'Stored PDF failure'}}});
 const week=project('Week_LegacyWeek',{status:'partial',stage:'旧周状态',warnings:['Stored warning']});
 for(const p of [reading,week])await writeJson('classes/'+p.id+'/project.json',p);
 const {origin,request}=await start();
 const oldReading=await request('/api/projects/'+reading.id);
 assert.deepEqual(oldReading.tasks,reading.tasks);
 assert.deepEqual(oldReading.job,{mode:'reading'});
 assert.equal(oldReading.stage,'旧 PDF 解析未完成');
 const oldWeek=await request('/api/projects/'+week.id);
 assert.equal(oldWeek.tasks,undefined);
 assert.equal(oldWeek.status,week.status);
 assert.equal(oldWeek.stage,week.stage);
 assert.deepEqual(oldWeek.warnings,week.warnings);

 await t.test('the browser displays both legacy weeks and the old reading task',async t=>{
  try{await browserExecutable();}catch{t.skip('Browser unavailable');return;}
  const ui=await launchRenderer(origin,{});
  try{
   await openApp(ui,'/w/'+week.id+'/overview');
   await waitText(ui,week.name,'main');
   await go(ui,'/w/'+reading.id+'/overview');
   await waitText(ui,reading.name,'main');
   await ui.evaluate(`document.querySelector('button[title="后台任务"]').click();true`);
   await waitText(ui,'Stored PDF failure','[role=dialog][aria-label="后台任务"]');
  }finally{await ui.close();}
 });
});
