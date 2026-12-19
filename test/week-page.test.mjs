// Card 030 (fixed acceptance test): the week page replaces the overview. It runs 课前 → 课中 → 课后,
// leads with one next step (the page's only primary button), shows the week's loop with "现在" on the
// part in hand, writes states in words (no "–") and never repeats a class's type as its title.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,go,waitFor,waitText,text} from './helpers/app.mjs';

const day=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};

test('week page: three parts in order, one next step, the loop marks now, states in words',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-week-ui-'));
 await writeFile(path.join(dir,'courses.json'),JSON.stringify({schema:1,courses:[{id:'c_debate',name:'Debate',created:'2026-10-01T00:00:00.000Z'}]}));
 const weeks=[
  {id:'Week_Fallacies_00000003',name:'Fallacies',week:3,files:[],bbText:'Read and answer.',sessions:[{id:'s1',type:'Lecture',title:'Lecture 1',date:day(-4),revision:1,srtId:'f2'}],prep:{total:2,unanswered:0,draft:0,discussing:0,final:2,bbChanged:false}},
  // Found 课前问题 are no longer a to-do (docs/tasks/040-prep-parts.md): this week's pre-class step is adding materials.
  {id:'Week_Rhetoric_00000004',name:'Rhetoric',week:4,files:[],sessions:[{id:'s2',type:'Seminar',title:'Seminar',date:day(3),revision:0}]},
 ];
 for(const w of weeks){
  await mkdir(path.join(dir,'classes',w.id,'Source'),{recursive:true});
  await writeFile(path.join(dir,'classes',w.id,'project.json'),JSON.stringify({courseId:'c_debate',created:'2026-10-0'+w.week+'T00:00:00.000Z',status:'idle',stage:'',revision:0,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,chat:[],...w}));
 }
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/Week_Rhetoric_00000004/overview',{width:1440,height:1000});
  const page=`document.querySelector('[role="region"][aria-label="本周"]')`;
  await waitFor(ui,`!!${page}&&!!${page}.querySelector('[aria-label="下一步"]')`,{label:'week page with a next step'});

  // Header: course and week, class day and countdown.
  const head=await text(ui,'[role="region"][aria-label="本周"] header');
  assert.match(head,/Debate · 第 4 周/);assert.match(head,/还有 3 天/);

  // One next step, and it is the page's only primary button.
  assert.match(await text(ui,'[aria-label="下一步"]'),/添加课件或参考文献/);
  assert.equal(await ui.evaluate(`${page}.querySelectorAll('.btn-primary').length`),1,'one primary button on the page');

  // The parts in class order.
  const order=await ui.evaluate(`[...${page}.querySelectorAll('section[aria-label]')].map(s=>s.getAttribute('aria-label')).filter(l=>['课前','课中','课后'].includes(l)).join('|')`);
  assert.equal(order,'课前|课中|课后');
  assert.match(await text(ui,'section[aria-label="课前"]'),/课前问题/);

  // The loop marks "现在" on the part in hand (课前 here).
  assert.match(await text(ui,'[aria-label="本周循环"]'),/课前[^课]*现在/);

  // States in words; a class whose title is its type is named once.
  const all=await text(ui,'[role="region"][aria-label="本周"]');
  assert(!/–/.test(all),'no dash used as a state');
  assert(!/Seminar · Seminar/.test(all),'type and title are not repeated');
  assert.match(await text(ui,'section[aria-label="课中"]'),/缺字幕/);

  // Another week: subtitles in, no script → the next step is the script, and 课后 is now.
  await go(ui,'#/w/Week_Fallacies_00000003/overview');
  await waitText(ui,'生成「Lecture 1」讲稿','[aria-label="下一步"]');
  // Found questions: how many parts, no count of what is final.
  const pre=await text(ui,'section[aria-label="课前"]');
  assert.match(pre,/课前问题[\s\S]*2 部分[\s\S]*已找题/);assert.doesNotMatch(pre,/已定稿|未开始/);
  assert.match(await text(ui,'[aria-label="本周循环"]'),/课后[^课]*现在/);
 }finally{await ui?.close?.();child.kill();await rm(dir,{recursive:true,force:true});}
});
