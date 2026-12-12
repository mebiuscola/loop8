// Card 031 fixed acceptance test: when the class transcript names a reference of the week (its title
// or author) or reads its words aloud, those words link to the bilingual reading page, found locally
// without any model; doubtful matches are left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {contentHash} from '../lib/materials.mjs';
import {transcriptData,cleanScript} from '../lib/transcript.mjs';
import {readingProfile,findMentions} from '../lib/reading-mentions.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,waitFor,click,fill} from './helpers/app.mjs';

const para=(id,english)=>({id,english,chinese:'中文'});
const slice=(paragraphs,m)=>paragraphs.find(p=>p.id===m.paragraphId).english.slice(m.start,m.end);

test('reading profiles: titles from the first headings, authors confirmed by the file name or an Author(s) line',()=>{
 const moretti=readingProfile({name:'Moretti - Conjectures on World Literature.pdf',headings:[{text:'Conjectures on World Literature',pageIndex:0},{text:'Introduction',pageIndex:1}],firstPages:['Conjectures on World Literature','Franco Moretti','An opening paragraph.']});
 assert(moretti.titles.includes('Conjectures on World Literature'));
 assert(!moretti.titles.some(t=>/^introduction$/i.test(t)),'a generic heading is not a title');
 assert.deepEqual(moretti.authors.map(a=>[a.first,a.surname]),[['Franco','Moretti']]);
 const said=readingProfile({name:'jstor_1354282.pdf',headings:[{text:'Orientalism Reconsidered',pageIndex:0}],firstPages:['Orientalism Reconsidered','Author(s): Edward W. Said','Source: Cultural Critique']});
 assert.deepEqual(said.authors.map(a=>[a.first,a.surname]),[['Edward','Said']]);
 // A capitalised word of the file name that the reading never prints near its start is not taken as the author.
 const unsure=readingProfile({name:'Week3 Smith notes.pdf',headings:[{text:'On Narrative Time',pageIndex:0}],firstPages:['On Narrative Time','A paragraph.']});
 assert.deepEqual(unsure.authors,[]);
});

test('mentions: titles, authors and words read aloud are found; doubtful ones are not linked',()=>{
 const quoteText='Distant reading is a condition of knowledge: it allows you to focus on units that are much smaller or much larger than the text.';
 const A={projectId:'w1',sourceId:'a',source:'Moretti - Conjectures.pdf',here:true,
  profile:{titles:['Conjectures on World Literature'],authors:[{first:'Franco',surname:'Moretti'}]},
  paragraphs:[{key:'k-open',english:'An opening paragraph that sets the scene, on the other hand, it is the case that this matters.',pageIndex:0},{key:'k-quote',english:'Then the claim. '+quoteText+' And more.',pageIndex:1}]};
 const B={projectId:'w1',sourceId:'b',source:'jstor.pdf',here:true,profile:{titles:['Orientalism Reconsidered'],authors:[{first:'Edward',surname:'Said'}]},paragraphs:[]};
 const C={projectId:'w1',sourceId:'c',source:'Bhabha.pdf',here:true,profile:{titles:['The Location of Culture','Imagined Communities: Reflections on the Origin and Spread of Nationalism'],authors:[]},paragraphs:[]};
 const D={projectId:'w2',sourceId:'d',source:'Notes1.pdf',here:false,profile:{titles:['Notes on Translation'],authors:[]},paragraphs:null};
 const E={projectId:'w2',sourceId:'e',source:'Notes2.pdf',here:false,profile:{titles:['Notes on Translation'],authors:[]},paragraphs:null};
 const paragraphs=[
  para('p1','Today we start with Conjectures on World Literature. Moretti asks what world literature can do.'),
  para('p2','Let me read the key line: distant reading is a condition of knowledge, it allows you to focus on units that are much smaller or much larger than the text.'),
  para('p3','As Edward Said argues in Orientalism Reconsidered, and he said this many times, the archive matters.'),
  para('p4','Later Said returns to this point. In the introduction he is careful.'),
  para('p5','Think of Location of Culture, and of Imagined Communities as well.'),
  para('p6','On the other hand, it is the case that we disagree. Notes on Translation comes next week.'),
 ];
 const found=findMentions(paragraphs,[A,B,C,D,E]),by=(id,kind)=>found.filter(m=>m.paragraphId===id&&(!kind||m.kind===kind));
 const title1=by('p1','title');assert.equal(title1.length,1);assert.equal(slice(paragraphs,title1[0]),'Conjectures on World Literature');assert.equal(title1[0].sourceId,'a');assert.equal(title1[0].projectId,'w1');
 const author1=by('p1','author');assert.equal(author1.length,1);assert.equal(slice(paragraphs,author1[0]),'Moretti');
 const quote=by('p2','quote');assert.equal(quote.length,1,'one link for the words read aloud');
 assert.equal(quote[0].key,'k-quote');assert.equal(quote[0].pageIndex,1);assert.equal(quote[0].sourceId,'a');
 assert.match(slice(paragraphs,quote[0]),/^distant reading is a condition of knowledge, it allows you to focus on units that are much smaller or much larger than the text$/);
 assert.match(quote[0].excerpt,/^Distant reading is a condition of knowledge: it allows .* than the text$/,'the excerpt is the reading\'s own words');
 assert.deepEqual(by('p3').map(m=>[m.kind,slice(paragraphs,m)]).sort(),[['author','Edward Said'],['title','Orientalism Reconsidered']]);
 assert.equal(by('p4').length,0,'"Said" alone is a common word in this transcript; "introduction" is not a title');
 assert.deepEqual(by('p5').map(m=>slice(paragraphs,m)),['Location of Culture','Imagined Communities']);
 assert.equal(by('p6').length,0,'a common phrase is not a quote; a title that fits two readings is not linked');
 for(const m of found)assert(m.end>m.start&&m.source,'every link names its reading');
});

