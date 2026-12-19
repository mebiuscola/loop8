import {translationBatches} from './translation-batch.mjs';

export const BATCH_CHARS=4000,BATCH_ITEMS=12;
export function planReferenceBatches(items,maxChars){
 const groups=translationBatches(items,{maxChars,maxItems:BATCH_ITEMS,samePage:false});
 return groups.map((batch,index)=>({
  items:batch,reason:index===groups.length-1?'end':batch.length===BATCH_ITEMS?'items':'chars'
 }));
}

export function batchInput(source,items,terms){
 return JSON.stringify({source,items:items.map(({id,page,kind,english})=>({id,page,kind,english})),
  referenceTerminology:terms(items.map(i=>i.english).join('\n\n'))});
}
