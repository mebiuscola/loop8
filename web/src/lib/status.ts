// @ts-expect-error Node's native TypeScript loader needs the extension in the acceptance tests.
import {sessionTitle} from './session-title.ts';
// The six status words used everywhere (docs/IA-PROPOSAL.md §2).
import type {ProjectSummary,Task,TaskRun} from './api';

export type StatusKind='idle'|'running'|'stopped'|'failed'|'done'|'stale';
export const statusWord:Record<StatusKind,string>={idle:'未开始',running:'进行中',stopped:'已停止',failed:'失败',done:'已完成',stale:'已过期'};

const STOPPED=/已停止|已取消|可以继续|可继续/;

export function taskStatus(task:Task):StatusKind{
 if(task.status==='running')return 'running';
 if(task.status==='complete')return 'done';
 if(['partial','interrupted','paused','cancelled','stopped'].includes(task.status)||['user_stopped','service_interrupted','observer_disconnected','queue_cancelled'].includes(task.endReason||''))return 'stopped';
 if(task.status==='error')return STOPPED.test(task.error||'')?'stopped':'failed';
 return 'idle';
}

export function taskWord(task?:Pick<Task,'status'>){
 switch(task?.status){
  case 'queued':return '排队中';
  case 'running':return '进行中';
  case 'paused':return '已暂停';
  case 'cancelled':return '已取消';
  default:return '';
 }
}

/** Display text for the states with task controls or an explicit cancellation. */
export function taskDisplay(task?:Task){
 const text=taskWord(task);
 return task&&text?{kind:taskStatus(task),text}:null;
}

export function taskIssue(task?:Task){
 if(!task)return null;
 const kind=taskStatus(task);
 return kind==='stopped'||kind==='failed'?kind:null;
}

/** One dot per course in the sidebar: running beats problems beats ready. */
export function taskEntries(p:Pick<ProjectSummary,'tasks'|'files'>):[string,Task][]{
 return [...Object.entries(p.tasks||{}),...(p.files||[]).flatMap((f):[string,Task][]=>f.aiTask?[['ai:'+f.id,f.aiTask]]:[])];
}

export function courseStatus(p:ProjectSummary,dismissed:(key:string,task:Task)=>boolean=()=>false):'running'|'attention'|'ready'{
 const tasks=taskEntries(p);
 if(p.status==='running'||tasks.some(([,t])=>t.status==='running'||t.status==='queued'))return 'running';
 if(tasks.some(([k,t])=>taskIssue(t)&&!dismissed(k,t)))return 'attention';
 return 'ready';
}

const referenceEndReason:Record<string,string>={
 complete:'已完成',content_filter:'部分段落被模型过滤',user_stopped:'手动停止',service_interrupted:'服务中断',
 observer_disconnected:'网页查询中断',queue_cancelled:'已取消排队',user_cancelled:'手动取消',user_paused:'手动暂停',start_failed:'排队的翻译未能启动',
 timeout:'模型请求超时',rate_limit:'模型请求被限流',quota:'模型额度不足',auth:'模型登录或授权失效',
 configuration:'模型配置有误',transport:'模型连接中断',response:'模型回复未通过检查',failed:'翻译未能完成'
};
export function referenceReason(task:TaskRun & {error?:string}){
 if(task.endReason&&referenceEndReason[task.endReason])return referenceEndReason[task.endReason];
 if(task.status==='complete')return '已完成';
 if(task.status==='partial')return '部分完成';
 if(/content_filter|recitation/i.test(task.error||''))return '模型过滤';
 if(/超时|timeout/i.test(task.error||''))return '模型请求超时';
 return taskStatus(task)==='stopped'?'停止原因未记录':'失败原因未记录';
}

export const referencePhase:Record<NonNullable<TaskRun['phase']>,string>={
 starting:'准备翻译',glossary:'术语整理',translation:'正文翻译',publishing:'发布译文'
};

const modeLabel:Record<string,string>={transcribe:'录音识别',preparation:'课件导读',reading:'文献解析',reference:'文献翻译',script:'讲稿',analysis:'本节 Deep Dive',week:'整周 Deep Dive',ai:'AI 解析'};

/** Human label for a task key such as "script:<sessionId>" or "reference:<fileId>". */
export function taskLabel(key:string,project?:Pick<ProjectSummary,'files'|'sessions'>):{action:string;target:string}{
 const [mode,ref]=key.split(/:(.*)/s);
 const action=modeLabel[mode]||mode;
 if(!ref||!project)return {action,target:''};
 const file=project.files?.find(f=>f.id===ref),session=project.sessions?.find(s=>s.id===ref);
 return {action,target:file?.name||(session?sessionTitle(session):'')||''};
}

/** The state alone, for a list's status column and the matching toolbar badge (design review round 2):
 * the first part of "材料有变化 · 建议更新", and "建议更新" for "新增《…》 · 建议更新". */
export function shortStatus(text:string):string{return /^新增《/.test(text)?'建议更新':text.split(' · ')[0];}
