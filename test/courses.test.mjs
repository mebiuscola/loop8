// Courses group the weeks of one subject (docs/tasks/007-course-groups.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {guessPlacement,weekLabel,groupWeeks,autoGroupPlan} from '../web/src/lib/courses.ts';

async function start(dir){
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
 const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
 const call=async(url,body)=>{const r=await fetch(base+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});return {status:r.status,body:await r.json()};};
 return {child,call};
}

test('guesses course and week number from old week names',()=>{
 assert.deepEqual(guessPlacement('DebateW4'),{course:'Debate',week:4});
 assert.deepEqual(guessPlacement('EncW7'),{course:'Enc',week:7});
 assert.deepEqual(guessPlacement('VisualW08'),{course:'Visual',week:8});
 assert.deepEqual(guessPlacement('Debate Week 05 · Topic'),{course:'Debate',week:5});
 assert.deepEqual(guessPlacement('Week 05 · Topic'),{course:'',week:5});
 assert.deepEqual(guessPlacement('比较文学 第3周'),{course:'比较文学',week:3});
 assert.deepEqual(guessPlacement('Debate_W12'),{course:'Debate',week:12});
 assert.equal(guessPlacement('Manage'),null);
 assert.equal(guessPlacement('Debate W99'),null);
 assert.equal(guessPlacement('WWII reading'),null);
});

test('week labels, grouping order and the auto-group plan',()=>{
 assert.equal(weekLabel({id:'a',name:'Week 4',week:4}),'第 4 周');
 assert.equal(weekLabel({id:'a',name:'Ethics',week:4}),'W4 · Ethics');
 assert.equal(weekLabel({id:'a',name:'DebateW4'}),'DebateW4');
 // The course name and week number repeated in the name are not shown twice (2026-12-13).
 assert.equal(weekLabel({id:'a',name:'DebateW4',week:4},'Debate'),'第 4 周');
 assert.equal(weekLabel({id:'a',name:'Visual W10',week:10},'Visual'),'第 10 周');
 assert.equal(weekLabel({id:'a',name:'第4周',week:4}),'第 4 周');
 assert.equal(weekLabel({id:'a',name:'Debate Rhetoric',week:4},'Debate'),'W4 · Debate Rhetoric');
 assert.equal(weekLabel({id:'a',name:'第3讲',week:3}),'W3 · 第3讲');
 const courses=[{id:'c2',name:'Encounters'},{id:'c1',name:'Debate'}];
 const weeks=[{id:'w8',name:'W8',courseId:'c1',week:8},{id:'w4',name:'W4',courseId:'c1',week:4},{id:'x',name:'Loose',courseId:'gone'},{id:'y',name:'EncW7'}];
 const {groups,loose}=groupWeeks(courses,weeks);
 assert.deepEqual(groups.map(g=>g.name),['Debate','Encounters']);
 assert.deepEqual(groups[0].weeks.map(w=>w.id),['w4','w8']);
 assert.deepEqual(loose.map(w=>w.id).sort(),['x','y']);
 const plan=autoGroupPlan(courses,[...weeks,{id:'d4',name:'DebateW4'},{id:'n1',name:'NewW1'},{id:'n1b',name:'new W1'},{id:'t',name:'Week 2'}]);

 const byId=Object.fromEntries(plan.items.map(i=>[i.weekId,i]));
 assert.equal(byId.y.courseId,null);assert.equal(byId.y.course,'Enc');assert.equal(byId.y.week,7);
 assert(!byId.d4,'Debate already has week 4');
 assert.equal([byId.n1,byId.n1b].filter(Boolean).length,1,'the same new course and week is claimed once');
 const skipped=Object.fromEntries(plan.skipped.map(s=>[s.weekId,s.reason]));
 assert.match(skipped.d4,/已有第 4 周/);assert.match(skipped.t,/看不出/);assert.match(skipped.x,/看不出/);
});

