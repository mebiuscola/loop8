// The 课前问题 workspace (docs/tasks/009-prep-questions-ui.md). Fixed acceptance test.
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
import {openApp,go,waitFor,waitText,click,fill,text,has} from './helpers/app.mjs';

const Q1='In about 200 words, find an example of a fallacy in recent media and explain why it is a fallacy.';
const Q2='Consider: how does framing differ from lying?';
const BB=`Week 8 · Fallacies.\nRead chapter 3.\n${Q1}\n${Q2}\nSubmit by Monday.`;

test('课前问题: find questions, draft with AI, accept a suggestion change by change, edit by hand, finish, go back to a version',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-ui-'));
 const mock=http.createServer(async(req,res)=>{
  let raw='';for await(const c of req)raw+=c;
  const b=JSON.parse(raw),system=b.messages[0].content,input=JSON.parse(b.messages[1].content.split('\n\nFormatting retry')[0]);
  let answer={};
  if(system.includes('Pre-class question finding'))answer={questions:[{text:Q1,quote:Q1},{text:Q2,quote:Q2},{text:'What did the lecturer mean?',quote:'What did the lecturer mean?'}]};
  else if(system.includes('Pre-class answer drafting'))answer={paragraphs:[{english:'Draft one argues the point.',chinese:'初稿一。'},{english:'Draft two gives an example.',chinese:'初稿二。'}],evidence:[],uncertainty:'暂无'};
  else if(system.includes('Pre-class answer discussion')){
   const paras=input.answer.map(p=>({english:p.english,chinese:p.chinese}));
   answer=input.mode==='hints'?{comment:'试着先下定义。'}:{paragraphs:[{english:'Sharper first paragraph argues the point.',chinese:'更清楚的第一段。'},...paras.slice(1),{english:'A new conclusion.',chinese:'新的结论。'}],note:'改了第一段，加了结论。'};
  }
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
  const week=await call('/api/projects',{name:'W8'});
  await call('/api/projects/'+week.id+'/bb',{text:BB});
  const prep=()=>call('/api/projects/'+week.id+'/prep');
  // The answer is edited in place, so its words are in text boxes as well as in the page text.
  const answerHas=(needle,options)=>waitFor(ui,`(()=>{const a=document.querySelector('[aria-label="答案"]');if(!a)return false;const t=a.innerText+'\\n'+[...a.querySelectorAll('textarea')].map(e=>e.value).join('\\n');return t.includes(${JSON.stringify(needle)});})()`,{label:'answer shows '+needle,...options});

  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/'+week.id+'/prep');
  // The workspace is a tab of the week.
  await waitFor(ui,`[...document.querySelectorAll('.topbar nav a')].some(a=>a.textContent.trim()==='课前问题'&&a.getAttribute('aria-current')==='page')`,{label:'课前问题 tab'});

  // 1. Find questions; an invented one is flagged.
  await click(ui,'从课程说明找题');
  await waitText(ui,'find an example of a fallacy','[aria-label="题目清单"]');
  await waitText(ui,'原文中找不到','[aria-label="题目清单"]');
  assert.doesNotMatch(await text(ui,'[aria-label="题目清单"]'),/未作答/,'no unanswered reminders (docs/tasks/039-prep-parts.md)');
  // The first question is open; its sentence can be shown in the description.
  await click(ui,'原文');
  await waitFor(ui,`document.querySelector('mark')?.textContent.includes('find an example of a fallacy')`,{label:'quote highlighted'});

  // 2. Draft with AI: the answer shows each paragraph's source.
  await click(ui,'和 AI 一起起草');
  await answerHas('Draft two gives an example.',{timeout:15000});
  assert.match(await text(ui,'[aria-label="答案"]'),/AI 生成/);
  await waitText(ui,' 词','[aria-label="题目清单"]');
  assert.doesNotMatch(await text(ui,'[aria-label="题目清单"]'),/草稿/,'the list shows no draft state');

  // 3. Discuss: the change shows in the answer and is decided change by change.
  await fill(ui,'想怎么改','Sharpen the first paragraph and add a conclusion.');
  await click(ui,'发送');
  await waitText(ui,'A new conclusion.','[aria-label="答案"]',{timeout:15000});
  await waitText(ui,'讨论中','[aria-label="答案"]');
  assert(await has(ui,'del',/Draft/),'the removed words are struck through');
  await click(ui,'接受');   // first change: the sharper first paragraph
  await waitFor(ui,`!document.querySelector('[aria-label="答案"] del')`,{label:'first change applied'});
  await click(ui,'拒绝');   // second change: the new conclusion
  await waitFor(ui,`!document.querySelector('[aria-label="答案"]').innerText.includes('A new conclusion.')`,{label:'second change rejected'});
  let q=(await prep()).questions[0];
  assert.deepEqual(q.answer.paragraphs.map(p=>p.source),['ai_revised','ai_generated']);
  assert.match(await text(ui,'[aria-label="答案"]'),/AI 修改/);
  // The discussion is kept with the question.
  assert.match(await text(ui,'[aria-label="讨论"]'),/Sharpen the first paragraph/);

  // 4. Edit by hand: the paragraph becomes 我改过.
  await fill(ui,'第 2 段英文','My own example paragraph.');
  await ui.evaluate(`document.querySelector('[aria-label="第 2 段英文"]').blur();true`);
  await waitText(ui,'我改过','[aria-label="答案"]');
  for(let i=0;i<100;i++){q=(await prep()).questions[0];if(q.answer.paragraphs[1].source==='manual')break;await sleep(50);}
  assert.equal(q.answer.paragraphs[1].english,'My own example paragraph.');
  assert.equal(q.answer.paragraphs[1].source,'manual');

  // 5. Finish the answer.
  await click(ui,'定稿');
  await waitText(ui,'已定稿','[aria-label="题目清单"]');
  assert.equal((await prep()).questions[0].final,true);

  // 6. Go back to the first draft from the version history.
  await click(ui,'历史版本');
  await waitText(ui,'AI 起草','dialog');
  await click(ui,'退回到这个版本','dialog button');
  await answerHas('Draft one argues the point.');
  await waitText(ui,' 词','[aria-label="题目清单"]');
  assert.doesNotMatch(await text(ui,'[aria-label="题目清单"]'),/草稿/,'the list shows no draft state');

  // 7. Write the second answer yourself.
  await click(ui,/consider: how does framing/i,'[aria-label="题目清单"] button');
  await click(ui,'自己写');
  await fill(ui,'第 1 段英文','Framing selects; lying asserts what is false.');
  await ui.evaluate(`document.querySelector('[aria-label="第 1 段英文"]').blur();true`);
  for(let i=0;i<100;i++){q=(await prep()).questions[1];if(q.answer.paragraphs.length)break;await sleep(50);}
  assert.deepEqual(q.answer.paragraphs.map(p=>[p.english,p.source]),[['Framing selects; lying asserts what is false.','manual']]);

  // 8. The week page shows the questions' progress under 课前 and links here.
  await go(ui,'/w/'+week.id+'/overview');
  await waitText(ui,'3 部分','main');
  assert.match(await text(ui,'section[aria-label="课前"]'),/课前问题[\s\S]*3 部分/);
  assert(await ui.evaluate(`[...document.querySelectorAll('section[aria-label="课前"] a')].some(a=>a.getAttribute('href').endsWith('/prep'))`));
 }finally{await ui?.close?.();child.kill();mock.close();await rm(data,{recursive:true,force:true}).catch(()=>{});}
});
