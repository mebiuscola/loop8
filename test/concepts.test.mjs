// Concept index across weeks and courses (docs/tasks/011-concept-index.md). Fixed acceptance test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';

const sha=b=>createHash('sha256').update(b).digest('hex');
const base={status:'idle',stage:'',bbText:'',revision:1,materialRevision:1,schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,sessions:[],chat:[]};
async function put(file,value){await mkdir(path.dirname(file),{recursive:true});await writeFile(file,typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value));}

// Week A: course "Psychoanalysis" week 3, one courseware deck with a checked glossary.
async function weekA(root){
 const id='Week_PsyW3_00000001',dir=path.join(root,'classes',id),bytes=Buffer.from('ppt-a-bytes');
 await put(path.join(dir,'Source','Lecture.pptx'),bytes);
 await put(path.join(dir,'Parsed','ppt','report.json'),{source:{sha256:sha(bytes)},pages:[
  {page:11,originalText:[{text:'Introduction to psychoanalytic criticism.'}],learning:{paragraphs:[{english:'',chinese:'精神分析批评导论。'}],closeReading:'AI guide mentions Orientalism here.'}},
  {page:12,originalText:[{text:'Freud describes the uncanny as the return of the repressed. The death drive appears later.'}],learning:{paragraphs:[{english:'',chinese:'弗洛伊德把诡异描述为被压抑者的回归。死亡驱力稍后出现。'}],closeReading:'AI close reading: compare Orientalism.'}}],
  deckReview:{terms:[{english:'the uncanny',chinese:'诡异',scope:'Freud',pages:[12]},{english:'death drive',chinese:'死亡驱力',scope:'Freud',pages:[12]}]}});
 await put(path.join(dir,'project.json'),{...base,id,name:'PsyW3',created:'2026-10-01T00:00:00.000Z',courseId:'c_psy',week:3,files:[{id:'ppt',name:'Lecture.pptx',stored:'Lecture.pptx',role:'ppt',externalAnalysis:'ppt/report.json'}]});
 return {id,dir};
}
// Week B: same course, week 7, one reference with its own glossary.
function readingDoc(blocks){return {schema:'classroom.blocks.v1',source:{id:'r',name:'Reading.pdf',role:'reading'},blocks};}
const readingBlocks=[
 {type:'text',text:'Chapter four opens with a long discussion of memory and repetition in the modern novel, and of the reader.',pageIndex:38},
 {type:'text',text:'The uncanny returns in this novel whenever the home becomes strange. Edward Said reads exile in a similar way.',pageIndex:39},
 {type:'text',text:'Home is never simply familiar; the narrator said that every room hid a second room behind it.',pageIndex:40}];
async function weekB(root){
 const id='Week_PsyW7_00000002',dir=path.join(root,'classes',id),bytes=Buffer.from('reading-b-bytes'),parsed=Buffer.from(JSON.stringify(readingDoc(readingBlocks)));
 await put(path.join(dir,'Source','Reading.pdf'),bytes);
 await put(path.join(dir,'Parsed','r.json'),parsed);
 await put(path.join(dir,'Parsed','r','reference-terms.json'),{schema:'classroom.reference-terms.v1',sourceHash:sha(bytes),parsedHash:sha(parsed),status:'complete',terms:[{english:'the uncanny',chinese:'诡异',scope:'',pages:[40],count:1},{english:'exile',chinese:'流亡',scope:'',pages:[40],count:1}]});
 await put(path.join(dir,'project.json'),{...base,id,name:'PsyW7',created:'2026-10-02T00:00:00.000Z',courseId:'c_psy',week:7,files:[{id:'r',name:'Reading.pdf',stored:'Reading.pdf',role:'reading',parsed:'r.json'}]});
 return {id,dir,parsedFile:path.join(dir,'Parsed','r.json')};
}
// Week C: another course "Poetics" week 5, one lecture with a transcript.
async function weekC(root){
 const id='Week_PoeW5_00000003',dir=path.join(root,'classes',id),sid='s1',generation='g1';
 const srt=Buffer.from('1\n00:00:01,000 --> 00:00:05,000\nfirst\n\n2\n00:01:00,000 --> 00:01:04,000\nsecond\n\n3\n00:02:00,000 --> 00:02:03,000\nthird\n');
 await put(path.join(dir,'Source','lecture.srt'),srt);
 await put(path.join(dir,'Output','Sessions',sid,'Transcript_Reader.json'),{schema:'classroom.transcript.v1',sessionId:sid,srtId:'srt',srtHash:sha(srt),paragraphs:[
  {speaker:'Lecturer',cueIds:[1],english:'Today we return to the uncanny in lyric poetry.',chinese:'今天我们回到抒情诗中的诡异。'},
  {speaker:'Student',cueIds:[2],english:'Is this close to what Said calls contrapuntal reading?',chinese:'这接近萨义德说的对位阅读吗？东方主义呢？'},
  {speaker:'Unclear speaker',cueIds:[3],english:'Let us stop here.',chinese:'我们到此为止。'}]});
 await put(path.join(dir,'project.json'),{...base,id,name:'PoeW5',created:'2026-10-03T00:00:00.000Z',courseId:'c_poe',week:5,files:[{id:'srt',name:'lecture.srt',stored:'lecture.srt',role:'srt',sessionId:sid}],sessions:[{id:sid,type:'Lecture',title:'Lyric and home',date:'',revision:1,srtId:'srt',generation}]});
 return {id,dir};
}

