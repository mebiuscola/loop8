// Fixed acceptance tests of task 005 (docs/tasks/005-task-controls-ui.md): written by Claude
// before implementation. The implementer must make them pass and must not change them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {taskActions,taskWord,blockers,lockText} from '../web/src/lib/task-controls.ts';

test('each state offers its own buttons: queue toggles back, running pauses or cancels, paused resumes or cancels',()=>{
 assert.deepEqual(taskActions(undefined),['start']);
 for(const status of ['complete','partial','error','cancelled','interrupted'])assert.deepEqual(taskActions({status}),['start'],status);
 assert.deepEqual(taskActions({status:'queued'}),['cancel-queue']);
 assert.deepEqual(taskActions({status:'running'}),['pause','cancel']);
 assert.deepEqual(taskActions({status:'running'},{pausable:false}),['cancel'],'PDF parsing cannot pause');
 assert.deepEqual(taskActions({status:'paused'}),['resume','cancel']);
});

test('state words',()=>{
 assert.equal(taskWord({status:'queued'}),'排队中');
 assert.equal(taskWord({status:'running'}),'进行中');
 assert.equal(taskWord({status:'paused'}),'已暂停');
 assert.equal(taskWord({status:'cancelled'}),'已取消');
 assert.equal(taskWord({status:'complete'}),'');
 assert.equal(taskWord(undefined),'');
});

const project=()=>({
 id:'Week_L',name:'Week',
 files:[{id:'deck',name:'Deck.pptx',role:'ppt'},{id:'read',name:'Read.pdf',role:'reading',aiTask:{status:'running',resources:{reads:[],writes:['material:read']}}},{id:'new',name:'New.pdf',role:'reading'}],
 sessions:[{id:'s1',title:'Lecture 1'},{id:'s2',title:'Seminar'}],
 tasks:{
  'script:s1':{status:'paused',resources:{reads:['bb','material:deck','material:read','session:s1'],writes:['output:script:s1']}},
  'reference:read':{status:'queued',resources:{reads:['material:read'],writes:['output:reference:read']}},
  'analysis:s2':{status:'complete',resources:{reads:['bb','material:deck','session:s2'],writes:['output:analysis:s2']}},
  'week':{status:'running'}
 }
});

test('which queued, running or paused tasks hold a resource (AI parsing included; records without saved resources are left to the server)',()=>{
 const p=project();
 assert.deepEqual(blockers(p,['material:read']),[{key:'ai:read',status:'running'},{key:'reference:read',status:'queued'},{key:'script:s1',status:'paused'}]);
 assert.deepEqual(blockers(p,['material:deck']),[{key:'script:s1',status:'paused'}]);
 assert.deepEqual(blockers(p,['session:s2']),[]);
 assert.deepEqual(blockers(p,['material:new']),[]);
 assert.deepEqual(blockers({id:'x',files:[],sessions:[]},['bb']),[]);
});

test('the lock note names each task and its state',()=>{
 const p=project();
 assert.equal(lockText(p,['material:deck']),'「讲稿 · Lecture 1」使用中（已暂停）');
 assert.equal(lockText(p,['material:read']),'「AI 解析 · Read.pdf」使用中（进行中）、「文献翻译 · Read.pdf」使用中（排队中）、「讲稿 · Lecture 1」使用中（已暂停）');
 assert.equal(lockText(p,['session:s2']),null);
});
