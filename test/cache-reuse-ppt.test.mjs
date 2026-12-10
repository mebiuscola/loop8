// docs/tasks/021-cache-reuse.md for courseware guides: a deck whose parts have their own model keeps
// its finished pages when only the thinking setting changes, and is made again for another model.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,copyFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pageCacheService} from '../lib/page-cache.mjs';
import {aiMaterialService} from '../lib/ai-material.mjs';
import {serialWriter} from '../lib/concurrency.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const page=n=>({title:'Page',page:n,hidden:false,blank:false,speakerNotes:'',originalText:[{text:'Comparative literature',method:'native',role:'heading'}],visualObservations:[],analysis:[],uncertainties:[],inspection:{textExtracted:true,fullPageViewed:true,status:'complete'},learning:{schema:'classroom.ppt-learning.v1',pageType:'concept',paragraphs:[{originalIndex:0,chinese:'比较文学'}],closeReading:'解释这一页的概念。'}});

test('a routed deck keeps its pages when only thinking changes, and is made again for another model',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-021-ppt-')),write=serialWriter();let pageCalls=0;
 const f={id:'ppt',role:'ppt',name:'Slides.pdf',stored:'Slides.pdf'},p={id:'Week_Reuse',name:'Reuse',revision:1,materialRevision:1,files:[f],sessions:[]};
 const profile={id:'v',name:'Vision',baseUrl:'http://mock/v1',model:'vision-a',apiKey:'secret',contextChars:100000,maxOutputTokens:8000};
 const base={baseUrl:'http://mock/v1',model:'primary',apiKey:'secret',contextChars:100000,parseConcurrency:2,modelProfiles:[profile],modelRoutes:{pptRecognition:'v'}};
 const shared=pageCacheService({root,previews:{status:async()=>({status:'ready',direct:true})},render:async()=>({open:async()=>({pages:3}),page:async i=>({image:'data:image/png;base64,YQ==',nativeText:'Text '+i,warnings:[]}),close:async()=>{}})});
 try{
  await mkdir(path.join(dir,'Source'));await writeFile(path.join(dir,'Source',f.stored),Buffer.from('ORIGINAL'));await mkdir(path.join(dir,'skills'));
  for(const name of ['ppt_map','ppt_learning','ppt_recognition','ppt_block_translation','ppt_explanation','ppt_response_repair','ppt_deck_review'])await copyFile(path.join(root,'skills',name+'.md'),path.join(dir,'skills',name+'.md'));
  const service=aiMaterialService({root:dir,pageCache:shared,getClass:async()=>structuredClone(p),dirFor:()=>dir,mutate:async(id,fn)=>write(()=>fn(p)),call:async(s,system,user)=>{const value=JSON.parse(user);if(value.task==='ppt_deck_review')return JSON.stringify({terms:[],changes:[]});if(value.pages)return JSON.stringify({overview:'Course',pages:value.pages.map(n=>({page:n.page??n,title:'Page',section:'Part',purpose:'Concept'})),terms:[]});pageCalls++;return JSON.stringify(page(value.page));}});
  const run=async settings=>{await (await service.start(p.id,f.id,settings,{origin:'http://mock'})).done;return JSON.parse(await readFile(path.join(dir,'Parsed','ppt','ppt_task.json')));};
  const first=await run(base);const made=pageCalls;assert(made>=3);assert.equal(first.pages.filter(Boolean).length,3);
  const kept=await run({...base,modelThinking:{pptRecognition:'high'},modelProfiles:[{...profile,maxOutputTokens:32000}]});
  assert.equal(pageCalls,made,'thinking and output length changes keep the finished pages');assert.deepEqual(kept.pages,first.pages);
  await run({...base,modelProfiles:[{...profile,model:'vision-b'}]});
  assert(pageCalls>made,'another model makes the pages again');
 }finally{await rm(dir,{recursive:true,force:true});}
});
