// 我的笔记 (docs/tasks/010-my-notes.md): stored per week apart from everything else, found again
// after the text moves, and given to Ask and Deep Dive only as the user's own labelled notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {zipFixture} from './helpers/zip-fixture.mjs';
import {contentHash} from '../lib/materials.mjs';
import {listenSafe} from '../lib/ports.mjs';
import {findQuote,placeNotes} from '../web/src/lib/notes.ts';

const note=(id,anchor,text='')=>({id,kind:text?'note':'highlight',text,color:'yellow',anchor,created:'2026-12-06T00:00:00Z',updated:'2026-12-06T00:00:00Z'});

test('a quote is found by its words and the text around it',()=>{
 const text='the scale of reading; the scale of form; the scale of reading again';
 assert.deepEqual(findQuote(text,{quote:'the scale of reading'}),{start:0,end:20});
 // The same words twice: the words around the mark decide which one.
 assert.deepEqual(findQuote(text,{quote:'the scale of reading',prefix:'form; ',suffix:' again'}),{start:40,end:60});
 assert.equal(findQuote(text,{quote:'not in the text'}),null);
});

test('notes stay on their paragraph, move with their words, and are never dropped',()=>{
 const targets=[
  {para:'0:0',side:'original',text:'Distant reading changes the scale.'},
  {para:'0:0',side:'translation',text:'远读改变了尺度。'},
  {para:'0:1',side:'original',text:'Close reading attends to form.'},
  {para:'0:1',side:'translation',text:'细读关注形式。'},
 ];
 const home=n=>n.anchor.pageIndex+':'+n.anchor.paragraph;
 const notes=[
  note('a',{type:'ppt',sourceId:'s',pageIndex:0,paragraph:0,side:'original',quote:'the scale'}),
  note('b',{type:'ppt',sourceId:'s',pageIndex:0,paragraph:0,side:'original',quote:'attends to form'},'moved here'),   // paragraph numbers changed
  note('c',{type:'ppt',sourceId:'s',pageIndex:0,paragraph:1,side:'translation',quote:'改变'}),                         // only in the other paragraph
  note('d',{type:'ppt',sourceId:'s',pageIndex:0,paragraph:1,side:'original',quote:'no longer in the text'},'keep me'),
  note('e',{type:'ppt',sourceId:'s',pageIndex:0,paragraph:1},'whole paragraph'),
  note('f',{type:'ppt',sourceId:'s',pageIndex:0,paragraph:7},'paragraph gone'),
 ];
 const {placed,lost}=placeNotes(notes,targets,home);
 const at=id=>placed.find(p=>p.note.id===id);
 assert.deepEqual([at('a').para,at('a').side,at('a').start,at('a').end,at('a').status],['0:0','original',24,33,'found']);
 assert.deepEqual([at('b').para,at('b').status],['0:1','moved']);
 assert.deepEqual([at('c').para,at('c').side,at('c').status],['0:0','translation','moved']);
 assert.deepEqual([at('e').para,at('e').start,at('e').status],['0:1',-1,'found']);
 assert.deepEqual(lost.map(n=>n.id).sort(),['d','f'],'notes whose words are gone are kept as lost, not dropped');
 // A class note is never lost: without its words it stays at its moment.
 const timed=placeNotes([note('t',{type:'session',sessionId:'x',atMs:5000,side:'original',quote:'gone'},'at five seconds')],[{para:'p1',side:'original',text:'Hello'}],()=>'p1',{keepAtHome:true});
 assert.deepEqual([timed.placed[0].para,timed.placed[0].start,timed.placed[0].status,timed.lost.length],['p1',-1,'moved',0]);
});

