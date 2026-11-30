// Fixed acceptance tests of task 001 (docs/tasks/001-project-concurrent-writes.md): written by Claude
// before implementation. The implementer must make them pass and must not change them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeProject} from '../lib/project-merge.mjs';

const clone=v=>structuredClone(v);
// base: the copy the writer loaded; mine: the writer's copy now; latest: project.json now.
function setup(){
 const base={id:'Week_M',revision:5,materialRevision:2,status:'idle',stage:'',bbText:'intro',
  files:[{id:'a',name:'A.pdf',progress:'',aiParse:{status:'done',completed:3}},{id:'b',name:'B.pdf'}],
  sessions:[{id:'s1',title:'Lecture',revision:3,outputRevision:3,generation:'g1'}],
  tasks:{'script:s1':{status:'complete'}},chat:[{text:'hi'}],warnings:[]};
 return {base,mine:clone(base),latest:clone(base)};
}

test('a field this writer changed is applied; fields it did not change keep their latest value',()=>{
 const {base,mine,latest}=setup();
 mine.stage='参考文献翻译 · 已译 3/10 段';latest.bbText='new intro';latest.status='running';
 const r=mergeProject(base,mine,latest);
 assert.equal(r.stage,'参考文献翻译 · 已译 3/10 段');assert.equal(r.bbText,'new intro');assert.equal(r.status,'running');
});

test('elements of arrays with ids merge by id, field by field',()=>{
 const {base,mine,latest}=setup();
 mine.files[0].aiParse.completed=4;            // this writer: parse progress of A
 latest.files[0].progress='JSON 内容块已就绪';     // someone else: another field of A
 latest.files.push({id:'c',name:'C.pdf'});      // someone else: a new upload
 const r=mergeProject(base,mine,latest);
 assert.deepEqual(r.files.map(f=>f.id),['a','b','c']);
 assert.equal(r.files[0].aiParse.completed,4);assert.equal(r.files[0].aiParse.status,'done');assert.equal(r.files[0].progress,'JSON 内容块已就绪');
});

test('an element this writer added is kept; one it removed is removed; one removed meanwhile stays removed',()=>{
 const {base,mine,latest}=setup();
 mine.files.push({id:'n',name:'New.pdf'});
 mine.files=mine.files.filter(f=>f.id!=='b');  // this writer deleted B
 latest.files=latest.files.filter(f=>f.id!=='a');latest.files[0].name='B renamed'; // someone else deleted A, touched B
 mine.files.find(f=>f.id==='a').stage='x';     // this writer still touches A
 const r=mergeProject(base,mine,latest);
 assert.deepEqual(r.files.map(f=>f.id),['n'],'A stays deleted (not brought back), B deleted by this writer, N added');
});

test('keys of plain objects: added, changed and removed by either side',()=>{
 const {base,mine,latest}=setup();
 mine.tasks['reference:b']={status:'running',runId:'r1'};
 latest.tasks['analysis:s1']={status:'running'};
 delete mine.tasks['script:s1'];
 const r=mergeProject(base,mine,latest);
 assert.deepEqual(Object.keys(r.tasks).sort(),['analysis:s1','reference:b']);
 assert.equal(r.tasks['reference:b'].runId,'r1');
});

test('counters add up instead of overwriting each other',()=>{
 const {base,mine,latest}=setup();
 mine.revision=6;latest.revision=8;            // 1 + 3 increments since base
 mine.materialRevision=3;latest.materialRevision=2;
 latest.sessions[0].revision=4;                // subtitles replaced meanwhile
 mine.sessions[0].outputRevision=3;mine.sessions[0].generation='g2'; // a script published from the old subtitles
 const r=mergeProject(base,mine,latest);
 assert.equal(r.revision,9);assert.equal(r.materialRevision,3);
 assert.equal(r.sessions[0].revision,4);assert.equal(r.sessions[0].generation,'g2');assert.equal(r.sessions[0].outputRevision,3,'so the new script shows as made from old subtitles');
});

test('when both changed the same field, this writer wins',()=>{
 const {base,mine,latest}=setup();
 mine.status='done';latest.status='error';
 assert.equal(mergeProject(base,mine,latest).status,'done');
});

test('arrays without ids are whole values',()=>{
 const {base,mine,latest}=setup();
 latest.warnings=['other'];
 assert.deepEqual(mergeProject(base,mine,latest).warnings,['other'],'unchanged here: the latest value');
 mine.warnings=['mine'];
 assert.deepEqual(mergeProject(base,mine,latest).warnings,['mine'],'changed here: this writer\'s value');
});

test('chat keeps the latest messages unless this writer replaces the chat',()=>{
 const {base,mine,latest}=setup();
 latest.chat.push({text:'question asked meanwhile'});mine.chat=[];
 assert.equal(mergeProject(base,mine,latest).chat.length,2);
 assert.equal(mergeProject(base,mine,latest,{replaceChat:true}).chat.length,0);
});

test('nothing changed here leaves the latest project as it is; no latest project takes this writer\'s copy',()=>{
 const {base,mine,latest}=setup();
 latest.stage='其他任务';latest.files.push({id:'c',name:'C.pdf'});
 assert.deepEqual(mergeProject(base,mine,latest),latest);
 assert.deepEqual(mergeProject(base,mine,null),mine);
 assert.deepEqual(mergeProject(null,mine,null),mine);
});

test('the inputs are not modified',()=>{
 const {base,mine,latest}=setup();mine.stage='x';latest.bbText='y';
 const copies=[clone(base),clone(mine),clone(latest)];
 mergeProject(base,mine,latest);
 assert.deepEqual([base,mine,latest],copies);
});
