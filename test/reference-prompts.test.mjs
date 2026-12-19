import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from '../lib/pipeline.mjs';
import {referencePrompts,requestReferenceBatch} from '../lib/reference-prompts.mjs';
import {createHash} from 'node:crypto';

const skill=await readFile(new URL('../skills/reference_translation.md',import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
const settings={model:'mock',provider:'chatgpt-plan'};
test('单段与批量共用学术约束，非订阅与旧版指令逐字一致',()=>{
 const current=referencePrompts(skill,settings),prior=referencePrompts(skill,{provider:'api'});
 assert.equal(hash(prior.single),'23cdf8f15c67e67e9805bb0cb144341fd1d4d5cac77eed7ce0757e41090d6d80');
 assert.equal(hash(prior.batch),'896099a4eaeb03f4f5b225d3fb083753ff2986c1e29441a386a81a98812a74d0');
 assert.equal(hash(current.single),hash(prior.single));
 assert.equal(hash(current.previousBatch),hash(prior.batch));
 for(const provider of ['antigravity-acp','claude-acp'])assert.deepEqual(referencePrompts(skill,{provider}),prior);
 for(const rule of ['不写细读','alternativeSenses','方括号','脚注号','页码和来源','不省略句子','[unclear]']){
  assert.ok(current.single.includes(rule));assert.ok(current.batch.includes(rule));
 }
 assert.ok(current.batch.length<prior.batch.length);
 assert.ok(!current.batch.includes('本段完整中文翻译'));
});
test('旧版完整批次按提示词、输入与模型精确复用，换输入与模型不能命中，主动重建有效',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'reference-legacy-batch-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const prompts=referencePrompts(skill,settings),name='参考文献翻译 · 批量 · ref',ids=['1','2'];
 const user=JSON.stringify({items:ids.map(id=>({id,english:'sample'+id}))});
 const options={cacheSlot:'reference:ref:batch:1,2',provider:settings,referenceBatchIds:ids,json:true};
 let sends=0;
 const open=opts=>pipeline(dir,settings,{scope:'reference:ref',call:async()=>{sends++;return JSON.stringify({translations:ids.map(id=>({id,chinese:'译'+id}))});},...opts});
 let model=await open();await model.text(name,prompts.previousBatch,user,options);await model.finish();
 model=await open();
 await requestReferenceBatch(model,name,prompts,user,options);assert.equal(sends,1);
 await requestReferenceBatch(model,name,prompts,user,{...options,provider:{...settings,model:'changed'}});assert.equal(sends,2);
 await requestReferenceBatch(model,name,prompts,user+' ',options);assert.equal(sends,3);
 await model.finish();
 model=await open({fresh:true});await requestReferenceBatch(model,name,prompts,user,options);assert.equal(sends,4);await model.finish();
});