async function start(dir){
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
 const url=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(url,log);
 const call=async(route,body)=>{const r=await fetch(url+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});return {status:r.status,body:await r.json()};};
 return {child,call};
}

test('concept index: glossary seeding, hits across weeks and courses, hiding, anchors, merge, delete',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'classroom-concepts-'));
 await put(path.join(root,'courses.json'),{schema:1,courses:[{id:'c_psy',name:'Psychoanalysis',created:'2026-10-01T00:00:00.000Z'},{id:'c_poe',name:'Poetics',created:'2026-10-01T00:00:00.000Z'}]});
 const A=await weekA(root),B=await weekB(root),C=await weekC(root);
 const {child,call}=await start(root);
 try{
  // 1. No concepts.json: terms in two weeks' glossaries become entries; single-week terms do not.
  let list=await call('/api/concepts');assert.equal(list.status,200,JSON.stringify(list.body));
  const names=list.body.entries.map(e=>e.name.toLowerCase());
  assert(names.includes('the uncanny'),JSON.stringify(names));
  assert(!names.includes('death drive'));assert(!names.includes('exile'));
  const uncanny=list.body.entries.find(e=>e.name.toLowerCase()==='the uncanny');
  assert.equal(uncanny.type,'concept');assert.equal(uncanny.chinese,'诡异');assert.equal(uncanny.origin,'term');
  assert.equal(uncanny.weeks,3);assert.equal(uncanny.courses,2);assert.equal(uncanny.crossCourse,true);

  // 2. Hits in courseware, reference and transcript, with week, course, place and source kind.
  let detail=(await call('/api/concepts/'+uncanny.id)).body;
  const byWeek=Object.fromEntries(detail.hits.map(h=>[h.projectId,h]));
  assert.equal(detail.hits.length,3,JSON.stringify(detail.hits));
  assert.equal(byWeek[A.id].kind,'ppt');assert.equal(byWeek[A.id].page,12);assert.equal(byWeek[A.id].course,'Psychoanalysis');assert.equal(byWeek[A.id].week,3);
  assert.match(byWeek[A.id].excerpt,/Freud describes the uncanny/);
  assert.equal(byWeek[B.id].kind,'reading');assert.equal(byWeek[B.id].pageIndex,39);assert.equal(byWeek[B.id].week,7);
  assert.equal(byWeek[C.id].kind,'session');assert.equal(byWeek[C.id].speaker,'Lecturer');assert.equal(byWeek[C.id].atMs,1000);assert.equal(byWeek[C.id].course,'Poetics');assert.equal(byWeek[C.id].sessionId,'s1');

  // 3. AI text never counts; a capitalised person name is case-sensitive.
  const orient=(await call('/api/concepts',{type:'concept',name:'Orientalism',aliases:['东方主义']})).body;
  assert.equal(orient.hits,0,'AI guide and transcript translation are not evidence');
  const said=(await call('/api/concepts',{type:'person',name:'Said',aliases:['Edward Said']})).body;
  detail=(await call('/api/concepts/'+said.id)).body;
  assert.deepEqual(detail.hits.map(h=>h.kind).sort(),['reading','session'],'the verb "said" on page 40 does not match');
  assert.equal(detail.hits.find(h=>h.kind==='session').speaker,'Student');

  // 4. Hide one place ("not this meaning"), then restore it.
  const lecture=byWeek[C.id];
  assert.equal((await call(`/api/concepts/${uncanny.id}/hide`,{hit:lecture.key,hidden:true})).status,200);
  detail=(await call('/api/concepts/'+uncanny.id)).body;
  assert.equal(detail.hits.length,2);assert.equal(detail.hidden.length,1);assert.equal(detail.hidden[0].key,lecture.key);
  await call(`/api/concepts/${uncanny.id}/hide`,{hit:lecture.key,hidden:false});
  assert.equal((await call('/api/concepts/'+uncanny.id)).body.hits.length,3);

  // 5. A passage filed under an entry is found again by its words after re-parsing.
  const quote='every room hid a second room behind it';
  const theme=(await call('/api/concepts',{type:'theme',name:'Haunted homes'})).body;
  const filed=await call(`/api/concepts/${theme.id}/hits`,{projectId:B.id,anchor:{kind:'reading',sourceId:'r',pageIndex:40,quote}});
  assert.equal(filed.status,200,JSON.stringify(filed.body));
  detail=(await call('/api/concepts/'+theme.id)).body;
  assert.equal(detail.manual.length,1);assert.equal(detail.manual[0].status,'found');assert.equal(detail.manual[0].pageIndex,40);
  assert.equal(detail.hits.length,0,'themes are not matched automatically');
  const moved=readingBlocks.map(b=>b.pageIndex===40?{...b,pageIndex:41}:b);
  await writeFile(B.parsedFile,JSON.stringify(readingDoc([{type:'text',text:'A new opening paragraph was recognised on this page after the document was parsed again.',pageIndex:37},...moved])));
  detail=(await call('/api/concepts/'+theme.id)).body;
  assert.equal(detail.manual[0].status,'moved');assert.equal(detail.manual[0].pageIndex,41);
  await writeFile(B.parsedFile,JSON.stringify(readingDoc(readingBlocks.filter(b=>b.pageIndex!==40))));
  detail=(await call('/api/concepts/'+theme.id)).body;
  assert.equal(detail.manual[0].status,'lost');assert.equal(detail.manual[0].anchor.quote,quote);
  await writeFile(B.parsedFile,JSON.stringify(readingDoc(readingBlocks)));

  // 6. Merge another entry in; its name becomes an alias and its places join; split restores both.
  const unheimlich=(await call('/api/concepts',{type:'concept',name:'lyric poetry'})).body;
  assert.equal(unheimlich.hits,1);
  let merged=await call(`/api/concepts/${uncanny.id}/merge`,{from:unheimlich.id});assert.equal(merged.status,200,JSON.stringify(merged.body));
  detail=(await call('/api/concepts/'+uncanny.id)).body;
  assert(detail.entry.aliases.includes('lyric poetry'));assert.deepEqual(detail.mergedFrom.map(m=>m.id),[unheimlich.id]);
  assert.equal((await call('/api/concepts/'+unheimlich.id)).status,404);
  assert.equal((await call(`/api/concepts/${uncanny.id}/split`,{from:unheimlich.id})).status,200);
  detail=(await call('/api/concepts/'+uncanny.id)).body;
  assert(!detail.entry.aliases.includes('lyric poetry'));assert.equal(detail.mergedFrom.length,0);
  assert.equal((await call('/api/concepts/'+unheimlich.id)).body.hits.length,1);

  // 7. Relations; two-step delete; a deleted glossary entry is not seeded again.
  const rel=await call('/api/concepts/relations',{from:said.id,to:orient.id,kind:'author',note:'提出者'});assert.equal(rel.status,200,JSON.stringify(rel.body));
  assert.equal((await call('/api/concepts/relations',{from:said.id,to:orient.id,kind:'nonsense'})).status,400);
  await call(`/api/concepts/${uncanny.id}/hits`,{projectId:A.id,anchor:{kind:'ppt',sourceId:'ppt',page:12,quote:'return of the repressed'}});
  await call('/api/concepts/relations',{from:uncanny.id,to:theme.id,kind:'theme'});
  const plan=(await call(`/api/concepts/${uncanny.id}/delete-plan`)).body;
  assert.equal(plan.relations,1);assert.equal(plan.manualHits,1);
  assert.equal((await call(`/api/concepts/${uncanny.id}/delete`,{})).status,400);
  assert.equal((await call(`/api/concepts/${uncanny.id}/delete`,{confirm:true})).status,200);
  list=(await call('/api/concepts')).body;
  assert(!list.entries.some(e=>e.name.toLowerCase()==='the uncanny'),'deleted glossary entry stays deleted');
  assert(!list.relations.some(r=>r.from===uncanny.id||r.to===uncanny.id));

  // 8. Concurrent creates both survive; aliases cannot belong to two entries.
  const [x,y]=await Promise.all([call('/api/concepts',{type:'text',name:'Heart of Darkness'}),call('/api/concepts',{type:'person',name:'Freud'})]);
  assert.equal(x.status,200);assert.equal(y.status,200);
  list=(await call('/api/concepts')).body;
  assert(list.entries.some(e=>e.name==='Heart of Darkness')&&list.entries.some(e=>e.name==='Freud'));
  const dup=await call('/api/concepts',{type:'concept',name:'Orientalism Again',aliases:['东方主义']});
  assert.equal(dup.status,400);assert.match(dup.body.error,/Orientalism/);
  const saved=JSON.parse(await readFile(path.join(root,'concepts.json'),'utf8'));assert.equal(saved.schema,1);

  // 9. Week and course views.
  const week=(await call('/api/concepts/week/'+B.id)).body;
  const saidHere=week.entries.find(e=>e.entry.id===said.id);
  assert(saidHere,JSON.stringify(week));assert.equal(saidHere.here,1);assert.deepEqual(saidHere.elsewhere.map(w=>w.projectId),[C.id]);
  assert.equal(week.entries.some(e=>e.entry.id===theme.id),false,'only entries that also appear in another week');
  const freud=list.entries.find(e=>e.name==='Freud');
  const course=(await call('/api/concepts/course/c_psy')).body;
  assert.deepEqual(course.weeks.map(w=>w.id),[A.id,B.id]);
  assert.equal(course.rows.some(r=>r.entry.id===freud.id),false,'Freud appears in one week only');
  assert.equal((await call('/api/concepts/course/c_none')).status,404);
 }finally{child.kill();await rm(root,{recursive:true,force:true}).catch(()=>{});}
});
