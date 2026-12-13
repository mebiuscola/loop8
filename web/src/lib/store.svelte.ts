// The single place that keeps course data fresh (docs/API.md “重做前端时需要留意” 1 and 2).
// The server announces every course change on one event stream (GET /api/events); the page then
// reloads only what changed. A slow refresh remains as a safety net, and while the stream is down
// the page falls back to polling as before.
import {api,ApiError,type Course,type Project,type ProjectSummary,type Task} from './api';
import {courseStatus,taskStatus,taskLabel,taskEntries,type StatusKind} from './status';
import {isActive,type ControlAction} from './task-controls';

export interface TaskRow{courseId:string;courseName:string;key:string;action:string;target:string;kind:StatusKind;time?:string;task:Task;}

const CACHED=12;
const FAST=3000,SLOW=15000,SAFETY=60000,SETTLE=250;
// “知道了” is stored on the task by the server (task.dismissed) so every device agrees. It records
// which run was acknowledged (same rule as the server's taskRun): a later failed run shows again.
const runOf=(task:Task)=>String(task.finished||task.paused||task.started||'')+'|'+(task.error||'');
// Acknowledgements kept in this browser by an earlier version; moved to the server once.
const OLD_DISMISSED_KEY='classroom.next.dismissedTasks';
const taskCommands:Record<ControlAction,(courseId:string,key:string)=>Promise<Project>>={
 'cancel-queue':api.queueCancel,
 cancel:api.taskCancel,
 pause:api.taskPause,
 resume:api.taskResume,
};

class Store{
 projects=$state<ProjectSummary[]>([]);
 courses=$state<Course[]>([]);
 loaded=$state(false);
 connectionError=$state('');
 current=$state<Project|null>(null);
 currentError=$state('');
 /** The week that was on screen before the one now opening; kept so the page never goes blank between weeks. */
 previous=$state<Project|null>(null);
 // Weeks loaded recently, so a week seen before opens at once (then refreshes) instead of waiting.
 private cache=new Map<string,Project>();
 private prefetching=new Set<string>();
 // Resolves once a course list has been stored (a newer request may replace an older one's answer).
 private listed!:()=>void;
 private firstList=new Promise<void>(r=>this.listed=r);
 private pending=$state<Record<string,{action:ControlAction;status:string;runId?:string}>>({});
 private listLoads=0;
 private currentId:string|null=null;
 private timer:ReturnType<typeof setTimeout>|undefined;
 private ticks=0;      // only the newest polling round schedules the next one
 private loads=0;      // only the newest course request may replace `current`
 private events:EventSource|null=null;
 private settle:ReturnType<typeof setTimeout>|undefined;
 /** True while the server's event stream is connected. */
 live=$state(false);

 get anyRunning(){return this.projects.some(p=>courseStatus(p)==='running');}

 /** The sidebar dot of a course; acknowledged failures no longer ask for attention. */
 courseState(p:ProjectSummary){return courseStatus(p,(key,task)=>this.isDismissed(p.id,key,task));}
 isDismissed(_courseId:string,_key:string,task:Task){return !!task.dismissed&&task.dismissed===runOf(task);}
 async dismiss(row:TaskRow){await api.taskDismiss(row.courseId,row.key);await this.refresh();}

 taskPending(courseId:string,key:string,task:Task){
  const pending=this.pending[JSON.stringify([courseId,key])];
  return pending?.status===task.status&&pending.runId===task.runId?pending.action:null;
 }

 async controlTask(courseId:string,key:string,task:Task,action:ControlAction){
  const id=JSON.stringify([courseId,key]),previous=this.pending[id];
  if(previous&&this.taskPending(courseId,key,task)&&!(previous.action==='pause'&&action==='cancel'))return;
  const next={action,status:task.status,runId:task.runId};
  this.pending[id]=next;
  try{
   await taskCommands[action](courseId,key);
   await this.refresh();
  }catch(error){
   // If cancelling a pause failed, the pause request may still be settling.
   if(this.pending[id]?.action===action){if(previous)this.pending[id]=previous;else delete this.pending[id];}
   throw error;
  }
 }

 start(){this.connect();this.tick().then(()=>this.moveOldDismissals());}

 /** Listens to the server's change announcements; reconnects by itself (EventSource). */
 private connect(){
  if(typeof EventSource==='undefined')return;
  const events=new EventSource(api.eventsUrl());this.events=events;
  events.onopen=()=>{const was=this.live;this.live=true;if(!was)this.soon();};   // catch up on anything missed while away
  events.onerror=()=>{this.live=false;};
  events.onmessage=e=>{
   let event:{type?:string;id?:string}={};try{event=JSON.parse(e.data);}catch{return;}
   if(event.type==='list'||event.type==='course')this.soon();
  };
 }
 /** Several changes in a row (a task saving its progress) lead to one reload. */
 private soon(){clearTimeout(this.settle);this.settle=setTimeout(()=>this.tick(),SETTLE);}

