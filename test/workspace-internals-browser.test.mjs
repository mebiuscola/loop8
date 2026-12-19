import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {contentHash} from '../lib/materials.mjs';
import {transcriptData,cleanScript} from '../lib/transcript.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,go,waitFor,click} from './helpers/app.mjs';

function wav(seconds=30){const rate=8000,data=rate*2*seconds,b=Buffer.alloc(44+data);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(data,40);return b;}

// Card 034: the workspaces share one frame. The class page says its status once, keeps every
// recording and subtitle action in the 录音和字幕 strip, has a short player bar with the rest in ⋯,
// shows no empty notice line, and empty states carry their own button.
test('workspace internals: class strip, short player, no empty notice, buttons in empty states',async t=>{
 try{await browserExecutable();}catch{t.skip('Browser unavailable');return;}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-ws-')),id='Week_WS',folder=path.join(dir,'classes',id);let ui,child;
 try{
  const srt=Buffer.from('1\n00:00:00,000 --> 00:00:20,000\nReading involves comparison.'),audioBytes=wav();
  const s={id:'lecture',type:'Lecture',title:'Lecture One',revision:1,outputRevision:1,srtId:'srt',generation:'script',materialRevision:1,sourceSrtId:'srt',sourceSrtHash:contentHash(srt),artifactStatus:{script:'complete',deepDive:'not_generated'},audio:{fileId:'audio',srtId:'srt',srtHash:contentHash(srt),offsetMs:0}};
  const subtitle={id:'srt',role:'srt',name:'Lecture.srt',stored:'Lecture.srt',sessionId:s.id,size:srt.length,parseStatus:'ready'};
  const audio={id:'audio',role:'audio',name:'Lecture.wav',stored:'Lecture.wav',sessionId:s.id,size:audioBytes.length,parseStatus:'ready'};
  const p={id,name:'Frame week',created:new Date().toISOString(),schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,status:'done',materialRevision:1,revision:1,bbText:'',sessions:[s],files:[subtitle,audio],chat:[],tasks:{}};
  const timeline=transcriptData(s,subtitle,srt,[{chapter:'Comparison',speaker:'Lecturer',cueIds:[1],english:'Reading involves comparison.',chinese:'阅读涉及比较。'}]);
  for(const [file,value] of Object.entries({'project.json':JSON.stringify(p),'Source/Lecture.srt':srt,'Source/Lecture.wav':audioBytes,'Output/Sessions/lecture/Transcript_Reader.json':JSON.stringify(timeline),'Output/Sessions/lecture/Class_Script_Bilingual.md':cleanScript(p.name,s,timeline)})){
   await mkdir(path.dirname(path.join(folder,file)),{recursive:true});await writeFile(path.join(folder,file),value);
  }
  child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let log='';child.stdout.on('data',x=>log+=x);child.stderr.on('data',x=>log+=x);
  for(let i=0;i<150&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  ui=await launchRenderer(base,{});

  // Class: one status in the toolbar, the 录音和字幕 strip, no notice line when nothing needs saying.
  await openApp(ui,'/w/'+id+'/class',{width:1440,height:900});
  await waitFor(ui,"document.querySelector('main')?.innerText.includes('Reading involves comparison.')",{label:'transcript shown'});
  assert.equal(await ui.evaluate("!!document.querySelector('ul.have')"),false,'no 有字幕 / 有录音 marks in the toolbar');
  assert.equal(await ui.evaluate("document.querySelectorAll('main .ws-toolbar .badge').length"),1,'the status is said once');
  const strip=await ui.evaluate("document.querySelector('section[aria-label=录音和字幕]')?.textContent.replace(/\\s+/g,' ')||''");
  assert.match(strip,/录音 ?Lecture\.wav/);assert.match(strip,/使用中：上传的字幕/);
  assert(await ui.evaluate("!!document.querySelector('section[aria-label=录音和字幕] button[aria-haspopup=menu]')"),'uploads live in the strip');
  assert.equal(await ui.evaluate("!!document.querySelector('main .ws-notice')"),false,'no empty notice line');
  // Player: play, position, speed and 此刻记一笔 outside; the rest in ⋯.
  for(const sel of ['button[aria-label=播放]','input[type=range][aria-label=播放位置]','select[aria-label=播放速度]'])assert(await ui.evaluate(`!!document.querySelector('.player ${sel}')`),sel);
  assert.equal(await ui.evaluate("!!document.querySelector('audio[controls]')"),false,'no browser player controls');
  assert.equal(await ui.evaluate("document.querySelector('.player').innerText.includes('跟随讲稿')"),false);
  await click(ui,'⋯','button[aria-label=播放的更多操作]');
  await waitFor(ui,"(()=>{const m=document.querySelector('[role=menu]')?.innerText||'';return m.includes('跟随讲稿滚动')&&m.includes('时间校准…')&&m.includes('后退 10 秒');})()",{label:'player menu'});
  await click(ui,'时间校准…','[role=menu] button');
  await waitFor(ui,"!!document.querySelector('dialog[open] input[aria-label=偏移秒数]')",{label:'calibration dialog'});

  // Deep Dive: the empty state carries the generate button; the toolbar has no second primary.
  await go(ui,'/w/'+id+'/deepdive/week');
  await waitFor(ui,"!!document.querySelector('main .empty-card .btn-primary')",{label:'button in the empty state'});
  assert.equal(await ui.evaluate("document.querySelectorAll('main .btn-primary').length"),1,'one primary button');

  // Reading without material: an empty card with the way to add some.
  await go(ui,'/w/'+id+'/read/ref');
  await waitFor(ui,"!!document.querySelector('main .empty-card a.btn')",{label:'empty reading card'});
 }finally{
  await ui?.close();child?.kill();
  if(child)await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));
  await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:50});
 }
});
