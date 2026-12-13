<script lang="ts">
 // The course list: weeks grouped by course (lib/courses.ts). A course is created first, then
 // its weeks are added with a week number and an optional name. Weeks saved before courses existed
 // stay in “未归类” until the user groups them (by hand, or by name after seeing the plan).
 import Icon from './Icon.svelte';
 import Modal from './Modal.svelte';
 import Menu from './Menu.svelte';
 import {store} from '../lib/store.svelte';
 import {router,courseHref,coursePageHref} from '../lib/router.svelte';
 import {courseActions} from '../lib/course-actions.svelte';
 import {api,ApiError,type Course} from '../lib/api';
 import {MAX_WEEK,autoGroupPlan,groupWeeks,weekLabel,weekTopic} from '../lib/courses';

 let {collapsed=$bindable(false)}:{collapsed?:boolean}=$props();

 const dotText={running:'有任务在运行',attention:'有停止或失败的任务',ready:'没有未完成的任务'};
 const fail=(e:unknown)=>e instanceof ApiError?e.message:String(e);
 /** Short label for the collapsed list: "W4", or capitals and digits of the name ("DebateW4" → "DW4"). */
 function abbrev(p:{name:string;week?:number}){
  if(p.week)return 'W'+p.week;
  const marks=p.name.match(/[A-Z]|\d+/g)?.join('')||'';
  if(marks)return marks.slice(0,3);
  // No capitals or digits: one character for a CJK name, two letters otherwise; a 40px tile never wraps.
  const t=p.name.trim();
  return /^[\u3000-\u9fff\uf900-\ufaff]/.test(t)?t.slice(0,1):t.slice(0,2);
 }
 const activeId=$derived(router.route.page==='course'?router.route.courseId:null);
 const courseIndexId=$derived(router.route.page==='courseIndex'?router.route.courseId:null);
 const grouped=$derived(groupWeeks(store.courses,store.projects));

 // ---- open and folded groups, remembered in this browser ----
 // A long list (more than 12 weeks) opens only the course you are in; the others stay folded until
 // opened. A course opened or folded by hand stays that way (design review 2026-12-13).
 const OPEN_KEY='classroom.next.openCourses',FOLD_KEY='classroom.next.foldedCourses';
 let choice=$state<Record<string,boolean>>((()=>{
  try{const saved=localStorage.getItem(OPEN_KEY);if(saved)return JSON.parse(saved);
   return Object.fromEntries((JSON.parse(localStorage.getItem(FOLD_KEY)||'[]') as string[]).map(id=>[id,false]));}
  catch{return {};}
 })());
 const crowded=$derived(store.projects.length>12);
 const currentCourse=$derived(activeId?(store.projects.find(p=>p.id===activeId)?.courseId??''):courseIndexId);
 const isOpen=(id:string)=>id in choice?choice[id]:(!crowded||id===currentCourse);
 function setOpen(id:string,open:boolean){
  choice={...choice,[id]:open};
  try{localStorage.setItem(OPEN_KEY,JSON.stringify(choice));}catch{/* private mode */}
 }
 function toggleFold(id:string){setOpen(id,!isOpen(id));}

 // ---- new course ----
 let creatingCourse=$state(false),courseName=$state(''),courseError=$state(''),busy=$state(false);
 async function createCourse(event?:SubmitEvent){
  event?.preventDefault();if(!courseName.trim())return;
  busy=true;courseError='';
  try{const c=await api.createCourse(courseName.trim());await store.refresh();creatingCourse=false;courseName='';openAddWeek(c.id);
   setOpen(c.id,true);}
  catch(e){courseError=fail(e);}
  finally{busy=false;}
 }

 // ---- new week in a course ----
 let addingTo=$state<string|null>(null),weekNumber=$state(1),weekName=$state(''),weekError=$state('');
 const usedWeeks=(courseId:string)=>new Set(store.projects.filter(p=>p.courseId===courseId&&p.week).map(p=>p.week));
 function openAddWeek(courseId:string){
  // The week after the last one (weeks 3 and 4 → 5); the first free week when the last is week 30.
  const used=usedWeeks(courseId);let next=Math.max(0,...used as Set<number>)+1;
  if(next>MAX_WEEK){next=1;while(used.has(next)&&next<MAX_WEEK)next++;}
  addingTo=courseId;weekNumber=next;weekName='';weekError='';
 }
 // The course page's “添加一周” asks for the same dialog.
 $effect(()=>{const id=courseActions.addWeekFor;if(id){courseActions.addWeekFor=null;openAddWeek(id);}});
 async function createWeek(event?:SubmitEvent){
  event?.preventDefault();if(!addingTo)return;
  busy=true;weekError='';
  try{const p=await api.createProject(weekName.trim(),addingTo,weekNumber);await store.refresh();addingTo=null;router.go(courseHref(p.id,'overview'));}
  catch(e){weekError=fail(e);}
  finally{busy=false;}
 }

 // ---- course actions: rename, two-step delete ----
 let actionsFor=$state<string|null>(null);
 type Dialog={kind:'rename';course:Course}|{kind:'delete';course:Course;weeks:number}|{kind:'auto'};
 let dialog=$state<Dialog|null>(null),dialogBusy=$state(false),dialogError=$state(''),renameInput=$state('');
 async function openDelete(course:Course){
  actionsFor=null;dialogError='';
  try{const plan=await api.courseDeletePlan(course.id);dialog={kind:'delete',course,weeks:plan.weeks};}
  catch(e){courseError=fail(e);}
 }
 const addingCourse=$derived(addingTo?store.courses.find(c=>c.id===addingTo)||null:null);
 const plan=$derived(dialog?.kind==='auto'?autoGroupPlan(store.courses,store.projects):null);
 async function runDialog(){
  if(!dialog)return;dialogBusy=true;dialogError='';
  try{
   if(dialog.kind==='rename')await api.renameCourse(dialog.course.id,renameInput.trim());
   else if(dialog.kind==='delete')await api.courseDelete(dialog.course.id);
   else if(plan){
    // Create each new course once, then place the weeks.
    const created=new Map<string,string>();
    for(const item of plan.items){
     let courseId=item.courseId;
     if(!courseId){const key=item.course.toLowerCase();courseId=created.get(key)??null;if(!courseId){courseId=(await api.createCourse(item.course)).id;created.set(key,courseId);}}
     await api.weekPlace(item.weekId,courseId,item.week);
    }
   }
   dialog=null;
  }catch(e){dialogError=fail(e);}
  finally{dialogBusy=false;await store.refresh();}
 }
