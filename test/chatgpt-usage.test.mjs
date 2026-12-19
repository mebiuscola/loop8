import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createUsage} from '../lib/model-usage.mjs';
import {complete,setUsage,setChatGPTPlan} from '../lib/adapters.mjs';

const at=new Date(2026,1,5,13).getTime();
async function setup(t,rows=[]){
 const dir=await mkdtemp(join(tmpdir(),'chatgpt-usage-')),file=join(dir,'2026-02-05.jsonl');
 t.after(async()=>{setUsage(null);setChatGPTPlan(null);await rm(dir,{recursive:true,force:true});});
 await writeFile(file,rows.map(row=>JSON.stringify({at,provider:'chatgpt-plan',...row})+'\n').join(''));
 return {log:createUsage(dir,()=>at),file};
}
test('旧版用量只汇总 ChatGPT，按阶段排序，不把缓存和推理再加一次',async t=>{
 const {log}=await setup(t,[
  {task:'referenceTranslation',input:40450,output:21577,reasoning:39,cached:0,total:62027},
  {task:'referenceTerms',input:19532,output:4990,total:24522},
  {task:'referenceCheck',input:1654,output:116,total:1770},
  {task:'qa',total:219436,provider:'claude-acp',model:'private-model'},
  {task:'qa',total:2000,provider:'api'}]);
 const d=(await log.report()).chatgpt;
 assert.deepEqual([d.total,d.input,d.output,d.mismatch],[88319,61636,26683,0]);
 assert.equal(d.stages[0].total,62027);
 assert.match(d.text,/27\.8%/);assert.doesNotMatch(d.text,/private|219,?436/);
 assert.equal(d.measured,0);
 assert.equal((await log.report('measurement')).chatgpt.requests,0);
});
test('单次运行的重复请求按真实发送统计，只留长度和布尔值，流式累计事件不重复记账',async t=>{
 const {log,file}=await setup(t);setUsage(log);
 let calls=0;
 setChatGPTPlan({respond:async(body,options)=>{
  calls++;options.onDispatch();
  const usage={input_tokens:100,input_tokens_details:{cached_tokens:40},output_tokens:50,output_tokens_details:{reasoning_tokens:8},total_tokens:150};
  const response={usage,output:[{type:'message',content:[{type:'output_text',text:'secret-reply'}]}]};
  return new Response(['response.in_progress','response.completed'].map(type=>'data: '+JSON.stringify({type,response})+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});
 }});
 const opts={route:'referenceTranslation',usageRun:'00000000-0000-4000-8000-000000000001',usageSeen:new Set()};
 const call=options=>complete({model:'example',provider:'chatgpt-plan',reasoningEffort:'low'},'secret-rules',JSON.stringify({source:'secret-file',items:[{english:'secret-part'}],referenceTerminology:[{english:'secret-word'}]}),options);
 await call(opts);await call({...opts,usageRetry:true});
 await call({...opts,usageSeen:new Set(),usageRun:'00000000-0000-4000-8000-000000000002'});
 const d=(await log.report()).chatgpt;
 assert.deepEqual([calls,d.requests,d.total,d.cached,d.reasoning,d.measured],[3,3,450,120,24,3]);
 assert.equal(d.repeated.requests,1);assert.equal(d.retries.total,150);
 assert.equal(d.runs.length,2);assert.equal(d.stages[0].sourceChars,33);
 assert.doesNotMatch((await readFile(file,'utf8'))+d.text,/secret-|[a-f0-9]{64}/);
});
test('缺失与计数差异单独提示，不用零补齐或推算套餐',async t=>{
 const {log}=await setup(t,[{task:'qa',failed:true},{task:'qa',input:10,output:8,total:30,cached:12}]);
 const d=(await log.report()).chatgpt;
 assert.deepEqual([d.known,d.mismatch,d.total,d.failures.requests,d.failures.total],[1,1,30,1,null]);
 assert.match(d.text,/缺/);assert.match(d.text,/不符/);
});
