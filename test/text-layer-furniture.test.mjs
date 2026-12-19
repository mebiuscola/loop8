// Card 042: the PDF text layer took a first line of body text that starts with a number, and a short
// footnote at the foot of the page, for a running head or footer (and their numbers for the printed
// page). New parses keep them as text; readings parsed before are read again without parsing. All
// text below is invented; no request is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pageBlocks} from '../lib/pdf-text.mjs';
import {readingNoise} from '../lib/reading-noise.mjs';
import {readingIndex} from '../lib/reading-index.mjs';
import {referenceDocument,referenceProgress} from '../lib/reference-study.mjs';
import {contentListDocument,contentHash} from '../lib/materials.mjs';

const item=(str,x,y,size=10)=>({str,transform:[size,0,0,size,x,y],width:str.length*size*0.45,height:size,hasEOL:true});
const prose=i=>'Body line '+i+' continues the argument about scale and form in reading';

test('a page whose first line of text starts with a year, high on the page: kept as text, the year is not the page number',()=>{
 const lines=['1984 was the year in which the archive first opened its doors to','readers from abroad, and the essay begins with the queue outside,',...Array.from({length:8},(_,i)=>prose(i))];
 const {blocks,pageNumber}=pageBlocks(lines.map((l,i)=>item(l,50,790-i*13)),595,842);
 assert(!blocks.some(b=>b.type==='header'));
 assert(blocks.find(b=>b.type==='text').text.startsWith('1984 was the year'));
 assert.equal(pageNumber,null);
});

test('a short numbered footnote at the very foot of the page: kept as a footnote, its number is not the page number',()=>{
 const items=[...Array.from({length:8},(_,i)=>item(prose(i),50,700-i*13)),item('12 Ibid., 45.',50,40,8)];
 const {blocks,pageNumber}=pageBlocks(items,595,842);
 assert.deepEqual(blocks.filter(b=>b.type!=='text').map(b=>[b.type,b.text]),[['page_footnote','12 Ibid., 45.']]);
 assert.equal(pageNumber,null);
});

test('real running heads and footers with the page number are still set apart',()=>{
 const items=[item('124 COMPARATIVE LITERATURE',50,800,9),...Array.from({length:8},(_,i)=>item(prose(i),50,740-i*13)),item('Journal of Motif Studies 12',50,40,9)];
 const {blocks,pageNumber}=pageBlocks(items,595,842);
 assert.deepEqual(blocks.filter(b=>b.type!=='text').map(b=>b.type),['header','footer']);
 assert.equal(pageNumber,'124');
});

// A reading parsed from the text layer before card 042: the stored types are what that version wrote.
const block=(type,text,page)=>({type,text,page_idx:page});
const body=(topic,page)=>`The essay turns on page ${page} to ${topic}, and it reads the passage slowly, sentence by sentence.`;
const head='1984 was the year in which the archive first opened its doors to';
const rest='readers from abroad, and the essay begins with the queue outside the reading room.';
const note='12 Ibid., Lindqvist, The Motif, 45.';
function oldParse(){
 const list=[];
 for(let page=0;page<5;page++){
  if(page===2){list.push(block('header',head,page),block('text',rest,page),block('page_number','1984',page));continue;}
  if(page===3){list.push(block('header',`${45+page} THE MOTIF IN LITERATURE`,page),block('footer',note,page),block('text',body('the notes',page+1),page),block('page_number','12',page));continue;}
  list.push(block('header',`${45+page} THE MOTIF IN LITERATURE`,page),block('text',body(['ledgers','harbours','','','memory'][page],page+1),page),block('page_number',String(45+page),page));
 }
 const doc=contentListDocument(list,{id:'ref',name:'Reading.pdf',role:'reading'});doc.provenance='pdf-text-layer';
 return doc;
}
async function setup(doc){
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-text-layer-'));
 const file={id:'ref',role:'reading',name:'Reading.pdf',stored:'Reading.pdf',parsed:'ref/blocks.json',parseStatus:'ready'};
 const p={id:'Week_L',name:'Layer week',files:[file],sessions:[],materialRevision:1,revision:1,outputStorageVersion:1};
 await mkdir(path.join(dir,'Parsed','ref'),{recursive:true});await mkdir(path.join(dir,'Source'),{recursive:true});
 await writeFile(path.join(dir,'Source','Reading.pdf'),'pdf');
 await writeFile(path.join(dir,'Parsed','ref','blocks.json'),JSON.stringify(doc));
 return {dir,file,p};
}
async function offline(work){
 const original=globalThis.fetch,calls=[];
 globalThis.fetch=async(...args)=>{calls.push(String(args[0]));throw Error('no network in this test');};
 try{await work();}finally{globalThis.fetch=original;}
 assert.deepEqual(calls,[]);
}

