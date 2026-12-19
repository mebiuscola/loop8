// 我的笔记 in the browser (docs/tasks/015-my-notes.md): mark a reference's original, annotate a
// courseware translation, note a moment of a class, and find all three again in the notes panel.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {contentHash} from '../lib/materials.mjs';
import {transcriptData,cleanScript} from '../lib/transcript.mjs';
import {zipFixture} from './helpers/zip-fixture.mjs';
import {listenSafe} from '../lib/ports.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,go,reload,waitFor,waitText,click,fill,text} from './helpers/app.mjs';

const quote='Distance is an analytical scale, not an excuse to ignore form.';
function pdf(){const content='BT /F1 12 Tf 50 700 Td ('+quote+') Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];let text='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=Buffer.byteLength(text);text+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(text);}
function wav(seconds=6){const rate=8000,data=rate*2*seconds,b=Buffer.alloc(44+data);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(data,40);return b;}

// Selects `words` inside the first visible element matching `selector` whose text contains them,
// as a reader would with the mouse, and lets go of the button there.
const select=(ui,selector,words)=>waitFor(ui,`(()=>{
 const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(words)}));
 if(!el)return false;
 const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let at=0,node,start=null,end=null;const from=el.textContent.indexOf(${JSON.stringify(words)}),to=from+${words.length};
 while((node=walker.nextNode())){const len=node.textContent.length;if(!start&&from<at+len)start=[node,from-at];if(!end&&to<=at+len){end=[node,to-at];break;}at+=len;}
 const r=document.createRange();r.setStart(...start);r.setEnd(...end);const s=getSelection();s.removeAllRanges();s.addRange(r);
 el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));return true;
})()`,{label:'select '+words});