test('courses API: create, add weeks by number, move, rename and delete only an empty course; old weeks stay readable',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-courses-'));
 // A week saved before courses existed: no courseId / week fields and no courses.json.
 const oldId='Week_DebateW4_00000001';
 await mkdir(path.join(dir,'classes',oldId,'Source'),{recursive:true});
 await writeFile(path.join(dir,'classes',oldId,'project.json'),JSON.stringify({id:oldId,name:'DebateW4',created:'2026-10-01T00:00:00.000Z',status:'idle',stage:'',files:[],bbText:'',revision:3,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,sessions:[],chat:[]}));
 const {child,call}=await start(dir);
 try{
  assert.deepEqual((await call('/api/courses')).body,{courses:[]});
  const list=(await call('/api/projects')).body;assert.equal(list.length,1);assert.equal(list[0].courseId,undefined);

  assert.equal((await call('/api/courses',{name:''})).status,400);
  const debate=(await call('/api/courses',{name:' Debate '})).body;assert.equal(debate.name,'Debate');assert.match(debate.id,/^c_[0-9a-f]{8}$/);
  assert.equal((await call('/api/courses',{name:'debate'})).status,400,'names are unique regardless of case');
  const enc=(await call('/api/courses',{name:'Encounters'})).body;
  assert.deepEqual(JSON.parse(await readFile(path.join(dir,'courses.json'),'utf8')).courses.map(c=>c.name),['Debate','Encounters']);

  // A week added in a course, without a name, is called "Week N".
  const w8=await call('/api/projects',{courseId:debate.id,week:8});assert.equal(w8.status,201);
  assert.equal(w8.body.name,'Week 8');assert.equal(w8.body.courseId,debate.id);assert.equal(w8.body.week,8);
  const named=(await call('/api/projects',{name:'Ethics',courseId:debate.id,week:'5'})).body;assert.equal(named.week,5);assert.equal(named.name,'Ethics');
  assert.equal((await call('/api/projects',{name:'Dup',courseId:debate.id,week:8})).status,400,'week 8 is taken in Debate');
  assert.equal((await call('/api/projects',{courseId:'c_missing',week:1})).status,400);
  assert.equal((await call('/api/projects',{courseId:debate.id,week:31})).status,400);
  assert.equal((await call('/api/projects',{name:'Plain'})).body.courseId,undefined,'a week can still be created without a course');

  // Grouping the old week; its number may not clash with another week of the course.
  const route='/api/projects/'+oldId;
  assert.equal((await call(route+'/week-place',{courseId:debate.id,week:8})).status,400);
  let p=(await call(route+'/week-place',{courseId:debate.id,week:4})).body;
  assert.equal(p.courseId,debate.id);assert.equal(p.week,4);assert.equal(p.name,'DebateW4');assert.equal(p.revision,3,'placing does not touch the week content');
  p=(await call(route+'/week-place',{courseId:enc.id,week:4})).body;assert.equal(p.courseId,enc.id);
  p=(await call(route+'/week-place',{courseId:null,week:null})).body;assert.equal(p.courseId,undefined);assert.equal(p.week,undefined);
  p=(await call(route+'/week-place',{courseId:debate.id,week:4})).body;

  assert.equal((await call('/api/courses/'+enc.id+'/rename',{name:'Debate'})).status,400);
  assert.equal((await call('/api/courses/'+enc.id+'/rename',{name:'Encounters II'})).body.name,'Encounters II');

  // Delete is two steps and only for an empty course; no week is deleted with it.
  let plan=(await call('/api/courses/'+debate.id+'/delete-plan')).body;assert.equal(plan.weeks,3);assert.equal(plan.deletable,false);
  assert.equal((await call('/api/courses/'+debate.id+'/delete',{confirm:true})).status,400);
  plan=(await call('/api/courses/'+enc.id+'/delete-plan')).body;assert.equal(plan.weeks,0);assert.equal(plan.deletable,true);
  assert.equal((await call('/api/courses/'+enc.id+'/delete',{})).status,400);
  assert.equal((await call('/api/courses/'+enc.id+'/delete',{confirm:true})).status,200);
  assert.deepEqual((await call('/api/courses')).body.courses.map(c=>c.id),[debate.id]);
  assert.equal((await call('/api/projects')).body.length,4);
 }finally{child.kill();await rm(dir,{recursive:true,force:true});}
});
