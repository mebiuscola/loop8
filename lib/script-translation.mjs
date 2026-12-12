// Translates the reconstructed English paragraphs of a lecture, one at a time, keeping renderings
// consistent across the whole lecture: each reply may name the renderings it chose for names, titles
// and terms; later paragraphs that contain the same term receive them as establishedTerms.
// The chosen renderings are a working convention only and are not stored in the transcript.
import {contains,termText} from './ppt-review.mjs';

export const MAX_ESTABLISHED=200,MAX_PER_REPLY=12,MAX_TERM_CHARS=80;
/** A term written with capitals (a name or title) only applies where it is written with the same capitals. */
const occurs=(text,term)=>contains(text,term)&&(term===term.toLowerCase()||text.normalize('NFKC').includes(term.normalize('NFKC').trim()));

/** Renderings from a reply that are written in the paragraph's English; the first rendering of a term wins. */
export function collectTerms(established,english,terms){
 if(!Array.isArray(terms))return;
 const known=new Set(established.map(t=>termText(t.english)));
 for(const t of terms.slice(0,MAX_PER_REPLY)){
  if(established.length>=MAX_ESTABLISHED)return;
  if(!t||typeof t.english!=='string'||typeof t.chinese!=='string'||!t.english.trim()||!t.chinese.trim()||t.english.length>MAX_TERM_CHARS||t.chinese.length>MAX_TERM_CHARS)continue;
  const key=termText(t.english);if(known.has(key)||!occurs(english,t.english))continue;
  known.add(key);established.push({english:t.english.trim(),chinese:t.chinese.trim()});
 }
}

export async function translateScriptSegments({model,prompt,segments,stage}){
 const established=[],translated=[];
 for(let i=0;i<segments.length;i++){
  await stage(`生成双语讲稿 · ${i+1}/${segments.length}`);
  const seg=segments[i],relevant=established.filter(t=>occurs(seg.english,t.english));
  const input={english:seg.english,speaker:seg.speaker,...(seg.chapter?{chapter:seg.chapter}:{}),...(relevant.length?{establishedTerms:relevant}:{}),returnTerms:true};
  const answer=await model.object(`生成双语讲稿 · ${i+1}/${segments.length}`,prompt,JSON.stringify(input),value=>{if(typeof value?.chinese!=='string'||!value.chinese.trim())throw Error('翻译返回缺少有效 chinese 字段。');});
  collectTerms(established,seg.english,answer.terms);
  translated.push({...seg,chinese:answer.chinese});
 }
 return translated;
}
