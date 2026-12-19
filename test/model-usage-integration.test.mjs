import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUsage,weeklyRemaining} from '../lib/model-usage.mjs';
import {setUsage,complete} from '../lib/adapters.mjs';
import {pipeline} from '../lib/pipeline.mjs';
import {translateBatch} from '../lib/translation-batch.mjs';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'usage-integration-'));
 const dir=join(root,'usage');
 t.after(async()=>{setUsage(null);await rm(root,{recursive:true,force:true});});
 return {root,dir};
}
test('模拟 API 响应、缓存复用及截断重试均按实际发出次数计算',async t=>{
 const {root,dir}=await fixture(t),log=createUsage(dir);
 setUsage(log);
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{
  calls++;
  return Response.json({choices:[{finish_reason:calls===2?'length':'stop',message:{content:'test'}}],
   usage:{prompt_tokens:17,completion_tokens:3,total_tokens:20,prompt_tokens_details:{cached_tokens:7},completion_tokens_details:{reasoning_tokens:1}}});
 });
 const settings={apiKey:'fake',model:'fake-model',baseUrl:'https://example.invalid',contextChars:80000};
 const model=await pipeline(root,settings,{onStatus:()=>{}});
 const opts={route:'referenceTranslation',usageRun:'00000000-0000-4000-8000-000000000001'};
 try{
  for(let i=0;i<2;i++)assert.equal(await model.text('test','system','user',opts),'test');
  assert.equal(calls,1);
  await assert.rejects(complete(settings,'system','user',opts));
  await complete(settings,'system','user',{...opts,usageRetry:true});
  await assert.rejects(complete(settings,'a','b',{signal:AbortSignal.abort()}));
  const {summary:s,translations}=await log.report('today');
  assert.deepEqual([calls,s.requests,s.failed,s.retries,s.total,s.input,s.output,s.cached,s.reasoning],[3,3,1,1,60,51,9,21,3]);
  assert.equal(translations[0].referenceTranslation,3);
 }finally{await model.finish();}
});
test('分批翻译部分遗漏只标记补译请求',async()=>{
 const flags=[];
 await translateBatch([{id:'1'},{id:'2'}],{save:()=>{},request:async(items,retry)=>{
  flags.push(retry);return JSON.stringify({translations:[{id:'1',chinese:'成功'}]});
 },single:async(item,retry)=>{flags.push(retry);return '补译';}});
 assert.deepEqual(flags,[false,true]);
});
test('并发统计、测量范围、午夜、日志缺损以及无法写入时的降级',async t=>{
 const {dir,root}=await fixture(t);
 let now=new Date(2026,1,3,23,58).getTime();
 const log=createUsage(dir,()=>now);
 const dispatch=store=>store.track({model:'sk-test-key',provider:'claude-acp'},{route:'qa'},async o=>{
  o.onDispatch();return 'content';
 });
 await dispatch(log);now+=1000;
 await log.reading({action:'start',remaining:80});
 await Promise.all(Array.from({length:12},()=>dispatch(log)));
 now+=180000;await dispatch(log);
 await log.reading({action:'end',remaining:76});now+=1000;
 await dispatch(log);
 assert.equal((await log.report('today')).summary.requests,2);
 const {summary:s,days}=await log.report('measurement');
 assert.equal(s.requests,13);assert.equal(days.length,2);assert.equal(s.total,null);
 for(const f of await readdir(dir))assert.doesNotMatch(await readFile(join(dir,f),'utf8'),/sk-test-key|content/);
 await writeFile(join(dir,'2026-02-04.jsonl'),'{incomplete',{flag:'a'});
 assert.equal((await log.report()).warning,true);
 const bad=join(root,'file');await writeFile(bad,'');
 const broken=createUsage(bad);
 assert.equal(await dispatch(broken),'content');assert.ok((await broken.report()).warning);
});
test('五小时窗口或不完整的头不能冒充每周剩余',()=>{
 for(const [minutes,used] of [['300','78'],['10080',''],['10080','110'],['10080','abc']]){
  assert.equal(weeklyRemaining(new Headers({'x-codex-primary-window-minutes':minutes,'x-codex-primary-used-percent':used})),null);
 }
});
