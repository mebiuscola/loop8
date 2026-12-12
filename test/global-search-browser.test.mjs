// Card 026 fixed acceptance test: one search box finds words in every course and week — reference
// originals and translations, classroom transcripts and my notes — grouped by source, and a result
// opens its place (the reading paragraph, the class moment, the note). Local only: no model calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {contentHash} from '../lib/materials.mjs';
import {transcriptData,cleanScript} from '../lib/transcript.mjs';
import {listenSafe} from '../lib/ports.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,waitFor,click,fill} from './helpers/app.mjs';

const opening='Écriture begins on the first page of the reading.';
const quote='Distance is an analytical scale, not an excuse to ignore form.';
const quoteZh='距离是一种分析的尺度，而不是忽视形式的借口。';
function pdf(){const content='BT /F1 12 Tf 50 700 Td (Reading) Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'];let text='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=Buffer.byteLength(text);text+='xref\n0 7\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(text);}

test('global search finds references, transcripts and notes across courses and weeks, and opens each place',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-search-'));let calls=0;
 const theory={id:'c_theory',name:'Theory',created:new Date().toISOString()},debate={id:'c_debate',name:'Debate',created:new Date().toISOString()};
 const base0={schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,status:'done',materialRevision:1,revision:1,bbText:'',chat:[],tasks:{}};
 const weekA={...base0,id:'Week_Search_A',name:'Distant reading',created:new Date(Date.now()-1000).toISOString(),courseId:theory.id,week:3,sessions:[],files:[]};
 // Week B: a class with its transcript, written as the app saves it.
 const srt=Buffer.from('1\n00:00:00,000 --> 00:00:03,000\nReading involves comparison.\n\n2\n00:00:03,000 --> 00:00:05,000\nScale is a choice.');
 const s={id:'lecture',type:'Lecture',title:'Lecture One',revision:1,outputRevision:1,srtId:'srt',generation:'script',materialRevision:1,artifactStatus:{script:'complete',deepDive:'not_generated'}};
 const subtitle={id:'srt',role:'srt',name:'Lecture.srt',stored:'Lecture.srt',sessionId:s.id,size:srt.length,parseStatus:'ready'};
 const weekB={...base0,id:'Week_Search_B',name:'Motions',created:new Date().toISOString(),courseId:debate.id,week:1,sessions:[s],files:[subtitle]};
 const timeline=transcriptData(s,subtitle,srt,[{chapter:'Comparison',speaker:'Lecturer',cueIds:[1],english:'Reading involves comparison.',chinese:'阅读涉及比较。'},{chapter:'Comparison',speaker:'Student',cueIds:[2],english:'Scale is a choice.',chinese:'尺度是一种选择。'}]);
 const files={'courses.json':JSON.stringify({schema:1,courses:[theory,debate]}),
  'classes/Week_Search_A/project.json':JSON.stringify(weekA),
  'classes/Week_Search_B/project.json':JSON.stringify(weekB),'classes/Week_Search_B/Source/Lecture.srt':srt,
  'classes/Week_Search_B/Output/Sessions/lecture/Transcript_Reader.json':JSON.stringify(timeline),'classes/Week_Search_B/Output/Sessions/lecture/Class_Script_Bilingual.md':cleanScript(weekB.name,s,timeline)};
 for(const [file,value] of Object.entries(files)){await mkdir(path.dirname(path.join(dir,file)),{recursive:true});await writeFile(path.join(dir,file),value);}
 const mock=http.createServer(async(req,res)=>{for await(const _ of req);calls++;res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{}'}}]}));});
 await listenSafe(mock);
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,value)=>{const r=await fetch(base+url,value===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
  await api('/api/settings',{baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'mock',model:'mock',visionEnabled:false});
  // Week A: a two-page reading, its second paragraph translated.
  const routeA='/api/projects/'+weekA.id,routeB='/api/projects/'+weekB.id;
  const up=await fetch(base+routeA+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Moretti.pdf'},body:pdf()});assert.equal(up.status,201);
  const ref=(await up.json()).files.find(f=>f.role==='reading');
  assert.equal((await fetch(base+routeA+'/parsed?source='+ref.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text:opening},{type:'text',page_idx:1,text:quote}])})).status,200);
  let reader=await api(routeA+'/reference-reader?source='+ref.id);
  const para=reader.paragraphs.find(x=>x.english.includes(quote));assert(para);
  const checkpoint=path.join(dir,'classes',weekA.id,'Parsed',ref.id,'reference-translation.json');
  const saved=JSON.parse(await readFile(checkpoint,'utf8').catch(()=>'{}'));
  await writeFile(checkpoint,JSON.stringify({...saved,entries:{...(saved.entries||{}),[para.key]:{chinese:quoteZh,status:'complete'}}}));
  reader=await api(routeA+'/reference-reader?source='+ref.id);
  assert.equal(reader.paragraphs.find(x=>x.key===para.key).chinese,quoteZh,'fixture translation is shown by the reading page');
  // Week B: a note on a class moment.
  await api(routeB+'/notes',{anchor:{type:'session',sessionId:'lecture',atMs:3500},text:'尺度问题要再想想：Lacan?'});
  const before=calls;
  const search=(q,extra='')=>api('/api/search?q='+encodeURIComponent(q)+extra);

  // 1. English, ignoring case, several words in the same paragraph.
  let r=await search('ANALYTICAL scale');
  assert.deepEqual(r.groups.map(g=>g.id),['reading','transcript','notes']);
  const g=id=>r.groups.find(x=>x.id===id);
  assert.equal(g('reading').total,1);assert.equal(g('transcript').total,0);assert.equal(g('notes').total,0);
  const hit=g('reading').hits[0];
  assert.equal(hit.projectId,weekA.id);assert.equal(hit.course,'Theory');assert.equal(hit.week,3);assert.equal(hit.weekName,'Distant reading');
  assert.equal(hit.sourceId,ref.id);assert.equal(hit.source,'Moretti.pdf');assert.equal(hit.pageIndex,1);assert.equal(hit.key,para.key,'same paragraph key as the reading page');
  assert.equal(hit.field,'original');assert(hit.snippet.text.includes('analytical scale'));
  assert(hit.snippet.marks.length>=2,'both words are marked');
  for(const [a,b] of hit.snippet.marks)assert.match(hit.snippet.text.slice(a,b),/^(analytical|scale)$/i);
  assert(!JSON.stringify(r).includes(dir),'no file paths');

  // 2. Accents are ignored; a quoted phrase must appear as written.
  r=await search('ecriture');assert.equal(g('reading').total,1);assert.equal(g('reading').hits[0].pageIndex,0);
  r=await search('"is a choice"');assert.equal(g('transcript').total,1);
  r=await search('"a is choice"');assert.equal(g('transcript').total,0);

  // 3. Chinese words: the reference translation, the transcript's Chinese and my note.
  r=await search('尺度');
  assert.equal(g('reading').total,1);assert.equal(g('reading').hits[0].field,'translation');
  const line=g('transcript').hits[0];
  assert.equal(g('transcript').total,1);assert.equal(line.projectId,weekB.id);assert.equal(line.course,'Debate');assert.equal(line.week,1);
  assert.equal(line.sessionId,'lecture');assert.equal(line.atMs,3000);assert.equal(line.speaker,'Student');assert.equal(line.field,'translation');
  assert.equal(g('notes').total,1);assert.equal(g('notes').hits[0].field,'note');assert.equal(g('notes').hits[0].anchor.type,'session');
  r=await search('尺度','&group=notes');assert.deepEqual(r.groups.map(g=>g.id),['notes']);

  // 4. An empty query is refused; searching never calls a model.
  const empty=await fetch(base+'/api/search?q=%20');assert.equal(empty.status,400);
  assert.equal(calls,before,'search never calls a model');

  let browser=true;try{await browserExecutable();}catch{browser=false;t.diagnostic('Native browser unavailable; HTTP checks completed.');}
  if(browser){
   ui=await launchRenderer(base,{});
   await openApp(ui,'/w/'+weekB.id+'/overview');
   const open=()=>ui.evaluate(`dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));true`);
   // 5. Ctrl+K opens the search box from any page; results are grouped and name the course and week.
   await open();
   await fill(ui,'[aria-label="搜索全部课程"]','analytical');
   await waitFor(ui,`(()=>{const d=document.querySelector('dialog[open]');return d&&d.innerText.includes('参考文献')&&d.innerText.includes('Theory')&&d.innerText.includes('Moretti.pdf')&&!!d.querySelector('mark')})()`,{label:'grouped results'});
   // 6. A reference result opens the reading page of that week at the paragraph, highlighted.
   await click(ui,/analytical scale/,'dialog[open] button');
   await waitFor(ui,`location.hash.startsWith(${JSON.stringify('#/w/'+weekA.id+'/read/ref/'+encodeURIComponent(ref.id)+'/p/2')})`,{label:'reading page, page 2'});
   await waitFor(ui,`[...document.querySelectorAll('.para.cited')].some(e=>e.innerText.includes(${JSON.stringify(quote)}))`,{label:'paragraph highlighted'});
   assert(!(await ui.evaluate('!!document.querySelector("dialog[open]")')),'the search box closed');
   // 7. A transcript result opens the class at that moment.
   await open();
   await fill(ui,'[aria-label="搜索全部课程"]','尺度');
   await waitFor(ui,`(()=>{const d=document.querySelector('dialog[open]');return d&&d.innerText.includes('讲稿')&&d.innerText.includes('我的笔记')&&d.innerText.includes('Debate')})()`,{label:'transcript and note results'});
   await click(ui,/尺度是一种选择/,'dialog[open] button');
   await waitFor(ui,`location.hash.startsWith(${JSON.stringify('#/w/'+weekB.id+'/class/lecture')})`,{label:'class page'});
   await waitFor(ui,`[...document.querySelectorAll('.para.flash')].some(e=>e.innerText.includes('Scale is a choice.'))`,{label:'class paragraph flashed'});
   // 8. A note result opens where the note was written.
   await ui.evaluate(`location.hash=${JSON.stringify('#/w/'+weekA.id+'/overview')};true`);
   await waitFor(ui,`location.hash.includes('/overview')`);
   await open();
   await fill(ui,'[aria-label="搜索全部课程"]','Lacan');
   await click(ui,/尺度问题要再想想/,'dialog[open] button');
   await waitFor(ui,`location.hash.startsWith(${JSON.stringify('#/w/'+weekB.id+'/class/lecture')})`,{label:'note place'});
   assert.equal(calls,before,'opening results never calls a model');
  }
 }finally{await ui?.close();child.kill();await new Promise(r=>child.once('exit',r));await new Promise(r=>mock.close(r));await rm(dir,{recursive:true,force:true});}
});
