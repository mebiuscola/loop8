// Fixed acceptance tests of task 002 (docs/tasks/002-task-state.md): written by Claude
// before implementation. The implementer must make them pass and must not change them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {syncWeekState,pauseInterruptedTasks,taskJob} from '../lib/task-state.mjs';
import {taskKey} from '../lib/workflow.mjs';

const week=tasks=>({id:'Week_T',status:'idle',stage:'',error:'',warnings:[],tasks});

test('each PDF parse has its own task key',()=>{
 assert.equal(taskKey('reading','f1'),'reading:f1');
 assert.notEqual(taskKey('reading','f1'),taskKey('reading','f2'));
 assert.equal(taskKey('session','s1'),'script:s1');
 assert.equal(taskKey('analysis','s1'),'analysis:s1');
 assert.equal(taskKey('reference','r1'),'reference:r1');
 assert.equal(taskKey('preparation'),'preparation');
 assert.equal(taskKey('week'),'week');
});

test('taskJob describes the run behind a task key, including the legacy shared reading key',()=>{
 assert.deepEqual(taskJob('script:s1'),{mode:'session',sessionId:'s1'});
 assert.deepEqual(taskJob('analysis:s1'),{mode:'analysis',sessionId:'s1'});
 assert.deepEqual(taskJob('reference:r1'),{mode:'reference',sourceId:'r1'});
 assert.deepEqual(taskJob('reading:f1'),{mode:'reading',sourceId:'f1'});
 assert.deepEqual(taskJob('preparation'),{mode:'preparation'});
 assert.deepEqual(taskJob('week'),{mode:'week'});
 assert.deepEqual(taskJob('reading'),{mode:'reading'});
});

test('the week is running while any task runs, and shows the most recently started running task',()=>{
 const p=week({
  'script:s1':{status:'running',started:'2026-12-01T10:00:00Z',stage:'整理讲稿'},
  'reading:f1':{status:'running',started:'2026-12-01T10:05:00Z',stage:'PDF 解析中'},
  'analysis:s2':{status:'error',started:'2026-12-01T09:00:00Z',finished:'2026-12-01T10:06:00Z',error:'模型超时',stage:'生成 Deep Dive'}
 });
 assert.equal(syncWeekState(p),p);
 assert.equal(p.status,'running');
 assert.equal(p.stage,'PDF 解析中');
 assert.equal(p.error,'');
 assert.deepEqual(p.job,{mode:'reading',sourceId:'f1'});
});

test('when one of two tasks finishes, the week stays running',()=>{
 const p=week({
  'reading:f1':{status:'complete',started:'2026-12-01T10:00:00Z',finished:'2026-12-01T10:10:00Z',stage:'PDF 解析完成'},
  'reading:f2':{status:'running',started:'2026-12-01T10:01:00Z',stage:'PDF 解析中'}
 });
 syncWeekState(p);
 assert.equal(p.status,'running');
 assert.deepEqual(p.job,{mode:'reading',sourceId:'f2'});
});

test('with nothing running, the week shows the task that ended last',()=>{
 const p=week({
  'script:s1':{status:'complete',started:'2026-12-01T10:00:00Z',finished:'2026-12-01T10:30:00Z',stage:'本节讲稿已完成',warnings:['部分材料未解析：A.pdf']},
  'reading:f1':{status:'error',started:'2026-12-01T09:00:00Z',finished:'2026-12-01T09:10:00Z',error:'解析失败',stage:'PDF 解析未完成'}
 });
 syncWeekState(p);
 assert.equal(p.status,'done');
 assert.equal(p.stage,'本节讲稿已完成');
 assert.equal(p.error,'');
 assert.deepEqual(p.warnings,['部分材料未解析：A.pdf']);
 assert.deepEqual(p.job,{mode:'session',sessionId:'s1'});

 const q=week({
  'script:s1':{status:'complete',started:'2026-12-01T10:00:00Z',finished:'2026-12-01T10:30:00Z',stage:'本节讲稿已完成'},
  'reading:f1':{status:'error',started:'2026-12-01T10:20:00Z',finished:'2026-12-01T10:40:00Z',error:'解析失败',stage:'PDF 解析未完成'}
 });
 syncWeekState(q);
 assert.equal(q.status,'error');
 assert.equal(q.error,'解析失败');
 assert.deepEqual(q.warnings,[]);
});

