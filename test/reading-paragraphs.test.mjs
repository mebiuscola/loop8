import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {readingParagraphs,splitAtSentences,MAX} from '../lib/reading-paragraphs.mjs';
import {referenceProgress,referenceMarkdown} from '../lib/reference-study.mjs';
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
