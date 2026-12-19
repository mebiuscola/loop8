import test from 'node:test';
import assert from 'node:assert/strict';
import {readChatGPTStream,completeChatGPT} from '../lib/chatgpt-responses.mjs';
import {translateBatch} from '../lib/translation-batch.mjs';
import {takeRecovered} from '../lib/reference-recovery.mjs';

const ids=['1','2','3','4'];
const row=id=>({id,chinese:'译'+id});
const frame=v=>'data: '+JSON.stringify(v)+'\n\n';
const delta=delta=>frame({type:'response.output_text.delta',delta});
const end=(reason='max_output_tokens',output)=>frame({type:'response.incomplete',response:{incomplete_details:{reason},output}});
const stream=s=>new Response(s,{headers:{'content-type':'text/event-stream'}});
const escaped='引文“x” { } [ ] \\ "a"\n¹';
const cut=JSON.stringify({translations:[row('1'),row('2'),row('3')]}).slice(0,-2)+',{"id":"4","chinese":"半';
for(const [name,rows,missing] of [
 ['全部完整',ids.map(row),[]],
 ['中间缺一段',['4','3','1'].map(row),['2']],
 ['多段缺失',['3','2'].map(row),['1','4']],
 ['重复编号',['2','4','1','2','3'].map(row),['2']],
 ['未知编号',['3','x','4','1'].map(row),['2']],
 ['空译文',[row('1'),row('2'),{id:'3',chinese:'  '},row('4')],['3']],
 ['乱序与转义',[row('4'),{chinese:escaped,id:'1'},row('3'),row('2')],[]]
]){
 test('明确超限 · '+name,async()=>{
  const asked=[],saved=new Map(),text=JSON.stringify({translations:rows});
  await translateBatch(ids.map(id=>({id})),{
   request:async(items,retry)=>{
    if(!retry)return readChatGPTStream(stream(delta(text.slice(0,21))+delta(text.slice(21))+end()),null,null,ids);
    asked.push(...items.map(i=>i.id));return JSON.stringify({translations:items.map(i=>row(i.id))});
   },
   single:async i=>{asked.push(i.id);return row(i.id).chinese;},
   save:async({id},value)=>{assert.equal(saved.has(id),false);saved.set(id,value);}
  });
  assert.deepEqual(asked,missing);assert.equal(saved.size,4);
  if(name==='乱序与转义')assert.equal(saved.get('1'),escaped);
 });
}
test('只有明确超限的文献批次可以恢复，异常无响应片段，拒绝、过滤与断流不恢复',async()=>{
 const output=content=>[{type:'message',content}];
 const errorOf=async(s,scope=ids)=>{try{await readChatGPTStream(stream(s),null,null,scope);}catch(e){assert.doesNotMatch(JSON.stringify(e),/译1|chinese/);return e;}assert.fail('应抛错');};
 for(const s of [delta(cut),delta(cut)+end('content_filter'),delta(cut)+end('unknown'),delta(cut)+frame({type:'response.refusal.delta',delta:'no'})+end(),
  delta(cut)+end(undefined,output([{type:'refusal'}])),delta(cut)+frame({type:'response.failed',response:{error:{code:'foo'}}})]){
  assert.equal(takeRecovered(await errorOf(s)),undefined);
 }
 assert.equal(takeRecovered(await errorOf(delta(cut)+end(),null)),undefined);
 const err=await errorOf(end(undefined,output([{type:'output_text',text:cut}])));
 assert.deepEqual(takeRecovered(err),ids.slice(0,3).map(row));assert.equal(takeRecovered(err),undefined);
 for(const invalid of ['{"extra":{"translations":[{"id":"1","chinese":"译1"}]}}','{"translations":[{"id":"1","id":"2","chinese":"译1"}]}','{"translations":[{"id":"1","chinese":"未结束"']){
  assert.deepEqual(takeRecovered(await errorOf(delta(invalid)+end())),[]);
 }
 const duplicate=cut.replace('"id":"4"','"id":"1"');
 assert.deepEqual(takeRecovered(await errorOf(delta(duplicate)+end())),['2','3'].map(row));
});
for(const reason of ['暂停','取消']){
 test(reason+'和超时不保存片段或发起补译',async()=>{
  const abort=new AbortController();
  let count=0;
  await assert.rejects(translateBatch(ids.map(id=>({id})),{
   signal:abort.signal,request:async()=>{count++;abort.abort(Error(reason));return readChatGPTStream(stream(delta(cut)+end()),null,null,ids);},
   single:()=>assert.fail(),save:()=>assert.fail()
  }),new RegExp(reason));assert.equal(count,1);
  await assert.rejects(completeChatGPT({respond:()=>{throw new DOMException('timeout','TimeoutError');}},{model:'mock'},'s','t',{referenceBatchIds:ids}),e=>!takeRecovered(e)&&e.name==='TimeoutError');
 });
}
test('第四项任意位置的前缀截断不丢前三项，截断到右花括号才承认第四项',async()=>{
 const full=JSON.stringify({translations:[...ids.slice(0,3).map(row),{id:'4',chinese:escaped}]});
 for(let i=full.indexOf('{"id":"4"');i<=full.length;i++){
  let error;
  try{await readChatGPTStream(stream(delta(full.slice(0,i))+end()),null,null,ids);}catch(e){error=e;}
  assert.deepEqual(takeRecovered(error).map(r=>r.id),i<full.length-2?ids.slice(0,3):ids,'截断偏移 '+i);
 }
});
test('非法中间条目不能遮住后续的重复 ID，矛盾的终态不可恢复',async()=>{
 const text=JSON.stringify({translations:[row('1'),{id:'2',chinese:null},{id:'1',chinese:'另译'},row('3')]});
 for(const status of ['incomplete','cancelled','failed','completed']){
  const response={status,incomplete_details:{reason:'max_output_tokens'}};
  const output=status==='incomplete'?text:cut;
  await assert.rejects(readChatGPTStream(stream(delta(output)+frame({type:'response.incomplete',response})),null,null,ids),e=>{
   const recovered=takeRecovered(e)??[];
   assert.ok(!recovered.some(r=>r.id==='1'));
   if(status!=='incomplete')assert.equal(recovered.length,0);
   return true;
  });
 }
});
test('恢复保存中取消只保留已提交的条目，不再补译',async()=>{
 const abort=new AbortController(),saved=[];
 await assert.rejects(translateBatch(ids.map(id=>({id})),{
  signal:abort.signal,request:()=>readChatGPTStream(stream(delta(cut)+end()),null,null,ids),
  single:()=>assert.fail(),save:async item=>{saved.push(item.id);abort.abort(Error('停止'));},
 }),/停止/);
 assert.deepEqual(saved,['1']);
});
test('输出超限与取消、失败、拒绝信号冲突时直接报错，不自动拆批重发',async()=>{
 for(const extra of [{status:'cancelled'},{status:'failed'},{error:{code:'failed'}},{output:[{type:'message',content:[{type:'refusal'}]}]}]){
  let sends=0;
  const response={incomplete_details:{reason:'max_output_tokens'},...extra};
  await assert.rejects(translateBatch(ids.map(id=>({id})),{
   request:()=>{sends++;return readChatGPTStream(stream(delta(cut)+frame({type:'response.incomplete',response})),null,null,ids);},
   single:()=>assert.fail(),save:()=>assert.fail()
  }),e=>e.category==='chatgpt_response');
  assert.equal(sends,1);
 }
});
