import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUsage} from '../lib/model-usage.mjs';
import {chatgptReport} from '../lib/chatgpt-usage.mjs';
import {MODEL_TASKS} from '../lib/model-routing.mjs';

test('旧日志不补零，回放两次运行的输入和输出，旧测量与新字段分开',()=>{
 const rows=[
  ['a','referenceTranslation',40450,21577],['a','referenceTerms',19532,4990],['a','referenceCheck',1654,116],
  ['b','referenceTranslation',28305,14761,49260],['b','referenceTerms',12361,3217,49478]
 ].map(([run,task,input,output,sourceChars],at)=>({run,task,input,output,total:input+output,sourceChars,at}));
 const d=chatgptReport(rows,{...MODEL_TASKS,referenceCheck:'跨页'},'week',false);
 assert.deepEqual([d.input,d.output,d.total,d.runs[0].total,d.runs[0].body.perThousand],[102302,44661,146963,58644,874]);
 assert.equal(d.batch.truncated,null);assert.equal(d.batch.resentBlocks,null);assert.equal(d.batch.reportedTotals,null);
 assert.equal(d.batch.coverage.total,2);assert.equal(d.localReuse,null);
});
test('全命中只记本地复用，未发请求不占用量，派发后部分字段缺失保留未知',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'ref-usage-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const log=createUsage(dir);
 await log.localReuse(12);await log.localReuse(0);
 const r=await log.report();
 assert.deepEqual(r.chatgpt.localReuse,{runs:2,blocks:12});assert.equal(r.summary.requests,0);
 assert.equal(r.chatgpt.requests,0);assert.equal(r.chatgpt.total,null);
 const opts={route:'referenceTranslation',referenceBlockIds:['1'],batchStopReason:'private-key',retryKind:'private-key'};
 await log.track({provider:'chatgpt-plan'},opts,async o=>{o.onDispatch();o.onUsage({input_tokens:3,output_tokens:2});});
 const {batch}= (await log.report()).chatgpt;
 assert.equal(batch.derivedTotals,1);assert.equal(batch.coverage.reasoning,0);assert.equal(batch.resentBlocks,null);
 for(const f of await readdir(dir))assert.doesNotMatch(await readFile(join(dir,f),'utf8'),/private-key/);
});
test('格式纠正遇到网络重试时仍可测量原文、术语与段数',async t=>{
 const {pipeline}=await import('../lib/pipeline.mjs');
 const {measureChatGPT}=await import('../lib/chatgpt-usage.mjs');
 const dir=await mkdtemp(join(tmpdir(),'ref-network-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const calls=[];
 const model=await pipeline(dir,{provider:'chatgpt-plan',model:'fixture'},{backoff:async()=>{},call:async(s,system,text,o)=>{
  calls.push([o.retryKind,measureChatGPT({instructions:system,input:[{content:[{text}]}]},o)]);
  if(calls.length===2)throw Object.assign(Error('offline'),{category:'transport'});
  return calls.length===1?'{}':'{"chinese":"译文"}';
 }});
 try{
  await model.object('参考文献翻译','system',JSON.stringify({english:'one',referenceTerminology:[]}),r=>assert.ok(r.chinese),{route:'referenceTranslation'});
  assert.deepEqual(calls.map(([kind,v])=>[kind,v.sourceChars,v.blocks,v.termChars]),[[undefined,3,1,0],['format',3,1,0],['transport',3,1,0]]);
 }finally{await model.finish();}
});
