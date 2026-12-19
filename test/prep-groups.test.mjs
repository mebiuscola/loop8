// Pre-class questions grouped under their premise (docs/tasks/010-prep-groups.md).
// Fixed acceptance test: the implementation may not change it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {checkFoundGroups,mergeFound,emptyState,readPrep,prepFile,editQuestions,editGroups,applyDraft,prepView,prepMarkdown} from '../lib/prep-questions.mjs';
import {prepService,gatherEvidence} from '../lib/prep-work.mjs';
import {migrateModelSettings} from '../lib/model-routing.mjs';
import {contentHash} from '../lib/materials.mjs';

const PREMISE="Read Said's \"Orientalism\" introduction and answer the following questions:";
const BB=`Week 5 · Orientalism.
${PREMISE}
1. What does Said mean by "imaginative geography"?
2. How does Said connect knowledge and power?
Also think about this: is translation ever neutral?
Bring your notes to class.`;
const Q1='What does Said mean by "imaginative geography"?',Q2='How does Said connect knowledge and power?',Q3='Also think about this: is translation ever neutral?';
const REFS=[{ref:'R1',sourceId:'said',name:'Said Orientalism Introduction.pdf'},{ref:'R2',sourceId:'other',name:'Venuti Translation.pdf'}];
const FOUND={groups:[{premise:PREMISE,quote:PREMISE,readings:[{text:"Said's \"Orientalism\" introduction",ref:'R1'},{text:'Some unknown book',ref:'R9'}],questions:[{number:'1',text:Q1,quote:'1. '+Q1},{number:'2',text:Q2,quote:'2. '+Q2},{number:'3',text:'An invented question?',quote:'3. An invented question?'}]}],questions:[{text:Q3,quote:Q3}]};

test('found groups: premise checked word for word, named readings matched to this week, numbers kept, loose questions apart',()=>{
 const found=checkFoundGroups(FOUND,BB,REFS);
 assert.equal(found.groups.length,1);
 const g=found.groups[0];
 assert.equal(g.premise,PREMISE);assert.equal(g.found,true);
 assert.deepEqual(g.readings.map(r=>r.sourceId),['said',null],'an unknown reference id is not matched to a file');
 assert.deepEqual(g.questions.map(q=>[q.number,q.found]),[['1',true],['2',true],['3',false]]);
 assert.deepEqual(found.questions.map(q=>[q.text,q.found]),[[Q3,true]]);
 // The older flat reply still reads as loose questions.
 const flat=checkFoundGroups({questions:[{text:Q1,quote:Q1}]},BB,REFS);
 assert.deepEqual([flat.groups.length,flat.questions.length],[0,1]);
 // An invented premise is kept but flagged.
 assert.equal(checkFoundGroups({groups:[{premise:'Read everything.',quote:'Read everything.',questions:[{text:Q1,quote:Q1}]}]},BB,REFS).groups[0].found,false);
});

test('merging found groups: no duplicate groups or questions on a second find, answers stay',()=>{
 const state=emptyState();
 mergeFound(state,checkFoundGroups(FOUND,BB,REFS),BB);
 assert.equal(state.schema,2);
 assert.equal(state.groups.length,1);
 const g=state.groups[0];
 const inGroup=state.questions.filter(q=>q.groupId===g.id);
 assert.deepEqual(inGroup.map(q=>q.number),['1','2','3']);
 assert.deepEqual(state.questions.filter(q=>!q.groupId).map(q=>q.text),[Q3]);
 applyDraft(inGroup[0],{paragraphs:[{english:'Kept answer.',chinese:'保留。'}],evidence:[],uncertainty:''});
 mergeFound(state,checkFoundGroups(FOUND,BB,REFS),BB);
 assert.equal(state.groups.length,1,'the same premise is not added twice');
 assert.equal(state.questions.length,4,'the same questions are not added twice');
 assert.equal(state.questions.find(q=>q.number==='1').answer.paragraphs[0].english,'Kept answer.');
 const view=prepView(state,BB);
 assert.equal(view.groups[0].premise,PREMISE);
 assert.deepEqual(view.groups[0].summary&&[view.groups[0].summary.total,view.groups[0].summary.draft],[3,1]);
});

