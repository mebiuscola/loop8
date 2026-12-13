// Status of each readable material, in the six status words (docs/IA-PROPOSAL.md §2).
import type {CoursewareReader,Project,ReferenceReader,SourceFile} from './api';
import type {StatusKind} from './status';
import {referenceReason,taskDisplay,taskIssue} from './status';
import {preparationFor} from './task-controls';

export interface MaterialStatus{kind:StatusKind;text:string;}

/** A short, plain reason for a failed task (the full message stays in the task panel). */
function reason(error?:string){
 if(!error)return '';
 if(/content_filter/.test(error))return ' · 模型过滤';
 if(/超时|timeout/i.test(error))return ' · 超时';
 if(/模型|model/i.test(error)&&/设置|配置/.test(error))return ' · 模型未设置';
 return '';
}

export function coursewareStatus(project:Project,file:SourceFile,reader?:CoursewareReader|null):MaterialStatus{
 const task=preparationFor(project,file.id);
 if(task?.status==='running')return {kind:'running',text:'导读生成中'};
 const control=taskDisplay(task);
 if(control)return control;
 if(!reader)return {kind:'idle',text:'读取中…'};
 const total=reader.pages.length,done=reader.pages.filter(p=>p.closeReading||p.paragraphs.some(x=>x.chinese)).length;
 // “原件已变更” only when the original file itself changed; otherwise other material of the week did.
 if(reader.sourceChanged)return {kind:'stale',text:'原件已变更 · 建议更新'};
 if(reader.stale)return {kind:'stale',text:'材料有变化 · 建议更新'};
 if(!reader.generated||!done){
  const issue=taskIssue(task);
  if(task&&issue)return {kind:issue,text:(issue==='stopped'?task.status==='paused'&&task.stage||'已停止':'失败'+reason(task.error))+(done?' · '+done+'/'+total+' 已保存':'')};
  return {kind:'idle',text:'未生成导读'};
 }
 if(done<total)return {kind:'stopped',text:'部分完成 · '+done+'/'+total};
 return {kind:'done',text:'已完成导读'};
}

export function referenceStatus(project:Project,file:SourceFile,reader?:ReferenceReader|null):MaterialStatus{
 const task=project.tasks?.['reference:'+file.id];
 const control=taskDisplay(task);
 if(control&&task?.status!=='running')return control;
 if(task?.status==='running'){
  const progress=task.progress||reader?.summary;
  return {kind:'running',text:(task.phase==='glossary'?'术语整理中':task.phase==='publishing'?'发布译文中':'翻译中')+(progress?' '+progress.completed+'/'+progress.total:'')};
 }
 if(!file.parsed)return file.parseStatus==='running'?{kind:'running',text:'正在解析 PDF'}:file.parseStatus==='failed'?{kind:'failed',text:'解析失败'}:{kind:'idle',text:'待解析'};
 if(!reader)return {kind:'idle',text:'读取中…'};
 const {total,completed,blocked}=reader.summary;
 if(reader.needsReparse){
  if(file.parseStatus==='running')return {kind:'running',text:'正在解析 PDF'};
  return {kind:'idle',text:'旧课件解析缺少文献原文'};
 }
 if(reader.sourceChanged)return {kind:'stale',text:'原件已变更 · 建议更新'};
 if(reader.stale)return {kind:'stale',text:'材料有变化 · 建议更新'};
 // Page breaks still to be checked by the model: “补译剩余” checks them and translates what they join.
 if(total&&completed===total)return reader.pageBreakChecks?{kind:'stopped',text:'已翻译 · '+reader.pageBreakChecks+' 处跨页段落待检查'}:{kind:'done',text:'已翻译'};
 const issue=taskIssue(task);
 if(task&&issue){
  const detail=task.endReason?referenceReason(task):issue==='stopped'&&task.status==='error'?'停止原因未记录':'';
  const outcome=task.status==='paused'&&task.stage||(issue==='stopped'?'已停止':'失败')+(detail?' · '+detail:issue==='failed'?reason(task.error):'');
  return {kind:issue,text:outcome+' · '+completed+'/'+total+' 已保存'+(blocked&&task.endReason!=='content_filter'?' · '+blocked+' 段被过滤':'')};
 }
 if(completed)return {kind:'stopped',text:'部分完成 · '+completed+'/'+total};
 return {kind:'idle',text:'未翻译'};
}

/** Render "**bold**" as strong text without ever interpreting HTML. */
export function boldParts(text:string):{text:string;bold:boolean}[]{
 return text.split(/(\*\*[^*\n]+\*\*)/g).filter(Boolean).map(part=>/^\*\*[^*\n]+\*\*$/.test(part)?{text:part.slice(2,-2),bold:true}:{text:part,bold:false});
}

/** Why parsing a PDF failed, in plain words, and whether filling in settings fixes it (review round 4). */
export function parseFailure(error?:string):{reason:string;settings:boolean}{
 const e=(error||'').trim();
 if(/MinerU[^。]*Token|Token[^。]*MinerU/i.test(e))return {reason:'没有填写 MinerU API Token，扫描版 PDF 需要它来识别文字。',settings:true};
 if(!e)return {reason:'没有留下具体原因，可以重新解析一次。',settings:false};
 const first=e.split(/(?<=[。！？.!?])\s*/)[0];
 return {reason:first.length>120?first.slice(0,118)+'…':first,settings:/设置/.test(first)};
}
