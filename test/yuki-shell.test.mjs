import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {waitFor,waitText,click,fill} from './helpers/app.mjs';

async function server(t){
 const dir=await mkdtemp(path.join(tmpdir(),'loop8-yuki-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),windowsHide:true,
  env:{...process.env,CLASSROOM_TEST_COPY:'1',CLASSROOM_DATA:dir,PORT:'0'},stdio:['ignore','pipe','pipe']});
 t.after(async()=>{
  if(child.exitCode===null){const closed=once(child,'close');child.kill();await closed;}
  await rm(dir,{recursive:true,force:true});
 });
 let log='';child.stdout.on('data',b=>log+=b);
 for(let i=0;i<250&&!log.includes('http://');i++)await sleep(40);
 const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base);
 return base;
}

test('Yuki 和原版独立加载，静态资源使用同一套安全策略',async t=>{
 const base=await server(t);
 const original=await fetch(base+'/'),yuki=await fetch(base+'/yuki/');
 assert.equal(yuki.status,200);
 assert.equal(yuki.headers.get('content-security-policy'),original.headers.get('content-security-policy'));
 assert.equal(yuki.headers.get('cache-control'),'no-cache');
 assert.match(await original.text(),/\/next\/assets\//);
 const html=await yuki.text();
 assert.match(html,/Yuki/);
 const scripts=Array.from(html.matchAll(/src="(\/yuki\/assets\/[^"]+\.js)"/g),m=>m[1]);
 assert(scripts.length);
 for(const url of scripts)assert.equal((await fetch(base+url)).status,200);
 assert.equal((await fetch(base+'/yuki',{redirect:'manual'})).headers.get('location'),'/yuki/');
 assert.equal((await fetch(base+'/yuki/%2e%2e%2fserver.mjs')).status,400);
});

test('Yuki 书桌能新建课程和周，切换工作区和辅助面板，窄屏可用',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const base=await server(t),ui=await launchRenderer(base,{});
 t.after(()=>ui.close());
 await ui.screenshot(1440,900);
 await ui.evaluate("setTimeout(()=>location.href='/yuki/',0);true");
 await click(ui,'新建课程','main button');
 await fill(ui,'新课程名称','叙述学');
 await click(ui,'创建','dialog button');
 await fill(ui,'本周名称','时间的形式');
 await click(ui,'添加','dialog button');
 await waitFor(ui,"location.hash.endsWith('/overview')");
 await waitText(ui,'时间的形式','main');
 await click(ui,'阅读','nav a');
 await waitFor(ui,"location.hash.includes('/read')");
 await click(ui,'我的笔记','.topbar button');
 await waitFor(ui,"!!document.querySelector('.ask-slot aside')");
 await click(ui,'提问','.topbar button');
 await waitFor(ui,"!!document.querySelector('.ask textarea')&&document.querySelectorAll('.ask-slot aside').length===1");
 await click(ui,'提问','.topbar button');
 await click(ui,'书桌','nav a');
 await waitText(ui,'叙述学','main');
 await waitFor(ui,"!!document.querySelector('[aria-label=我的课程] a')");
 await click(ui,'课程','nav button');
 await fill(ui,'查找课程或周','虚构的课程');
 await waitText(ui,'没有匹配的课程或周','dialog');
 await fill(ui,'查找课程或周','时间的形式');
 await waitFor(ui,"document.querySelectorAll('dialog a.week').length===1");
 assert.equal(await ui.evaluate("Array.from(document.querySelectorAll('dialog button')).some(b=>b.textContent.includes('删除'))"),false);
 await click(ui,'关闭','dialog button');
 await click(ui,'搜索','.topbar button');
 await waitFor(ui,"!!document.querySelector('dialog[open] input')");
 await ui.evaluate("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}));true");
 for(const width of [1100,820,390,320]){
  await ui.screenshot(width,820);
  if(width<=800)assert.equal(await ui.evaluate(`document.querySelector('.topbar .find .label').getClientRects().length`),0,'窄屏搜索只用图标，避免与任务按钮重叠');
  await waitFor(ui,"document.documentElement.scrollWidth<=innerWidth&&document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+1",{label:'书桌宽度 '+width});
 }
});

test('Yuki 近七天能按天查课、切周、回到当天并进入所选的课堂',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const base=await server(t),ui=await launchRenderer(base,{});
 t.after(()=>ui.close());
 async function post(url,body){
  const response=await fetch(base+'/api/'+url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal(response.ok,true);
  return response.json();
 }
 const {id:courseId}=await post('courses',{name:'诗歌'});
 const {id}=await post('projects',{courseId,week:1,name:'韵律'});
 const date=new Date();
 date.setDate(date.getDate()+8);
 const local=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
 const {session}=await post('projects/'+id+'/sessions',{type:'Lecture',title:'格律与声音',date:local});
 await ui.screenshot(1280,800);
 await ui.evaluate("setTimeout(()=>location.href='/yuki/',0);true");
 const schedule='section[aria-label=课程日程]';
 await waitText(ui,'没有排课',schedule);
 await click(ui,/下一节课/,schedule+' button');
 await waitText(ui,'格律与声音',schedule);
 await click(ui,'今天',schedule+' button');
 await waitText(ui,'没有排课',schedule);
 await ui.evaluate("document.querySelector('[aria-label=后七天]').click();true");
 await waitText(ui,'格律与声音',schedule);
 await click(ui,/格律与声音/,schedule+' a');
 await waitFor(ui,`location.hash.endsWith('/class/${session.id}')`);
});

test('Yuki 与原版打开同一周，按部分显示已找题，不把未回答的题标为定稿',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const base=await server(t);
 const post=async(url,body)=>{
  const response=await fetch(base+'/api/'+url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.ok(response.ok);
  return response.json();
 };
 const {id:courseId}=await post('courses',{name:'比较文学'});
 const {id}=await post('projects',{courseId,week:2,name:'叙事结构'});
 const {result:q}=await post('projects/'+id+'/prep-question',{action:'add',text:'How does the text begin?'});
 const ui=await launchRenderer(base,{});
 t.after(()=>ui.close());
 await ui.screenshot(1280,800);
 for(const entry of ['/','/yuki/']){
  await ui.evaluate(`setTimeout(()=>location.href='${entry}#/w/${id}/overview',0);true`);
  await waitFor(ui,`location.pathname==='${entry}'&&document.querySelector('main')?.innerText.includes('叙事结构')`);
  const text=await ui.evaluate("document.querySelector('main').innerText");
  assert.match(text,/1 部分/);
  assert.match(text,/已找题/);
  assert.doesNotMatch(text,/已定稿|未作答/);
 }
 await click(ui,'书桌','nav a');
 await waitText(ui,'叙事结构','.feature h2');
 assert.doesNotMatch(await ui.evaluate("document.querySelector('.feature p').innerText"),/叙事结构/);
 await ui.evaluate(`location.hash='/w/${id}/prep/${q}';true`);
 await waitText(ui,'How does the text begin?','main .answer');
 assert.doesNotMatch(await ui.evaluate("document.querySelector('.study .strip').innerText"),/已定稿/);
 assert.equal(await ui.evaluate("!!document.querySelector('.study .strip button:last-child:not(:disabled)')?.clientWidth"),false);
});
