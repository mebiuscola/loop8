// Follow-ups from the review of 我的笔记 (docs/tasks/015-my-notes.md, 审查意见).
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {notesKey as serverKey,notesMarkdown} from '../lib/notes.mjs';
import {notesKey as browserKey} from '../web/src/lib/notes.ts';

const n=(id,anchor,text='x',updated='2026-12-06T00:00:00Z')=>({id,kind:'note',text,color:'yellow',anchor,created:updated,updated});

test('the server and the page agree on which notes a Deep Dive read',()=>{
 const list=[n('a',{type:'week'}),n('b',{type:'week'},'y','2026-12-07T00:00:00Z')];
 assert.equal(serverKey(list),browserKey(list));
 assert.equal(serverKey([...list].reverse()),serverKey(list),'order does not matter');
 assert.notEqual(serverKey([list[0],{...list[1],updated:'2026-12-08T00:00:00Z'}]),serverKey(list),'an edit changes the key');
 assert.notEqual(serverKey([list[0],n('c',{type:'week'},'y','2026-12-07T00:00:00Z')]),serverKey(list),'one deleted and one added changes the key');
});

test('the export lists each class under its own heading',()=>{
 const p={name:'W',files:[],sessions:[{id:'s1',type:'Lecture',title:'Intro'},{id:'s2',type:'Lecture',title:'Orientalism'}]};
 const md=notesMarkdown(p,[n('a',{type:'session',sessionId:'s1',atMs:0},'one'),n('b',{type:'session',sessionId:'s2',atMs:0},'two')]);
 assert.match(md,/## Lecture · Intro[\s\S]*one[\s\S]*## Lecture · Orientalism[\s\S]*two/);
});

test('a damaged notes file never blocks deleting, and notes alone do not let Ask answer without sources',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-notes-review-')),id='Week_Broken_00000001',folder=path.join(dir,'classes',id);
 await mkdir(path.join(folder,'Source'),{recursive:true});await mkdir(path.join(folder,'Notes'),{recursive:true});
 await writeFile(path.join(folder,'project.json'),JSON.stringify({id,name:'Broken',created:'2026-10-01T00:00:00.000Z',status:'idle',stage:'',files:[],bbText:'',revision:0,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,sessions:[],chat:[]}));
 await writeFile(path.join(folder,'Notes','notes.json'),'{"schema":1,"notes":[{"id":"n-1"');   // cut short
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>{const r=await fetch(base+url,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  const plan=await call('/api/projects/'+id+'/week-delete-plan');
  assert.equal(plan.status,200,JSON.stringify(plan.body));assert.equal(plan.body.notes,0);
  assert.equal((await call('/api/projects/'+id+'/notes')).status,400,'the panel says the notes file cannot be read');
  // A fresh week: a note but no parsed material. Asking still needs the materials first.
  const p=(await call('/api/projects',{name:'Fresh'})).body;
  await call('/api/settings',{baseUrl:'http://127.0.0.1:9/v1',apiKey:'mock',model:'mock'});
  assert.equal((await call('/api/projects/'+p.id+'/notes',{anchor:{type:'week'},text:'my idea'})).status,201);
  const asked=await call('/api/projects/'+p.id+'/ask',{question:'What did the lecturer say?',scope:'week'});
  assert.equal(asked.status,400);assert.match(asked.body.error,/请先生成预习或整理课堂/);
 }finally{child.kill();await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});
