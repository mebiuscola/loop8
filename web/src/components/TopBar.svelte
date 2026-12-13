<script lang="ts">
 import Icon from './Icon.svelte';
 import TaskPanel from './TaskPanel.svelte';
 import SearchLauncher from './search/SearchLauncher.svelte';
 import {concepts} from '../lib/concepts.svelte';
 import {store} from '../lib/store.svelte';
 import {router,workspaces,coursePageHref} from '../lib/router.svelte';
 import {isActive} from '../lib/task-controls';
 import {weekLabel} from '../lib/courses';

 let {askOpen=$bindable(false),notesOpen=$bindable(false),askAvailable=false,onmenu}:{askOpen?:boolean;notesOpen?:boolean;askAvailable?:boolean;onmenu?:()=>void}=$props();
 let tasksOpen=$state(false);
 let wrap:HTMLElement;

 const route=$derived(router.route);
 const week=$derived(route.page==='course'?(store.current?.id===route.courseId?store.current:store.projects.find(p=>p.id===route.courseId))??null:null);
 const courseId=$derived(route.page==='courseIndex'?route.courseId:week?.courseId||'');
 const courseName=$derived(courseId?store.courses.find(c=>c.id===courseId)?.name||'':'');
 const title=$derived(week?weekLabel(week,courseName):route.page==='settings'?'设置':route.page==='concepts'?'概念索引':route.page==='home'?'首页':'');
 // What each workspace holds, shown beside its name; an empty workspace is dimmed but still opens.
 const counts=$derived.by(()=>{
  const p=store.current&&route.page==='course'&&store.current.id===route.courseId?store.current:null;
  if(!p)return {} as Record<string,number|undefined>;
  return {prep:p.prep?.total??0,read:p.files.filter(f=>f.role==='ppt'||f.role==='reading').length,class:p.sessions.length} as Record<string,number|undefined>;
 });
 function pick(event:Event){if(route.page==='course')router.go(router.placeHref(route.courseId,(event.currentTarget as HTMLSelectElement).value as typeof route.workspace));}
 const running=$derived(store.tasks.filter(t=>t.task.status==='running').length);
 const queued=$derived(store.tasks.filter(t=>t.task.status==='queued').length);
 const paused=$derived(store.tasks.filter(t=>t.task.status==='paused').length);
 const attention=$derived(store.tasks.filter(t=>!isActive(t.task)&&(t.kind==='failed'||t.kind==='stopped')).length);
 const taskText=$derived([running&&running+' 个任务进行中',queued&&queued+' 个任务排队中',paused&&paused+' 个任务已暂停'].filter(Boolean).join(' · '));

 function outside(event:MouseEvent){if(tasksOpen&&wrap&&!wrap.contains(event.target as Node))tasksOpen=false;}
 function key(event:KeyboardEvent){if(event.key==='Escape')tasksOpen=false;}
</script>

<svelte:window onclick={outside} onkeydown={key}/>

