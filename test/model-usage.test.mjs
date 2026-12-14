import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUsage} from '../lib/model-usage.mjs';
import {complete,setChatGPTPlan,setUsage} from '../lib/adapters.mjs';
import {remoteRefusal} from '../lib/remote-access.mjs';
async function setup(t){
 const dir=await mkdtemp(join(tmpdir(),'usage-'));
 t.after(async()=>{setUsage(null);setChatGPTPlan(null);await rm(dir,{force:true,recursive:true});});
 return dir;
}
test('用量只记录已发请求，缓存和推理不重复计费，流式缺失和失败分开计数',async t=>{
 const dir=await setup(t),log=createUsage(dir);
 setUsage(log);
 const model={provider:'chatgpt-plan',model:'example',reasoningEffort:'low',apiKey:'secret-value'};
 const call=()=>complete(model,'private-system','private-source',{route:'referenceTranslation'});
 await assert.rejects(call());
 let calls=0;
 setChatGPTPlan({respond:async(body,options)=>{
  options.onDispatch?.();
  const n=++calls;
  const usage=n===1?{input_tokens:80,output_tokens:20,input_tokens_details:{cached_tokens:65},output_tokens_details:{reasoning_tokens:5}}:undefined;
  const response={usage,output:[{type:'message',content:[{type:'output_text',text:'private-output'}]}]};
  return new Response('data: '+JSON.stringify({type:n===3?'response.incomplete':'response.completed',response})+'\n\n',{headers:{'content-type':'text/event-stream','x-codex-secondary-window-minutes':'10080','x-codex-secondary-used-percent':'31'}});
 }});
 assert.equal(await call(),'private-output');await call();await assert.rejects(call());
 const {summary:s,weekly,groups}=await createUsage(dir).report();
 assert.equal(calls,3);assert.equal(s.requests,3);assert.equal(s.known,1);assert.equal(s.failed,1);
 assert.equal(s.total,100);assert.equal(s.cached,65);assert.equal(s.reasoning,5);assert.equal(weekly.remaining,69);
 assert.equal(groups[0].effort,'low');
 for(const name of await readdir(dir))assert.doesNotMatch(await readFile(join(dir,name),'utf8'),/private-|secret-value/);
});
test('手动测量只算同一周窗口，重启可继续，禁止远程读写',async t=>{
 const dir=await setup(t);let now=new Date(2026,6,10,23,58).getTime();
 const open=()=>createUsage(dir,()=>now);
 await assert.rejects(open().reading({action:'start',remaining:101}));
 await open().reading({action:'start',remaining:69});now+=180000;
 await assert.rejects(open().reading({action:'end',remaining:99}));
 const result=await open().reading({action:'end',remaining:67.5});
 assert.equal(result.points,1.5);assert.equal((await open().report()).meter.points,1.5);
 await assert.rejects(open().reading({action:'end',remaining:65}));
 await open().reading({action:'start',remaining:100});now+=8*86400000;
 await assert.rejects(open().reading({action:'end',remaining:99}));
 assert.ok(remoteRefusal('GET','/api/usage'));assert.ok(remoteRefusal('POST','/api/usage/reading'));
});
