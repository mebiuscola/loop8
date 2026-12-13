<script lang="ts">
 import StatusBadge from './StatusBadge.svelte';
 import TaskButtons from './TaskButtons.svelte';
 import ErrorNote from './ErrorNote.svelte';
 import ReferenceTaskDetails from './ReferenceTaskDetails.svelte';
 import {store,type TaskRow} from '../lib/store.svelte';
 import {courseHref} from '../lib/router.svelte';
 import {statusWord} from '../lib/status';
 import {isActive,taskStage,taskWord} from '../lib/task-controls';

 let {onclose}:{onclose:()=>void}=$props();
 let dismissError=$state<{row:TaskRow;text:string}|null>(null);
 async function dismiss(row:TaskRow){
  dismissError=null;
  try{await store.dismiss(row);}
  catch(error){dismissError={row,text:(error as Error).message};}
 }
 function href(row:TaskRow){
  const split=row.key.indexOf(':'),target=split<0?'':encodeURIComponent(row.key.slice(split+1));
  if(row.key.startsWith('script:')||row.key.startsWith('transcribe:'))return courseHref(row.courseId,'class',target);
  if(row.key.startsWith('analysis:')||row.key==='week')return courseHref(row.courseId,'deepdive',target||'week');
  if(row.key==='preparation')return courseHref(row.courseId,'read','ppt');
  if(row.key.startsWith('reference:'))return courseHref(row.courseId,'read','ref/'+target+'/p/1');
  return courseHref(row.courseId,'overview');
 }

 function when(time?:string){
  if(!time)return '';
  const minutes=Math.round((Date.now()-Date.parse(time))/60000);
  return minutes<1?'刚刚':minutes<60?minutes+' 分钟前':Math.round(minutes/60)+' 小时前';
 }
</script>

<div class="panel" role="dialog" aria-label="后台任务">
 <header><h2>后台任务</h2><span class="hint">所有课程 · 近 24 小时完成的任务</span></header>
 {#if store.tasks.length}
  <ul>
   {#each store.tasks as t (JSON.stringify([t.courseId,t.key]))}
    {@const active=isActive(t.task)}
    {@const stage=taskStage(t.task)}
    {@const dismissible=!t.key.startsWith('ai:')&&['error','partial','interrupted','cancelled'].includes(t.task.status)}
    <li class={t.kind}>
     <div class="main">
      <!-- Two lines: what the task is, then where (week · target) on one shortened line. The text still reads
           "week · action · target" for screen readers and copy. -->
      <div class="title" title={t.courseName+' · '+t.action+(t.target?' · '+t.target:'')}><span class="course">{t.courseName}</span><span class="action"><span class="sep-h">{' · '}</span>{t.action}</span>{#if t.target}<span class="target"><span class="sep-h">{' · '}</span>{t.target}</span>{/if}</div>
      {#if (active||t.kind!=='done')&&stage}<div class="detail">{stage}</div>{/if}
      {#if t.key.startsWith('reference:')&&t.task.status!=='queued'}<div class="detail"><ReferenceTaskDetails task={t.task} compact/></div>
      {:else if !active&&t.task.error&&t.task.error!==stage}<div class="detail">{t.task.error}</div>{/if}
      {#if dismissError?.row.courseId===t.courseId&&dismissError.row.key===t.key}<div class="detail"><ErrorNote text={dismissError.text}/></div>{/if}
     </div>
     <div class="side">
      <StatusBadge kind={t.kind} text={taskWord(t.task)||(t.kind==='done'&&t.time?statusWord.done+' · '+when(t.time):undefined)}/>
      <div class="row-actions">
       {#if active}<TaskButtons courseId={t.courseId} taskKey={t.key} task={t.task}/>{/if}
       {#if dismissible}<button class="btn btn-quiet" onclick={()=>dismiss(t)} title="从列表中移除；材料或课堂旁的状态和继续按钮不变">知道了</button>{/if}
       <a class="btn btn-quiet" href={href(t)} onclick={onclose}>去看看</a>
      </div>
     </div>
    </li>
   {/each}
  </ul>
  <p class="note">点“去看看”打开对应的材料、课堂或 Deep Dive。“知道了”会收起这次记录，材料旁仍可继续。</p>
 {:else}
  <p class="empty">没有正在运行或需要处理的任务。</p>
 {/if}
</div>

<style>
 .panel{position:absolute;top:calc(100% + var(--space-2));right:0;width:min(520px,calc(100vw - 32px));max-height:min(70vh,560px);overflow:auto;-webkit-mask-image:linear-gradient(to bottom,black calc(100% - 20px),transparent);mask-image:linear-gradient(to bottom,black calc(100% - 20px),transparent);background:var(--bg-raised);border:1px solid var(--line);border-radius:var(--radius-md);box-shadow:var(--shadow-panel);z-index:20;}
 header{display:flex;align-items:baseline;gap:var(--space-2);padding:var(--space-3) var(--space-4);border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--bg-raised);}
 h2{font-size:var(--text-md);}
 .hint{font-size:var(--text-xs);color:var(--fg-muted);}
 ul{list-style:none;margin:0;padding:var(--space-1) 0;}
 li{display:flex;gap:var(--space-3);align-items:center;justify-content:space-between;padding:var(--space-3) var(--space-4);border-bottom:1px solid var(--line);}
 li:last-child{border-bottom:0;}
 .main{min-width:0;}
 .title{display:flex;flex-wrap:wrap;align-items:baseline;font-size:var(--text-xs);color:var(--fg-muted);min-width:0;}
 .action{order:-1;flex-basis:100%;font-size:var(--text-sm);font-weight:var(--weight-heavy);color:var(--fg);}
 .course{flex:0 1 auto;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .target{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .target::before{content:'·';margin:0 4px;}
 .sep-h{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
 .detail{margin-top:2px;font-size:var(--text-xs);color:var(--fg-muted);overflow-wrap:anywhere;}
 li.failed .detail{color:var(--status-failed-fg);}
 li.stopped .detail{color:var(--status-stopped-fg);}
 .row-actions{display:flex;flex-wrap:nowrap;justify-content:flex-end;gap:var(--space-1);}
 .row-actions :global(.btn){height:var(--control-sm);padding:0 8px;}
 /* Status and actions share one line on the right, so a row stays one line tall. */
 .side{flex:none;display:flex;align-items:center;gap:var(--space-2);}
 .empty,.note{margin:0;padding:var(--space-4);font-size:var(--text-sm);color:var(--fg-muted);}
 .note{padding-top:var(--space-2);font-size:var(--text-xs);}
</style>
