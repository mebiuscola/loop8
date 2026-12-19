// 课前问题 grouped under their premise (docs/tasks/010-prep-groups.md). Fixed acceptance test.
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

test('课前问题 grouped: the premise and its reading head the group and the answer, a question moves to 其他问题',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-groups-ui-'));
 const mock=http.createServer(async(req,res)=>{
  let raw='';for await(const c of req)raw+=c;
  const system=JSON.parse(raw).messages[0].content;
  const answer=system.includes('Pre-class question finding')
   ?{groups:[{premise:PREMISE,quote:PREMISE,readings:[{text:"Said's introduction to Orientalism",ref:null}],questions:[{number:'1',text:Q1,quote:'1. '+Q1},{number:'2',text:Q2,quote:'2. '+Q2}]}],questions:[{number:'',text:Q3,quote:Q3}]}
   :{paragraphs:[{english:'Draft.',chinese:'初稿。'}],evidence:[],uncertainty:'暂无'};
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
  await click(ui,'从课程说明找题');
  const list='[aria-label="题目清单"]';
  await waitText(ui,PREMISE,list);
  const shown=await text(ui,list);
  assert.match(shown,/本周没有上传这篇/,'a named reading that is not uploaded is pointed out');
  // One block per part, with no reminder of what is not done yet (docs/tasks/039-prep-parts.md).
  assert.doesNotMatch(shown,/已定稿|未作答/,'no progress or unanswered reminders');
  assert.equal(await ui.evaluate(`document.querySelectorAll('[aria-label="题目清单"] button.item').length`),2,'the two questions of the group are one block');
  assert.match(shown,/其他问题/);
  assert(shown.indexOf(PREMISE)<shown.indexOf('imaginative geography')&&shown.indexOf('imaginative geography')<shown.indexOf('其他问题')&&shown.indexOf('其他问题')<shown.indexOf(Q3),'questions sit under their premise; loose questions come last');
  // The open question shows its premise above it.
  await waitText(ui,PREMISE,'[aria-label="这道题的前提"]');
  assert.match(await text(ui,'[aria-label="答案"]'),/imaginative geography/);
  // Move the first question out of the group.
  await click(ui,'⋯','[aria-label="这道题更多操作"]');
  await click(ui,'移到：其他问题','[role=menuitem]');
  let prep;
  for(let i=0;i<100;i++){prep=await call('/api/projects/'+week.id+'/prep');if(prep.questions.filter(q=>!q.groupId).length===2)break;await sleep(50);}
  assert.equal(prep.questions.filter(q=>!q.groupId).length,2);
 }finally{await ui?.close?.();child.kill();mock.close();await rm(data,{recursive:true,force:true}).catch(()=>{});}
});
