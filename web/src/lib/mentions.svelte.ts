// References named or read aloud in a class transcript (card 026): the links shown over the
// transcript's English, the switch that hides them, and what a click does (open the reading page at
// the paragraph read aloud, with "← 回到 讲稿", as a Deep Dive citation does in card 025).
import type {ReadingMention} from './api';
import {citations} from './citations.svelte';
import {courseHref,router} from './router.svelte';

/** A link over words of a text: where it goes, what it says on hover, and what a click does. */
export type TextLink={start:number;end:number;href:string;title:string;go:(event:MouseEvent)=>void};

const KEY='classroom.next.readingLinks';
const KIND={title:'提到标题',author:'提到作者',quote:'念到原文'} as const;

class ReadingLinks{
 on=$state((()=>{try{return localStorage.getItem(KEY)!=='0';}catch{return true;}})());
 set(on:boolean){this.on=on;try{localStorage.setItem(KEY,on?'1':'0');}catch{/* private mode */}}
}
export const readingLinks=new ReadingLinks();

export const mentionHref=(m:ReadingMention)=>courseHref(m.projectId,'read','ref/'+encodeURIComponent(m.sourceId)+'/p/'+((m.pageIndex??0)+1));

/** The links of one paragraph, by paragraph id; `here` is the week of the transcript. */
export function mentionLinks(mentions:ReadingMention[],here:string):Map<string,TextLink[]>{
 const out=new Map<string,TextLink[]>();
 for(const m of mentions){
  const href=mentionHref(m),other=m.projectId!==here;
  const link:TextLink={start:m.start,end:m.end,href,title:'参考文献：'+m.source+'（'+KIND[m.kind]+(other?'，在本课程的另一周':'')+'）· 点击打开双语阅读',go:event=>{
   // Ctrl/⌘/Shift/middle click keep their usual meaning.
   if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   event.preventDefault();
   if(m.key)citations.showParagraph(m.sourceId,m.key,m.excerpt);
   citations.remember({hash:location.hash,label:'讲稿',sourceId:m.sourceId,scroll:-1});
   router.go(href);
  }};
  const list=out.get(m.paragraphId);if(list)list.push(link);else out.set(m.paragraphId,[link]);
 }
 return out;
}
