// 课前问题 by part (docs/tasks/040-prep-parts.md): the questions of one part (a lecture's, a
// seminar's) are one block, answered as a whole; older weeks found one by one join up on the next find.
import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,mergeFound,checkFoundGroups,combineParts,editQuestions,prepView,prepMarkdown,applyDraft} from '../lib/prep-questions.mjs';

const BB=`Week 7.
Lecture questions:
1. What is world literature?
2. Who decides what circulates?
3. How does translation change a text?
4. What is lost in distant reading?
Seminar questions:
1. Compare Damrosch and Moretti.
2. Pick a novel that travels well.
3. Why do some books stay local?
4. What would you add to the canon?
Bring the reader to class.`;
const L=['What is world literature?','Who decides what circulates?','How does translation change a text?','What is lost in distant reading?'];
const S=['Compare Damrosch and Moretti.','Pick a novel that travels well.','Why do some books stay local?','What would you add to the canon?'];
const part=(heading,qs)=>({premise:heading,quote:heading,readings:[],questions:qs.map((t,i)=>({number:String(i+1),text:t,quote:(i+1)+'. '+t}))});
const RAW={groups:[part('Lecture questions:',L),part('Seminar questions:',S)],questions:[]};

test('eight questions in two parts come back as two blocks, each keeping its original sentences and numbers',()=>{
 const found=combineParts(checkFoundGroups(RAW,BB));
 assert.equal(found.groups.length,2);
 const [lecture,seminar]=found.groups.map(g=>g.questions);
 assert.equal(lecture.length,1);assert.equal(seminar.length,1);
 assert.deepEqual(lecture[0].text.split('\n'),L.map((t,i)=>(i+1)+'. '+t));
 assert.equal(lecture[0].number,'');assert.equal(lecture[0].parts,4);
 assert.equal(lecture[0].found,true,'every original sentence is checked against the description');
 const s=emptyState();mergeFound(s,found,BB);
 assert.equal(s.questions.length,2);
 const v=prepView(s,BB);
 assert.deepEqual(v.order.map(o=>o.questions.length),[1,1]);
 assert(v.questions.every(q=>q.found&&q.position!==null),'a joined quote is found and placed in the description');
 // Finding again adds nothing.
 const again=mergeFound(s,combineParts(checkFoundGroups(RAW,BB)),BB);
 assert.equal(again.added,0);assert.equal(s.questions.length,2);
 // An invented question makes the whole block "not found", never silently trusted.
 const invented=combineParts(checkFoundGroups({groups:[part('Lecture questions:',[...L,'An invented question?'])],questions:[]},BB));
 assert.equal(invented.groups[0].questions[0].found,false);
});

test('a single question stays as it is, and loose questions stay one by one',()=>{
 const found=combineParts(checkFoundGroups({groups:[part('Lecture questions:',[L[0]])],questions:[{text:'Bring the reader to class.',quote:'Bring the reader to class.'}]},BB));
 assert.equal(found.groups[0].questions[0].text,L[0]);assert.equal(found.groups[0].questions[0].number,'1');
 assert.equal(found.questions.length,1);
});

test('an older week found one by one: the next find joins each part, keeping the answer that exists',()=>{
 const s=emptyState();mergeFound(s,checkFoundGroups(RAW,BB),BB);
 assert.equal(s.questions.length,8);
 const answered=s.questions.find(q=>q.text===L[1]);
 applyDraft(answered,{paragraphs:[{english:'An answer.',chinese:'一个答案。'}],evidence:[],uncertainty:''});
 const edited=s.questions.find(q=>q.text===S[2]);
 editQuestions(s,{action:'edit',questionId:edited.id,text:'My own wording?'});
 mergeFound(s,combineParts(checkFoundGroups(RAW,BB)),BB);
 // Lecture: one block carried by the answered question. Seminar: the reworded question stays apart.
 const lecture=s.questions.filter(q=>q.groupId===s.groups[0].id);
 assert.equal(lecture.length,1);assert.equal(lecture[0].id,answered.id);
 assert.equal(lecture[0].answer.paragraphs[0].english,'An answer.');
 assert.deepEqual(lecture[0].text.split('\n'),L.map((t,i)=>(i+1)+'. '+t));
 const seminar=s.questions.filter(q=>q.groupId===s.groups[1].id);
 assert.equal(seminar.length,2);assert(seminar.some(q=>q.id===edited.id&&q.text==='My own wording?'));
 assert(seminar.some(q=>q.text.split('\n').length===4));
 // Stable afterwards.
 const n=s.questions.length;mergeFound(s,combineParts(checkFoundGroups(RAW,BB)),BB);assert.equal(s.questions.length,n);
});

test('merging by hand keeps the numbers on their own lines, and the next find recognises the block',()=>{
 const s=emptyState();mergeFound(s,checkFoundGroups(RAW,BB),BB);
 const lecture=s.questions.filter(q=>q.groupId===s.groups[0].id);
 let q=lecture[0];
 for(const other of lecture.slice(1))q=editQuestions(s,{action:'merge',questionId:q.id,otherId:other.id});
 assert.deepEqual(q.text.split('\n'),L.map((t,i)=>(i+1)+'. '+t));assert.equal(q.number,'');
 const v=prepView(s,BB).questions.find(x=>x.id===q.id);
 assert.equal(v.found,true);assert.notEqual(v.position,null);
 const r=mergeFound(s,combineParts(checkFoundGroups(RAW,BB)),BB);
 assert.equal(s.questions.filter(x=>x.groupId===s.groups[0].id).length,1,'no duplicate block');
 assert.equal(s.questions.filter(x=>x.groupId===s.groups[1].id).length,1,'the seminar questions join up too');
 assert.equal(r.added,0);assert.equal(s.questions.length,2);
});

test('the export shows a block line by line and has no unanswered reminders',()=>{
 const s=emptyState();mergeFound(s,combineParts(checkFoundGroups(RAW,BB)),BB);
 const md=prepMarkdown('W7',s,{},BB);
 for(const t of [...L,...S])assert(md.includes(t));
 assert.doesNotMatch(md,/未作答|还没有答案/);
});
