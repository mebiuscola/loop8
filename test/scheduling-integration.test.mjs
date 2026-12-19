import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {listenSafe} from '../lib/ports.mjs';
import {readPipelineCache} from '../lib/pipeline.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {click,fill,go,openApp,reload,waitFor,waitText} from './helpers/app.mjs';

async function until(check,label){
 const end=Date.now()+10000;
 while(Date.now()<end){const value=await check();if(value)return value;await sleep(20);}
 assert.fail('Timed out: '+label);
}

function modelReply(prompt,input){
 if(prompt.includes('plain text connectivity check'))return 'OK';
 if(prompt.includes('Reconstruct classroom'))return JSON.stringify({segments:input.cues.map(c=>({speaker:'Lecturer',chapter:'Discussion',english:c.text,cueIds:[c.id]}))});
 if(prompt.includes('Paragraph translation'))return '{"chinese":"课堂译文。"}';
 if(input?.page&&input.source==='Fixture.pdf')return JSON.stringify({printedPage:null,status:'complete',blocks:[{kind:'body',text:input.nativeText}],uncertainties:[]});
 if(prompt.includes('Deep Dive issue plan'))return '{"issues":["What does comparison explain?"]}';
 if(prompt.includes('Deep Dive /'))return '## Close analysis\n\nThe evidence supports a close comparison.';
 return 'Fixture course evidence.';
}

async function fixture(t){
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-scheduling-'));
 const requests=[],peak={api:0,acp:0,chatgpt:0},active={api:0,acp:0,chatgpt:0};
 let child,base,hold=()=>false;
 const mock=http.createServer(async(req,res)=>{
  let raw='';
  for await(const chunk of req)raw+=chunk;
  const body=JSON.parse(raw),provider=req.url==='/acp'?'acp':req.url==='/chatgpt'?'chatgpt':'api';
  const [prompt,user]=provider==='acp'?body.text.split('\n\nTask input:\n'):provider==='chatgpt'?[body.instructions,body.input[0].content[0].text]:body.messages.map(m=>m.content);
  const message=Array.isArray(user)?user.find(part=>part.type==='text')?.text:user;
  let input;
  try{input=JSON.parse(message.split('\n\nReturn only the requested JSON value')[0]);}catch{}
  const request={provider,prompt,input,reconstruction:prompt.includes('Reconstruct classroom'),closed:false,release};
  function release(){
   if(res.destroyed||res.writableEnded)return;
   const reply=modelReply(prompt,input);
   if(provider==='acp')return res.end(reply);
   if(provider==='chatgpt'){
    res.setHeader('Content-Type','text/event-stream');
    res.write('data: '+JSON.stringify({type:'response.output_text.delta',delta:reply})+'\n\n');
    return res.end('data: '+JSON.stringify({type:'response.completed',response:{status:'completed'}})+'\n\n');
   }
   res.setHeader('Content-Type','application/json');
   res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:reply}}]}));
  }
  requests.push(request);
  peak[provider]=Math.max(peak[provider],++active[provider]);
  res.on('close',()=>{request.closed=true;active[provider]--;});
  if(!hold(request))release();
 });
 await listenSafe(mock);
 const origin='http://127.0.0.1:'+mock.address().port;
 async function stop(){
  if(child?.exitCode!==null||child.signalCode!==null)return;
  const exited=once(child,'exit');
  child.kill();await exited;
 }
 t.after(async()=>{
  await stop();
  mock.closeAllConnections();await new Promise(resolve=>mock.close(resolve));
  await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:50});
 });
 async function start(){
  child=spawn(process.execPath,['--import',new URL('./fixtures/scheduling-providers.mjs',import.meta.url).href,'server.mjs'],{
   cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,CLASSROOM_TEST_COPY:'1',SCHEDULING_FIXTURE_ORIGIN:origin,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']
  });
  let log='';
  child.stdout.on('data',chunk=>log+=chunk);child.stderr.on('data',chunk=>log+=chunk);
  base=await until(()=>{
   assert.equal(child.exitCode,null,log);
   return log.match(/Classroom Local: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
  },'service startup');
 }
 await start();
 async function call(route,options,status=200){
  const response=await fetch(base+route,options),value=await response.json();
  assert.equal(response.status,status,JSON.stringify(value));
  return value;
 }
 const post=(route,body,status=200)=>call(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},status);
 await post('/api/settings',{baseUrl:origin+'/v1',apiKey:'fixture-only',model:'fixture-api'});
 async function newWeek(name){
  const {id}=await post('/api/projects',{name},201),route='/api/projects/'+id;
  const get=()=>call(route);
  await post(route+'/bb',{text:'The course compares two accounts.'});
  const upload=(role,name,body,sessionId,status=201)=>call(route+'/upload',{method:'POST',headers:{'X-File-Role':role,'X-File-Name':name,...(sessionId?{'X-Session-Id':sessionId}:{})},body},status);
  const srt=(session,text,status)=>upload('srt',session.title+'.srt','1\n00:00:01,000 --> 00:00:04,000\n'+text,session.id,status);
  const session=async title=>{
   const s=(await post(route+'/sessions',{title,type:'Lecture'},201)).session;
   await srt(s,title+' evidence.');
   return s;
  };
  const process=(mode,s,options={})=>post(route+'/process',{mode,sessionId:s?.id,...options},202);
  const control=(action,key,status=202)=>post(route+'/task-'+action,{key},status);
  const task=(key,status)=>until(async()=>{
   const current=(await get()).tasks?.[key];
   if(current?.status==='error'&&status!=='error')assert.fail(JSON.stringify(current));
   return current?.status===status&&current;
  },key+' '+status);
  const output=async(s,name='Class_Script_Bilingual.md')=>{
   const response=await fetch(base+route+'/output?scope='+s.id+'&name='+name);
   assert.equal(response.status,200);
   return response.text();
  };
  return {id,route,get,upload,srt,session,process,control,task,output};
 }
 return {dir,requests,peak,active,get origin(){return base;},hold:predicate=>{hold=predicate;},newWeek,call,post,start,stop,
  waiting:predicate=>until(()=>requests.find(request=>!request.closed&&predicate(request)),'held model request')};
}

