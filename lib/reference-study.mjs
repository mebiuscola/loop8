import {planReferenceBatches,BATCH_CHARS,batchInput} from './reference-batches.mjs';
import {referencePrompts,requestReferenceBatch} from './reference-prompts.mjs';
import path from 'node:path';
import {readingIndex,hydrateReading,previousReadingText} from './reading-index.mjs';
import {publishCurrent,outputPath} from './outputs.mjs';
import {json,save} from './core.mjs';
import {readPipelineCache} from './pipeline.mjs';
import {contentHash} from './materials.mjs';
import {modelIdentity,resolveModel,isAcpProvider} from './model-routing.mjs';
import {mapPool,serialWriter} from './concurrency.mjs';
import {buildReferenceTerms,relevantReferenceTerms} from './reference-terms.mjs';
import {translateBatch} from './translation-batch.mjs';
import {readingParagraphs} from './reading-paragraphs.mjs';
import {readPageBreakAnswers,checkPageBreaks} from './page-break-check.mjs';
import {plainInlineMath} from './inline-math.mjs';
/**
 * How paragraphs are put together around lines read again (`restored` in the index: card 041's
 * repeated lines, card 042's text-layer header and footer lines, also `readmitted`).
 * 'v3': translations saved before card 041: every restored line stands on its own, so every
 * paragraph keeps the boundaries (and keys) its translation was saved under.
 * 'v4': saved under card 041: the same for card 042's lines; card 041's lines join as in 'v5'.
 * 'v5': a restored line joins like other text, except one that reads as a running head.
 * Saved in the checkpoint before the first translation request, so a reading keeps its rule.
 */
export async function paragraphRule(p,file,dir){
 const [saved,reader]=await Promise.all([json(checkpointPath(dir,file.id),null),json(outputPath(dir,p,'reference:'+file.id,'Reference_Reader.json'),null).catch(()=>null)]);
 const rule=saved?.paragraphRule||reader?.paragraphRule;
 if(['v3','v4','v5'].includes(rule))return rule;
 const earlier=Object.keys(saved?.entries||{}).length>0||(reader?.paragraphs?.length||0)>0||(await cachedTranslations(dir,file.id)).size>0;
 return earlier?'v3':'v5';
}
export async function referenceDocument(p,file,dir){
 const index=await readingIndex(p,dir),source=index.sources.find(s=>s.sourceId===file.id);
 if(!source?.available)throw Error(source?.reason||'请先解析此参考文献。');
 const doc=index.loaded.get(file.id).doc,answers=await readPageBreakAnswers(dir,file.id),rule=await paragraphRule(p,file,dir);
 // Paragraphs the parse cut in two are joined for reading and translation (lib/reading-paragraphs.mjs);
 // a first-line indent (text layer) helps decide across page breaks.
 const units=readingParagraphs(index.units.filter(u=>u.sourceId===file.id&&u.evidenceKind==='original'&&!['header','footer','page_number','decoration','discarded'].includes(u.kind))
  .map(u=>{const b=doc.blocks[u.blockIndex]||{};return {...hydrateReading(index,u),blockIndex:u.blockIndex,previousText:previousReadingText(index,u),...(typeof b.indent==='boolean'?{indent:b.indent}:{}),...(u.restored?{restored:true,...(u.readmitted?{readmitted:true}:{}),...(rule==='v3'||u.readmitted&&rule==='v4'?{restoredStrict:true}:{})}:{})};}),{answers});
 const pageBreakChecks=units.checks;
 const pageOrigins=Object.fromEntries(doc.blocks.filter(b=>['mineru','pdf-text-layer'].includes(b.origin)).map(b=>[b.pageIndex,b.origin]));
 return {source,units,pageOrigins,reusableOcrPages:doc.reusableOcrPages||[],pageBreakChecks,paragraphRule:rule};
}
const checkpointPath=(dir,id)=>path.join(dir,'Parsed',id,'reference-translation.json');
const usable=value=>typeof value?.chinese==='string'&&!!value.chinese.trim();
const keyParts=(page,kind,text)=>contentHash(JSON.stringify([page,kind,text]));
function paragraphKey(page,kind,text,occurrences){
 const base=keyParts(page,kind,text),count=(occurrences.get(base)||0)+1;
 occurrences.set(base,count);return base+':'+count;
}
// Strip a recognized translated label only when recovering a translation of a tagged paragraph.
const translatedLabel=/^\s*(?:\[Original text\s*[|｜]\s*(?:native|visual_ocr)\]|[\[【［](?:原文|原始文本|原始文字)\s*[|｜]\s*(?:原生(?:文本|文字)?|视觉\s*OCR|native|visual_ocr)[\]】］])[ \t]*(?:\r?\n[ \t]*)*/i;
function reuseTaggedTranslation(entry){
 return usable(entry)?{...entry,chinese:entry.chinese.replace(translatedLabel,'')}:entry;
}
const blockedText='模型过滤 · 待补译';
function totals(paragraphs){return {total:paragraphs.length,completed:paragraphs.filter(usable).length,blocked:paragraphs.filter(p=>p.status==='blocked').length};}
/**
 * Paragraph translations kept only in the model cache (Parsed/.pipeline.json): versions before the
 * per-file checkpoint saved finished paragraphs nowhere else, so a translation stopped part-way
 * showed 0 done. Keyed by the paragraph's own cache slot (its text and place), whatever model made it.
 */
