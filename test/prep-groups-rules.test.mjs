// Edge cases of grouped pre-class questions found in the review of card 010.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {emptyState,mergeFound,checkFoundGroups,editGroups,prepStore,prepFile} from '../lib/prep-questions.mjs';

const BB='Week A: Read Said. Answer the following questions:\n1. What is Orientalism?\nWeek B: Read Spivak. Answer the following questions:\n1. Can the subaltern speak?';
const found=()=>checkFoundGroups({groups:[
 {premise:'Read Said. Answer the following questions:',quote:'Answer the following questions:',questions:[{number:'1',text:'What is Orientalism?',quote:'1. What is Orientalism?'}]},
 {premise:'Read Spivak. Answer the following questions:',quote:'Answer the following questions:',questions:[{number:'1',text:'Can the subaltern speak?',quote:'1. Can the subaltern speak?'}]}]},BB);

test('two tasks with the same wording stay two groups',()=>{
 const state=emptyState();mergeFound(state,found(),BB);
 assert.equal(state.groups.length,2);
 assert.deepEqual(state.groups.map(g=>state.questions.filter(q=>q.groupId===g.id).length),[1,1]);
});

test('finding again puts questions back under a premise unless they were moved by hand',()=>{
 const state=emptyState();
 mergeFound(state,checkFoundGroups({questions:[{text:'What is Orientalism?',quote:'1. What is Orientalism?'},{text:'Can the subaltern speak?',quote:'1. Can the subaltern speak?'}]},BB),BB);
 assert(state.questions.every(q=>!q.groupId));
 mergeFound(state,found(),BB);
 assert(state.questions.every(q=>q.groupId),'loose questions found later under a premise join it');
 const g=state.groups[0];editGroups(state,{action:'delete',groupId:g.id});
 mergeFound(state,found(),BB);
 assert.equal(state.questions.filter(q=>!q.groupId).length,0,'questions return to the recreated group');
});

test('past the group limit, questions still arrive without a premise',()=>{
 const state=emptyState();
 for(let i=0;i<20;i++)editGroups(state,{action:'add',premise:'Manual '+i});
 mergeFound(state,found(),BB);
 assert.equal(state.groups.length,20);
 assert.equal(state.questions.filter(q=>!q.groupId).length,2);
});

test('data from before schema 2 is set aside, not overwritten',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-prep-v1-'));
 try{
  await mkdir(path.dirname(prepFile(dir)),{recursive:true});
  await writeFile(prepFile(dir),JSON.stringify({schema:1,questions:[{id:'q_old',text:'Old'}]}));
  await prepStore().update(dir,state=>{editGroups(state,{action:'add',premise:'New'});});
  assert.deepEqual((await readdir(path.join(dir,'Prep'))).sort(),['questions.json','questions.v1.json']);
  assert.equal(JSON.parse(await readFile(path.join(dir,'Prep','questions.v1.json'),'utf8')).questions[0].text,'Old');
  assert.equal(JSON.parse(await readFile(prepFile(dir),'utf8')).schema,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
