// Fixed acceptance tests for docs/tasks/021-cache-reuse.md: saved model results are kept when only
// thinking or output settings change, made again when the model or its picture input changes, marked
// as made with older settings, and redone alone on request. Results saved before 021 still count.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import {pipeline,readPipelineCache,staleResults} from '../lib/pipeline.mjs';
import {modelIdentity,resultIdentity,resultSettings} from '../lib/model-routing.mjs';

const acp={provider:'antigravity-acp',model:'gemini-x',acpExecutable:'C:\\agy\\agy.exe',acpEntry:'antigravity',acpThinking:'high',maxOutputTokens:20000,contextChars:400000,visionEnabled:true};
const api={provider:'api',model:'gpt-x',baseUrl:'http://localhost/v1',apiKey:'k1',maxOutputTokens:12000,reasoningEffort:'medium'};
async function fixture(fn){const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-021-'));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
const counter=()=>{const c={n:0,call:async()=>{c.n++;return 'notes '+c.n;}};return c;};

test('changing thinking, output length, context length or key keeps saved results and counts them as older',()=>fixture(async dir=>{
 const c=counter();
 const first=await pipeline(dir,acp,{call:c.call,scope:'session:s1'});
 assert.equal(await first.text('构建课程上下文 · a 1/2','rules','{"sourceId":"a","part":1}',{provider:acp,route:'context'}),'notes 1');
 await first.finish();assert.equal(c.n,1);
 for(const changed of [{acpThinking:'low'},{maxOutputTokens:64000},{contextChars:900000},{acpExecutable:'D:\\agy\\agy.exe'}]){
  const run=await pipeline(dir,{...acp,...changed},{call:c.call,scope:'session:s1'});
  assert.equal(await run.text('构建课程上下文 · a 1/2','rules','{"sourceId":"a","part":1}',{provider:{...acp,...changed},route:'context'}),'notes 1');
  assert.equal(run.staleUsed(),changed.acpExecutable?0:1);await run.finish();
 }
 const apiRun=await pipeline(dir,api,{call:c.call,scope:'week'});await apiRun.text('t','r','u',{provider:api,route:'weeklyDeepDive'});await apiRun.finish();
 const again=await pipeline(dir,api,{call:c.call,scope:'week'});assert.equal(await again.text('t','r','u',{provider:{...api,reasoningEffort:'high',apiKey:'k2'},route:'weeklyDeepDive'}),'notes 2');await again.finish();
 assert.equal(c.n,2);
}));

test('another model, or turning pictures off for a request with pictures, makes the result again',()=>fixture(async dir=>{
 const c=counter(),run=async(provider,images)=>{const m=await pipeline(dir,provider,{call:c.call});const out=await m.text('page','r','u',{provider,images,route:'pptRecognition'});await m.finish();return out;};
 await run(acp,['img']);await run({...acp,model:'gemini-y'},['img']);assert.equal(c.n,2);
 await run({...acp,visionEnabled:false},['img']);assert.equal(c.n,3);
 await run(acp,undefined);await run({...acp,visionEnabled:false},undefined);assert.equal(c.n,4);
}));

test('redo older ones makes only the results with other settings again, in its own part, and keeps them if it fails',()=>fixture(async dir=>{
 const c=counter();
 const setup=await pipeline(dir,acp,{call:c.call,scope:'session:s1'});
 await setup.text('构建课程上下文 · a','r','ctx',{provider:acp,route:'context'});
 await setup.text('重建课堂 1/2','r','one',{provider:acp,route:'classroom'});
 await setup.finish();
 const lower={...acp,acpThinking:'low'};
 const partial=await pipeline(dir,lower,{call:c.call,scope:'session:s1'});await partial.text('构建课程上下文 · a','r','ctx',{provider:lower,route:'context'});await partial.text('重建课堂 1/2','r','one',{provider:lower,route:'classroom'});assert.equal(partial.staleUsed(),2);await partial.text('重建课堂 2/2','r','two',{provider:lower,route:'classroom'});await partial.finish();
 assert.equal(c.n,3);
 const cache=await readPipelineCache(dir),now=()=>({tag:resultSettings(lower),model:resultIdentity(lower,{images:false})});
 assert.deepEqual(staleResults(cache,now),{materials:1,'session:s1':1});
 const failing=await pipeline(dir,lower,{call:async()=>{throw Object.assign(Error('HTTP 429 quota'),{httpStatus:429});},scope:'session:s1',refreshStale:true,backoff:async()=>{}});
 await assert.rejects(()=>failing.text('重建课堂 1/2','r','one',{provider:lower,route:'classroom'}),/429/);failing.close();
 assert.equal(Object.values((await readPipelineCache(dir)).entries).filter(e=>e.output==='notes 2').length,1,'old result is kept when the redo fails');
 const redo=await pipeline(dir,lower,{call:c.call,scope:'session:s1',refreshStale:true});
 assert.equal(await redo.text('构建课程上下文 · a','r','ctx',{provider:lower,route:'context'}),'notes 1','course context is not redone by a session redo');
 assert.equal(await redo.text('重建课堂 1/2','r','one',{provider:lower,route:'classroom'}),'notes 4');
 assert.equal(await redo.text('重建课堂 2/2','r','two',{provider:lower,route:'classroom'}),'notes 3');
 await redo.finish();assert.equal(c.n,4);
 assert.deepEqual(staleResults(await readPipelineCache(dir),now),{materials:1});
}));

test('results saved before this change are found and moved, not made again',()=>fixture(async dir=>{
 const name='构建课程上下文 · a 1/1',system='rules',user='{"sourceId":"a","part":1}';
 const legacy=createHash('sha256').update(JSON.stringify({name,system,user,provider:modelIdentity(acp),model:acp.model,base:acp.baseUrl,tokens:acp.maxOutputTokens,tokenField:acp.outputTokenField,images:[]})).digest('hex');
 await mkdir(path.join(dir,'Parsed'),{recursive:true});
 await writeFile(path.join(dir,'Parsed','.pipeline.json'),JSON.stringify({version:1,entries:{[legacy]:{owners:[{scope:'materials',slot:'x'}],scope:'materials',slot:'x',name,output:'saved before',created:'2026-12-01T00:00:00.000Z'}},drafts:{},failures:{}}));
 const run=await pipeline(dir,acp,{call:async()=>{throw Error('must not call');},scope:'session:s1'});
 assert.equal(await run.text(name,system,user,{provider:acp,route:'context'}),'saved before');await run.finish();
 const disk=JSON.parse(await readFile(path.join(dir,'Parsed','.pipeline.json'),'utf8'));
 assert.equal(disk.entries[legacy],undefined);const moved=Object.values(disk.entries)[0];assert.equal(moved.output,'saved before');assert.equal(moved.route,'context');
 const later=await pipeline(dir,{...acp,acpThinking:'low'},{call:async()=>{throw Error('must not call');},scope:'session:s1'});
 assert.equal(await later.text(name,system,user,{provider:{...acp,acpThinking:'low'},route:'context'}),'saved before');await later.finish();
}));

// The whole app: a thinking change keeps a class script, the week reports it as older, and
// "redo older ones" asks the model only for those (docs/tasks/021-cache-reuse.md).
import http from 'node:http';
import {spawn} from 'node:child_process';
import {listenSafe} from '../lib/ports.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,waitText,click,text} from './helpers/app.mjs';
import {writeFile as writeShot} from 'node:fs/promises';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function onePagePdf(){
 const text='BT /F1 16 Tf 40 700 Td (Reference page) Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>','<< /Length '+text.length+' >>\nstream\n'+text+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 let out='%PDF-1.4\n';const offsets=[];for(const [i,v] of objects.entries()){offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+v+'\nendobj\n';}
 const pos=Buffer.byteLength(out);return out+'xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF';
}
test('server: a thinking change keeps a class script, reports it, and redoes only the older ones on request',async()=>{
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-021-server-')),seen=[];let ui;
 const mock=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;const b=JSON.parse(raw),system=b.messages[0].content,input=JSON.parse(b.messages[1].content.split('\n\nFormatting retry')[0]);seen.push({model:b.model,effort:b.reasoning_effort??null,translation:system.includes('Paragraph translation')});
  let answer='notes';if(system.includes('Reconstruct classroom'))answer=JSON.stringify({segments:input.cues.map(c=>({speaker:'Lecturer',chapter:'Class',english:c.text,cueIds:[c.id]}))});else if(system.includes('Paragraph translation'))answer=JSON.stringify({chinese:'课堂中文译文。'});
  res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:answer}}]}));});
 await listenSafe(mock);
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:data,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<700&&!log.includes('http://');i++)await sleep(30);const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,b)=>{const r=await fetch(base+url,b===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});const value=await r.json();assert(r.ok,JSON.stringify(value));return value;};
  const profile={id:'t',name:'T',model:'translator',baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'secret-t',contextChars:70000,maxOutputTokens:4000};
  await api('/api/settings',{baseUrl:profile.baseUrl,model:'default',apiKey:'default-secret',modelProfiles:[profile],modelRoutes:{transcriptTranslation:'t'}});
  const p=await api('/api/projects',{name:'Week'}),route='/api/projects/'+p.id;
  await api(route+'/bb',{text:'Course introduction.'});
  const lesson=(await api(route+'/sessions',{title:'Lecture'})).session;
  const up=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'srt','x-file-name':'Class.srt','x-session-id':lesson.id},body:'1\n00:00:01,000 --> 00:00:02,000\nLecturer: Classroom evidence stays separate.\n\n2\n00:00:03,000 --> 00:00:04,000\nLecturer: Interpretation comes later.'});assert.equal(up.status,201);
  const runSession=async extra=>{await api(route+'/process',{mode:'session',sessionId:lesson.id,...extra});let state;for(let i=0;i<1500;i++){state=await api(route);if(state.status!=='running')break;await sleep(20);}assert.equal(state.status,'done',state.error);return state;};
  await runSession();const made=seen.length,translations=seen.filter(r=>r.translation).length;assert(translations>0&&made>translations);
  assert.deepEqual((await api(route+'/stale-results')).items,[]);
  const settings=await api('/api/settings');await api('/api/settings',{modelProfiles:settings.modelProfiles.map(p=>({...p,apiKey:''})),modelRoutes:settings.modelRoutes,modelThinking:{transcriptTranslation:'high'}});
  const kept=await runSession();assert.equal(seen.length,made,'a thinking change makes nothing again');assert.equal(kept.tasks['script:'+lesson.id].staleUsed,translations);
  const stale=await api(route+'/stale-results');assert.deepEqual(stale.items,[{mode:'session',sessionId:lesson.id,label:'Lecture · 讲稿',count:translations}]);
  let browser=true;try{await browserExecutable();}catch{browser=false;}
  if(browser){
   // The overview lists the class script with its count and redoes just those from there.
   ui=await launchRenderer(base,{});await openApp(ui,'/w/'+encodeURIComponent(p.id),{width:1280,height:900});
   await waitText(ui,'用旧设置生成的结果','main',{timeout:20000});await waitText(ui,translations+' 项用旧设置生成','main');assert(!(await text(ui,'main')).includes('课程上下文'),'the shared context is not older here');
   if(process.env.CLASSROOM_SHOT)await writeShot(process.env.CLASSROOM_SHOT,await ui.screenshot(1280,900));
   await click(ui,'只重做这些');
   for(let i=0;i<1500&&seen.length<made+translations;i++)await sleep(20);
   let state;for(let i=0;i<1500;i++){state=await api(route);if(state.status!=='running'&&state.tasks['script:'+lesson.id]?.status==='done')break;await sleep(20);}
  }else await runSession({refreshStale:true});
  const redone=seen.slice(made);assert.equal(redone.length,translations,'only the older results are asked again');assert(redone.every(r=>r.translation&&r.effort==='high'));
  assert.deepEqual((await api(route+'/stale-results')).items,[]);
  await runSession();assert.equal(seen.length,made+translations);
 }finally{await ui?.close();child.kill();mock.close();await rm(data,{recursive:true,force:true});}
});

