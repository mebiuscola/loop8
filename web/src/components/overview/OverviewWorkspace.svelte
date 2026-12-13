<script lang="ts">
 // The week page (card 030; was "概览"): where this week is up to, in class order 课前 → 课中 →
 // 课后, led by one next step. The one home for adding files, materials' status, adding classes,
 // and the week's own rename / delete. Each other thing has its own workspace; here it only shows
 // its state and links there.
 import {untrack} from 'svelte';
 import Icon from '../Icon.svelte';
 import Modal from '../Modal.svelte';
 import StatusBadge from '../StatusBadge.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import MaterialRow from './MaterialRow.svelte';
 import AddFiles from './AddFiles.svelte';
 import {api,ApiError,type CoursewareReader,type Project,type ReferenceReader,type Session,type StaleItem,type StaleResults} from '../../lib/api';
 import {router,courseHref} from '../../lib/router.svelte';
 import {store} from '../../lib/store.svelte';
 import {readerCache,readerSignature} from '../../lib/reader-cache.svelte';
 import {scriptStatus,sessionTitle,sessionTypeLabel} from '../../lib/classroom';
 import {sessionDiveStatus,weekDiveStatus,weeklyAnalysis} from '../../lib/deepdive';
 import {isActive,lockText} from '../../lib/task-controls';
 import {taskEntries} from '../../lib/status';
 import {MAX_WEEK,weekTopic} from '../../lib/courses';
 import Menu from '../Menu.svelte';
 import {weekStages,weekClassDay,prepKind,hasCourseText,dayText,daysUntil,countdown,stageNames,sessionName,type StageName,type NextStep} from '../../lib/week-stages';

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
  try{const plan=await api.sessionDeletePlan(project.id,s.id);dialog={kind:'delete-class',session:s,text:`${plan.title}：${plan.subtitles} 份字幕、${plan.recordings} 份录音、${plan.versions?1:0} 组当前输出（讲稿、本节 Deep Dive）。`+(plan.notes?`这节课上的 ${plan.notes} 条我的笔记会保留在“我的笔记”里。`:'')};}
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
 const scriptOf=(s:Session)=>scriptStatus(project,s);
 const diveOf=(s:Session)=>sessionDiveStatus(project,s);
 // Steps done on this page: the “去做” button acts here instead of linking to the page itself.
 let materialsBox=$state<HTMLElement>(),classesBox=$state<HTMLElement>();
 function doNext(event:MouseEvent,next:NextStep){
  if(!next.action)return;
  event.preventDefault();
  if(next.action==='add-files'){if(!locked)picker?.click();}
  else if(next.action==='add-class'){adder=true;classError='';classesBox?.scrollIntoView({behavior:'smooth',block:'center'});}
  else materialsBox?.scrollIntoView({behavior:'smooth',block:'start'});
 }
 const prepState=$derived(prepKind(project.prep));
 // Ring arcs: three thirds, coloured by each part's state.
 const weekEmpty=$derived(!project.sessions.length&&!project.files.some(f=>f.role==='ppt'||f.role==='reading'));
 const weekIncluded=$derived(weeklyAnalysis(project).available?(project.weekly?.selectedSessionIds?.length??0):null);
</script>

<input class="hidden" type="file" multiple accept=".pptx,.ppt,.pdf,.md,.txt,.srt,.mp3,.m4a,.wav,.ogg,.webm,.flac,.aac" bind:this={picker}
 onchange={e=>{const input=e.currentTarget as HTMLInputElement;const list=Array.from(input.files||[]);input.value='';if(list.length)adding=list;}}/>

