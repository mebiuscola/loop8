// The workspace tabs always open their own workspace, even when the browser remembered a wrong
// place for one of them (the 本周 (was 概览) tab once led to 课前问题).
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,reload,waitFor,click} from './helpers/app.mjs';

test('workspace tabs ignore a remembered place that belongs to another workspace',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-tabs-ui-')),id='Week_Tabs_00000001';
 await mkdir(path.join(dir,'classes',id,'Source'),{recursive:true});
 await writeFile(path.join(dir,'classes',id,'project.json'),JSON.stringify({id,name:'Tabs',created:'2026-10-01T00:00:00.000Z',status:'idle',stage:'',files:[],bbText:'',revision:0,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,sessions:[],chat:[]}));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/'+id+'/class');
  const wrong={[id]:{overview:'#/w/'+id+'/prep',read:'#/w/'+id+'/class',deepdive:'#/w/Other/deepdive'}};
  await ui.evaluate(`localStorage.setItem('classroom.next.lastWorkspacePlace',${JSON.stringify(JSON.stringify(wrong))});true`);
  await reload(ui);
  for(const [label,workspace] of [[/^本周\d*$/,'overview'],[/^阅读\d*$/,'read'],[/^Deep Dive\d*$/,'deepdive']]){
   await click(ui,label,'header a');
   await waitFor(ui,`location.hash.startsWith(${JSON.stringify('#/w/'+id+'/'+workspace)})`,{label:label+' tab opens '+workspace});
  }
 }finally{await ui?.close?.();child.kill();await new Promise(r=>child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});
