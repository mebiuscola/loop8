<script lang="ts">
 const version=__APP_VERSION__;
 import Preferences from './read/Preferences.svelte';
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
 let extra=$state(false);
 let actions:HTMLElement;
 let more:HTMLButtonElement;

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

 function outside(event:MouseEvent){
  if(tasksOpen&&wrap&&!wrap.contains(event.target as Node))tasksOpen=false;
  if(extra&&!actions?.contains(event.target as Node)&&!more?.contains(event.target as Node))extra=false;
 }
 function key(event:KeyboardEvent){
  if(event.key!=='Escape')return;
  if(tasksOpen)tasksOpen=false;
  else if(extra){extra=false;more?.focus();}
 }
 $effect(()=>{void route;extra=false;tasksOpen=false;});
</script>

<svelte:window onclick={outside} onkeydown={key}/>

<header class="topbar" class:working={route.page==='course'}>
 <div class="bar">
  <nav class="primary" aria-label="主导航">
   <a class="brand" href="#/" aria-label="Loop8 书桌"><img src={logo} width="34" height="30" alt=""/><span>Loop8</span></a>
   <a class="desk" href="#/" aria-current={route.page==='home'?'page':undefined}>书桌</a>
   {#if route.page==='course'}
    <div class="context">
     {#if courseName}<a href={coursePageHref(courseId)} title={'打开'+courseName}>{courseName}</a>{/if}
     <button onclick={onbrowse} aria-label="课程" aria-haspopup="dialog" title={title||'选择课程与周'}>
      <span>{title||'选择课程'}</span><Icon name="chevron-down" size={14}/>
     </button>
    </div>
   {:else}
    <button onclick={onbrowse} class:current={route.page==='courseIndex'} aria-haspopup="dialog">课程<Icon name="chevron-down" size={14}/></button>
    <a href="#/concepts" aria-current={route.page==='concepts'?'page':undefined}>概念索引</a>
   {/if}
  </nav>
  {#if route.page==='course'}
   <nav class="tabs" aria-label="工作区">
    {#each workspaces as w (w.id)}
     <a href={router.placeHref(route.courseId,w.id)} aria-current={route.workspace===w.id?'page':undefined}>{w.label}</a>
    {/each}
   </nav>
  {/if}
  <div class="utilities">
   <div class="find" class:mac={/Mac|iPhone|iPad/.test(navigator.platform)}><SearchLauncher/></div>
   <button class="tool overflow" aria-label="更多工具" aria-expanded={extra} bind:this={more} onclick={()=>extra=!extra}>
    <Icon name="more"/>
    {#if taskText||attention}<i></i>{/if}
   </button>
   <div class="secondary" class:extra bind:this={actions}>
   {#if route.page==='course'}
    <a class="tool" href="#/concepts" title="概念索引" aria-label="概念索引"><Icon name="graph"/><span>概念索引</span></a>
   {/if}
   <div class="tasks" bind:this={wrap}>
    <button class="tool" onclick={()=>tasksOpen=!tasksOpen} aria-expanded={tasksOpen} aria-haspopup="dialog" title={taskText||'后台任务'} aria-label={'后台任务 '+taskText}>
     <Icon name="tasks"/><span>任务</span>
     {#if taskText||attention}<b class:warn={!taskText}>{running+queued+paused||attention}</b>{/if}
    </button>
    {#if tasksOpen}<TaskPanel onclose={()=>tasksOpen=false}/>{/if}
   </div>
   <a class="tool" aria-current={route.page==='settings'?'page':undefined} href="#/settings" title={'设置 · v'+version} aria-label="设置"><Icon name="gear"/><span class="setting">设置</span></a>
   </div>
  </div>
  {#if route.page==='course'}
   <div class="assist">
    {#if askAvailable}
     {#if route.workspace!=='read'&&route.workspace!=='overview'}<Preferences/>{/if}
     <button class="tool" aria-pressed={notesOpen&&!askOpen} onclick={()=>{notesOpen=!notesOpen;askOpen=false;}} aria-label="我的笔记" title="我的笔记"><Icon name="note" size={16}/><span>我的笔记</span></button>
     <button class="tool ask" aria-pressed={askOpen} onclick={()=>{askOpen=!askOpen;notesOpen=false;}} aria-label="提问" title="提问"><Icon name="ask" size={16}/><span>提问</span></button>
    {/if}
   </div>
  {/if}
 </div>
</header>

<style>
 header{background:var(--bg-raised);border-bottom:1px solid var(--line);flex:none}
 .bar,nav,.primary button,.brand,.utilities,.assist,.tool,.tabs a{display:flex;align-items:center}
 .bar{margin:auto;width:100%;max-width:calc(var(--y-limit) + 2 * var(--y-gutter));padding:0 var(--y-gutter);height:68px;white-space:nowrap}
 a,button{text-decoration:none;color:inherit}
 button{background:none;border:0;padding:0}
 .primary{gap:30px;height:100%;min-width:0}
 .brand{gap:7px;letter-spacing:-1.05px;font:600 26px var(--font-display);margin-right:18px;color:var(--fg)}
 .primary>a:not(.brand),.primary>button{height:100%;display:flex;align-items:center;position:relative;gap:5px;font-size:15px;font-weight:500;color:var(--ink-700)}
 .primary>a[aria-current],.primary>button.current,.primary a:hover,.primary button:hover{color:var(--accent)}
 .primary>a[aria-current]::after,.primary>.current::after{content:"";position:absolute;inset:auto 0 -1px;height:3px;background:var(--accent);border-radius:4px 4px 0 0}
 .primary>a[aria-current]{font-weight:650}
 .utilities,.assist{gap:5px}
 .utilities{margin-left:auto}
 .tool,.find :global(button[title^="搜索全部课程"]){height:36px;min-width:36px;justify-content:center;gap:7px;padding:0 10px;color:var(--ink-700);border-radius:8px;font-size:14px;font-weight:500}
 .tool:hover,.tool[aria-expanded=true]{background:var(--paper-150);color:var(--fg)}
 .tool[aria-pressed=true],.tool[aria-current=page],.tabs [aria-current=page]{background:var(--accent-soft);color:var(--accent-strong);font-weight:600}
 .find :global(button[title^="搜索全部课程"]){border:1px solid var(--line);background:var(--bg-app);width:206px;justify-content:flex-start;margin-right:14px;color:var(--fg-muted)}
 .find :global(button[title^="搜索全部课程"]):hover{border-color:var(--accent-line);background:var(--paper-100)}
 .find :global(button[title^="搜索全部课程"])::after{content:'Ctrl K';border:1px solid var(--line);font:12px/18px var(--font-ui);padding:0 5px;border-radius:4px;margin-left:auto;color:var(--fg-muted);background:var(--bg-raised)}
 .find.mac :global(button[title^="搜索全部课程"])::after{content:'⌘ K'}
 .secondary{display:flex;align-items:center;gap:inherit}
 .secondary>a span,.overflow{display:none}
 .tasks{position:relative}
 .tasks b{background:var(--accent);color:var(--on-accent);border-radius:10px;font-size:11px;line-height:16px;padding:0 4px;position:absolute;top:-1px;right:-3px}
 .tasks .warn{background:var(--status-failed-fg)}
 .working .bar{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr) auto;gap:12px;max-width:none;padding:0 2.4vw;height:64px}
 .working .primary{gap:16px}
 .working .brand{margin:0}
 .working .primary .desk{font-size:14px}
 .context{border-left:1px solid var(--line);padding-left:16px;min-width:0;font-size:13px;line-height:1.45}
 .context a,.context button span{display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
 .context a{color:var(--fg-muted);font-size:12px}
 .context button{max-width:100%;gap:6px;font-weight:600}
 .context :global(svg){flex:none}
 .tabs{gap:3px}
 .tabs a{justify-content:center;padding:0 clamp(9px,1vw,16px);height:36px;border-radius:8px;font-size:14px;font-weight:500}
 .tabs a:not([aria-current]):hover{color:var(--accent);background:var(--bg-app)}
 .assist{border-left:1px solid var(--line);padding-left:10px}
 .working .find :global(button[title^="搜索全部课程"]),.working .utilities .tool{margin:0;background:none;border-color:transparent;padding:0;justify-content:center;width:36px}
 .working .utilities .tool:hover,.working .find :global(button[title^="搜索全部课程"]):hover{background:var(--paper-150)}
 .working .find :global(button[title^="搜索全部课程"])::after,.working .find :global(.label),.working .tasks span{display:none}
 @media(max-width:1220px){
  .working .brand span,.assist .tool span{display:none}
  .working .bar{padding:0 16px;gap:8px}
  .working .primary{gap:10px}
  .working .context{padding-left:10px}
  .working .utilities,.assist{gap:1px}
 }
 @media(max-width:960px){
  .working .bar{height:auto;grid-template-columns:minmax(0,1fr) auto auto;grid-template-rows:53px 43px;gap:0 6px;padding:0 14px}
  .tabs{grid-area:2/1/3/-1;align-self:start;justify-content:center}
  .tabs a{padding:0 clamp(10px,3vw,26px)}
  .assist .tool span{display:inline}
  .working .tasks :global(.panel){position:fixed;top:50px;right:12px}
 }
 @media(max-width:800px){
  .bar{padding:0 16px;height:56px}
  .primary{gap:17px}
  .brand{margin:0;font-size:22px;gap:4px}
  .primary>a:not(.brand),.primary>button{font-size:14px}
  .find :global(button[title^="搜索全部课程"]){width:36px;margin:0;background:transparent;border:0;padding:0;justify-content:center}
  .find :global(button[title^="搜索全部课程"])::after,.find :global(.label),.tasks span{display:none}
  .tasks :global(.panel){position:fixed;top:52px;right:12px}
  .utilities,.assist{gap:0}
  .tool{padding:0 8px}
 }
 @media(max-width:630px){
  .assist .tool span,.working .primary .desk,.brand span{display:none}
  .working .utilities .overflow{display:flex;position:relative}
  .overflow i{position:absolute;right:5px;top:4px;width:6px;height:6px;border-radius:50%;background:var(--accent)}
  .working .secondary{display:none}
  .working .secondary.extra{display:flex;position:absolute;top:48px;right:12px;z-index:26;flex-direction:column;align-items:stretch;background:var(--bg-raised);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow-panel);padding:6px}
  .working .utilities .secondary.extra .tool{display:flex;justify-content:flex-start;width:154px;padding:0 14px;gap:12px;height:42px}
  .working .secondary.extra span,.working .secondary.extra .tasks span{display:inline}
  .working .secondary.extra .tasks b{right:8px;top:13px}
  .working .secondary.extra .tasks :global(.panel){top:48px;max-height:calc(100dvh - 62px)}
  .working .bar,.bar{padding:0 8px}
  .assist{padding-left:4px}
  .working .primary{gap:4px}
  .context{border:0;padding-left:4px}
  .tabs{justify-content:space-between;gap:0}
  .tabs a{flex:auto;font-size:13px;padding:0 4px}
  .primary{gap:12px}
  .brand img{width:28px}
 }
 @media(max-width:390px){
  .bar .utilities .tool,.working .utilities .tool,.assist .tool,.find :global(button[title^="搜索全部课程"]),.working .find :global(button[title^="搜索全部课程"]){min-width:30px;width:30px;padding:0}
  .working .bar{gap:0 2px}
  .primary>a:not(.brand),.primary>button{font-size:13px}
 }
</style>
