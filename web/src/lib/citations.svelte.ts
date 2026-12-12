// Reading citations in AI text (card 025): where each one sits in the bilingual reading page,
// the hover-card switch, the paragraph the reading page should show, and the way back.
import {api,type CitationLocation} from './api';
import {courseHref} from './router.svelte';

const PREVIEW_KEY='classroom.next.citePreview';
const KEEP_MS=30_000;   // a located citation is asked again after this (a new parse or translation may change it)

/** The short citation id in a reading-reference link, or null. */
export function citationRef(href:string){return href.match(/[?&]ref=([A-Za-z0-9_-]+)/)?.[1]||null;}
/** The in-app address that resolves a citation in the reading page. */
export const citationHref=(courseId:string,ref:string)=>courseHref(courseId,'read','cite/'+ref);

/** side: which text of the paragraph holds `excerpt` (a search hit in the translation marks the Chinese; card 026). */
export interface CitationFocus{ref:string;sourceId:string|null;key:string|null;excerpt:string|null;side?:'original'|'translation';status:CitationLocation['status'];message:string;seq:number}
/** scroll: the Deep Dive document's position when the citation was clicked there, else -1. */
export interface CitationReturn{hash:string;label:string;sourceId:string|null;scroll:number}

class Citations{
 private found=new Map<string,{at:number;value:Promise<CitationLocation>}>();
 preview=$state((()=>{try{return localStorage.getItem(PREVIEW_KEY)!=='0';}catch{return true;}})());
 /** The citation the reading page shows now (set when a citation address is resolved). */
 focus=$state<CitationFocus|null>(null);
 /** Where "← 回到 …" goes; also restores the Deep Dive scroll position. */
 back=$state<CitationReturn|null>(null);
 private seq=0;

 setPreview(on:boolean){this.preview=on;try{localStorage.setItem(PREVIEW_KEY,on?'1':'0');}catch{/* private mode */}}
 /** Cached for a short while, so hovering again does not ask the server again; `fresh` always asks
  *  (opening a citation must see a new parse or translation at once). */
 locate(courseId:string,ref:string,{fresh=false}={}){
  const key=courseId+'|'+ref,hit=this.found.get(key);
  if(!fresh&&hit&&Date.now()-hit.at<KEEP_MS)return hit.value;
  const value=api.locateReference(courseId,ref);
  value.catch(()=>this.found.delete(key));
  this.found.set(key,{at:Date.now(),value});
  return value;
 }
 /** Known result without waiting, if any. */
 async peek(courseId:string,ref:string){
  const hit=this.found.get(courseId+'|'+ref);
  if(!hit||Date.now()-hit.at>=KEEP_MS)return null;
  try{return await hit.value;}catch{return null;}
 }
 show(ref:string,where:CitationLocation){
  this.focus={ref,sourceId:where.sourceId,key:where.paragraph?.key||null,excerpt:where.excerpt,status:where.status,message:where.message,seq:++this.seq};
 }
 /** A paragraph of a reading to bring into view and mark, found without a citation (a quote read in class, card 031). */
 showParagraph(sourceId:string,key:string,excerpt:string|null){
  this.focus={ref:'',sourceId,key,excerpt,status:'found',message:'',seq:++this.seq};
 }
 remember(back:CitationReturn){this.back=back;}
 /** Marks a paragraph found by the global search (card 026): the same scroll and highlight as a citation, without a note or a way back. */
 showFound(sourceId:string,key:string,excerpt:string|null,side:'original'|'translation'){
  this.back=null;
  this.focus={ref:'search',sourceId,key,excerpt,side,status:'found',message:'',seq:++this.seq};
 }
}
export const citations=new Citations();
