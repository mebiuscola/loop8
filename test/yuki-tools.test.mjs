// Isolated browser exercise. testCopy prevents automatic provider inspection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {go,waitFor,waitText,click,fill} from './helpers/app.mjs';

test('Yuki · 概念筛选、新建与说明，搜索弹窗，设置分区与服务定位',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(join(tmpdir(),'loop8-yuki-tools-'));
 const child=spawn(process.execPath,['server.mjs'],{
  cwd:new URL('..',import.meta.url),windowsHide:true,stdio:['ignore','pipe','ignore'],
  env:{...process.env,CLASSROOM_DATA:dir,CLASSROOM_TEST_COPY:'1',PORT:'0'}
 });
 let base,ui;
 child.stdout.on('data',b=>{base??=String(b).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];});
 try{
  for(let i=0;i<300&&!base;i++)await sleep(30);
  assert.ok(base);
  assert.equal((await (await fetch(base+'/api/settings/editor')).json()).testCopy,true);
  assert.equal((await fetch(base+'/yuki/')).status,200);
  const seed=await fetch(base+'/api/concepts',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({type:'concept',name:'Second'})});
  assert.ok(seed.ok);
  ui=await launchRenderer(base,{});
  await ui.screenshot(1280,860);
  await ui.evaluate("setTimeout(()=>location.href='/yuki/#/concepts',0);true");
  await click(ui,'新建条目');
  await fill(ui,'名称','Echo');
  await fill(ui,'别名','Resonance');
  await click(ui,'保存','dialog button');
  await waitText(ui,'Echo','.y-index');
  await waitFor(ui,"document.querySelectorAll('.y-index li').length===2");
  await fill(ui,'[aria-label="搜索条目"]','resonance');
  await waitFor(ui,"document.querySelectorAll('.y-index li').length===1");
  await waitText(ui,'Echo','.y-index li');
  await click(ui,/^人物/,'.y-index button');
  await waitText(ui,'没有符合的条目');
  await click(ui,'清除筛选');
  await click(ui,/Echo/,'.y-index a');
  await fill(ui,'我的说明','Synthetic note');
  await click(ui,'保存说明');
  await waitText(ui,'已保存','.y-entry');
  await ui.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}));true");
  await waitFor(ui,"!!document.querySelector('dialog.search[open]')");
  await ui.evaluate("document.querySelector('dialog.search .close').click();true");
  await go(ui,'/settings');
  await click(ui,'MinerU','.y-settings button');
  await waitFor(ui,"document.querySelector('.y-settings .body').scrollTop>0");
  await click(ui,'用量统计','.y-settings .nav button');
  await waitFor(ui,"!!document.querySelector('.y-settings [aria-label=每周剩余百分比]')");
  await waitText(ui,'本机模型请求','.y-settings');
  await click(ui,'原页预览');
  await waitText(ui,'Edge / Chrome','.y-settings');
  await waitFor(ui,"document.querySelector('.y-settings .body').scrollTop===0");
 }finally{
  await ui?.close();
  child.kill();
  if(child.exitCode===null&&child.signalCode===null)await new Promise(resolve=>child.once('exit',resolve));
  await rm(dir,{recursive:true,force:true});
 }
});
