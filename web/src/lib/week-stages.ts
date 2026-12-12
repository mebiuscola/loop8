// Where a week stands in its three parts, 课前 · 课中 · 课后 (card 029; the week page uses it too).
// Worked out in the browser from the week list (GET /api/projects), which carries the saved
// pre-class question summary, the files, the classes and the tasks of each week. Nothing here calls a
// model or the server.
import type {Project,ProjectSummary,PrepSummary,Session} from './api';
import {courseHref,type Workspace} from './router.svelte';
import {taskIssue} from './status';
import {scriptStatus} from './classroom';
import {weekDiveStatus} from './deepdive';
import {weekLabel,type Course} from './courses';

export type StageKind='idle'|'running'|'done'|'failed';
export type StageName='pre'|'inClass'|'post';
export const stageNames:Record<StageName,string>={pre:'课前',inClass:'课中',post:'课后'};
export const stageWord:Record<StageKind,string>={idle:'未开始',running:'进行中',done:'已完成',failed:'有任务失败'};

export interface Stage{kind:StageKind;text:string;}
/** One thing to do, for the home page columns and the week's single next step. */
/** A step done on the week page itself (its href is the week page): what that page should do. */
export type InPage='add-files'|'add-class'|'materials';
export interface Todo{stage:StageName;weekId:string;text:string;detail:string;href:string;kind:StageKind;action?:InPage;}
export interface NextStep{text:string;href:string;action?:InPage;}
export interface WeekStages{pre:Stage;inClass:Stage;post:Stage;next:NextStep|null;todos:Todo[];date:string|null;}

type Week=ProjectSummary&Partial<Pick<Project,'prep'|'bbText'|'weekly'|'materialInputs'|'materialRevision'>>;

/** Today as YYYY-MM-DD in local time (class dates are saved that way). */
export function today(now=new Date()){
 return now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
}
/** Whole days from today to a YYYY-MM-DD date (negative: in the past). */
export function daysUntil(date:string,now=new Date()){
 const [y,m,d]=date.split('-').map(Number);
 const a=Date.UTC(y,m-1,d),b=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate());
 return Math.round((a-b)/86400000);
}
export function countdown(days:number){return days===0?'今天':days===1?'明天':days>1?'还有 '+days+' 天':-days+' 天前';}
const weekdays=['周日','周一','周二','周三','周四','周五','周六'];
/** "12 月 8 日 周二". */
export function dayText(date:string){
 const [y,m,d]=date.split('-').map(Number);
 return m+' 月 '+d+' 日 '+weekdays[new Date(y,m-1,d).getDay()];
}

/** Course notes as text: pasted, or a .md / .txt file (PDF notes are not read for 课前问题). */
export const hasCourseText=(p:Week)=>!!p.bbText?.trim()||(p.files||[]).some(f=>f.role==='bb'&&/\.(md|txt)$/i.test(f.name));
/** 课前问题's state from its summary: the same rule everywhere. */
export function prepKind(prep?:PrepSummary|null):StageKind{
 if(!prep?.total)return 'idle';
 if(prep.final>=prep.total)return 'done';
 return prep.final+prep.draft+prep.discussing>0?'running':'idle';
}
const dated=(s:Session)=>!!s.date&&/^\d{4}-\d{2}-\d{2}$/.test(s.date);
export const sessionName=(s:Session)=>s.title||s.type;

