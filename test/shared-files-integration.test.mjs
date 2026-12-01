import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {json,save} from '../lib/core.mjs';
import {testPdf} from '../lib/diagnostics.mjs';
import {manualDocument} from '../lib/materials.mjs';
import {refreshMaterialInputs} from '../lib/material-inputs.mjs';
import {claimMaterial} from '../lib/material-processing.mjs';
import {publishCurrent,recoverOutputs,outputPath} from '../lib/outputs.mjs';
import {forgetMaterialCache,pipeline,readPipelineCache} from '../lib/pipeline.mjs';
import {mergeProject,rememberProject} from '../lib/project-merge.mjs';
import {buildContext} from '../lib/study.mjs';
import {weeklyState} from '../lib/workflow.mjs';

const deferred=()=>Promise.withResolvers();
const fixtureSettings={uploadConcurrency:2,contextConcurrency:2};
const cacheModel={model:'fixture'};
const input=(sourceId,material)=>JSON.stringify({sourceId,material});
const project=(fields={})=>({id:'Week_Test',name:'Week',files:[],sessions:[],materialRevision:1,...fields});

async function fixture(t){
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-shared-integration-'));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:50}));
 return dir;
}
async function until(check){
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  const found=await check();if(found)return found;
  await sleep(25);
 }
 assert.fail('Timed out waiting for test fixture');
}

test('older context cannot replace a newer material revision',async t=>{
 const dir=await fixture(t),started=deferred(),resume=deferred();
 const common={dir,prompts:{},stage:async()=>{}};
 const old=buildContext(project({bbText:'First introduction'}),fixtureSettings,{
  ...common,model:{async text(){started.resolve();await resume.promise;return 'First notes';}}
 });
 await started.promise;
 try{
  await buildContext(project({bbText:'New introduction',materialRevision:2}),fixtureSettings,{
   ...common,model:{text:async()=>'New notes'}
  });
 }finally{resume.resolve();await old;}
 const context=await json(path.join(dir,'Parsed','context.json'),null);
 assert.equal(context.materialRevision,2);
 assert.match(context.sourceNotes[0],/New notes/);
});

test('publication retains the fingerprint of the parsed content read earlier',async t=>{
 const dir=await fixture(t),f={id:'m1',name:'Reading.pdf',role:'reading',parsed:'m1/blocks.json'};
 const p=project({files:[f]});
 const replace=text=>save(path.join(dir,'Parsed',f.parsed),manualDocument(text,f));
 await replace('Original parsed content');
 await refreshMaterialInputs(p,dir);
 const oldInputs=structuredClone(p.materialInputs);
 const {materialSnapshot}=await buildContext(p,fixtureSettings,{
  dir,prompts:{},stage:async()=>{},model:{async text(_name,_prompt,user){
   assert.match(JSON.parse(user).material,/Original parsed content/);
   await replace('New parsed content');
   p.materialRevision++;
   return 'Still based on the original';
  }}
 });
 await refreshMaterialInputs(p,dir);
 await publishCurrent(p,'week',{'Weekly_Deep_Dive.md':'Analysis'},{
  selectedSessionIds:[],availableSessionIds:[],knownSessionIds:[],sessionInputs:[]
 },{dir,putClass:async()=>{},materialSnapshot});
 assert.deepEqual(p.weekly.materialInputs,oldInputs.sources);
 assert.equal(p.weekly.materialRevision,oldInputs.revision);
 assert.equal(weeklyState(p).stale,true);
});

test('context skips a busy material even when a previous parse exists',async t=>{
 const dir=await fixture(t),f={id:'m1',name:'Reading.pdf',role:'reading',parsed:'m1/blocks.json'};
 const p=project({files:[f]});
 await save(path.join(dir,'Parsed',f.parsed),manualDocument('An older parse',f));
 const release=claimMaterial(dir,f.id,'PDF 解析');
 try{
  const result=await buildContext(p,fixtureSettings,{
   dir,prompts:{},stage:async()=>{},existingOnly:true,model:{text(){assert.fail('Busy content was read');}}
  });
  assert.deepEqual(result.missingMaterials.map(m=>m.id),[f.id]);
  assert.deepEqual(result.materialSnapshot.sources,{});
  assert.match(result.context,/Missing source/);
 }finally{release();}
});