const script=s=>'script:'+s.id,analysis=s=>'analysis:'+s.id;
const fromSession=s=>r=>r.reconstruction&&r.input.cues.some(c=>c.text.includes(s.title));

test('browser controls queue, pause, resume and cancel while only locking the task inputs',async t=>{
 try{await browserExecutable();}catch{t.skip('Browser unavailable');return;}
 const host=await fixture(t),week=await host.newWeek('Browser task controls');
 const lecture=await week.session('UI_LECTURE'),scriptKey=script(lecture),analysisKey=analysis(lecture);
 const {files}=await week.upload('reading','Original.pdf','Fixture PDF');
 const original=files.find(f=>f.name==='Original.pdf');
 await host.call(week.route+'/parsed?source='+original.id,{method:'POST',body:'Parsed fixture evidence.'});
 host.hold(fromSession(lecture));
 const ui=await launchRenderer(host.origin,{});
 try{
  const work='/w/'+week.id,lesson=work+'/class/'+lecture.id,dive=work+'/deepdive/'+lecture.id;
  const panel='[role=dialog][aria-label="后台任务"]',panelButton='button[title="后台任务"]';
  const panelRow=(name)=>`[...document.querySelectorAll('${panel} li')].find(row=>row.querySelector('.title')?.textContent.trim().endsWith(${JSON.stringify(' · '+name)}))`;
  const buttonReady=(label,selector='main button',enabled=true)=>waitFor(ui,
   `[...document.querySelectorAll(${JSON.stringify(selector)})].some(b=>b.getClientRects().length&&b.textContent.trim()===${JSON.stringify(label)}&&b.disabled===${!enabled})`,{label});
  await openApp(ui,lesson);
  await click(ui,'生成讲稿','main button');
  const sent=await host.waiting(fromSession(lecture));
  await go(ui,dive);
  await click(ui,'生成本节 Deep Dive','main button');
  await week.task(analysisKey,'queued');
  await waitText(ui,'排队中：等「讲稿 · UI_LECTURE」完成','main');
  await click(ui,'取消排队','main button');
  await buttonReady('生成本节 Deep Dive');
  assert.equal((await week.get()).tasks[analysisKey],undefined);

  await click(ui,'生成本节 Deep Dive','main button');
  await buttonReady('取消排队');
  await go(ui,lesson);
  await click(ui,'暂停','main button');
  await buttonReady('正在暂停…','main button',false);
  assert.equal(sent.closed,false,'a sent reply can finish after pause is requested');
  sent.release();
  await week.task(scriptKey,'paused');
  await waitText(ui,'已暂停','main');
  await buttonReady('继续');
  await buttonReady('取消');
  await waitFor(ui,`document.querySelector('${panelButton}').getAttribute('aria-label').includes('1 个任务排队中 · 1 个任务已暂停')`);
  await click(ui,/排队中[\s\S]*已暂停/,panelButton);
  await waitFor(ui,`(${panelRow('讲稿 · 讲座 · UI_LECTURE')})?.innerText.includes('已暂停')&&(${panelRow('本节 Deep Dive · 讲座 · UI_LECTURE')})?.innerText.includes('排队中')`);
  await buttonReady('继续',panel+' button');
  await click(ui,'取消排队',panel+' button');
  await waitFor(ui,`!(${panelRow('本节 Deep Dive · 讲座 · UI_LECTURE')})`);
  await click(ui,/已暂停/,panelButton);

  // Card 034: subtitle and recording uploads live in the 录音和字幕 strip; locked while the script task holds them.
  await buttonReady('上传','section[aria-label=录音和字幕] button[aria-haspopup=menu]',false);
  await go(ui,work+'/overview');
  const locked='「讲稿 · 讲座 · UI_LECTURE」使用中（已暂停）';
  await waitText(ui,locked,'main');
  await waitFor(ui,`[...document.querySelectorAll('main small')].some(node=>node.innerText===${JSON.stringify(locked)}&&node.parentElement.innerText.includes('课程说明（Blackboard 文字）'))`);
  await buttonReady('编辑','main button',false);
  await click(ui,'⋯','main button[aria-label="更多 · Original.pdf"]');
  await buttonReady('更换解析结果…','main [role=menuitem]',false);
  await buttonReady('删除材料…','main [role=menuitem]',false);
  await buttonReady('清理页面缓存','main [role=menuitem]',false);
  await buttonReady('课件','main [role=menuitemradio]',false);
  await click(ui,'⋯','main button[aria-label="更多 · UI_LECTURE"]');
  await buttonReady('删除这节课…','[role=menu] [role=menuitem]',false);
  await click(ui,'⋯','main button[aria-label="本周更多操作"]');
  await buttonReady('删除整周…','[role=menu] [role=menuitem]',false);
  await waitText(ui,'结束相关任务后才能删除','[role=menu]');
  await buttonReady('添加文件');
  await ui.evaluate(`(()=>{const overview=document.querySelector('[aria-label="本周"]'),files=new DataTransfer();
   files.items.add(new File(['New fixture evidence'],'New material.txt'));
   overview.dispatchEvent(new DragEvent('drop',{dataTransfer:files,bubbles:true}));return true;})()`);
  await click(ui,'上传','dialog[open] button');
  await waitText(ui,'New material.txt','main');

  await click(ui,/已暂停/,panelButton);
  await click(ui,'继续',panel+' button');
  await week.task(scriptKey,'complete');
  assert.equal(host.requests.filter(fromSession(lecture)).length,1,'resume reuses the cached model reply');
  await go(ui,lesson);
  await waitText(ui,'课堂译文。','main');
  const previous=await week.output(lecture);
  await week.srt(lecture,'UI_LECTURE replacement evidence.');
  await click(ui,'更新讲稿','main button');
  await host.waiting(fromSession(lecture));
  await click(ui,'取消','main button');
  await week.task(scriptKey,'cancelled');
  await waitText(ui,'已取消','main');
  await waitText(ui,'课堂译文。','main');
  assert.equal(await week.output(lecture),previous);
  await ui.evaluate(`document.querySelector(${JSON.stringify(panelButton)}).click();true`);
  await waitText(ui,'已取消',panel);
  await click(ui,'知道了',panel+' button');
  await waitText(ui,'没有正在运行或需要处理的任务。',panel);
 }finally{await ui.close();}
});

