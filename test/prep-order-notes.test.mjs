// Pre-class questions follow the course description's order and keep the teacher's remarks
// around them (user request 2026-12-06, docs/tasks/010-prep-groups.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,mergeFound,checkFoundGroups,editQuestions,prepSections,prepMarkdown,prepView} from '../lib/prep-questions.mjs';

const BB=`Week 6.
Warm-up: What is a nation?
Think about Anderson's phrase while you read.
Read Anderson's Imagined Communities, chapter 2, and answer:
1. Why does print matter?
Hint: look at the section on newspapers.
2. What is "homogeneous, empty time"?
We will discuss these in seminar.
Finally: bring one example of a national symbol.`;
const raw={groups:[{premise:"Read Anderson's Imagined Communities, chapter 2, and answer:",quote:"Read Anderson's Imagined Communities, chapter 2, and answer:",notes:['We will discuss these in seminar.','An invented remark.'],
  questions:[{number:'1',text:'Why does print matter?',quote:'1. Why does print matter?',notes:['Hint: look at the section on newspapers.']},{number:'2',text:'What is "homogeneous, empty time"?',quote:'2. What is "homogeneous, empty time"?'}]}],
 questions:[{text:'Bring one example of a national symbol.',quote:'Finally: bring one example of a national symbol.'},{text:'What is a nation?',quote:'Warm-up: What is a nation?',notes:["Think about Anderson's phrase while you read."]}]};

test('notes are kept only when they are really in the description',()=>{
 const found=checkFoundGroups(raw,BB);
 assert.deepEqual(found.groups[0].notes,['We will discuss these in seminar.']);
 assert.deepEqual(found.groups[0].questions[0].notes,['Hint: look at the section on newspapers.']);
 assert.deepEqual(found.questions[1].notes,["Think about Anderson's phrase while you read."]);
});

test('groups and loose questions follow the order of the description',()=>{
 const state=emptyState();mergeFound(state,checkFoundGroups(raw,BB),BB);
 const sections=prepSections(state,BB);
 assert.deepEqual(sections.map(s=>s.g?'group':s.qs.map(q=>q.text).join('|')),['Warm-up: What is a nation?','group','Finally: bring one example of a national symbol.']);
 assert.deepEqual(state.questions.map(q=>q.text.slice(0,12)),['Warm-up: Wha','Why does pri','What is "hom','Finally: bri'],'stored order follows the description too');
 const view=prepView(state,BB);
 assert(view.groups[0].position>view.questions[0].position);
 // A question added by hand stays after the one it was added after.
 editQuestions(state,{action:'add',text:'My own question.',after:state.questions[0].id});
 assert.deepEqual(prepSections(state,BB).map(s=>s.g?'group':s.qs.map(q=>q.text).join('|')),['Warm-up: What is a nation?|My own question.','group','Finally: bring one example of a national symbol.']);
});

test('the export shows the notes with the premise and the question',()=>{
 const state=emptyState();mergeFound(state,checkFoundGroups(raw,BB),BB);
 const md=prepMarkdown('W6',state,{},BB);
 const at=s=>{const i=md.indexOf(s);assert(i>=0,'export has '+s);return i;};
 assert(at('What is a nation?')<at("Read Anderson's")&&at("Read Anderson's")<at('We will discuss these in seminar.')&&at('Hint: look at the section')<at('homogeneous')&&at('homogeneous')<at('national symbol'));
 assert(!md.includes('An invented remark.'));
});

test('finding again updates both the remarks and an unmatched reading of a known group',()=>{
 const state=emptyState();
 const first=structuredClone(raw);first.groups[0].notes=[];first.groups[0].readings=[{text:'Imagined Communities',ref:null}];
 mergeFound(state,checkFoundGroups(first,BB,[{ref:'R1',sourceId:'anderson',name:'Anderson.pdf'}]),BB);
 const again=structuredClone(raw);again.groups[0].readings=[{text:'Imagined Communities',ref:'R1'}];
 mergeFound(state,checkFoundGroups(again,BB,[{ref:'R1',sourceId:'anderson',name:'Anderson.pdf'}]),BB);
 assert.deepEqual(state.groups[0].notes,['We will discuss these in seminar.']);
 assert.deepEqual(state.groups[0].readings.map(r=>r.sourceId),['anderson']);
});

test('the question and premise are always the original sentences, never a rewording',()=>{
 assert.equal(checkFoundGroups({questions:[{number:'1',text:'Reworded by the model?',quote:'1. Why does print matter?'}]},BB).questions[0].text,'Why does print matter?');
 assert.equal(checkFoundGroups({groups:[{premise:'Reworded premise',quote:"Read Anderson's Imagined Communities, chapter 2, and answer:",questions:[]}]},BB).groups[0].premise,"Read Anderson's Imagined Communities, chapter 2, and answer:");
 const found=checkFoundGroups({groups:[{quote:"Read Anderson's Imagined Communities, chapter 2, and answer:",questions:[{number:'1',quote:'1. Why does print matter?'}]}],questions:[{number:'',quote:'Warm-up: What is a nation?'}]},BB);
 assert.equal(found.groups[0].premise,"Read Anderson's Imagined Communities, chapter 2, and answer:");
 assert.equal(found.groups[0].questions[0].text,'Why does print matter?');
 assert.equal(found.groups[0].questions[0].found,true);
 assert.equal(found.questions[0].text,'Warm-up: What is a nation?');
});

test('finding again replaces an earlier reworded question with the original sentence, but keeps the student own wording',()=>{
 const state=emptyState();
 mergeFound(state,{groups:[],questions:[{text:'Reworded nation?',quote:'Warm-up: What is a nation?',found:true,notes:[]},{text:'Reworded symbol',quote:'Finally: bring one example of a national symbol.',found:true,notes:[]}]},BB);
 editQuestions(state,{action:'edit',questionId:state.questions[1].id,text:'My wording.'});
 mergeFound(state,checkFoundGroups(raw,BB),BB);
 assert.equal(state.questions.find(q=>q.quote==='Warm-up: What is a nation?').text,'Warm-up: What is a nation?');
 assert.equal(state.questions.find(q=>q.quote.startsWith('Finally')).text,'My wording.');
});