test('the scoped output journal rolls forward without changing any sibling output',async t=>{
 const dir=await fixture(t),p=project({sessions:[{id:'class',revision:1}]});
 const put=async value=>value;
 await publishCurrent(p,'class',{'Class_Script_Bilingual.md':'Script'},{},{dir,putClass:put});
 await publishCurrent(p,'week',{'Weekly_Deep_Dive.md':'Week'},{},{dir,putClass:put});
 await assert.rejects(publishCurrent(p,'class',{'Deep_Dive.md':'Analysis'},{kind:'analysis',merge:true},{
  dir,putClass:async()=>{throw Error('interrupted before saving project');}
 }),/interrupted/);
 const scopeFile=(scope,file)=>readFile(outputPath(dir,p,scope,file),'utf8');
 await recoverOutputs(p,dir,put);
 assert.equal(await scopeFile('class','Deep_Dive.md'),'Analysis');
 assert.equal(await scopeFile('class','Class_Script_Bilingual.md'),'Script');
 assert.equal(await scopeFile('week','Weekly_Deep_Dive.md'),'Week');
 assert(p.sessions[0].analysis.generation);
 await assert.rejects(readFile(path.join(dir,'.output-transaction.json')),{code:'ENOENT'});
});

test('a script based on an earlier project keeps the analysis published while it ran',async t=>{
 const dir=await fixture(t);
 let latest=project({sessions:[{id:'class',generation:'old-script',revision:1,outputRevision:1,artifactStatus:{script:'complete',deepDive:'not_generated'}}]});
 const snapshot=()=>rememberProject(structuredClone(latest));
 const options={dir,getClass:async()=>snapshot(),putClass:async(next,{base})=>{latest=mergeProject(base,next,latest);return latest;}};
 const script=snapshot(),analysis=snapshot();
 const analysisGeneration=await publishCurrent(analysis,'class',{'Deep_Dive.md':'Analysis'},{
  kind:'analysis',merge:true,artifactStatus:{script:'complete',deepDive:'complete'}
 },options);
 await publishCurrent(script,'class',{'Class_Script_Bilingual.md':'New script'},{
  kind:'script',merge:true,analysis:null,artifactStatus:{script:'complete',deepDive:'not_generated'}
 },options);
 const result=latest.sessions[0];
 assert.equal(result.analysis.generation,analysisGeneration);
 assert.equal(result.analysis.scriptGeneration,'old-script');
 assert.equal(result.artifactStatus.deepDive,'complete');
 assert.equal(await readFile(outputPath(dir,latest,'class','Deep_Dive.md'),'utf8'),'Analysis');
});

test('finishing overlapping context runs preserves the other run’s reply',async t=>{
 const dir=await fixture(t);
 const name='构建课程上下文 · Reading 1/1',a=await pipeline(dir,cacheModel,{call:async()=>'A'}),b=await pipeline(dir,cacheModel,{call:async()=>'B'});
 await a.text(name,'rules',input('m1','First revision'));
 await b.text(name,'rules',input('m1','Second revision'));
 await b.finish();
 await a.finish();
 const {entries}=await readPipelineCache(dir);
 assert.deepEqual(Object.values(entries).map(e=>e.output).sort(),['A','B']);
});

test('a material invalidation cannot be undone by an in-flight reply',async t=>{
 const dir=await fixture(t),started=deferred(),resume=deferred();
 const live=await pipeline(dir,cacheModel,{call:async()=>{started.resolve();await resume.promise;return 'Old reply';}});
 const pending=live.text('构建课程上下文 · Reading 1/1','rules',input('m1','Old parse'));
 await started.promise;
 try{await forgetMaterialCache(dir,'m1');}
 finally{resume.resolve();}
 assert.equal(await pending,'Old reply');
 await live.finish();
 assert.deepEqual((await readPipelineCache(dir)).entries,{});
});

