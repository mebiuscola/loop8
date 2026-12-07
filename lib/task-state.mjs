export function taskJob(key){
 const [kind,id]=key.split(/:(.*)/s);
 switch(kind){
  case 'script':return {mode:'session',sessionId:id};
  case 'analysis':return {mode:'analysis',sessionId:id};
  case 'transcribe':return {mode:'transcribe',sessionId:id};
  case 'reference':return {mode:'reference',sourceId:id};
  case 'reading':return id?{mode:'reading',sourceId:id}:{mode:'reading'};
  case 'preparation':
  case 'week':return {mode:kind};
 }
}

const endedStatus=new Map([
 ['complete','done'],['partial','partial'],['error','error'],
 ['paused','interrupted'],['cancelled','interrupted'],['interrupted','interrupted']
]);
function timeOf(value){
 const time=Date.parse(value);
 return Number.isNaN(time)?-Infinity:time;
}

export function syncWeekState(project){
 if(!project||project.deletionPending||project.weekDeletionPending)return project;
 let running,ended,runningTime=-Infinity,endedTime=-Infinity;
 for(const [key,task] of Object.entries(project.tasks||{})){
  if(task.status==='running'){
   const time=timeOf(task.started);
   if(time>=runningTime){running=[key,task];runningTime=time;}
  }else if(endedStatus.has(task.status)){
   const time=timeOf(task.finished||task.paused||task.started);
   if(time>=endedTime){ended=[key,task];endedTime=time;}
  }
 }
 const selected=running||ended;
 if(!selected)return project;
 const [key,task]=selected;
 project.status=running?'running':endedStatus.get(task.status);
 project.stage=task.stage||'';
 project.error=running?'':task.error||'';
 project.warnings=task.warnings||[];
 project.job=taskJob(key);
 return project;
}

export function pauseTask(task,now){
 Object.assign(task,{status:'paused',endReason:'service_interrupted',paused:now,stage:'服务重启时已暂停，可继续'});
 return task;
}

export function pauseInterruptedTasks(project,now){
 let count=0;
 for(const task of Object.values(project.tasks||{})){
  if(task.status!=='running')continue;
  pauseTask(task,now);
  count++;
 }
 return count;
}
