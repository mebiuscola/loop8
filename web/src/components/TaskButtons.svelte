<script lang="ts">
 import ErrorNote from './ErrorNote.svelte';
 import type {Task} from '../lib/api';
 import {store} from '../lib/store.svelte';
 import {controls,isPausable,taskActions,type ControlAction} from '../lib/task-controls';

 let {courseId,taskKey,task,primary=false,disabled=false}:{
  courseId:string;taskKey:string;task:Task;primary?:boolean;disabled?:boolean;
 }=$props();
 const actions=$derived(taskActions(task,{pausable:isPausable(taskKey)}).filter(a=>a!=='start'));
 const pending=$derived(store.taskPending(courseId,taskKey,task));
 let actionError=$state<{task:Task;text:string}|null>(null);

 async function control(action:ControlAction){
  actionError=null;
  const record=task;
  try{await store.controlTask(courseId,taskKey,record,action);}
  catch(error){actionError={task:record,text:(error as Error).message};}
 }
</script>

{#each actions as action (action)}
 <button class="btn" class:btn-primary={primary&&action!=='cancel'}
  disabled={disabled||!!pending&&(pending!=='pause'||action!=='cancel')} onclick={()=>control(action)}>
  {pending===action&&task.status==='running'?(action==='pause'?'正在暂停…':'正在取消…'):controls[action]}
 </button>
{/each}
{#if actionError&&actionError.task.status===task.status&&actionError.task.runId===task.runId}<ErrorNote text={actionError.text}/>{/if}
