import type {ProjectSummary,Task} from './api';
// @ts-expect-error Node's native TypeScript loader needs the extension in the acceptance tests.
import {taskEntries,taskLabel,taskWord} from './status.ts';

export {taskWord};
export type ControlAction='cancel-queue'|'pause'|'cancel'|'resume';
export const controls:Record<ControlAction,string>={'cancel-queue':'取消排队',pause:'暂停',cancel:'取消',resume:'继续'};

export function taskActions(task?:Pick<Task,'status'>,{pausable=true}={}):('start'|ControlAction)[]{
 switch(task?.status){
  case 'queued':return ['cancel-queue'];
  case 'running':return pausable?['pause','cancel']:['cancel'];
  case 'paused':return ['resume','cancel'];
  default:return ['start'];
 }
}

export const isActive=(task?:Pick<Task,'status'>)=>task?.status==='queued'||task?.status==='running'||task?.status==='paused';
export const isPausable=(key:string)=>key!=='reading'&&!key.startsWith('reading:');

export function usesResource(task:Task,resource:string){
 const resources=task.resources;
 return !!resources&&(resources.reads.includes(resource)||resources.writes.includes(resource));
}

export function blockers(project:Pick<ProjectSummary,'tasks'|'files'>,resources:string[]){
 return taskEntries(project).filter(([,task])=>isActive(task)&&resources.some(resource=>usesResource(task,resource)))
 .map(([key,task])=>({key,status:task.status})).sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
}

export function preparationFor(project:ProjectSummary,sourceId:string){
 const task=project.tasks?.preparation;
 return task&&(!task.resources||usesResource(task,'material:'+sourceId))?task:undefined;
}

export function lockText(project:Pick<ProjectSummary,'tasks'|'files'|'sessions'>,resources:string[]){
 const locks=blockers(project,resources);
 return locks.length?locks.map(({key,status})=>{
  const {action,target}=taskLabel(key,project);
  return '「'+[action,target].filter(Boolean).join(' · ')+'」使用中（'+taskWord({status})+'）';
 }).join('、'):null;
}

/** Older projects can store the most recent PDF parse under an unqualified key. */
export function pdfTaskKey(project:ProjectSummary,sourceId:string){
 const key='reading:'+sourceId,legacy=project.tasks?.reading;
 if(!isActive(project.tasks?.[key])&&isActive(legacy)&&(legacy?.request?.sourceId||project.job?.sourceId)===sourceId)return 'reading';
 return key;
}

export function taskStage(task?:Task){
 return task?.stage&&task.stage!==taskWord(task)?task.stage:'';
}
