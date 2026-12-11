// 课前问题 keeps a usable answer column when a side panel (我的笔记 / 提问) takes room (docs/UI-ISSUES.md 2026-12-11):
// the columns follow the workspace width, not the window width.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {listenSafe} from '../lib/ports.mjs';
import {openApp,waitFor,click} from './helpers/app.mjs';

const Q='What does the author mean by distant reading?';
test('课前问题: the answer stays readable with the notes panel open, at a wide and a medium window',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-layout-'));
 const mock=http.createServer(async(req,res)=>{
  let raw='';for await(const c of req)raw+=c;
  const system=JSON.parse(raw).messages[0].content;
  const answer=system.includes('Pre-class question finding')?{questions:[{text:Q,quote:Q}]}
   :{paragraphs:[{english:'Distant reading means reading many texts at once, at the scale of a literary system.',chinese:'远读指在文学系统的尺度上同时读很多文本。'}],evidence:[],uncertainty:'暂无'};
  res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}));
 });
 await listenSafe(mock);
 await writeFile(path.join(data,'settings.json'),JSON.stringify({baseUrl:'http://127.0.0.1:'+mock.address().port,apiKey:'k',model:'m',contextChars:60000}));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:data,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<300&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>(await fetch(base+url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
  const week=await call('/api/projects',{name:'W3'});
  await call('/api/projects/'+week.id+'/bb',{text:'Read the chapter. '+Q});
  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/'+week.id+'/prep',{width:1440,height:900});
  await click(ui,'从课程说明找题');
  await waitFor(ui,`document.querySelector('[aria-label="题目清单"]')?.textContent.includes('distant reading')`,{label:'question found'});
  await click(ui,'和 AI 一起起草');
  await waitFor(ui,`[...document.querySelectorAll('[aria-label="答案"] textarea')].some(e=>e.value.includes('Distant reading means'))`,{label:'draft shown',timeout:20000});
  await click(ui,'我的笔记');
  await waitFor(ui,`[...document.querySelectorAll('h2,strong,header')].some(e=>e.textContent.includes('我的笔记'))&&document.querySelector('aside')`,{label:'notes panel open'});
  const measure=`(()=>{const a=document.querySelector('[aria-label="答案"]'),box=[...a.querySelectorAll('textarea')].find(e=>e.value.includes('Distant reading means')),
   title=a.querySelector('.qline'),done=[...a.querySelectorAll('button')].find(b=>b.textContent.trim()==='定稿');
   const r=x=>x.getBoundingClientRect(),tr=r(title),dr=r(done);
   return {answer:Math.round(r(a).width),box:Math.round(r(box).width),overlap:dr.left<tr.right&&dr.right>tr.left&&dr.top<tr.bottom&&dr.bottom>tr.top};})()`;
  for(const [width,height] of [[1440,900],[1280,800]]){
   await ui.screenshot(width,height);await sleep(300);
   const m=await ui.evaluate(measure);
   assert(m.answer>=440,`answer column ${m.answer}px at ${width}px with the notes panel open`);
   assert(m.box>=300,`answer text box ${m.box}px at ${width}px`);
   assert.equal(m.overlap,false,'定稿 does not cover the question');
  }
 }finally{await ui?.close?.();child.kill();mock.close();await rm(data,{recursive:true,force:true});}
});