test('old pre-class data (schema 1) is cleared, not migrated',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-old-'));
 try{
  await mkdir(path.dirname(prepFile(dir)),{recursive:true});
  await writeFile(prepFile(dir),JSON.stringify({schema:1,bbHash:'x',found:'2026-12-01T00:00:00.000Z',questions:[{id:'q_old',text:'Old',answer:{rev:1,paragraphs:[]}}]}));
  const state=await readPrep(dir);
  assert.deepEqual([state.schema,state.questions.length,state.groups.length,state.found],[2,0,0,null]);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('moving questions between groups and deleting a group keeps every question and answer',()=>{
 const state=emptyState();mergeFound(state,checkFoundGroups(FOUND,BB,REFS),BB);
 const g=state.groups[0],q1=state.questions.find(q=>q.number==='1'),loose=state.questions.find(q=>!q.groupId);
 applyDraft(q1,{paragraphs:[{english:'Answer one.',chinese:'答一。'}],evidence:[],uncertainty:''});
 editQuestions(state,{action:'group',questionId:loose.id,groupId:g.id});
 assert.equal(loose.groupId,g.id);
 const added=editGroups(state,{action:'add',premise:'Watch the film before class.'});
 editGroups(state,{action:'readings',groupId:added.id,readings:[{text:'Venuti',sourceId:'other'}]});
 assert.deepEqual(added.readings,[{text:'Venuti',sourceId:'other'}]);
 editGroups(state,{action:'edit',groupId:added.id,premise:'Watch the film and read Venuti.'});
 assert.equal(added.premise,'Watch the film and read Venuti.');assert.equal(added.origin,'manual');
 editGroups(state,{action:'delete',groupId:g.id});
 assert.equal(state.groups.length,1);
 assert.equal(state.questions.length,4,'deleting a group never deletes its questions');
 assert(state.questions.every(q=>!q.groupId),'its questions become loose questions');
 assert.equal(state.questions.find(q=>q.id===q1.id).answer.paragraphs[0].english,'Answer one.');
});

test('export is grouped: the premise and its reading come before the questions',()=>{
 const state=emptyState();mergeFound(state,checkFoundGroups(FOUND,BB,REFS),BB);
 const md=prepMarkdown('W5',state);
 const at=s=>{const i=md.indexOf(s);assert(i>=0,'export has '+s);return i;};
 assert(at(PREMISE)<at(Q1));assert(at(Q1)<at(Q2));
 assert(at('其他问题')>at(Q2));assert(at(Q3)>at('其他问题'));
});

test('drafting sends the premise, the whole part as one question and passages from the named reading first',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-group-'));
 try{
  await mkdir(path.join(dir,'Source'));
  const p={id:'Week_Groups',name:'W5',bbText:BB,files:[],sessions:[]};
  // The named reading says less about the question's words than the other one, but comes first.
  const docs={said:['Said describes how the Orient is produced by Western scholarship.','The imaginative geography of us and them shapes what can be known.'],other:['Imaginative geography imaginative geography imaginative geography in translation studies.','Geography and imagination in Venuti.']};
  for(const [id,name] of [['said','Said Orientalism Introduction.pdf'],['other','Venuti Translation.pdf']]){
   const bytes=Buffer.from('original-'+id);await writeFile(path.join(dir,'Source',name),bytes);await mkdir(path.join(dir,'Parsed',id),{recursive:true});
   p.files.push({id,name,stored:name,role:'reading',sha256:contentHash(bytes),parsed:id+'/blocks.json'});
   await writeFile(path.join(dir,'Parsed',id,'blocks.json'),JSON.stringify({schema:'classroom.blocks.v1',source:{id,name,role:'reading'},blocks:docs[id].map((text,i)=>({id:id+':'+i,type:'text',pageIndex:i,text}))}));
  }
  const focused=await gatherEvidence(p,dir,Q1,40000,['said']);
  assert.equal(focused[0].sourceId,'said','the named reading comes first');
  assert(focused.some(e=>e.sourceId==='other'),'other sources can still follow');

  const inputs=[];
  const service=prepService({
   complete:async(_s,system,user)=>{const input=JSON.parse(user);inputs.push({system,input});
    if(system.includes('Pre-class question finding'))return JSON.stringify(FOUND);
    return JSON.stringify({paragraphs:[{english:'Said means a map of us and them.',chinese:'萨义德指的是"我们与他们"的地图。'}],evidence:[{cite:'E1',use:'定义'}],uncertainty:'暂无'});},
   skill:async name=>({prep_questions:'# Pre-class question finding',prep_answer:'# Pre-class answer drafting',prep_revise:'# Pre-class answer discussion'})[name],
   config:async()=>migrateModelSettings({baseUrl:'http://mock/v1',apiKey:'k',model:'m',contextChars:60000}),
   getClass:async()=>p,saveSummary:async()=>{},interaction:()=>({}),startAcp:()=>{throw Error('no acp');},acpJobs:{},
   jobs:{api:{start(body){const promise=body({});return {id:'j'+inputs.length,promise};}},chatgpt:null}
  });
  const run=async started=>{await started.promise;};
  const find=await service.find(p,dir);
  await (find.promise||new Promise(r=>setTimeout(r,50)));
  for(let i=0;i<50&&!(await service.store.read(dir)).groups.length;i++)await new Promise(r=>setTimeout(r,20));
  const findInput=inputs.find(i=>i.system.includes('finding')).input;
  assert.deepEqual(findInput.readings.map(r=>[r.ref,r.name]),[['R1','Said Orientalism Introduction.pdf'],['R2','Venuti Translation.pdf']],'the model is told which readings this week has');
  let state=await service.store.read(dir);
  // The group's three questions come back as one block (docs/tasks/040-prep-parts.md).
  const g=state.groups[0],q1=state.questions.find(q=>q.groupId===g.id);
  assert.equal(state.questions.filter(q=>q.groupId===g.id).length,1,'one block per part');
  assert.deepEqual(q1.text.split('\n'),['1. '+Q1,'2. '+Q2,'3. An invented question?']);
  assert.equal(q1.number,'');
  assert.deepEqual(g.readings.filter(r=>r.sourceId).map(r=>r.sourceId),['said']);
  await service.draft(p,dir,q1.id);
  for(let i=0;i<50&&!inputs.some(x=>x.system.includes('drafting'));i++)await new Promise(r=>setTimeout(r,20));
  for(let i=0;i<50&&!(await service.store.read(dir)).questions.find(q=>q.id===q1.id).answer.paragraphs.length;i++)await new Promise(r=>setTimeout(r,20));
  const draft=inputs.find(i=>i.system.includes('drafting')).input;
  assert.equal(draft.premise.text,PREMISE);
  assert.deepEqual(draft.premise.readings,['Said Orientalism Introduction.pdf']);
  assert.equal(draft.question,q1.text,'the whole part is drafted as one answer');
  assert.deepEqual(draft.siblings,[]);
  assert.equal(draft.passages[0].source,'Said Orientalism Introduction.pdf','evidence starts with the named reading');
  state=await service.store.read(dir);
  assert.equal(state.questions.find(q=>q.id===q1.id).answer.paragraphs[0].source,'ai_generated');
  void run;
 }finally{await rm(dir,{recursive:true,force:true});}
});