function preStage(p:Week):{stage:Stage;todo:Omit<Todo,'stage'|'weekId'>|null}{
 const materials=(p.files||[]).filter(f=>f.role==='ppt'||f.role==='reading');
 // A material's own tasks: AI parse, and the week tasks named after it (reference:<id>, pdf…:<id>).
 const issues=(f:{id:string;aiTask?:Parameters<typeof taskIssue>[0]})=>[taskIssue(f.aiTask),...Object.entries(p.tasks||{}).filter(([k])=>k.endsWith(':'+f.id)).map(([,t])=>taskIssue(t))];
 const failed=materials.some(f=>issues(f).includes('failed')||f.parseStatus==='error');
 const stopped=!failed&&materials.some(f=>issues(f).includes('stopped'));
 const prep:PrepSummary|undefined=p.prep||undefined;
 const prepHref=courseHref(p.id,'prep');
 if(prep?.total){
  const text='课前问题 '+prep.final+'/'+prep.total+' 已定稿';
  if(prepKind(prep)==='done')return {stage:{kind:failed?'failed':'done',text},todo:null};
  const started=prepKind(prep)==='running';
  return {stage:{kind:failed?'failed':started?'running':'idle',text},todo:{text:'完成课前问题',detail:text,href:prepHref,kind:started?'running':'idle'}};
 }
 // Course notes count only as text (pasted, or a .md / .txt file): the same rule as 课前问题.
 if(!materials.length&&!hasCourseText(p))
  return {stage:{kind:'idle',text:'还没有材料'},todo:{text:'添加课件或参考文献',detail:'还没有材料',href:courseHref(p.id,'overview'),kind:'idle',action:'add-files'}};
 const text=materials.length?'材料 '+materials.length+' 份':'已有课程说明';
 if(failed)return {stage:{kind:'failed',text:text+' · 有解析失败'},todo:{text:'处理解析失败的材料',detail:text,href:courseHref(p.id,'overview'),kind:'failed',action:'materials'}};
 if(stopped)return {stage:{kind:'running',text:text+' · 有解析停在半路'},todo:{text:'继续解析材料',detail:text,href:courseHref(p.id,'overview'),kind:'running',action:'materials'}};
 return {stage:{kind:'done',text},todo:null};
}

function classStage(p:Week,now:Date):{stage:Stage;todos:Omit<Todo,'stage'|'weekId'>[]}{
 const sessions=p.sessions||[];
 if(!sessions.length)return {stage:{kind:'idle',text:'还没有课堂'},todos:[]};
 const held=sessions.filter(s=>!dated(s)||daysUntil(s.date!,now)<=0);
 const missing=held.filter(s=>!s.srtId);
 const withSrt=sessions.filter(s=>s.srtId).length;
 const todos=missing.map(s=>({text:sessionName(s)+' · 缺字幕',detail:s.date?dayText(s.date)+' 上课':'',href:courseHref(p.id,'class',s.id),kind:'idle' as StageKind}));
 const text=withSrt===sessions.length?'字幕已齐':'字幕 '+withSrt+'/'+sessions.length;
 if(withSrt===sessions.length)return {stage:{kind:'done',text},todos};
 return {stage:{kind:withSrt||held.length?'running':'idle',text:held.length?text:'还没上课'},todos};
}

function postStage(p:Week):{stage:Stage;todos:Omit<Todo,'stage'|'weekId'>[]}{
 const project=p as Project;
 const sessions=p.sessions||[];
 const scripts=sessions.map(s=>({s,status:scriptStatus(project,s)}));
 const todos:Omit<Todo,'stage'|'weekId'>[]=[];
 for(const {s,status} of scripts){
  if(!s.srtId||status.kind==='done'||status.kind==='running')continue;
  // A script that exists (outdated, or an unfinished regeneration) is updated, not generated.
  const verb=s.generation?'更新':'生成';
  todos.push({text:verb+'「'+sessionName(s)+'」讲稿',detail:sessionName(s)+' · '+status.text,href:courseHref(p.id,'class',s.id),kind:status.kind==='failed'?'failed':'idle'});
 }
 const ready=sessions.filter(s=>!!s.generation).length;
 const week=weekDiveStatus(project);
 const weekMade=!!p.weekly?.generation;
 const failed=scripts.some(x=>x.status.kind==='failed')||week.kind==='failed';
 const running=scripts.some(x=>x.status.kind==='running')||week.kind==='running';
 // Suggested once some class has a script and no class with subtitles still waits for its script.
 // A class without subtitles does not hold it back (the week Deep Dive lets the user pick classes).
 const waiting=sessions.some(s=>s.srtId&&!s.generation);
 if(ready&&!waiting&&week.kind!=='done'&&week.kind!=='running')
  todos.push({text:(weekMade?'更新':'生成')+'整周 Deep Dive',detail:weekMade?'整周 Deep Dive · '+week.text:ready+' 节课讲稿已齐',href:courseHref(p.id,'deepdive'),kind:week.kind==='failed'?'failed':'idle'});
 if(week.kind==='done')return {stage:{kind:'done',text:'整周 Deep Dive 已生成'},todos};
 if(weekMade&&week.kind!=='running')return {stage:{kind:failed?'failed':'running',text:'整周 Deep Dive 待更新'},todos};
 if(!sessions.length)return {stage:{kind:'idle',text:'未开始'},todos};
 const text='讲稿 '+ready+'/'+sessions.length;
 return {stage:{kind:failed?'failed':running||ready?'running':'idle',text},todos};
}