test('PDF processing queues conflicting tasks, blocks edits and clears affected model cache',async t=>{
 const dir=await fixture(t);
 const child=spawn(process.execPath,['--import',new URL('./fixtures/task-state-services.mjs',import.meta.url).href,'server.mjs'],{
  cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0',CLASSROOM_TEST_COPY:'1'},
  windowsHide:true,stdio:['ignore','pipe','pipe']
 });
 t.after(async()=>{
  if(child.exitCode!==null||child.signalCode!==null)return;
  const exited=once(child,'exit');child.kill();await exited;
 });
 let log='';
 child.stdout.on('data',chunk=>log+=chunk);
 child.stderr.on('data',chunk=>log+=chunk);
 const origin=await until(()=>{
  assert.equal(child.exitCode,null,log);
  return log.match(/Classroom Local: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
 });
 async function request(url,options,status=200){
  const response=await fetch(origin+url,options),value=await response.json();
  assert.equal(response.status,status,value.error);return value;
 }
 const post=(url,body,status)=>request(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)},status);
 await post('/api/settings',{mineruToken:'fixture-token',model:'fixture',apiKey:'fixture-only',baseUrl:'http://127.0.0.1:1'});
 const {id}=await post('/api/projects',{name:'Shared files'},201),route='/api/projects/'+id;
 const week=path.join(dir,'classes',id);
 const upload=async name=>{
  const {files}=await request(route+'/upload',{
   method:'POST',headers:{'x-file-name':name,'x-file-role':'reading'},
   body:Buffer.concat([testPdf(),Buffer.from('% '+name+'\n')])
  },201);
  return files.find(f=>f.name===name).id;
 };
 const first=await upload('first.pdf'),second=await upload('second.pdf');
 const parse=sourceId=>post(route+'/process',{mode:'reading',sourceId,engine:'mineru'},202);
 const importResult=(sourceId,status)=>request(route+'/parsed?source='+sourceId,{method:'POST',body:'Manual parsed content'},status);
 const seed=async ids=>{
  const model=await pipeline(week,cacheModel,{scope:'materials',call:async(_s,_sys,user)=>JSON.parse(user).sourceId});
  for(const fid of ids)await model.text('构建课程上下文 · Reading 1/1','rules',input(fid,'Parsed contents'));
  model.close();
 };
 const replies=async()=>Object.values((await readPipelineCache(week)).entries).map(e=>e.output).sort();
 await seed([first,second]);
 await parse(first);
 const pausedPdf=await post(route+'/task-pause',{key:'reading:'+first},400);
 assert.match(pausedPdf.error,/PDF 解析不能暂停/);
 const ai=await post(route+'/ai-parse',{sourceId:first},202);
 assert.equal(ai.files.find(f=>f.id===first).aiTask.status,'queued');
 await post(route+'/task-cancel',{key:'ai:'+first},202);
 for(const rejected of [
  ()=>importResult(first,400),
  ()=>post(route+'/ai-partial-import',{sourceId:first,confirm:true},400),
  ()=>post(route+'/ai-cache-clear',{sourceId:first},400),
  ()=>post(route+'/page-cache-clear',{sourceId:first},400),
  ()=>post(route+'/material-role',{sourceId:first,role:'bb'},400),
  ()=>post(route+'/process',{mode:'reading',sourceId:first},400)
 ])assert.match((await rejected()).error,/「PDF 解析 · first\.pdf」/);
 await writeFile(path.join(dir,'first.pdf.release'),'');
 await until(async()=>(await request(route)).tasks['reading:'+first].status==='complete');
 assert.deepEqual(await replies(),[second]);
 await post(route+'/ai-cache-clear',{sourceId:first});
 await seed([first]);
 await importResult(first);
 assert.deepEqual(await replies(),[second]);

 await parse(second);
 assert.match((await importResult(second,400)).error,/「PDF 解析 · second\.pdf」/);
 await writeFile(path.join(dir,'second.pdf.release'),'');
 await until(async()=>(await request(route)).tasks['reading:'+second].status==='error');
 await post(route+'/ai-cache-clear',{sourceId:second});
 assert.deepEqual(await replies(),[second]);
 await seed([first]);
 await post(route+'/material-role',{sourceId:second,role:'bb'});
 assert.deepEqual(await replies(),[first]);

 const third=await upload('third.pdf');
 await parse(third);
 await post(route+'/task-cancel',{key:'reading:'+third},202);
 await until(async()=>(await request(route)).tasks['reading:'+third].status==='cancelled');
 assert.equal((await request(route)).files.find(f=>f.id===third).parseStatus,'pending');
});
