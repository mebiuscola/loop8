<script lang="ts">
 // Keep source handling, task locks, freshness checks and delete plans aligned with the shared workspaces.
 import {untrack} from 'svelte';
 import Icon from '../../src/components/Icon.svelte';
 import Modal from '../../src/components/Modal.svelte';
 import StatusBadge from '../../src/components/StatusBadge.svelte';
 import ErrorNote from '../../src/components/ErrorNote.svelte';
 import MaterialRow from '../../src/components/overview/MaterialRow.svelte';
 import AddFiles from '../../src/components/overview/AddFiles.svelte';
 import {api,ApiError,type CoursewareReader,type Project,type ReferenceReader,type Session,type StaleItem,type StaleResults} from '../../src/lib/api';
 import {router,courseHref,coursePageHref} from '../../src/lib/router.svelte';
 import {store} from '../../src/lib/store.svelte';
 import {readerCache,readerSignature} from '../../src/lib/reader-cache.svelte';
 import {scriptStatus} from '../../src/lib/classroom';
 import {sessionDiveStatus,weekDiveStatus,weeklyAnalysis} from '../../src/lib/deepdive';
 import {isActive,lockText} from '../../src/lib/task-controls';
 import {taskEntries} from '../../src/lib/status';
 import {MAX_WEEK,weekLabel} from '../../src/lib/courses';
 import Menu from '../../src/components/Menu.svelte';
 import {weekStages,weekClassDay,prepKind,prepParts,hasCourseText,dayText,daysUntil,countdown,stageNames,sessionName,type StageName,type NextStep} from '../../src/lib/week-stages';

 let {project}:{project:Project}=$props();
 const fail=(e:unknown)=>e instanceof ApiError?e.message:String(e);
 const locked=$derived(!!project.weekDeletionPending);
 const bbLock=$derived(lockText(project,['bb']));
 const weekDeleteLock=$derived(taskEntries(project).some(([,task])=>isActive(task))?'本周还有排队中、进行中或已暂停的任务，结束相关任务后才能删除。':null);
 const classDeleteLock=(s:Session)=>lockText(project,['session:'+s.id,'output:script:'+s.id,'output:analysis:'+s.id,'output:week']);

 // Materials in a stable order: courseware, references, course notes.
 const order:Record<string,number>={ppt:0,reading:1,bb:2};
 const materials=$derived(project.files.filter(f=>f.role in order).sort((a,b)=>order[a.role]-order[b.role]));

 // ---- reading status of each material (same data as the reading page) ----
 // Shared with the reading page (lib/reader-cache.svelte.ts): read once and again only when a
 // material's saved result changes. The key includes the kind, so after a role change a row is never
 // given the other kind's data (a courseware row given reference data broke the whole page).
 const readable=$derived(materials.filter(f=>f.role==='ppt'||f.role==='reading'&&f.parsed).map(f=>[f.role==='ppt'?'ppt':'ref',f] as const));
 $effect(()=>{
  const signatures=readable.map(([k,f])=>readerSignature(project,k,f));
  untrack(()=>{signatures;for(const [k,f] of readable)readerCache.load(project,k,f);});
 });
 const readerOf=(f:{id:string;role:string})=>(readerCache.data[readerCache.key(project.id,f.role==='ppt'?'ppt':'ref',f.id)]??null) as CoursewareReader|ReferenceReader|null;

 // ---- adding files (button or drop anywhere on the page) ----
 let picker=$state<HTMLInputElement>();
 let adding=$state<File[]|null>(null),addNote=$state('');
 let dragging=$state(0);
 function drop(e:DragEvent){e.preventDefault();dragging=0;const list=Array.from(e.dataTransfer?.files||[]);if(list.length&&!locked)adding=list;}

 // ---- course notes (Blackboard text) ----
 let bbOpen=$state(false),bbText=$state(''),bbSaving=$state(false),bbNote=$state(''),bbError=$state('');
 function openBb(){bbText=project.bbText||'';bbNote='';bbError='';bbOpen=!bbOpen;}
 async function saveBb(){
  bbSaving=true;bbNote='';bbError='';
  try{await api.saveBb(project.id,bbText);await store.refresh();bbNote='已保存。';}catch(e){bbError=fail(e);}
  finally{bbSaving=false;}
 }

 // ---- classes ----
 let adder=$state(false),newType=$state('Lecture'),newTitle=$state(''),newDate=$state(''),classError=$state(''),classBusy=$state(false);
 async function addClass(e:SubmitEvent){
  e.preventDefault();classBusy=true;classError='';
  try{await api.createSession(project.id,newType,newTitle,newDate);adder=false;newTitle='';newDate='';await store.refresh();}
  catch(err){classError=fail(err);}
  finally{classBusy=false;}
 }

 // ---- dialogs: rename and two-step delete for a class or the whole week ----
 type Dialog={kind:'rename-class';session:Session}|{kind:'delete-class';session:Session;text:string}|{kind:'rename-week'}|{kind:'delete-week';text:string};
 let dialog=$state<Dialog|null>(null),dialogError=$state(''),dialogBusy=$state(false),nameInput=$state('');
 // "本周名称和课程…": the week's name, its course and week number in one dialog.
 let placeCourse=$state(''),placeWeek=$state(0);
 const course=$derived(store.courses.find(c=>c.id===project.courseId)||null);
 const takenWeeks=$derived(new Set(store.projects.filter(p=>p.id!==project.id&&p.courseId===placeCourse&&p.week).map(p=>p.week)));
 function openRenameWeek(){
  weekMenu=false;nameInput=project.name;dialogError='';
  placeCourse=store.courses.some(c=>c.id===project.courseId)?project.courseId!:'';placeWeek=project.week||0;
  dialog={kind:'rename-week'};
 }
 const dialogLock=$derived(dialog?.kind==='delete-week'?weekDeleteLock:dialog?.kind==='delete-class'?classDeleteLock(dialog.session):null);
 let classMenu=$state<string|null>(null),weekMenu=$state(false);
 async function openDeleteClass(s:Session){
  classMenu=null;dialogError='';
  try{const plan=await api.sessionDeletePlan(project.id,s.id);dialog={kind:'delete-class',session:s,text:`${plan.title}：${plan.subtitles} 份字幕、${plan.recordings} 份录音、${plan.versions?1:0} 组当前输出（讲稿、本节 Deep Dive）。`+(plan.notes?`这节课上的 ${plan.notes} 条我的笔记会保留在"我的笔记"里。`:'')};}
  catch(e){classError=fail(e);}
 }
 async function openDeleteWeek(){
  weekMenu=false;dialogError='';
  try{const plan=await api.weekDeletePlan(project.id);dialog={kind:'delete-week',text:`${plan.name}：${plan.sessions} 节课堂、${plan.materials} 份教学材料、${plan.subtitles} 份字幕、${plan.recordings} 份录音，以及全部译文、讲稿和 Deep Dive`+(plan.notes?`，还有 ${plan.notes} 条我的笔记。`:'。')};}
  catch(e){classError=fail(e);}
 }
 async function runDialog(){
  if(!dialog)return;dialogBusy=true;dialogError='';
  try{
   if(dialog.kind==='rename-class')await api.sessionRename(project.id,dialog.session.id,nameInput.trim());
   else if(dialog.kind==='delete-class')await api.sessionDelete(project.id,dialog.session.id);
   else if(dialog.kind==='rename-week'){
    const courseId=placeCourse||null,weekNo=placeWeek||null;
    if(courseId!==(project.courseId||null)||weekNo!==(project.week||null))await api.weekPlace(project.id,courseId,weekNo);
    if(nameInput.trim()===project.name){dialog=null;await store.refresh();return;}
    const p=await api.weekRename(project.id,nameInput.trim());
    // Renaming may give the week a new id; follow it.
    if(p?.id&&p.id!==project.id){dialog=null;await store.refresh();router.go(courseHref(p.id,'overview'));return;}
   }else{
    // Leave the week's page first, so the refresh does not ask for the deleted week.
    await api.weekDelete(project.id);dialog=null;router.go('#/');await store.refresh();return;
   }
   dialog=null;await store.refresh();
  }catch(e){dialogError=fail(e);}
  finally{dialogBusy=false;}
 }

 // ---- results made with older thinking/output settings (docs/tasks/021-cache-reuse.md) ----
 // They are still used; each output can make just those again with the current settings.
 let older=$state<StaleResults|null>(null),olderError=$state(''),olderBusy=$state<string|null>(null);
 const olderKey=(item:StaleItem)=>item.mode==='session'?'script:'+item.sessionId:item.mode==='analysis'?'analysis:'+item.sessionId:'week';
 let olderFor='';
 $effect(()=>{
  // Read again when a task ends; not while one is running or queued (a paused one does not hold it back).
  const id=project.id,tasks=taskEntries(project),busy=tasks.some(([,task])=>task.status==='running'||task.status==='queued');tasks.map(([key,task])=>key+':'+task.status).join();
  untrack(()=>{if(olderFor!==id){older=null;olderFor=id;}});
  if(busy)return;
  untrack(()=>api.staleResults(id).then(r=>{if(project.id===id)older=r;},()=>{if(project.id===id)older=null;}));
 });
 async function redoOlder(item:StaleItem){
  const key=olderKey(item),previous=project.tasks?.[key]?.request;olderBusy=key;olderError='';
  try{await api.redoOlder(project.id,item,{sessionIds:item.mode==='week'?previous?.sessionIds??project.weekly?.selectedSessionIds:undefined,useNotes:previous?.useNotes});await store.refresh();}
  catch(e){olderError=fail(e);}
  finally{olderBusy=null;}
 }
 const week=$derived(weekDiveStatus(project));
 const stages=$derived(weekStages(project));
 const parts:StageName[]=['pre','inClass','post'];
 // The part in hand: the first that is not finished.
 const now=$derived(parts.find(p=>stages[p].kind!=='done')??null);
 const classDay=$derived(weekClassDay(project));
 const days=$derived(classDay?daysUntil(classDay):null);
 // A class named after its type ("Seminar") is named once; the type is a small label.
 const typeLabel:Record<string,string>={Lecture:'讲座',Seminar:'研讨',Other:'其他'};
 const plainTitle=(s:Session)=>!s.title||s.title.trim().toLowerCase()===s.type.toLowerCase();
 const scriptOf=(s:Session)=>scriptStatus(project,s);
 const diveOf=(s:Session)=>sessionDiveStatus(project,s);
 // Steps done on this page: the "去做" button acts here instead of linking to the page itself.
 let materialsBox=$state<HTMLElement>(),classesBox=$state<HTMLElement>();
 function doNext(next:NextStep){
  if(!next.action||locked)return;
  if(next.action==='add-files')picker?.click();
  else if(next.action==='add-class'){adder=true;classError='';jump('inClass');}
  else jump('pre');
 }
 const prepState=$derived(prepKind(project.prep));
 const siblings=$derived(course ? store.projects.filter(w=>w.courseId===course?.id&&w.week)
  .sort((a,b)=>a.week!-b.week!) : []);
 const index=$derived(siblings.findIndex(w=>w.id===project.id));
 const previous=$derived(index>0?siblings[index-1]:null);
 const following=$derived(index>=0?siblings[index+1]:null);
 let reviewBox=$state<HTMLElement>();
 function jump(part:StageName){
  const target=part==='pre'?materialsBox:part==='inClass'?classesBox:reviewBox;
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'start'});
 }
 // 从书桌进入时定位到对应操作，不自动打开系统文件选择器。
 const action=$derived(router.route.page==='course'&&router.route.workspace==='overview'?router.route.rest:'');
 $effect(()=>{
  if(!action)return;
  const frame=requestAnimationFrame(()=>{
   if(action==='add-class'&&!locked){adder=true;jump('inClass');}
   if(action==='materials'||action==='add-files'){
    jump('pre');
    if(action==='add-files')materialsBox?.querySelector<HTMLButtonElement>('.drop')?.focus({preventScroll:true});
   }
  });
  return ()=>cancelAnimationFrame(frame);
 });
 const weekEmpty=$derived(!project.sessions.length&&!project.files.some(f=>f.role==='ppt'||f.role==='reading'));
 const weekIncluded=$derived(weeklyAnalysis(project).available?(project.weekly?.selectedSessionIds?.length??0):null);
