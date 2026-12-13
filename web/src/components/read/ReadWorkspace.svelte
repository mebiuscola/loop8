<script lang="ts">
 import {flipMenu} from '../../lib/menu-flip';
 import {untrack,onDestroy} from 'svelte';
 import Icon from '../Icon.svelte';
 import StatusBadge from '../StatusBadge.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import TaskButtons from '../TaskButtons.svelte';
 import CoursewareReader from './CoursewareReader.svelte';
 import ReferenceReader from './ReferenceReader.svelte';
 import RetryDialog from './RetryDialog.svelte';
 import PreviewDialog from './PreviewDialog.svelte';
 import TrialDialog from './TrialDialog.svelte';
 import {CoursePreview} from '../../lib/preview.svelte';
 import {readerCache,readerSignature} from '../../lib/reader-cache.svelte';
 import {api,ApiError,type RedoPart,type Project,type CoursewareReader as CR,type ReferenceReader as RR} from '../../lib/api';
 import {router,courseHref} from '../../lib/router.svelte';
 import {store} from '../../lib/store.svelte';
 import {askContext} from '../../lib/ask-context.svelte';
 import {coursewareStatus,referenceStatus,parseFailure,type MaterialStatus} from '../../lib/reading';
 import {isActive,lockText,pdfTaskKey,taskStage,taskWord} from '../../lib/task-controls';
 import {taskDisplay,taskLabel} from '../../lib/status';
 import {citations} from '../../lib/citations.svelte';

 let {project,rest}:{project:Project;rest:string}=$props();
 // Original-page preview of the courseware shown (set up further below).
 let preview=$state<CoursePreview|null>(null);

 type Kind='ppt'|'ref';
 // rest = "<ppt|ref>/<sourceId>/p/<page>", or "cite/<ref>": a Reading citation, resolved to its page (card 025)
 // Each part of the address is its own plain value, so a refresh of the course data (which now
 // arrives whenever anything in the course is saved) never counts as a change of address and
 // never sends the reader back to the page first named in it.
 const parts=$derived(rest.split('/'));
 const urlKind=$derived(parts[0]);
 const sourceId=$derived(parts[1]||'');
 const urlPage=$derived(Math.max(1,Number(parts[3])||1));
 // Without a kind in the address, open courseware, or the references when the week has none.
 const fallbackKind=$derived<Kind>(project.files.some(f=>f.role==='ppt')||!project.files.some(f=>f.role==='reading')?'ppt':'ref');
 const files=$derived({ppt:project.files.filter(f=>f.role==='ppt'),ref:project.files.filter(f=>f.role==='reading')});
 const kind=$derived<Kind>(urlKind==='ref'||urlKind==='ppt'?urlKind:fallbackKind);
 const list=$derived(files[kind]);
 const file=$derived(list.find(f=>f.id===sourceId)||list[0]||null);

 const href=(k:Kind,sourceId?:string,page=1)=>courseHref(project.id,'read',k+(sourceId?'/'+encodeURIComponent(sourceId)+'/p/'+page:''));

 // Reading data, kept per material and kind while the app is open (lib/reader-cache.svelte.ts): coming
 // back to this workspace shows it at once, and a material is read again only when its saved result
 // changes, not on every progress update of a running task. The kind is part of the key: a material
 // whose role changed must never be shown with the other kind's data.
 const keyOf=(k:Kind,id:string)=>readerCache.key(project.id,k,id);
 const readers=$derived(readerCache.data),loadError=$derived(readerCache.errors);
 function load(k:Kind,id:string,force=false){const f=files[k].find(x=>x.id===id);if(f)return readerCache.load(project,k,f,force);}
 $effect(()=>{
  // A reference that is not parsed yet has nothing to read (the server answers 400), so it is not asked for.
  const all=[...files.ppt.map(f=>['ppt',f] as const),...files.ref.filter(f=>f.parsed).map(f=>['ref',f] as const)];
  const signatures=all.map(([k,f])=>readerSignature(project,k,f));
  // untrack: loading writes the cache, which must not re-run this effect.
  untrack(()=>{signatures;for(const [k,f] of all)readerCache.load(project,k,f);});
 });

 const statusOf=(k:Kind,id:string):MaterialStatus=>{
  const f=files[k].find(x=>x.id===id)!;
  const key=keyOf(k,id);
  if(loadError[key])return {kind:'failed',text:'读取失败'};
  return k==='ppt'?coursewareStatus(project,f,readers[key] as CR|null):referenceStatus(project,f,readers[key] as RR|null);
 };
 const current=$derived(file?readers[keyOf(kind,file.id)]:null);
 const needsReparse=$derived(kind==='ref'&&(current as RR|null)?.needsReparse);
 const referenceKey=$derived('reference:'+file?.id);
 const pdfKey=$derived(file?pdfTaskKey(project,file.id):'');
 const translationTask=$derived(project.tasks?.[referenceKey]);
 const pdfTask=$derived(project.tasks?.[pdfKey]);
 const taskKey=$derived(kind==='ppt'?'preparation':isActive(translationTask)?referenceKey:needsReparse||isActive(pdfTask)?pdfKey:referenceKey);
 const task=$derived(project.tasks?.[taskKey]);
 const otherTasks=$derived(([
  ['ai:'+file?.id,file?.aiTask],[pdfKey,pdfTask]
 ] as const).flatMap(([key,record])=>key!==taskKey&&record&&isActive(record)?[{key,task:record}]:[]));
 const materialLock=$derived(file?lockText(project,['material:'+file.id]):null);
 // Pages of this courseware being generated right now (index → current step), shown on each page.
 const generating=$derived(kind==='ppt'&&file?.aiParse?.status==='running'?((file.aiParse as {tasks?:Record<string,{phase?:string}>}).tasks||{}):null);
 // Reference paragraphs without a translation yet (e.g. refused by a model); they can be finished with another model.
 const untranslated=$derived(kind==='ref'&&current?(current as RR).summary.total-(current as RR).summary.completed:0);
 const status=$derived(file?statusOf(kind,file.id):null);

 // Columns the reader shows; remembered per kind.
 const COLS_KEY='classroom.next.readColumns';
 const defaults={ppt:{original:true,translation:true,notes:true},ref:{original:true,translation:true,notes:false}};
 let columns=$state((()=>{try{return {...defaults,...JSON.parse(localStorage.getItem(COLS_KEY)||'{}')};}catch{return defaults;}})());
 $effect(()=>{try{localStorage.setItem(COLS_KEY,JSON.stringify(columns));}catch{/* private mode */}});
 // A phone-wide window shows one column at a time; the toolbar toggles become a one-of choice there.
 // The desktop column choice is kept as it was (design review round 2, P0-C).
 let phone=$state(typeof matchMedia==='function'&&matchMedia('(max-width: 640px)').matches);
 $effect(()=>{const q=matchMedia('(max-width: 640px)'),fit=()=>phone=q.matches;q.addEventListener('change',fit);return ()=>q.removeEventListener('change',fit);});
 let phoneCol=$state<'original'|'translation'|'notes'>('translation');
 $effect(()=>{if(citeFocus)phoneCol='translation';});
 const view=$derived(phone?{original:phoneCol==='original',translation:phoneCol==='translation',notes:phoneCol==='notes'}:null);

 // Page position: the reader reports the page in view; we record it in the URL and offer it to Ask.
 let page=$state(1),pageCount=$state(0),seq=0;
 let jump=$state<{page:number;seq:number}>({page:1,seq:0});
 $effect(()=>{const p=urlPage;page=p;jump={page:p,seq:++seq};});
 const total=$derived(current?(kind==='ppt'?Math.max((current as CR).pages.length,(current as CR).nativePageCount||0,preview?.status?.pages||0):pageCount):0);
 // The printed page number of the reference page in view, next to the PDF page number.
 const printed=$derived(kind==='ref'&&current?(current as RR).paragraphs.find(p=>p.pageIndex===page-1&&p.printedPage)?.printedPage||'':'');
 // A reader reports the page at the top of its view; a report from a reader that is no longer the open material
 // (it may fire once more while the route moves on) must not write its page over the new address.
 function onPage(n:number,sourceId:string){
  if(!file||sourceId!==file.id)return;
  page=n;
  if(file){router.remember(href(kind,file.id,n));readerCache.setPage(project.id,kind,file.id,n);}
 }
 function goPage(n:number){if(!total)return;const target=Math.min(total,Math.max(1,n));page=target;jump={page:target,seq:++seq};if(file){router.remember(href(kind,file.id,target));readerCache.setPage(project.id,kind,file.id,target);}}
 // ---- Reading citations (card 025) ----
 // "cite/<ref>" is looked up once and replaced in history by the page it names, so the browser's
 // back button returns to where the citation was clicked, not to this address.
 const citeRef=$derived(urlKind==='cite'?parts[1]||'':'');
 $effect(()=>{
  const ref=citeRef;if(!ref)return;
  untrack(()=>{
   const done=(where:Parameters<typeof citations.show>[1])=>{
    if(citeRef!==ref)return;
    // A citation that cannot be opened keeps its note and the way back on whatever reading is shown.
    if(!where.sourceId||where.status==='removed'||where.status==='invalid'){citations.show(ref,{...where,sourceId:null});router.replace(href('ref'));return;}
    citations.show(ref,where);
    if(citations.back&&!citations.back.sourceId)citations.back={...citations.back,sourceId:where.sourceId};
    const k:Kind=where.status==='courseware'?'ppt':'ref';
    // The cited paragraph is in the text column: show it even if it was turned off.
    if(where.paragraph)columns.ref.translation=true;
    router.replace(href(k,where.sourceId,where.pageIndex===null?readerCache.lastPage(project.id,k,where.sourceId):where.pageIndex+1));
   };
   citations.locate(project.id,ref,{fresh:true}).then(done,e=>done({status:'invalid',message:'无法读取这条引用：'+(e instanceof ApiError?e.message:String(e)),sourceId:null,source:null,role:null,pageIndex:null,printedPage:null,excerpt:null,evidenceKind:null,paragraph:null}));
  });
 });
 const focus=$derived(citations.focus);
 // The highlight is for this visit: coming back to the reading later keeps the reader's own place.
 onDestroy(()=>{citations.focus=null;});
 // The citation's note and the highlight belong to the material it names; choosing another material ends them.
 const focusHere=$derived(!!focus&&!citeRef&&(!focus.sourceId||focus.sourceId===file?.id));
 const citeFocus=$derived(focusHere&&kind==='ref'&&focus?.key?{key:focus.key,excerpt:focus.excerpt,side:focus.side,seq:focus.seq}:null);
 // The paragraph is in the text column: show it even if it was turned off (a search hit or a quote read in class, card 031, sets the focus directly).
 $effect(()=>{if(citeFocus&&!untrack(()=>columns.ref.translation))columns.ref.translation=true;});
 const back=$derived(citations.back&&(!citations.back.sourceId||citations.back.sourceId===file?.id)?citations.back:null);
 $effect(()=>{
  const id=file?.id;
  if(citeRef||!id)return;
  untrack(()=>{
   if(citations.focus?.sourceId&&citations.focus.sourceId!==id)citations.focus=null;
   if(citations.back?.sourceId&&citations.back.sourceId!==id)citations.back=null;
  });
 });

 $effect(()=>{
  if(!file){askContext.set(null);return;}
  askContext.set({label:file.name+' · 第 '+page+' 页',scope:'preparation',focus:{kind:'page',sourceId:file.id,pageIndex:page-1}});
 });
 $effect(()=>()=>askContext.set(null));

 // The one primary action of this page.
 const action=$derived.by(()=>{
  if(!file||!status)return null;
  if(kind==='ppt'){
   if(status.kind==='idle'&&status.text==='读取中…')return null;
   if(status.kind==='done')return null;
   return status.kind==='idle'?'生成本周课件导读':status.kind==='stale'?'更新本周课件导读':'继续生成导读';
  }
  if(needsReparse)return (current as RR).pdf?'重新解析 PDF':null;
  if(!file.parsed)return /\.pdf$/i.test(file.name)?(file.parseStatus==='failed'?'重新解析':'解析 PDF'):null;
  if(status.kind==='done'||status.text==='读取中…')return null;
  return status.kind==='idle'?'翻译这份文献':status.kind==='stale'?'重新翻译':'补译剩余';
 });
 let starting=$state(false),actionError=$state('');
 async function start(){
  if(!file)return;
  starting=true;actionError='';
  try{
   if(kind==='ref'&&(needsReparse||!file.parsed))await api.parsePdf(project.id,file.id);
   else await api.process(project.id,kind==='ppt'?'preparation':'reference',kind==='ref'?file.id:undefined);
   await store.refresh();
  }
  catch(e){actionError=e instanceof ApiError?e.message:String(e);}
  finally{starting=false;}
 }

 // Redo one page; the job shows in the task panel and on the page while it runs.
 async function repairPage(index:number,restore:boolean){
  if(!file||materialLock||starting||isActive(pdfTask))return;
  starting=true;actionError='';
  try{await api.parsePdf(project.id,file.id,restore?'restore-page':'page-ocr',index);await store.refresh();}
  catch(e){actionError=e instanceof ApiError?e.message:String(e);}
  finally{starting=false;}
 }
 async function redo(pageIndex:number,part:RedoPart){
  if(!file)return;actionError='';
  try{await api.aiParse(project.id,file.id,{pages:[pageIndex+1],part});await store.refresh();}
  catch(e){actionError=e instanceof ApiError?e.message:String(e);}
 }
 async function checkHint(n:number,hint:string,checked:boolean){
  if(!file)return;actionError='';
  try{await api.hintCheck(project.id,file.id,n,hint,checked);await load('ppt',file.id,true);store.refresh();}
  catch(e){actionError=e instanceof ApiError?e.message:String(e);}
 }

 let menuOpen=$state(false);
 let menuWrap:HTMLElement;
 function outside(event:MouseEvent){if(menuOpen&&menuWrap&&!menuWrap.contains(event.target as Node))menuOpen=false;}

 // Original-page preview of the courseware shown (one at a time).
 $effect(()=>{
  const id=kind==='ppt'?file?.id:undefined,name=file?.name||'';
  if(!id){untrack(()=>{preview?.destroy();preview=null;});return;}
  const next=new CoursePreview(project.id,id,name);
  // When PowerPoint finishes drawing the slides, read the deck again: new render key, new images.
  next.onsettled=()=>{const f=files.ppt.find(x=>x.id===id);if(f)readerCache.load(project,'ppt',f,true);};
  untrack(()=>{preview?.destroy();preview=next;});
  return ()=>next.destroy();
 });
 // A drawing started by opening the deck is followed until it is done.
 $effect(()=>{if(kind==='ppt'&&(current as CR|null)?.drawnBy?.kind==='converting'&&preview&&!['queued','running'].includes(preview.status?.status||''))untrack(()=>preview?.refresh());});
 // Something more pressing than the facts below is being said in the notice line.
 const hasLead=$derived(!!(actionError||focusHere&&focus?.message||isActive(task)&&taskStage(task)||kind==='ppt'&&materialLock));
 // Plain-language facts about how this material is shown (C8, D2): one is said, the rest fold away.
 const about=$derived.by(()=>{
  const out:{text:string;detail?:string;preview?:boolean}[]=[];
  const cr=kind==='ppt'?current as CR|null:null,rr=kind==='ref'?current as RR|null:null;
  const d=cr?.drawnBy;
  if(d?.kind==='converting')out.push({text:'正在用 PowerPoint 重画原页，完成前先显示近似效果。',preview:true});
  else if(d?.kind==='approximate')out.push({text:'原页是近似效果，个别字体和版式可能和 PowerPoint 里略有不同。',detail:d.reason||'',preview:true});
  else if(d?.kind==='pdf'&&d.engine!=='原始 PDF')out.push({text:'原页由 PDF 生成。',detail:d.engine||'',preview:true});
  // Not when the original could not be drawn at all: then nothing is known to have changed (review round 2).
  if(cr?.learningStale&&status?.kind==='done'&&!cr.previewIssue){const n=cr.pages.filter(p=>p.learningStale).length;out.push({text:cr.drawnBy?.kind==='powerpoint'?n+' 页的导读按旧的原页生成，可在该页 ⋯ 里重新生成。':'原页已更新，'+n+' 页的导读可以重新生成。'});}
  for(const note of cr?.notes||[])out.push({text:'缺少原页用到的字体，装上后原页会更准确。',detail:note});
  if(cr?.previewIssue)out.push({text:'原页预览没有完全显示。',detail:cr.previewIssue,preview:true});
  if(rr?.sourceWarnings?.missingPages?.length)out.push({text:'有 '+rr.sourceWarnings.missingPages.length+' 页原文没能读出来，可在 ⋯ 里补全。'});
  if(kind==='ppt'&&list.length>1&&action)out.push({text:'课件导读按整周生成，会一起处理本周全部课件。'});
  return out;
 });
 // Notes about how the original page is drawn (近似效果 etc.) are not said in the notice line: they
 // live under ⋯ › 关于这份材料, next to 原页预览… (design review 2026-12-13). Other facts: one is said.
 const lead=$derived(hasLead?null:about.find(a=>!a.preview)??null);
 const aboutRest=$derived(about.filter(a=>a!==lead));
 let dialog=$state<''|'preview'|'trial'|'retry'>(''),dialogPage=$state(0);
 function openDialog(kind:'preview'|'trial'|'retry',pageIndex=page-1){menuOpen=false;dialogPage=pageIndex;dialog=kind;}