async function start(dir,env={}){
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0',...env},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
 const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
 const call=async(url,body)=>{const r=await fetch(base+url,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const type=r.headers.get('content-type')||'';return {status:r.status,type,headers:r.headers,body:type.includes('json')?await r.json():await r.text()};};
 const upload=async(route,role,name,bytes,session)=>{const r=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':role,'x-file-name':name,...(session?{'x-session-id':session}:{})},body:bytes});assert.equal(r.status,201);return r.json();};
 return {child,base,call,upload,stop:async()=>{child.kill();await new Promise(r=>child.once('exit',r));}};
}

test('notes: create, edit, delete with confirmation, export, concurrent writes, old weeks and delete plans',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-notes-'));
 // A week from before this feature: no Notes folder at all.
 const old='Week_Old_00000001';
 await mkdir(path.join(dir,'classes',old,'Source'),{recursive:true});
 await writeFile(path.join(dir,'classes',old,'project.json'),JSON.stringify({id:old,name:'Old',created:'2026-10-01T00:00:00.000Z',status:'idle',stage:'',files:[],bbText:'',revision:0,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,sessions:[],chat:[]}));
 const app=await start(dir);
 try{
  const {call}=app;
  assert.deepEqual((await call('/api/projects/'+old+'/notes')).body,{notes:[]});
  const p=(await call('/api/projects',{name:'Notes week'})).body,route='/api/projects/'+p.id;
  const withPpt=await app.upload(route,'ppt','Lecture.pptx',zipFixture([['ppt/slides/slide1.xml','one']]));
  const ppt=withPpt.files[0];
  const session=(await call(route+'/sessions',{type:'Lecture',title:'Monday'})).body.session;

  // A highlight needs the words it marks; a note needs words of its own.
  assert.equal((await call(route+'/notes',{anchor:{type:'ppt',sourceId:ppt.id,pageIndex:0,paragraph:0,side:'original'}})).status,400);
  assert.equal((await call(route+'/notes',{anchor:{type:'ppt',sourceId:'missing',pageIndex:0,paragraph:0},text:'x'})).status,400);
  const mark=await call(route+'/notes',{anchor:{type:'ppt',sourceId:ppt.id,pageIndex:0,paragraph:0,side:'translation',quote:'远读',prefix:'',suffix:'改变'}});
  assert.equal(mark.status,201);assert.equal(mark.body.kind,'highlight');assert.equal(mark.body.anchor.side,'translation');
  const timed=await call(route+'/notes',{anchor:{type:'session',sessionId:session.id,atMs:83000},text:'Lecturer returns to Moretti here'});
  assert.equal(timed.status,201);assert.equal(timed.body.kind,'note');

  // Adding words to a highlight makes it a note; colours are from a fixed list.
  const edited=await call(route+'/notes/'+mark.body.id,{text:'scale, not distance'});
  assert.equal(edited.body.kind,'note');assert.equal(edited.body.text,'scale, not distance');
  assert.equal((await call(route+'/notes/'+mark.body.id,{color:'purple'})).status,400);

  // Deleting needs confirmation.
  assert.equal((await call(route+'/notes/'+timed.body.id+'/delete',{})).status,400);
  assert.equal((await call(route+'/notes')).body.notes.length,2);

  // Many notes at once: none is lost.
  const many=await Promise.all(Array.from({length:20},(_,i)=>call(route+'/notes',{anchor:{type:'week'},text:'week note '+i})));
  assert(many.every(r=>r.status===201),JSON.stringify(many.map(r=>r.body)));
  const all=(await call(route+'/notes')).body.notes;
  assert.equal(all.length,22);
  assert.equal(new Set(all.map(n=>n.id)).size,22);

  // Stored apart from the week record.
  const stored=JSON.parse(await readFile(path.join(dir,'classes',p.id,'Notes','notes.json'),'utf8'));
  assert.equal(stored.notes.length,22);
  assert(!(await readFile(path.join(dir,'classes',p.id,'project.json'),'utf8')).includes('scale, not distance'));

  // Export: Markdown with where each note is, the marked words and the note.
  const exported=await call(route+'/notes-export');
  assert.equal(exported.status,200);assert.match(exported.type,/text\/markdown/);
  assert.match(exported.headers.get('content-disposition')||'',/attachment/);
  assert.match(exported.body,/Lecture\.pptx · 第 1 页 · 译文/);
  assert.match(exported.body,/> 远读/);
  assert.match(exported.body,/scale, not distance/);
  assert.match(exported.body,/Lecture · Monday · 1:23/);

  // Delete plans say what happens to notes.
  assert.equal((await call(route+'/week-delete-plan')).body.notes,22);
  assert.equal((await call(route+'/material-delete-plan?source='+ppt.id)).body.notes,1);
  assert.equal((await call(route+'/session-delete-plan?session='+session.id)).body.notes,1);

  assert.equal((await call(route+'/notes/'+timed.body.id+'/delete',{confirm:true})).status,200);
  assert.equal((await call(route+'/notes')).body.notes.length,21);
  assert.equal((await call(route+'/notes/'+timed.body.id+'/delete',{confirm:true})).status,400);
 }finally{await app.stop();await rm(dir,{recursive:true,force:true});}
});

test('Ask and Deep Dive get the notes of their scope as a separate userNotes field, and none when turned off',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-notes-models-')),seen=[];
 const mock=http.createServer(async(req,res)=>{
  let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw),system=body.messages[0].content,input=JSON.parse(body.messages[1].content);seen.push({system,input});
  let output='Evidence summary';
  if(system.includes('Deep Dive issue plan'))output=JSON.stringify({centralQuestion:'How does scale change reading?',issues:[{question:'How does scale change reading?',searchQueries:['scale','distant reading']}]});
  else if(system.includes('Reconstruct classroom'))output=JSON.stringify({segments:input.cues.map(c=>({chapter:'Reading',speaker:'Lecturer',cueIds:[c.id],english:c.text}))});
  else if(system.includes('Paragraph translation'))output=JSON.stringify({chinese:'我们讨论远读。'});
  res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:output}}]}));
 });await listenSafe(mock);
 const app=await start(dir);
 try{
  const api=async(route,value)=>{const r=await app.call(route,value);assert(r.status<300,JSON.stringify(r.body));return r.body;};
  await api('/api/settings',{baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'mock',model:'mock',visionEnabled:false});
  const project=await api('/api/projects',{name:'Notes to models'}),route='/api/projects/'+project.id,bytes=zipFixture([['ppt/slides/slide1.xml','one'],['ppt/slides/slide2.xml','two']]);
  const f=(await app.upload(route,'ppt','Lecture.pptx',bytes)).files[0];
  const page=(n,text)=>({page:n,title:text,hidden:false,blank:false,originalText:[{text,method:'native',role:'body'}],speakerNotes:'',visualObservations:[],analysis:[],uncertainties:[],inspection:{textExtracted:true,fullPageViewed:true,status:'complete'},learning:{schema:'classroom.ppt-learning.v1',pageType:'concept',paragraphs:[{originalIndex:0,chinese:'远读'}],closeReading:'远读。'}});
  const report={schema:'classroom.ppt-visual.v1',source:{sha256:contentHash(bytes),fileName:f.name,format:'pptx',pageCount:2},learningSchema:'classroom.ppt-learning.v1',pages:[page(1,'Distant reading'),page(2,'Close reading')]};
  const imported=await fetch(app.base+route+'/parsed?source='+f.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify(report)});assert.equal(imported.status,200);
  const run=async options=>{await api(route+'/process',options);for(let i=0;i<300;i++){const p=await api(route);if(p.status!=='running'&&!Object.values(p.tasks||{}).some(t=>['running','queued'].includes(t.status))){assert.equal(p.status,'done',p.error);return p;}await sleep(20);}throw Error('timeout');};
  await run({mode:'preparation'});
  const s=(await api(route+'/sessions',{type:'Lecture',title:'Monday'})).session,other=(await api(route+'/sessions',{type:'Seminar',title:'Friday'})).session;
  await app.upload(route,'srt','Lecture.srt','1\n00:00:01,000 --> 00:00:02,000\nWe discuss distant reading.',s.id);
  await run({mode:'session',sessionId:s.id});

  const add=(anchor,text)=>api(route+'/notes',{anchor,text});
  await add({type:'ppt',sourceId:f.id,pageIndex:0,paragraph:0,side:'original',quote:'Distant reading'},'PAGE_ONE_NOTE');
  await add({type:'ppt',sourceId:f.id,pageIndex:1,paragraph:0,side:'original',quote:'Close reading'},'PAGE_TWO_NOTE');
  await add({type:'session',sessionId:s.id,atMs:1000},'MONDAY_NOTE');
  await add({type:'session',sessionId:other.id,atMs:0},'FRIDAY_NOTE');
  await add({type:'week'},'WEEK_NOTE');

  const asked=async body=>{const before=seen.length;await api(route+'/ask',{question:'What is distant reading?',...body});const r=seen.slice(before).find(r=>r.system.includes('Ask this class'));assert(r,'ask request');return r;};
  const words=r=>JSON.stringify(r.input.userNotes||[]);
  let r=await asked({scope:'week'});
  assert(Array.isArray(r.input.userNotes),'notes are their own field');
  for(const n of ['PAGE_ONE_NOTE','PAGE_TWO_NOTE','MONDAY_NOTE','FRIDAY_NOTE','WEEK_NOTE'])assert(words(r).includes(n),n);
  assert(!JSON.stringify(r.input.passages||[]).includes('_NOTE'),'notes are not mixed into the source passages');
  assert.match(r.system,/我的笔记/);
  assert.match(r.input.userNotes.find(n=>n.note==='PAGE_ONE_NOTE').where,/Lecture\.pptx · 第 1 页/);
  assert.equal(r.input.userNotes.find(n=>n.note==='PAGE_ONE_NOTE').marked,'Distant reading');
  r=await asked({scope:s.id});
  assert.deepEqual(r.input.userNotes.map(n=>n.note),['MONDAY_NOTE']);
  r=await asked({scope:'preparation',focus:{kind:'page',sourceId:f.id,pageIndex:0}});
  assert.deepEqual(r.input.userNotes.map(n=>n.note),['PAGE_ONE_NOTE']);
  r=await asked({scope:'week',useNotes:false});
  assert.equal(r.input.userNotes,undefined);

  const deepDive=async(options,label)=>{const before=seen.length;await run(options);const w=seen.slice(before).find(r=>r.system.includes(label));assert(w,label);return w;};
  let w=await deepDive({mode:'analysis',sessionId:s.id},'Deep Dive /');
  assert.match(w.system,/我的笔记/);
  for(const n of ['PAGE_ONE_NOTE','MONDAY_NOTE','WEEK_NOTE'])assert(words(w).includes(n),n);
  assert(!words(w).includes('FRIDAY_NOTE'),'another class\'s notes stay out of this class\'s Deep Dive');
  let state=await api(route);
  assert.equal(state.sessions.find(x=>x.id===s.id).analysis.notesUsed,4);
  w=await deepDive({mode:'analysis',sessionId:s.id,useNotes:false},'Deep Dive /');
  assert.equal(w.input.userNotes,undefined);
  state=await api(route);
  assert.equal(state.sessions.find(x=>x.id===s.id).analysis.notesUsed,0);
  w=await deepDive({mode:'week'},'Weekly synthesis');
  assert.match(w.system,/我的笔记/);
  for(const n of ['PAGE_ONE_NOTE','PAGE_TWO_NOTE','MONDAY_NOTE','FRIDAY_NOTE','WEEK_NOTE'])assert(words(w).includes(n),n);
  state=await api(route);
  assert.equal(state.weekly.analysis.notesUsed,5);
 }finally{await app.stop();await new Promise(r=>mock.close(r));await rm(dir,{recursive:true,force:true});}
});