test('browser persists both provider limits from Advanced settings',async t=>{
 try{await browserExecutable();}catch{t.skip('Browser unavailable');return;}
 const host=await fixture(t),ui=await launchRenderer(host.origin,{});
 try{
  await openApp(ui,'/settings');
  await click(ui,'高级','main button');
  const labels=['Antigravity 同时请求数','ChatGPT 同时请求数'];
  const values=async()=>{
   await waitFor(ui,"[...document.querySelectorAll('main label')].some(l=>l.textContent.includes('ChatGPT 同时请求数'))");
   return ui.evaluate(`${JSON.stringify(labels)}.map(name=>{const select=[...document.querySelectorAll('main label')]
    .find(label=>label.textContent.trim().startsWith(name)).querySelector('select');return {value:select.value,options:[...select.options].map(o=>o.value)};})`);
  };
  assert.deepEqual(await values(),[{value:'2',options:['1','2']},{value:'2',options:['1','2','3','4','5']}]);
  await waitText(ui,'要超过 2，需先有 Google 官方说明。','main');
  await waitText(ui,'最多 5','main');
  await fill(ui,labels[0],'1');await fill(ui,labels[1],'5');
  await click(ui,'保存','main button');
  await waitText(ui,'已保存','main');
  const settings=await host.call('/api/settings/editor');
  assert.deepEqual([settings.acpConcurrency,settings.chatgptConcurrency],[1,5]);
  await reload(ui);
  assert.deepEqual(await values(),[{value:'1',options:['1','2']},{value:'5',options:['1','2','3','4','5']}]);
 }finally{await ui.close();}
});

