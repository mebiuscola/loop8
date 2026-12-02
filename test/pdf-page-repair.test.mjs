// Task 006 fixed acceptance tests: body lines are not taken for running headers, MinerU pages that
// lost text are filled from the PDF's own text layer, and single pages re-recognised by MinerU
// replace only that page (other blocks keep their ids, and the change can be switched off again).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pageBlocks,readTextLayer} from '../lib/pdf-text.mjs';
import {contentListDocument} from '../lib/materials.mjs';
import {extractPages,remapPages,fillTextLayerGaps,applyPagePatches} from '../lib/pdf-pages.mjs';

const {PDFDocument,StandardFonts}=createRequire(import.meta.url)('../vendor/pdf-lib.cjs');
const W=595,H=842;
const item=(str,x,y,size=11,eol=true)=>({str,transform:[size,0,0,size,x,y],height:size,hasEOL:eol});
const prose=[
 'the argument returns to the question of distance and the scale of comparison in reading',
 'so that the critic keeps the sentence in view while moving across several literatures',
 'and each comparison remains answerable to the wording of the text it starts from',
 'which is why the method insists on close attention even at the largest scale of all',
];
/** A page of evenly spaced prose lines starting at the very top of the page. */
function bodyPage(first){
 const lines=[...first,...Array.from({length:30},(_,i)=>prose[i%prose.length])];
 return lines.map((text,i)=>item(text,60,800-i*14));
}

test('a body line at the top of the page is not a running header because it starts or ends with I, mid or civil',()=>{
 const {blocks}=pageBlocks(bodyPage([
  'I have argued throughout this chapter that the comparison of',
  'forms is never neutral and the critic who reads them is mid',
  'civil in tone but firm in the claim that reading is an act',
 ]),W,H);
 assert.equal(blocks.filter(b=>b.type==='header').length,0,JSON.stringify(blocks.map(b=>b.type)));
 const text=blocks.filter(b=>b.type==='text').map(b=>b.text).join(' ');
 assert.match(text,/^I have argued throughout/);
 assert.match(text,/is mid civil in tone/);
});

test('real running headers and printed page numbers are still set apart',()=>{
 for(const [header,number] of [[[item('24 ',60,800,11,false),item('THE SCALE OF COMPARISON',220,800)],'24'],[[item('Reading at a Distance ',220,800,11,false),item('xii',520,800)],'xii']]){
  const page=[...header,...bodyPage([]).map(i=>({...i,transform:[...i.transform.slice(0,5),i.transform[5]-44]}))];
  const {blocks,pageNumber}=pageBlocks(page,W,H);
  assert.equal(pageNumber,number);
  assert.equal(blocks.filter(b=>b.type==='header').length,1,JSON.stringify(blocks.map(b=>[b.type,b.text.slice(0,20)])));
  assert(!blocks.some(b=>b.type==='text'&&/THE SCALE|Reading at a Distance/.test(b.text)));
 }
});

const layerPage=(pageIndex,text,{garbled=false}={})=>({pageIndex,pageNumber:null,garbled,letters:(text.match(/[\p{L}\p{N}]/gu)||[]).length,blocks:text?[{type:'text',text}]:[]});
const long=n=>Array.from({length:n},(_,i)=>`Sentence ${i+1} of the page keeps the original wording for citation.`).join(' ');