<header class="topbar">
 {#if onmenu}<button class="btn btn-quiet icon menu-btn" onclick={onmenu} title="课程列表" aria-label="打开课程列表"><Icon name="panel" size={18}/></button>{/if}
 {#if week}
  <nav class="crumbs" aria-label="位置">
   {#if courseName}<a class="course" href={coursePageHref(courseId)} title={'打开课程「'+courseName+'」'}>{courseName}</a><span class="sep" aria-hidden="true">/</span>{/if}
   <span class="title" title={title}>{title}</span>
  </nav>
 {:else if route.page==='concepts'&&route.entryId}
  <nav class="crumbs" aria-label="位置">
   <a class="course" href="#/concepts">概念索引</a><span class="sep" aria-hidden="true">/</span>
   <span class="title" title={concepts.list.find(e=>e.id===route.entryId)?.name||'条目'}>{concepts.list.find(e=>e.id===route.entryId)?.name||'条目'}</span>
  </nav>
 {:else if route.page==='courseIndex'}
  <nav class="crumbs" aria-label="位置">
   <a class="course" href="#/">首页</a><span class="sep" aria-hidden="true">/</span>
   <span class="title" title={courseName}>{courseName}</span>
  </nav>
 {:else}
  <div class="title" title={title}>{title}</div>
 {/if}

 {#if route.page==='course'}
  <nav class="seg tabs" aria-label="工作区">
   {#each workspaces as w (w.id)}
    {@const n=counts[w.id]}
    <a href={router.placeHref(route.courseId,w.id)} class:empty={n===0} aria-current={route.workspace===w.id?'page':undefined}>{w.label}{#if n}<span class="n count-badge">{n}</span>{/if}</a>
   {/each}
  </nav>
  <select class="picker" aria-label="工作区" value={route.workspace} onchange={pick}>
   {#each workspaces as w (w.id)}<option value={w.id}>{w.label}{counts[w.id]?' · '+counts[w.id]:''}</option>{/each}
  </select>
 {/if}

 <div class="actions">
  <SearchLauncher/>
  <div class="tasks" bind:this={wrap}>
   <button class="btn btn-quiet tool" class:busy={running||queued} onclick={()=>tasksOpen=!tasksOpen} aria-expanded={tasksOpen} aria-haspopup="dialog" title="后台任务" aria-label={taskText?'后台任务，'+taskText:'后台任务'}>
    <Icon name="tasks" size={16}/>
    {#if taskText}<span class="long">{taskText}</span><span class="count" aria-hidden="true">{[running&&running+' 进行',queued&&queued+' 排队',paused&&paused+' 暂停'].filter(Boolean).join(' · ')}</span>
    {:else if attention}<span class="warn long">{attention} 个任务待处理</span><span class="warn count">{attention}</span>
    {:else}<span class="long">后台任务</span>{/if}
   </button>
   {#if tasksOpen}<TaskPanel onclose={()=>tasksOpen=false}/>{/if}
  </div>
  {#if askAvailable}
   <!-- My notes and Ask share the side area: opening one closes the other. -->
   <button class="btn btn-quiet tool" class:on={notesOpen&&!askOpen} onclick={()=>{notesOpen=!(notesOpen&&!askOpen);if(notesOpen)askOpen=false;}} aria-pressed={notesOpen&&!askOpen} title="我的笔记"><Icon name="note" size={16}/><span class="ask-label">我的笔记</span></button>
   <button class="btn btn-quiet tool" class:on={askOpen} onclick={()=>{askOpen=!askOpen;if(askOpen)notesOpen=false;}} aria-pressed={askOpen} title="提问"><Icon name="ask" size={16}/><span class="ask-label">提问</span></button>
  {/if}
 </div>
</header>

<style>
 .topbar{container:topbar/inline-size;display:flex;align-items:center;gap:var(--space-4);height:var(--topbar-height);padding:0 var(--space-4) 0 var(--space-5);background:var(--bg-app);border-bottom:1px solid var(--line);}
 /* The breadcrumb is one line in one face (the serif, like the sidebar): the course quiet, the week in weight. */
 .crumbs{flex:0 1 auto;min-width:4em;display:flex;align-items:center;gap:var(--space-2);overflow:hidden;white-space:nowrap;font-family:var(--font-serif);font-optical-sizing:auto;font-size:var(--text-md);}
 .crumbs .course{flex:0 0 auto;color:var(--fg-muted);font-weight:var(--weight-regular);overflow:hidden;text-overflow:ellipsis;max-width:160px;text-decoration:none;}
 /* The week name gives way first; the course name keeps up to 160px. */
 .crumbs .title{flex:0 1 auto;min-width:3em;}
 .crumbs{gap:6px;}
 .crumbs a.course:hover{color:var(--fg);}
 .sep{color:var(--fg-subtle);font-weight:var(--weight-regular);}
 .title{flex:0 1 auto;min-width:4em;font-family:var(--font-serif);font-optical-sizing:auto;font-size:var(--text-md);font-weight:var(--weight-heavy);color:var(--fg);max-width:28ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .tabs{flex:none;flex-wrap:nowrap;}
 .tabs a{text-decoration:none;white-space:nowrap;}
 .n{min-width:18px;height:18px;padding:0 5px;background:var(--paper-250);}
 .tabs a[aria-current] .n{background:var(--accent-soft);color:var(--accent-strong);}
 .tool{height:32px;padding:0 10px;font-weight:var(--weight-bold);}
 .picker{display:none;}
 .tool.on,.tool.on:hover{background:var(--accent-soft);color:var(--accent-strong);}
 /* The top bar's own width decides what fits (a side panel narrows it as much as the window does). */
 .count{display:none;}
 @container topbar (max-width:1000px){.long,.ask-label{display:none;}.count{display:inline;}}
 @container topbar (max-width:900px){.crumbs .course,.crumbs .sep{display:none;}}
 /* The pills are never cut off: the week name goes first, then a picker replaces the pills. */
 @container topbar (max-width:880px){.title,.crumbs{display:none;}}
 @container topbar (max-width:680px){.tabs{display:none;}.picker{display:block;min-width:0;flex:0 1 auto;font-size:var(--text-sm);}}
 .actions{margin-left:auto;flex:none;display:flex;align-items:center;gap:var(--space-2);}
 .tasks{position:relative;}
 .busy{color:var(--status-running-fg);}
 .warn{color:var(--status-stopped-fg);}
 /* Phone width: the week name is in the course list; a picker replaces the pills. */
 @media (max-width:600px){
  .topbar{gap:var(--space-2);padding:0 var(--space-2);}
  .title,.crumbs{display:none;}
  .tabs{display:none;}
  .picker{display:block;min-width:0;flex:0 1 auto;font-size:var(--text-sm);}
  .actions{gap:var(--space-1);}
  .actions .btn{padding:0 var(--space-2);}
 }
</style>
