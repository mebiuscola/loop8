// Fixed acceptance tests of task 004 (docs/tasks/004-task-scheduling.md): written by Claude
// before implementation. The implementer must make them pass and must not change them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {taskResources,conflicts,blockingTasks,ACTIVE_STATUSES} from '../lib/task-resources.mjs';
import {providerLimiter,normalizeConcurrency,PROVIDER_LIMIT,PROVIDER_MAX} from '../lib/provider-limits.mjs';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const week=()=>({id:'Week_S',bbText:'intro',
 files:[
  {id:'deck',role:'ppt',name:'Deck.pptx',parsed:'deck/blocks.json'},
  {id:'newdeck',role:'ppt',name:'New.pptx'},
  {id:'read',role:'reading',name:'Read.pdf',parsed:'read/blocks.json'},
  {id:'bbpdf',role:'bb',name:'Outline.pdf',parsed:'bbpdf/blocks.json'},
  {id:'bbtext',role:'bb',name:'Notes.md'},
  {id:'srt1',role:'srt',name:'one.srt',sessionId:'s1'},
  {id:'audio1',role:'audio',name:'one.m4a',sessionId:'s1'},
  {id:'srt2',role:'srt',name:'two.srt',sessionId:'s2'}
 ],
 sessions:[{id:'s1',srtId:'srt1',generation:'g1'},{id:'s2',srtId:'srt2',generation:'g2'},{id:'s3'}],
 tasks:{}});
const materials=['material:bbpdf','material:deck','material:newdeck','material:read'];

test('what each task reads and writes',()=>{
 const p=week();
 assert.deepEqual(taskResources(p,'script:s1'),{reads:['bb',...materials,'session:s1'],writes:['output:script:s1']});
 assert.deepEqual(taskResources(p,'analysis:s1'),{reads:['bb',...materials,'output:script:s1','session:s1'],writes:['output:analysis:s1']});
 assert.deepEqual(taskResources(p,'week'),{reads:['bb',...materials,'output:script:s1','output:script:s2'],writes:['output:week']});
 assert.deepEqual(taskResources(p,'week',{sessionIds:['s2']}),{reads:['bb',...materials,'output:script:s2'],writes:['output:week']});
 // Courseware reading parses what is not parsed yet, so it writes those materials.
 assert.deepEqual(taskResources(p,'preparation'),{reads:['bb','material:bbpdf','material:deck','material:read'],writes:['material:newdeck','output:preparation']});
 assert.deepEqual(taskResources(p,'reference:read'),{reads:['material:read'],writes:['output:reference:read']});
 assert.deepEqual(taskResources(p,'reading:read'),{reads:[],writes:['material:read']});
 assert.deepEqual(taskResources(p,'ai:deck'),{reads:[],writes:['material:deck']});
});

test('which tasks must wait for each other',()=>{
 const p=week(),r=key=>taskResources(p,key);
 // Independent work runs together.
 assert.equal(conflicts(r('script:s1'),r('script:s2')),false);
 assert.equal(conflicts(r('script:s1'),r('reference:read')),false);
 assert.equal(conflicts(r('analysis:s1'),r('analysis:s2')),false);
 assert.equal(conflicts(r('reference:read'),r('preparation')),false);
 // A task waits for the result it reads, and for a material being parsed.
 assert.equal(conflicts(r('script:s1'),r('analysis:s1')),true);
 assert.equal(conflicts(r('analysis:s1'),r('script:s1')),true);
 assert.equal(conflicts(r('script:s1'),r('week')),true);
 assert.equal(conflicts(r('script:s2'),taskResources(p,'week',{sessionIds:['s1']})),false);
 assert.equal(conflicts(r('reading:read'),r('reference:read')),true);
 assert.equal(conflicts(r('reading:read'),r('script:s2')),true);
 assert.equal(conflicts(r('ai:newdeck'),r('preparation')),true);
 assert.equal(conflicts(r('reading:read'),r('ai:deck')),false);
 // The same task never runs twice.
 assert.equal(conflicts(r('script:s1'),r('script:s1')),true);
 assert.equal(conflicts(r('week'),r('week')),true);
});

