import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,waitFor} from './helpers/app.mjs';

// Switching weeks in the course list must not blank the page: the week on screen stays until the
// next one is ready (it is swapped in one step), and a week seen before opens at once.
test('switching weeks never shows a blank loading page in between',async t=>{
 try{await browserExecutable();}catch{t.skip('Browser unavailable');return;}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-switch-'));let ui,child;
 try{
  for(const [id,name] of [['Week_A','Alpha week'],['Week_B','Beta week']]){
   const p={id,name,created:new Date().toISOString(),schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,status:'done',materialRevision:1,revision:1,bbText:'',sessions:[],files:[],chat:[],tasks:{}};
   await mkdir(path.join(dir,'classes',id),{recursive:true});await writeFile(path.join(dir,'classes',id,'project.json'),JSON.stringify(p));
  }
  child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let log='';child.stdout.on('data',x=>log+=x);child.stderr.on('data',x=>log+=x);
  for(let i=0;i<150&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/Week_A',{width:1440,height:900});
  await waitFor(ui,"document.querySelector('main')?.innerText.includes('Alpha week')",{label:'week A shown'});
  // Record every state the work area passes through while switching.
  await ui.evaluate(`(()=>{window.__blank=[];const m=document.querySelector('main');const check=()=>{const t=m.innerText.trim();if(!t||t.includes('正在打开这一周'))window.__blank.push(t.slice(0,20));};new MutationObserver(check).observe(m,{childList:true,subtree:true,characterData:true});})()`);
  for(const [id,name] of [['Week_B','Beta week'],['Week_A','Alpha week'],['Week_B','Beta week']]){
   await ui.evaluate(`document.querySelector('a.row.week[href="#/w/${id}"]').click()`);
   await waitFor(ui,`(()=>{const h=document.querySelector('main h1, main .ws-toolbar h1')?.innerText||document.querySelector('main')?.innerText||'';return h.includes('${name}');})()`,{label:name+' shown'});
   await sleep(150);
  }
  assert.deepEqual(await ui.evaluate('window.__blank'),[],'the page never went blank between weeks');
 }finally{await ui?.close().catch(()=>{});child?.kill();await rm(dir,{recursive:true,force:true});}
});