<div class="overview" role="region" aria-label="本周" class:dragging={dragging>0}
 ondragenter={e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();dragging++;}}}
 ondragleave={()=>dragging=Math.max(0,dragging-1)} ondragover={e=>e.preventDefault()} ondrop={drop}>
 <header class="page-head">
  <div class="title-block">
   <p class="eyebrow">
    {#if course||project.week}<span>{course?.name||'未归类'}{project.week?' · 第 '+project.week+' 周':''}</span>{/if}
    {#if classDay}<span class="dotsep" aria-hidden="true">·</span><span>{dayText(classDay)} {days!==null&&days<0?'上过课':'上课'}</span>{#if days!==null&&days>=0}<span class="chip chip-now">{countdown(days)}</span>{/if}{/if}
   </p>
   <h1>{weekTopic(project,course?.name)||'第 '+project.week+' 周'}</h1>
  </div>
  <div class="end">
   {#if stages.next?.action!=='add-files'}<button class="btn add-files" onclick={()=>picker?.click()} disabled={locked}><Icon name="plus" size={16}/>添加文件</button>{/if}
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

 <div class="top">
  <section class="card next-step" aria-label="下一步">
   <div class="ns-text">
    <span class="label">下一步</span>
    {#if stages.next}<strong>{stages.next.text}</strong>{:else}<strong>这一周都完成了</strong><span class="note">下一周从课前重新开始。</span>{/if}
   </div>
   {#if stages.next}<a class="btn btn-primary btn-lg" href={stages.next.href} onclick={e=>doNext(e,stages.next!)}>{stages.next.action==='add-files'?'添加文件':stages.next.action==='add-class'?'添加一节课':'去做'}</a>{/if}
  </section>
  <section class="card ring" aria-label="本周循环">
   <ol>
    {#each parts as p (p)}
     <li class={stages[p].kind} class:now={now===p}><span class="bar" aria-hidden="true"></span><span class="part">{stageNames[p]}{#if now===p}<span class="visually-hidden">（现在）</span>{/if}</span><small title={stages[p].text}>{stages[p].text}</small></li>
    {/each}
   </ol>
  </section>
 </div>

 <section class="card block" aria-label="课前" bind:this={materialsBox}>
  <div class="card-head"><h2>课前</h2><span class="desc">材料和课前问题</span></div>
  <div class="list-row">
   <span class="kind-tile" aria-hidden="true"><Icon name="question" size={16}/></span>
   <div class="name"><span class="row-title">课前问题</span>
    <small class="row-sub">{#if project.prep?.total}{project.prep.total} 道题 · {project.prep.final}/{project.prep.total} 已定稿{project.prep.bbChanged?' · 课程说明已变化':''}{:else if hasCourseText(project)}还没找题{:else}先填写课程说明，再从里面找题{/if}</small></div>
   <div class="status"><StatusBadge kind={prepState} text={prepState==='done'?'已定稿':prepState==='running'?'进行中':'未开始'}/></div>
   <div class="action"><a class="btn" href={courseHref(project.id,'prep')}>打开</a></div>
   <div class="menu-col"></div>
  </div>
  <div class="list-row">
   <span class="kind-tile" aria-hidden="true"><Icon name="text" size={16}/></span>
   <div class="name"><span class="row-title">课程说明（Blackboard 文字）</span><small class="row-sub">{project.bbText?.trim()?project.bbText.trim().slice(0,80)+(project.bbText.trim().length>80?'…':''):'可选：粘贴本周 Blackboard 上的课程说明'}</small>{#if bbLock}<small class="row-sub">{bbLock}</small>{/if}</div>
   <div class="status"><StatusBadge kind={project.bbText?.trim()?'done':'idle'} text={project.bbText?.trim()?'已保存':'未填写'}/></div>
   <div class="action"><button class="btn" onclick={openBb} aria-expanded={bbOpen} disabled={!bbOpen&&(locked||!!bbLock)}>{bbOpen?'收起':project.bbText?.trim()?'编辑':'填写'}</button></div>
   <div class="menu-col"></div>
  </div>
  {#if bbOpen}
   <div class="bb-edit">
    <textarea bind:value={bbText} rows="6" aria-label="课程说明" disabled={locked||!!bbLock||bbSaving}></textarea>
    <div class="row-end">{#if bbError}<ErrorNote text={bbError}/>{:else if bbNote}<span class="note">{bbNote}</span>{/if}<button class="btn" onclick={saveBb} disabled={locked||!!bbLock||bbSaving||bbText===(project.bbText||'')}>{bbSaving?'正在保存…':'保存'}</button></div>
   </div>
  {/if}
  {#each materials as f (f.id)}
   <MaterialRow {project} file={f} reader={f.role==='ppt'||f.role==='reading'?readerOf(f):null} {locked}/>
  {:else}
   <div class="empty-state">
    <strong>还没有课件或参考文献</strong>
    <span>可以直接把文件拖到这个页面。课件：PPTX / PPT / PDF；参考文献：PDF；课程说明：PDF / MD / TXT。</span>
   </div>
  {/each}
 </section>

 <section class="card block" aria-label="课中" bind:this={classesBox}>
  <div class="card-head"><h2>课中</h2><span class="desc">课堂、字幕和录音</span>
   <div class="end">{#if !adder}<button class="btn" onclick={()=>{adder=true;classError='';}} disabled={locked}><Icon name="plus" size={16}/>添加一节课</button>{/if}</div></div>
  {#each project.sessions as s (s.id)}
   {@const pending=project.deletionPending?.sessionId===s.id}
   {@const deleteLock=classDeleteLock(s)}
   <div class="list-row">
    <span class="kind-tile {s.type==='Seminar'?'seminar':'lecture'}" aria-hidden="true"><Icon name="mic" size={16}/></span>
    <div class="name"><span class="row-title">{sessionTitle(s)}</span><small class="row-sub">{s.date?dayText(s.date):'未填日期'}</small></div>
    <div class="status" aria-label="本节进度"><StatusBadge kind={s.srtId?'done':'idle'} text={s.srtId&&s.audio?'已齐全 · 有字幕和录音':s.srtId?'有字幕':s.audio?'缺字幕 · 有录音':'缺字幕'} compact/></div>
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
   {#if !adder}<div class="empty-state"><strong>还没有课堂</strong><span>添加一节课后，再上传它的字幕或录音。</span></div>{/if}
  {/each}
  {#if adder}
   <form class="adder" onsubmit={addClass}>
    <select bind:value={newType} aria-label="类型"><option value="Lecture">讲座</option><option value="Seminar">研讨</option><option value="Other">其他</option></select>
    <input type="text" bind:value={newTitle} maxlength="120" placeholder={'例如：第 '+(project.sessions.length+1)+' 次'+(sessionTypeLabel[newType]||'')} aria-label="名称（可留空）"/>
    <input type="date" bind:value={newDate} aria-label="日期（可选）"/>
    <button class="btn" type="submit" disabled={classBusy}>添加</button>
    <button class="btn btn-quiet" type="button" onclick={()=>adder=false}>取消</button>
   </form>
  {/if}
  {#if classError}<p class="note pad"><ErrorNote text={classError}/></p>{/if}
  <p class="foot-hint">字幕和录音可以在“添加文件”里指定给某节课，也可以打开这节课后上传。</p>
 </section>

 <section class="card block" aria-label="课后">
  <div class="card-head"><h2>课后</h2><span class="desc">讲稿和 Deep Dive</span></div>
  {#each project.sessions as s (s.id)}
   {@const script=scriptOf(s)}
   {@const dive=diveOf(s)}
   <div class="list-row">
    <span class="kind-tile {s.type==='Seminar'?'seminar':'lecture'}" aria-hidden="true"><Icon name="mic" size={16}/></span>
    <div class="name"><span class="row-title">{sessionTitle(s)}</span><small class="row-sub">本节 Deep Dive：{dive.text}</small></div>
    <div class="status"><StatusBadge kind={script.kind} text={script.kind==='done'?'讲稿已就绪':script.kind==='idle'&&!s.srtId?'等待字幕':script.kind==='idle'?'未生成讲稿':script.text} compact/></div>
    <div class="action">{#if s.generation}<a class="btn" href={courseHref(project.id,'deepdive',encodeURIComponent(s.id))}>Deep Dive</a>{/if}</div>
    <div class="menu-col"></div>
   </div>
  {/each}
  <div class="list-row">
   <span class="kind-tile" aria-hidden="true"><Icon name="calendar" size={16}/></span>
   <!-- The whole-week Deep Dive needs something to analyse: courseware, references or a class. -->
   {#if weekEmpty}
    <div class="name"><span class="row-title">整周 Deep Dive</span><small class="row-sub">先添加课件、参考文献或课堂</small></div>
    <div class="status"></div><div class="action"></div>
   {:else}
    <div class="name"><span class="row-title">整周 Deep Dive</span><small class="row-sub">{weekIncluded===null?'可选择纳入哪些课堂':weekIncluded?'含 '+weekIncluded+' 节课':'仅本周材料'}</small></div>
    <div class="status"><StatusBadge kind={week.kind} text={week.text} compact/></div>
    <div class="action"><a class="btn" href={courseHref(project.id,'deepdive','week')}>打开</a></div>
   {/if}
   <div class="menu-col"></div>
  </div>
 </section>

 {#if older?.items.length}
  <section class="card block older" aria-label="用旧设置生成的结果">
   <div class="card-head"><h2>用旧设置生成的结果</h2></div>
   <div>
    <p class="older-note">改过思考强度或输出长度后，已有结果照常使用，不会自动重做。想用新设置时，可以只重做下面这些项。</p>
    {#each older.items as item (olderKey(item))}
     <div class="list-row">
      <span class="kind-tile" aria-hidden="true"><Icon name="history" size={16}/></span>
      <div class="name"><span class="row-title">{item.label}</span><small class="row-sub">{item.count} 项用旧设置生成</small></div>
      <div class="status"></div>
      <div class="action"><button class="btn" disabled={locked||!!olderBusy||isActive(project.tasks?.[olderKey(item)])} onclick={()=>redoOlder(item)}>{olderBusy===olderKey(item)?'正在开始…':'只重做这些'}</button></div>
     </div>
    {/each}
    {#if older.context}<p class="older-note">另有课程上下文 {older.context} 项用旧设置生成。它被本周所有讲稿和 Deep Dive 共用，重做会让它们全部跟着重新生成，所以这里不单独重做。</p>{/if}
    {#if olderError}<p class="older-note"><ErrorNote text={olderError}/></p>{/if}
   </div>
  </section>
 {/if}

 {#if dragging>0}<div class="drop-hint" aria-hidden="true">松开以添加文件</div>{/if}
</div>

{#if adding}
 <AddFiles {project} files={adding} onclose={note=>{adding=null;addNote=note;}}/>
{/if}

{#if dialog}
 <Modal title={dialog.kind==='rename-class'?'重命名课堂':dialog.kind==='rename-week'?'本周名称和课程':dialog.kind==='delete-class'?'删除这节课':'删除整周课程'} onclose={()=>dialog=null} busy={dialogBusy}>
  {#if dialog.kind==='rename-class'||dialog.kind==='rename-week'}
   <label class="field">名称<input type="text" bind:value={nameInput} maxlength="120"/></label>
   {#if dialog.kind==='rename-week'}
    <label class="field">所属课程<select bind:value={placeCourse}><option value="">未归类</option>{#each store.courses as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    <label class="field">第几周<select bind:value={placeWeek}><option value={0}>不写周次</option>{#each Array.from({length:MAX_WEEK},(_,i)=>i+1) as n}<option value={n} disabled={!!placeCourse&&takenWeeks.has(n)}>第 {n} 周{placeCourse&&takenWeeks.has(n)?'（这门课已有）':''}</option>{/each}</select></label>
    {#if !store.courses.length}<p class="hint">还没有课程。可以在左栏底部“新建课程”。</p>{/if}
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
 .overview{position:relative;max-width:var(--page-wide);margin:0 auto;padding:var(--space-6) var(--space-6) 64px;container:week/inline-size;}
 .page-head h1{min-width:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;text-wrap:balance;}
 .title-block{display:flex;flex-direction:column;min-width:0;}
 .eyebrow{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2);}
 .dotsep{color:var(--fg-subtle);}
 .menu{position:relative;}

 .top{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:var(--space-4);margin-bottom:var(--space-5);}
 .next-step{display:flex;align-items:center;gap:var(--space-4);padding:var(--space-5);background:linear-gradient(135deg,var(--accent-soft),var(--bg-raised) 70%);border-color:var(--accent-line);}
 .ns-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:var(--space-1);}
 .next-step .label{font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--accent);}
 .next-step strong{font-family:var(--font-display);font-optical-sizing:auto;font-size:var(--text-lg);font-weight:var(--weight-heavy);line-height:1.4;}
 .ring{padding:var(--space-5);display:flex;align-items:center;}
 .ring ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-3);width:100%;}
 .ring li{display:flex;flex-direction:column;gap:6px;min-width:0;font-size:var(--text-sm);}
 /* Filled by how far the part has come: empty, half (under way), full; a failure shows full in red. */
 .ring .bar{position:relative;height:4px;border-radius:2px;background:var(--progress-idle);overflow:hidden;}
 .ring .bar::after{content:'';position:absolute;inset:0 auto 0 0;width:0;border-radius:2px;background:var(--progress-done);}
 .ring li.done .bar::after{width:100%;}
 .ring li.running .bar::after{width:50%;}
 .ring li.failed .bar::after{width:100%;background:var(--progress-failed);}
 .ring li .part{display:flex;align-items:center;gap:var(--space-2);height:24px;font-weight:var(--weight-medium);white-space:nowrap;}
 /* The stage you are in: its name in the accent and a thicker bar, no extra chip. */
 .ring li.now .part{color:var(--accent);font-weight:var(--weight-heavy);}
 .ring li.now .bar{height:6px;margin-top:-1px;margin-bottom:-1px;}
 .ring li small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .ring li small{font-size:var(--text-xs);color:var(--fg-muted);}
 .ring li.failed small{color:var(--status-failed-fg);}

 .block{margin-bottom:var(--space-5);overflow:visible;}
 .name{display:flex;flex-direction:column;gap:2px;min-width:0;}
 .bb-edit{padding:var(--space-3) var(--space-5) var(--space-4);border-bottom:1px solid var(--line);display:flex;flex-direction:column;gap:var(--space-2);background:var(--paper-50);}
 textarea{width:100%;resize:vertical;font-size:var(--text-sm);}
 .row-end{display:flex;justify-content:flex-end;align-items:center;gap:var(--space-2);}
 .adder{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2);padding:var(--space-3) var(--space-5);border-top:1px solid var(--line);background:var(--paper-50);}
 .adder input[type=text]{flex:1;min-width:160px;}
 .foot-hint{margin:0;padding:var(--space-3) var(--space-5);border-top:1px solid var(--line);color:var(--fg-muted);font-size:var(--text-xs);font-weight:var(--weight-regular);}
 .note{color:var(--fg-muted);font-size:var(--text-xs);}
 .note.pad{margin:0;padding:var(--space-2) var(--space-5);}
 .warn{color:var(--status-stopped-fg);font-size:var(--text-sm);}
 .field{display:flex;flex-direction:column;gap:var(--space-1);font-size:var(--text-sm);font-weight:var(--weight-bold);}
 .field+.field{margin-top:var(--space-3);}
 .older-note{margin:0;padding:var(--space-3) var(--space-5);color:var(--fg-muted);font-size:var(--text-xs);border-bottom:1px solid var(--line);}
 .overview.dragging .block{outline:2px dashed var(--accent);outline-offset:2px;}
 .drop-hint{position:fixed;left:50%;bottom:var(--space-6);transform:translateX(-50%);padding:var(--space-2) var(--space-4);border-radius:var(--radius-pill);background:var(--accent-strong);color:var(--white);font-size:var(--text-sm);pointer-events:none;}
 @container week (max-width:1060px){.top{grid-template-columns:1fr;}}
 /* A narrow week page: the status word moves under the name; action and ⋯ stay on the first line. */
 @container week (max-width:680px){
  .block :global(.list-row){grid-template-columns:32px minmax(0,1fr) auto 32px;padding-left:var(--space-4);}
  .block :global(.list-row>.status){grid-column:2/-1;grid-row:2;}
 }
 /* A phone: the three stages stack, each one line of bar, name and fact. */
 @container week (max-width:520px){
  .ring ol{grid-template-columns:1fr;gap:var(--space-2);}
  .ring li{display:grid;grid-template-columns:56px 48px minmax(0,1fr);align-items:center;gap:var(--space-2);}
 }
 @media (max-width:760px){
  .overview{padding:var(--space-4) var(--space-3);}
  .page-head{flex-wrap:wrap;}
 }
</style>