test('a reading parsed before: the body line and the footnote are read again, running heads stay out, wrong page numbers are dropped',async()=>{
 const doc=oldParse();
 const {readmit,wrongPrinted}=readingNoise(doc);
 assert.deepEqual([...readmit.values()].sort(),['page_footnote','text']);
 assert.deepEqual([...wrongPrinted].sort(),[2,3]);
 const {dir,file,p}=await setup(doc);
 try{await offline(async()=>{
  const {units,paragraphRule}=await referenceDocument(p,file,dir);
  assert.equal(paragraphRule,'v5');
  assert(!units.some(u=>/THE MOTIF IN LITERATURE/.test(u.text)),'running heads stay out');
  const joined=units.find(u=>u.text.startsWith(head));
  assert.equal(joined?.text,head+' '+rest,'the first line joins the rest of its paragraph');
  assert.equal(joined.printedPage,null,'not printed page 1984');
  const onThree=units.filter(u=>u.pageIndex===3);
  assert.deepEqual(onThree.map(u=>[u.kind,u.text]),[['text',body('the notes',4)],['page_footnote',note]],'the footnote follows the page text');
  assert.equal(onThree[0].printedPage,null,'not printed page 12');
  assert.equal(units.find(u=>u.pageIndex===4).printedPage,'49');
  const index=await readingIndex(p,dir);
  assert.equal(index.schema,'classroom.reading-index.v5');
  assert.equal(index.sources[0].hiddenReasons.readmitted,2);
 });}finally{await rm(dir,{recursive:true,force:true});}
});

test('a reading translated before keeps every saved translation; the lines read again wait to be translated',async()=>{
 const {dir,file,p}=await setup(oldParse());
 // Before card 042 the reading had these paragraphs: page 2 began with the lower-case rest.
 const before=[[0,'text',body('ledgers',1)],[1,'text',body('harbours',2)],[2,'text',rest],[3,'text',body('the notes',4)],[4,'text',body('memory',5)]];
 const entries=Object.fromEntries(before.map(([page,kind,text],i)=>[contentHash(JSON.stringify([page,kind,text]))+':1',{chinese:'旧 '+i,status:'complete'}]));
 const checkpoint=path.join(dir,'Parsed','ref','reference-translation.json');
 await writeFile(checkpoint,JSON.stringify({entries}));
 try{await offline(async()=>{
  const progress=await referenceProgress(p,file,dir);
  assert.equal(progress.paragraphRule,'v3');
  assert.deepEqual(progress.paragraphs.filter(r=>r.status==='complete').map(r=>r.chinese),['旧 0','旧 1','旧 2','旧 3','旧 4']);
  assert.deepEqual(progress.paragraphs.filter(r=>r.status==='pending').map(r=>r.english),[head,note]);
  assert.deepEqual(JSON.parse(await readFile(checkpoint,'utf8')),{entries});
 });}finally{await rm(dir,{recursive:true,force:true});}
});

test('only text-layer readings: MinerU’s own header and footer categories are left as they are',()=>{
 const doc=oldParse();doc.provenance='mineru';
 assert.equal(readingNoise(doc).readmit.size,0);
});

test('stamps the text layer set aside: repeated ones and download notices stay out, a single small line is read again',()=>{
 const list=[];
 for(let page=0;page<4;page++)list.push(block('text',body('the archive',page+1),page),block('discarded','Downloaded from the Motif Archive by a reader on 2 May 2025',page),block('discarded','This content downloaded from 192.0.2.'+page+' on Thu, 03 Dec 2026 02:51:36 UTC',page));
 list.push(block('discarded','Translated from the Swedish by the author',0));
 const doc=contentListDocument(list,{id:'ref',name:'Reading.pdf',role:'reading'});doc.provenance='pdf-text-layer';
 const {readmit}=readingNoise(doc);
 assert.deepEqual([...readmit].map(([i,kind])=>[doc.blocks[i].text,kind]),[['Translated from the Swedish by the author','aside_text']]);
});

