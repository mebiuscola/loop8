// Parses a Reading / BB PDF into the standard block document. The PDF's own text layer is tried
// first (no upload, no quota, exact text); scanned or garbled files, and an explicit request,
// go to MinerU as before.
import {readFile,mkdtemp,writeFile,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {mineruCloud} from './mineru-cloud.mjs';
import {readTextLayer,textLayerSufficient,textLayerDocument} from './pdf-text.mjs';
import {applyPagePatches,extractPages,fillTextLayerGaps,remapPages} from './pdf-pages.mjs';
import {atomic,json,save} from './core.mjs';
import {contentHash} from './materials.mjs';
import {sourcePath} from './storage.mjs';

/** 'text-layer' or 'mineru': where a parsed document's text came from. */
export function parseSourceOf(doc){return doc?.provenance==='pdf-text-layer'?'text-layer':'mineru';}

async function optionalLayer(input){
 try{return await readTextLayer(await readFile(input));}catch{return [];}
}

export async function fillArchivedPdf(doc,input){
 return fillTextLayerGaps(doc,await optionalLayer(input)).doc;
}

/**
 * @param runtime  passed on to MinerU (archivePath, uploadGate, signal) plus
 *                 `force: 'mineru'` to skip the text layer.
 */
export async function parseReadingPdf(settings,input,source,onProgress=async()=>{},{force,...runtime}={}){
 let pages;
 if(force!=='mineru'&&/\.pdf$/i.test(source.name||input)){
  await onProgress('读取 PDF 自带文字');
  pages=await optionalLayer(input);
  runtime.signal?.throwIfAborted();
  if(pages&&textLayerSufficient(pages))return textLayerDocument(pages,source);
  await onProgress('没有可用的文字层（扫描件或文字损坏），交给 MinerU');
 }
 const doc=await mineruCloud(settings,input,onProgress,{source,...runtime});
 return fillTextLayerGaps(doc,pages??await optionalLayer(input)).doc;
}

function acceptedSource(doc,file){
 if(!doc?.blocks)return null;
 if(doc.provenance==='pdf-text-layer')return 'text-layer';
 if(doc.provenance)return null; // AI and manual imports may supersede an old files[].parseSource.
 if(doc.contentListEntry)return 'mineru';
 return ['text-layer','mineru'].includes(file.parseSource)?file.parseSource:null;
}

function parsedPath(dir,file){
 const root=path.resolve(dir,'Parsed'),target=path.resolve(root,file.parsed);
 if(!target.startsWith(root+path.sep))throw Error('解析路径无效。');
 return target;
}

// Project polling only needs the source label. Recheck the small metadata result when the
// accepted document is replaced, including when AI parsing supersedes a previous MinerU run.
const labels=new Map();
export async function pdfRepairSource(dir,file){
 if(!['reading','bb'].includes(file.role)||!(/\.pdf$/i.test(file.name)&&file.parsed?.endsWith('.json')))return null;
 try{
  const dest=parsedPath(dir,file);
  const s=await stat(dest),stamp=[s.size,s.ctimeMs,s.ino,file.parseSource].join(':');
  if(labels.get(dest)?.stamp===stamp)return labels.get(dest).value;
  const value=acceptedSource(await json(dest,null),file);
  if(labels.size>=128)labels.delete(labels.keys().next().value);
  labels.set(dest,{stamp,value});return value;
 }catch{return null;}
}

const patchFile=folder=>path.join(folder,'page-ocr.json');
const pageArchive=(hash,page)=>'page-ocr/'+hash+'-'+page+'.zip';
async function savedPatches(folder){return (await json(patchFile(folder),{patches:[]})).patches;}

export async function saveReadingBase(folder,base,sourceHash,patches){
 patches??=await savedPatches(folder);
 base={...base,sourceHash};
 const doc=applyPagePatches(base,patches);
 const inactive=patches.filter(p=>p.sourceHash===sourceHash&&!p.active).map(p=>p.pageIndex);
 await save(path.join(folder,'base-blocks.json'),base);
 await save(path.join(folder,'blocks.json'),inactive.length?{...doc,reusableOcrPages:inactive}:doc);
 return doc;
}

/** Prepare changes under the existing reading task's lock; publish only after cancellation checks. */
export async function repairReadingPdf(dir,file,settings,{engine,pageIndex},onProgress,runtime={}){
 const folder=path.join(dir,'Parsed',file.id),input=sourcePath(dir,file.stored);
 const current=await json(parsedPath(dir,file),null),kind=acceptedSource(current,file);
 if(!kind)throw Error('请先用 PDF 自带文字或 MinerU 解析这份材料。');
 const bytes=await readFile(input),sourceHash=contentHash(bytes);
 if(file.sha256&&file.sha256!==sourceHash)throw Error('原件已变化，请先更新整份解析。');
 let base=await json(path.join(folder,'base-blocks.json'),current);
 const patches=await savedPatches(folder);
 let progress,archive;
 if(engine==='text-layer'){
  await onProgress('读取 PDF 自带文字');
  const pages=await readTextLayer(bytes);
  if(kind==='text-layer'){
   base=textLayerDocument(pages,{id:file.id,name:file.name,role:file.role});
   progress='已重新读取 PDF 自带文字';
  }else{
   if(base.sourceHash&&base.sourceHash!==sourceHash)throw Error('原件已变化，请先更新整份解析。');
   const {doc,filled}=fillTextLayerGaps(base,pages);
   if(!filled.length)return {progress:'没有需要补全的页',kind};
   base=doc;progress='已补全 '+filled.length+' 页';
  }
 }else{
  if(base.sourceHash&&base.sourceHash!==sourceHash)throw Error('原件已变化，请先更新整份解析。');
  let patch=patches.find(p=>p.pageIndex===pageIndex&&p.sourceHash===sourceHash);
  if(engine==='restore-page'){
   if(!patch?.active)throw Error('本页没有正在使用的补识别结果。');
   patch.active=false;progress='已恢复原来的文字';
  }else{
   if(!patch){
    const extract=await extractPages(bytes,[pageIndex]);
    const tmp=await mkdtemp(path.join(os.tmpdir(),'classroom-page-'));
    try{
     const single=path.join(tmp,'page.pdf');
     await writeFile(single,extract);
     runtime.signal?.throwIfAborted();
     const archivePath=path.join(tmp,'result.zip');
     const doc=await mineruCloud(settings,single,onProgress,{...runtime,source:base.source,archivePath});
     patch={pageIndex,origin:'mineru',sourceHash,created:new Date().toISOString(),blocks:remapPages(doc,[pageIndex]).blocks};
     archive=await readFile(archivePath);
     patches.push(patch);
    }finally{await rm(tmp,{recursive:true,force:true,maxRetries:3});}
   }
   for(const block of patch.blocks)if(block.image)block.imageArchive=pageArchive(sourceHash,pageIndex);
   patch.active=true;progress='已启用本页 MinerU 补识别';
  }
 }
 return {kind,progress,publish:async()=>{
  if(archive)await atomic(path.join(folder,pageArchive(sourceHash,pageIndex)),archive);
  if(engine!=='text-layer')await save(patchFile(folder),{patches});
  await saveReadingBase(folder,base,sourceHash,patches);
 }};
}
