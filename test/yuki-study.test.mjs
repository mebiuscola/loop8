import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable, launchRenderer} from '../lib/browser-render.mjs';
import {click, fill, go, waitFor, waitText} from './helpers/app.mjs';

test('Yuki study: focus without losing a draft, review by heading and switch scope without starting generation',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-yuki-study-'));
 const id='Week_Study_01', folder=path.join(dir,'classes',id);
 await mkdir(path.join(folder,'Source'),{recursive:true});
 await mkdir(path.join(folder,'Output'));
 const weekly={generation:'one',materialRevision:0,selectedSessionIds:[],availableSessionIds:[],sessionInputs:[]};
 await writeFile(path.join(folder,'project.json'),JSON.stringify({
  id,name:'Test week',created:'2026-01-01T00:00:00Z',schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,
  status:'idle',stage:'',revision:0,materialRevision:0,bbText:'',files:[],chat:[],weekly,
  sessions:[{id:'s1',type:'Seminar',title:'Revision',revision:0}]
 }));
 await writeFile(path.join(folder,'Output','Weekly_Deep_Dive.md'),
  '# Week\n\n## First section\n\n'+'Synthetic paragraph.\n\n'.repeat(40)+'## Second section\n\nEnd.');
 const server=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:'0',CLASSROOM_DATA:dir},stdio:['ignore','pipe','ignore']});
 let base,ui;
 server.stdout.on('data',b=>base??=String(b).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);
 try{
  for(let i=0;i<300&&!base;i++)await sleep(30);
  assert.ok(base);
  const api=async (url,body)=>{
   const r=await fetch(base+'/api/projects/'+id+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
   assert.ok(r.ok,'fixture '+url+' '+r.status);
   return r.json();
  };
  const {result:q}=await api('/prep-question',{action:'add',text:'What has changed?'});
  ui=await launchRenderer(base);
  await ui.screenshot(1366,810);
  await ui.evaluate(`setTimeout(()=>location.href='/yuki/#/w/${id}/prep/${q}',0);true`);
  await waitFor(ui,`!!document.querySelector('.frame [aria-label="答案"]')`);
  await click(ui,'自己写');
  await fill(ui,'第 1 段英文','My answer.');
  await ui.evaluate(`document.querySelector('[aria-label="第 1 段英文"]').dispatchEvent(new FocusEvent('blur'));true`);
  await click(ui,'题目清单','button[aria-expanded]');
  await waitFor(ui,`!document.querySelector('aside[aria-label="题目清单"]').getClientRects().length`);
  await click(ui,'讨论','button[aria-expanded]');
  await waitFor(ui,`document.querySelector('aside[aria-label="讨论"]').getClientRects().length`);
  await waitText(ui,'已保存','[aria-label="答案"]');
  assert.equal((await api('/prep')).questions[0].answer.paragraphs[0].english,'My answer.');
  await click(ui,'题目清单','button[aria-expanded]');
  await waitFor(ui,`document.querySelector('aside[aria-label="讨论"]').clientWidth>200 &&
   document.querySelector('aside[aria-label="题目清单"]').clientWidth>200 &&
   document.querySelector('[aria-label="第 1 段英文"]').clientWidth>400`);
  // 窄屏下清单、编辑和讨论共用一块空间，始终有且仅有一个面板可见。
  await ui.screenshot(390,815);
  const pane=name=>waitFor(ui,`[...document.querySelectorAll('.prep > [aria-label]')].filter(e=>e.clientWidth>0).map(e=>e.getAttribute('aria-label')).join()===${JSON.stringify(name)}`,{label:'窄屏 '+name});
  await pane('题目清单');
  await click(ui,/What has changed/,'aside button');
  await pane('答案');
  await click(ui,'讨论','.study .strip button');
  await pane('讨论');
  await click(ui,'讨论','.study .strip button');
  await pane('答案');
  assert.equal(await ui.evaluate(`document.querySelector('[aria-label="第 1 段英文"]').value`),'My answer.');
  await ui.screenshot(1366,810);
  await click(ui,'定稿');
  await waitText(ui,'取消定稿','[aria-label="答案"]');
  assert.equal((await api('/prep')).questions[0].final,true);
  await go(ui,'/w/'+id+'/deepdive/week');
  await waitText(ui,'Second section','[data-dive-body]');
  await click(ui,/Second section/,'nav[aria-label="文章目录"] button');
  await waitFor(ui,'document.querySelector("[data-dive-body]").scrollTop>100');
  await click(ui,/Revision/,'nav[aria-label="Deep Dive 清单"] a');
  await waitText(ui,'去课堂生成讲稿');
  await ui.screenshot(600,800);
  await waitFor(ui,`document.querySelector("[data-dive-body]").clientWidth>350 &&
   document.documentElement.scrollWidth<=innerWidth`);
  assert.deepEqual((await api('')).tasks??{},{});
 }finally{
  await ui?.close();
  server.kill();
  await rm(dir,{recursive:true,force:true});
 }
});
