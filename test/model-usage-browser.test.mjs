import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,click,fill,waitText,reload,waitFor} from './helpers/app.mjs';

test('设置中的用量统计可记录周剩余读数，跨刷新保留，窄屏可用',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Chrome / Edge');}
 const dir=await mkdtemp(join(tmpdir(),'classroom-usage-ui-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,CLASSROOM_TEST_COPY:'1',PORT:'0'},stdio:['ignore','pipe','ignore']});
 let ui,base;
 child.stdout.on('data',chunk=>base??=chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);
 try{
  for(let i=0;i<250&&!base;i++)await sleep(40);
  assert.ok(base);
  assert.equal((await fetch(base+'/api/usage')).status,200);
  ui=await launchRenderer(base,{});await openApp(ui,'/settings');
  await click(ui,'用量统计','.nav button');
  await fill(ui,'每周剩余百分比','69');await click(ui,'开始记录');
  await waitText(ui,'结束记录','main');
  await reload(ui);await fill(ui,'每周剩余百分比','66');await click(ui,'结束记录');
  await waitText(ui,'3 个百分点','main');
  await ui.screenshot(390,820);
  await waitFor(ui,"document.querySelector('.settings .body').scrollWidth<=document.querySelector('.settings .body').clientWidth+1");
 }finally{
  await ui?.close();if(child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}
  await rm(dir,{recursive:true,force:true});
 }
});
