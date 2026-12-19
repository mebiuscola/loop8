// Card 024 in the browser: recognise from the dialog with a chosen model, see which subtitles the class
// uses in the recording strip, switch and delete versions there, and pick the default model in Settings.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,go,reload,waitFor,waitText,click,text} from './helpers/app.mjs';
import {wav} from './helpers/wav.mjs';

const strip=`(document.querySelector('section[aria-label="录音和字幕"]')?.textContent.replace(/\\s+/g,' ')||'')`;

test('recognise from the dialog, manage subtitle versions, choose the default model',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const temp=await mkdtemp(path.join(os.tmpdir(),'classroom-versions-ui-')),asrDir=await mkdtemp(path.join(os.tmpdir(),'classroom-versions-ui-asr-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:temp,CLASSROOM_ASR_DIR:asrDir,CLASSROOM_ASR_FAKE:'1',PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 const shots=process.env.CLASSROOM_SCREENSHOTS;
 const shot=async name=>{if(shots){await mkdir(shots,{recursive:true});await writeFile(path.join(shots,name+'.png'),await ui.screenshot(1440,900));}};
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>{const r=await fetch(base+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
  const p=await call('/api/projects',{name:'Versions UI'});const route='/api/projects/'+p.id;
  const sid=(await call(route+'/sessions',{title:'Lecture'})).session.id;
  const r=await fetch(base+route+'/audio-upload',{method:'POST',headers:{'X-File-Name':'Lecture.wav','X-Session-Id':sid},body:wav({seconds:8,bursts:[[1,1.5],[4,2]]})});assert(r.ok,await r.text());

  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/'+encodeURIComponent(p.id)+'/class/'+encodeURIComponent(sid));
  await click(ui,'识别为字幕…');
  await waitFor(ui,`!!document.querySelector('dialog[open] input[name=asr-model][value=fake]:checked')`,{label:'default model preselected'});
  await shot('1-dialog');
  await click(ui,'开始识别');
  await waitFor(ui,`${strip}.includes('使用中：自动识别 · 测试模型 ')`,{timeout:20000,label:'first version in use'});

  await click(ui,'识别录音');
  await waitFor(ui,`(()=>{const e=document.querySelector('dialog[open] input[name=asr-model][value=fake-2]');if(!e)return false;e.click();return e.checked;})()`,{label:'pick the second model'});
  await click(ui,'开始识别');
  await waitFor(ui,`${strip}.includes('使用中：自动识别 · 测试模型二')`,{timeout:20000,label:'second version in use'});

  await click(ui,'字幕版本（2）');
  await waitFor(ui,`document.querySelectorAll('ul[aria-label="本节的字幕"] li').length===2`);
  await shot('2-versions');
  await click(ui,'改用');
  await waitFor(ui,`${strip}.includes('使用中：自动识别 · 测试模型 ')&&!!document.querySelector('ul[aria-label="本节的字幕"] li.current')&&!document.querySelector('ul[aria-label="本节的字幕"] li.current').textContent.includes('测试模型二')`,{label:'switched back'});
  // Delete sits in the row's ⋯ menu (card 034), the version not in use.
  await click(ui,'⋯','button[aria-label="更多 · 自动识别 · 测试模型二"]');
  await click(ui,'删除这份识别结果…','[role=menu] button');
  await waitText(ui,'删除这份识别结果？');
  await click(ui,'删除','dialog[open] button');
  await waitFor(ui,`document.querySelectorAll('ul[aria-label="本节的字幕"] li').length===1`,{label:'deleted'});
  assert.match(await ui.evaluate(strip),/使用中：自动识别 · 测试模型 /);
  assert.doesNotMatch(await text(ui,'.menu-list').catch(()=>''),/本节使用的字幕/);

  await ui.evaluate(`localStorage.setItem('classroom.next.settingsSection','asr');true`);
  await go(ui,'/settings');await reload(ui);
  await click(ui,'设为默认');
  await waitFor(ui,`[...document.querySelectorAll('ul[aria-label="识别模型"] li')].some(l=>l.textContent.includes('测试模型二')&&[...l.querySelectorAll('span')].some(s=>s.textContent==='默认'))`,{label:'second model is the default'});
  await shot('3-settings');
  assert.equal((await call('/api/asr')).defaultModel,'fake-2');
 }finally{await ui?.close?.();child.kill();await rm(temp,{recursive:true,force:true});await rm(asrDir,{recursive:true,force:true});}
});
