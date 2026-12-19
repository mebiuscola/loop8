// Course list grouped by course: create a course, add a week, group old weeks by name.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,waitFor,waitText,click,fill,text} from './helpers/app.mjs';

test('course list: new course, add a week by number, group old weeks by name after seeing the plan',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-courses-ui-'));
 for(const [id,name,created] of [['Week_DebateW4_00000001','DebateW4','2026-10-01'],['Week_DebateW8_00000002','DebateW8','2026-10-29'],['Week_Misc_00000003','Misc notes','2026-10-02']]){
  await mkdir(path.join(dir,'classes',id,'Source'),{recursive:true});
  await writeFile(path.join(dir,'classes',id,'project.json'),JSON.stringify({id,name,created:created+'T00:00:00.000Z',status:'idle',stage:'',files:[],bbText:'',revision:0,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,sessions:[],chat:[]}));
 }
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  ui=await launchRenderer(base,{});await openApp(ui,'');
  // Old weeks are listed under "未归类".
  await waitText(ui,'未归类','nav');
  assert.match(await text(ui,'nav'),/DebateW4[\s\S]*DebateW8|DebateW8[\s\S]*DebateW4/);

  // Group by name: the plan is shown first and nothing changes until confirmed.
  await click(ui,'按名称自动归类…');
  await waitText(ui,'DebateW4 → Debate（新建课程） · 第 4 周','dialog');
  await waitText(ui,'Misc notes：名称里看不出课程和周次','dialog');
  assert.deepEqual((await (await fetch(base+'/api/courses')).json()).courses,[]);
  await click(ui,'确认归类');
  await waitFor(ui,"!document.querySelector('dialog[open]')",{label:'plan dialog closed'});
  await waitFor(ui,`!!document.querySelector('nav section[aria-label="课程 Debate"]')`,{label:'Debate group'});
  const debate=await text(ui,'nav section[aria-label="课程 Debate"]');
  assert.match(debate,/W4[\s\S]*W8/,'weeks in week order');
  assert.doesNotMatch(debate,/DebateW/,'the course name repeated in a week name is not shown again');
  assert.match(await text(ui,'nav section[aria-label="未归类"]'),/Misc notes/);

  // A new course (a dialog), then the week dialog for it: a week chosen by number and named.
  await click(ui,'新建课程');
  await fill(ui,'新课程名称','Encounters');
  await click(ui,'创建');
  await waitFor(ui,`!!document.querySelector('dialog[open] select')&&document.querySelector('dialog[open]').textContent.includes('Encounters')`,{label:'week dialog opens for the new course'});
  await fill(ui,'第几周','7');
  await fill(ui,'本周名称','Travel writing');
  await click(ui,'添加');
  await waitText(ui,'W7 · Travel writing','nav section[aria-label="课程 Encounters"]');
  // The new week opens, and its overview shows course and week.
  await waitText(ui,'Encounters · 第 7 周','main');
  const weeks=await (await fetch(base+'/api/projects')).json();
  const added=weeks.find(w=>w.name==='Travel writing');assert.equal(added.week,7);
  // Week 4 is already in Debate: the week picker there marks it as taken.
  // (In the course's ⋯ menu since card 033.)
  await ui.evaluate(`document.querySelector('button[aria-label="课程「Debate」更多操作"]').click();true`);
  await click(ui,'添加一周','[role=menuitem]');
  await waitFor(ui,`!!document.querySelector('dialog[open] select')`,{label:'Debate week dialog'});
  assert(await ui.evaluate(`[...document.querySelectorAll('dialog[open] option')].find(o=>o.value==='4').disabled`));
 }finally{await ui?.close?.();child.kill();await rm(dir,{recursive:true,force:true});}
});
