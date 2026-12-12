<script lang="ts">
 import Icon from '../src/components/Icon.svelte';
 import Modal from '../src/components/Modal.svelte';
 import {store} from '../src/lib/store.svelte';
 import {router,courseHref,coursePageHref} from '../src/lib/router.svelte';
 import {courseActions} from '../src/lib/course-actions.svelte';
 import {api,ApiError,type Course} from '../src/lib/api';
 import {MAX_WEEK,autoGroupPlan,groupWeeks,weekLabel} from '../src/lib/courses';

 let {open=$bindable(false),creatingCourse=$bindable(false)}:{open?:boolean;creatingCourse?:boolean}=$props();
 let query=$state('');
 const matches=(text:string)=>text.toLowerCase().includes(query.trim().toLowerCase());
 function close(){open=false;query='';courseError='';}
 const fail=(e:unknown)=>e instanceof ApiError?e.message:String(e);
 const grouped=$derived(groupWeeks(store.courses,store.projects));

 let courseName=$state(''),courseError=$state(''),busy=$state(false);
 async function createCourse(event?:SubmitEvent){
  event?.preventDefault();if(!courseName.trim())return;
  busy=true;courseError='';
  try{const c=await api.createCourse(courseName.trim());await store.refresh();creatingCourse=false;courseName='';openAddWeek(c.id);}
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
 // The course page's "添加一周" asks for the same dialog.
 $effect(()=>{const id=courseActions.addWeekFor;if(id){courseActions.addWeekFor=null;openAddWeek(id);}});
 async function createWeek(event?:SubmitEvent){
  event?.preventDefault();if(!addingTo)return;
  busy=true;weekError='';
  try{const p=await api.createProject(weekName.trim(),addingTo,weekNumber);await store.refresh();addingTo=null;close();router.go(courseHref(p.id,'overview'));}
  catch(e){weekError=fail(e);}
  finally{busy=false;}
 }

 // ---- course actions: rename, two-step delete ----

 type Dialog={kind:'rename';course:Course}|{kind:'delete';course:Course;weeks:number}|{kind:'auto'};
 let dialog=$state<Dialog|null>(null),dialogBusy=$state(false),dialogError=$state(''),renameInput=$state('');
 async function openDelete(course:Course){
  dialogError='';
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

{#if open&&!creatingCourse&&!addingTo&&!dialog}
 <Modal title="课程目录" wide onclose={close}>
  <div class="search">
   <input aria-label="查找课程或周" placeholder="查找课程或周" type="search" bind:value={query}/>
   <button class="btn btn-primary" onclick={()=>creatingCourse=true}><Icon name="plus" size={15}/>新建课程</button>
  </div>
  {#if courseError}<p class="dialog-error" role="alert">{courseError}</p>{/if}
  {#each grouped.groups.filter(g=>matches(g.name)||g.weeks.some(w=>matches(weekLabel(w)))) as g (g.id)}
   <section>
    <div class="row">
     <a href={coursePageHref(g.id)} onclick={close}>{g.name}</a>
     <button class="btn btn-sm btn-quiet" onclick={()=>openAddWeek(g.id)}>添加一周</button>
     <button class="btn btn-sm btn-quiet" onclick={()=>{renameInput=g.name;dialogError='';dialog={kind:'rename',course:g.course};}}>重命名</button>
     <button class="btn btn-sm btn-quiet" onclick={()=>openDelete(g.course)}>删除…</button>
    </div>
    {#each g.weeks.filter(w=>matches(g.name)||matches(weekLabel(w))) as w (w.id)}
     <a class="week" href={courseHref(w.id)} onclick={close}>{weekLabel(w)}</a>
    {/each}
   </section>
  {:else}
   {#if !grouped.loose.length}<p>{query?'没有匹配的课程或周。':'还没有课程。'}</p>{/if}
  {/each}
  {#if grouped.loose.length}
   <section>
    <div class="row">未归类<button class="btn btn-sm" onclick={()=>{dialogError='';dialog={kind:'auto'};}}>按名称自动归类</button></div>
    {#each grouped.loose.filter(w=>matches(weekLabel(w))) as w (w.id)}
     <a class="week" href={courseHref(w.id)} onclick={close}>{weekLabel(w)}</a>
    {/each}
   </section>
  {/if}
 </Modal>
{/if}
{#if creatingCourse}
 <Modal title="新建课程" onclose={()=>{creatingCourse=false;courseError='';}} busy={busy}>
  <form id="new-course" onsubmit={createCourse}>
   <label class="field">课程名称
    <!-- svelte-ignore a11y_autofocus -->
    <input bind:value={courseName} placeholder="例如 比较文学导论" aria-label="新课程名称" maxlength="60" autofocus disabled={busy}/>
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
    <p>以下几周留在"未归类"，可以在它的本周页 ⋯ →"本周名称和课程…"里手动选：</p>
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
 .search,.row{display:flex;align-items:center;gap:6px}
 .search{margin-bottom:18px;gap:12px}
 .search input{min-width:0;flex:1}
 section{padding:12px 0;border-top:1px solid var(--line)}
 .row{flex-wrap:wrap}
 .row a{font-size:16px;font-weight:var(--weight-bold);color:var(--fg);margin-right:auto}
 a{text-decoration:none;overflow-wrap:anywhere}
 .week{display:inline-block;padding:6px 10px;margin:6px 6px 0 0;background:var(--bg-app);border-radius:6px;color:var(--ink-700)}
 a:hover{color:var(--accent);background:var(--accent-soft)}
 .week-form{display:flex;flex-direction:column;gap:var(--space-3);}
 .field{display:flex;flex-direction:column;gap:var(--space-1);font-size:var(--text-sm);font-weight:var(--weight-bold);}
 .plan{margin:var(--space-2) 0;padding-left:var(--space-4);display:flex;flex-direction:column;gap:2px;}
 .dialog-error{color:var(--status-failed-fg);}
</style>
