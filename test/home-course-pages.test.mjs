// Card 029 (fixed acceptance test): the home page and the course page. The app opens on the home
// page; it shows the next class with a countdown, this week's work in three columns (课前 / 课中 /
// 课后) that a course filter narrows, where reading left off, and the semester loop (each course, a
// cell per week in three parts). A course page lists its weeks as cards with one next step each.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,go,waitFor,waitText,click,text} from './helpers/app.mjs';

const day=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};

test('home page and course page: next class, three columns, course filter, reading card, semester loop, week cards',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-home-ui-'));
 await writeFile(path.join(dir,'courses.json'),JSON.stringify({schema:1,courses:[{id:'c_debate',name:'Debate',created:'2026-10-01T00:00:00.000Z'},{id:'c_visual',name:'Visual',created:'2026-10-02T00:00:00.000Z'}]}));
 const weeks=[
  // Debate W3: class held four days ago, subtitles in, script not generated.
  {id:'Week_Fallacies_00000003',name:'Fallacies',courseId:'c_debate',week:3,files:[{id:'f1',name:'Slides.pdf',role:'ppt'}],sessions:[{id:'s1',type:'Lecture',title:'Lecture 1',date:day(-4),revision:1,srtId:'f2'}],prep:{total:2,unanswered:0,draft:0,discussing:0,final:2,bbChanged:false}},
  // Debate W4: class in three days; two of three pre-class questions final.
  {id:'Week_Rhetoric_00000004',name:'Rhetoric',courseId:'c_debate',week:4,files:[],sessions:[{id:'s2',type:'Seminar',title:'Seminar 2',date:day(3),revision:0}],prep:{total:3,unanswered:1,draft:0,discussing:0,final:2,bbChanged:false}},
  // Visual W6: class held yesterday without subtitles.
  {id:'Week_Gaze_00000006',name:'Gaze',courseId:'c_visual',week:6,files:[],sessions:[{id:'s3',type:'Lecture',title:'Lecture 6',date:day(-1),revision:0}]},
 ];
 for(const w of weeks){
  await mkdir(path.join(dir,'classes',w.id,'Source'),{recursive:true});
  await writeFile(path.join(dir,'classes',w.id,'project.json'),JSON.stringify({created:'2026-10-0'+w.week+'T00:00:00.000Z',status:'idle',stage:'',bbText:'',revision:0,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,chat:[],...w}));
 }
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  ui=await launchRenderer(base,{});
  // A week was open last time; the app still opens on the home page.
  await openApp(ui,'/w/Week_Fallacies_00000003/read');
  await waitText(ui,'Fallacies','header');
  await openApp(ui,'',{width:1440,height:1000});
  const home=`document.querySelector('[role="region"][aria-label="首页"]')`;
  await waitFor(ui,`!!${home}`,{label:'home page'});
  await sleep(300);
  assert.equal(await ui.evaluate('location.hash'),'','the home page stays');

  // Next class: course, week and a countdown.
  const next=await text(ui,'[aria-label="下一节课"]');
  assert.match(next,/Debate[\s\S]*W4 · Rhetoric/);assert.match(next,/还有 3 天/);
  assert.match(next,/课前问题 2\/3 已定稿/);

  // This week's work, grouped 课前 / 课中 / 课后, each item linking to its place.
  const col=name=>text(ui,`[aria-label="${name}"]`);
  assert.match(await col('课前'),/Rhetoric[\s\S]*课前问题 2\/3 已定稿/);
  assert.match(await col('课中'),/Lecture 6[\s\S]*缺字幕/);
  assert.match(await col('课后'),/Lecture 1[\s\S]*讲稿/);
  assert(!/Fallacies[\s\S]*课前问题/.test(await col('课前')),'a week whose questions are all final has nothing left before class');

  // The course filter narrows the columns.
  await click(ui,'Visual','[aria-label="按课程筛选"] button');
  await waitFor(ui,`!document.querySelector('[aria-labelledby="todo-title"]').textContent.includes('Rhetoric')`,{label:'filtered to Visual'});
  assert.match(await col('课中'),/Lecture 6/);
  await click(ui,'全部','[aria-label="按课程筛选"] button');

  // Where reading left off (the week's reading page was opened above).
  assert.match(await text(ui,'[aria-label="接着上次读的地方"]'),/阅读[\s\S]*Debate · W3 · Fallacies/);

  // Semester loop: a row per course, a cell per week naming its three parts.
  const loop=`document.querySelector('[aria-label="学期循环"]')`;
  assert(await ui.evaluate(`[...${loop}.querySelectorAll('a[aria-label]')].some(a=>/W4 · Rhetoric/.test(a.getAttribute('aria-label'))&&/课前/.test(a.getAttribute('aria-label'))&&/课后/.test(a.getAttribute('aria-label')))`),'week cells say their three parts');
  assert(await ui.evaluate(`[...${loop}.querySelectorAll('a[aria-label]')].find(a=>/W6 · Gaze/.test(a.getAttribute('aria-label'))).getAttribute('href').includes('Week_Gaze_00000006')`));

  // The course list has a home entry; a course name opens its course page.
  await waitFor(ui,`!!document.querySelector('nav[aria-label="课程"] a[href="#/"]')`,{label:'home link in the course list'});
  await click(ui,'Debate','nav[aria-label="课程"] a');
  await waitFor(ui,`location.hash==='#/c/c_debate'&&!!document.querySelector('[role="region"][aria-label="课程 Debate"]')`,{label:'course page'});
  const page=await text(ui,'[role="region"][aria-label="课程 Debate"]');
  assert.match(page,/W3[\s\S]*Fallacies[\s\S]*W4[\s\S]*Rhetoric/,'weeks in week order, like the course list');
  assert.match(page,/下一步：完成课前问题/);
  assert.match(page,/下一步：生成「Lecture 1」讲稿/);
  assert.match(await text(ui,'nav[aria-label="位置"]'),/Debate/);
  // Adding a week from the course page defaults to the week after the last one.
  await click(ui,'添加一周','[role="region"] button');
  await waitFor(ui,`document.querySelector('dialog[open] select')?.value==='5'`,{label:'add week 5'});
  await ui.evaluate(`document.querySelector('dialog[open]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));true`);
  // A week card opens the week.
  await click(ui,/Rhetoric/,'[role="region"] a');
  await waitFor(ui,`location.hash.startsWith('#/w/Week_Rhetoric_00000004')`,{label:'week opens'});
 }finally{await ui?.close?.();child.kill();await rm(dir,{recursive:true,force:true});}
});