test('ended states map to the week status words the frontend already knows',()=>{
 const map={complete:'done',partial:'partial',error:'error',paused:'interrupted',cancelled:'interrupted',interrupted:'interrupted'};
 for(const [status,expected] of Object.entries(map)){
  const p=week({'week':{status,started:'2026-12-01T10:00:00Z',finished:'2026-12-01T10:30:00Z',paused:'2026-12-01T10:30:00Z',stage:'x'}});
  syncWeekState(p);
  assert.equal(p.status,expected,status);
 }
});

test('a paused task counts by when it was paused',()=>{
 const p=week({
  'script:s1':{status:'complete',started:'2026-12-01T10:00:00Z',finished:'2026-12-01T10:30:00Z',stage:'本节讲稿已完成'},
  'week':{status:'paused',started:'2026-12-01T09:00:00Z',paused:'2026-12-01T11:00:00Z',stage:'已暂停'}
 });
 syncWeekState(p);
 assert.equal(p.status,'interrupted');
 assert.equal(p.stage,'已暂停');
});

test('queued tasks and an empty task list leave the stored week state alone',()=>{
 const p={...week({'reference:r1':{status:'queued',queued:'2026-12-01T10:00:00Z'}}),status:'done',stage:'旧阶段'};
 syncWeekState(p);
 assert.equal(p.status,'done');
 assert.equal(p.stage,'旧阶段');
 const q={id:'Week_T',status:'idle',stage:''};
 syncWeekState(q);
 assert.equal(q.status,'idle');
});

test('a pending deletion keeps the state the deletion wrote',()=>{
 for(const flag of ['deletionPending','weekDeletionPending']){
  const p={...week({'script:s1':{status:'running',started:'2026-12-01T10:00:00Z',stage:'整理讲稿'}}),status:'error',stage:'课堂删除未完成',[flag]:{sessionId:'s1'}};
  syncWeekState(p);
  assert.equal(p.status,'error');
  assert.equal(p.stage,'课堂删除未完成');
 }
});

test('after a restart, running tasks become paused and keep their progress; other tasks are untouched',()=>{
 const p={...week({
  'script:s1':{status:'running',started:'2026-12-01T10:00:00Z',stage:'整理讲稿'},
  'reference:r1':{status:'running',started:'2026-12-01T10:00:00Z',runId:'run-1',phase:'translation',progress:{completed:12,total:40}},
  'reference:r2':{status:'queued',queued:'2026-12-01T10:01:00Z',request:{mode:'reference',sourceId:'r2'}},
  'analysis:s1':{status:'complete',finished:'2026-12-01T09:00:00Z'},
  'reading':{status:'running',started:'2026-12-01T08:00:00Z'}
 }),status:'done'};
 const now='2026-12-01T12:00:00.000Z';
 assert.equal(pauseInterruptedTasks(p,now),3);
 for(const key of ['script:s1','reference:r1','reading']){
  const t=p.tasks[key];
  assert.equal(t.status,'paused',key);
  assert.equal(t.endReason,'service_interrupted',key);
  assert.equal(t.paused,now,key);
  assert.ok(t.stage,key);
 }
 assert.deepEqual(p.tasks['reference:r1'].progress,{completed:12,total:40});
 assert.equal(p.tasks['reference:r1'].runId,'run-1');
 assert.equal(p.tasks['reference:r2'].status,'queued');
 assert.equal(p.tasks['analysis:s1'].status,'complete');
 assert.equal(pauseInterruptedTasks(p,now),0);
 assert.equal(pauseInterruptedTasks({id:'Week_T'},now),0);
});