function pdf(){const content='BT /F1 12 Tf 50 700 Td (One) Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];let text='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=Buffer.byteLength(text);text+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(text);}

test('the transcript links references of the week and of the course to the reading page',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-mentions-')),id='Week_Mentions',folder=path.join(dir,'classes',id);
 const opening='An opening paragraph that sets the scene on the first page of the reading.';
 const quote='Distant reading is a condition of knowledge: it allows you to focus on units that are much smaller or much larger than the text.';
 const lines=['Today we start with Conjectures on World Literature, and Moretti asks a hard question.','Let me read the key line: distant reading is a condition of knowledge, it allows you to focus on units that are much smaller or much larger than the text.','Next week we read What Is World Literature, so keep that in mind.'];
 const srt=Buffer.from(lines.map((l,i)=>`${i+1}\n00:00:0${i*2},000 --> 00:00:0${i*2+2},000\n${l}`).join('\n\n'));
 const s={id:'lecture',type:'Lecture',title:'Lecture One',revision:1,outputRevision:1,srtId:'srt',generation:'script',materialRevision:1,artifactStatus:{script:'complete',deepDive:'not_generated'}};
 const subtitle={id:'srt',role:'srt',name:'Lecture.srt',stored:'Lecture.srt',sessionId:s.id,size:srt.length,parseStatus:'ready'};
 const week={id,name:'Mentions week',created:new Date().toISOString(),schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,status:'done',materialRevision:1,revision:1,bbText:'',sessions:[s],files:[subtitle],chat:[],tasks:{},courseId:'c_theory',week:1};
 const timeline=transcriptData(s,subtitle,srt,lines.map((english,i)=>({chapter:'World literature',speaker:'Lecturer',cueIds:[i+1],english,chinese:'中文'+i})));
 for(const [file,value] of Object.entries({'project.json':JSON.stringify(week),'Source/Lecture.srt':srt,'Output/Sessions/lecture/Transcript_Reader.json':JSON.stringify(timeline),'Output/Sessions/lecture/Class_Script_Bilingual.md':cleanScript(week.name,s,timeline)})){
  await mkdir(path.dirname(path.join(folder,file)),{recursive:true});await writeFile(path.join(folder,file),value);
 }
 await writeFile(path.join(dir,'courses.json'),JSON.stringify({schema:1,courses:[{id:'c_theory',name:'Theory',created:new Date().toISOString()}]}));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,value)=>{const r=await fetch(base+url,value===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
  const upload=async(route,name,blocks)=>{const r=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':name},body:pdf()});assert.equal(r.status,201);const file=(await r.json()).files.find(f=>f.name===name);
   assert.equal((await fetch(base+route+'/parsed?source='+file.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify(blocks)})).status,200);return file;};
  const route='/api/projects/'+id;
  const a=await upload(route,'Moretti - Conjectures on World Literature.pdf',[{type:'text',text_level:1,page_idx:0,text:'Conjectures on World Literature'},{type:'text',page_idx:0,text:'Franco Moretti'},{type:'text',page_idx:0,text:opening},{type:'text',page_idx:1,text:quote}]);
  const next=await api('/api/projects',{name:'Week 2',courseId:'c_theory',week:2});
  const c=await upload('/api/projects/'+next.id,'Damrosch - What Is World Literature.pdf',[{type:'text',text_level:1,page_idx:0,text:'What Is World Literature?'},{type:'text',page_idx:0,text:'David Damrosch'},{type:'text',page_idx:0,text:'Another opening paragraph.'}]);

  // 1. The API: a quote with the reading page's own paragraph key, and a title of another week of the course.
  const {mentions}=await api(route+'/reading-mentions?session=lecture');
  const reader=await api(route+'/reference-reader?source='+a.id),cited=reader.paragraphs.find(x=>x.english.includes('condition of knowledge'));assert(cited);
  const q=mentions.find(m=>m.kind==='quote');assert(q,JSON.stringify(mentions));
  assert.equal(q.paragraphId,timeline.paragraphs[1].id);assert.equal(q.sourceId,a.id);assert.equal(q.projectId,id);assert.equal(q.key,cited.key);assert.equal(q.pageIndex,1);
  assert(mentions.some(m=>m.kind==='title'&&m.sourceId===a.id&&timeline.paragraphs[0].english.slice(m.start,m.end)==='Conjectures on World Literature'));
  assert(mentions.some(m=>m.kind==='author'&&m.sourceId===a.id&&timeline.paragraphs[0].english.slice(m.start,m.end)==='Moretti'));
  const other=mentions.find(m=>m.sourceId===c.id);assert(other,'a reading of another week of the course');assert.equal(other.projectId,next.id);assert.equal(other.kind,'title');
  assert.equal(timeline.paragraphs[2].english.slice(other.start,other.end),'What Is World Literature');
  assert(!JSON.stringify(mentions).includes(dir),'no file paths');
  assert.equal((await fetch(base+route+'/reading-mentions?session=nope')).status,400);

  // 2. In the browser: the links, a jump to the paragraph read aloud, and the way back.
  try{await browserExecutable();}catch{return t.diagnostic('Native browser unavailable; HTTP checks completed.');}
  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/'+id+'/class/lecture');
  const link=words=>`[...document.querySelectorAll('main [lang=en] a')].find(e=>e.textContent.startsWith(${JSON.stringify(words)}))`;
  await waitFor(ui,`!!${link('Conjectures on World Literature')}`,{label:'title link in the transcript'});
  await waitFor(ui,`!!${link('distant reading is a condition')}`,{label:'quote link in the transcript'});
  assert(!(await ui.evaluate(`[...document.querySelectorAll('main [lang=zh-CN] a')].length`)),'no links in the translation');
  await ui.evaluate(`${link('distant reading is a condition')}.click();true`);
  await waitFor(ui,`location.hash.startsWith(${JSON.stringify('#/w/'+id+'/read/ref/'+encodeURIComponent(a.id)+'/p/2')})`,{label:'reading page of the quoted reading, page 2'});
  await waitFor(ui,`[...document.querySelectorAll('.para.cited')].some(e=>e.innerText.includes('condition of knowledge'))`,{label:'quoted paragraph highlighted'});
  assert(!(await ui.evaluate(`[...document.querySelectorAll('.para.cited')].some(e=>e.innerText.includes(${JSON.stringify(opening)}))`)),'only the quoted paragraph is highlighted');
  await click(ui,'← 回到 讲稿');
  await waitFor(ui,`location.hash.startsWith(${JSON.stringify('#/w/'+id+'/class/lecture')})`,{label:'back in the transcript'});
  await waitFor(ui,`!!${link('Conjectures on World Literature')}`,{label:'transcript shown again'});
  // The switch hides the links, and is remembered.
  await fill(ui,'文献链接',false);
  await waitFor(ui,`![...document.querySelectorAll('main [lang=en] a')].length`,{label:'links hidden'});
  await fill(ui,'文献链接',true);
  await waitFor(ui,`!!${link('What Is World Literature')}`,{label:'course link shown again'});
 }finally{await ui?.close();child.kill();await new Promise(r=>child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});
