// Pre-class questions (docs/tasks/008-prep-questions.md). Fixed acceptance test: the
// implementation may not change it.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {listenSafe} from '../lib/ports.mjs';
import {diffParagraphs,normalizeText,checkFound} from '../lib/prep-questions.mjs';

const BB=`Week 8 · Fallacies and the media.
Read chapter 3 before class.
In about 200 words, find an example of a fallacy in recent media and explain why it is a fallacy.
Consider: how does framing differ from lying?
Submit by Monday.`;
const Q1='In about 200 words, find an example of a fallacy in recent media and explain why it is a fallacy.';
const Q2='Consider: how does framing differ from lying?';
const SUBTITLE='SECRET_SUBTITLE_LINE spoken in class';

test('quotes are checked against the description after normalising spaces, quotes and case',()=>{
 assert.equal(normalizeText('  “Framing”\n differs —  from LYING '),normalizeText('"framing" differs - from lying'));
 const found=checkFound({questions:[{text:'Q',quote:'consider:  how does FRAMING differ from lying?'},{text:'Invented?',quote:'What is rhetoric?'},{text:'',quote:'x'}]},BB);
 assert.deepEqual(found.map(q=>q.found),[true,false]);
});

test('paragraph diff: unchanged paragraphs stay, others become replace / insert / delete',()=>{
 const current=[{id:'a',english:'One.',chinese:'一。'},{id:'b',english:'Two.',chinese:'二。'},{id:'c',english:'Three.',chinese:'三。'}];
 const changes=diffParagraphs(current,[{english:'One.',chinese:'一。'},{english:'Two, better.',chinese:'二，更好。'},{english:'New.',chinese:'新。'}]);
 assert.deepEqual(changes.map(c=>[c.kind,c.paragraphId||'after:'+c.after]),[['replace','b'],['replace','c']]);
 const added=diffParagraphs(current,[...current,{english:'Four.',chinese:'四。'}]);
 assert.deepEqual(added.map(c=>[c.kind,c.after]),[['insert','c']]);
 const removed=diffParagraphs(current,[current[0],current[2]]);
 assert.deepEqual(removed.map(c=>[c.kind,c.paragraphId]),[['delete','b']]);
 assert.deepEqual(diffParagraphs(current,current.map(p=>({...p}))),[]);
});