test('two scripts run together and their dependent Deep Dive queues in order',async t=>{
 const host=await fixture(t),week=await host.newWeek('Parallel classes');
 const lecture=await week.session('LECTURE_ONLY'),seminar=await week.session('SEMINAR_ONLY');
 host.hold(r=>r.reconstruction);
 const results=await Promise.all([week.process('session',lecture),week.process('session',seminar)]);
 assert.equal(results[0].tasks[script(lecture)].status,'running');
 assert.equal(results[1].tasks[script(seminar)].status,'running');
 const [first,second]=await Promise.all([host.waiting(fromSession(lecture)),host.waiting(fromSession(seminar))]);
 const queued=(await week.process('analysis',lecture)).tasks[analysis(lecture)];
 assert.equal(queued.status,'queued');assert.match(queued.stage,/讲稿 · LECTURE_ONLY/);
 const duplicate=await host.post(week.route+'/process',{mode:'analysis',sessionId:lecture.id},400);
 assert.match(duplicate.error,/排队中/);
 second.release();
 await week.task(script(seminar),'complete');
 assert.equal((await week.get()).tasks[analysis(lecture)].status,'queued');
 first.release();
 const prior=await week.task(analysis(lecture),'complete');
 assert.match(await week.output(lecture,'Deep_Dive.md'),/close comparison/);
 assert.match(await week.output(lecture),/LECTURE_ONLY/);
 assert.doesNotMatch(await week.output(lecture),/SEMINAR_ONLY/);
 assert.match(await week.output(seminar),/SEMINAR_ONLY/);

 await week.process('session',lecture,{fresh:true});
 const rerun=await host.waiting(fromSession(lecture));
 assert.equal((await week.process('analysis',lecture)).tasks[analysis(lecture)].status,'queued');
 await week.control('cancel',analysis(lecture));
 assert.deepEqual((await week.get()).tasks[analysis(lecture)],prior);
 rerun.release();
 await week.task(script(lecture),'complete');
});

