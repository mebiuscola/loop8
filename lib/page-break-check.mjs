// Page breaks the layout cannot settle (lib/reading-paragraphs.mjs breakDecision → 'ask'): a long
// paragraph stops without ending its sentence and the next page starts with a capital, a quotation
// or a number. Before a reference is translated, the model is asked once, in batches, whether the
// text runs on; the answers are kept in Parsed/<id>/page-breaks.json and never asked again.
// Only the words on each side of the break are sent. A break with no answer stays apart.
import path from 'node:path';
import {json,save,parseJson} from './core.mjs';

export const SCHEMA='classroom.page-breaks.v1',BATCH=30,SIDE=300;
export const pageBreakPath=(dir,id)=>path.join(dir,'Parsed',id,'page-breaks.json');
/** The saved answers: Map breakKey → 'join' | 'apart'. */
export async function readPageBreakAnswers(dir,id){
 const saved=await json(pageBreakPath(dir,id),null),answers=new Map();
 for(const [key,value] of Object.entries(saved?.answers||{}))if(value==='join'||value==='apart')answers.set(key,value);
 return answers;
}

/**
 * @param checks  {key, before, after, pageIndex} from referenceDocument().pageBreakChecks
 * @param request (items) → the model's reply text, a JSON {"answers":[{"id","join"}]}
 * @returns how many breaks were asked and answered
 */
export async function checkPageBreaks({dir,fileId,checks,request,signal}){
 if(!checks.length)return {asked:0,answered:0};
 const file=pageBreakPath(dir,fileId),saved=await json(file,null),answers={...(saved?.answers||{})};
 let answered=0;
 for(let i=0;i<checks.length;i+=BATCH){
  signal?.throwIfAborted();
  const batch=checks.slice(i,i+BATCH),items=batch.map((c,k)=>({id:String(k+1),before:c.before.slice(-SIDE),after:c.after.slice(0,SIDE)}));
  const value=parseJson(await request(items)),list=Array.isArray(value?.answers)?value.answers:[];
  for(const a of list){
   const check=batch[Number(a?.id)-1];
   if(check&&typeof a.join==='boolean'){answers[check.key]=a.join?'join':'apart';answered++;}
  }
  await save(file,{schema:SCHEMA,answers});
 }
 return {asked:checks.length,answered};
}