export function weekStages(p:Week,now=new Date()):WeekStages{
 const pre=preStage(p),inClass=classStage(p,now),post=postStage(p);
 const todos:Todo[]=[
  ...(pre.todo?[{...pre.todo,stage:'pre' as StageName,weekId:p.id}]:[]),
  ...inClass.todos.map(t=>({...t,stage:'inClass' as StageName,weekId:p.id})),
  ...post.todos.map(t=>({...t,stage:'post' as StageName,weekId:p.id})),
 ];
 // The one next step: the first unfinished thing in class order (no classes yet: add one).
 let next:NextStep|null=todos[0]?{text:todos[0].text,href:todos[0].href,action:todos[0].action}:null;
 if(!next&&!(p.sessions||[]).length)next={text:'添加一节课',href:courseHref(p.id,'overview'),action:'add-class'};
 const dates=(p.sessions||[]).filter(dated).map(s=>s.date!).sort();
 return {pre:pre.stage,inClass:inClass.stage,post:post.stage,next,todos,date:dates[0]??null};
}

/** The latest class on or before today across weeks (YYYY-MM-DD), or null. */
export function lastClassDate(weeks:Week[],now=new Date()){
 let best:string|null=null;
 for(const w of weeks)for(const s of w.sessions||[])if(dated(s)&&daysUntil(s.date!,now)<=0&&(!best||s.date!>best))best=s.date!;
 return best;
}

/** The class day to show for a week: the next one from today, else the last one held. */
export function weekClassDay(p:Week,now=new Date()):string|null{
 const dates=(p.sessions||[]).filter(dated).map(s=>s.date!).sort();
 return dates.find(d=>daysUntil(d,now)>=0)??dates.at(-1)??null;
}

/** Next class across all weeks: the soonest dated class from today on. */
export function nextClass(weeks:Week[],now=new Date()){
 let best:{week:Week;session:Session;days:number}|null=null;
 for(const week of weeks)for(const session of week.sessions||[]){
  if(!dated(session))continue;
  const days=daysUntil(session.date!,now);
  if(days>=0&&(!best||days<best.days))best={week,session,days};
 }
 return best;
}

/** "Debate · W4 · Rhetoric" style label. */
export function placeLabel(week:Week,courses:Course[]){
 const course=courses.find(c=>c.id===week.courseId)?.name;
 return (course?course+' · ':'')+weekLabel(week);
}

/** Weeks that count as "this week" for a course: the newest week, and an earlier one still open. */
export function currentWeeks(weeks:Week[],now=new Date()){
 const byCourse=new Map<string,Week[]>();
 for(const w of weeks){const key=w.courseId||'';(byCourse.get(key)??byCourse.set(key,[]).get(key)!).push(w);}
 const out:Week[]=[];
 for(const list of byCourse.values()){
  list.sort((a,b)=>(b.week??0)-(a.week??0)||String(b.created||'').localeCompare(String(a.created||'')));
  // Weeks whose classes fall within the last two weeks or the coming week, else just the newest.
  const near=list.filter(w=>(w.sessions||[]).some(s=>dated(s)&&daysUntil(s.date!,now)>=-14&&daysUntil(s.date!,now)<=7));
  for(const w of near.length?near:list.slice(0,1))out.push(w);
 }
 return out;
}

export type {Week as StageWeek};
export const workspaceName:Record<Workspace,string>={overview:'本周',prep:'课前问题',read:'阅读',class:'课堂',deepdive:'Deep Dive'};
