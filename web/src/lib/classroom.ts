// Status of each class (session) and its transcript, in the six status words (docs/IA-PROPOSAL.md §2).
import type {Project,Session,TranscriptParagraph} from './api';
import {taskIssue,type StatusKind} from './status';

export interface ClassStatus{kind:StatusKind;text:string;}

/**
 * Same freshness rule as lib/workflow.mjs scriptState: a lecture script follows only its own subtitles
 * (they are the only source of what was said; materials only help correct terms), 2026-11-24.
 */
export function scriptStale(_project:Project,s:Session){
 return !!s.generation&&s.outputRevision!==s.revision;
}

export function scriptStatus(project:Project,s:Session):ClassStatus{
 const task=project.tasks?.['script:'+s.id];
 const issue=taskIssue(task);
 if(task?.status==='running')return {kind:'running',text:'讲稿生成中'};
 if(!s.srtId)return {kind:'idle',text:'等待字幕'};
 if(s.generation){
  if(scriptStale(project,s))return {kind:'stale',text:'字幕已更换 · 建议更新讲稿'};
  // The last run failed or stopped, e.g. a regeneration: say so; the earlier script stays readable.
  if(task&&issue)return {kind:issue,text:(issue==='stopped'?task.stage&&task.status==='paused'?task.stage:'上次生成已停止':'上次生成失败'+(/content_filter/.test(task.error||'')?' · 模型过滤':''))+' · 仍显示之前的讲稿'};
  return {kind:'done',text:'讲稿已就绪'};
 }
 if(task&&issue)return {kind:issue,text:issue==='stopped'?task.status==='paused'&&task.stage||'已停止 · 可继续':'失败'+(/content_filter/.test(task.error||'')?' · 模型过滤':'')};
 return {kind:'idle',text:'未生成讲稿'};
}

export const speakerLabel:Record<TranscriptParagraph['speaker'],string>={Lecturer:'讲师',Student:'学生','Unclear speaker':'不确定'};
/** Class types in the interface; the data keeps the English values. */
export const sessionTypeLabel:Record<string,string>={Lecture:'讲座',Seminar:'研讨',Other:'其他'};
/** A class as the interface names it: “讲座 · 标题”. A title that already starts with its type (“Lecture One”) is shown as typed. */
export function sessionTitle(s:{type:string;title:string}){
 const type=sessionTypeLabel[s.type]||s.type,title=(s.title||'').trim();
 if(!title)return type;
 return title.toLowerCase().startsWith(s.type.toLowerCase())?title:type+' · '+title;
}

/** "mm:ss" or "h:mm:ss" from milliseconds. */
export function clock(ms:number){
 if(!Number.isFinite(ms))return '00:00';
 const t=Math.max(0,Math.floor(ms/1000)),h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=t%60;
 return (h?h+':':'')+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');
}

/**
 * Chapter headings shown in the transcript and its table of contents.
 * Same rule as the Markdown output: a new heading when the chapter changes,
 * but not more often than every three minutes.
 */
export function chapterStarts(paragraphs:TranscriptParagraph[]):Map<number,string>{
 const out=new Map<number,string>();let chapter='',at=-Infinity;
 paragraphs.forEach((p,i)=>{if(p.chapter&&p.chapter!==chapter&&(chapter===''||p.startMs-at>=180000)){out.set(i,p.chapter);chapter=p.chapter;at=p.startMs;}});
 return out;
}
