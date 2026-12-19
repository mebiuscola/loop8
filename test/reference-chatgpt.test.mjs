import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {contentListDocument} from '../lib/materials.mjs';
import {translateReference,referenceProgress} from '../lib/reference-study.mjs';
import {pipeline} from '../lib/pipeline.mjs';
import {setChatGPTPlan,setUsage} from '../lib/adapters.mjs';
import {createUsage} from '../lib/model-usage.mjs';

const skill=await readFile(new URL('../skills/reference_translation.md',import.meta.url),'utf8');
const event=(type,fields)=>'data: '+JSON.stringify({type,...fields})+'\n\n';
const part='{"translations":[{"id":"1","chinese":"一¹"},{"id":"2","chinese":"二"},{"id":"3","chinese":"三"},{"id":"4","chinese":"PRIVATE_PARTIAL';
async function exercise(t,truncate){
 const dir=await mkdtemp(join(tmpdir(),'reference-batch-')),file={id:'ref',role:'reading',name:'Fixture.pdf',stored:'Fixture.pdf',parsed:'ref/blocks.json',parseStatus:'ready'};
 const p={id:'Week_T',files:[file],sessions:[],materialRevision:1,revision:1,outputStorageVersion:1};
 t.after(async()=>{setUsage(null);setChatGPTPlan(null);await rm(dir,{recursive:true,force:true});});
 await mkdir(join(dir,'Parsed/ref'),{recursive:true});await mkdir(join(dir,'Source'));
 await writeFile(join(dir,'Source/Fixture.pdf'),'fixture');
 const blocks=[1,2,3,4].map(n=>({type:'text',page_idx:0,text:'Synthetic text number '+n+'.'}));
 await writeFile(join(dir,'Parsed/ref/blocks.json'),JSON.stringify(contentListDocument(blocks,file)));
 const settings={model:'fixture',provider:'chatgpt-plan',reasoningEffort:'low',chatgptConcurrency:1};
 const log=createUsage(join(dir,'usage')),asked=[],systems=[];
 setUsage(log);
 setChatGPTPlan({respond:async(body,o)=>{
  o.onDispatch();
  const input=JSON.parse(body.input[0].content[0].text);
  assert.equal(body.reasoning.effort,'low');assert.equal(body.text.format.type,'json_object');
  const ids=input.items?.map(i=>i.id)??[input.english.match(/(\d+)\./)[1]];
  asked.push(ids);systems.push(body.instructions);
  const cut=asked.length===1;
  const text=cut?part:JSON.stringify(input.items?{translations:ids.map(id=>({id,chinese:'补'+id}))}:{chinese:'补'+ids[0]});
  const response={usage:{input_tokens:cut?100:20,output_tokens:cut?60:5,total_tokens:cut?160:25}};
  if(cut&&truncate)response.incomplete_details={reason:'max_output_tokens'};
  return new Response(event('response.output_text.delta',{delta:text})+event(cut&&truncate?'response.incomplete':'response.completed',{response}),{headers:{'Content-Type':'text/event-stream'}});
 }});
 const raw=await pipeline(dir,settings,{scope:'reference:ref'}),usageSeen=new Set();
 const route=o=>({...o,route:'referenceTranslation',usageSeen,usageRun:'00000000-0000-4000-8000-000000000001'});
 const model={...raw,object:(n,s,u,v,o)=>n.startsWith('参考文献术语')?Promise.resolve({terms:[]}):raw.object(n,s,u,v,route(o)),text:(n,s,u,o)=>raw.text(n,s,u,route(o))};
 const run=()=>translateReference(p,file,settings,{dir,model,referenceProvider:settings,prompts:{reference_translation:skill},stage:async()=>{},putClass:async()=>{}});
 try{
  assert.equal((await run()).completed,4);
  await run();
 }finally{await raw.finish();}
 const rows=(await referenceProgress(p,file,dir)).paragraphs;
 return {asked,systems,dir,rows,d:(await log.report()).chatgpt};
}
test('订阅四段明确超限，保留前三段，仅补末段，原失败与两次用量均保留',async t=>{
 const {asked,dir,rows,d}=await exercise(t,true);
 assert.deepEqual(asked,[['1','2','3','4'],['4']]);
 assert.deepEqual(rows.map(r=>r.chinese),['一¹','二','三','补4']);
 assert.deepEqual([d.requests,d.total,d.failures.total,d.retries.total],[2,185,160,25]);
 const diagnostic=await readFile(join(dir,'Parsed/.last_model_failure.json'),'utf8');
 assert.match(diagnostic,/截断|上限|未完成/);
 for(const path of ['Parsed/.pipeline.json',...((await readdir(join(dir,'usage'))).map(f=>'usage/'+f))]){
  assert.doesNotMatch(diagnostic+await readFile(join(dir,path),'utf8'),/PRIVATE_PARTIAL/);
 }
});
test('普通残缺 JSON 的补译仍为单段，批量契约不再覆盖单段契约',async t=>{
 const {asked,systems}=await exercise(t,false);
 assert.deepEqual(asked,[['1','2','3','4'],['4']]);
 assert.match(systems[0],/"translations"/);assert.doesNotMatch(systems[0],/本段完整中文翻译|replace the single-paragraph/);
 assert.ok(systems[0].length<812);
 assert.match(systems[1],/"chinese"/);assert.doesNotMatch(systems[1],/"translations"/);
 for(const prompt of systems)assert.match(prompt,/alternativeSenses/);
});
test('新指标按实际请求计入，截断、恢复、补译和重复段分开',async t=>{
 const {d}=await exercise(t,true);
 const b=d.batch;
 assert.deepEqual([b.measured,b.truncated,b.salvaged,b.resentBlocks,b.retries.truncated],[2,1,3,1,1]);
 assert.equal(b.coverage.total,2);assert.equal(b.reportedTotals,2);
 assert.ok(b.queueMs>=0&&b.dispatchToEndMs>=0);
 assert.match(d.text,/截断/);
});