 private async moveOldDismissals(){
  await this.firstList;
  let old:Record<string,string>={};try{old=JSON.parse(localStorage.getItem(OLD_DISMISSED_KEY)||'{}');}catch{return;}
  for(const [k,run] of Object.entries(old)){
   const [id,...rest]=k.split('|'),key=rest.join('|'),task=this.projects.find(p=>p.id===id)?.tasks?.[key];
   if(task&&runOf(task)===run&&!task.dismissed)await api.taskDismiss(id,key).catch(()=>{});
  }
  try{localStorage.removeItem(OLD_DISMISSED_KEY);}catch{/* private mode */}
 }

 async refresh(){
  const listLoad=++this.listLoads;
  // The open week is requested together with the list, not after it.
  const n=++this.loads,id=this.currentId,project=id?api.getProject(id):null;
  project?.catch(()=>{});
  try{
   const [projects,courses]=await Promise.all([api.listProjects(),api.listCourses()]);
   if(listLoad===this.listLoads){
    this.projects=projects;this.courses=courses;this.connectionError='';this.listed();
    for(const id of Object.keys(this.pending)){
     const [courseId,key]=JSON.parse(id);
     const project=projects.find(p=>p.id===courseId);
     const task=project&&taskEntries(project).find(([k])=>k===key)?.[1];
     if(!task||!this.taskPending(courseId,key,task))delete this.pending[id];
    }
   }
  }catch(e){if(listLoad===this.listLoads)this.connectionError=e instanceof ApiError?e.message:String(e);}
  this.loaded=true;
  // A response that arrives after the user opened another course (or after a newer request)
  // is dropped: the page must never show, or act on, a course other than the one in the address.
  if(id&&project){
   try{const p=await project;this.remember(p);if(n===this.loads&&id===this.currentId){this.current=p;this.currentError='';this.previous=null;}}
   catch(e){if(e instanceof ApiError&&e.status===404)this.cache.delete(id);if(n===this.loads&&id===this.currentId){this.currentError=e instanceof ApiError&&e.status===404?'找不到这一周，可能已被删除。':(e as Error).message;this.previous=null;}}
  }
 }

 private remember(p:Project){
  this.cache.delete(p.id);this.cache.set(p.id,p);
  while(this.cache.size>CACHED)this.cache.delete(this.cache.keys().next().value!);
 }

 /** Load a week ahead of time (the pointer rests on its link), so opening it shows no wait. */
 prefetch(id:string){
  if(id===this.currentId||this.cache.has(id)||this.prefetching.has(id))return;
  this.prefetching.add(id);
  api.getProject(id).then(p=>{if(!this.cache.has(id))this.remember(p);}).catch(()=>{}).finally(()=>this.prefetching.delete(id));
 }

 private async tick(){
  clearTimeout(this.timer);
  const n=++this.ticks;
  await this.refresh();
  if(n!==this.ticks)return;   // a newer round started meanwhile and keeps the one polling loop
  // With the event stream, only a slow safety refresh; without it, poll as before.
  this.timer=setTimeout(()=>this.tick(),this.live?SAFETY:this.anyRunning?FAST:SLOW);
 }

 /** Switch the course whose full object is kept fresh. */
 async open(id:string|null){
  if(id===this.currentId)return;
  // Keep the week on screen until the next one is ready; one seen before is shown straight away.
  this.previous=id?this.current??this.previous:null;
  this.currentId=id;this.current=(id&&this.cache.get(id))||null;this.currentError='';
  if(this.current)this.previous=null;
  if(id)await this.tick();
 }

 /** Active and unacknowledged tasks, plus completions from the last day. */
 get tasks():TaskRow[]{
  const rows:TaskRow[]=[],dayAgo=Date.now()-86400000;
  for(const p of this.projects){
   for(const [key,task] of taskEntries(p)){
    const kind=taskStatus(task),time=task.finished||task.paused||task.started||task.queued;
    if(kind==='done'&&(!time||Date.parse(time)<dayAgo))continue;
    if((kind==='failed'||kind==='stopped')&&this.isDismissed(p.id,key,task))continue;
    const {action,target}=taskLabel(key==='reading'?'reading:'+(task.request?.sourceId||p.job?.sourceId||''):key,p);
    rows.push({courseId:p.id,courseName:p.name,key,action,target,kind,time,task});
   }
  }
  const order:Record<StatusKind,number>={running:0,failed:1,stopped:2,stale:3,idle:4,done:5};
  const priority=(row:TaskRow)=>isActive(row.task)?(row.task.status==='running'?0:row.task.status==='queued'?1:2):3+order[row.kind];
  return rows.sort((a,b)=>priority(a)-priority(b)||String(b.time).localeCompare(String(a.time)));
 }
}

export const store=new Store();
