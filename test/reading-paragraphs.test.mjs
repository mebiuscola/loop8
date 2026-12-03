import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {readingParagraphs,splitAtSentences,breakKey,MAX} from '../lib/reading-paragraphs.mjs';
import {pageBlocks} from '../lib/pdf-text.mjs';
import {referenceProgress,referenceMarkdown,translateReference} from '../lib/reference-study.mjs';
import {contentHash} from '../lib/materials.mjs';

// All wording is invented.
let n=0;
const unit=(text,pageIndex,kind='text',blockIndex=++n)=>({unitKey:'s:'+blockIndex+':0',blockIndex,pageIndex,printedPage:String(pageIndex+10),kind,text});

test('a paragraph that runs on to the next page is one paragraph, shown on its first page; the footnote between stays',()=>{
 const units=[unit('The ledger lists every cargo by weight, but probably not',2),unit('1 A note at the foot of the page.',2,'page_footnote'),unit('the names of the sailors who loaded it.',3),unit('A new paragraph starts on the same page.',3)];
 const out=readingParagraphs(units);
 assert.deepEqual(out.map(u=>[u.text,u.pageIndex,u.endPageIndex]),[
  ['The ledger lists every cargo by weight, but probably not the names of the sailors who loaded it.',2,3],
  ['1 A note at the foot of the page.',2,undefined],
  ['A new paragraph starts on the same page.',3,undefined]]);
 assert.equal(out[0].printedPage,'12');
 assert.deepEqual(out[0].parts,[units[0].unitKey,units[2].unitKey]);
});

test('a word broken with a hyphen at the page end is rejoined; finished sentences and capitals stay apart',()=>{
 const out=readingParagraphs([unit('the clerk wrote in three lan-',0),unit('guages at once.',1),unit('He ended the sentence.',1),unit('lower case after a full stop stays a new paragraph.',1),unit('A line without a stop',1),unit('Before a capital stays apart',1)]);
 assert.deepEqual(out.map(u=>u.text),['the clerk wrote in three languages at once.','He ended the sentence.','lower case after a full stop stays a new paragraph.','A line without a stop','Before a capital stays apart']);
});

test('only the next page joins; headings and pages further on do not',()=>{
 const out=readingParagraphs([unit('a sentence without an end',0),unit('picked up two pages later.',2),unit('Another without an end',4),unit('Chapter Two',5,'heading'),unit('continues after the heading.',5)]);
 assert.equal(out.length,5);
});

test('pieces the index cut from one block are joined; long paragraphs are divided only where a sentence ends',()=>{
 const sentence=i=>'Sentence number '+i+' talks about the harbour and the ledgers kept there in detail. ';
 const block=Array.from({length:60},(_,i)=>sentence(i)).join('').trim();
 // The index cut the block at spaces every ~1500 characters, in the middle of sentences.
 const cuts=[0,1490,2990,4480,block.length],pieces=cuts.slice(1).map((end,i)=>({unitKey:'s:7:'+cuts[i],blockIndex:7,pageIndex:4,printedPage:'9',kind:'text',text:block.slice(cuts[i],end)}));
 const out=readingParagraphs(pieces);
 assert.equal(out.map(u=>u.text).join(' '),block);
 for(const u of out){assert(u.text.length<=MAX,String(u.text.length));assert.match(u.text,/^Sentence number \d+ .*there in detail\.$/);}
 assert.equal(new Set(out.map(u=>u.unitKey)).size,out.length);
 // Text without any sentence end is kept whole rather than cut mid-sentence.
 assert.deepEqual(splitAtSentences('word '.repeat(700)),['word '.repeat(700)]);
});

