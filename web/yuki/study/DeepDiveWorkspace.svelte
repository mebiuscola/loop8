<script lang="ts">
 import {sessionTitle} from '../../src/lib/session-title';
 import {tick,untrack} from 'svelte';
 import type {Project} from '../../src/lib/api';
 import {api} from '../../src/lib/api';
 import {router,courseHref} from '../../src/lib/router.svelte';
 import {store} from '../../src/lib/store.svelte';
 import {askContext} from '../../src/lib/ask-context.svelte';
 import {notes} from '../../src/lib/notes.svelte';
 import {notesKey} from '../../src/lib/notes';
 import {citations} from '../../src/lib/citations.svelte';
 import {scriptStale} from '../../src/lib/classroom';
 import {sessionAnalysis,sessionDiveStatus,weekDiveStatus,weeklyAnalysis,shortDate} from '../../src/lib/deepdive';
 import {isActive,taskStage} from '../../src/lib/task-controls';
 import ErrorNote from '../../src/components/ErrorNote.svelte';
 import TaskButtons from '../../src/components/TaskButtons.svelte';
 import RichText from '../../src/components/RichText.svelte';
 import Icon from '../../src/components/Icon.svelte';

 let {project,rest}:{project:Project;rest:string}=$props();
 const session=$derived(project.sessions.find(s=>s.id===rest.split('/')[0]));
 const scope=$derived(session?.id??'week');
 const name=$derived(session?'Deep_Dive.md':'Weekly_Deep_Dive.md');
 const title=$derived(session?sessionTitle(session):'整周 Deep Dive');
 const taskKey=$derived(session?'analysis:'+scope:'week');
 const task=$derived(project.tasks?.[taskKey]);
 const active=$derived(isActive(task));
 const waiting=$derived(session && isActive(project.tasks?.['script:'+scope]));
 const stale=$derived(session && scriptStale(project,session));
 const canGenerate=$derived(!session || waiting || (session.generation && !stale));
 const weekly=$derived(weekDiveStatus(project));
 const status=$derived(session?sessionDiveStatus(project,session):weekly);
 const result=$derived(session?sessionAnalysis(project,session):weeklyAnalysis(project));
 const generated=$derived(shortDate(session?session.analysis?.generated||session.generated:project.weekly?.generated));
 const href=(id:string)=>courseHref(project.id,'deepdive',encodeURIComponent(id));
 const classroom=$derived(courseHref(project.id,'class',encodeURIComponent(scope)));

 $effect(()=>{
  askContext.set({label:session?title:'本周课',scope,focus:null});
  return ()=>askContext.set(null);
 });

 // Keep edits per week. Include newly available scripts without undoing previous exclusions.
 const ready=$derived(project.sessions.filter(s=>s.generation).map(s=>s.id));
 type Choice={selectedSessionIds?:string[];availableSessionIds?:string[]};
 let choices=$state<Record<string,Choice>>({});
 const chosen=$derived.by(()=>{
  if(active && task?.request?.sessionIds) return new Set(task.request.sessionIds);
  const saved=choices[project.id]??project.weekly;
  const included=saved?.selectedSessionIds??ready;
  const known=saved?.availableSessionIds??ready;
  return new Set(ready.filter(id=>included.includes(id)||!known.includes(id)));
 });
 function choose(id:string,on:boolean){
  const next=new Set(chosen);
  if(on)next.add(id);else next.delete(id);
  choices[project.id]={selectedSessionIds:[...next],availableSessionIds:ready};
 }

 const NOTES_KEY='classroom.next.diveUseNotes';
 let useNotes=$state((()=>{try{return localStorage.getItem(NOTES_KEY)!=='0';}catch{return true;}})());
 $effect(()=>{try{localStorage.setItem(NOTES_KEY,useNotes?'1':'0');}catch{/* private mode */}});
 const relevant=$derived(notes.list.filter(n=>!session||n.anchor.type!=='session'||n.anchor.sessionId===scope));
 const meta=$derived(session?session.analysis:project.weekly?.analysis);
 const changed=$derived(notes.loaded && !!meta?.notesKey && meta.notesKey!==notesKey(relevant));
 const issues=$derived(meta?.citationIssues?.length??0);
 let starting=$state(false), actionError=$state('');
 const route=$derived(project.id+'|'+scope);
 $effect(()=>{route;actionError='';});
 async function generate(){
  const target=route;
  if(active||starting||!canGenerate)return;
  starting=true;actionError='';
  try{
   if(session)await api.processAnalysis(project.id,scope,useNotes);
   else await api.processWeek(project.id,ready.filter(id=>chosen.has(id)),useNotes);
   await store.refresh();
  }catch(e){if(target===route)actionError=(e as Error).message;}
  finally{starting=false;}
 }

 // A late response belongs to its own generation, even after a scope change.
 const generation=$derived(session?session.analysis?.generation||session.generation:project.weekly?.generation);
 const key=$derived(result.available?route+'|'+generation:'');
 let docs=$state<Record<string,{text?:string;error?:string}>>({});
 function load(id:string){
  docs[id]={};
  api.outputText(project.id,name,scope).then(
   text=>docs[id]={text:text.replace(/^\s*# [^\n]*\n+/,'')},
   e=>docs[id]={error:e.message||'无法读取分析。'}
  );
 }
 $effect(()=>{const id=key;if(id)untrack(()=>{if(!docs[id])load(id);});});
 const doc=$derived(docs[key]);
 let body=$state<HTMLElement>();
 let headings=$state<HTMLHeadingElement[]>([]);
 let current=$state(-1);
 function trackHeading(){
  if(!body)return;
  const top=body.getBoundingClientRect().top+40;
  const next=headings.findIndex(node=>node.getBoundingClientRect().top>top);
  const atEnd=body.scrollTop>0 && body.scrollTop+body.clientHeight>=body.scrollHeight-1;
  current=(next===-1||atEnd?headings.length:next)-1;
 }
 $effect(()=>{
  const container=body, text=doc?.text, target=route;
  if(!container)return;
  headings=[]; current=-1; container.scrollTop=0;
  if(typeof text!=='string')return;
  void tick().then(()=>{
   if(target!==route||container!==body)return;
   headings=Array.from(container.querySelectorAll<HTMLHeadingElement>('article h2,article h3'));
   const back=citations.back;
   if(back?.hash===location.hash){
    container.scrollTop=Math.max(0,back.scroll);
    citations.back=null;
   }
   trackHeading();
  });
 });
 function jump(heading:HTMLHeadingElement){
  if(body)body.scrollTop+=heading.getBoundingClientRect().top-body.getBoundingClientRect().top-24;
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
 }
</script>

<div class="fit">
 <div class="review">
  <aside>
   <nav aria-label="Deep Dive 清单">
    <div class="label">复习范围</div>
    <a href={href('week')} aria-current={!session?'page':undefined}>
     整周 Deep Dive <small class={weekly.kind}>{weekly.text}</small>
    </a>
    {#each project.sessions as s (s.id)}
     {@const state=sessionDiveStatus(project,s)}
     <a href={href(s.id)} aria-current={scope===s.id?'page':undefined}>
      {sessionTitle(s)}<small class={state.kind}>{state.text}</small>
     </a>
    {/each}
   </nav>
   {#if headings.length}
    <nav aria-label="文章目录" class="toc">
     <div class="label">文章目录</div>
     {#each headings as heading,i (heading)}
      <button class:sub={heading.tagName==='H3'} aria-current={current===i?'location':undefined} onclick={()=>jump(heading)}>{heading.textContent}</button>
     {/each}
    </nav>
   {/if}
  </aside>
  <section data-dive-body bind:this={body} onscroll={trackHeading} aria-label="复习正文">
   <div class="sheet">
    <header>
     <div class="line">
      <span class="label">{session?'本节':'整周'} · AI 分析</span>
      <span class={status.kind}>{status.text}{generated&&result.available?' · '+generated:''}</span>
     </div>
     <h1>{title}</h1>
     <div class="line">
      {#if session}<a href={classroom}>打开这节课的讲稿 ↗</a>{/if}
      {#if result.available}
       <label title="悬停在文献引文上时显示对应的原文和译文">
        <input type="checkbox" role="switch" checked={citations.preview} onchange={e=>citations.setPreview(e.currentTarget.checked)}/>引文预览
       </label>
       <a href={api.outputUrl(project.id,name,scope)} download>下载 Markdown</a>
      {/if}
     </div>
    </header>

    {#if canGenerate || active}
     {#key route}
      <!-- 已有结果时默认收起，正文不被推到第二屏；要更新时标题上会写明。 -->
      <details open={!result.available||active||status.kind==='failed'}>
       <summary>{active?'任务进度':'生成设置'}{#if !session}<span>本周教学材料{chosen.size?' + '+chosen.size+' 节课堂':''}</span>{/if}{#if result.available&&!active&&status.kind!=='done'&&status.kind!=='failed'}<span class="stale">{status.text}</span>{/if}</summary>
       {#if !session}
        <div class="scope" role="group" aria-label="纳入的课堂">
         {#each project.sessions as s (s.id)}
          <label class:off={!s.generation}>
           <input type="checkbox" checked={chosen.has(s.id)} disabled={!s.generation||active||starting} onchange={e=>choose(s.id,e.currentTarget.checked)}/>
           {sessionTitle(s)}{#if !s.generation}（无讲稿）{:else if scriptStale(project,s)}（使用旧讲稿）{/if}
          </label>
         {/each}
        </div>
       {/if}
       {#if !result.available&&!active}
        <p>{session?waiting?'提交后会等待讲稿生成。':'根据本节讲稿和本周材料分析，不纳入其他课堂的发言。':'可选择已有讲稿的课堂。未勾选课堂时，只分析本周教学材料。'}</p>
       {/if}
       <div class="line actions">
        {#if active&&task}
         <span role="status">{taskStage(task)||status.text}</span>
         <TaskButtons courseId={project.id} {taskKey} {task} primary/>
        {:else}
         <label title="笔记单独提供给 AI，不作为课堂或文献证据">
          <input type="checkbox" role="switch" bind:checked={useNotes}/>参考我的笔记{relevant.length?'（'+relevant.length+' 条）':''}
         </label>
         <button class="btn" class:btn-primary={status.kind!=='done'} onclick={generate} disabled={starting}>
          {starting?'正在开始…':(status.kind==='done'?'重新生成':result.available?'更新':'生成')+(session?'本节':'整周')+' Deep Dive'}
         </button>
        {/if}
       </div>
      </details>
     {/key}
    {:else if session}
     <div class="missing">
      <p>{stale?'字幕已变化，请先更新讲稿。':'这节课还没有讲稿。生成讲稿后，可以单独分析这节课。'}</p>
      <a class="btn btn-primary" href={classroom}>{stale?'去课堂更新讲稿':'去课堂生成讲稿'}</a>
     </div>
    {/if}
    {#if actionError}<ErrorNote text={actionError}/>{/if}

    {#if result.available}
     {#if meta?.notesUsed||changed||meta?.notesKey===null&&relevant.length}
      <p class="mine">{meta?.notesUsed?'生成时参考了 '+meta.notesUsed+' 条我的笔记。':'生成时没有参考我的笔记。'}{changed?'之后笔记有变化，需要时可重新生成。':''}</p>
     {/if}
     {#if issues}<p class="stale">有 {issues} 处引用未能核对，文中标为“来源待核对”。</p>{/if}
     {#if doc?.error}
      <ErrorNote text={doc.error}/><button class="btn" onclick={()=>load(key)}>重试</button>
     {:else if doc?.text===undefined}
      <p role="status">正在读取…</p>
     {:else}
      <article><RichText text={doc.text} {project} variant="doc"/></article>
     {/if}
    {/if}

    <footer>
     <a href={router.placeHref(project.id,'prep')}>回看课前回答 <Icon name="chevron-right" size={15}/></a>
     {#if result.available}<button class="btn btn-quiet" onclick={()=>body?.scrollTo(0,0)}>回到开头 ↑</button>{/if}
    </footer>
   </div>
  </section>
 </div>
</div>

<style>
 .fit,.review { height:100%; min-height:0; overflow-wrap:anywhere }
 .fit { container-type:inline-size; background:var(--reading-paper) }
 .review { display:grid; grid-template-columns:clamp(220px,22cqi,300px) minmax(0,1fr); grid-template-rows:minmax(0,1fr) }
 aside,section { overflow:auto; min-width:0 }
 aside { background:var(--paper-50); padding:var(--space-5) var(--space-4); border-right:1px solid var(--line) }
 nav { display:grid; gap:var(--space-1); font-size:var(--text-sm) }
 nav .label { margin:0 var(--space-3) var(--space-2) }
 .label { font-size:var(--text-xs); color:var(--accent); font-weight:var(--weight-bold); letter-spacing:.05em }
 nav a,nav button {
  display:block; text-align:left; padding:10px var(--space-3); text-decoration:none; color:var(--fg);
  border:0; border-radius:var(--radius-control); background:none;
 }
 nav a:hover,nav button:hover { background:var(--bg-hover) }
 nav [aria-current] { color:var(--accent-strong); background:var(--accent-soft); font-weight:var(--weight-bold) }
 small { display:block; font-size:var(--text-xs); color:var(--fg-muted) }
 .done { color:var(--status-done-fg) }
 .stale { color:var(--status-stale-fg) }
 .failed { color:var(--status-failed-fg) }
 .mine { color:var(--kind-mine) }
 .toc { margin-top:var(--space-5); padding-top:var(--space-5); border-top:1px solid var(--line) }
 .toc button { padding-block:6px }
 .toc .sub { margin-left:var(--space-3); font-size:var(--text-xs) }
 .sheet { max-width:750px; margin:auto }
 section { padding:clamp(26px,4cqi,64px) clamp(20px,5cqi,90px) 80px }
 h1 { margin:var(--space-2) 0 var(--space-4); font:var(--weight-medium) clamp(27px,3cqi,39px)/1.3 var(--font-reading) }
 .line,footer,label,footer a { display:flex; align-items:center; gap:var(--space-2) }
 .line,footer { gap:var(--space-3) var(--space-5); flex-wrap:wrap; font-size:var(--text-xs); color:var(--fg-muted) }
 .line:empty { display:none }
 .line a,footer a { text-decoration:none; font-size:var(--text-sm) }
 .line a:hover,footer a:hover { text-decoration:underline }
 p,details { font-size:var(--text-sm); color:var(--fg-muted); line-height:1.8 }
 details { margin:var(--space-5) 0; padding:var(--space-3) 0; border-block:1px solid var(--line) }
 summary { cursor:pointer; color:var(--accent); font-weight:var(--weight-bold) }
 summary span { margin-left:var(--space-3); color:var(--fg-muted); font-weight:var(--weight-regular) }
 summary span.stale { color:var(--status-stale-fg) }
 .scope { display:grid; gap:var(--space-2); margin-block:var(--space-3); color:var(--fg) }
 label { cursor:pointer }
 label.off { cursor:default; color:var(--fg-muted) }
 .actions { justify-content:space-between; padding:var(--space-2) 0 }
 .missing { padding:var(--space-4) 0 }
 article { padding-top:var(--space-3) }
 article :global(.rich.doc) { font-family:var(--reading-face); font-size:var(--reading-size); line-height:var(--reading-leading) }
 article :global(.rich.doc :is(h2,h3,h4)) { font-family:var(--font-reading); font-weight:var(--weight-bold) }
 article :global(.rich.doc h2) { font-size:var(--text-2xl); border:none }
 article :global(.rich.doc blockquote) { margin-block:var(--space-5); padding:var(--space-3) var(--space-4); border-color:var(--accent-line); background:var(--accent-soft); color:var(--accent-strong) }
 article :global(.rich.doc .cite) { white-space:normal; font-family:var(--font-ui) }
 footer { margin-top:var(--space-6); padding-top:var(--space-4); border-top:1px solid var(--line); justify-content:space-between }
 @container(max-width:760px) {
  .review { grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr) }
  aside { border-right:0; border-bottom:1px solid var(--line); padding:var(--space-2); max-height:25vh }
  nav { display:flex; overflow:auto; align-items:center }
  nav a,nav button { flex:none; max-width:70cqi; padding:6px var(--space-3) }
  nav .label { display:none }
  .toc { margin:0; padding-top:var(--space-1); border:0 }
  .toc button { display:block; white-space:nowrap; text-overflow:ellipsis; overflow:hidden }
 }
</style>
