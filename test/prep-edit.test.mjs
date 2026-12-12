// The student edits the question list by hand (docs/tasks/026-prep-edit.md): questions, numbers,
// premises and the teacher's remarks; their order; and finding again never undoes those edits.
// Fixed acceptance test: the implementation may not change it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,mergeFound,checkFoundGroups,editQuestions,editGroups,deleteQuestion,orderSections,prepSections,prepView} from '../lib/prep-questions.mjs';

const PREMISE="Read Anderson's Imagined Communities, chapter 2, and answer:";
const BB=`Week 6.
Warm-up: What is a nation?
Think about Anderson's phrase while you read.
${PREMISE}
1. Why does print matter?
Hint: look at the section on newspapers.
2. What is "homogeneous, empty time"?
We will discuss these in seminar.
Finally: bring one example of a national symbol.`;
const RAW={groups:[{premise:PREMISE,quote:PREMISE,notes:['We will discuss these in seminar.'],
  questions:[{number:'1',text:'Why does print matter?',quote:'1. Why does print matter?',notes:['Hint: look at the section on newspapers.']},{number:'2',text:'What is "homogeneous, empty time"?',quote:'2. What is "homogeneous, empty time"?'}]}],
 questions:[{text:'What is a nation?',quote:'Warm-up: What is a nation?',notes:["Think about Anderson's phrase while you read."]},{text:'Bring one example of a national symbol.',quote:'Finally: bring one example of a national symbol.'}]};
const fresh=()=>{const s=emptyState();mergeFound(s,checkFoundGroups(RAW,BB),BB);return s;};
const byText=(s,t)=>s.questions.find(q=>q.text.includes(t));
const layout=s=>prepSections(s,BB).map(x=>x.g?'G['+x.qs.map(q=>q.text.slice(0,8)).join(',')+']':x.qs.map(q=>q.text.slice(0,8)).join(','));

test('edited text, number and remarks survive finding again; the original sentence is kept for comparison',()=>{
 const s=fresh(),q=byText(s,'print'),g=s.groups[0];
 editQuestions(s,{action:'edit',questionId:q.id,text:'Why print?',number:'1a',notes:['My own hint.']});
 editGroups(s,{action:'edit',groupId:g.id,premise:'Read chapter 2.',notes:[]});
 mergeFound(s,checkFoundGroups(RAW,BB),BB);
 assert.equal(q.text,'Why print?');assert.equal(q.number,'1a');assert.deepEqual(q.notes,['My own hint.']);
 assert.equal(g.premise,'Read chapter 2.');assert.deepEqual(g.notes,[]);
 const v=prepView(s,BB),vq=v.questions.find(x=>x.id===q.id),vg=v.groups[0];
 assert.equal(vq.textEdited,true);assert.equal(vq.originalText,'Why does print matter?');
 assert.equal(vg.premiseEdited,true);assert.equal(vg.originalPremise,PREMISE);
 assert.equal(vg.origin,'extracted','an edited premise still knows where it came from');
 // Writing the original back counts as not edited, and finding again may refresh it.
 editQuestions(s,{action:'edit',questionId:q.id,text:'Why does print matter?'});
 assert.equal(q.textEdited,false);
});

test('a question or group deleted by hand does not come back when finding again',()=>{
 const s=fresh();
 deleteQuestion(s,byText(s,'symbol').id);
 editGroups(s,{action:'delete',groupId:s.groups[0].id});
 const r=mergeFound(s,checkFoundGroups(RAW,BB),BB);
 assert.equal(byText(s,'symbol'),undefined);
 assert.equal(s.groups.length,0);
 assert.equal(r.added,0);
 assert.equal(byText(s,'print').groupId,null,'its questions stay loose');
 // A question added by hand with the same words is the student's own and is kept.
 editQuestions(s,{action:'add',text:'Bring one example of a national symbol.'});
 mergeFound(s,checkFoundGroups(RAW,BB),BB);
 assert.equal(s.questions.filter(q=>q.text.includes('symbol')).length,1);
});

test('a hand-made order is kept, also after finding again; new questions are placed by the description',()=>{
 const s=fresh(),g=s.groups[0];
 assert.deepEqual(layout(s),['Warm-up:','G[Why does,What is ]','Finally:']);
 const [nation,print,time,symbol]=['nation','print','empty','symbol'].map(t=>byText(s,t).id);
 orderSections(s,[{groupId:null,questions:[symbol]},{groupId:g.id,questions:[time,print]},{groupId:null,questions:[nation]}]);
 assert.deepEqual(layout(s),['Finally:','G[What is ,Why does]','Warm-up:']);
 const v=prepView(s,BB);
 assert.equal(v.manualOrder,true);
 assert.deepEqual(v.order,[{groupId:null,questions:[symbol]},{groupId:g.id,questions:[time,print]},{groupId:null,questions:[nation]}]);
 // Finding again keeps the order: a new question joins the end of its group, a new loose one
 // follows the item it follows in the description.
 const BB2=BB.replace('2. What is','3. Who reads newspapers?\n2. What is')+'\nExtra: name a festival.';
 const raw2=structuredClone(RAW);raw2.groups[0].questions.push({number:'3',text:'Who reads newspapers?',quote:'3. Who reads newspapers?'});raw2.questions.push({text:'Name a festival.',quote:'Extra: name a festival.'});
 mergeFound(s,checkFoundGroups(raw2,BB2),BB2);
 assert.deepEqual(prepSections(s,BB2).map(x=>x.g?'G['+x.qs.map(q=>q.text.slice(0,8)).join(',')+']':x.qs.map(q=>q.text.slice(0,8)).join(',')),['Finally:,Extra: n','G[What is ,Why does,Who read]','Warm-up:']);
 // An empty group keeps its place.
 const empty=editGroups(s,{action:'add',premise:'Watch the film.'});
 const now=prepView(s,BB2).order;
 orderSections(s,[{groupId:empty.id,questions:[]},...now.filter(x=>x.groupId!==empty.id)]);
 assert.equal(prepSections(s,BB2)[0].g.id,empty.id);
});

test('an order must list every question and group exactly once, and moving between groups counts as moved by hand',()=>{
 const s=fresh(),g=s.groups[0];
 const [nation,print,time,symbol]=['nation','print','empty','symbol'].map(t=>byText(s,t).id);
 assert.throws(()=>orderSections(s,[{groupId:g.id,questions:[print,time]}]),/题/);
 assert.throws(()=>orderSections(s,[{groupId:null,questions:[nation,nation,print,time,symbol]},{groupId:g.id,questions:[]}]),/题/);
 orderSections(s,[{groupId:null,questions:[nation,print]},{groupId:g.id,questions:[time]},{groupId:null,questions:[symbol]}]);
 assert.equal(byText(s,'print').groupId,null);
 mergeFound(s,checkFoundGroups(RAW,BB),BB);
 assert.equal(byText(s,'print').groupId,null,'finding again does not pull it back under the premise');
});

test('old data without these fields still reads and sorts by the description',()=>{
 const s=fresh();
 for(const q of s.questions){delete q.textEdited;delete q.originalText;delete q.notesEdited;}
 delete s.order;delete s.dismissed;
 const v=prepView(s,BB);
 assert.equal(v.manualOrder,false);
 assert.equal(v.order.length,3);
 mergeFound(s,checkFoundGroups(RAW,BB),BB);
 assert.deepEqual(layout(s),['Warm-up:','G[Why does,What is ]','Finally:']);
});