test('my notes: highlight a reference, annotate a courseware translation, note a class moment, find them in the panel',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-notes-ui-')),id='Week_Notes',folder=path.join(dir,'classes',id);
 // A class with its transcript and recording, written as the app saves them.
 const srt=Buffer.from('1\n00:00:00,000 --> 00:00:03,000\nReading involves comparison.\n\n2\n00:00:03,000 --> 00:00:05,000\nScale is a choice.'),audioBytes=wav();
 const s={id:'lecture',type:'Lecture',title:'Lecture One',revision:1,outputRevision:1,srtId:'srt',generation:'script',materialRevision:1,artifactStatus:{script:'complete',deepDive:'not_generated'},audio:{fileId:'audio',srtId:'srt',srtHash:contentHash(srt),offsetMs:0}};
 const subtitle={id:'srt',role:'srt',name:'Lecture.srt',stored:'Lecture.srt',sessionId:s.id,size:srt.length,parseStatus:'ready'};
 const audio={id:'audio',role:'audio',name:'Lecture.wav',stored:'Lecture.wav',sessionId:s.id,size:audioBytes.length,parseStatus:'ready'};
 const week={id,name:'Notes week',created:new Date().toISOString(),schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,status:'done',materialRevision:1,revision:1,bbText:'',sessions:[s],files:[subtitle,audio],chat:[],tasks:{}};
 const timeline=transcriptData(s,subtitle,srt,[{chapter:'Comparison',speaker:'Lecturer',cueIds:[1],english:'Reading involves comparison.',chinese:'阅读涉及比较。'},{chapter:'Comparison',speaker:'Lecturer',cueIds:[2],english:'Scale is a choice.',chinese:'尺度是一种选择。'}]);
 for(const [file,value] of Object.entries({'project.json':JSON.stringify(week),'Source/Lecture.srt':srt,'Source/Lecture.wav':audioBytes,'Output/Sessions/lecture/Transcript_Reader.json':JSON.stringify(timeline),'Output/Sessions/lecture/Class_Script_Bilingual.md':cleanScript(week.name,s,timeline)})){
  await mkdir(path.dirname(path.join(folder,file)),{recursive:true});await writeFile(path.join(folder,file),value);
 }
 const mock=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw),system=body.messages[0].content;let output='Notes';if(system.includes('Paragraph translation'))output=JSON.stringify({chinese:'远读改变尺度。'});res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:output}}]}));});
 await listenSafe(mock);
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,value)=>{const r=await fetch(base+url,value===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
  const route='/api/projects/'+id;
  await api('/api/settings',{baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'mock',model:'mock',visionEnabled:false});
  // Courseware with a translation.
  const bytes=zipFixture([['ppt/slides/slide1.xml','one']]);
  const upPpt=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'ppt','x-file-name':'Lecture.pptx'},body:bytes});assert.equal(upPpt.status,201);
  const ppt=(await upPpt.json()).files.find(f=>f.role==='ppt');
  const report={schema:'classroom.ppt-visual.v1',source:{sha256:contentHash(bytes),fileName:ppt.name,format:'pptx',pageCount:1},learningSchema:'classroom.ppt-learning.v1',pages:[{page:1,title:'Distant reading',hidden:false,blank:false,originalText:[{text:'Distant reading changes the scale.',method:'native',role:'body'}],speakerNotes:'',visualObservations:[],analysis:[],uncertainties:[],inspection:{textExtracted:true,fullPageViewed:true,status:'complete'},learning:{schema:'classroom.ppt-learning.v1',pageType:'concept',paragraphs:[{originalIndex:0,chinese:'远读改变尺度。'}],closeReading:'远读。'}}]};
  assert.equal((await fetch(base+route+'/parsed?source='+ppt.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify(report)})).status,200);
  await api(route+'/process',{mode:'preparation'});
  for(let i=0;i<300;i++){const p=await api(route);if(p.tasks?.preparation?.status==='complete')break;assert.notEqual(p.tasks?.preparation?.status,'error',p.tasks?.preparation?.error);await sleep(30);}
  // A reference with its original text (not translated).
  const upRef=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Moretti.pdf'},body:pdf()});assert.equal(upRef.status,201);
  const ref=(await upRef.json()).files.find(f=>f.role==='reading');
  assert.equal((await fetch(base+route+'/parsed?source='+ref.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text:quote}])})).status,200);

  ui=await launchRenderer(base,{});

  // 1. Highlight words of the reference's original; the mark is still there after a reload.
  await openApp(ui,'/w/'+id+'/read/ref/'+encodeURIComponent(ref.id)+'/p/1');
  await select(ui,'main p[lang=en]','analytical scale');
  await click(ui,'划线');
  await waitFor(ui,"[...document.querySelectorAll('main mark.note-mark')].some(m=>m.textContent==='analytical scale')",{label:'highlight shown'});
  await reload(ui);
  await waitFor(ui,"[...document.querySelectorAll('main mark.note-mark')].some(m=>m.textContent==='analytical scale')",{label:'highlight kept after reload'});

  // 2. Annotate words of the courseware's translation.
  await go(ui,'/w/'+id+'/read/ppt/'+encodeURIComponent(ppt.id)+'/p/1');
  await select(ui,'main p[lang=zh-CN]','尺度');
  await click(ui,'批注');
  await fill(ui,'笔记内容','尺度不是距离');
  await click(ui,'保存笔记');
  await waitFor(ui,"[...document.querySelectorAll('main mark.note-mark')].some(m=>m.textContent==='尺度')",{label:'annotation mark'});
  await waitText(ui,'尺度不是距离','main');
  assert.match(await text(ui,'main'),/我的笔记/,'the note is labelled as mine');

  // 3. Note the moment the recording is at, then jump back to it from the note.
  await go(ui,'/w/'+id+'/class/lecture');
  await waitFor(ui,"document.querySelector('audio')?.readyState>=1",{label:'recording ready'});
  await ui.evaluate("(()=>{const a=document.querySelector('audio');a.muted=true;a.currentTime=3.5;return true;})()");
  await waitFor(ui,"Math.abs(document.querySelector('audio').currentTime-3.5)<0.2");
  await click(ui,'此刻记一笔');
  await fill(ui,'笔记内容','这里讲到尺度');
  await click(ui,'保存笔记');
  await waitText(ui,'这里讲到尺度','main');
  await ui.evaluate("(()=>{document.querySelector('audio').currentTime=0;return true;})()");
  await click(ui,/0:03/,'main .note-card button');
  await waitFor(ui,"Math.abs(document.querySelector('audio').currentTime-3.5)<0.3",{label:'jumped back to the noted moment'});

  // 4. All three are in the notes panel, and each one opens where it was written.
  await click(ui,'我的笔记','.topbar button');
  await waitFor(ui,"document.querySelectorAll('aside[aria-label=\"我的笔记\"] li').length===3",{label:'three notes listed'});
  const panel=await text(ui,'aside[aria-label="我的笔记"]');
  assert.match(panel,/analytical scale/);assert.match(panel,/尺度不是距离/);assert.match(panel,/这里讲到尺度/);
  assert.match(panel,/Moretti\.pdf/);assert.match(panel,/Lecture\.pptx/);assert.match(panel,/Lecture One/);assert.doesNotMatch(panel,/Lecture · Lecture/);
  await click(ui,/尺度不是距离/,'aside[aria-label="我的笔记"] li button');
  await waitFor(ui,"location.hash.includes('/read/ppt/')",{label:'opened the courseware'});
  await click(ui,/analytical scale/,'aside[aria-label="我的笔记"] li button');
  await waitFor(ui,"location.hash.includes('/read/ref/')",{label:'opened the reference'});
  const saved=await api(route+'/notes');
  assert.equal(saved.notes.length,3);
  assert.deepEqual(saved.notes.map(n=>n.anchor.type).sort(),['ppt','reading','session']);
  assert.equal(saved.notes.find(n=>n.anchor.type==='session').anchor.atMs,3500);
  assert.equal(saved.notes.find(n=>n.anchor.type==='ppt').anchor.side,'translation');
  assert.equal(saved.notes.find(n=>n.anchor.type==='reading').anchor.side,'original');
 }finally{await ui?.close?.();child.kill();await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));await new Promise(r=>mock.close(r));await rm(dir,{recursive:true,force:true});}
});