test('pause drains replies into the cache, keeps inputs locked and resumes without paying twice',async t=>{
 const host=await fixture(t),week=await host.newWeek('Pause and cancel');
 const lecture=await week.session('LOCKED_CLASS'),key=script(lecture);
 const uploaded=await week.upload('reading','Original.pdf','Original fixture');
 const file=uploaded.files.find(f=>f.name==='Original.pdf');
 await host.call(week.route+'/parsed?source='+file.id,{method:'POST',body:'Parsed fixture evidence.'});
 host.hold(fromSession(lecture));
 await week.process('session',lecture);
 const request=await host.waiting(fromSession(lecture));
 const edits=async status=>{
  const options={sourceId:file.id};
  for(const result of [
   await host.post(week.route+'/material-delete',{...options,confirm:true},status),
   await host.post(week.route+'/material-role',{...options,role:'bb'},status),
   await host.call(week.route+'/parsed?source='+file.id,{method:'POST',body:'replacement parse'},status),
   await host.post(week.route+'/bb',{text:'Changed course notes.'},status),
   await week.srt(lecture,'Replacement subtitle',status)
  ])assert.match(result.error,/讲稿 · LOCKED_CLASS/);
 };
 await edits(400);
 await week.control('pause',key);
 assert.equal(request.closed,false,'a sent request is allowed to finish');
 assert.equal((await week.get()).tasks[key].status,'running');
 request.release();
 const paused=await week.task(key,'paused');
 assert.equal(paused.endReason,'user_paused');assert.ok(paused.paused);
 const cache=await readPipelineCache(path.join(host.dir,'classes',week.id));
 assert(Object.values(cache.entries).some(e=>e.output?.segments?.some(s=>s.english.includes('LOCKED_CLASS'))));
 const count=host.requests.length;
 await edits(400);
 const extra=await week.upload('reading','Later.pdf','New material');
 const later=extra.files.find(f=>f.name==='Later.pdf');
 await host.post(week.route+'/material-role',{sourceId:later.id,role:'bb'});
 await host.post(week.route+'/material-delete',{sourceId:later.id,confirm:true});
 await host.post(week.route+'/week-rename',{name:'Renamed pause test'});
 await host.post(week.route+'/session-rename',{sessionId:lecture.id,title:'Renamed classroom'});
 assert.equal(host.requests.length,count,'pausing prevents any further model requests');
 await week.control('resume',key);
 await week.task(key,'complete');
 assert.equal(host.requests.filter(fromSession(lecture)).length,1,'resume reuses the completed reply');
 const previous=await week.output(lecture);
 assert.match(previous,/Renamed pause test · Lecture: Renamed classroom/);

 await week.process('session',lecture,{fresh:true});
 await host.waiting(fromSession(lecture));
 await week.control('cancel',key);
 assert.equal((await week.task(key,'cancelled')).endReason,'user_cancelled');
 assert.equal(await week.output(lecture),previous);
 await host.post(week.route+'/bb',{text:'Changed course notes.'});
 await week.srt(lecture,'Replacement subtitle');
 await host.post(week.route+'/material-role',{sourceId:file.id,role:'bb'});
 await host.post(week.route+'/material-delete',{sourceId:file.id,confirm:true});
});

test('Antigravity and ChatGPT have separate shared limits across tasks, testing and Ask',async t=>{
 const host=await fixture(t),week=await host.newWeek('Provider ceilings');
 const acpExecutable=path.join(host.dir,'agy.exe');
 await writeFile(acpExecutable,'ACP fixture executable placeholder');
 const profiles=[
  {id:'acp',name:'Fixture ACP',model:'mock-gemini',provider:'antigravity-acp',acpEntry:'cli',acpExecutable},
  {id:'gpt',name:'Fixture GPT',model:'fixture-gpt',provider:'chatgpt-plan'},
  {id:'api',name:'Fixture API',model:'fixture-api',provider:'api',baseUrl:(await host.call('/api/settings')).baseUrl,apiKey:'fixture-api'}
 ];
 for(const profile of profiles)await host.post('/api/settings/editor',{section:'model',profile});
 await host.post('/api/settings/editor',{section:'models',defaultProfileId:'api'});
 await host.post('/api/settings/editor',{section:'routes',modelRoutes:{classroom:'acp',transcriptTranslation:'gpt',qa:'gpt'}});
 await host.post('/api/settings/editor',{section:'advanced',parseConcurrency:1});
 const classrooms=[];
 for(const title of ['FIRST_CLASS','SECOND_CLASS','WAITING_CLASS'])classrooms.push(await week.session(title));
 host.hold(r=>r.provider!=='api');
 for(const s of classrooms)await week.process('session',s);
 const check=(profile)=>host.post('/api/settings/model-test',{kind:'text',profile},202);
 const gptJobs=await Promise.all([check(profiles[1]),check(profiles[1]),check(profiles[1])]);
 const acpCheck=await check(profiles[0]);
 const ask=await host.post(week.route+'/ask',{question:'What does the evidence say?'},202);
 await until(async()=>{
  const project=await week.get();
  for(const s of classrooms)assert.notEqual(project.tasks[script(s)].status,'error',project.tasks[script(s)].error);
  const job=await host.call('/api/acp/jobs/'+acpCheck.id);
  assert.notEqual(job.status,'error',job.message);
  return host.active.acp===2&&host.active.chatgpt===2;
 },'both providers have two simultaneous requests');
 await week.control('pause',script(classrooms[2]));
 await week.task(script(classrooms[2]),'paused');
 assert.equal(host.requests.filter(fromSession(classrooms[2])).length,0,'pausing withdraws a request waiting for an ACP slot');
 const locked=await host.post('/api/acp/connect',{action:'login',profileId:'acp'},400);
 assert.match(locked.error,/正在运行的 ACP 请求/);
 host.hold(()=>false);
 for(const request of host.requests)request.release();
 await week.control('resume',script(classrooms[2]));
 for(const s of classrooms)await week.task(script(s),'complete');
 for(const [provider,id] of [['acp',acpCheck.id],...gptJobs.map(j=>['chatgpt',j.id]),['chatgpt',ask.chatgptJobId]]){
  await until(async()=>{
   const job=await host.call('/api/'+provider+'/jobs/'+id);
   if(job.status==='running')return false;
   assert.equal(job.status,'success',job.message);return true;
  },provider+' '+id);
 }
 assert.equal(host.peak.acp,2);
 assert.equal(host.peak.chatgpt,2);
 const invalid=await host.post('/api/settings/editor',{section:'advanced',chatgptConcurrency:6},400);
 assert.match(invalid.error,/1.*5/);
 const invalidAcp=await host.post('/api/settings/editor',{section:'advanced',acpConcurrency:3},400);
 assert.match(invalidAcp.error,/1.*2/);
 await host.post('/api/settings/editor',{section:'advanced',acpConcurrency:1,chatgptConcurrency:1});
 host.hold(r=>r.provider!=='api');
 await Promise.all([check(profiles[0]),check(profiles[0]),check(profiles[1]),check(profiles[1])]);
 await until(()=>host.active.acp===1&&host.active.chatgpt===1,'updated provider ceilings');
 await sleep(75);
 assert.equal(host.active.acp,1);assert.equal(host.active.chatgpt,1);
 host.hold(()=>false);
 for(const request of host.requests)request.release();
});

