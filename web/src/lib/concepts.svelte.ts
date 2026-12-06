// Concept index state shared by the index pages, the reader underlines, the term card and the
// dialogs opened from the selection toolbar (docs/tasks/016-concept-index-ui.md).
import {api,ApiError} from './api';
import {termRanges,type ConceptAnchor,type ConceptListItem,type ConceptRelation,type SkippedWeek,type TermRange} from './concepts';
import type {NoteAnchor} from './notes';

const UNDERLINE_KEY='classroom.next.conceptUnderline';
const readFlag=()=>{try{return localStorage.getItem(UNDERLINE_KEY)!=='0';}catch{return true;}};

/** What a dialog opened from the selection toolbar works on: the week and the selected original words. */
export type ConceptDialog={kind:'create';projectId:string;quote:string;anchor:ConceptAnchor|null}|{kind:'file';projectId:string;quote:string;anchor:ConceptAnchor};

class ConceptStore{
 list=$state<ConceptListItem[]>([]);
 relations=$state<ConceptRelation[]>([]);
 skipped=$state<SkippedWeek[]>([]);
 loaded=$state(false);
 error=$state('');
 /** Underline entries in the reader's originals (remembered in this browser). */
 underline=$state(readFlag());
 card=$state<{entryId:string;rect:{top:number;bottom:number;left:number;width:number}}|null>(null);
 dialog=$state<ConceptDialog|null>(null);
 private run=0;
 private cache=new Map<string,TermRange[]>();
 private cacheFor:ConceptListItem[]|null=null;

 /** Loads the list once; `force` reads it again (stats change as materials change). */
 async load(force=false){
  if(this.loaded&&!force)return;
  const run=++this.run;
  try{const r=await api.concepts();if(run!==this.run)return;this.list=r.entries;this.relations=r.relations;this.skipped=r.skippedWeeks;this.loaded=true;this.error='';}
  catch(e){if(run===this.run)this.error=e instanceof ApiError?e.message:String(e);}
 }
 setUnderline(on:boolean){this.underline=on;try{localStorage.setItem(UNDERLINE_KEY,on?'1':'0');}catch{/* private mode */}if(!on)this.card=null;}
 byId(id:string){return this.list.find(e=>e.id===id)||null;}
 /** Entry places in one paragraph of an original (none when underlines are off). */
 terms(text:string):TermRange[]{
  if(!this.underline||!this.list.length||!text)return [];
  if(this.cacheFor!==this.list){this.cache.clear();this.cacheFor=this.list;}
  let hit=this.cache.get(text);
  if(!hit){hit=termRanges(text,this.list);if(this.cache.size>4000)this.cache.clear();this.cache.set(text,hit);}
  return hit;
 }
}
export const concepts=new ConceptStore();

/** The concept-index anchor of selected words in an original; null on a translation. */
export function conceptAnchor(a:NoteAnchor):ConceptAnchor|null{
 const quote='quote' in a?a.quote:undefined;
 if(!quote||'side' in a&&a.side==='translation')return null;
 if(a.type==='ppt')return {kind:'ppt',sourceId:a.sourceId,page:a.pageIndex+1,quote};
 if(a.type==='reading')return {kind:'reading',sourceId:a.sourceId,...(a.pageIndex===null?{}:{pageIndex:a.pageIndex}),quote};
 if(a.type==='session')return {kind:'session',sourceId:a.sessionId,atMs:a.atMs,quote};
 return null;
}