test('MinerU pages that lost their text are filled from the text layer, marked as such; other blocks keep their ids',()=>{
 const doc=contentListDocument([
  {type:'text',text:long(10),page_idx:0},
  {type:'image',img_path:'images/a.jpg',page_idx:1},
  {type:'text',text:'',page_idx:1},
  {type:'text',text:'Too short.',page_idx:2},
  {type:'text',text:'',page_idx:3},
  {type:'text',text:long(10),page_idx:4},
 ],{id:'r1',name:'R.pdf',role:'reading'});
 const before=doc.blocks.map(b=>b.id);
 const pages=[layerPage(0,long(10)),layerPage(1,long(12)),layerPage(2,long(11)),layerPage(3,long(12),{garbled:true}),layerPage(4,long(10))];
 const {doc:out,filled}=fillTextLayerGaps(doc,pages);
 assert.deepEqual(filled,[1,2],'empty and nearly empty pages are filled; garbled text layers are not used');
 const page=n=>out.blocks.filter(b=>b.pageIndex===n);
 assert(page(1).some(b=>b.type==='image'),'pictures MinerU found stay');
 assert.equal(page(1).filter(b=>b.origin==='pdf-text-layer').map(b=>b.text).join(' '),long(12));
 assert(page(2).some(b=>b.origin==='pdf-text-layer'&&b.text===long(11)));
 assert(!page(2).some(b=>b.text==='Too short.'),'the partial MinerU text of a filled page is replaced, not duplicated');
 assert(!page(0).some(b=>b.origin)&&!page(3).some(b=>b.origin)&&!page(4).some(b=>b.origin));
 assert.deepEqual([...page(0),...page(4)].map(b=>b.id),[before[0],before[5]],'blocks on untouched pages keep their ids');
 assert.equal(new Set(out.blocks.map(b=>b.id)).size,out.blocks.length,'ids stay unique');
 assert.deepEqual(out.blocks.map(b=>b.pageIndex),[...out.blocks.map(b=>b.pageIndex)].sort((a,b)=>a-b),'page order is kept');
 assert.equal(out.provenance,doc.provenance);
 assert.equal(fillTextLayerGaps(doc,pages.map(p=>p.pageIndex===1||p.pageIndex===2?layerPage(p.pageIndex,'Fig. 3'):p)).filled.length,0,'a text layer with almost nothing on the page adds nothing');
});

test('a page re-recognised by MinerU replaces only that page, keeps its own origin, and can be switched off',()=>{
 const base=contentListDocument([
  {type:'text',text:'Page one.',page_idx:0},
  {type:'text',text:'Page two, partly read.',page_idx:1},
  {type:'page_number',text:'2',page_idx:1},
  {type:'text',text:'Page three.',page_idx:2},
 ],{id:'r2',name:'R.pdf',role:'reading'});
 base.provenance='pdf-text-layer';
 // MinerU saw a two-page extract: its page 0 is the book's page 214 here mapped to index 1.
 const ocr=contentListDocument([{type:'text',text:'Page two, read in full.',page_idx:0},{type:'page_footnote',text:'1 A footnote.',page_idx:0}],{id:'r2',name:'R.pdf',role:'reading'});
 const patch={pageIndex:1,origin:'mineru',active:true,blocks:remapPages(ocr,[1]).blocks};
 const out=applyPagePatches(base,[patch]);
 assert.deepEqual(out.blocks.map(b=>[b.pageIndex,b.text]),[[0,'Page one.'],[1,'Page two, read in full.'],[1,'1 A footnote.'],[2,'Page three.']]);
 assert(out.blocks.filter(b=>b.pageIndex===1).every(b=>b.origin==='mineru'));
 assert.deepEqual([out.blocks[0].id,out.blocks.at(-1).id],[base.blocks[0].id,base.blocks[3].id]);
 assert.equal(new Set(out.blocks.map(b=>b.id)).size,out.blocks.length);
 assert.equal(out.provenance,'pdf-text-layer');
 assert.deepEqual(applyPagePatches(base,[{...patch,active:false}]).blocks,base.blocks,'switched off: the page is as before');
 assert.deepEqual(base.blocks.map(b=>b.text),['Page one.','Page two, partly read.','2','Page three.'],'the base document is not changed in place');
});

test('MinerU page numbers of an extract map back to the book; out-of-range pages are refused',()=>{
 const ocr=contentListDocument([{type:'text',text:'a',page_idx:0},{type:'text',text:'b',page_idx:1}],{id:'r3',name:'R.pdf',role:'reading'});
 assert.deepEqual(remapPages(ocr,[214,230]).blocks.map(b=>b.pageIndex),[214,230]);
 assert.throws(()=>remapPages(ocr,[214]));
});

test('extractPages copies only the chosen pages, in order, without touching the original bytes',async()=>{
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
 for(let i=1;i<=5;i++)doc.addPage([W,H]).drawText(`Extract test page number ${i} with enough words to read.`,{x:60,y:700,size:12,font});
 const bytes=Buffer.from(await doc.save()),copy=Buffer.from(bytes);
 const pages=await readTextLayer(await extractPages(bytes,[1,3]));
 assert.equal(pages.length,2);
 assert.match(pages[0].blocks.map(b=>b.text).join(' '),/page number 2 /);
 assert.match(pages[1].blocks.map(b=>b.text).join(' '),/page number 4 /);
 assert(bytes.equals(copy));
});