</script>

<input class="hidden" type="file" multiple accept=".pptx,.ppt,.pdf,.md,.txt,.srt,.mp3,.m4a,.wav,.ogg,.webm,.flac,.aac" bind:this={picker}
 onchange={e=>{const input=e.currentTarget as HTMLInputElement;const list=Array.from(input.files||[]);input.value='';if(list.length)adding=list;}}/>

<div class="overview" role="region" aria-label="本周" class:dragging={dragging>0}
 ondragenter={e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();dragging++;}}}
 ondragleave={()=>dragging=Math.max(0,dragging-1)} ondragover={e=>e.preventDefault()} ondrop={drop}>
 <header>
  <div class="crumb">
   {#if course}<a href={coursePageHref(course.id)}>{course.name}</a>{:else}未归类{/if}
   {#if project.week}<span class="slash">/</span>第 {project.week} 周{/if}
   {#if previous||following}
    <nav aria-label="切换周次">
     {#if previous}<a href={courseHref(previous.id,'overview')} title={weekLabel(previous)} aria-label={'上一周 · '+weekLabel(previous)}><Icon name="chevron-left" size={16}/></a>{/if}
     {#if following}<a href={courseHref(following.id,'overview')} title={weekLabel(following)} aria-label={'下一周 · '+weekLabel(following)}><Icon name="chevron-right" size={16}/></a>{/if}
    </nav>
   {/if}
  </div>
  <div class="title">
   <h1>{project.name}</h1>
   <p>{materials.length} 份材料 · {project.sessions.length} 节课
    {#if classDay&&days!==null} · <time datetime={classDay}>{dayText(classDay)} {days<0?'上过课':'上课'}</time>
     {#if days>=0}<b>{countdown(days)}</b>{/if}
    {/if}
   </p>
  </div>
  <div class="end">
   <button class="btn" onclick={()=>picker?.click()} disabled={locked}><Icon name="plus" size={16}/>添加文件</button>
   <div class="menu">
    <button class="btn icon" onclick={()=>weekMenu=!weekMenu} aria-haspopup="menu" aria-expanded={weekMenu} title="更多" aria-label="本周更多操作">⋯</button>
    {#if weekMenu}
     <Menu label="本周" onclose={()=>weekMenu=false}>
      <button role="menuitem" disabled={locked} onclick={openRenameWeek}>本周名称和课程…</button>
      <hr/><span class="menu-label">高级</span>
      <a role="menuitem" href={api.pptSkillUrl()}>下载 PPT 外部解析 Skill</a>
      <hr/>
      <button role="menuitem" class="danger" disabled={!!weekDeleteLock} onclick={openDeleteWeek}>{project.weekDeletionPending?'继续删除整周…':'删除整周…'}</button>
      {#if weekDeleteLock}<span class="menu-label">{weekDeleteLock}</span>{/if}
     </Menu>
    {/if}
   </div>
  </div>
 </header>
 {#if addNote}<p class="note" role="status">{addNote}</p>{/if}
 {#if project.weekDeletionPending}<p class="warn" role="alert">整周课程尚未删除完成。请在右上角 ⋯ 中继续删除。</p>{/if}


 <div class="layout">
  <aside>
   <div class="next" aria-label="下一步" role="group">
    {#if stages.next}
     <span>下一步</span>
     <strong>{stages.next.text}</strong>
     {#if stages.next.action}
      <button class="btn btn-primary" disabled={locked} onclick={()=>doNext(stages.next!)}>去做 <span aria-hidden="true">→</span></button>
     {:else}
      <a class="btn btn-primary" href={stages.next.href}>去做 <span aria-hidden="true">→</span></a>
     {/if}
    {:else}
     <span>本周进度</span>
     <strong>{now?'暂无待办':'这一周都完成了'}</strong>
    {/if}
   </div>
   <nav class="parts" aria-label="本周循环">
    {#each parts as p,i (p)}
     <button class={stages[p].kind} onclick={()=>jump(p)}>
      <em>0{i+1}</em>
      <span>{stageNames[p]}{#if now===p}<b>现在</b>{/if}</span>
      <small>{stages[p].text}</small>
     </button>
    {/each}
   </nav>
  </aside>
  <div class="contents">
   <section class="block" aria-label="课前" tabindex="-1" bind:this={materialsBox}>
    <div class="heading"><h2><em>01</em>本周材料</h2><span>可拖入文件</span></div>
    {#each materials as f (f.id)}
     <MaterialRow {project} file={f} reader={f.role==='ppt'||f.role==='reading'?readerOf(f):null} {locked}/>
    {:else}
     <button class="drop" disabled={locked} onclick={()=>picker?.click()}>
      <Icon name="plus" size={20}/>
      <strong>选择文件，或拖到这里</strong>
      <small>课件 PPT、PPTX、PDF　·　参考文献 PDF　·　课程说明 PDF、MD、TXT</small>
     </button>
    {/each}
    <div class="brief">
     <div class="section-line">
      <h3>课程说明</h3>
      <span>Blackboard</span>
      <button class="btn btn-quiet" onclick={openBb} aria-expanded={bbOpen} disabled={bbSaving||(!bbOpen&&(locked||!!bbLock))}>{bbOpen?'收起':project.bbText?.trim()?'编辑':'填写'}</button>
     </div>
     {#if bbLock}<p class="note">{bbLock}</p>{/if}
     {#if !bbOpen}
      {#if project.bbText?.trim()}<p class="excerpt">{project.bbText.trim()}</p>
      {:else}<p class="note">可在这里粘贴本周的课程说明。</p>{/if}
     {/if}
     {#if bbOpen}
      <div class="bb-edit">
       <textarea bind:value={bbText} rows="6" aria-label="课程说明" disabled={locked||!!bbLock||bbSaving}></textarea>
       <div class="row-end">{#if bbError}<ErrorNote text={bbError}/>{:else if bbNote}<span class="note">{bbNote}</span>{/if}<button class="btn" onclick={saveBb} disabled={locked||!!bbLock||bbSaving||bbText===(project.bbText||'')}>{bbSaving?'正在保存…':'保存'}</button></div>
      </div>
     {/if}

    </div>
    <div class="section-line prep">
     <div>
      <h3>课前问题</h3>
      <p class="note">{#if project.prep?.total}{prepParts(project.prep)}{project.prep.bbChanged?' · 课程说明已变化':''}{:else if hasCourseText(project)}可从课程说明中找题{:else}填写课程说明或添加 MD、TXT 文件后即可找题{/if}</p>
     </div>
     <StatusBadge kind={prepState} text={prepState==='done'?'已找题':'未开始'}/>
     <a class="btn" href={courseHref(project.id,'prep')}>打开</a>
    </div>
   </section>
   <section class="block" aria-label="课中" bind:this={classesBox} tabindex="-1">
    <div class="heading">
     <h2><em>02</em>课堂记录</h2>
     {#if !adder}<button class="btn" onclick={()=>{adder=true;classError='';}} disabled={locked}><Icon name="plus" size={16}/>添加一节课</button>{/if}
    </div>
    {#each project.sessions as s (s.id)}
     {@const pending=project.deletionPending?.sessionId===s.id}
     {@const deleteLock=classDeleteLock(s)}
     <div class="list-row">
      <span class="kind-tile {s.type==='Seminar'?'seminar':'lecture'}" title={typeLabel[s.type]||'课堂'} aria-hidden="true"><Icon name={s.type==='Seminar'?'ask':'mic'} size={16}/></span>
      <div class="name"><span class="row-title">{plainTitle(s)?s.type:s.title}</span><small class="row-sub">{s.date?dayText(s.date):'未填日期'}</small></div>
      <ul class="status chips" aria-label="本节进度">
       <li class:on={!!s.srtId}>{s.srtId?'有字幕':'无字幕'}</li>
       <li class:on={!!s.audio}>{s.audio?'有录音':'无录音'}</li>
      </ul>
      <div class="action">
       {#if pending}<button class="btn" onclick={()=>openDeleteClass(s)} disabled={!!deleteLock}>继续删除</button>
       {:else}<a class="btn" href={courseHref(project.id,'class',encodeURIComponent(s.id))}>打开</a>{/if}
      </div>
      <div class="menu-col">
       <div class="menu">
        <button class="btn icon" onclick={()=>classMenu=classMenu===s.id?null:s.id} aria-haspopup="menu" aria-expanded={classMenu===s.id} title="更多" aria-label={'更多 · '+sessionName(s)}>⋯</button>
        {#if classMenu===s.id}
         <Menu label={sessionName(s)} onclose={()=>classMenu=null}>
          <a role="menuitem" href={courseHref(project.id,'deepdive',encodeURIComponent(s.id))}>本节 Deep Dive</a>
          <button role="menuitem" disabled={locked||!!project.deletionPending} onclick={()=>{classMenu=null;nameInput=s.title;dialogError='';dialog={kind:'rename-class',session:s};}}>重命名</button>
          <hr/>
          <button role="menuitem" class="danger" disabled={locked||!!deleteLock||!!project.deletionPending&&!pending} onclick={()=>openDeleteClass(s)}>删除这节课…</button>
          {#if deleteLock}<span class="menu-label">{deleteLock}</span>{/if}
         </Menu>
        {/if}
       </div>
      </div>
     </div>
    {:else}
     {#if !adder}<div class="empty-state"><strong>还没有课堂</strong><span>添加课堂后就能上传字幕或录音。</span></div>{/if}
    {/each}
    {#if adder}
     <form class="adder" onsubmit={addClass}>
      <select bind:value={newType} aria-label="类型"><option value="Lecture">Lecture</option><option value="Seminar">Seminar</option><option value="Other">Other</option></select>
      <input type="text" bind:value={newTitle} maxlength="120" placeholder={newType+' '+(project.sessions.length+1)} aria-label="名称（可留空）"/>
      <input type="date" bind:value={newDate} aria-label="日期（可选）"/>
      <button class="btn" type="submit" disabled={classBusy||locked}>添加</button>
      <button class="btn btn-quiet" type="button" onclick={()=>adder=false}>取消</button>
     </form>
    {/if}
    {#if classError}<p class="note pad"><ErrorNote text={classError}/></p>{/if}
    {#if project.sessions.length}<p class="foot-hint">可用“添加文件”把字幕和录音分配到相应课堂。</p>{/if}
   </section>

   <section class="block" aria-label="课后" tabindex="-1" bind:this={reviewBox}>
    <div class="heading"><h2><em>03</em>讲稿与 Deep Dive</h2></div>
    {#each project.sessions as s (s.id)}
     {@const script=scriptOf(s)}
     {@const dive=diveOf(s)}
     <div class="list-row">
      <span class="kind-tile {s.type==='Seminar'?'seminar':'lecture'}" title={typeLabel[s.type]||'课堂'} aria-hidden="true"><Icon name={s.type==='Seminar'?'ask':'mic'} size={16}/></span>
      <div class="name"><span class="row-title">{plainTitle(s)?s.type:s.title}</span><small class="row-sub">本节 Deep Dive：{dive.text}</small></div>
      <div class="status"><StatusBadge kind={script.kind} text={script.kind==='done'?'讲稿已就绪':script.kind==='idle'&&!s.srtId?'等待字幕':script.kind==='idle'?'未生成讲稿':script.text}/></div>
      <div class="action">
       {#if s.generation}<a class="btn" href={courseHref(project.id,'deepdive',encodeURIComponent(s.id))}>本节 Deep Dive</a>
       {:else}<a class="btn" href={courseHref(project.id,'class',encodeURIComponent(s.id))}>打开课堂</a>{/if}
      </div>
      <div class="menu-col"></div>
     </div>
    {/each}
    <div class="list-row">
     <span class="kind-tile" aria-hidden="true">周</span>
     <!-- The whole-week Deep Dive needs something to analyse: courseware, references or a class. -->
     {#if weekEmpty}
      <div class="name"><span class="row-title">整周 Deep Dive</span><small class="row-sub">先添加课件、参考文献或课堂</small></div>
      <div class="status"></div><div class="action"></div>
     {:else}
      <div class="name"><span class="row-title">整周 Deep Dive</span><small class="row-sub">{weekIncluded===null?'可选择纳入哪些课堂':weekIncluded?'含 '+weekIncluded+' 节课':'仅本周材料'}</small></div>
      <div class="status"><StatusBadge kind={week.kind} text={week.text}/></div>
      <div class="action"><a class="btn" href={courseHref(project.id,'deepdive','week')}>打开</a></div>
     {/if}
     <div class="menu-col"></div>
    </div>
   </section>

   {#if older?.items.length}
    <section class="block older" aria-label="用旧设置生成的结果">
     <div class="heading"><h2>用旧设置生成的结果</h2></div>
     <div>
      <p class="older-note">改过思考强度或输出长度后，已有结果照常使用，不会自动重做。想用新设置时，可以只重做下面这些项。</p>
      {#each older.items as item (olderKey(item))}
       <div class="list-row">
        <span class="kind-tile" aria-hidden="true">旧</span>
        <div class="name"><span class="row-title">{item.label}</span><small class="row-sub">{item.count} 项用旧设置生成</small></div>
        <div class="status"></div>
        <div class="action"><button class="btn btn-gen" title="在后台运行，会调用模型" disabled={locked||!!olderBusy||isActive(project.tasks?.[olderKey(item)])} onclick={()=>redoOlder(item)}><Icon name="spark" size={14}/>{olderBusy===olderKey(item)?'正在开始…':'只重做这些'}</button></div>
       </div>
      {/each}
      {#if older.context}<p class="older-note">另有课程上下文 {older.context} 项用旧设置生成。它被本周所有讲稿和 Deep Dive 共用，重做会让它们全部跟着重新生成，所以这里不单独重做。</p>{/if}
      {#if olderError}<p class="older-note"><ErrorNote text={olderError}/></p>{/if}
     </div>
    </section>
   {/if}

  </div>
 </div>
 {#if dragging>0}<div class="drop-hint" aria-hidden="true">松开以添加文件</div>{/if}
</div>

{#if adding}
 <div class="upload-host">
  <AddFiles {project} files={adding} onclose={note=>{adding=null;addNote=note;}}/>
 </div>
{/if}

{#if dialog}
 <Modal title={dialog.kind==='rename-class'?'重命名课堂':dialog.kind==='rename-week'?'本周名称和课程':dialog.kind==='delete-class'?'删除这节课':'删除整周课程'} onclose={()=>dialog=null} busy={dialogBusy}>
  {#if dialog.kind==='rename-class'||dialog.kind==='rename-week'}
   <label class="field">名称<input type="text" bind:value={nameInput} maxlength="120"/></label>
   {#if dialog.kind==='rename-week'}
    <label class="field">所属课程<select bind:value={placeCourse}><option value="">未归类</option>{#each store.courses as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    <label class="field">第几周<select bind:value={placeWeek}><option value={0}>不写周次</option>{#each Array.from({length:MAX_WEEK},(_,i)=>i+1) as n}<option value={n} disabled={!!placeCourse&&takenWeeks.has(n)}>第 {n} 周{placeCourse&&takenWeeks.has(n)?'（这门课已有）':''}</option>{/each}</select></label>
    {#if !store.courses.length}<p class="hint">还没有课程。请先在课程列表中新建课程。</p>{/if}
   {/if}
  {:else}
   <p>将永久删除：</p><p><b>{dialog.text}</b></p><p>此操作不能撤销。</p>
  {/if}
  {#if dialogLock}<p>{dialogLock}</p>{/if}
  {#if dialogError}<p><ErrorNote text={dialogError}/></p>{/if}
  {#snippet actions()}
   {#if dialog!.kind==='rename-class'||dialog!.kind==='rename-week'}
    <button class="btn btn-primary" disabled={dialogBusy||!nameInput.trim()} onclick={runDialog}>保存</button>
   {:else}
    <button class="btn danger" disabled={dialogBusy||!!dialogLock} onclick={runDialog}>{dialogBusy?'正在删除…':'永久删除'}</button>
   {/if}
  {/snippet}
 </Modal>
{/if}

<style>
 .hidden{display:none;}
 .overview{margin:auto;max-width:calc(var(--y-limit) + 2 * var(--y-gutter));padding:clamp(16px,3vw,38px) var(--y-gutter) 72px;container:week/inline-size;overflow-wrap:anywhere;}
 header{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:var(--space-2) var(--space-4);padding-bottom:var(--space-5);border-bottom:1px solid var(--line);}
 .crumb,.crumb nav,.crumb nav a,.end,.heading,.section-line,.row-end,.adder{display:flex;align-items:center;gap:var(--space-2);}
 .crumb,.title p,.heading>span,.note,.foot-hint,.older-note,.section-line>span,.drop small,.parts small{color:var(--fg-muted);font-size:var(--text-xs);}
 .crumb{grid-column:1/-1;flex-wrap:wrap;}
 .crumb a{text-decoration:none;}
 .crumb a:hover{text-decoration:underline;}
 .crumb nav{gap:0;}
 .crumb nav a{width:30px;height:30px;justify-content:center;border-radius:var(--radius-sm);}
 .crumb nav a:hover,.parts button:hover{background:var(--accent-soft);}
 .slash{color:var(--fg-subtle);}
 h1{font:var(--weight-medium) clamp(28px,4cqw,40px)/1.32 var(--font-serif);letter-spacing:-.02em;}
 h2{font:600 19px/1.5 var(--font-ui);}
 h3{font:600 16px/1.5 var(--font-ui);}
 .title p,.note{margin:var(--space-1) 0 0;}
 .end,.row-end{justify-content:flex-end;}
 .menu{position:relative;}
 .layout{display:grid;grid-template-columns:minmax(215px,24%) minmax(0,1fr);align-items:start;gap:4.5%;margin-top:var(--space-6);}
 aside{position:sticky;top:var(--space-5);}
 .next{padding:clamp(18px,2.3cqw,26px);background:var(--accent-soft);border-radius:var(--radius-md);display:flex;flex-direction:column;gap:var(--space-2);align-items:flex-start;}
 .next>span,b{font-size:var(--text-xs);color:var(--accent);font-weight:var(--weight-bold);}
 .next strong{font:var(--weight-bold) var(--text-xl)/1.5 var(--font-serif);}
 .next .btn{margin-top:var(--space-2);gap:var(--space-4);}
 .parts{margin-top:var(--space-4);}
 .parts button{display:grid;grid-template-columns:32px 1fr;align-items:baseline;text-align:left;width:100%;background:none;border:0;padding:var(--space-3);border-radius:var(--radius-sm);}
 .parts button>span{font-weight:var(--weight-bold);}
 em{font:italic var(--text-lg)/1.4 var(--font-serif);color:var(--accent);}
 .parts small{grid-column:2;}
 .parts .failed small{color:var(--status-failed-fg);}
 .parts .done em{color:var(--status-done-fg);}
 b{margin-left:var(--space-2);}
 .contents{min-width:0;container:contents/inline-size;}
 .block{scroll-margin-top:var(--space-4);}
 .block+.block{margin-top:38px;}
 .heading,.section-line{justify-content:space-between;padding-bottom:var(--space-3);border-bottom:1px solid var(--line-strong);flex-wrap:wrap;}
 .heading em{margin-right:var(--space-3);}
 .heading>span{letter-spacing:.05em;}
 .block :global(.list-row){padding-inline:0;grid-template-columns:32px minmax(0,1fr) 152px 126px 32px;min-height:70px;}
 .block :global(.list-row>.status){grid-column:auto;grid-row:auto;}
 .block :global(.list-row .row-title),.block :global(.list-row .row-sub){white-space:normal;overflow-wrap:anywhere;}
 .block :global(.list-row>.action>.btn){min-width:76px;}
 .block :global(.list-row>.action){flex-wrap:wrap;}
 .block :global(.menu-list){max-height:70vh;overflow:auto;}
 .drop{display:flex;flex-direction:column;align-items:center;gap:var(--space-1);width:100%;margin-top:var(--space-4);padding:var(--space-5) var(--space-3);border:1px dashed var(--accent-line);background:transparent;color:var(--accent);border-radius:var(--radius-control);}
 .drop:hover{background:var(--accent-soft);}
 .brief{padding:var(--space-4) 0;border-bottom:1px solid var(--line);}
 .section-line{justify-content:flex-start;padding:0;border:0;}
 .section-line .btn{margin-left:auto;}
 .prep{padding:var(--space-4) 0;border-bottom:1px solid var(--line);}
 .prep>div{flex:1 1 160px;}
 .excerpt{margin:var(--space-1) 0 0;font:var(--text-md)/1.8 var(--font-reading);white-space:pre-wrap;display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;}
 .bb-edit{display:grid;gap:var(--space-2);margin-top:var(--space-2);}
 textarea{width:100%;resize:vertical;font-family:var(--font-reading);}
 .adder{flex-wrap:wrap;padding:var(--space-4) 0;}
 .adder input[type=text]{flex:1;min-width:160px;}
 .foot-hint,.older-note{margin:0;padding-top:var(--space-3);}
 .name,.field{display:flex;flex-direction:column;gap:2px;min-width:0;}
 .chips{list-style:none;padding:0;margin:0;flex-wrap:wrap;}
 .chips li{color:var(--fg-muted);font-size:var(--text-xs);white-space:nowrap;}
 .chips li+li::before{content:'·';margin-right:var(--space-1);color:var(--fg-muted);}
 .chips .on{color:var(--status-done-fg);}
 .field{font-size:var(--text-sm);font-weight:var(--weight-bold);}
 .field+.field{margin-top:var(--space-3);}
 .field :is(input,select){max-width:100%;min-width:0;}
 .upload-host :global(.item .name span){white-space:normal;overflow-wrap:anywhere;}
 @media(max-width:680px){
  .upload-host :global(.item){grid-template-columns:minmax(0,1fr) auto;gap:var(--space-2);}
  .upload-host :global(.item .name),.upload-host :global(.item .pick){grid-column:1/-1;}
  .upload-host :global(.item select){min-width:0;max-width:100%;flex:1;}
  .upload-host :global(.item .note){overflow-wrap:anywhere;}
 }
 .warn{color:var(--status-stale-fg);font-size:var(--text-sm);}
 .overview.dragging .contents{outline:2px dashed var(--accent);outline-offset:4px;}
 .drop-hint{position:fixed;left:50%;bottom:var(--space-6);transform:translateX(-50%);padding:var(--space-2) var(--space-4);border-radius:var(--radius-control);background:var(--accent);color:var(--on-accent);font-size:var(--text-sm);pointer-events:none;}
 @container week (max-width:825px){
  .layout{grid-template-columns:minmax(0,1fr);gap:var(--space-5);margin-top:var(--space-4);}
  aside{position:static;}
  .next{display:grid;grid-template-columns:1fr auto;gap:var(--space-1);}
  .next .btn{grid-column:2;grid-row:1/3;margin:0;align-self:center;}
  .parts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:var(--space-1);}
  .parts button{display:block;padding:var(--space-2);}
  .parts small{display:block;}
  .parts em{display:none;}
 }
 @container week (max-width:490px){
  header{grid-template-columns:1fr;gap:var(--space-3);}
  .end{justify-content:space-between;}
  .next strong{font-size:var(--text-lg);}
  .parts button{padding-inline:var(--space-1);}
  .parts b{margin-left:var(--space-1);}
 }
 @container contents (max-width:635px){
  .block :global(.list-row){grid-template-columns:32px minmax(0,1fr) auto 32px;gap:var(--space-1) var(--space-2);}
  .block :global(.list-row>.status){grid-column:2/-1;grid-row:2;}
  .block :global(.list-row>.action>.btn){min-width:0;padding-inline:var(--space-2);}
 }
 @container contents (max-width:390px){
  .block :global(.list-row){grid-template-columns:32px minmax(0,1fr) auto 32px;}
  .block :global(.list-row>.name){grid-column:2/4;}
  .block :global(.list-row>.menu-col){grid-column:4;grid-row:1;}
  .block :global(.list-row>.status){grid-column:1/3;grid-row:2;}
  .block :global(.list-row>.action){grid-column:3/-1;grid-row:2;}
  .heading em{margin-right:var(--space-2);}
  h2{font-size:var(--text-lg);}
 }
</style>
