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
import {click,fill,go,waitFor} from './helpers/app.mjs';

// Two minutes of silence: long enough to have a position worth remembering.
function wav(seconds=120){const rate=8000,data=rate*2*seconds,b=Buffer.alloc(44+data);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(data,40);return b;}

test('Yuki keeps the same recording playing in reading, returns to the timed passage and resumes after closing',async t=>{
 try{await browserExecutable();}catch{t.skip('Browser unavailable');return;}
 const dir=await mkdtemp(path.join(os.tmpdir(),'yuki-playback-')),id='Week_P',folder=path.join(dir,'classes',id);let ui,child;
 try{
  const srt=Buffer.from('1\n00:00:00,000 --> 00:00:40,000\nReading involves comparison.\n\n2\n00:00:40,000 --> 00:01:50,000\nListen again.'),audioBytes=wav();
  const s={id:'lecture',type:'Lecture',title:'Lecture One',revision:1,outputRevision:1,srtId:'srt',generation:'script',materialRevision:1,artifactStatus:{script:'complete',deepDive:'not_generated'},audio:{fileId:'audio',srtId:'srt',srtHash:contentHash(srt),offsetMs:0}};
  const subtitle={id:'srt',role:'srt',name:'Lecture.srt',stored:'Lecture.srt',sessionId:s.id,size:srt.length,parseStatus:'ready'};
  const audio={id:'audio',role:'audio',name:'Lecture.wav',stored:'Lecture.wav',sessionId:s.id,size:audioBytes.length,parseStatus:'ready'};
  const p={id,name:'Playback week',created:new Date().toISOString(),schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,status:'done',materialRevision:1,revision:1,bbText:'',sessions:[s],files:[subtitle,audio],chat:[],tasks:{}};
  const timeline=transcriptData(s,subtitle,srt,[{chapter:'Comparison',speaker:'Lecturer',cueIds:[1],english:'Reading involves comparison.',chinese:'阅读涉及比较。'},{chapter:'Comparison',speaker:'Student',cueIds:[2],english:'Listen again.',chinese:'再听一遍。'}]);
  for(const [file,value] of Object.entries({'project.json':JSON.stringify(p),'Source/Lecture.srt':srt,'Source/Lecture.wav':audioBytes,'Output/Sessions/lecture/Transcript_Reader.json':JSON.stringify(timeline),'Output/Sessions/lecture/Class_Script_Bilingual.md':cleanScript(p.name,s,timeline)})){
   await mkdir(path.dirname(path.join(folder,file)),{recursive:true});await writeFile(path.join(folder,file),value);
  }
  child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,CLASSROOM_TEST_COPY:'1',PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let log='';child.stdout.on('data',x=>log+=x);child.stderr.on('data',x=>log+=x);
  for(let i=0;i<150&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  ui=await launchRenderer(base,{});
  await ui.screenshot(1280,800);
  await ui.evaluate(`setTimeout(()=>location.href='/yuki/#/w/${id}/class',0);true`);
  await waitFor(ui,`!!document.querySelector('.frame [aria-label="讲稿"]')`,{label:'Yuki transcript'});
  // 截获本页文件选择器，不打开本机对话框，不提交文件。
  await click(ui,/录音与字幕/,'button');
  await ui.evaluate(`window.picked=[];document.addEventListener('click',e=>{
   if(e.target.matches('input[type=file]')){e.preventDefault();window.picked.push(e.target.accept);}
  },true);true`);
  for(const label of [/替换字幕/,/替换录音/]){
   await click(ui,'上传','[aria-label="录音和字幕"] button');
   await click(ui,label,'[aria-label="上传录音或字幕"] [role=menuitem]');
  }
  assert.deepEqual(await ui.evaluate("picked.map(v=>v.split(',')[0])"),['.srt','.mp3']);
  await click(ui,/录音与字幕/,'button');
  const bar='[aria-label="录音播放器"]';
  assert.equal(await ui.evaluate(`!!document.querySelector('${bar}')`),false);
  // Our renderer uses DevTools Runtime.evaluate for clicks. Chromium only allows audio
  // playback after user activation. Mark this test's clicks as user gestures in CDP.
  const send=WebSocket.prototype.send;
  t.mock.method(WebSocket.prototype,'send',function(data){
   const command=JSON.parse(data);
   if(command.method==='Runtime.evaluate'&&command.params.expression.includes('.click()')){
    command.params.userGesture=true;
   }
   return send.call(this,JSON.stringify(command));
  });
  await ui.evaluate("window.recording=document.querySelector('audio');recording.muted=true;true");
  await click(ui,/00:40/,'[aria-label="讲稿"] button');
  await waitFor(ui,'!recording.paused&&recording.currentTime>40',{label:'playing from second passage'});
  await go(ui,'/w/'+id+'/read');
  await waitFor(ui,`!document.querySelector('[aria-label="讲稿"]')&&!!document.querySelector('${bar}')`);
  const leftAt=await ui.evaluate('recording.currentTime');
  await waitFor(ui,`recording===document.querySelector('audio')&&recording.currentTime>${leftAt}+.25`);
  await fill(ui,'音量','0.4');
  await fill(ui,'播放速度','1.25');
  await waitFor(ui,'recording.volume===0.4&&recording.playbackRate===1.25');
  const press=label=>ui.evaluate(`document.querySelector('${bar} [aria-label="${label}"]').click();true`);
  await press('暂停录音');
  await waitFor(ui,'recording.paused');
  const pausedAt=await ui.evaluate('recording.currentTime');
  await press('返回课堂');
  await waitFor(ui,`location.hash.includes('/class/lecture')&&!!document.querySelector('[aria-label="讲稿"] [data-p="1"].playing')`);
  await press('关闭播放器');
  await waitFor(ui,`!document.querySelector('${bar}')&&recording.paused`);
  await click(ui,'播放录音');
  await waitFor(ui,`recording.readyState>=1&&Math.abs(recording.currentTime-${pausedAt})<1&&recording.playbackRate===1.25`,{label:'position restored'});

 }finally{
  await ui?.close();child?.kill();
  if(child)await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));
  await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:50});
 }
});
