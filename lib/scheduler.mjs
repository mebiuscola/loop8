import {ACTIVE_STATUSES,conflicts,taskResources} from './task-resources.mjs';

// Admission, controls and edits share a per-week lock. Workers release it before
// doing I/O and leave a durable running record until all their writes settle.
export function weekLocks(){
 const tails=new Map();
 return {
  busy:id=>tails.has(id),
  async acquire(id){
   const previous=tails.get(id),next=Promise.withResolvers();
   tails.set(id,next.promise);
   await previous;
   return ()=>{
    if(tails.get(id)===next.promise)tails.delete(id);
    next.resolve();
   };
  }
 };
}

export function queuedTasks(tasks){
 return Object.entries(tasks).filter(([,task])=>task.status==='queued').sort(([,a],[,b])=>
  Number(!!b.resume)-Number(!!a.resume)||String(a.queued||'').localeCompare(String(b.queued||'')));
}

export function taskBlocker(project,key,record){
 const tasks=project.tasks||{};
 const queue=queuedTasks(tasks),index=queue.findIndex(([other])=>other===key);
 const ahead=index<0?[]:queue.slice(0,index);
 const inUse=Object.entries(tasks).filter(([other,task])=>key!==other&&ACTIVE_STATUSES.has(task.status)&&task.status!=='queued');
 for(const [other,task] of [...inUse,...ahead]){
  if(conflicts(record.resources,task.resources??taskResources(project,other,task.request||{})))return other;
 }
}

export function taskController(){
 const stop=new AbortController(),cancel=new AbortController();
 return {
  signal:stop.signal,requestSignal:cancel.signal,
  pause(){stop.abort(Object.assign(Error('任务已暂停，可继续。'),{code:'user_paused',category:'task_paused'}));},
  cancel(code='user_cancelled'){
   const error=Object.assign(Error(code==='service_interrupted'?'服务中断':'任务已取消。'),{code});
   cancel.abort(error);stop.abort(error);
  }
 };
}
