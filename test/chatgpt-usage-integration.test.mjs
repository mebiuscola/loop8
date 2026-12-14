import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,click,waitText,waitFor} from './helpers/app.mjs';
import {chatgptReport} from '../lib/chatgpt-usage.mjs';
import {createUsage} from '../lib/model-usage.mjs';

test('按同模型同推理的正文运行比较，排除失败、补译和缺失数据，风险支出只加一次',()=>{
 const rows=[10,20,30,888,999,777,555,45].map((total,i)=>({
  task:'referenceTranslation',model:'test',effort:'low',run:String(i),at:i,total,sourceChars:1000,
  ...(i===3?{effort:'high'}:i===4?{model:'other'}:i===5?{retry:true,failed:true,repeated:true}:i===6?{sourceChars:null}:{})
 }));
 const report=()=>chatgptReport(rows,{referenceTranslation:'正文'},'week',false);
 assert.deepEqual(report().baseline,{latest:45,median:20,samples:3});
 assert.deepEqual(report().flagged,{requests:1,known:1,total:777});
 rows.shift();assert.equal(report().baseline,null);
});
test('本机助手、设置页和剪贴板读取同一份 ChatGPT 诊断，不混入其他服务或用户标识',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'classroom-chatgpt-diagnosis-'));
 const log=createUsage(join(dir,'model-usage'));
 for(const provider of ['api','chatgpt-plan']){
  await log.track({provider,model:'private-model'},{route:'referenceTranslation'},async o=>{
   o.onDispatch({sourceChars:1000,instructionChars:1400,payloadChars:1100,blocks:2,termChars:60,repeated:false});
   o.onUsage({input_tokens:600,output_tokens:300});return 'secret-content';
  });
 }
 const cwd=new URL('..',import.meta.url);
 const child=spawn(process.execPath,['server.mjs'],{cwd,env:{...process.env,CLASSROOM_DATA:dir,CLASSROOM_TEST_COPY:'1',PORT:'0'},stdio:['ignore','pipe','ignore']});
 let ui,base;
 child.stdout.on('data',chunk=>base??=chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);
 try{
  for(let i=0;i<250&&!base;i++)await sleep(40);
  assert.ok(base);
  const result=await promisify(execFile)(process.execPath,['scripts/chatgpt-usage.mjs','week',new URL(base).port],{cwd});
  const {chatgpt}=await (await fetch(base+'/api/usage')).json();
  assert.equal(chatgpt.total,900);assert.equal(result.stdout.trim(),chatgpt.text);
  assert.match(chatgpt.text,/每千原文字符 900/);assert.doesNotMatch(chatgpt.text,/private|secret/);
  try{await browserExecutable();}catch{return t.skip('无 Chromium');}
  ui=await launchRenderer(base,{});await openApp(ui,'/settings');
  await click(ui,'用量统计','.nav button');
  await waitText(ui,'ChatGPT 用量诊断','main');
  await ui.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>{window.copied=v}}});true");
  await click(ui,'复制诊断摘要');await waitText(ui,'已复制诊断摘要','main');
  assert.equal(await ui.evaluate('window.copied'),chatgpt.text);
  await click(ui,'诊断明细','main summary');await ui.screenshot(320,800);
  await waitFor(ui,"document.querySelector('.settings .body').scrollWidth<=document.querySelector('.settings .body').clientWidth+1");
 }finally{
  await ui?.close();if(child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}
  await rm(dir,{recursive:true,force:true});
 }
});
test('可比较时分开归因到正文输入与输出，长度缺失不推定为零',()=>{
 const rows=[1,2,3,4].map(i=>({task:'referenceTranslation',model:'test',effort:'low',run:String(i),at:i,
  input:i===4?900:500,output:300,total:i===4?1200:800,sourceChars:1000,termChars:i===4?500:20,instructionChars:120}));
 const report=()=>chatgptReport(rows,{referenceTranslation:'正文'},'week',false);
 assert.match(report().advice,/术语/);assert.equal(report().drivers.input.median,500);
 delete rows[0].termChars;assert.equal(report().drivers.termChars,undefined);
 rows[3].input=500;rows[3].output=700;assert.match(report().advice,/输出增幅/);
});