test('paragraphs that need no joining keep their keys and translations; joined ones are translated again',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-join-'));
 try{
  await mkdir(path.join(dir,'Source'));await mkdir(path.join(dir,'Parsed','r1'),{recursive:true});
  const bytes=Buffer.from('original-r1');await writeFile(path.join(dir,'Source','Book.pdf'),bytes);
  const p={id:'Week_Join',name:'Join',files:[{id:'r1',name:'Book.pdf',stored:'Book.pdf',role:'reading',sha256:contentHash(bytes),parsed:'r1/blocks.json',parseSource:'text-layer'}],sessions:[]};
  const blocks=[{id:'r1:b1',type:'text',pageIndex:0,text:'A whole paragraph on the first page.'},{id:'r1:b2',type:'text',pageIndex:0,text:'The ledger is detailed, but probably not'},{id:'r1:b3',type:'text',pageIndex:1,text:'the record the harbour master would have kept.'}];
  await writeFile(path.join(dir,'Parsed','r1','blocks.json'),JSON.stringify({schema:'classroom.blocks.v1',source:{id:'r1',name:'Book.pdf',role:'reading'},provenance:'pdf-text-layer',blocks}));
  // Translations saved before the change, one per piece.
  const before=(await referenceProgress(p,p.files[0],dir)).paragraphs;
  assert.equal(before.length,2,'already joined when read');
  const {createHash}=await import('node:crypto');
  const key=(page,kind,text)=>createHash('sha256').update(JSON.stringify([page,kind,text])).digest('hex')+':1';
  const entries={[key(0,'text',blocks[0].text)]:{chinese:'第一页的完整段落。',status:'complete'},[key(0,'text',blocks[1].text)]:{chinese:'这本账很详细，但恐怕不是',status:'complete'},[key(1,'text',blocks[2].text)]:{chinese:'港务长会记的那种。',status:'complete'}};
  await writeFile(path.join(dir,'Parsed','r1','reference-translation.json'),JSON.stringify({entries}));
  const {paragraphs,summary}=await referenceProgress(p,p.files[0],dir);
  assert.deepEqual(paragraphs.map(r=>[r.english,r.status,r.chinese]),[
   ['A whole paragraph on the first page.','complete','第一页的完整段落。'],
   ['The ledger is detailed, but probably not the record the harbour master would have kept.','pending','']]);
  assert.equal(paragraphs[1].endPageIndex,1);
  // Until it is translated whole, the two earlier translations are shown together, marked as such.
  assert.equal(paragraphs[1].earlierChinese,'这本账很详细，但恐怕不是港务长会记的那种。');
  assert.equal(paragraphs[0].earlierChinese,undefined);
  assert.match(referenceMarkdown(p.files[0],{},paragraphs),/但恐怕不是港务长会记的那种。\n\n（分段时的旧译文，待整段重新翻译）/);
  assert.deepEqual(summary,{total:2,completed:1,blocked:0});
  assert.match(referenceMarkdown(p.files[0],{},paragraphs),/### PDF 第 1–2 页/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('across a page break a capital may still go on: decided from the last words, the first-line indent, or left to the model',()=>{
 const long=end=>'The archive keeps the letters of the merchants who traded along the coast, and every one of them was written in a hurry between two voyages, '+end;
 // Ends on "by" or a comma: runs on, whatever the next page starts with.
 let out=readingParagraphs([unit(long('as described by'),0),unit('Marlow in his account of the river.',1)]);
 assert.deepEqual(out.map(u=>[u.pageIndex,u.endPageIndex]),[[0,1]]);
 assert.match(out[0].text,/described by Marlow in/);
 assert.equal(readingParagraphs([unit(long('the harbour,'),2),unit('London among them.',3)]).length,1);
 // Short text without a full stop (a title, a caption) stays apart.
 assert.equal(readingParagraphs([unit('Plate 4: The harbour at dawn',4),unit('The next chapter opens.',5)]).length,2);
 // The text layer says whether the next page's first line is indented.
 assert.equal(readingParagraphs([unit(long('they wrote home'),6),{...unit('Every letter ends with a list of prices.',7),indent:true}]).length,2);
 // A line at the margin means "carried over" only in a text that indents its paragraphs.
 const indentedParagraphs=[1,2,3].map(i=>({...unit('Paragraph '+i+' of the earlier chapter ends here.',8),indent:true}));
 assert.equal(readingParagraphs([...indentedParagraphs,unit(long('they wrote home'),8),{...unit('Every letter ends with a list of prices.',9),indent:false}]).length,4);
 const flushParagraphs=indentedParagraphs.map(u=>({...u,indent:false}));
 const flush=readingParagraphs([...flushParagraphs,unit(long('they wrote home'),8),{...unit('Every letter ends with a list of prices.',9),indent:false}]);
 assert.deepEqual([flush.length,flush.checks.length],[5,1]);
 // Otherwise the model is asked once; until then the two stay apart.
 const units=[unit(long('the clerk named'),10),unit('Conrad as the author.',11)];
 out=readingParagraphs(units);
 assert.equal(out.length,2);
 assert.equal(out.checks.length,1);
 assert.equal(out.checks[0].key,breakKey(units[0].text,units[1].text));
 assert.equal(out.checks[0].after,'Conrad as the author.');
 out=readingParagraphs(units,{answers:new Map([[out.checks[0].key,'join']])});
 assert.deepEqual([out.length,out.checks.length,out[0].endPageIndex],[1,0,11]);
 assert.equal(readingParagraphs(units,{answers:new Map([[breakKey(units[0].text,units[1].text),'apart']])}).checks.length,0);
 // A hyphen before a capital is kept ("Anglo-" + "Saxon").
 assert.match(readingParagraphs([unit(long('the Anglo-'),12),unit('Saxon chronicles were copied there.',13)])[0].text,/Anglo-Saxon chronicles/);
});

test('the model is asked about undecided page breaks before translating; its answers are saved and the joined paragraph is translated whole',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-breaks-'));
 try{
  await mkdir(path.join(dir,'Source'));await mkdir(path.join(dir,'Parsed','r1'),{recursive:true});
  const bytes=Buffer.from('original-r1');await writeFile(path.join(dir,'Source','Book.pdf'),bytes);
  const p={id:'Week_Breaks',name:'Breaks',files:[{id:'r1',name:'Book.pdf',stored:'Book.pdf',role:'reading',sha256:contentHash(bytes),parsed:'r1/blocks.json',parseSource:'mineru'}],sessions:[]};
  const first='The ledger is detailed and lists every cargo, every port and every price that the company paid for the timber it carried home from the river stations, as the clerk named';
  const blocks=[{id:'r1:b1',type:'text',pageIndex:0,text:first},{id:'r1:b2',type:'text',pageIndex:1,text:'Conrad noted in the margin.'},
   {id:'r1:b3',type:'text',pageIndex:1,text:'A second account, kept by the harbour master, lists the ships by the day they arrived, never by their owners or their freight or their crews, and its last pages end'},{id:'r1:b4',type:'text',pageIndex:2,text:'Chapter Three is about something else.'}];
  await writeFile(path.join(dir,'Parsed','r1','blocks.json'),JSON.stringify({schema:'classroom.blocks.v1',source:{id:'r1',name:'Book.pdf',role:'reading'},provenance:'mineru',blocks}));
  const before=await referenceProgress(p,p.files[0],dir);
  assert.equal(before.pageBreakChecks.length,2);
  assert.equal(before.paragraphs.length,4);
  const asked=[],translated=[];
  const model={
   text:async(name,prompt,input)=>{
    const data=JSON.parse(input);
    if(name.startsWith('参考文献跨页段落检查')){asked.push(...data.items.map(i=>i.after));return JSON.stringify({answers:[{id:'1',join:true},{id:'2',join:false}]});}
    return JSON.stringify({translations:data.items.map(i=>{translated.push(i.english);return {id:i.id,chinese:'译文'+i.id};})});
   },
   object:async()=>({chinese:'译文'}),
  };
  const settings={modelProfiles:[{id:'m',name:'M',provider:'openai-compatible',model:'m',baseUrl:'http://192.0.2.1',apiKey:'k'}],defaultModelProfile:'m',modelRoutes:{}};
  await translateReference(p,p.files[0],settings,{dir,model,prompts:{reference_translation:'translate',reference_terminology:'',page_break_check:'check'},stage:async()=>{},putClass:async()=>{},publishResult:async()=>{}});
  assert.deepEqual(asked,['Conrad noted in the margin.','Chapter Three is about something else.']);
  assert(translated.includes(first+' Conrad noted in the margin.'),'joined paragraph translated whole');
  const saved=JSON.parse(await readFile(path.join(dir,'Parsed','r1','page-breaks.json'),'utf8'));
  assert.deepEqual(Object.values(saved.answers).sort(),['apart','join']);
  const after=await referenceProgress(p,p.files[0],dir);
  assert.deepEqual([after.pageBreakChecks.length,after.paragraphs.length],[0,3]);
  // Nothing is asked again.
  asked.length=0;
  await translateReference(p,p.files[0],settings,{dir,model,prompts:{reference_translation:'translate',reference_terminology:'',page_break_check:'check'},stage:async()=>{},putClass:async()=>{},publishResult:async()=>{}});
  assert.equal(asked.length,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('the text layer records whether a paragraph\'s first line is indented',()=>{
 const item=(str,x,y)=>({str,transform:[1,0,0,11,x,y],width:str.length*5,hasEOL:true});
 const lines=['There the letters stop, and the next page picks up the account of the long voyage home again.','The clerks went on writing the ledgers by hand for many years after that time.'];
 const flush=pageBlocks([item(lines[0],60,760),item(lines[1],60,745),item(lines[0],60,730),item(lines[1],60,715)],595,842).blocks.filter(b=>b.type==='text');
 assert.equal(flush[0].indent,false);
 const indented=pageBlocks([item(lines[0],80,760),item(lines[1],60,745),item(lines[0],60,730),item(lines[1],60,715)],595,842).blocks.filter(b=>b.type==='text');
 assert.equal(indented[0].indent,true);
});

test('a note at the foot of the page set as body text does not stop a paragraph running on to the next page',()=>{
 const long='The archive keeps the letters of the merchants who traded along the coast, and every one of them was written in a hurry between two voyages, until a visiting scholar opened the boxes and';
 const note='The writer teaches history at a university. This talk was given at a meeting in the spring.';
 const out=readingParagraphs([unit(long,1),unit(note,1),unit('found a ledger nobody had read.',2),unit('A new paragraph follows.',2)]);
 assert.deepEqual(out.map(u=>[u.text,u.pageIndex,u.endPageIndex]),[
  [long+' found a ledger nobody had read.',1,2],
  [note,1,undefined],
  ['A new paragraph follows.',2,undefined]]);
 // A short unfinished line (a title) does not reach past the note; an unfinished note is not passed over.
 assert.equal(readingParagraphs([unit('Letters from the coast',3),unit(note,3),unit('found a ledger nobody had read.',4)]).length,3);
 assert.equal(readingParagraphs([unit(long,5),unit('An unfinished note that goes',5),unit('on at the top of the next page.',6)]).length,2);
 // Past a note only when the words make it certain; a capital after the note is not asked about.
 const capital=readingParagraphs([unit(long.replace(/ and$/,' found'),7),unit(note,7),unit('Conrad among the papers.',8)]);
 assert.deepEqual([capital.length,capital.checks.length],[3,0]);
});