async function cachedTranslations(dir,fileId){
 const cache=await readPipelineCache(dir),prefix='reference:'+fileId+':',out=new Map();
 for(const entry of Object.values(cache?.entries||{})){
  if(!usable(entry?.output))continue;
  for(const owner of entry.owners||[{slot:entry.slot}])
   if(typeof owner?.slot==='string'&&owner.slot.startsWith(prefix)&&!owner.slot.startsWith(prefix+'batch:'))out.set(owner.slot.slice(prefix.length),entry.output.chinese);
 }
 return out;
}
export async function referenceProgress(p,file,dir,{includeCheckpoint=true}={}){
 const {source,units,pageOrigins,reusableOcrPages,pageBreakChecks,paragraphRule:rule}=await referenceDocument(p,file,dir),scope='reference:'+file.id;
 const [saved,reader,cached]=await Promise.all([json(checkpointPath(dir,file.id),null),json(outputPath(dir,p,scope,'Reference_Reader.json'),null),cachedTranslations(dir,file.id)]);
 const sameSource=reader?.sourceHash===source.sourceHash&&reader.parsedHash===source.parsedHash;
 const sourceChanged=!!reader?.sourceHash&&reader.sourceHash!==source.sourceHash;
 const previousCheckpoint=!!source.referenceTextVersion&&saved?.referenceTextVersion!==source.referenceTextVersion;
 const previousReader=!!source.referenceTextVersion&&reader?.referenceTextVersion!==source.referenceTextVersion;
 const old=new Map(),oldOccurrences=new Map(),occurrences=new Map(),previousOccurrences=new Map();
 for(const row of reader?.paragraphs||[]){
  const inferred=paragraphKey(row.pageIndex,row.kind,row.english,oldOccurrences);
  if(usable(row)&&(row.key||sameSource))old.set(row.key||inferred,{...row,model:row.model||(row.key?undefined:reader.model)});
 }
 const paragraphs=units.map(u=>{
  const key=paragraphKey(u.pageIndex,u.kind,u.text,occurrences);
  const previousKey=paragraphKey(u.pageIndex,u.kind,u.previousText??u.text,previousOccurrences);
  const cachedEntry=cached.has(u.unitKey)?{chinese:cached.get(u.unitKey)}:null;
  const checkpoint=saved?.entries?.[previousCheckpoint?previousKey:key],published=old.get(previousReader?previousKey:key);
  const fromReader=u.previousText&&previousReader?reuseTaggedTranslation(published):published;
  const fromCheckpoint=u.previousText&&previousCheckpoint?reuseTaggedTranslation(checkpoint):checkpoint;
  const entry=!includeCheckpoint&&reader?fromReader:fromCheckpoint||fromReader||(u.previousText?reuseTaggedTranslation(cachedEntry):cachedEntry);
  // A paragraph joined from pieces translated one by one shows those translations until it is translated whole.
  let earlier;
  if(!usable(entry)&&u.pieces){
   const found=u.pieces.map((piece,i)=>{const k=keyParts(piece.pageIndex,piece.kind,piece.text)+':1';const hit=[saved?.entries?.[k],old.get(k),cached.has(u.parts[i])?{chinese:cached.get(u.parts[i])}:null].find(usable);return hit?.chinese;});
   if(found.every(Boolean))earlier=found.join('');
  }
  // Keys follow the parsed text; what is shown, exported and saved has simple LaTeX as plain characters (lib/inline-math.mjs).
  return {key,pageIndex:u.pageIndex,...(Number.isInteger(u.endPageIndex)?{endPageIndex:u.endPageIndex}:{}),printedPage:u.printedPage,kind:u.kind,english:plainInlineMath(u.text),chinese:usable(entry)?plainInlineMath(entry.chinese):'',status:usable(entry)?'complete':entry?.status==='blocked'?'blocked':'pending',...(earlier?{earlierChinese:plainInlineMath(earlier)}:{}),...(entry?.model?{model:entry.model}:{})};
 });
 return {source,units,pageOrigins,reusableOcrPages,pageBreakChecks,paragraphRule:rule,paragraphs,summary:totals(paragraphs),reader,stale:!!reader&&!sameSource,sourceChanged,needsReparse:!!source.referenceTextVersion&&!units.length};
}
export function referenceMarkdown(file,source,paragraphs){
 const {total,completed}=totals(paragraphs),warnings=[];
 if(completed<total)warnings.push(`译文未完成：${completed}/${total} 块。未完成处保留原文。`);
 if(source.parserCoverage?.missing?.length||source.uncertainties?.length)warnings.push('原文有未恢复页面或解析疑点；译文仅覆盖当前可用原文。');
 return '# '+file.name+' · 双语翻译\n\n'+warnings.map(w=>'> '+w+'\n\n').join('')+paragraphs.map(u=>`### ${u.pageIndex===null?'页码未提供':'PDF 第 '+(u.pageIndex+1)+(Number.isInteger(u.endPageIndex)?'–'+(u.endPageIndex+1):'')+' 页'}${u.printedPage?' · 印刷页 '+u.printedPage:''}\n\n${u.english}\n\n${u.chinese||(u.status==='blocked'?blockedText:u.earlierChinese?u.earlierChinese+'\n\n（分段时的旧译文，待整段重新翻译）':'尚未翻译')}`).join('\n\n');
}
/** Paragraphs per translation request: larger requests spread the fixed wait of each one. */
export {BATCH_CHARS,BATCH_ITEMS} from './reference-batches.mjs';
export async function translateReference(p,file,settings,{dir,model,prompts,stage,putClass,referenceProvider,signal,recordReuse,recordProgress=()=>{},publishResult=publishCurrent}){
 let {source,units,paragraphs,needsReparse,pageBreakChecks,paragraphRule:rule}=await referenceProgress(p,file,dir);
 // Page breaks the layout could not settle are asked first; paragraphs the answers join are then
 // translated whole in this same run. A failed check leaves those breaks apart for now.
 if(pageBreakChecks.length&&prompts.page_break_check){
  await stage(p,'参考文献跨页段落检查 · '+pageBreakChecks.length+' 处');
  const route=resolveModel(settings,'referenceTranslation'),checkProvider=referenceProvider||route;
  try{
   await checkPageBreaks({dir,fileId:file.id,checks:pageBreakChecks,signal,request:items=>model.text('参考文献跨页段落检查 · '+file.id,prompts.page_break_check,JSON.stringify({source:file.name,items}),{json:true,provider:checkProvider,cacheSlot:'reference:'+file.id+':page-breaks:'+items.map(i=>contentHash(i.before+'|'+i.after).slice(0,8)).join(',')})});
  }catch(e){if(signal?.aborted)throw e;}
  ({source,units,paragraphs,needsReparse}=await referenceProgress(p,file,dir));
 }
 if(!units.length)throw Error(needsReparse?'旧课件解析缺少文献原文，请重新解析 PDF。':'未找到可翻译的参考文献原文，请先补充解析。');
 const primary=resolveModel(settings,'referenceTranslation'),provider=referenceProvider||primary;
 // The glossary has its own model only when one is chosen for it; otherwise the translation model.
 const termsProvider=settings.modelRoutes?.referenceTerms?resolveModel(settings,'referenceTerms'):provider;
 const providerLimit=route=>isAcpProvider(route.provider)?settings.acpConcurrency??2:route.provider==='chatgpt-plan'?settings.chatgptConcurrency??2:settings.parseConcurrency||2;
 const entries=Object.fromEntries(paragraphs.filter(r=>r.status!=='pending').map(r=>[r.key,{chinese:r.chinese,status:r.status,model:r.model}]));
 const checkpoint=checkpointPath(dir,file.id),contracts=referencePrompts(prompts.reference_translation,provider),prompt=contracts.single;
 const validate=v=>{if(!usable(v))throw Error('缺少完整中文译文。');};
 const plain=(u,i)=>[`参考文献翻译 · ${file.id} · ${i+1}/${units.length}`,prompt,JSON.stringify({source:file.name,pageIndex:u.pageIndex,kind:u.kind,english:u.text}),validate,{cacheSlot:'reference:'+file.id+':'+u.unitKey}];
 function record(row,entry){Object.assign(row,entry);entries[row.key]=entry;}
 const writer=serialWriter(),writeCheckpoint=()=>save(checkpoint,{entries,referenceTextVersion:source.referenceTextVersion,paragraphRule:rule});
 // Import verified legacy cache entries before sending any new request.
 for(const [i,u] of units.entries())if(!usable(paragraphs[i])){
  const cached=model.cachedObject?.(...plain(u,i));
  if(cached)record(paragraphs[i],{chinese:cached.chinese,status:'complete',model:primary.model});
 }
 await writer(writeCheckpoint);
 const reused=totals(paragraphs).completed;
 if(provider.provider==='chatgpt-plan')await recordReuse?.(reused);
 const report=phase=>recordProgress(phase,{...totals(paragraphs),reused});
 const pending=units.flatMap((unit,index)=>usable(paragraphs[index])?[]:[{index,id:String(index+1),page:Number.isInteger(unit.pageIndex)?unit.pageIndex+1:null,kind:unit.kind,english:plainInlineMath(unit.text)}]);
 // The reference's own glossary, built first (only when something is left to translate).
 let glossary={terms:[],status:'complete',error:''};
 if(pending.length){
  report('glossary');
  // A reading translated before card 041 builds its glossary from the text it had then, so the parts
  // (and their saved terms) stay the same; the restored short lines add no glossary request.
  await stage(p,'参考文献术语整理');
  try{glossary=await buildReferenceTerms({dir,file,source,units:units.filter(u=>!u.restoredStrict).map(u=>({...u,text:plainInlineMath(u.text)})),model,prompt:prompts.reference_terminology||'',provider:termsProvider,limit:providerLimit(termsProvider),signal,stage:text=>stage(p,text)});}
  catch(e){if(signal?.aborted)throw e;glossary={terms:[],status:'failed',error:e.message};}
 }
 const terms=text=>relevantReferenceTerms(glossary.terms,text);
 function metrics(items,reason,kind){
  if(provider.provider!=='chatgpt-plan')return {};
  const ids=items.map(item=>item.id);
  return {referenceBlockIds:ids,referenceBatchIds:ids.length>1?ids:undefined,
   batchStopReason:kind?'retry':reason,retryKind:kind};
 }
 async function translateOne(item,usageRetry,kind,reason){
  const {index}=item;
  const u=units[index],args=plain(u,index);
  const result=await model.object(args[0],args[1],JSON.stringify({source:file.name,pageIndex:u.pageIndex,kind:u.kind,english:plainInlineMath(u.text),referenceTerminology:terms(plainInlineMath(u.text))}),args[3],{...args[4],provider,usageRetry,...metrics([item],reason,kind)});
  return result.chinese;
 }
 const progress=()=>writer(()=>stage(p,`参考文献翻译 · 已译 ${totals(paragraphs).completed}/${units.length} 段 · ${file.name}`));
 const saveTranslation=({index},chinese,status='complete')=>writer(async()=>{
  if(provider.provider==='chatgpt-plan')signal?.throwIfAborted();
  record(paragraphs[index],{chinese,status,model:provider.model});
  await writeCheckpoint();
  report('translation');
 });
 const batches=planReferenceBatches(pending,Math.min(BATCH_CHARS,Math.floor((provider.contextChars||180000)/4)));
 if(batches.length){report('translation');await progress();}
 // Several batches at once (材料解析并发数); every finished paragraph is saved right away.
 const results=await mapPool(batches,providerLimit(provider),async({items:batch,reason})=>{
  signal?.throwIfAborted();
  await translateBatch(batch,{signal,single:(item,retry,kind)=>translateOne(item,retry,kind,reason),save:saveTranslation,blocked:item=>saveTranslation(item,'','blocked'),
   request:(items,usageRetry,kind)=>requestReferenceBatch(model,'参考文献翻译 · 批量 · '+file.id,contracts,
    batchInput(file.name,items,terms),
    {json:true,provider,usageRetry,...metrics(items,reason,kind),cacheSlot:'reference:'+file.id+':batch:'+items.map(item=>item.id).join(',')})});
  await progress();
 });
 signal?.throwIfAborted();
 const failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;
 await writer(()=>{});
 const latest=await referenceDocument(p,file,dir);if(latest.source.sourceHash!==source.sourceHash||latest.source.parsedHash!==source.parsedHash)throw Error('材料在翻译期间发生变化，未发布过期译文。');
 report('publishing');
 await stage(p,'正在发布参考文献译文');
 const summary=totals(paragraphs),metadata={sourceHash:source.sourceHash,parsedHash:source.parsedHash,referenceTextVersion:source.referenceTextVersion,paragraphRule:rule,routeHash:modelIdentity(primary),model:primary.model,coverage:source.parserCoverage||null,uncertainties:source.uncertainties||[],summary};
 const reader={schema:'classroom.reference-reader.v1',sourceId:file.id,source:file.name,...metadata,paragraphs};
 signal?.throwIfAborted();
 await publishResult(p,'reference:'+file.id,{'Bilingual.md':referenceMarkdown(file,source,paragraphs),'Reference_Reader.json':JSON.stringify(reader,null,2)},metadata,{dir,putClass,signal});
 return {...summary,glossary:{status:glossary.status,count:glossary.terms.length,error:glossary.error}};
}
