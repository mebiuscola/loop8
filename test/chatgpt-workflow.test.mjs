import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {access,mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {testPdf} from '../lib/diagnostics.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,go,waitFor,waitText,click,text,pickerOptions} from './helpers/app.mjs';

test('ChatGPT default serves diagnostics, Ask, whole course workflows and isolated page trials',async t=>{
 try{await browserExecutable();}catch{t.skip('No local browser to render the source page');return;}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-siwc-workflow-'));
 const fixture=path.join(dir,'responses-fixture.mjs');
 await writeFile(fixture,`
  import assert from 'node:assert/strict';
  import {writeFile} from 'node:fs/promises';
  import path from 'node:path';
  import {registerHooks} from 'node:module';
  let firstReference=0,secondReference=0;
  registerHooks({load(url,context,next){
   const value=next(url,context);
   if(url.endsWith('/lib/acp-jobs.mjs'))return {...value,source:value.source.toString()
    .replaceAll('Date.now()', '(Date.now()+(globalThis.workflowClockOffset||0))')
    .replace('Math.min(abandonMs,5000)', 'Math.min(abandonMs,20)')};
   if(url.endsWith('/lib/chatgpt-responses.mjs'))return {...value,source:value.source.toString()
    .replace('AbortSignal.timeout(600000)','AbortSignal.timeout(text.includes("TIMEOUT_REFERENCE")?500:600000)')};
   if(!url.endsWith('/lib/chatgpt-plan.mjs'))return value;
   return {...value,source:value.source.toString().replace(
    'request=fetch,vault=windowsVault','request=globalThis.responsesFixture,vault=windowsVault'
   ).replace('const access=()=>write','const access=()=>Promise.resolve("fixture-token"); const realAccess=()=>write')
    .replace('connected:!!record?.accessToken&&(record.expiresAt>Date.now()||!!record.refreshToken)','connected:true')};
  }});
  globalThis.responsesFixture=async(url,options)=>{
   assert.equal(url,'https://api.openai.com/v1/responses');
   assert.equal(options.headers.Authorization,'Bearer fixture-token');
   assert.equal(options.headers.Accept,'text/event-stream');
   const body=JSON.parse(options.body),content=body.input[0].content;
   assert.equal(body.model,'fixture-model');
   assert.equal(body.stream,true);
   assert.equal(body.store,false);
   if(body.text?.format?.type==='json_object')assert(content.some(part=>part.type==='input_text'&&part.text.toLowerCase().includes('json')));
   const image=content.find(part=>part.type==='input_image');
   const prompt=body.instructions,inputText=content[0].text;
   let input;try{input=JSON.parse(inputText);}catch{}
   let text='The course concerns comparison. [R1]';
   if(prompt.includes('plain text connectivity check'))text='OK';
   else if(prompt.includes('This is a connectivity check')){
    assert.equal(body.text.format.type,'json_object');text='{"status":"ok"}';
   }else if(prompt.includes('Read the attached chart only'))text='{"books":7,"notes":4}';
   else if(prompt.includes('Build a compact teaching roadmap')){
    text=JSON.stringify({overview:'Map',pages:input.pages.map(p=>({page:p.page,title:'Classroom',section:'Section',purpose:'Test'})),terms:[]});
   }else if(prompt.includes('PPT whole-deck review'))text='{"terms":[],"changes":[]}';
   else if(prompt.includes('Reconstruct classroom'))text=JSON.stringify({segments:input.cues.map(c=>({speaker:'Lecturer',chapter:'Comparison',english:c.text,cueIds:[c.id]}))});
   else if(prompt.includes('Paragraph translation'))text='{"chinese":"讲稿中文译文。"}';
   else if(prompt.includes('Reference glossary'))text='{"terms":[]}';
   else if(prompt.includes('Reference bilingual translation')){
    const english=input.english??input.items.map(i=>i.english).join(' ');
    if(english.includes('UNOBSERVED_REFERENCE')){
     globalThis.workflowClockOffset=65000;
     await new Promise(resolve=>setTimeout(resolve,100));
     options.signal.throwIfAborted();
    }
    if(english.includes('TIMEOUT_REFERENCE'))return new Response(new ReadableStream({start(stream){
     if(options.signal.aborted)stream.error(options.signal.reason);
     else options.signal.addEventListener('abort',()=>stream.error(options.signal.reason),{once:true});
    }}),{headers:{'content-type':'text/event-stream'}});
    if(english.includes('FIRST_REFERENCE'))assert.equal(++firstReference,1);
    if(english.includes('SECOND_REFERENCE')&&++secondReference===1){
     const stopped=new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));
     await writeFile(path.join(process.env.CLASSROOM_DATA,'reference-started'),'1');
     await stopped;
    }
    text=input.items?JSON.stringify({translations:input.items.map(i=>({id:i.id,chinese:'文献中文译文。'}))}):'{"chinese":"文献中文译文。"}';
   }
   else if(prompt.includes('Deep Dive issue plan'))text='{"issues":["How does comparison work?"]}';
   else if(prompt.includes('Weekly synthesis')||prompt.includes('Deep Dive /'))text='## Analysis\\n\\nA grounded comparison.';
   else if(image){
    assert.match(image.image_url,/^data:image[/]png;base64,/);
    text=JSON.stringify({blocks:[{original:input.nativeText||'Classroom connection test',chinese:'测试课件译文',role:'body'}],
     visuals:[],explanation:'本页说明测试用途。',uncertainties:[]});
   }
   const event=value=>'data: '+JSON.stringify(value)+'\\n\\n';
   return new Response(Buffer.from(event({type:'response.output_text.delta',delta:text})+event({type:'response.completed',response:{status:'completed'}})));
  };
 `);
 let child,base;
 async function startServer(){
  child=spawn(process.execPath,['--import',pathToFileURL(fixture).href,'server.mjs'],{cwd:new URL('..',import.meta.url),
   env:{...process.env,PORT:'0',CLASSROOM_DATA:dir},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let log='';base=null;
  child.stdout.on('data',value=>log+=value);child.stderr.on('data',value=>log+=value);
  for(let i=0;i<200&&!base&&child.exitCode===null;i++){await sleep(25);base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];}
  assert(base,log);
 }
 async function stopServer(){
  if(child?.exitCode===null&&child.signalCode===null){const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;}
 }
 t.after(async()=>{await stopServer();await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:50});});
 await startServer();
 async function request(route,options){
  const response=await fetch(base+route,options),value=await response.json();
  assert(response.ok,JSON.stringify(value));
  return value;
 }
 const post=(route,body)=>request(route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const profile={id:'gpt',name:'Fixture GPT',model:'fixture-model',provider:'chatgpt-plan'};
 await post('/api/settings/editor',{section:'model',profile});
 await post('/api/settings/editor',{section:'model',profile:{id:'api-choice',provider:'api',name:'Vision API',model:'fixture-vision',baseUrl:'http://127.0.0.1:1',apiKey:'fixture'}});
 await post('/api/settings/editor',{section:'model',profile:{id:'acp-choice',provider:'antigravity-acp',name:'Gemini ACP',model:'fixture-flash',acpEntry:'cli',acpExecutable:'C:/Official/agy.exe'}});

 await post('/api/settings/editor',{section:'models',defaultProfileId:'gpt'});
 await post('/api/settings/editor',{section:'routes',modelRoutes:{pptPreview:'gpt'}});
 const project=await post('/api/projects',{name:'Plan workflow'});
 const route='/api/projects/'+project.id;
 await post(route+'/bb',{text:'COMPARISON_BB. The course concerns comparison.'});
 async function wait(id){
  for(let i=0;i<300;i++){
   const job=await request('/api/chatgpt/jobs/'+id);
   if(job.status!=='running'){assert.equal(job.status,'success',job.message);return job;}
   await sleep(30);
  }
  assert.fail('ChatGPT request did not finish');
 }
 for(const kind of ['text','json','vision']){
  const testJob=await post('/api/settings/model-test',{kind,profile});
  assert.equal(testJob.transport,'chatgpt');
  await wait(testJob.id);
 }
 const ask=await wait((await post(route+'/ask',{question:'What does COMPARISON_BB say?',scope:'week'})).chatgptJobId);
 assert.match(ask.result.answer,/course concerns comparison/);
 assert.match(ask.text,/course concerns comparison/);
 assert(ask.phaseHistory.some(item=>item.phase==='submitted'));
 const upload=await request(route+'/upload',{method:'POST',headers:{'x-file-role':'ppt','x-file-name':'Slides.pdf'},body:testPdf()});
 const original=upload.files.at(-1);
 const trial=await wait((await post(route+'/chatgpt-ppt-page',{sourceId:original.id,pageIndex:0})).chatgptJobId);
 assert.equal(trial.result.page.pageIndex,0);
 assert.equal(trial.result.page.sourceHash,original.sha256);
 assert.equal(trial.result.page.paragraphs[0].chinese,'测试课件译文');
 assert.equal(trial.result.page.closeReading,'本页说明测试用途。');
 assert.deepEqual((await request(route)).files,upload.files);
 const ui=await launchRenderer(base,{});
 t.after(()=>ui.close());
 await openApp(ui,'/w/'+encodeURIComponent(project.id)+'/read');
 await waitText(ui,'Slides.pdf','main');
 await click(ui,'⋯','main button[aria-haspopup=menu]');
 await click(ui,'试解析第 1 页…');
 await waitText(ui,'测试课件译文','dialog[open]',{timeout:20000});
 assert.match(await text(ui,'dialog[open]'),/Slides\.pdf · 第 1 页 · 结果只用于查看/);
 assert.deepEqual((await request(route)).files,upload.files,'a trial saves nothing');
 await click(ui,'关闭','dialog[open] button');
 await go(ui,'#/settings');
 await waitText(ui,/ChatGPT 订阅[\s\S]*已连接/,'main');
 assert.equal(await ui.evaluate("(()=>{const card=[...document.querySelectorAll('main section.card')].find(c=>c.querySelector('h2')?.textContent==='ChatGPT 订阅');return [...card.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(t=>/^测试/.test(t)).join(',');})()"),'测试文字,测试 JSON,测试图片');
 await click(ui,'模型分配','.nav button');
 await waitFor(ui,"document.querySelector('#default-model')?.value==='gpt'");
 const choices=[];for(const id of await ui.evaluate("[...document.querySelectorAll('button[id^=route-]:not([id$=-thinking])')].map(b=>b.id)"))choices.push(await pickerOptions(ui,id));
 assert(choices.length>=12,'every function can be assigned: '+choices.length);
 for(const options of choices)for(const profileId of ['gpt','api-choice','acp-choice'])assert(options.includes(profileId));
 await wait((await post(route+'/process',{mode:'preparation'})).chatgptJobId);
 assert.match(await (await fetch(base+route+'/output?scope=preparation&name=PPT_Bilingual_Guide.md')).text(),/测试课件译文/);
 const session=(await post(route+'/sessions',{type:'Lecture',title:'Comparison'})).session;
 await request(route+'/upload',{method:'POST',headers:{'x-file-role':'srt','x-file-name':'Class.srt','x-session-id':session.id},
  body:'1\n00:00:01,000 --> 00:00:06,000\nWe compare two literary texts.\n'});
 await wait((await post(route+'/process',{mode:'session',sessionId:session.id})).chatgptJobId);
 assert.match(await (await fetch(base+route+'/output?scope='+session.id+'&name=Class_Script_Bilingual.md')).text(),/讲稿中文译文/);
 await wait((await post(route+'/process',{mode:'analysis',sessionId:session.id})).chatgptJobId);
 await wait((await post(route+'/process',{mode:'week',sessionIds:[session.id]})).chatgptJobId);
 assert.equal((await request(route)).weekly.selectedSessionIds[0],session.id);
 const reference=(await request(route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Reference.pdf'},body:Buffer.concat([testPdf(),Buffer.from('Reference')])})).files.at(-1);
 await request(route+'/parsed?source='+reference.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([
  ...Array.from({length:12},(_,i)=>({type:'text',page_idx:0,text:'FIRST_REFERENCE Comparative reading reference evidence '+(i+1)+'.'})),
  {type:'text',page_idx:0,text:'SECOND_REFERENCE Another original reference paragraph.'}
 ])});
 // The first 12 paragraphs fill one batch; one batch at a time, so the stop comes after they are saved.
 await post('/api/settings/editor',{section:'advanced',parseConcurrency:1});
 const started=await post(route+'/process',{mode:'reference',sourceId:reference.id}),key='reference:'+reference.id;
 const referenceJob=started.chatgptJobId;
 const marker=path.join(dir,'reference-started');
 for(let i=0;i<200;i++){if(await access(marker).then(()=>true,()=>false))break;await sleep(20);}
 await access(marker);
 await go(ui,'#/w/'+encodeURIComponent(project.id)+'/overview');
 await waitText(ui,'停止翻译','main');
 await ui.evaluate(`document.querySelector('.topbar button[title="后台任务"]').click()`);
 await waitText(ui,'等待模型回复','[role=dialog][aria-label=后台任务]');
 await click(ui,'停止翻译','[role=dialog][aria-label=后台任务] button');
 for(let i=0;i<200;i++){if((await request('/api/chatgpt/jobs/'+referenceJob)).status==='cancelled')break;await sleep(20);}
 assert.equal((await request('/api/chatgpt/jobs/'+referenceJob)).status,'cancelled');
 assert.equal((await request(route+'/reference-reader?source='+reference.id)).summary.completed,12);
 const stopped=(await request(route)).tasks[key];
 assert.equal(stopped.runId,started.tasks[key].runId);
 assert.equal(stopped.started,started.tasks[key].started);
 assert(stopped.finished);
 assert.equal(stopped.endReason,'user_stopped');
 assert.equal(stopped.phase,'translation');
 assert.deepEqual(stopped.progress,{total:13,completed:12,blocked:0,reused:0});
 assert.deepEqual(stopped.models,{referenceTerms:{model:'fixture-model',provider:'chatgpt-plan'},referenceTranslation:{model:'fixture-model',provider:'chatgpt-plan'}});
 assert.equal(stopped.waitingSince,undefined);
 await waitText(ui,'手动停止','main');
 await wait((await post(route+'/process',{mode:'reference',sourceId:reference.id})).chatgptJobId);
 const reader=await request(route+'/reference-reader?source='+reference.id);
 assert.equal(reader.summary.completed,13);
 assert.equal(reader.paragraphs[0].chinese,'文献中文译文。');
 const completed=(await request(route)).tasks[key];
 assert.equal(completed.endReason,'complete');
 assert.equal(completed.previous.runId,stopped.runId);
 assert.deepEqual(completed.progress,{total:13,completed:13,blocked:0,reused:12});
 assert.deepEqual(Object.keys(completed.models),['referenceTranslation'],'saved glossary does not count as a request');
 const uploadReference=async name=>{
  const f=(await request(route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':name+'.pdf'},body:Buffer.concat([testPdf(),Buffer.from(name)])})).files.at(-1);
  await request(route+'/parsed?source='+f.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text:name+' Comparative reading evidence.'}])});
  return f.id;
 };
 const finishedReference=async id=>{
  for(let i=0;i<200;i++){
   const task=(await request(route)).tasks['reference:'+id];
   if(task?.finished)return task;
   await sleep(25);
  }
  assert.fail('reference did not finish');
 };
 const unobserved=await uploadReference('UNOBSERVED_REFERENCE');
 await post(route+'/process',{mode:'reference',sourceId:unobserved});
 // Only project status is refreshed while the fixture advances the job's clock past its old expiry.
 const background=await finishedReference(unobserved);
 assert.equal(background.endReason,'complete');
 assert.equal(background.progress.completed,1);
 const timedOut=await uploadReference('TIMEOUT_REFERENCE');
 await post(route+'/process',{mode:'reference',sourceId:timedOut});
 const timed=await finishedReference(timedOut);
 assert.equal(timed.endReason,'timeout');
 assert.equal(timed.phase,'translation');
 assert.equal(timed.error,'模型请求超时。');
 assert.equal(timed.progress.completed,0);
 assert.equal(timed.models.referenceTranslation.model,'fixture-model');

 const lostId=await uploadReference('RESTART_REFERENCE'),lostKey='reference:'+lostId;
 const saved=await request(route);
 // Simulate the durable snapshot of a task interrupted by an abrupt service exit.
 saved.status='running';
 saved.tasks[lostKey]={...stopped,status:'running',runId:'restart-fixture',finished:undefined,endReason:undefined,waitingSince:new Date().toISOString()};
 await ui.close();
 await stopServer();
 await writeFile(path.join(dir,'classes',project.id,'project.json'),JSON.stringify(saved));
 await startServer();
 const interrupted=(await request(route)).tasks[lostKey];
 assert.equal(interrupted.status,'interrupted');
 assert.equal(interrupted.endReason,'service_interrupted');
 assert.equal(interrupted.started,stopped.started);
 assert.equal(interrupted.waitingSince,undefined);
 assert.equal(interrupted.progress.completed,0,'startup counts the saved checkpoint for this reference');
});
