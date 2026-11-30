<script lang="ts">
 import type {Task} from '../lib/api';
 import {referencePhase,referenceReason} from '../lib/status';

 let {task,compact=false}:{task:Task;compact?:boolean}=$props();
 let now=$state(Date.now());
 $effect(()=>{
  if(task.status!=='running'||!task.waitingSince)return;
  now=Date.now();
  const timer=setInterval(()=>{now=Date.now();},1000);
  return ()=>clearInterval(timer);
 });
 const waiting=$derived(task.waitingSince?Math.max(0,Math.floor((now-Date.parse(task.waitingSince))/1000)):0);
 const duration=$derived(waiting>=60?Math.floor(waiting/60)+' 分 '+waiting%60+' 秒':waiting+' 秒');
 const timeFormat=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const time=(value?:string)=>value&&Number.isFinite(Date.parse(value))?timeFormat.format(Date.parse(value)):'';
</script>

{#if task.status==='queued'}
 <p>{task.stage||'排队中'}</p>
{:else}
 <p>
  {task.phase?referencePhase[task.phase]+(task.status==='running'?'中':' · '):''}{task.status==='running'?(task.phase?'':task.stage||'翻译中'):referenceReason(task)}
  {#if task.progress} · {task.progress.completed}/{task.progress.total} 段已保存
   {#if task.progress.reused} · 复用 {task.progress.reused} 段{/if}
   {#if task.progress.blocked} · {task.progress.blocked} 段被过滤{/if}
  {/if}
 </p>
 {#if task.status==='running'&&task.waitingSince}<p>等待模型回复 · 已等待 {duration}</p>{/if}
 {#if task.runId&&task.models?.referenceTerms}<p>术语整理模型 · {task.models.referenceTerms.model}</p>{/if}
 {#if task.runId&&task.models?.referenceTranslation}<p>正文翻译模型 · {task.models.referenceTranslation.model}</p>{/if}
 {/if}
{#if !compact}
 {#if time(task.started)||time(task.finished)}
  <p>{time(task.started)?'开始 '+time(task.started):''}{time(task.started)&&time(task.finished)?' · ':''}{time(task.finished)?'结束 '+time(task.finished):''}</p>
 {/if}
 {#if task.previous}
  <p>上次运行 · {referenceReason(task.previous)}{task.previous.progress?' · '+task.previous.progress.completed+'/'+task.previous.progress.total+' 段已保存':''}{time(task.previous.finished)?' · '+time(task.previous.finished):''}</p>
 {/if}
{/if}

<style>p{margin:0;overflow-wrap:anywhere}</style>
