// Concept index details found in review (docs/tasks/011-concept-index.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {needleOf,findAll,entryNeedles} from '../lib/concepts.mjs';
import {termRanges} from '../web/src/lib/concepts.ts';

const sha=b=>createHash('sha256').update(b).digest('hex');
const base={status:'idle',stage:'',bbText:'',revision:1,materialRevision:1,schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,sessions:[],chat:[]};
async function put(file,value){await mkdir(path.dirname(file),{recursive:true});await writeFile(file,typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value));}

test('matching rules: word boundaries, case for names, CJK substrings of any length',()=>{
 const run=(text,alias,type='concept')=>findAll(text,text.toLowerCase(),needleOf(alias,type)).length;
 assert.equal(run('The Uncanny, uncanny; uncannyness','the uncanny'),1);
 assert.equal(run('uncanny and Uncanny','uncanny'),2);
 assert.equal(run('Said said that Said’s book','Said','person'),2);
 assert.equal(run('said and SAID','said','person'),2,'lower-case alias of a person ignores case');
 assert.equal(run('儒家讲仁，仁者爱人','仁'),2);
 assert.equal(entryNeedles({type:'concept',name:'仁',aliases:['x']}).length,1,'one-letter Latin alias is ignored, one CJK character is kept');
 assert.equal(entryNeedles({type:'theme',name:'Haunted homes'}).length,0);
});

test('reader underlines map back to the shown text through soft hyphens, ligatures and line breaks',()=>{
 const entry={id:'k',type:'person',name:'Freud',aliases:['Sigmund Freud']};
 const shown='Sigmund\nFreu\u00add on ﬁction';
 const [r]=termRanges(shown,[entry]);
 assert.equal(shown.slice(r.start,r.end),'Sigmund\nFreu\u00add');
 const fiction=termRanges(shown,[{id:'f',type:'concept',name:'fiction',aliases:[]}]);
 assert.equal(shown.slice(fiction[0].start,fiction[0].end),'ﬁction');
});

