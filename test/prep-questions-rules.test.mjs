// Rules for pre-class questions found in review (docs/tasks/008-prep-questions.md, 审查意见).
import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,mergeFound,checkFound,editQuestions,applyDraft,setFinal,setSuggestion,questionStatus,saveAnswer,decideChange,prepSummary} from '../lib/prep-questions.mjs';

const BB='Discuss framing. Explain lying.';

test('an invented question is "not found", not "gone from the description"; a gone question keeps its answer',()=>{
 const state=emptyState();
 mergeFound(state,checkFound({questions:[{text:'Discuss framing.',quote:'Discuss framing.'},{text:'Invented?',quote:'Invented?'}]},BB),BB);
 const [real,invented]=state.questions;
 assert.deepEqual([real.found,real.inBb,invented.found,invented.inBb],[true,true,false,true]);
 applyDraft(real,{paragraphs:[{english:'A.',chinese:'甲。'}],evidence:[],uncertainty:''});
 const changed='Explain lying.';
 mergeFound(state,checkFound({questions:[]},changed),changed);
 assert.deepEqual([real.found,real.inBb,invented.found,invented.inBb],[true,false,false,true]);
 assert.equal(real.answer.paragraphs.length,1);
 assert.equal(prepSummary(state,changed).bbChanged,false);
 assert.equal(prepSummary(state,BB).bbChanged,true);
});

test('a suggestion on a final answer reopens it for discussion; final needs no open suggestions',()=>{
 const state=emptyState();const q=editQuestions(state,{action:'add',text:'Q?'});
 assert.throws(()=>setFinal(q,true),/还没有答案/);
 applyDraft(q,{paragraphs:[{english:'One.',chinese:'一。'}],evidence:[],uncertainty:''});
 setFinal(q,true);assert.equal(questionStatus(q),'final');
 assert.equal(setSuggestion(q,{paragraphs:[{english:'Shorter.',chinese:'短。'}],mode:'concise'}),1);
 assert.equal(q.final,false);assert.equal(questionStatus(q),'discussing');
 assert.throws(()=>setFinal(q,true),/没处理的 AI 建议/);
 decideChange(q,q.suggestion.changes[0].id,'reject');
 assert.equal(q.suggestion,null);setFinal(q,true);assert.equal(questionStatus(q),'final');
 assert(saveAnswer(q,q.answer.rev,[{id:q.answer.paragraphs[0].id,english:'Mine.',chinese:'我的。'}]));
 assert.equal(questionStatus(q),'draft');
});

test('merging two answered questions is refused so no answer is lost without the delete plan',()=>{
 const state=emptyState();
 const a=editQuestions(state,{action:'add',text:'A?'}),b=editQuestions(state,{action:'add',text:'B?'});
 applyDraft(a,{paragraphs:[{english:'A.',chinese:'甲。'}],evidence:[],uncertainty:''});
 applyDraft(b,{paragraphs:[{english:'B.',chinese:'乙。'}],evidence:[],uncertainty:''});
 assert.throws(()=>editQuestions(state,{action:'merge',questionId:a.id,otherId:b.id}),/都有答案/);
 const c=editQuestions(state,{action:'add',text:'C?'});
 const merged=editQuestions(state,{action:'merge',questionId:c.id,otherId:b.id});
 assert.equal(merged.answer.paragraphs[0].english,'B.','the only answer moves to the merged question');
 assert.equal(state.questions.length,2);
});

test('inserted paragraphs keep their order and replace keeps the paragraph id',()=>{
 const state=emptyState();const q=editQuestions(state,{action:'add',text:'Q?'});
 applyDraft(q,{paragraphs:[{english:'One.',chinese:'一。'}],evidence:[],uncertainty:''});
 setSuggestion(q,{paragraphs:[{english:'One.',chinese:'一。'},{english:'Two.',chinese:'二。'},{english:'Three.',chinese:'三。'}],mode:'revise'});
 for(const c of [...q.suggestion.changes])decideChange(q,c.id,'accept');
 assert.deepEqual(q.answer.paragraphs.map(p=>[p.english,p.source]),[['One.','ai_generated'],['Two.','ai_revised'],['Three.','ai_revised']]);
 const id=q.answer.paragraphs[1].id;
 setSuggestion(q,{paragraphs:[{english:'One.',chinese:'一。'},{english:'Two, better.',chinese:'二。'},{english:'Three.',chinese:'三。'}],mode:'revise'});
 decideChange(q,q.suggestion.changes[0].id,'accept');
 assert.equal(q.answer.paragraphs[1].id,id);assert.equal(q.answer.paragraphs[1].english,'Two, better.');
 assert(q.versions.length>=3);
});

test('saving a description adds no prep summary before finding; a week deleted during a draft stays deleted',async()=>{
 const {default:http}=await import('node:http'),{spawn}=await import('node:child_process'),{mkdtemp,writeFile,rm,access}=await import('node:fs/promises'),path=await import('node:path'),os=await import('node:os'),{listenSafe}=await import('../lib/ports.mjs');
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-rules-'));let release,seen=false;const gate=new Promise(r=>release=r);
 const mock=http.createServer(async(req,res)=>{for await(const _ of req);seen=true;await gate;res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({paragraphs:[{english:'Late.',chinese:'迟。'}],evidence:[],uncertainty:''})}}]}));});
 await listenSafe(mock);
 await writeFile(path.join(data,'settings.json'),JSON.stringify({baseUrl:'http://127.0.0.1:'+mock.address().port,apiKey:'k',model:'m',contextChars:60000}));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:data,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<300&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const call=async(url,body)=>{const r=await fetch(base+url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  const week=(await call('/api/projects',{name:'W1'})).body,route='/api/projects/'+week.id;
  assert.equal((await call(route+'/bb',{text:'Discuss framing.'})).body.prep,undefined,'no summary before the week looked for questions');
  const q=(await call(route+'/prep-question',{action:'add',text:'Discuss framing?'})).body.result;
  assert.equal((await call(route)).body.prep.unanswered,1);
  const [first,second]=await Promise.all([call(route+'/prep-draft',{questionId:q}),call(route+'/prep-draft',{questionId:q})]);
  assert.deepEqual([first.status,second.status].sort(),[202,400],'a double click starts one request');
  for(let i=0;i<200&&!seen;i++)await sleep(20);
  assert.equal((await call(route+'/week-delete',{confirm:true})).status,200);
  release();await sleep(400);
  await assert.rejects(access(path.join(data,'classes',week.id)),'the deleted week is not recreated');
  assert(!(await call('/api/projects')).body.some(p=>p.id===week.id));
 }finally{release();child.kill();mock.close();await rm(data,{recursive:true,force:true}).catch(()=>{});}
});