test('pre-class questions: find, draft, discuss, manual edits win, versions, final, export and delete',async()=>{
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-')),inputs=[];
 let slow=null;
 const mock=http.createServer(async(req,res)=>{
  let raw='';for await(const c of req)raw+=c;
  const b=JSON.parse(raw),system=b.messages[0].content,user=b.messages[1].content,input=JSON.parse(user.split('\n\nFormatting retry')[0]);
  inputs.push({system,user});
  let answer;
  if(system.includes('Pre-class question finding')){
   const info=input.courseInfo||'';
   answer={questions:[
    ...(info.includes('find an example of a fallacy')?[{text:Q1,quote:Q1}]:[]),
    ...(info.includes('framing differ')?[{text:Q2,quote:Q2}]:[]),
    {text:'What did the lecturer mean?',quote:'What did the lecturer mean?'},
    ...(info.includes('NEW TASK')?[{text:'NEW TASK: compare two adverts.',quote:'NEW TASK: compare two adverts.'}]:[])
   ]};
  }
  else if(system.includes('Pre-class answer drafting')){
   if(String(input.question).includes('framing')&&slow)await slow.promise;
   answer={paragraphs:[{english:'Draft one about '+input.question.slice(0,20)+'.',chinese:'初稿一。'},{english:'Draft two.',chinese:'初稿二。'}],evidence:[{cite:'E1',use:'例子'},{cite:'E99',use:'invented'}],uncertainty:'暂无'};
  }
  else if(system.includes('Pre-class answer discussion')){
   const paras=input.answer.map(p=>({english:p.english,chinese:p.chinese}));
   if(input.mode==='hints'||input.mode==='on-topic')answer={comment:'可以再举一个例子。'};
   else if(input.mode==='concise')answer={paragraphs:paras.map((p,i)=>i===paras.length-1?{english:'Short ending.',chinese:'简短结尾。'}:p),note:'缩短了结尾。'};
   else answer={paragraphs:[{english:'Revised one.',chinese:'修改一。'},...paras.slice(1),{english:'Added three.',chinese:'新增三。'}],note:'改了第一段，加了第三段。'};
  }
  else answer={};
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}));
 });
 await listenSafe(mock);
 await writeFile(path.join(data,'settings.json'),JSON.stringify({baseUrl:'http://127.0.0.1:'+mock.address().port,apiKey:'k',model:'m',contextChars:60000}));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:data,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<300&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>{const r=await fetch(base+url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const text=await r.text();let value;try{value=JSON.parse(text);}catch{value=text;}return {status:r.status,body:value};};
  const job=async started=>{
   assert.equal(started.status,202,JSON.stringify(started.body));
   const {id,transport}=started.body;assert(id);assert.equal(transport,'api');
   for(let i=0;i<500;i++){const j=(await call('/api/prep/jobs/'+id)).body;if(j.status!=='running')return j;await sleep(20);}
   throw Error('job did not finish');
  };

  // An old week without Prep/: no questions, nothing found yet.
  const oldId='Week_Old_00000001';
  await mkdir(path.join(data,'classes',oldId,'Source'),{recursive:true});
  await writeFile(path.join(data,'classes',oldId,'project.json'),JSON.stringify({id:oldId,name:'Old',created:'2026-10-01T00:00:00.000Z',status:'idle',stage:'',files:[],bbText:BB,revision:1,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,sessions:[],chat:[]}));
  const old=await call('/api/projects/'+oldId+'/prep');
  assert.equal(old.status,200);assert.deepEqual(old.body.questions,[]);assert.equal(old.body.found,null);assert.equal(old.body.bbChanged,false);

  const week=(await call('/api/projects',{name:'W8'})).body,route='/api/projects/'+week.id;
  assert.equal((await call(route+'/bb',{text:BB})).status,200);
  // A subtitle exists, but answers are drafted from courseware and references only.
  const up=await fetch(base+route+'/upload',{method:'POST',headers:{'X-File-Name':encodeURIComponent('Lecture.srt'),'X-File-Role':'srt'},body:'1\n00:00:01,000 --> 00:00:02,000\n'+SUBTITLE+'\n'});
  assert.equal(up.status,201);

  // 1. Finding: a question the model made up is kept but marked as not found in the description.
  const found=await job(await call(route+'/prep-find',{}));
  assert.equal(found.status,'success',found.message);
  let prep=(await call(route+'/prep')).body;
  assert.deepEqual(prep.questions.map(q=>[q.text,q.found,q.origin,q.status]),[[Q1,true,'extracted','unanswered'],[Q2,true,'extracted','unanswered'],['What did the lecturer mean?',false,'extracted','unanswered']]);
  assert(prep.found);assert.equal(prep.bbChanged,false);
  const [q1,q2,q3]=prep.questions.map(q=>q.id);

  // 2. No answer yet: the draft becomes the answer, marked ai_generated; invented cites are dropped.
  const drafted=await job(await call(route+'/prep-draft',{questionId:q1}));
  assert.equal(drafted.status,'success',drafted.message);
  prep=(await call(route+'/prep')).body;let a=prep.questions[0];
  assert.deepEqual(a.answer.paragraphs.map(p=>p.source),['ai_generated','ai_generated']);
  assert.equal(a.status,'draft');assert.equal(a.suggestion,null);
  assert(!a.evidence.some(e=>e.cite==='E99'),'cites the model invented are dropped');
  const draftInput=inputs.find(i=>i.system.includes('Pre-class answer drafting'));
  assert(!draftInput.user.includes('SECRET_SUBTITLE_LINE'),'classroom subtitles are not evidence for pre-class answers');

  // 3. With an answer, the model only suggests; changes are accepted or rejected one by one.
  const revised=await job(await call(route+'/prep-discuss',{questionId:q1,mode:'revise',message:'Sharpen the first paragraph and add a conclusion.'}));
  assert.equal(revised.status,'success',revised.message);
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  assert.equal(a.status,'discussing');
  assert.equal(a.answer.paragraphs[0].english.startsWith('Draft one'),true,'the answer itself is untouched');
  const [change1,change2]=a.suggestion.changes;
  assert.deepEqual([change1.kind,change2.kind],['replace','insert']);
  assert.equal((await call(route+'/prep-change',{questionId:q1,changeId:change1.id,action:'accept'})).status,200);
  assert.equal((await call(route+'/prep-change',{questionId:q1,changeId:change2.id,action:'reject'})).status,200);
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  assert.deepEqual(a.answer.paragraphs.map(p=>[p.english,p.source]),[['Revised one.','ai_revised'],['Draft two.','ai_generated']]);
  assert.equal(a.suggestion,null);assert.equal(a.status,'draft');
  assert(a.chat.some(m=>m.role==='user'&&m.text.includes('Sharpen')),'the discussion is kept with the question');

  // 4. Manual edits are marked manual; a stale save is refused.
  const rev=a.answer.rev,paras=a.answer.paragraphs;
  let saved=await call(route+'/prep-answer',{questionId:q1,rev,paragraphs:[paras[0],{...paras[1],english:'My own second paragraph.'}]});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const stale=await call(route+'/prep-answer',{questionId:q1,rev,paragraphs:paras});
  assert.equal(stale.status,409);assert(!JSON.stringify(stale.body).includes('My own'),'errors do not echo answer text');
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  assert.deepEqual(a.answer.paragraphs.map(p=>p.source),['ai_revised','manual']);
  assert.equal(a.answer.paragraphs[1].chineseStale,true,'changing only the English flags the Chinese as possibly out of date');

  // A suggestion for a paragraph the student changed afterwards: plain accept is refused.
  assert.equal((await job(await call(route+'/prep-discuss',{questionId:q1,mode:'concise'}))).status,'success');
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  const shorten=a.suggestion.changes.find(c=>c.paragraphId===a.answer.paragraphs[1].id);assert(shorten);
  saved=await call(route+'/prep-answer',{questionId:q1,rev:a.answer.rev,paragraphs:[a.answer.paragraphs[0],{...a.answer.paragraphs[1],english:'My own second paragraph, edited again.'}]});
  assert.equal(saved.status,200);
  assert.equal((await call(route+'/prep-change',{questionId:q1,changeId:shorten.id,action:'accept'})).status,409);
  assert.equal((await call(route+'/prep-change',{questionId:q1,changeId:shorten.id,action:'accept-edited',english:'My words, shorter.',chinese:'我的话，更短。'})).status,200);
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  assert.deepEqual(a.answer.paragraphs.map(p=>[p.english,p.source]),[['Revised one.','ai_revised'],['My words, shorter.','manual']]);

  // Comment-only modes reply in the discussion and never change the answer.
  const before=JSON.stringify(a.answer);
  assert.equal((await job(await call(route+'/prep-discuss',{questionId:q1,mode:'hints'}))).status,'success');
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  assert.equal(JSON.stringify(a.answer),before);assert.equal(a.suggestion,null);
  assert(a.chat.at(-1).role==='ai'&&a.chat.at(-1).text.includes('例子'));

  // 5. A draft still running when the student writes their own answer only becomes a suggestion.
  slow=Promise.withResolvers();
  const pending=await call(route+'/prep-draft',{questionId:q2});
  assert.equal(pending.status,202);
  for(let i=0;i<200&&!inputs.some(x=>x.system.includes('Pre-class answer drafting')&&x.user.includes('framing'));i++)await sleep(20);
  assert.equal((await call(route+'/prep-draft',{questionId:q2})).status,400,'one AI request per question at a time');
  prep=(await call(route+'/prep')).body;assert(prep.questions[1].running,'the question shows its running request');
  saved=await call(route+'/prep-answer',{questionId:q2,rev:0,paragraphs:[{english:'I wrote this myself.',chinese:'我自己写的。'}]});
  assert.equal(saved.status,200);
  slow.resolve();
  assert.equal((await job(pending)).status,'success');
  prep=(await call(route+'/prep')).body;let b2=prep.questions[1];
  assert.deepEqual(b2.answer.paragraphs.map(p=>[p.english,p.source]),[['I wrote this myself.','manual']]);
  assert(b2.suggestion?.changes.length,'the late draft waits as a suggestion');
  assert.equal(b2.status,'discussing');
  slow=null;

  // 6. Versions: going back to an earlier version is recorded as a new version.
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  const first=a.versions[0];assert.equal(first.why,'draft');
  assert.equal((await call(route+'/prep-restore',{questionId:q1,rev:first.rev})).status,200);
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  assert.deepEqual(a.answer.paragraphs.map(p=>p.english),first.paragraphs.map(p=>p.english));
  assert.equal(a.versions.at(-1).why,'restore');

  // 7. Final: counts in the week summary; editing returns it to draft; open suggestions block it.
  assert.equal((await call(route+'/prep-final',{questionId:q2,final:true})).status,400,'an open suggestion blocks final');
  assert.equal((await call(route+'/prep-final',{questionId:q1,final:true})).status,200);
  let project=(await call(route)).body;
  assert.deepEqual(project.prep,{total:3,unanswered:1,draft:0,discussing:1,final:1,bbChanged:false});
  prep=(await call(route+'/prep')).body;a=prep.questions[0];
  assert.equal((await call(route+'/prep-answer',{questionId:q1,rev:a.answer.rev,paragraphs:[...a.answer.paragraphs,{english:'One more.',chinese:'再一段。'}]})).status,200);
  project=(await call(route)).body;assert.equal(project.prep.final,0);assert.equal(project.prep.draft,1);

  // Manual questions: add one; split and merge keep answers with their question.
  const added=await call(route+'/prep-question',{action:'add',text:'My own extra question?'});
  assert.equal(added.status,200);
  prep=(await call(route+'/prep')).body;
  const manual=prep.questions.find(q=>q.text==='My own extra question?');assert.equal(manual.origin,'manual');

  // 8. The description changes: flagged; finding again keeps unchanged questions and their
  // answers, marks a question whose sentence is gone, and adds the new one.
  assert.equal((await call(route+'/bb',{text:BB.replace('Consider: how does framing differ from lying?\n','')+'\nNEW TASK: compare two adverts.'})).status,200);
  prep=(await call(route+'/prep')).body;assert.equal(prep.bbChanged,true);
  project=(await call(route)).body;assert.equal(project.prep.bbChanged,true);
  assert.equal((await job(await call(route+'/prep-find',{}))).status,'success');
  prep=(await call(route+'/prep')).body;
  const byText=Object.fromEntries(prep.questions.map(q=>[q.text,q]));
  assert.equal(byText[Q1].id,q1);assert.equal(byText[Q1].answer.paragraphs.length,3,'answers survive finding again');
  assert.equal(byText[Q2].inBb,false,'a question whose sentence is gone is marked, not deleted');
  assert.equal(byText[Q2].answer.paragraphs[0].english,'I wrote this myself.');
  assert(byText['NEW TASK: compare two adverts.']);assert.equal(byText['My own extra question?'].origin,'manual');
  assert.equal(prep.questions.filter(q=>q.text==='What did the lecturer mean?').length,1,'no duplicates');
  assert.equal(prep.bbChanged,false);

  // Export.
  const md=await fetch(base+route+'/prep-export');
  assert.equal(md.status,200);assert.match(md.headers.get('content-type'),/markdown/);
  const text=await md.text();assert(text.includes(Q1)&&text.includes('Draft two.')&&text.includes('One more.')&&text.includes('### 中文对照'));

  // 9. Deleting a question takes two steps.
  const plan=await call(route+'/prep-delete-plan?question='+q3);
  assert.equal(plan.status,200);assert.equal(plan.body.questionId,q3);
  assert.equal((await call(route+'/prep-delete',{questionId:q3})).status,400,'needs confirm');
  assert.equal((await call(route+'/prep-delete',{questionId:q3,confirm:true})).status,200);
  prep=(await call(route+'/prep')).body;assert(!prep.questions.some(q=>q.id===q3));

  // Stored per week in Prep/questions.json.
  const stored=JSON.parse(await readFile(path.join(data,'classes',week.id,'Prep','questions.json'),'utf8'));
  assert.equal(stored.questions.length,prep.questions.length);

  // 10. Nothing of the description or the answers is written to the server log.
  for(const secret of ['find an example of a fallacy','Revised one','I wrote this myself','My own second'])assert(!log.includes(secret),'log leaks: '+secret);
 }finally{child.kill();mock.close();await rm(data,{recursive:true,force:true}).catch(()=>{});}
});
