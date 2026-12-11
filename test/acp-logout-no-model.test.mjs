import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,waitFor,waitText,click} from './helpers/app.mjs';
async function until(fn){for(let i=0;i<300;i++){const value=await fn();if(value)return value;await sleep(40);}throw Error('Server start timed out');}
// Signed in to Antigravity but no Antigravity model chosen for any function yet:
// "退出登录" must still be there, and the backend must accept the account probe.
test('Antigravity can be signed out without a saved Antigravity model',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-logout-')),exe=path.join(dir,'agy_acp_server.exe'),hook=path.join(dir,'hook.mjs'),fixture=fileURLToPath(new URL('./fixtures/mock-acp.mjs',import.meta.url)).replaceAll('\\','/');await writeFile(exe,'fixture');await writeFile(path.join(dir,'localharness_external.exe'),'fixture');
 await writeFile(hook,`import {registerHooks} from 'node:module';registerHooks({load(url,c,next){const r=next(url,c);if(!url.endsWith('/lib/acp-client.mjs'))return r;return {...r,source:String(r.source).replace('export const acpRuntime=createAcpRuntime();','export const acpRuntime=createAcpRuntime({launch:(_exe,_args,options)=>spawn(process.execPath,${JSON.stringify([fixture])},options)});')};}});`);
 const child=spawn(process.execPath,['--import',pathToFileURL(hook).href,'server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  const base=await until(()=>log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);
  const post=(url,b)=>fetch(base+url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
  // Only the program path is saved; no model connection at all.
  assert((await post('/api/settings/editor',{section:'acp-paths',acpPaths:{standalone:exe}})).ok);
  // The backend still refuses a sign-out with nothing to sign out of, or without confirmation.
  assert.equal((await post('/api/settings/acp-logout',{profileId:'antigravity-account',confirm:true})).status,400);
  assert.equal((await post('/api/settings/acp-logout',{profileId:'antigravity-account',profile:{id:'antigravity-account',name:'Antigravity',model:'',provider:'antigravity-acp',acpEntry:'standalone',acpExecutable:exe}})).status,400);
  ui=await launchRenderer(base,{});await openApp(ui,'/settings');
  await waitText(ui,'Antigravity 账号','main');
  await click(ui,'登录并读取模型');
  await waitText(ui,/已登录，读取到 \d+ 个可用模型/,'main',{timeout:20000});
  await click(ui,'退出登录');await click(ui,'确定退出');
  await waitText(ui,'已退出 Antigravity 个人账号','main',{timeout:20000});
  // Signed out and no model chosen: nothing left to sign out of.
  await waitFor(ui,"![...document.querySelectorAll('main button')].some(b=>b.textContent.trim()==='退出登录')",{label:'sign-out button hidden after signing out'});
 }finally{await ui?.close();child.kill();await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:50});}
});