test('review: a journal footer with its page number and a header over a short last page are still set apart',()=>{
 const footer=pageBlocks([...Array.from({length:8},(_,i)=>item(prose(i),50,700-i*13)),item('214 New Literary History (1998)',50,40,9)],595,842);
 assert.deepEqual(footer.blocks.filter(b=>b.type==='footer').map(b=>b.text),['214 New Literary History (1998)']);
 assert.equal(footer.pageNumber,'214');
 const sparse=pageBlocks([item('125 JOURNAL OF X STUDIES',50,800,10),item('The essay ends on this short line here.',50,700),item('And the notes follow on.',50,687)],595,842);
 assert.deepEqual(sparse.blocks.filter(b=>b.type==='header').map(b=>b.text),['125 JOURNAL OF X STUDIES']);
});

test('review: a footnote that carries the page’s own number is still read again; stamps on both pages of a two-page text stay out',()=>{
 const list=[];
 for(let page=0;page<5;page++)list.push(block('header',`${45+page} THE MOTIF IN LITERATURE`,page),block('text',body('the notes',page+1),page),block('page_number',String(45+page),page));
 list.push(block('footer','48 Ibid., 112.',3));
 const doc=contentListDocument(list,{id:'ref',name:'Reading.pdf',role:'reading'});doc.provenance='pdf-text-layer';
 assert.deepEqual([...readingNoise(doc).readmit].map(([i,kind])=>[doc.blocks[i].text,kind]),[['48 Ibid., 112.','page_footnote']]);
 const two=[0,1].flatMap(page=>[block('text',body('the handout',page+1),page),block('discarded','Downloaded from the Motif Archive by a guest on 12 March 2024',page)]);
 const short=contentListDocument(two,{id:'ref',name:'Reading.pdf',role:'reading'});short.provenance='pdf-text-layer';
 assert.equal(readingNoise(short).readmit.size,0);
});

test('review: a long running title read again is not joined into the sentence below it',async()=>{
 const list=[];
 for(let page=0;page<4;page++){
  if(page%2)list.push(block('header',`The Motif in Comparative Literature and Its Uses in the Archive ${45+page}`,page));
  list.push(block('text',page%2?'of the novel that followed it, as page '+(page+1)+' shows in its close reading.':'The essay ends this page with a sentence that runs on into the novel '+(page+1)+' and the history',page),block('page_number',String(45+page),page));
 }
 const doc=contentListDocument(list,{id:'ref',name:'Reading.pdf',role:'reading'});doc.provenance='pdf-text-layer';
 const {dir,file,p}=await setup(doc);
 try{await offline(async()=>{
  const {units}=await referenceDocument(p,file,dir);
  assert(units.some(u=>u.text.startsWith('The Motif in Comparative')),'kept, on its own');
  assert(!units.some(u=>/Archive \d+ of the novel/.test(u.text)));
 });}finally{await rm(dir,{recursive:true,force:true});}
});

test('review: a reading translated under card 041 keeps its paragraphs around the lines read again',async()=>{
 const list=[block('text','The essay ends this page with a long sentence about the archive and the history of the motif that runs on past the foot of the page and into the year',0),block('page_number','45',0),
  block('header','1984 was the year in which the archive first opened its doors to',1),block('text','of the revolution, and the reading room filled with readers from abroad.',1),block('page_number','1984',1),
  block('text',body('the end',3),2),block('page_number','47',2)];
 const doc=contentListDocument(list,{id:'ref',name:'Reading.pdf',role:'reading'});doc.provenance='pdf-text-layer';
 const {dir,file,p}=await setup(doc);
 const joined=list[0].text+' '+list[3].text;
 await writeFile(path.join(dir,'Parsed','ref','reference-translation.json'),JSON.stringify({paragraphRule:'v4',entries:{[contentHash(JSON.stringify([0,'text',joined]))+':1']:{chinese:'旧',status:'complete'}}}));
 try{await offline(async()=>{
  const progress=await referenceProgress(p,file,dir);
  assert.equal(progress.paragraphs[0].english,joined);
  assert.equal(progress.paragraphs[0].chinese,'旧');
  assert.equal(progress.pageBreakChecks.length,0);
 });}finally{await rm(dir,{recursive:true,force:true});}
});

test('review 2: with no clear page numbering, a body line that gave its year as the page number is still read again',()=>{
 const list=[block('header','1984 was the year when the',0),block('text','archive opened, and the essay begins there.',0),block('page_number','1984',0),
  block('header','46 JOURNAL',1),block('text',body('the archive',2),1),block('page_number','46',1)];
 const doc=contentListDocument(list,{id:'ref',name:'Reading.pdf',role:'reading'});doc.provenance='pdf-text-layer';
 const {readmit,wrongPrinted}=readingNoise(doc);
 assert(readmit.has(0),'the body line is read again');
 assert(wrongPrinted.has(0));
});
