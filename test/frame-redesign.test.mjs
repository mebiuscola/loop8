// Card 028 (fixed acceptance test): the new frame. Brand, breadcrumb "course / week", the five
// workspaces as a pill group with counts, task button in words; course-list forms as dialogs that
// Escape closes, one at a time; "添加一周" defaults to the week after the last one; Escape inside the
// side panel closes it; side panels float over a narrow work area; a workspace picker on a phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,go,reload,waitFor,waitText,click,text} from './helpers/app.mjs';

const ESC=target=>`(${target}).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));true`;

test('frame: breadcrumb, workspace pills, dialogs closed by Escape, next week by default, floating side panel, phone picker',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-frame-ui-'));
 await writeFile(path.join(dir,'courses.json'),JSON.stringify({schema:1,courses:[{id:'c_debate',name:'Debate',created:'2026-10-01T00:00:00.000Z'}]}));
 const weeks=[['Week_Fallacies_00000003','Fallacies',3,[{id:'s1',title:'Lecture 1',type:'lecture'}]],['Week_Rhetoric_00000004','Rhetoric',4,[]]];
 for(const [id,name,week,sessions] of weeks){
  await mkdir(path.join(dir,'classes',id,'Source'),{recursive:true});
  await writeFile(path.join(dir,'classes',id,'project.json'),JSON.stringify({id,name,courseId:'c_debate',week,created:'2026-10-0'+week+'T00:00:00.000Z',status:'idle',stage:'',files:[],bbText:'',revision:0,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,sessions,chat:[]}));
 }
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/Week_Fallacies_00000003/overview');

  // Brand and breadcrumb: course, then the week in the one spelling used everywhere.
  await waitText(ui,'Loop8','nav[aria-label="课程"]');
  await waitFor(ui,`!!document.querySelector('nav[aria-label="位置"]')`,{label:'breadcrumb'});
  assert.match(await text(ui,'nav[aria-label="位置"]'),/Debate[\s\S]*W3 · Fallacies/);

  // Workspaces: a pill group; the chosen one is marked; counts show what each holds.
  const tabs=`document.querySelector('nav[aria-label="工作区"]')`;
  await waitFor(ui,`${tabs}&&${tabs}.querySelector('[aria-current="page"]')?.textContent.includes('本周')`,{label:'本周 is the current workspace'});
  assert.match(await text(ui,'nav[aria-label="工作区"]'),/课堂\s*1/,'the class count is shown on its tab');

  // Course menu: one floating menu; Escape closes it.
  await ui.evaluate(`document.querySelector('button[aria-label="课程「Debate」更多操作"]').click();true`);
  await waitFor(ui,`!!document.querySelector('[role="menu"]')`,{label:'course menu opens'});
  await ui.evaluate(ESC(`document.querySelector('[role="menu"]')`));
  await waitFor(ui,`!document.querySelector('[role="menu"]')`,{label:'Escape closes the menu'});

  // "添加一周" (in the course's ⋯ menu; card 033 took the hover button out of the list) opens a
  // dialog that defaults to the week after the last one (weeks 3 and 4 → 5).
  await ui.evaluate(`document.querySelector('button[aria-label="课程「Debate」更多操作"]').click();true`);
  await click(ui,'添加一周','[role=menuitem]');
  await waitFor(ui,`!!document.querySelector('dialog[open] select')`,{label:'add-week dialog'});
  assert.equal(await ui.evaluate(`document.querySelector('dialog[open] select').value`),'5');
  await ui.evaluate(ESC(`document.querySelector('dialog[open]')`));
  await waitFor(ui,`!document.querySelector('dialog[open]')`,{label:'Escape closes the dialog'});

  // "新建课程" is a dialog too, and opening it closes any open menu.
  await ui.evaluate(`document.querySelector('button[aria-label="课程「Debate」更多操作"]').click();true`);
  await waitFor(ui,`!!document.querySelector('[role="menu"]')`,{label:'menu again'});
  await click(ui,'新建课程');
  await waitFor(ui,`!!document.querySelector('dialog[open]')&&!document.querySelector('[role="menu"]')`,{label:'one layer at a time'});
  await ui.evaluate(ESC(`document.querySelector('dialog[open]')`));
  await waitFor(ui,`!document.querySelector('dialog[open]')`,{label:'new-course dialog closed'});

  // The task button speaks in words (no tasks: a quiet button named 后台任务).
  assert(await ui.evaluate(`!![...document.querySelectorAll('header button')].find(b=>(b.getAttribute('aria-label')||b.textContent).includes('后台任务'))`));

  // 我的笔记: Escape inside the panel closes it.
  await click(ui,'我的笔记');
  await waitFor(ui,`!!document.querySelector('aside[aria-label="我的笔记"]')`,{label:'notes panel open'});
  await ui.evaluate(ESC(`document.querySelector('aside[aria-label="我的笔记"]')`));
  await waitFor(ui,`!document.querySelector('aside[aria-label="我的笔记"]')`,{label:'Escape closes the notes panel'});

  // A middling window: opening 提问 folds the course list so work area and panel stay side by side;
  // closing it brings the list back.
  await ui.screenshot(1100,900);await go(ui,'/w/Week_Rhetoric_00000004/overview');await reload(ui);
  await click(ui,'提问');
  await waitFor(ui,`!!document.querySelector('aside[aria-label="提问"]')&&document.querySelector('.frame').classList.contains('sidebar-collapsed')`,{label:'ask open, course list folded'});
  const beside=await ui.evaluate(`(()=>{const m=document.querySelector('.main').getBoundingClientRect(),a=document.querySelector('aside[aria-label="提问"]').getBoundingClientRect();return {main:m.width,right:m.right,left:a.left};})()`);
  assert(beside.main>=600&&beside.right<=beside.left+1,`side by side with room (${JSON.stringify(beside)})`);
  await click(ui,'提问');
  await waitFor(ui,`!document.querySelector('.frame').classList.contains('sidebar-collapsed')`,{label:'course list back'});

  // Too narrow even then: the panel floats over the work area instead of squeezing it.
  await ui.screenshot(820,900);await sleep(100);
  await click(ui,'提问');
  await waitFor(ui,`!!document.querySelector('aside[aria-label="提问"]')`,{label:'ask panel open'});
  const widths=await ui.evaluate(`(()=>{const main=document.querySelector('.main').getBoundingClientRect().width,nav=document.querySelector('nav[aria-label="课程"]').getBoundingClientRect().width;return {main,nav,win:innerWidth};})()`);
  assert(widths.main>=widths.win-widths.nav-2,`work area keeps its width (${JSON.stringify(widths)})`);
  await click(ui,'提问');

  // Phone width: the workspaces become one picker.
  await ui.screenshot(390,800);await go(ui,'/w/Week_Fallacies_00000003/class');await reload(ui);
  await waitFor(ui,`document.querySelector('select[aria-label="工作区"]')?.getClientRects().length>0`,{label:'workspace picker on a phone'});
 }finally{await ui?.close?.();child.kill();await rm(dir,{recursive:true,force:true});}
});
