import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {testPdf} from '../lib/diagnostics.mjs';
import {contentHash,manualDocument} from '../lib/materials.mjs';
import {listenSafe} from '../lib/ports.mjs';

async function until(check,label){
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  const result=await check();
  if(result)return result;
  await sleep(30);
 }
 throw Error('Timed out: '+label);
}

async function startServer(t,dir){
 const child=spawn(process.execPath,['server.mjs'],{
  cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},
  windowsHide:true,stdio:['ignore','pipe','pipe']
 });
 let log='';
 child.stdout.on('data',data=>log+=data);
 child.stderr.on('data',data=>log+=data);
 t.after(async()=>{
  if(child.exitCode===null&&child.signalCode===null){
   const exited=once(child,'exit');
   child.kill();
   await exited;
  }
  await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:50});
 });
 return until(()=>{
  assert.equal(child.exitCode,null,log);
  return log.match(/Classroom Local: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
 },'server startup');
}

async function write(dir,name,value){
 const target=path.join(dir,name);
 await mkdir(path.dirname(target),{recursive:true});
 await writeFile(target,value);
}
const writeJson=(dir,name,value)=>write(dir,name,JSON.stringify(value));
const project=(id,fields={})=>({
 id,name:id,created:'2026-11-30T00:00:00.000Z',status:'idle',schemaVersion:2,
 sourceLayoutVersion:1,outputStorageVersion:1,revision:3,materialRevision:2,
 bbText:'Original introduction',files:[],sessions:[],chat:[],tasks:{},...fields
});

async function jsonResponse(response){
 const value=await response.json();
 assert(response.ok,value.error);
 return value;
}

test('reference publishing preserves edits, task acknowledgement and another field of the same file',async t=>{
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-project-writes-'));
 const id='Week_Concurrent',dir=path.join(data,'classes',id),route='/api/projects/'+id;
 const file={id:'ref',name:'Reading.pdf',stored:'Materials/Reading.pdf',role:'reading',parsed:'ref/blocks.json',parseStatus:'ready'};
 const bytes=testPdf(),failed={status:'error',finished:'2026-11-28T00:00:00.000Z',error:'Previous failure'};
 const initial=project(id,{files:[file],tasks:{preparation:failed}});
 await write(dir,'Source/'+file.stored,bytes);
 await writeJson(dir,'Parsed/'+file.parsed,manualDocument('[Reading page 1]\nA paragraph on comparative literature.',file));
 await writeJson(dir,'project.json',initial);

 const held=Promise.withResolvers(),release=Promise.withResolvers();
 const mock=http.createServer(async(req,res)=>{
  let raw='';
  for await(const chunk of req)raw+=chunk;
  const [user]=JSON.parse(raw).messages.at(-1).content.split('\n\n');
  const input=JSON.parse(user);
  let answer={terms:[]};
  if(input.english||Array.isArray(input.items)){
   held.resolve();
   await release.promise;
   answer=Array.isArray(input.items)
    ?{translations:input.items.map(item=>({id:item.id,chinese:'保存的译文'}))}
    :{chinese:'保存的译文'};
  }
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}));
 });
 await listenSafe(mock);
 t.after(async()=>{
  release.resolve();
  mock.closeAllConnections();
  await new Promise(resolve=>mock.close(resolve));
 });
 const base=await startServer(t,data);
 const api=async(url,body)=>jsonResponse(await fetch(base+url,body===undefined?{}:{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)
 }));
 await api('/api/settings',{baseUrl:'http://127.0.0.1:'+mock.address().port+'/v1',apiKey:'mock-only',model:'mock'});
 await api(route+'/process',{mode:'reference',sourceId:file.id});
 await until(async()=>(await api(route)).tasks['reference:ref']?.waitingSince,'model request');
 await Promise.race([held.promise,sleep(15000,undefined,{ref:false}).then(()=>assert.fail('Translation request did not reach the mock'))]);

 // Uploading checks known originals, and fills in the reference's missing hash.
 const uploaded=await jsonResponse(await fetch(base+route+'/upload',{
  method:'POST',headers:{'x-file-name':'New.txt','x-file-role':'bb'},body:'New material'
 }));
 const added=uploaded.files.find(f=>f.name==='New.txt');
 assert(added);
 assert.equal(uploaded.files.find(f=>f.id===file.id).sha256,contentHash(bytes));
 const text='Updated introduction during translation';
 await api(route+'/bb',{text});
 const acknowledgement=await api(route+'/task-dismiss',{key:'preparation'});
 const during=await api(route);
 assert.equal(during.tasks['reference:ref'].status,'running');
 assert.equal(during.files.find(f=>f.id===file.id).referenceTranslation,undefined);

 release.resolve();
 const final=await until(async()=>{
  const current=await api(route);
  const task=current.tasks['reference:ref'];
  assert.notEqual(task.status,'error',task.error);
  return task.status==='complete'&&current;
 },'reference translation completion');
 assert.equal(final.bbText,text);
 assert(final.files.some(f=>f.id===added.id));
 assert.equal(final.tasks.preparation.dismissed,acknowledgement.dismissed);
 assert.equal(final.revision,initial.revision+3);
 assert.equal(final.materialRevision,initial.materialRevision+2);
 const reference=final.files.find(f=>f.id===file.id);
 assert.equal(reference.sha256,contentHash(bytes));
 assert(reference.referenceTranslation.generation);
 const reader=await api(route+'/reference-reader?source=ref');
 assert.deepEqual(reader.summary,{total:1,completed:1,blocked:0});
 assert.equal(reader.paragraphs[0].chinese,'保存的译文');
});

test('startup merges interrupted output transactions, avoids replay, and still accepts old journals',async t=>{
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-project-recovery-'));
 const chat=[{text:'A message added while publishing'}];
 for(const variant of ['merge','applied','legacy']){
  const id='Week_'+variant,dir=path.join(data,'classes',id);
  const base=project(id,{sessions:[{id:'lesson',title:'Original',revision:1}]});
  const next=structuredClone(base);
  next.weekly={generation:'new-output',materialRevision:base.materialRevision};
  next.revision++;
  const latest=structuredClone(variant==='applied'?next:base);
  latest.bbText='Independent edit';
  latest.sessions[0].title='Renamed during output';
  latest.revision+=2;
  latest.chat=chat;
  const journal={stage:'.output-stage-test',old:'.output-old-test',next};
  if(variant!=='legacy')Object.assign(journal,{base,published:{scope:'week',generation:next.weekly.generation}});
  await writeJson(dir,'project.json',latest);
  await writeJson(dir,'.output-transaction.json',journal);
  await write(dir,journal.stage+'/Weekly_Deep_Dive.md','Recovered weekly result');
 }
 const origin=await startServer(t,data);
 for(const variant of ['merge','applied','legacy']){
  const id='Week_'+variant,route=origin+'/api/projects/'+id;
  const saved=await jsonResponse(await fetch(route));
  assert.equal(saved.weekly.generation,'new-output');
  assert.deepEqual(saved.chat,chat);
  assert.equal(saved.bbText,variant==='legacy'?'Original introduction':'Independent edit');
  assert.equal(saved.sessions[0].title,variant==='legacy'?'Original':'Renamed during output');
  assert.equal(saved.revision,variant==='legacy'?4:6);
  const output=await fetch(route+'/output?scope=week&name=Weekly_Deep_Dive.md');
  assert.equal(output.status,200);
  assert.equal(await output.text(),'Recovered weekly result');
  await assert.rejects(readFile(path.join(data,'classes',id,'.output-transaction.json')),{code:'ENOENT'});
 }
});