test('an edit is blocked by every queued, running or paused task that uses what it changes',()=>{
 assert.deepEqual([...ACTIVE_STATUSES].sort(),['paused','queued','running']);
 const p=week();
 p.tasks={
  'script:s1':{status:'paused',resources:taskResources(p,'script:s1')},
  'reference:read':{status:'queued',resources:taskResources(p,'reference:read')},
  'analysis:s2':{status:'complete',resources:taskResources(p,'analysis:s2')},
  'reading:bbpdf':{status:'cancelled',resources:taskResources(p,'reading:bbpdf')}
 };
 assert.deepEqual(blockingTasks(p,['material:read']),['reference:read','script:s1']);
 assert.deepEqual(blockingTasks(p,['material:deck']),['script:s1']);
 assert.deepEqual(blockingTasks(p,['bb']),['script:s1']);
 assert.deepEqual(blockingTasks(p,['session:s1']),['script:s1']);
 assert.deepEqual(blockingTasks(p,['session:s2']),[],'finished tasks never block');
 assert.deepEqual(blockingTasks(p,['material:bbpdf','session:s2']),['script:s1']);
 // Resources recorded when the task was queued or started count, not today's file list:
 // a material uploaded afterwards is free to edit.
 p.files.push({id:'later',role:'reading',name:'Later.pdf'});
 assert.deepEqual(blockingTasks(p,['material:later']),[]);
 // Old task records without saved resources are worked out from the task key.
 p.tasks['week']={status:'running'};
 assert.deepEqual(blockingTasks(p,['session:s2']),[]);
 assert.deepEqual(blockingTasks(p,['output:script:s2']),['week']);
});

test('Antigravity and ChatGPT default to two requests at a time, and two is the most allowed',()=>{
 assert.equal(PROVIDER_LIMIT,2);
 assert.equal(normalizeConcurrency(undefined),2);
 assert.equal(normalizeConcurrency(1),1);
 assert.equal(normalizeConcurrency(2),2);
 for(const bad of [0,3,4,1.5,'2',null])assert.throws(()=>normalizeConcurrency(bad),/1.*2/);
});

test('ChatGPT may be set to 1–5 requests at a time; Antigravity and Claude stay at most 2',async()=>{
 assert.deepEqual(PROVIDER_MAX,{'antigravity-acp':2,'claude-acp':2,'chatgpt-plan':5});
 for(const ok of [1,2,3,4,5])assert.equal(normalizeConcurrency(ok,5),ok);
 assert.equal(normalizeConcurrency(undefined,5),2);
 for(const bad of [0,6,2.5,'3',null])assert.throws(()=>normalizeConcurrency(bad,5),/1.*5/);
 assert.throws(()=>providerLimiter({'antigravity-acp':3}),/1.*2/);
 assert.throws(()=>providerLimiter({'claude-acp':3}),/1.*2/);
 const limits=providerLimiter({'chatgpt-plan':5});
 assert.throws(()=>limits.configure('antigravity-acp',3),/1.*2/);
 assert.throws(()=>limits.configure('chatgpt-plan',6),/1.*5/);
 let running=0,peak=0;
 const call=()=>limits.run('chatgpt-plan',async()=>{running++;peak=Math.max(peak,running);await new Promise(r=>setTimeout(r,20));running--;});
 await Promise.all(Array.from({length:8},call));
 assert.equal(peak,5);
 limits.configure('chatgpt-plan',3);peak=0;
 await Promise.all(Array.from({length:8},call));
 assert.equal(peak,3);
});

test('the limiter keeps each provider within its limit across all tasks, and providers do not wait for each other',async()=>{
 const limits=providerLimiter({'antigravity-acp':2,'chatgpt-plan':2});
 const running={'antigravity-acp':0,'chatgpt-plan':0,'openai-compatible':0},peak={'antigravity-acp':0,'chatgpt-plan':0,'openai-compatible':0};
 let total=0,peakTotal=0;
 const call=(provider,ms)=>limits.run(provider,async()=>{
  running[provider]++;peak[provider]=Math.max(peak[provider],running[provider]);total++;peakTotal=Math.max(peakTotal,total);
  await sleep(ms);running[provider]--;total--;return provider;
 });
 const results=await Promise.all([
  ...Array.from({length:5},()=>call('antigravity-acp',30)),
  ...Array.from({length:5},()=>call('chatgpt-plan',30)),
  // Plain API connections are not limited here.
  ...Array.from({length:4},()=>call('openai-compatible',30))
 ]);
 assert.equal(results.length,14);
 assert.equal(peak['antigravity-acp'],2);
 assert.equal(peak['chatgpt-plan'],2);
 assert.equal(peak['openai-compatible'],4);
 assert.equal(peakTotal,8,'the two providers share no slots, and plain API calls do not queue');
 // A waiting request can be withdrawn without taking a slot.
 const controller=new AbortController();
 const blockers=[call('antigravity-acp',40),call('antigravity-acp',40)];
 const waiting=limits.run('antigravity-acp',async()=>'should not run',{signal:controller.signal});
 controller.abort(Error('paused'));
 await assert.rejects(waiting,/paused/);
 await Promise.all(blockers);
 assert.equal(await call('antigravity-acp',1),'antigravity-acp');
});
