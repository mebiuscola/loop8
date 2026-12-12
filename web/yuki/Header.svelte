<script lang="ts">
 const version=__APP_VERSION__;
 import logo from "./loop.svg";
 import Icon from '../src/components/Icon.svelte';
 import TaskPanel from '../src/components/TaskPanel.svelte';
 import SearchLauncher from '../src/components/search/SearchLauncher.svelte';
 import {store} from '../src/lib/store.svelte';
 import {router,workspaces,coursePageHref} from '../src/lib/router.svelte';
 import {isActive} from '../src/lib/task-controls';
 import {weekLabel} from '../src/lib/courses';

 let {onbrowse,askOpen=$bindable(false),notesOpen=$bindable(false),askAvailable=false}:{onbrowse:()=>void;askOpen?:boolean;notesOpen?:boolean;askAvailable?:boolean}=$props();
 let tasksOpen=$state(false);
 let wrap:HTMLElement;

 const route=$derived(router.route);
 const week=$derived(route.page==='course'?(store.current?.id===route.courseId?store.current:store.projects.find(p=>p.id===route.courseId))??null:null);
 const courseId=$derived(route.page==='courseIndex'?route.courseId:week?.courseId||'');
 const courseName=$derived(courseId?store.courses.find(c=>c.id===courseId)?.name||'':'');
 const title=$derived(week?weekLabel(week):route.page==='settings'?'设置':route.page==='concepts'?'概念索引':route.page==='home'?'首页':'');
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
 <div class="bar">
  <a class="brand" href="#/" aria-label="Loop8 书桌"><img src={logo} width="35" height="30" alt=""/><span>Loop8</span><small>YUKI</small></a>
  <nav aria-label="主导航">
   <a href="#/" aria-current={route.page==='home'?'page':undefined}>书桌</a>
   <button onclick={onbrowse} class:current={route.page==='course'||route.page==='courseIndex'} aria-haspopup="dialog">课程<Icon name="chevron-down" size={14}/></button>
   <a href="#/concepts" aria-current={route.page==='concepts'?'page':undefined}>概念索引</a>
  </nav>
  <div class="utilities">
   <SearchLauncher/>
   <div class="tasks" bind:this={wrap}>
    <button class="btn btn-quiet" onclick={()=>tasksOpen=!tasksOpen} aria-expanded={tasksOpen} aria-haspopup="dialog" title={taskText||'后台任务'} aria-label={'后台任务 '+taskText}>
     <Icon name="tasks" size={17}/><span>任务</span>
     {#if taskText||attention}<b class:warn={!taskText}>{running+queued+paused||attention}</b>{/if}
    </button>
    {#if tasksOpen}<TaskPanel onclose={()=>tasksOpen=false}/>{/if}
   </div>
   <a class="btn btn-quiet" aria-current={route.page==='settings'?'page':undefined} href="#/settings" title={'设置 · v'+version} aria-label="设置"><Icon name="gear" size={18}/></a>
  </div>
 </div>
 {#if route.page==='course'}
  <div class="bar local">
   <div class="path">
    {#if courseName}<a href={coursePageHref(courseId)} title={courseName}>{courseName}</a><Icon name="chevron-right" size={14}/>{/if}
    <button {title} onclick={onbrowse}>{title}</button>
   </div>
   <nav aria-label="工作区">
    {#each workspaces as w (w.id)}
     <a href={router.placeHref(route.courseId,w.id)} aria-current={route.workspace===w.id?'page':undefined}>{w.label}</a>
    {/each}
   </nav>
   <div class="utilities">
    {#if askAvailable}
     <button class="btn btn-quiet" aria-pressed={notesOpen&&!askOpen} onclick={()=>{notesOpen=!notesOpen;askOpen=false;}} title="我的笔记"><Icon name="note" size={16}/>我的笔记</button>
     <button class="btn btn-quiet" aria-pressed={askOpen} onclick={()=>{askOpen=!askOpen;notesOpen=false;}} title="提问"><Icon name="ask" size={16}/>提问</button>
    {/if}
   </div>
  </div>
 {/if}
</header>
<style>
 header{background:var(--bg-raised);flex:none}
 .bar,.brand,.utilities,nav,nav a,nav button,.path{display:flex;align-items:center}
 .bar{padding:0 var(--y-gutter);height:var(--topbar-height);gap:clamp(32px,5vw,90px);border-bottom:1px solid var(--line);white-space:nowrap}
 .brand{font:600 26px var(--font-display);letter-spacing:-1px;gap:7px;color:var(--fg)}
 .brand small{font:600 10px var(--font-ui);letter-spacing:.2em;color:var(--accent);padding:4px 0 0 2px}
 a{text-decoration:none;color:inherit}
 button:not(.btn){background:none;border:none;padding:0}
 nav{height:100%;gap:clamp(20px,2.4vw,42px);font-size:15px}
 nav a,nav button{height:100%;position:relative;gap:5px;color:var(--ink-700)}
 nav a:hover,nav button:hover,.path a:hover,.path button:hover,[aria-current],.current{color:var(--accent);font-weight:var(--weight-bold)}
 nav [aria-current]::after,.current::after{position:absolute;content:"";inset:auto 0 -1px;height:3px;border-radius:4px 4px 0 0;background:var(--accent)}
 .utilities{margin-left:auto;gap:4px}
 .utilities :global(.btn-quiet){padding:0 10px}
 .utilities [aria-pressed=true]{background:var(--accent-soft);color:var(--accent)}
 .tasks{position:relative}
 b{color:var(--accent);font-size:12px}
 .warn{color:var(--status-failed-fg)}
 .local{height:51px;background:var(--bg-app);gap:24px}
 .local nav{font-size:14px}
 .path{min-width:0;flex:1;gap:8px;color:var(--fg-muted);font-size:13px}
 .path a,.path button{text-overflow:ellipsis;overflow:hidden}
 .path button{color:var(--fg)}
 .local .utilities{flex:1;justify-content:flex-end}
 @media(max-width:1000px){
  .brand small{display:none}
  .local{padding:0 16px;gap:14px}
  .local nav{gap:18px}
  .local .utilities{flex:0}
 }
 @media(max-width:800px){
  .bar{padding:0 14px;gap:18px;height:54px}
  .brand span,.tasks span{display:none}
  nav{font-size:14px;gap:16px}
  .utilities{gap:0}
  .utilities :global(.btn-quiet){padding:0 7px}
  .tasks :global(.panel){position:fixed;right:12px;top:51px}
  .local{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 6px;height:auto}
  .path{gap:3px}
  .local nav{grid-area:2/1/3/-1;justify-content:center;height:39px;gap:clamp(12px,5vw,40px)}
  .local .utilities{height:39px}
 }
 @media(max-width:460px){
  .bar{padding:0 8px;gap:8px}
  nav{gap:11px;font-size:13px}
  .brand img{width:27px}
  .utilities :global(.btn-quiet){padding:0 5px;min-width:28px}
  .tasks b{position:absolute;right:0;top:-3px;background:var(--bg-raised)}
  .local nav{font-size:13px;justify-content:space-between;gap:5px}
  .local{gap:0 3px}
  .path a,.path :global(svg){display:none}
 }
</style>