test('concept index: overlapping aliases count once, stale reports fall back to parsed text, merged glossary entries stay merged',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'classroom-concepts-extra-'));
 await put(path.join(root,'courses.json'),{schema:1,courses:[{id:'c1',name:'Theory',created:'2026-10-01T00:00:00.000Z'}]});
 const weeks=[];
 for(const n of [1,2]){
  const id=`Week_W${n}_0000000${n}`,dir=path.join(root,'classes',id),bytes=Buffer.from('deck-'+n);
  await put(path.join(dir,'Source','Deck.pptx'),bytes);
  // Week 2's report was made from an older original; its parsed blocks are current.
  await put(path.join(dir,'Parsed','ppt','report.json'),{source:{sha256:n===1?sha(bytes):sha(Buffer.from('old'))},pages:[{page:1,originalText:[{text:'Jacques Lacan rereads repression and the mirror stage.'}],learning:{paragraphs:[{english:'',chinese:'拉康重读压抑与镜像阶段。'}],closeReading:''}}],deckReview:{terms:[{english:'repression',chinese:'压抑',scope:'Freud',pages:[1]}]}});
  await put(path.join(dir,'Parsed','ppt','blocks.json'),{schema:'classroom.blocks.v1',source:{id:'ppt',name:'Deck.pptx',role:'ppt'},blocks:[{type:'text',text:'Repression in week two, with Jacques Lacan again.',pageIndex:0,evidenceKind:'original'},{type:'text',text:'[AI PDF recovery status] mirror stage recovered by AI',pageIndex:0}]});
  await put(path.join(dir,'project.json'),{...base,id,name:'W'+n,created:`2026-10-0${n}T00:00:00.000Z`,...(n===1?{courseId:'c1',week:1}:{}),files:[{id:'ppt',name:'Deck.pptx',stored:'Deck.pptx',role:'ppt',externalAnalysis:'ppt/report.json',parsed:'ppt/blocks.json'}]});
  weeks.push(id);
 }
 // The report of week 2 is stale, so its glossary does not count: add a second current glossary week.
 {
  const id='Week_W3_00000003',dir=path.join(root,'classes',id),bytes=Buffer.from('deck-3');
  await put(path.join(dir,'Source','Deck.pptx'),bytes);
  await put(path.join(dir,'Parsed','ppt','report.json'),{source:{sha256:sha(bytes)},pages:[{page:4,originalText:[{text:'Repression returns.'}],learning:{paragraphs:[{english:'',chinese:'压抑回归。'}],closeReading:''}}],deckReview:{terms:[{english:'repression',chinese:'压抑',scope:'Freud',pages:[4]}]}});
  await put(path.join(dir,'project.json'),{...base,id,name:'W3',created:'2026-10-03T00:00:00.000Z',files:[{id:'ppt',name:'Deck.pptx',stored:'Deck.pptx',role:'ppt',externalAnalysis:'ppt/report.json'}]});
  weeks.push(id);
 }
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:root,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
 const url=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(url,log);
 const call=async(route,body)=>{const r=await fetch(url+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});return {status:r.status,body:await r.json()};};
 try{
  // A list read right after a create already has the new entry (reads wait for queued writes).
  const [made,early]=await Promise.all([call('/api/concepts',{type:'concept',name:'mirror stage'}),call('/api/concepts')]);
  assert(early.body.entries.some(e=>e.id===made.body.id),'list read after a queued create');
  await call(`/api/concepts/${made.body.id}/delete`,{confirm:true});
  let list=(await call('/api/concepts')).body;
  const repression=list.entries.find(e=>e.name==='repression');assert(repression,JSON.stringify(list));
  assert.equal(repression.weeks,3,'week 2 is read from its parsed blocks');
  assert.deepEqual(repression.courseIds,['c1'],'only the week in a course adds a course');
  const lacan=(await call('/api/concepts',{type:'person',name:'Lacan',aliases:['Jacques Lacan']})).body;
  let detail=(await call('/api/concepts/'+lacan.id)).body;
  assert.deepEqual(detail.hits.map(h=>h.count),[1,1],'"Jacques Lacan" counts once, not once per alias');
  const mirror=(await call('/api/concepts',{type:'concept',name:'mirror stage'})).body;
  assert.equal(mirror.weeks,1,'AI recovery status lines are not original text');

  // A filed passage keeps the time it was filed; on a page that already has an automatic place it is not counted twice.
  const filed=(await call(`/api/concepts/${lacan.id}/hits`,{projectId:weeks[0],anchor:{kind:'ppt',sourceId:'ppt',page:1,quote:'rereads repression'}})).body;
  detail=(await call('/api/concepts/'+lacan.id)).body;
  assert.equal(detail.manual[0].created,filed.created);assert.notEqual(detail.manual[0].created,'2026-10-01T00:00:00.000Z');
  assert.equal((await call('/api/concepts/'+lacan.id)).body.manual.length,1);
  assert.equal((await call('/api/concepts')).body.entries.find(e=>e.id===lacan.id).hits,2);

  // Merge the glossary entry away after renaming it: it must not be created again.
  await call(`/api/concepts/${repression.id}/update`,{name:'Verdrängung'});
  const relA=(await call('/api/concepts/relations',{from:lacan.id,to:repression.id,kind:'related'})).body;
  const relB=(await call('/api/concepts/relations',{from:lacan.id,to:mirror.id,kind:'related'})).body;
  assert.equal((await call(`/api/concepts/${mirror.id}/merge`,{from:repression.id})).status,200);
  list=(await call('/api/concepts')).body;
  assert(!list.entries.some(e=>e.name==='repression'),'merged glossary entry is not seeded again');
  assert.equal(list.relations.filter(r=>r.from===lacan.id).length,1,'duplicate relation set aside');
  assert.equal((await call(`/api/concepts/${mirror.id}/split`,{from:repression.id})).status,200);
  list=(await call('/api/concepts')).body;
  const rels=list.relations.filter(r=>r.from===lacan.id).map(r=>[r.id,r.to]).sort();
  assert.deepEqual(rels,[[relA.id,repression.id],[relB.id,mirror.id]].sort());
 }finally{child.kill();await rm(root,{recursive:true,force:true}).catch(()=>{});}
});
