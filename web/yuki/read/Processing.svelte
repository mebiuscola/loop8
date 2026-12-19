<script lang="ts">
 import {api,type Project,type SourceFile,type CoursewareReader,type ReferenceReader} from '../../src/lib/api';
 import {isActive,pdfTaskKey,taskStage,taskWord} from '../../src/lib/task-controls';
 import {taskLabel,taskDisplay} from '../../src/lib/status';
 import {coursewareStatus,referenceStatus} from '../../src/lib/reading';
 import StatusBadge from '../../src/components/StatusBadge.svelte';
 import TaskButtons from '../../src/components/TaskButtons.svelte';
 import Icon from '../../src/components/Icon.svelte';

 let {project,file,deck,book,lock,busy,run,current,total,preview,retry,trial}:{
  project:Project;file:SourceFile;deck:CoursewareReader|null;book:ReferenceReader|null;lock:string|null;
  busy:boolean;run:(job:()=>Promise<unknown>)=>Promise<void>;current:number;total:number;
  preview:()=>void;retry:()=>void;trial:()=>void;
 }=$props();
 const status=$derived(deck?coursewareStatus(project,file,deck):referenceStatus(project,file,book));
 const parse=$derived(book&&(!file.parsed||book.needsReparse));
 const translationKey=$derived('reference:'+file.id);
 const pdfKey=$derived(pdfTaskKey(project,file.id));
 const pdf=$derived(project.tasks?.[pdfKey]);
 const translate=$derived(project.tasks?.[translationKey]);
 const primary=$derived(deck?'preparation':isActive(translate)?translationKey:parse||isActive(pdf)?pdfKey:translationKey);
 const task=$derived(project.tasks?.[primary]);
 const badge=$derived(taskDisplay(task)??taskDisplay(pdf?.status==='cancelled'?pdf:undefined)??status);
 const other=$derived(([[pdfKey,pdf],['ai:'+file.id,file.aiTask]] as const)
  .flatMap(([key,value])=>key!==primary&&value&&isActive(value)?[{key,value}]:[]));
 const action=$derived.by(()=>{
  if(parse)return book?.pdf||/\.pdf$/i.test(file.name)?book?.needsReparse?'重新解析 PDF':'解析 PDF':'';
  if(status.kind==='done')return '';
  if(deck)return status.kind==='idle'?'生成本周课件导读':status.kind==='stale'?'更新本周课件导读':'继续生成导读';
  return status.kind==='idle'?'翻译这份文献':status.kind==='stale'?'重新翻译':'补译剩余';
 });
 function start(){
  run(()=>parse?api.parsePdf(project.id,file.id):deck?api.process(project.id,'preparation'):api.process(project.id,'reference',file.id));
 }
 let menu=$state(false),host:HTMLDivElement;
 function perform(fn:()=>void){menu=false;fn();}
 const drawing=$derived(deck?.drawnBy);
</script>

<svelte:window onclick={e=>{if(!host.contains(e.target as Node))menu=false;}} onkeydown={e=>{if(e.key==='Escape')menu=false;}}/>
<div class="processing">
 <StatusBadge kind={badge.kind} text={badge.text}/>
 {#if task&&isActive(task)}
  {taskStage(task)} <TaskButtons courseId={project.id} taskKey={primary} {task} disabled={busy}/>
 {:else if action}
  <button class="action" disabled={busy} onclick={start}>{busy?'正在开始…':action}</button>
  {#if deck&&project.files.filter(f=>f.role==='ppt').length>1}将处理本周全部课件{/if}
 {/if}
 {#each other as item}
  <span>{taskLabel(item.key).action} · {taskWord(item.value)} {taskStage(item.value)}</span>
  <TaskButtons courseId={project.id} taskKey={item.key} task={item.value}/>
 {/each}
 {#if book?.sourceWarnings?.missingPages?.length}<span>有 {book.sourceWarnings.missingPages.length} 页原文未能解析</span>{/if}
 {#if deck}
  {#if lock}<span>{lock}</span>{/if}
  {#if deck.learningStale}<span>{deck.pages.filter(p=>p.learningStale).length} 页导读按旧图生成，可在对应页重新生成。</span>{/if}
  {#if drawing?.kind==='approximate'||drawing?.kind==='converting'}
   <button class="action" onclick={preview}>{drawing.kind==='converting'?'PowerPoint 绘制中 · 暂用近似图':'原页为近似绘制'} · 原页预览…</button>
   {drawing.reason||''}
  {:else if drawing?.kind==='pdf'&&drawing.engine!=='原始 PDF'}原页按 PDF 绘制 {drawing.engine||''}{/if}
  {#if deck.previewIssue}<span>{deck.previewIssue}</span>{/if}
  {#each deck.notes||[] as note}<span>{note}。安装这些字体后，原页显示会更准确。</span>{/each}
 {/if}
 <div class="more" bind:this={host}>
  <button class="action" aria-label="阅读更多操作" aria-expanded={menu} onclick={()=>menu=!menu}><Icon name="more"/></button>
  {#if menu}
   <div class="menu-list" role="menu">
    {#if deck}
     <a role="menuitem" href={api.sourceUrl(project.id,file.id)}>下载原件</a>
     <button role="menuitem" onclick={()=>perform(preview)}>原页预览…</button>
     <button role="menuitem" disabled={!total} onclick={()=>perform(trial)}>试解析第 {current} 页…</button>
    {:else if book}
     {#if book.pdf}<a role="menuitem" href={api.referenceFileUrl(project.id,file.id)} target="_blank" rel="noopener">打开原始 PDF ↗</a>
     {:else}<a role="menuitem" href={api.sourceUrl(project.id,file.id)}>下载原件</a>{/if}
     {#if book.summary.total>book.summary.completed&&!isActive(translate)&&status.kind!=='stale'}
      <button role="menuitem" onclick={()=>perform(retry)}>用其他模型补译…</button>
     {/if}
    {/if}
   </div>
  {/if}
 </div>
</div>
<style>
 .processing{display:flex;align-items:center;gap:4px 14px;flex-wrap:wrap;color:var(--fg-muted);font-size:var(--text-xs);padding:0 var(--gutter) 8px;overflow-wrap:anywhere}
 .action{background:none;border:0;font-weight:600;padding:4px;color:var(--accent);font-size:var(--text-sm);display:flex;align-items:center}
 .action:hover{background:var(--accent-soft);border-radius:6px}
 .more{position:relative;margin-left:auto}
 .menu-list{right:0;top:100%;z-index:8;min-width:190px}
</style>
