// Fixed acceptance tests of task 003 (docs/tasks/003-shared-files.md): written by Claude
// before implementation. The implementer must make them pass and must not change them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,mkdir} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pipeline,forgetMaterialCache} from '../lib/pipeline.mjs';
import {publishCurrent,outputPath} from '../lib/outputs.mjs';

const settings={model:'fixture',baseUrl:'http://localhost/v1',maxOutputTokens:12000,apiKey:'private-test-key'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function fixture(fn){const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-shared-'));try{await mkdir(path.join(dir,'Parsed'),{recursive:true});await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
const never=async()=>{throw Error('must reuse the cached reply');};
const input=(sourceId,text)=>JSON.stringify({sourceId,material:text});

test('two tasks running at the same time keep each other\'s cached model replies',()=>fixture(async dir=>{
 // Two independent tasks of one week, each with its own pipeline instance, interleaving their saves.
 const slow=(reply,ms)=>async()=>{await sleep(ms);return reply;};
 const a=await pipeline(dir,settings,{scope:'session:a',call:slow('reply A',40)});
 const b=await pipeline(dir,settings,{scope:'session:b',call:slow('reply B',10)});
 const [ra,rb]=await Promise.all([
  (async()=>{const first=await a.text('script part 1','rules',input('s1','one'));const second=await a.text('script part 2','rules',input('s1','two'));await a.finish();return [first,second];})(),
  (async()=>{const first=await b.text('script part 1','rules',input('s2','three'));await sleep(60);await b.finish();return first;})()
 ]);
 assert.deepEqual(ra,['reply A','reply A']);
 assert.equal(rb,'reply B');
 // A later run of each task reuses every reply: nothing was lost by the other task's saves or cleanup.
 const again=await pipeline(dir,settings,{scope:'session:a',call:never});
 assert.equal(await again.text('script part 1','rules',input('s1','one')),'reply A');
 assert.equal(await again.text('script part 2','rules',input('s1','two')),'reply A');
 const againB=await pipeline(dir,settings,{scope:'session:b',call:never});
 assert.equal(await againB.text('script part 1','rules',input('s2','three')),'reply B');
}));

test('a finished task only cleans its own unused replies, even while another task of the week is running',()=>fixture(async dir=>{
 const first=await pipeline(dir,settings,{scope:'session:a',call:async()=>'old A'});
 await first.text('script part 1','rules',input('s1','old'));await first.finish();
 // Task B is running (its reply saved, not finished yet) while task A reruns with changed input and finishes.
 const b=await pipeline(dir,settings,{scope:'session:b',call:async()=>'B'});
 await b.text('script part 1','rules',input('s2','b'));
 const rerun=await pipeline(dir,settings,{scope:'session:a',call:async()=>'new A'});
 await rerun.text('script part 1','rules',input('s1','new'));await rerun.finish();
 await b.finish();
 const cache=JSON.parse(await readFile(path.join(dir,'Parsed','.pipeline.json'),'utf8'));
 const outputs=Object.values(cache.entries).map(e=>e.output).sort();
 assert.deepEqual(outputs,['B','new A'],'A\'s unused old reply is cleaned; B\'s reply is kept');
}));

test('forgetting a material removes only the cached replies made from that material',()=>fixture(async dir=>{
 const model=await pipeline(dir,settings,{scope:'materials',call:async(_s,_system,user)=>'notes for '+JSON.parse(user).sourceId});
 await model.text('构建课程上下文 · m1 1/1','rules',input('m1','x'));
 await model.text('构建课程上下文 · m2 1/1','rules',input('m2','y'));
 await model.finish();
 await forgetMaterialCache(dir,'m1');
 let calls=0;
 const later=await pipeline(dir,settings,{scope:'materials',call:async()=>{calls++;return 'fresh notes';}});
 assert.equal(await later.text('构建课程上下文 · m2 1/1','rules',input('m2','y')),'notes for m2');
 assert.equal(calls,0);
 assert.equal(await later.text('构建课程上下文 · m1 1/1','rules',input('m1','x')),'fresh notes');
 assert.equal(calls,1);
 // Nothing to forget is not an error, and a week without a cache file stays without one.
 await forgetMaterialCache(dir,'unknown');
 const empty=await mkdtemp(path.join(os.tmpdir(),'classroom-shared-empty-'));
 try{await forgetMaterialCache(empty,'m1');assert.deepEqual(await readdir(empty),[]);}finally{await rm(empty,{recursive:true,force:true});}
}));

test('two results published at the same time are both kept, with no leftover temporary files',()=>fixture(async dir=>{
 const project={id:'Week_Shared',name:'Shared',materialRevision:1,sessions:[{id:'one',revision:1,title:'One'},{id:'two',revision:1,title:'Two'}]};
 // Each task holds its own copy of the project, as concurrent tasks do.
 const mine=structuredClone(project),theirs=structuredClone(project),put=async()=>{};
 await Promise.all([
  publishCurrent(mine,'one',{'Class_Script_Bilingual.md':'script one','Deep_Dive.md':'dive one'},{},{dir,putClass:put}),
  publishCurrent(theirs,'two',{'Class_Script_Bilingual.md':'script two'},{},{dir,putClass:put}),
  publishCurrent(structuredClone(project),'week',{'Weekly_Deep_Dive.md':'week'},{},{dir,putClass:put})
 ]);
 assert.equal(await readFile(outputPath(dir,mine,'one','Class_Script_Bilingual.md'),'utf8'),'script one');
 assert.equal(await readFile(outputPath(dir,mine,'one','Deep_Dive.md'),'utf8'),'dive one');
 assert.equal(await readFile(outputPath(dir,theirs,'two','Class_Script_Bilingual.md'),'utf8'),'script two');
 assert.equal(await readFile(outputPath(dir,project,'week','Weekly_Deep_Dive.md'),'utf8'),'week');
 const left=(await readdir(dir)).filter(name=>/^\.output-/.test(name));
 assert.deepEqual(left,[]);
}));