test('an API result saved before this change has unknown thinking settings, so it is reused but never listed as older',()=>fixture(async dir=>{
 const name='重建课堂 1/1',system='rules',user='cues';
 const legacy=createHash('sha256').update(JSON.stringify({name,system,user,model:api.model,base:api.baseUrl,tokens:api.maxOutputTokens,tokenField:api.outputTokenField,images:[]})).digest('hex');
 await mkdir(path.join(dir,'Parsed'),{recursive:true});
 await writeFile(path.join(dir,'Parsed','.pipeline.json'),JSON.stringify({version:1,entries:{[legacy]:{owners:[{scope:'session:s1',slot:'y'}],scope:'session:s1',slot:'y',name,output:'saved before',created:'2026-12-01T00:00:00.000Z'}},drafts:{},failures:{}}));
 const high={...api,reasoningEffort:'high'};
 const run=await pipeline(dir,high,{call:async()=>{throw Error('must not call');},scope:'session:s1',refreshStale:true});
 assert.equal(await run.text(name,system,user,{provider:high,route:'classroom'}),'saved before');assert.equal(run.staleUsed(),0);await run.finish();
 assert.deepEqual(staleResults(await readPipelineCache(dir),()=>({tag:resultSettings(high),model:resultIdentity(high,{images:false})})),{});
}));
