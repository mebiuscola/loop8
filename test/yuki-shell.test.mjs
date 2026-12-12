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
 await click(ui,'搜索','.topbar button');
 await waitFor(ui,"!!document.querySelector('dialog[open] input')");
 await ui.evaluate("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}));true");
 for(const width of [1100,820,390,320]){
  await ui.screenshot(width,820);
  await waitFor(ui,"document.documentElement.scrollWidth<=innerWidth&&document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+1",{label:'书桌宽度 '+width});
 }
});
