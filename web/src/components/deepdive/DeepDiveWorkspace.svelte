<script lang="ts">
 // Deep Dive: one list on the left (the whole week, then each class), the chosen analysis on the right.
 // Generation only starts from the button (AGENTS.md rule 6).
 import {shortStatus} from '../../lib/status';
 import {flipMenu} from '../../lib/menu-flip';
 import {untrack} from 'svelte';
 import Icon from '../Icon.svelte';
 import StatusBadge from '../StatusBadge.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import TaskButtons from '../TaskButtons.svelte';
 import RichText from '../RichText.svelte';
 import {api,ApiError,type Project,type Session} from '../../lib/api';
 import {router,courseHref} from '../../lib/router.svelte';
 import {store} from '../../lib/store.svelte';
 import {askContext} from '../../lib/ask-context.svelte';
 import {notes} from '../../lib/notes.svelte';
 import {notesKey} from '../../lib/notes';
 import {scriptStale,sessionTitle} from '../../lib/classroom';
 import {sessionAnalysis,sessionDiveStatus,weekDiveStatus,weeklyAnalysis,shortDate} from '../../lib/deepdive';
 import {isActive,taskStage,taskWord} from '../../lib/task-controls';
 import {citations} from '../../lib/citations.svelte';
 import {tick} from 'svelte';

 let {project,rest}:{project:Project;rest:string}=$props();

 // rest = "week" | "<sessionId>"
 const sessions=$derived(project.sessions);
 const session=$derived(sessions.find(s=>s.id===rest.split('/')[0])||null);
 const isWeek=$derived(!session);
 const taskKey=$derived(session?'analysis:'+session.id:'week');
 const task=$derived(project.tasks?.[taskKey]);
 const active=$derived(isActive(task));
 const href=(id:string)=>courseHref(project.id,'deepdive',encodeURIComponent(id));

 const status=$derived(session?sessionDiveStatus(project,session):weekDiveStatus(project));
 const result=$derived(session?sessionAnalysis(project,session):weeklyAnalysis(project));
 const generated=$derived(session?shortDate(session.analysis?.generated||session.generated):shortDate(project.weekly?.generated));

 // ---- which classes the weekly analysis includes (kept per course while the app is open) ----
 const ready=$derived(sessions.filter(s=>s.generation));
 let chosen=$state<Record<string,{ids:string[];known:string[]}>>({});
 const choice=$derived.by(()=>{
  if(active&&task?.request?.sessionIds)return new Set(task.request.sessionIds);
  const saved=chosen[project.id];
  const ids=saved?saved.ids:project.weekly?.selectedSessionIds||ready.map(s=>s.id);
  // Classes whose transcript became ready since are included by default, as before.
  const known=saved?saved.known:project.weekly?.availableSessionIds||ready.map(s=>s.id);
  return new Set([...ids,...ready.filter(s=>!known.includes(s.id)).map(s=>s.id)].filter(id=>ready.some(s=>s.id===id)));
 });
 function toggle(id:string,on:boolean){
  const next=new Set(choice);on?next.add(id):next.delete(id);
  chosen[project.id]={ids:[...next],known:ready.map(s=>s.id)};
 }

 // ---- the document, cached per generation ----
 const docKey=$derived(session?(result.available?session.id+'|'+(session.analysis?.generation||session.generation):''):(result.available?'week|'+project.weekly?.generation:''));
 let docs=$state<Record<string,string|null>>({});
 let docError=$state('');
 $effect(()=>{
  const key=docKey,scope=session?session.id:'week',name=session?'Deep_Dive.md':'Weekly_Deep_Dive.md';
  if(!key)return;
  untrack(()=>{
   if(key in docs)return;
   docs[key]=null;docError='';
   api.outputText(project.id,name,scope).then(t=>docs[key]=t,e=>{delete docs[key];docError=e instanceof ApiError?e.message:String(e);});
  });
 });
 // The page header already names the document, so a leading "# title" line is not repeated.
 const doc=$derived.by(()=>{const t=docKey?docs[docKey]:null;return typeof t==='string'?t.replace(/^\s*# [^\n]*\n+/,''):t;});

 $effect(()=>{
  askContext.set(session?{label:sessionTitle(session),scope:session.id,focus:null}:{label:'本周课',scope:'week',focus:null});
 });
 $effect(()=>()=>askContext.set(null));

 // ---- the one primary action ----
 const waitingForScript=$derived(session&&isActive(project.tasks?.['script:'+session.id]));
 const canGenerate=$derived(!session||waitingForScript||!!session.generation&&!scriptStale(project,session));
 const action=$derived.by(()=>{
  if(!canGenerate)return null;
  if(status.kind==='done')return null;
  const what=session?'本节 Deep Dive':'整周 Deep Dive';
  return (result.available?'更新':'生成')+what;
 });
 // 我的笔记: given to the model unless turned off here (remembered); what the result used is shown.
 const NOTES_KEY='classroom.next.diveUseNotes';
 let useNotes=$state((()=>{try{return localStorage.getItem(NOTES_KEY)!=='0';}catch{return true;}})());
 $effect(()=>{try{localStorage.setItem(NOTES_KEY,useNotes?'1':'0');}catch{/* private mode */}});
 const scopeNotes=$derived(notes.list.filter(n=>!session||n.anchor.type!=='session'||n.anchor.sessionId===session.id));
 const meta=$derived(session?session.analysis:project.weekly?.analysis);
 const notesUsed=$derived(meta?.notesUsed??0);
 // Notes are never a reason to call a Deep Dive outdated; this only says they changed since.
 // The notes this Deep Dive read are remembered as a key (lib/notes.mjs notesKey); a different key now means they changed.
 const notesChanged=$derived(result.available&&notes.loaded&&!!meta?.notesKey&&meta.notesKey!==notesKey(scopeNotes));
 let starting=$state(false),actionError=$state('');
 async function generate(){
  starting=true;actionError='';menuOpen=false;
  try{
   if(session)await api.processAnalysis(project.id,session.id,useNotes);
   else await api.processWeek(project.id,sessions.filter(s=>choice.has(s.id)).map(s=>s.id),useNotes);
   await store.refresh();
  }catch(e){actionError=e instanceof ApiError?e.message:String(e);}
  finally{starting=false;}
 }

 let menuOpen=$state(false);
 let menuWrap=$state<HTMLElement>();
 // The whole-week result opens with a two-language list of included classes (lib/study.mjs); the dropdown
 // above already says that, so the page leaves those two lines out (the downloaded Markdown keeps them).
 const shownDoc=$derived(typeof doc==='string'?doc.replace(/^> (已纳入课堂|未纳入课堂) \/ (Included|Excluded) sessions:.*\n?/gm,''):doc);
 let scopeOpen=$state(false),scopeWrap=$state<HTMLElement>();
 function outside(event:MouseEvent){
  if(menuOpen&&menuWrap&&!menuWrap.contains(event.target as Node))menuOpen=false;
  if(scopeOpen&&scopeWrap&&!scopeWrap.contains(event.target as Node))scopeOpen=false;
 }
 const listStatus=(s:Session)=>sessionDiveStatus(project,s);
 // The list keeps names readable: a short word here, the full status as a tooltip and in the header.
 // The same word as the toolbar badge for the same state (shortStatus), always words, never symbols.
 const short=(st:{kind:string;text:string},key:string)=>taskWord(project.tasks?.[key])||(st.text.startsWith('需要')?'无讲稿':shortStatus(st.text));
 const weekStatus=$derived(weekDiveStatus(project));
 // Coming back from a citation (card 025): the document opens where it was left.
 let body=$state<HTMLElement>();
 $effect(()=>{
  const back=citations.back;
  if(!back||typeof doc!=='string'||!body||back.hash!==location.hash)return;
  untrack(()=>{const to=back.scroll;citations.back=null;if(to>=0)tick().then(()=>{if(body)body.scrollTop=to;});});
 });
 const citationIssues=$derived((session?session.analysis?.citationIssues:project.weekly?.analysis?.citationIssues)?.length||0);
</script>

<svelte:window onclick={outside} onkeydown={e=>{if(e.key==='Escape'){menuOpen=false;scopeOpen=false;}}}/>

<!-- The layout follows the width of the work area (sidebar and Ask panel included), not the window. -->
<div class="fit">
<div class="dive">
 <nav class="list" aria-label="Deep Dive 清单">
  <a href={href('week')} class:on={isWeek} aria-current={isWeek?'page':undefined}>
   <span class="name">整周 Deep Dive</span>
   <span class="mini {weekStatus.kind}" title={weekStatus.text}>{short(weekStatus,'week')}</span>
  </a>
  <div class="sep" role="separator"></div>
  <span class="label">本节 Deep Dive</span>
  {#each sessions as s (s.id)}
   {@const st=listStatus(s)}
   <a href={href(s.id)} title={sessionTitle(s)} class:on={session?.id===s.id} aria-current={session?.id===s.id?'page':undefined}>
    <span class="name">{sessionTitle(s)}</span>
    <span class="mini {st.kind}" title={st.text}>{short(st,'analysis:'+s.id)}</span>
   </a>
  {:else}
   <span class="none">本周还没有课堂记录。</span>
  {/each}
 </nav>

 <section class="main">
  <header class="head">
   <select class="phone-pick" aria-label="选择 Deep Dive" value={isWeek?'week':session?.id??''} onchange={e=>router.go(href((e.currentTarget as HTMLSelectElement).value))}>
    <option value="week">整周 Deep Dive · {short(weekStatus,'week')}</option>
    {#each sessions as s (s.id)}<option value={s.id}>{sessionTitle(s)} · {short(listStatus(s),'analysis:'+s.id)}</option>{/each}
   </select>
   <div class="title">
    <h1>{session?sessionTitle(session):'整周 Deep Dive'}</h1>
    <StatusBadge kind={status.kind} text={status.text+(generated&&result.available?' · '+generated:'')} compact/>
   </div>
   <div class="end">
    {#if !active&&canGenerate&&(action||result.available)}<label class="use-notes" title="把我的笔记作为单独的一栏交给 AI；用到时标（我的笔记），不当作课堂或文献证据"><input type="checkbox" role="switch" bind:checked={useNotes}/>参考我的笔记{#if scopeNotes.length}（{scopeNotes.length} 条）{/if}</label>{/if}
    <!-- Which classes the whole-week Deep Dive takes in: a dropdown beside the main button, so the toolbar stays one row. -->
    {#if isWeek}
     <div class="menu" bind:this={scopeWrap}>
      <button class="btn" onclick={()=>scopeOpen=!scopeOpen} aria-haspopup="true" aria-expanded={scopeOpen}>纳入：{choice.size?choice.size+' 节课':'仅教学材料'}<Icon name="chevron-down" size={14}/></button>
      {#if scopeOpen}
       <div class="menu-list scope" role="group" aria-label="纳入的课堂">
        <label class="always" title="始终纳入：整周 Deep Dive 总会分析本周教学材料"><input type="checkbox" checked disabled/>本周教学材料</label>
        {#each sessions as s (s.id)}
         <label class:off={!s.generation} title={s.generation?(scriptStale(project,s)?'讲稿待更新：纳入后会注明使用的是旧讲稿':''):'这节课还没有讲稿，不能纳入'}>
          <input type="checkbox" checked={choice.has(s.id)} disabled={!s.generation||active} onchange={e=>toggle(s.id,(e.currentTarget as HTMLInputElement).checked)}/>
          <span class="scope-name">{sessionTitle(s)}{#if !s.generation}<small>（无讲稿）</small>{:else if scriptStale(project,s)}<small>（讲稿待更新）</small>{/if}</span>
         </label>
        {:else}
         <span class="menu-label">本周还没有课堂</span>
        {/each}
       </div>
      {/if}
     </div>
    {/if}
    {#if task&&active}<TaskButtons courseId={project.id} {taskKey} {task} primary disabled={starting}/>
    {:else if action&&result.available}<button class="btn btn-primary" onclick={generate} disabled={starting}><Icon name="spark" size={16}/>{starting?'正在开始…':action}</button>{/if}
    <div class="menu" bind:this={menuWrap}>
     <button class="btn btn-quiet icon" onclick={()=>menuOpen=!menuOpen} aria-haspopup="menu" aria-expanded={menuOpen} title="更多">⋯</button>
     {#if menuOpen}
      <div class="menu-list" role="menu" use:flipMenu>
       {#if result.available}<label class="menu-switch" title="鼠标停在引文上时，显示被引用的原文和所在段落的译文"><input type="checkbox" role="switch" checked={citations.preview} onchange={e=>citations.setPreview((e.currentTarget as HTMLInputElement).checked)}/>引文预览</label><div class="menu-sep" role="separator"></div>{/if}
       {#if result.available&&status.kind==='done'&&canGenerate}<button role="menuitem" disabled={starting} onclick={generate}>重新生成{session?'本节':'整周'} Deep Dive</button>{/if}
       {#if session}<a role="menuitem" href={courseHref(project.id,'class',encodeURIComponent(session.id))}>打开这节课的讲稿</a>{/if}
       {#if result.available}
        <div class="menu-sep" role="separator"></div><span class="menu-label">下载</span>
        <a role="menuitem" href={api.outputUrl(project.id,session?'Deep_Dive.md':'Weekly_Deep_Dive.md',session?session.id:'week')}>{session?'本节':'整周'} Deep Dive（Markdown）</a>
       {/if}
       {#if !session||!result.available}<span class="menu-label">没有更多操作</span>{/if}
      </div>
     {/if}
    </div>
   </div>
  </header>


  {#if actionError||active&&taskStage(task)||citationIssues||session&&result.available&&scriptStale(project,session)||result.available&&(notesUsed||notesChanged||meta?.notesKey===null&&scopeNotes.length)}
   <div class="ws-notice">
    <!-- One message at a time, most important first (card 034): error, progress, an outdated script, unchecked citations, notes. -->
    {#if actionError}<ErrorNote text={actionError}/>
    {:else if active&&taskStage(task)}<span class="note">{taskStage(task)}</span>
    {:else if session&&result.available&&scriptStale(project,session)}<span class="note">这节课的讲稿需要先更新，之后才能更新本节 Deep Dive。<a href={courseHref(project.id,'class',encodeURIComponent(session.id))}>去课堂更新讲稿</a></span>
    {:else if citationIssues&&result.available}<span class="note">有 {citationIssues} 处引用未能在提供的原文中核对，文中标为“来源待核对”。</span>
    {:else if result.available&&(notesUsed||notesChanged||meta?.notesKey===null&&scopeNotes.length)}<span class="note">{notesUsed?'这份结果生成时带上了 '+notesUsed+' 条我的笔记。':'这份结果生成时没有带上我的笔记。'}{notesChanged?'之后笔记有变化，可以重新生成。':''}</span>{/if}
   </div>
  {/if}

  <div class="body" bind:this={body} data-dive-body>
   {#if session&&!session.generation&&waitingForScript&&!active}
    <div class="empty-card">
     <h2>这节课的讲稿还没好</h2>
     <p>可以现在提交本节 Deep Dive，讲稿完成后会自动开始。</p>
     {#if action&&canGenerate}<div class="actions"><button class="btn btn-primary" onclick={generate} disabled={starting}><Icon name="spark" size={16}/>{starting?'正在开始…':action}</button></div>{/if}
    </div>
   {:else if session&&!session.generation&&!active}
    <div class="empty-card">
     <h2>需要先生成讲稿</h2>
     <p>本节 Deep Dive 以这节课的讲稿为依据。</p>
     <div class="actions"><a class="btn btn-primary" href={courseHref(project.id,'class',encodeURIComponent(session.id))}>去课堂生成讲稿</a></div>
    </div>
   {:else if session&&!result.available&&!active&&!waitingForScript&&scriptStale(project,session)}
    <div class="empty-card">
     <h2>讲稿需要先更新</h2>
     <p>讲稿生成后，这节课的字幕或本周材料有变化。先更新讲稿，再生成本节 Deep Dive。</p>
     <div class="actions"><a class="btn btn-primary" href={courseHref(project.id,'class',encodeURIComponent(session.id))}>去课堂更新讲稿</a></div>
    </div>
   {:else if !result.available}
    <div class="empty-card">
     <h2>{active?'正在生成':session?'还没有本节 Deep Dive':'还没有整周 Deep Dive'}</h2>
     <p>{active?'生成在后台进行，可以先去读别的材料；完成后会显示在这里。':session?'根据这节课的讲稿和本周相关材料生成分析，不会纳入其他课堂的发言。':'分析本周教学材料和上面勾选的课堂；一节都不勾时只分析教学材料。'}</p>
     {#if !active&&action&&canGenerate}<div class="actions"><button class="btn btn-primary" onclick={generate} disabled={starting}><Icon name="spark" size={16}/>{starting?'正在开始…':action}</button></div>{/if}
    </div>
   {:else if docError}
    <div class="empty-card"><h2>无法读取 Deep Dive</h2><p>{docError}</p><div class="actions"><button class="btn" onclick={()=>{docError='';delete docs[docKey];docs={...docs};}}>重试</button></div></div>
   {:else if doc===null||doc===undefined}
    <p class="loading">正在读取…</p>
   {:else}
    <article class="doc">
     <!-- Whether it is outdated is said once, by the status next to the title and its update button. -->
     <p class="kind">AI 分析</p>
     <RichText text={shownDoc??""} {project} variant="doc"/>
    </article>
   {/if}
  </div>
 </section>
</div>
</div>

<style>
 .fit{height:100%;min-height:0;container-type:inline-size;}
 .use-notes{display:flex;align-items:center;gap:var(--space-2);font-size:var(--text-sm);font-weight:var(--weight-bold);color:var(--fg-muted);white-space:nowrap;cursor:pointer;}
 .cite-preview{color:var(--fg-muted);}
 .dive{display:grid;grid-template-columns:240px minmax(0,1fr);height:100%;min-height:0;}
 .list{display:flex;flex-direction:column;gap:2px;padding:var(--space-3);border-right:1px solid var(--line);background:var(--paper-50);overflow:auto;}
 .list a{display:flex;justify-content:space-between;align-items:center;gap:var(--space-2);height:38px;padding:0 var(--space-3);border:1px solid transparent;border-radius:var(--radius-control);color:var(--fg);text-decoration:none;font-size:var(--text-sm);font-weight:var(--weight-medium);}
 .list a:hover{background:var(--bg-hover);}
 .list a.on{background:var(--bg-raised);border-color:var(--line);box-shadow:var(--shadow-card);font-weight:var(--weight-bold);}
 .name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .mini{flex:none;font-size:var(--text-xs);font-weight:var(--weight-medium);}
 .mini.done{color:var(--status-done-fg);}
 .mini.running{color:var(--status-running-fg);}
 .mini.stale{color:var(--status-stale-fg);}
 .mini.stopped{color:var(--status-stopped-fg);}
 .mini.failed{color:var(--status-failed-fg);}
 .mini.idle{color:var(--fg-subtle);font-weight:400;}
 .sep{height:1px;margin:var(--space-2) var(--space-2);background:var(--line);}
 .label{padding:var(--space-1) var(--space-3);font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--fg-subtle);}
 .none{padding:var(--space-2) var(--space-3);font-size:var(--text-sm);color:var(--fg-muted);}
 .main{display:flex;flex-direction:column;min-width:0;min-height:0;}
 .head{display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;min-height:56px;padding:var(--space-2) var(--space-5);background:var(--bg-app);border-bottom:1px solid var(--line);}
 .title{display:flex;align-items:center;gap:var(--space-3);min-width:0;flex-wrap:wrap;}
 /* A title inside a 56px workspace toolbar is toolbar text: the interface face, like the controls beside it. */
 h1{font-family:var(--font-ui);font-size:var(--text-md);font-weight:var(--weight-heavy);margin:0;}
 .end{margin-left:auto;display:flex;align-items:center;gap:var(--space-2);}
 .icon{width:32px;padding:0;justify-content:center;}
 .menu{position:relative;}
 .scope{right:0;left:auto;min-width:280px;max-width:420px;padding:var(--space-2);display:flex;flex-direction:column;gap:2px;font-size:var(--text-sm);}
 .scope label{padding:6px var(--space-2);border-radius:var(--radius-sm);}
 .scope label:hover:not(.off){background:var(--bg-hover);}
 .scope-name{min-width:0;}
 .menu-switch{display:flex;align-items:center;gap:var(--space-2);padding:6px 12px;font-size:var(--text-sm);cursor:pointer;}
 .scope label.always{cursor:default;}
 .scope label{display:flex;align-items:center;gap:var(--space-2);cursor:pointer;}
 .scope label.off{color:var(--fg-subtle);cursor:default;}
 .scope small{color:var(--fg-muted);font-size:var(--text-xs);}
 .note{color:var(--fg-muted);}
 .error{color:var(--status-failed-fg);}
 .body{flex:1;min-height:0;overflow:auto;}
 .doc{max-width:820px;margin:0 auto;padding:var(--space-5) var(--space-5) var(--space-6);}
 .kind{display:inline-block;margin:0 0 var(--space-4);padding:1px var(--space-2);border-radius:999px;background:var(--status-stale-bg);color:var(--kind-analysis);font-size:var(--text-xs);font-weight:var(--weight-medium);}
 .loading{padding:var(--space-5);color:var(--fg-muted);}
 /* A narrow work area: the list becomes one scrollable row above the content. */
 @container (max-width:820px){
  .dive{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);}
  .list{flex-direction:row;overflow-x:auto;border-right:0;border-bottom:1px solid var(--line);padding:var(--space-2);}
  .list a{flex:none;}
  .sep,.label{display:none;}
 }
 /* Phone width: title and state on the first row, the switches and the main button on the second. */
 .phone-pick{display:none;}
 @container (max-width:600px){
  .list{display:none;}
  .dive{grid-template-rows:minmax(0,1fr);}
  .phone-pick{display:block;flex:1 1 100%;min-width:0;}
  .head{padding:var(--space-2) var(--space-3);}
  .head>.title{flex-basis:100%;}
  .end{margin-left:0;flex:1 1 100%;flex-wrap:wrap;}
  .end>.btn-primary,.end>:global(.task-buttons){margin-left:auto;}
 }
</style>
