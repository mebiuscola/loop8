import {createRequire} from 'node:module';
const {PDFDocument}=createRequire(import.meta.url)('../vendor/pdf-lib.cjs');

export async function extractPages(bytes,pageIndexes){
 const original=await PDFDocument.load(bytes);
 if(!pageIndexes.length||pageIndexes.some(i=>!Number.isSafeInteger(i)||i<0||i>=original.getPageCount()))throw Error('所选页超出 PDF 页数。');
 const extract=await PDFDocument.create();
 for(const page of await extract.copyPages(original,pageIndexes))extract.addPage(page);
 return Buffer.from(await extract.save());
}

export function remapPages(doc,pageIndexes){
 return {...doc,blocks:doc.blocks.map(block=>{
  const index=block.pageIndex;
  if(!Number.isSafeInteger(index)||index<0||index>=pageIndexes.length)throw Error('MinerU 返回的页号超出提交范围。');
  return {...block,pageIndex:pageIndexes[index]};
 })};
}

const bodyTypes=new Set(['text','heading','page_footnote','footnote','list','ref_text','aside_text','code']);
const body=block=>bodyTypes.has(block.type);
const letters=text=>(text.match(/[\p{L}\p{N}]/gu)||[]).length;

function byPage(blocks){
 const pages=new Map();
 for(const b of blocks){
  if(!pages.has(b.pageIndex))pages.set(b.pageIndex,[]);
  pages.get(b.pageIndex).push(b);
 }
 return pages;
}

// Only new blocks get new IDs. Preserve the relative order within each original page.
function replacePages(doc,pages,replacements,keep){
 if(!replacements.size)return doc;
 const used=new Set(doc.blocks.map(b=>b.id));
 for(const [pageIndex,{blocks,origin}] of replacements){
  const original=pages.get(pageIndex)||[],at=original.findIndex(b=>!keep(b));
  const added=blocks.map((b,i)=>{
   let id=doc.source.id+':'+origin+':'+pageIndex+':'+i;
   while(used.has(id))id+='-';
   used.add(id);
   return {...b,pageIndex,origin,id};
  });
  const preserved=original.filter(keep);
  preserved.splice(at<0?preserved.length:at,0,...added);
  pages.set(pageIndex,preserved);
 }
 const ordered=[...pages.keys()].sort((a,b)=>(a??Infinity)-(b??Infinity));
 return {...doc,blocks:ordered.flatMap(i=>pages.get(i))};
}

export function fillTextLayerGaps(doc,layer){
 const pages=byPage(doc.blocks),replacements=new Map();
 for(const page of layer){
  if(page.garbled||page.letters<200)continue;
  const count=(pages.get(page.pageIndex)||[]).filter(body).reduce((n,b)=>n+letters([b.text,...(b.items||[])].join(' ')),0);
  if(count<50||count<page.letters*0.2)replacements.set(page.pageIndex,{blocks:page.blocks.filter(body),origin:'pdf-text-layer'});
 }
 return {doc:replacePages(doc,pages,replacements,b=>!body(b)),filled:[...replacements.keys()]};
}

export function applyPagePatches(baseDoc,patches){
 const active=patches.filter(p=>p.active&&p.sourceHash===baseDoc.sourceHash);
 return replacePages(baseDoc,byPage(baseDoc.blocks),new Map(active.map(p=>[p.pageIndex,p])),()=>false);
}