</script>

<svelte:window onclick={outside} onkeydown={e=>{if(e.key==='Escape')menuOpen=false;}}/>

<div class="read">
 <div class="ws-toolbar">
  {#if back}<a class="btn btn-quiet back" href={back.hash}>← 回到 {back.label}</a>{/if}
  <div class="seg" role="tablist" aria-label="材料类型">
   <a role="tab" href={href('ppt')} aria-selected={kind==='ppt'} class:on={kind==='ppt'}>课件</a>
   <a role="tab" href={href('ref')} aria-selected={kind==='ref'} class:on={kind==='ref'}>参考文献</a>
  </div>

  {#if list.length}
   <select aria-label="选择材料" value={file?.id} onchange={e=>{const id=(e.currentTarget as HTMLSelectElement).value;router.go(href(kind,id,readerCache.lastPage(project.id,kind,id)));}}>
    {#each list as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
   </select>
   {#if !(kind==='ref'&&file&&!file.parsed)}
   <div class="pager" aria-label="翻页">
    <button class="btn btn-quiet icon" onclick={()=>goPage(page-1)} disabled={page<=1} title="上一页"><Icon name="chevron-left" size={16}/></button>
    <input aria-label="页码" type="number" min="1" max={total||1} value={page} onchange={e=>goPage(Number((e.currentTarget as HTMLInputElement).value))}/>
    <span>/ {total||'–'}</span>
    {#if printed}<span class="printed" title="书上印的页码">印刷页 {printed}</span>{/if}
    <button class="btn btn-quiet icon" onclick={()=>goPage(page+1)} disabled={!total||page>=total} title="下一页"><Icon name="chevron-right" size={16}/></button>
   </div>
   {#if phone}
   <fieldset class="cols" aria-label="显示"><span class="seg seg-sm multi">
    <label><input type="radio" name="phone-col" value="original" bind:group={phoneCol}/>原页</label>
    <label><input type="radio" name="phone-col" value="translation" bind:group={phoneCol}/>译文</label>
    {#if kind==='ppt'}<label><input type="radio" name="phone-col" value="notes" bind:group={phoneCol}/>细读</label>{/if}
   </span></fieldset>
   {:else}
   <fieldset class="cols" aria-label="显示"><span class="seg seg-sm multi">
    <label><input type="checkbox" bind:checked={columns[kind].original}/>原页</label>
    <label><input type="checkbox" bind:checked={columns[kind].translation}/>译文</label>
    {#if kind==='ppt'}<label><input type="checkbox" bind:checked={columns.ppt.notes}/>细读</label>{/if}
   </span></fieldset>
   {/if}
   {/if}
  {/if}

  <div class="end">
   {#if file&&status}{@const display=taskDisplay(task)||taskDisplay(pdfTask?.status==='cancelled'?pdfTask:undefined)||status}<span class="st" class:idle={display.kind==='idle'}><StatusBadge kind={display.kind} text={display.text}/></span>{/if}
   {#if task&&isActive(task)}<TaskButtons courseId={project.id} {taskKey} {task} primary disabled={starting}/>
   {:else if action}<button class="btn btn-primary" onclick={start} disabled={starting}><Icon name="spark" size={16}/>{starting?'正在开始…':action}</button>{/if}
   <div class="menu" bind:this={menuWrap}>
    <button class="btn icon" onclick={()=>menuOpen=!menuOpen} aria-haspopup="menu" aria-expanded={menuOpen} title="更多" aria-label="阅读更多操作">⋯</button>
    {#if menuOpen}
     <div class="menu-list" role="menu" use:flipMenu>
      {#if file&&kind==='ppt'}<a role="menuitem" href={api.sourceUrl(project.id,file.id)}>下载原件</a>{/if}
      {#if file&&kind==='ref'}<a role="menuitem" href={api.referenceFileUrl(project.id,file.id)} target="_blank" rel="noopener">打开原始 PDF <Icon name="external" size={12}/></a>{/if}
      {#if file&&kind==='ref'&&untranslated&&!isActive(translationTask)&&status?.kind!=='stale'}
       <div class="menu-sep" role="separator"></div>
       <span class="menu-label">高级</span>
       <button role="menuitem" onclick={()=>openDialog('retry')}>用其他模型补译…</button>
      {/if}
      {#if file&&aboutRest.length}
       <div class="menu-sep" role="separator"></div>
       <span class="menu-label">关于这份材料</span>
       {#each aboutRest as n,i (i)}<p class="menu-note" title={n.detail||undefined}>{n.text}</p>{/each}
      {/if}
      {#if file&&kind==='ppt'}
       <div class="menu-sep" role="separator"></div>
       <span class="menu-label">高级</span>
       <button role="menuitem" onclick={()=>openDialog('preview')}>原页预览…</button>
       <button role="menuitem" disabled={!total} onclick={()=>openDialog('trial')}>试解析第 {page} 页…</button>
      {/if}
     </div>
    {/if}
   </div>
  </div>
 </div>

 {#if !file&&focusHere&&focus?.message}<div class="ws-notice"><span class="cite-msg" role="status">{focus.message}</span></div>{/if}
 {#if file&&status&&(actionError||focusHere&&focus?.message||isActive(task)&&taskStage(task)||otherTasks.length||kind==='ppt'&&materialLock||lead)}
  <div class="ws-notice" class:warn={!!actionError}>
   {#if actionError}<ErrorNote text={actionError}/>{/if}
   {#if focusHere&&focus?.message}<span class="cite-msg" role="status">{focus.message}</span>
   {:else if !actionError}
    {#if isActive(task)&&taskStage(task)}<span>{taskStage(task)}</span>
    {:else if kind==='ppt'&&materialLock}<span>{materialLock}</span>
    {:else if lead}<span title={lead.detail||undefined}>{lead.text}</span>
    {/if}
   {/if}
   {#each otherTasks as other (other.key)}
    <span class="task-line">{taskLabel(other.key).action} · {taskWord(other.task)}{taskStage(other.task)?' · '+taskStage(other.task):''}
     <TaskButtons courseId={project.id} taskKey={other.key} task={other.task}/>
    </span>
   {/each}
  </div>
 {/if}

 <div class="body">
  {#if !list.length}
   <div class="empty-card">
    <h2>{kind==='ppt'?'本周还没有课件':'本周还没有参考文献'}</h2>
    <p>{kind==='ppt'?'课件（PPT 或 PDF）添加到本周后，会在这里逐页对照原页、译文和细读。':'参考文献（PDF）添加到本周后，会在这里逐页对照原文和译文。'}</p>
    <div class="actions"><a class="btn btn-primary" href={courseHref(project.id,'overview')}>去本周页添加文件</a></div>
   </div>
  {:else if file&&loadError[keyOf(kind,file.id)]}
   <div class="empty-card"><h2>无法读取这份材料</h2><p>{loadError[keyOf(kind,file.id)]}</p><div class="actions"><button class="btn" onclick={()=>load(kind,file.id,true)}>重试</button></div></div>
  {:else if file&&kind==='ref'&&!file.parsed}
   {#if file.parseStatus==='failed'}
    {@const why=parseFailure(file.error)}
    <!-- Failed: the reason in plain words and what fixes it; the toolbar's 重新解析 is the one main button. -->
    <div class="empty-card"><h2>这份参考文献解析失败</h2><p>{why.reason}</p>{#if why.settings}<div class="actions"><a class="btn" href="#/settings" onclick={()=>{try{sessionStorage.setItem('settings-focus','mineru');}catch{/* private mode */}}}>去设置填写</a></div>{/if}</div>
   {:else}
    <div class="empty-card"><h2>{file.parseStatus==='running'?'这份参考文献正在解析':'这份参考文献还没有解析'}</h2><p>{file.parseStatus==='running'?'解析完成后，这里会逐页对照原文和译文。':'点上方“解析 PDF”，完成后这里会逐页对照原文和译文。'}</p></div>
   {/if}
  {:else if !current}
   <p class="loading">正在读取…</p>
  {:else if kind==='ppt'}
   {#key file?.id}
    <CoursewareReader projectId={project.id} reader={current as CR} columns={view??columns.ppt} {jump} onpage={onPage}
     mode={preview?.mode} pdf={preview?.pdf} pptx={preview?.pptx} reload={preview?.reload} pageCount={preview?.status?.pages||0} oncheck={checkHint} checkLocked={!!materialLock} {generating} redoLocked={isActive(file?.aiTask)} onredo={redo} ontrial={i=>openDialog('trial',i)}/>
   {/key}
  {:else}
   {#key file?.id}
    <ReferenceReader projectId={project.id} reader={current as RR} columns={view??columns.ref} {jump} cite={citeFocus} onpage={onPage} onpages={n=>pageCount=n}
     canRepair={!!file?.pdfRepairSource} repairLocked={starting||!!materialLock||isActive(pdfTask)} onrepair={repairPage}/>
   {/key}
  {/if}
 </div>
</div>

{#if dialog==='preview'&&preview}<PreviewDialog {preview} projectId={project.id} lock={materialLock} onclose={()=>dialog=''}/>{/if}
{#if dialog==='retry'&&file&&kind==='ref'}<RetryDialog projectId={project.id} sourceId={file.id} fileName={file.name} remaining={untranslated} task={translationTask} onclose={()=>dialog=''} onstarted={()=>{dialog='';store.refresh();}}/>{/if}
{#if dialog==='trial'&&file}<TrialDialog projectId={project.id} sourceId={file.id} fileName={file.name} pageIndex={dialogPage} onclose={()=>dialog=''}/>{/if}

<style>
 .read{display:flex;flex-direction:column;height:100%;min-height:0;container-type:inline-size;}
 /* A narrower work area keeps the toolbar on one line: the primary button already says what is missing. */
 .task-line{display:inline-flex;flex-wrap:wrap;align-items:center;gap:var(--space-1);}
 select{min-width:0;max-width:340px;font-size:var(--text-sm);}
 .pager{display:flex;align-items:center;gap:var(--space-1);font-size:var(--text-sm);color:var(--fg-muted);}
 .printed{margin-left:var(--space-1);white-space:nowrap;}
 .pager input{width:52px;padding:0 4px;text-align:center;-moz-appearance:textfield;appearance:textfield;}
 .pager input::-webkit-inner-spin-button,.pager input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0;}
 .cols{display:flex;align-items:center;gap:var(--space-2);margin:0;padding:0;border:0;}
 .seg.multi>label{position:relative;}
 /* The column toggles can be on together: an on toggle is accent text on an accent tint, an off one plain. */
 .seg.multi>label:has(input:checked){background:var(--accent-soft);color:var(--accent-strong);box-shadow:none;}
 /* In a narrower work area a "not started" chip gives way: the primary button next to it already says what is missing. */
 /* Groups in the toolbar are set apart by a thin rule. */
 .pager,.cols{padding-left:var(--space-3);border-left:1px solid var(--line);}
 @container (max-width:600px){select{flex:1 1 100%;max-width:none;}}
 @container (max-width:1000px){.st.idle:has(+ .btn-primary){display:none;}.pager,.cols{border-left:0;padding-left:0;}}
 .seg.multi>label:has(input[type=radio]){position:relative;}
 .seg.multi input[type=radio]{position:absolute;opacity:0;pointer-events:none;}
 .end{margin-left:auto;display:flex;align-items:center;gap:var(--space-2);}
 .menu{position:relative;}
 .menu-note{margin:0;padding:4px 12px;max-width:300px;font-size:var(--text-xs);line-height:1.5;color:var(--fg-muted);white-space:normal;}
 .cite-msg{color:var(--fg);}
 .back{flex:none;color:var(--accent-strong);}
 .body{flex:1;min-height:0;position:relative;}
 .loading{padding:var(--space-5);color:var(--fg-muted);}
</style>
