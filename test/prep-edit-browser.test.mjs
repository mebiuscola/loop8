// Editing the 课前问题 list by hand (docs/tasks/026-prep-edit.md). Fixed acceptance test.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {listenSafe} from '../lib/ports.mjs';
import {openApp,waitFor,waitText,click,text} from './helpers/app.mjs';

const PREMISE="Read Said's introduction to Orientalism and answer the following questions:";
const Q1='What does Said mean by "imaginative geography"?',Q2='How does Said connect knowledge and power?',Q3='Is translation ever neutral?';
const BB=`Week 5.\n${PREMISE}\n1. ${Q1}\n2. ${Q2}\n${Q3}`;


test('课前问题 编辑: change a question and its number, move a loose question above the group, delete one; finding again keeps it all',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-edit-ui-'));
 const mock=http.createServer(async(req,res)=>{
  let raw='';for await(const c of req)raw+=c;
  // A group of two questions would come back as one block (docs/tasks/039-prep-parts.md); this test
  // edits questions one by one, so the model puts only the first under the premise.
  const answer={groups:[{premise:PREMISE,quote:PREMISE,readings:[],questions:[{number:'1',text:Q1,quote:'1. '+Q1}]}],questions:[{number:'2',text:Q2,quote:'2. '+Q2},{number:'',text:Q3,quote:Q3}]};
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}));
 });
 await listenSafe(mock);
 await writeFile(path.join(data,'settings.json'),JSON.stringify({baseUrl:'http://127.0.0.1:'+mock.address().port,apiKey:'k',model:'m',contextChars:60000}));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:data,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<300&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>(await fetch(base+url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
  const week=await call('/api/projects',{name:'W5'});
  await call('/api/projects/'+week.id+'/bb',{text:BB});
  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/'+week.id+'/prep');
  const list='[aria-label="题目清单"]';
  await click(ui,'从课程说明找题');
  await waitText(ui,PREMISE,list);
  const prep=()=>call('/api/projects/'+week.id+'/prep');
  const until=async check=>{for(let i=0;i<300;i++){const v=await prep();if(check(v))return v;await sleep(50);}return assert.fail('not saved: '+check);};
  await click(ui,'编辑',list+' button');
  await waitFor(ui,'!!document.querySelector(\'[aria-label="编辑题目清单"]\')');
  // Type into a box and leave it: it is saved.
  const type=(label,index,value)=>ui.evaluate(`(()=>{const e=document.querySelectorAll('[aria-label="编辑题目清单"] [aria-label="${label}"]')[${index}];e.focus();e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.blur();return true;})()`);
  await type('题目',0,'What is imaginative geography?');
  let v=await until(v=>v.questions.some(q=>q.textEdited));
  await type('题号',0,'1a');
  v=await until(v=>v.questions.some(q=>q.number==='1a'));
  await waitText(ui,'原句：',list);
  assert.match(await text(ui,list),/已改/);
  // The loose question moves above the group.
  const q3=v.questions.find(q=>q.text===Q3);
  // On a busy machine the list may still be saving the number edit; click again until the move lands
  // (once the question is at the top, its 上移 button does nothing).
  const moved=v=>v.manualOrder&&v.order[0].questions[0]===q3.id;
  for(let i=0;i<5&&!moved(v);i++){
   await ui.evaluate(`(()=>{const items=[...document.querySelectorAll('[aria-label="编辑题目清单"] li')];const li=items.find(l=>l.querySelector('textarea[aria-label="题目"]').value===${JSON.stringify(Q3)});li.querySelector('[aria-label="上移"]').click();return true;})()`);
   for(let j=0;j<40&&!moved(v=await prep());j++)await sleep(50);
  }
  v=await until(moved);
  // Delete the second question (two steps).
  await ui.evaluate(`(()=>{const items=[...document.querySelectorAll('[aria-label="编辑题目清单"] li')];const li=items.find(l=>l.querySelector('textarea[aria-label="题目"]').value===${JSON.stringify(Q2)});li.querySelector('[aria-label="删除这道题"]').click();return true;})()`);
  await click(ui,'删除','dialog .actions button');
  v=await until(v=>!v.questions.some(q=>q.text===Q2));
  await click(ui,'完成',list+' button');
  await waitFor(ui,'!document.querySelector(\'[aria-label="编辑题目清单"]\')');
  const shown=await text(ui,list);
  assert(shown.indexOf(Q3)<shown.indexOf(PREMISE),'the moved question is shown first');
  assert.match(shown,/What is imaginative geography\?/);
  // Finding again keeps the edit, the deletion and the order.
  const before=v.found;
  await click(ui,'重新找题');
  v=await until(v=>!v.finding&&v.found!==before);
  assert.equal(v.questions.length,2);
  assert(v.questions.some(q=>q.text==='What is imaginative geography?'&&q.number==='1a'));
  assert.equal(v.order[0].questions[0],q3.id);
 }finally{await ui?.close?.();child.kill();mock.close();await rm(data,{recursive:true,force:true}).catch(()=>{});}
});
