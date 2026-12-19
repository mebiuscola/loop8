// @ts-expect-error Node's native TypeScript loader needs the extension in the acceptance tests.
import {sessionTitle} from './session-title.ts';
// 我的笔记: types and the rules for finding a note's place again in the current text
// (docs/tasks/015-my-notes.md). Pure functions, also used by test/notes.test.mjs.

export type NoteSide='original'|'translation';
export type NoteColor='yellow'|'green'|'blue'|'pink';
export interface QuoteMark{quote?:string;prefix?:string;suffix?:string;}
export type NoteAnchor=
 ({type:'ppt';sourceId:string;sourceHash?:string;pageIndex:number;paragraph:number;side:NoteSide}&QuoteMark)|
 ({type:'reading';sourceId:string;sourceHash?:string;key:string;pageIndex:number|null;side:NoteSide}&QuoteMark)|
 ({type:'session';sessionId:string;srtId?:string;atMs:number;side?:NoteSide}&QuoteMark)|
 {type:'source';sourceId:string}|{type:'week'};
export interface Note{id:string;kind:'highlight'|'note';text:string;color:NoteColor;anchor:NoteAnchor;created:string;updated:string;}

export const NOTE_COLORS:{id:NoteColor;label:string}[]=[{id:'yellow',label:'黄'},{id:'green',label:'绿'},{id:'blue',label:'蓝'},{id:'pink',label:'粉'}];
export const CONTEXT=30;   // characters kept before and after the marked words

/** Where `mark.quote` is in `text`; when it is there more than once, the words around it decide. */
export function findQuote(text:string,mark:QuoteMark):{start:number;end:number}|null{
 const q=mark.quote;if(!q)return null;
 let best:{start:number;score:number}|null=null;
 for(let at=text.indexOf(q);at>=0;at=text.indexOf(q,at+1)){
  let score=0;
  const before=mark.prefix||'',after=mark.suffix||'';
  for(let i=1;i<=before.length&&text[at-i]===before[before.length-i];i++)score++;
  for(let i=0;i<after.length&&text[at+q.length+i]===after[i];i++)score++;
  if(!best||score>best.score)best={start:at,score};
 }
 return best?{start:best.start,end:best.start+q.length}:null;
}

/** One side (original or translation) of one paragraph as currently shown. */
export interface Target{para:string;side:NoteSide;text:string;}
export interface Placed{note:Note;para:string;side?:NoteSide;start:number;end:number;status:'found'|'moved';}

/**
 * Puts each note where its words are now. `home` names the paragraph the note was written on
 * (null: none of these). Marked words are looked for there first, then in the nearest other
 * paragraphs on the same side. A note whose words or paragraph are gone is returned in `lost`,
 * never dropped; with keepAtHome (class notes, which have their moment) it stays at home instead.
 */
export function placeNotes(notes:Note[],targets:Target[],home:(n:Note)=>string|null,{keepAtHome=false}:{keepAtHome?:boolean}={}):{placed:Placed[];lost:Note[]}{
 const paras:string[]=[];for(const t of targets)if(!paras.includes(t.para))paras.push(t.para);
 const placed:Placed[]=[],lost:Note[]=[];
 for(const note of notes){
  const a=note.anchor as QuoteMark&{side?:NoteSide},at=home(note),homeIndex=at===null?-1:paras.indexOf(at);
  if(!a.quote){
   if(homeIndex>=0)placed.push({note,para:at!,start:-1,end:-1,status:'found'});else lost.push(note);
   continue;
  }
  const side=a.side||'original';
  const order=paras.map((p,i)=>({p,i})).sort((x,y)=>homeIndex<0?x.i-y.i:Math.abs(x.i-homeIndex)-Math.abs(y.i-homeIndex)||x.i-y.i).map(x=>x.p);
  let done=false;
  for(const para of order){
   const target=targets.find(t=>t.para===para&&t.side===side);if(!target)continue;
   const hit=findQuote(target.text,a);if(!hit)continue;
   placed.push({note,para,side,...hit,status:para===at?'found':'moved'});done=true;break;
  }
  if(done)continue;
  if(keepAtHome&&homeIndex>=0)placed.push({note,para:at!,start:-1,end:-1,status:'moved'});
  else lost.push(note);
 }
 return {placed,lost};
}

/** Marks for one paragraph side, sorted and without overlaps (an earlier mark wins the overlap). */
export function marksFor(placed:Placed[],para:string,side:NoteSide){
 const list=placed.filter(p=>p.para===para&&p.side===side&&p.start>=0).sort((a,b)=>a.start-b.start||b.end-a.end);
 const out:Placed[]=[];let end=-1;
 for(const p of list){if(p.start>=end){out.push(p);end=p.end;}else if(p.end>end){out.push({...p,start:end});end=p.end;}}
 return out;
}

/** The text split at the marks: plain parts and marked parts. */
export function segments(text:string,marks:Placed[]){
 const out:{text:string;mark?:Placed}[]=[];let at=0;
 for(const m of marks){if(m.start>at)out.push({text:text.slice(at,m.start)});out.push({text:text.slice(m.start,m.end),mark:m});at=m.end;}
 if(at<text.length)out.push({text:text.slice(at)});
 return out;
}

export const clock=(ms:number)=>{const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60;return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(r).padStart(2,'0');};

/** The session paragraph a moment belongs to: the one it falls in, else the last one before it. */
export function paragraphAt(paragraphs:{startMs:number;endMs:number}[],ms:number){
 let index=-1;
 for(let i=0;i<paragraphs.length;i++){if(paragraphs[i].startMs<=ms)index=i;else break;}
 return Math.max(0,index);
}

/** Where a note is, in words (same wording as the server's export, lib/notes.mjs noteWhere). */
export function noteWhere(p:{files:{id:string;name:string}[];sessions:{id:string;type:string;title:string}[]},a:NoteAnchor){
 const file='sourceId' in a?p.files.find(f=>f.id===a.sourceId):undefined;
 const side='side' in a&&a.side?(a.side==='translation'?'译文':'原文'):'';
 if(a.type==='week')return '本周';
 if(a.type==='source')return file?.name||'已删除的材料';
 if(a.type==='ppt')return [file?.name||'已删除的课件','第 '+(a.pageIndex+1)+' 页',side].filter(Boolean).join(' · ');
 if(a.type==='reading')return [file?.name||'已删除的文献',a.pageIndex===null?'页码未提供':'PDF 第 '+(a.pageIndex+1)+' 页',side].filter(Boolean).join(' · ');
 const s=p.sessions.find(s=>s.id===a.sessionId);
 return [s?sessionTitle(s):'已删除的课堂',clock(a.atMs),side].filter(Boolean).join(' · ');
}

/** Which notes a Deep Dive read (same rule as lib/notes.mjs notesKey), to tell whether they changed since. */
export function notesKey(notes:Note[]){
 let h=0x811c9dc5;
 for(const c of notes.map(n=>n.id+'@'+n.updated).sort().join('|')){h^=c.charCodeAt(0);h=Math.imul(h,0x01000193)>>>0;}
 return notes.length+':'+h.toString(16);
}