</script>

<nav class="sidebar" class:collapsed aria-label="课程">
 <div class="head">
  <a class="brand" href="#/" title="Loop8 首页"><span class="mark"><Icon name="loop" size={18}/></span>{#if !collapsed}<span class="brand-name">Loop8</span>{/if}</a>
  <button class="toggle" onclick={()=>collapsed=!collapsed} title={collapsed?'展开课程列表':'收起课程列表'} aria-label={collapsed?'展开课程列表':'收起课程列表'} aria-expanded={!collapsed}>
   <Icon name="panel" size={18}/>
  </button>
 </div>

 {#if !collapsed}
  <div class="list scroll-quiet">
   <div class="nav">
    <a class="row" href="#/" class:active={router.route.page==='home'} aria-current={router.route.page==='home'?'page':undefined}><span class="ico"><Icon name="home" size={18}/></span><span class="label">首页</span></a>
    <a class="row" href="#/concepts" class:active={router.route.page==='concepts'} aria-current={router.route.page==='concepts'?'page':undefined} title="概念索引：跨周、跨课程的人物、概念、文本和主题"><span class="ico"><Icon name="graph" size={18}/></span><span class="label">概念索引</span></a>
   </div>

   <div class="section-label">课程</div>
   {#each grouped.groups as g (g.id)}
    {@const open=isOpen(g.id)}
    <section class="group" aria-label={'课程 '+g.name}>
     <div class="row group-head" class:active={courseIndexId===g.id}>
      <button class="ico chev" onclick={()=>toggleFold(g.id)} aria-expanded={open} aria-label={(open?'收起':'展开')+'「'+g.name+'」'} title={open?'收起这门课':'展开这门课'}>
       <Icon name={open?'chevron-down':'chevron-right'} size={16}/>
      </button>
      <a class="label group-link" href={coursePageHref(g.id)} aria-current={courseIndexId===g.id?'page':undefined} title={'打开课程「'+g.name+'」'}>{g.name}</a>
      <span class="trail">
       <span class="count" title={g.weeks.length+' 周'}>{g.weeks.length}</span>
       <button class="more" onclick={()=>actionsFor=actionsFor===g.id?null:g.id} aria-expanded={actionsFor===g.id} aria-haspopup="menu" aria-label={'课程「'+g.name+'」更多操作'} title="更多"><Icon name="more" size={16}/></button>
      </span>
      {#if actionsFor===g.id}
       <Menu label={'课程「'+g.name+'」'} onclose={()=>actionsFor=null}>
        <button role="menuitem" onclick={()=>{actionsFor=null;openAddWeek(g.id);}}><Icon name="plus" size={14}/>添加一周</button>
        <button role="menuitem" onclick={()=>{actionsFor=null;renameInput=g.name;dialogError='';dialog={kind:'rename',course:g.course};}}>重命名课程</button>
        <hr/>
        <button role="menuitem" class="danger" onclick={()=>openDelete(g.course)}>删除课程…</button>
       </Menu>
      {/if}
     </div>
     {#if open}
      <ul class="weeks courses">
       {#each g.weeks as p (p.id)}
        {@const state=store.courseState(p)}
        <li>
         <a class="row week" href={courseHref(p.id)} class:active={p.id===activeId} aria-current={p.id===activeId?'page':undefined} title={g.name+' · '+weekLabel(p,g.name)}>
          <span class="ico"></span>
          <span class="trail"><span class="dot {state}" title={dotText[state]}><span class="visually-hidden">{dotText[state]}</span></span></span>
          {@render weekText(p,g.name)}
         </a>
        </li>
       {:else}
        <li class="empty">还没有周</li>
       {/each}
      </ul>
     {/if}
    </section>
   {/each}

   {#if grouped.loose.length}
    {@const open=isOpen('')}
    <section class="group" aria-label="未归类">
     <div class="row group-head">
      <button class="ico chev" onclick={()=>toggleFold('')} aria-expanded={open} aria-label={open?'收起「未归类」':'展开「未归类」'} title={open?'收起':'展开'}>
       <Icon name={open?'chevron-down':'chevron-right'} size={16}/>
      </button>
      <button class="label fold" onclick={()=>toggleFold('')} aria-expanded={open}>未归类</button>
      <span class="trail"><span class="count">{grouped.loose.length}</span></span>
     </div>
     {#if open}
      <ul class="weeks courses">
       {#each grouped.loose as p (p.id)}
        {@const state=store.courseState(p)}
        <li>
         <a class="row week" href={courseHref(p.id)} class:active={p.id===activeId} aria-current={p.id===activeId?'page':undefined} title={p.name}>
          <span class="ico"></span>
          <span class="trail"><span class="dot {state}" title={dotText[state]}><span class="visually-hidden">{dotText[state]}</span></span></span>
          {@render weekText(p)}
         </a>
        </li>
       {/each}
      </ul>
      <button class="row week sub-action" onclick={()=>{dialogError='';dialog={kind:'auto'};}}><span class="ico"></span><span class="label">按名称自动归类…</span></button>
     {/if}
    </section>
   {/if}

   <button class="row add" onclick={()=>{creatingCourse=true;courseError='';courseName='';}}><span class="ico"><Icon name="plus" size={18}/></span><span class="label">新建课程</span></button>
   {#if courseError&&!creatingCourse}<p class="error" role="alert">{courseError}</p>{/if}
   {#if store.loaded&&!store.connectionError&&!store.projects.length&&!store.courses.length}<p class="empty">还没有课程。先新建一门课，再在课程下添加每一周。</p>{/if}
  </div>

  <div class="foot">
   <a class="row" class:active={router.route.page==='settings'} href="#/settings" aria-current={router.route.page==='settings'?'page':undefined}><span class="ico"><Icon name="gear" size={18}/></span><span class="label">设置</span><span class="trail version">v{__APP_VERSION__}</span></a>
  </div>
 {:else}
  <div class="rail scroll-quiet">
   <a class="tile" href="#/" class:active={router.route.page==='home'} title="首页" aria-label="首页"><Icon name="home" size={18}/></a>
   <a class="tile" href="#/concepts" class:active={router.route.page==='concepts'} title="概念索引" aria-label="概念索引"><Icon name="graph" size={18}/></a>
   <span class="rail-sep" aria-hidden="true"></span>
   {#each grouped.groups as g (g.id)}
    {@const current=g.weeks.some(p=>p.id===activeId)||courseIndexId===g.id}
    {@const states=g.weeks.map(p=>store.courseState(p))}
    {@const news=states.includes('attention')?'attention':states.includes('running')?'running':null}
    <a class="tile course" class:active={courseIndexId===g.id} class:current href={coursePageHref(g.id)} title={g.name+(news?' · '+dotText[news]:'')} aria-label={'课程 '+g.name+(news?'，'+dotText[news]:'')}>{Array.from(g.name)[0]}{#if news&&!current}<span class="dot {news}"></span>{/if}</a>
    {#if current}
     {#each g.weeks as p (p.id)}
      {@const state=store.courseState(p)}
      <a class="tile week" class:active={p.id===activeId} href={courseHref(p.id)} title={g.name+' · '+weekLabel(p)+' · '+dotText[state]} aria-label={g.name+' · '+weekLabel(p)+(state!=='ready'?'，'+dotText[state]:'')}>{abbrev(p)}{#if state!=='ready'}<span class="dot {state}"></span>{/if}</a>
     {/each}
    {/if}
   {/each}
   {#if grouped.loose.length}
    <span class="tile course static" class:current={grouped.loose.some(p=>p.id===activeId)} title="未归类" aria-hidden="true">未</span>
    {#each grouped.loose as p (p.id)}
     {@const state=store.courseState(p)}
     <a class="tile week" class:active={p.id===activeId} href={courseHref(p.id)} title={'未归类 · '+p.name+' · '+dotText[state]} aria-label={'未归类 · '+p.name+(state!=='ready'?'，'+dotText[state]:'')}>{#if p.week}W{p.week}{:else}<span class="nowk"><Icon name="calendar" size={14}/></span>{/if}{#if state!=='ready'}<span class="dot {state}"></span>{/if}</a>
    {/each}
   {/if}
  </div>
  <div class="foot rail-foot">
   <a class="tile" class:active={router.route.page==='settings'} href="#/settings" title="设置" aria-label="设置"><Icon name="gear" size={18}/></a>
  </div>
 {/if}
</nav>

{#snippet weekText(p:Parameters<typeof weekLabel>[0],courseName?:string)}
 {#if p.week}
  {@const topic=weekTopic(p,courseName)}
  <!-- One inline run, so the text reads "W4 · Name" (the dot is kept for screen readers and copy, not shown). -->
  <span class="label"><span class="wk">W{p.week}</span>{#if topic}<span class="sep">{' · '}</span><span class="topic">{topic}</span>{/if}</span>
 {:else}
  <span class="label">{p.name}</span>
 {/if}
{/snippet}

{#if creatingCourse}
 <Modal title="新建课程" onclose={()=>{creatingCourse=false;courseError='';}} busy={busy}>
  <form id="new-course" onsubmit={createCourse}>
   <label class="field">课程名称
    <!-- svelte-ignore a11y_autofocus -->
    <input bind:value={courseName} placeholder="例如 Debate" aria-label="新课程名称" maxlength="60" autofocus disabled={busy}/>
   </label>
  </form>
  {#if courseError}<p class="dialog-error" role="alert">{courseError}</p>{/if}
  {#snippet actions()}<button class="btn btn-primary" type="submit" form="new-course" disabled={busy||!courseName.trim()}>创建</button>{/snippet}
 </Modal>
{/if}

{#if addingTo}
 {@const used=usedWeeks(addingTo)}
 <Modal title={'添加一周'+(addingCourse?' · '+addingCourse.name:'')} onclose={()=>{addingTo=null;weekError='';}} busy={busy}>
  <form id="add-week" class="week-form" onsubmit={createWeek}>
   <label class="field">第几周
    <select bind:value={weekNumber} aria-label="第几周" disabled={busy}>
     {#each Array.from({length:MAX_WEEK},(_,i)=>i+1) as n}<option value={n} disabled={used.has(n)}>第 {n} 周{used.has(n)?'（已有）':''}</option>{/each}
    </select>
   </label>
   <label class="field">这一周的名字（可选）
    <!-- svelte-ignore a11y_autofocus -->
    <input bind:value={weekName} placeholder={'不填就叫 Week '+weekNumber} aria-label="本周名称" maxlength="120" autofocus disabled={busy}/>
   </label>
  </form>
  {#if weekError}<p class="dialog-error" role="alert">{weekError}</p>{/if}
  {#snippet actions()}<button class="btn btn-primary" type="submit" form="add-week" disabled={busy||used.has(weekNumber)}>添加</button>{/snippet}
 </Modal>
{/if}

{#if dialog}
 <Modal title={dialog.kind==='rename'?'重命名课程':dialog.kind==='delete'?'删除课程':'按名称自动归类'} onclose={()=>dialog=null} busy={dialogBusy} wide={dialog.kind==='auto'}>
  {#if dialog.kind==='rename'}
   <label class="field">名称<input type="text" bind:value={renameInput} maxlength="60"/></label>
  {:else if dialog.kind==='delete'}
   {#if dialog.weeks}
    <p>「{dialog.course.name}」下面还有 {dialog.weeks} 周。请先把这些周移到别的课程（本周页 ⋯ →"本周名称和课程…"）或删除，再删除课程。</p>
   {:else}
    <p>将删除课程「{dialog.course.name}」。它下面没有周，不会删除任何资料。</p>
   {/if}
  {:else if plan}
   {#if plan.items.length}
    <p>将这样归类（只改归属，不改名字、不动资料）：</p>
    <ul class="plan">
     {#each plan.items as item (item.weekId)}<li><b>{item.weekName}</b> → {item.course}{item.courseId?'':'（新建课程）'} · 第 {item.week} 周</li>{/each}
    </ul>
   {:else}<p>没有能按名称归类的周。</p>{/if}
   {#if plan.skipped.length}
    <p>以下几周留在“未归类”，可以在它的本周页 ⋯ →"本周名称和课程…"里手动选：</p>
    <ul class="plan">{#each plan.skipped as item (item.weekId)}<li>{item.weekName}：{item.reason}</li>{/each}</ul>
   {/if}
  {/if}
  {#if dialogError}<p class="dialog-error" role="alert">{dialogError}</p>{/if}
  {#snippet actions()}
   {#if dialog!.kind==='rename'}
    <button class="btn btn-primary" disabled={dialogBusy||!renameInput.trim()} onclick={runDialog}>保存</button>
   {:else if dialog!.kind==='delete'}
    {#if !(dialog as {weeks:number}).weeks}<button class="btn danger" disabled={dialogBusy} onclick={runDialog}>{dialogBusy?'正在删除…':'删除课程'}</button>{/if}
   {:else}
    <button class="btn btn-primary" disabled={dialogBusy||!plan?.items.length} onclick={runDialog}>{dialogBusy?'正在归类…':'确认归类'}</button>
   {/if}
  {/snippet}
 </Modal>
{/if}

<style>
 /* One grid for every row: 10px inset, a 20px icon column, 10px gap, the label, a trailing slot.
    Home, concepts, courses (their fold arrow), weeks (their status dot) and settings all put their
    icon in the same column, so the left edge reads as one straight line. */
 .sidebar{display:flex;flex-direction:column;height:100%;border-right:1px solid var(--line);background:var(--bg-sidebar);color:var(--fg-sidebar);overflow:hidden;}
 .head{display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);height:var(--topbar-height);padding:0 var(--space-3) 0 var(--space-4);flex:none;}
 .brand{display:flex;align-items:center;gap:10px;color:var(--fg);text-decoration:none;}
 .mark{display:grid;place-items:center;width:28px;height:28px;border-radius:var(--radius-sm);background:var(--accent);color:var(--on-accent);box-shadow:var(--shadow-primary);}
 .brand-name{font-size:var(--text-lg);font-weight:var(--weight-heavy);letter-spacing:.01em;}
 .toggle{display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:var(--radius-sm);background:transparent;color:var(--fg-sidebar-muted);}
 .toggle:hover{background:var(--bg-sidebar-hover);color:var(--fg);}

 /* The sidebar reads in one face: navigation, courses and weeks all in the serif (the user's choice, card 034 补充二). */
 .list,.foot{font-family:var(--font-serif);font-optical-sizing:auto;}
 .list{position:relative;flex:1;min-height:0;overflow-y:auto;scrollbar-gutter:stable;display:flex;flex-direction:column;padding:var(--space-1) var(--space-2) var(--space-6) var(--space-3);-webkit-mask-image:linear-gradient(to bottom,black calc(100% - 24px),transparent);mask-image:linear-gradient(to bottom,black calc(100% - 24px),transparent);}
 .nav{display:flex;flex-direction:column;gap:2px;margin-bottom:var(--space-4);}
 .section-label{padding:0 10px;margin-bottom:var(--space-1);font-size:var(--text-xs);font-weight:var(--weight-medium);color:var(--fg-sidebar-muted);}

 .row{position:relative;display:flex;align-items:center;gap:10px;width:100%;height:36px;padding:0 10px;border:0;border-radius:var(--radius-sm);background:transparent;color:var(--fg-sidebar);font-size:var(--text-md);font-weight:var(--weight-medium);text-align:left;text-decoration:none;transition:background var(--ease),color var(--ease);}
 .row:hover{background:color-mix(in srgb,var(--accent) 6%,transparent);color:var(--fg);}
 .row.active{background:var(--bg-raised);color:var(--fg-sidebar-active);font-weight:var(--weight-medium);box-shadow:inset 0 0 0 1px var(--line);}
 .ico{flex:none;display:grid;place-items:center;width:20px;height:20px;color:var(--fg-sidebar-muted);}
 .row.active .ico{color:var(--accent);}
 .label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .trail{flex:none;display:flex;align-items:center;justify-content:flex-end;min-width:24px;margin-left:auto;}

 .group{display:flex;flex-direction:column;margin-bottom:2px;}
 .group-head{padding-right:4px;}
 .group-head .label{font-weight:var(--weight-medium);color:var(--fg);}
 .chev{padding:0;border:0;border-radius:4px;background:transparent;}
 .chev:hover{color:var(--fg);}
 .group-link{align-self:stretch;display:block;line-height:36px;text-decoration:none;}
 .fold{padding:0;border:0;background:transparent;text-align:left;align-self:stretch;}
 .count{font-size:var(--text-xs);font-weight:var(--weight-regular);color:var(--fg-sidebar-muted);font-variant-numeric:tabular-nums;}
 .more{display:none;place-items:center;width:24px;height:24px;padding:0;border:0;border-radius:var(--radius-sm);background:transparent;color:var(--fg-sidebar-muted);}
 .more:hover{background:var(--bg-sidebar-hover);color:var(--fg);}
 /* The week count gives way to ⋯ on hover, keyboard focus, or while the menu is open. */
 .group-head:hover .count,.group-head:focus-within .count{display:none;}
 .group-head:hover .more,.group-head:focus-within .more,.more[aria-expanded="true"]{display:grid;}
 /* Touch screens have no hover: ⋯ stays visible there. */
 @media (hover:none){.group-head .more{display:grid;}.group-head .count{display:none;}}

 .weeks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;}
 .week{height:32px;padding-left:22px;}
 .week .topic{font-weight:var(--weight-regular);color:var(--fg-muted);}
 .week.active .topic{font-weight:var(--weight-medium);color:var(--accent);}
 .week .trail{min-width:7px;order:3;}
 .wk{display:inline-block;width:30px;font-variant-numeric:tabular-nums;font-size:var(--text-xs);font-weight:var(--weight-medium);color:var(--fg-subtle);}
 .sep{color:transparent;white-space:pre;}
 .row.active .wk{color:var(--accent);}
 .sub-action{color:var(--fg-sidebar-muted);font-size:var(--text-xs);}
 .dot{display:block;width:7px;height:7px;border-radius:50%;}
 /* A week with nothing running or wrong shows no dot: the dot only speaks when there is news. */
 .dot.ready{background:transparent;}
 .dot.running{background:var(--status-running-fg);box-shadow:0 0 0 3px var(--status-running-bg);}
 .dot.attention{background:var(--status-failed-fg);box-shadow:0 0 0 3px var(--status-failed-bg);}
 .add{margin-top:var(--space-2);color:var(--fg-sidebar-muted);}
 .add:hover .ico{color:var(--fg);}
 .empty{margin:0;padding:var(--space-1) 10px var(--space-1) 40px;font-size:var(--text-xs);color:var(--fg-sidebar-muted);list-style:none;}
 .error{margin:var(--space-1) 10px 0;font-size:var(--text-xs);color:var(--status-failed-fg);}

 .foot{flex:none;padding:var(--space-2) 16px var(--space-3) var(--space-3);border-top:1px solid var(--line);}
 .version{font-size:var(--text-xs);font-weight:var(--weight-regular);color:var(--fg-sidebar-muted);}

 /* Collapsed: a 64px rail of 40px tiles, all centred on one vertical line. */
 .collapsed .head{flex-direction:column;justify-content:center;gap:var(--space-2);height:auto;padding:var(--space-3) 0 var(--space-2);}
 .rail{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;align-items:center;gap:var(--space-1);padding:var(--space-1) 0 var(--space-3);}
 .tile{position:relative;flex:none;display:grid;place-items:center;width:40px;height:40px;white-space:nowrap;overflow:hidden;border-radius:var(--radius-control);color:var(--fg-sidebar-muted);text-decoration:none;font-size:var(--text-sm);font-weight:var(--weight-bold);transition:background var(--ease),color var(--ease);}
 .tile:hover{background:var(--bg-sidebar-hover);color:var(--fg);}
 .tile.active{background:var(--bg-sidebar-active);color:var(--accent);box-shadow:var(--shadow-seg);}
 .tile.course{width:32px;height:32px;margin:var(--space-1) 0;border-radius:var(--radius-sm);background:var(--paper-200);color:var(--fg);font-size:var(--text-sm);}
 .tile.course.current{background:var(--accent-soft);color:var(--accent-strong);}
 .tile.course.active{box-shadow:0 0 0 2px var(--accent);}
 .tile.week{width:40px;height:28px;padding:0;font-size:var(--text-xs);}
 .tile.course.static{cursor:default;}
 .nowk{display:grid;place-items:center;width:24px;height:24px;border-radius:var(--radius-sm);background:var(--paper-200);}
 .tile.course.static:hover{background:var(--paper-200);color:var(--fg);}
 .tile.course.static.current{background:var(--accent-soft);color:var(--accent-strong);}
 .tile .dot{position:absolute;top:3px;right:2px;width:6px;height:6px;}
 .tile.course .dot{top:-2px;right:-2px;}
 .rail-sep{flex:none;width:24px;height:1px;margin:var(--space-2) 0;background:var(--line-strong);}
 .rail-foot{display:flex;justify-content:center;padding:var(--space-2) 0 var(--space-3);}

 .week-form{display:flex;flex-direction:column;gap:var(--space-3);}
 .field{display:flex;flex-direction:column;gap:var(--space-1);font-size:var(--text-sm);font-weight:var(--weight-medium);}
 .plan{margin:var(--space-2) 0;padding-left:var(--space-4);display:flex;flex-direction:column;gap:2px;}
 .dialog-error{color:var(--status-failed-fg);}
</style>