test('restart dispatches an unblocked durable queue and keeps interrupted tasks paused',async t=>{
 const host=await fixture(t),week=await host.newWeek('Restart');
 const lecture=await week.session('READY_ON_RESTART'),seminar=await week.session('PAUSED_ON_RESTART');
 await week.process('session',lecture);
 const previous=await week.task(script(lecture),'complete');
 host.hold(r=>r.reconstruction);
 await week.process('session',lecture,{fresh:true});
 await host.waiting(fromSession(lecture));
 await week.process('session',seminar);
 await host.waiting(fromSession(seminar));
 await week.process('analysis',lecture);
 // Model a service interruption after the prerequisite record was committed,
 // but before its completion callback got a chance to drain the queue.
 const snapshot=await week.get();
 assert.equal(snapshot.tasks[analysis(lecture)].status,'queued');
 await host.stop();
 snapshot.tasks[script(lecture)]=previous;
 delete snapshot.tasks[script(seminar)].request;
 delete snapshot.tasks[script(seminar)].resources;
 await writeFile(path.join(host.dir,'classes',week.id,'project.json'),JSON.stringify(snapshot));
 host.hold(()=>false);
 await host.start();
 await week.task(analysis(lecture),'complete');
 assert.equal((await week.task(script(seminar),'paused')).endReason,'service_interrupted');
 await week.control('resume',script(seminar));
 await week.task(script(seminar),'complete');
 assert.match(await week.output(seminar),/PAUSED_ON_RESTART/);
});

test('pausing AI PDF recovery saves the page already sent and resumes with the next page',async t=>{
 const host=await fixture(t),week=await host.newWeek('AI page checkpoints');
 const file=(await week.upload('reading','Fixture.pdf','Mock PDF bytes')).files.at(-1);
 const key='ai:'+file.id;
 await host.post('/api/settings/editor',{section:'advanced',parseConcurrency:1});
 const firstPage=r=>r.input?.source===file.name&&r.input.page===1;
 host.hold(firstPage);
 await host.post(week.route+'/ai-parse',{sourceId:file.id},202);
 const first=await host.waiting(firstPage);
 await week.control('pause',key);
 assert.equal(first.closed,false);
 first.release();
 const aiState=status=>until(async()=>{
  const f=(await week.get()).files.find(f=>f.id===file.id);
  assert.notEqual(f.aiTask.status,'error',f.aiTask.error);
  return f.aiTask.status===status&&f;
 },key+' '+status);
 const paused=await aiState('paused');
 assert.equal(paused.aiParse.completed,1);
 assert.equal(host.requests.filter(r=>r.input?.source===file.name).length,1);
 await week.control('resume',key);
 const complete=await aiState('complete');
 assert.equal(complete.aiParse.completed,2);
 assert.deepEqual(host.requests.filter(r=>r.input?.source===file.name).map(r=>r.input.page),[1,2]);
});
