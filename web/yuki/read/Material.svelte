<script lang="ts">
 import Preferences from './Preferences.svelte';
 import Find from './Find.svelte';
 import {reading} from './preferences.svelte';
 import {tick,untrack,type Snippet} from 'svelte';
 import {api,type Project,type SourceFile,type CoursewareReader,type ReferenceReader,type RedoPart} from '../../src/lib/api';
 import {router} from '../../src/lib/router.svelte';
 import {store} from '../../src/lib/store.svelte';
 import {readerCache,readerSignature,type ReaderKind} from '../../src/lib/reader-cache.svelte';
 import {citations} from '../../src/lib/citations.svelte';
 import {notes} from '../../src/lib/notes.svelte';
 import {askContext} from '../../src/lib/ask-context.svelte';
 import {CoursePreview} from '../../src/lib/preview.svelte';
 import {isActive,lockText,pdfTaskKey} from '../../src/lib/task-controls';
 import Icon from '../../src/components/Icon.svelte';
 import Slides from '../../src/components/read/CoursewareReader.svelte';
 import Reference from '../../src/components/read/ReferenceReader.svelte';
 import PreviewDialog from '../../src/components/read/PreviewDialog.svelte';
 import TrialDialog from '../../src/components/read/TrialDialog.svelte';
 import RetryDialog from '../../src/components/read/RetryDialog.svelte';
 import Processing from './Processing.svelte';

 let {project,file,kind,page,href,library}:{
  project:Project;file:SourceFile;kind:ReaderKind;page:number;href:(n:number)=>string;library:Snippet
 }=$props();
 const key=$derived(readerCache.key(project.id,kind,file.id));
 const error=$derived(readerCache.errors[key]);
 const book=$derived(kind==='ref'?readerCache.data[key] as ReferenceReader|null:null);
 const deck=$derived(kind==='ppt'?readerCache.data[key] as CoursewareReader|null:null);
 const signature=$derived(readerSignature(project,kind,file));
 const load=(force=false)=>readerCache.load(project,kind,file,force);
 $effect(()=>{signature;untrack(()=>load());});

 let preview=$state<CoursePreview|null>(null);
 $effect(()=>{
  if(kind!=='ppt')return;
  const instance=new CoursePreview(project.id,file.id,file.name);
  preview=instance;
  instance.onsettled=()=>load(true);
  return ()=>{instance.onsettled=()=>{};instance.destroy();};
 });
 $effect(()=>{
  if(deck?.drawnBy?.kind==='converting'&&preview&&!['queued','running'].includes(preview.status?.status??'')){
   untrack(()=>preview?.refresh());
  }
 });
 const generating=$derived(file.aiParse?.status==='running'?
  (file.aiParse as {tasks?:Record<string,{phase?:string}>}).tasks??{}:null);

 // The route requests a jump. Scrolling only records position and the scope of Ask.
 let current=$state(1),count=$state(0),serial=0;
 let jump=$state({page:1,seq:0});
 const total=$derived(deck?Math.max(deck.pages.length,deck.nativePageCount??0,preview?.status?.pages??0):count);
 const printed=$derived(book?.paragraphs.find(p=>p.pageIndex===current-1&&p.printedPage)?.printedPage);
 $effect(()=>{current=page;jump={page,seq:++serial};});
 function record(n:number){
  current=n;
  router.remember(href(n));
  readerCache.setPage(project.id,kind,file.id,n);
 }
 function turn(n:number){
  if(!total)return;
  record(Math.min(total,Math.max(1,Math.round(n)||1)));
  jump={page:current,seq:++serial};
 }
 $effect(()=>{
  askContext.set({label:file.name+' · 第 '+current+' 页',scope:'preparation',focus:{kind:'page',sourceId:file.id,pageIndex:current-1}});
  return ()=>askContext.set(null);
 });

 const preference='loop8.yuki.reader.';
 function read(key:string){
  try{return localStorage.getItem(preference+key);}catch{return null;}
 }
 function save(key:string,value:string){
  try{localStorage.setItem(preference+key,value);}catch{/* Browser storage is optional. */}
 }
 let paper=$state<HTMLElement>(),findButton=$state<HTMLButtonElement>();
 let searching=$state(false);
 function closeFind(){searching=false;findButton?.focus();}
 let focus=$state(false),hideTranslation=$state(false),hideNotes=$state(false);
 $effect(()=>{if(error)focus=false;});
 const hasTranslation=$derived(book?.paragraphs.some(p=>p.chinese||p.earlierChinese)||deck?.pages.some(p=>p.paragraphs.some(t=>t.chinese)));
 type Column='original'|'translation'|'notes';
 const options:Record<Column,string>={original:'原页',translation:'译文',notes:'细读'};
 const available=$derived((Object.keys(options) as Column[]).filter(k=>k==='translation'||(k==='original'?kind==='ppt'||book?.pdf:kind==='ppt')));
 function defaults(k:ReaderKind):Column[]{
  const saved=read(k)?.split(',').filter((v):v is Column=>Object.hasOwn(options,v)&&(v!=='notes'||k==='ppt'));
  return saved?.length?saved:k==='ref'?['translation']:['original','translation','notes'];
 }
 let chosen=$state(untrack(()=>defaults(kind)));
 const enabled=$derived(chosen.filter(v=>available.includes(v)));
 const visible=$derived<Column[]>(focus||!enabled.length?['translation']:enabled);
 const columns=$derived({original:visible.includes('original'),translation:visible.includes('translation'),notes:visible.includes('notes')});
 // 在 DOM 更新前记录可见段落，按重新排版后的实际位置校正滚动。
 // 使用段落的键，不复制正文。原页模式没有可对齐的文字，仍以页码定位。
 $effect.pre(()=>{
  void reading.size;void reading.face;void reading.leading;void reading.layout;
  void visible;void hideTranslation;void hideNotes;void focus;
  const viewport=paper?.querySelector<HTMLElement>('.scroller');
  if(!viewport||!viewport.scrollTop||!book||!columns.translation)return;
  const top=viewport.getBoundingClientRect().top;
  const header=viewport.querySelector<HTMLElement>('.colhead')?.offsetHeight||0;
  const edge=top+header+20;
  const paragraphs=viewport.querySelectorAll<HTMLElement>('.para[data-key]');
  let lo=0,hi=paragraphs.length;
  while(lo<hi){
   const mid=(lo+hi)>>>1;
   if(paragraphs[mid].getBoundingClientRect().bottom<edge)lo=mid+1;
   else hi=mid;
  }
  const para=paragraphs[lo],key=para?.dataset.key;
  if(!key||para.getBoundingClientRect().top>top+viewport.clientHeight)return;
  // 短末页可能露出上一页段尾，不把露出的段尾当成正在读的内容。
  const owner=para.closest<HTMLElement>('[data-page]');
  if(owner&&Number(owner.dataset.page)<untrack(()=>current))return;
  const offset=para.getBoundingClientRect().top-top-header;
  let alive=true;
  tick().then(()=>{
   if(!alive)return;
   const next=paper?.querySelector<HTMLElement>('.scroller');
   const anchor=next?.querySelector<HTMLElement>('.para[data-key="'+CSS.escape(key)+'"]');
   if(next&&anchor){
    const header=next.querySelector<HTMLElement>('.colhead')?.offsetHeight||0;
    next.scrollTop+=anchor.getBoundingClientRect().top-next.getBoundingClientRect().top-header-offset;
   }
  });
  return ()=>{alive=false;};
 });
 function toggle(col:Column){
  const next=visible.includes(col)?visible.filter(v=>v!==col):[...visible,col];
  if(!next.length)return;
  if(next.length===1&&next[0]==='original')searching=false;
  chosen=next;
  save(kind,next.join(','));
  jump={page:current,seq:++serial};
 }
 function concentrate(){
  focus=!focus;hideTranslation=false;hideNotes=false;
  jump={page:current,seq:++serial};
 }

 const citation=$derived(citations.focus?.sourceId===file.id?citations.focus:null);
 const cite=$derived(citation?.key?{...citation,key:citation.key}:null);
 $effect(()=>{
  if(cite)untrack(()=>{
   hideTranslation=false;
   if(!columns.translation)chosen=[...chosen,'translation'];
  });
 });

 const lock=$derived(lockText(project,['material:'+file.id]));
 const translation=$derived(project.tasks?.['reference:'+file.id]);
 const pdf=$derived(project.tasks?.[pdfTaskKey(project,file.id)]);
 let busy=$state(false),failure=$state('');
 let dialog=$state<''|'trial'|'preview'|'retry'>(''),trial=$state(0);
 const close=()=>{dialog='';};
 function openTrial(index:number){trial=index;dialog='trial';}
 async function run(job:()=>Promise<unknown>){
  if(busy)return;
  busy=true;failure='';
  try{await job();await store.refresh();}
  catch(e){failure=e instanceof Error?e.message:String(e);}
  finally{busy=false;}
 }
 function redo(index:number,part:RedoPart){
  return run(()=>api.aiParse(project.id,file.id,{pages:[index+1],part}));
 }
 function check(n:number,hint:string,checked:boolean){
  return run(async()=>{await api.hintCheck(project.id,file.id,n,hint,checked);await load(true);});
 }
 function repair(index:number,restore:boolean){
  if(!lock&&!isActive(pdf))return run(()=>api.parsePdf(project.id,file.id,restore?'restore-page':'page-ocr',index));
 }
 function escape(e:KeyboardEvent){
  if(e.defaultPrevented||e.isComposing||document.querySelector(':popover-open,dialog[open],[role=dialog],[role=menu]'))return;
  if(e.key==='Escape'&&searching&&!dialog){closeFind();return;}
  if(focus&&e.key==='Escape'&&!dialog)concentrate();
 }
</script>

<svelte:window onkeydown={escape}/>
<div class="reader" class:focus>
 <div class="ribbon">
 {#if !focus}
  <div class="shelf">
  <div class="library">{@render library()}</div>
  {#if !error&&(deck||book)}
   <Processing {project} {file} {deck} {book} {lock} {busy} {run} {current} {total}
    preview={()=>dialog='preview'} retry={()=>dialog='retry'} trial={()=>openTrial(current-1)}/>
  {/if}
  </div>
 {/if}
 {#if !error&&(book||deck)}
  <div class="controls">
   <div class="pages">
    <button aria-label="上一页" disabled={current<=1} onclick={()=>turn(current-1)}><Icon name="chevron-left"/></button>
    <input aria-label="页码" type="number" min="1" max={total||1} value={current} disabled={!total}
     onchange={e=>{turn(e.currentTarget.valueAsNumber);e.currentTarget.value=String(current);}}/>
    / {total||'–'}
    <button aria-label="下一页" disabled={current>=total} onclick={()=>turn(current+1)}><Icon name="chevron-right"/></button>
    {#if printed}<span>印刷页 {printed}</span>{/if}
   </div>
   {#if !focus}
    <div class="choices" role="group" aria-label="显示内容">
     {#each available as col}
      <button aria-pressed={columns[col]} disabled={visible.length===1&&columns[col]} onclick={()=>toggle(col)}>{options[col]}</button>
     {/each}
    </div>
   {:else}
    <div class="choices">
     {#if hasTranslation}
      <button onclick={()=>hideTranslation=!hideTranslation}>{hideTranslation?'显示译文':'隐藏译文'}</button>
     {/if}
     {#if notes.forSource(file.id).some(n=>n.text)}
      <button onclick={()=>hideNotes=!hideNotes}>{hideNotes?'展开页边笔记':'收起页边笔记'}</button>
     {/if}
    </div>
   {/if}
   <div class="reading-tools">
    {#if columns.translation||columns.notes}
     <button bind:this={findButton} aria-label="在材料内查找" aria-pressed={searching} title="在材料内查找" onclick={()=>searching=!searching}><Icon name="search" size={16}/></button>
    {/if}
    <Preferences reference={!!book}/>
    <button class="concentrate" aria-label={focus?'退出专注':'专注阅读'} title={focus?'退出专注（Esc）':'专注阅读'} aria-pressed={focus} onclick={concentrate}>
     <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 7V3h4m6 0h4v4m0 6v4h-4m-6 0H3v-4"/></svg>
     <span>{focus?'退出专注':'专注阅读'}</span>
    </button>
   </div>
  </div>
 {/if}
 </div>
 {#if failure}<p class="message" role="alert">{failure}</p>{/if}
 {#if citations.focus?.message}<p class="message" role="status">{citations.focus.message}</p>{/if}
 {#if error}
  <div class="message" role="alert">{error} <button class="btn" onclick={()=>load(true)}>重试</button></div>
 {:else if !book&&!deck}
  <p class="message">正在读取…</p>
 {:else}
  {#if searching&&paper}<Find {paper} close={closeFind} onpage={record}/>{/if}
  <div class="track"><div style:width={total?Math.min(100,current/total*100)+'%':'0'}></div></div>
  <div class="paper" bind:this={paper} class:parallel={book&&columns.translation&&!columns.original&&!hideTranslation&&reading.layout==='并排'&&hasTranslation} class:margins={!!book&&!hideNotes&&notes.forSource(file.id).some(n=>n.text)} class:hideTranslation class:hideNotes class:single={visible.length===1} class:triple={visible.length===3}>
   {#if book}
    <!-- Each PDF drawing cache belongs to its canvases. Reopen on changing the page layout. -->
    {#key columns.original?columns.translation?'split':'pdf':'text'}
     <Reference projectId={project.id} reader={book} {columns} {jump} {cite} onpage={record} onpages={n=>count=n}
      canRepair={!!file.pdfRepairSource} repairLocked={busy||!!lock||isActive(pdf)} onrepair={repair}/>
    {/key}
   {:else if deck}
    <Slides projectId={project.id} reader={deck} {columns} {jump} onpage={record} {generating}
     mode={preview?.mode} pdf={preview?.pdf} pptx={preview?.pptx} reload={preview?.reload}
     pageCount={preview?.status?.pages} oncheck={check} checkLocked={!!lock||busy}
     onredo={redo} redoLocked={busy||isActive(file.aiTask)} ontrial={openTrial}/>
   {/if}
  </div>
 {/if}
</div>
{#if dialog==='preview'&&preview}
 <PreviewDialog {preview} projectId={project.id} {lock} onclose={close}/>
{:else if dialog==='trial'}
 <TrialDialog projectId={project.id} sourceId={file.id} fileName={file.name} pageIndex={trial} onclose={close}/>
{:else if dialog==='retry'&&book}
 <RetryDialog projectId={project.id} sourceId={file.id} fileName={file.name}
  remaining={book.summary.total-book.summary.completed} task={translation} onclose={close} onstarted={()=>{close();store.refresh();}}/>
{/if}

<style>
 .reader{
  --gutter:clamp(14px,3.4cqi,56px);
  display:flex;flex-direction:column;height:100%;min-height:440px;background:var(--bg-app);
 }
 .library,.controls,.pages,.reading-tools,.choices,.shelf,.ribbon{display:flex;align-items:center;gap:6px}
 .ribbon{flex-wrap:wrap;gap:0 22px;padding:0 var(--gutter);background:var(--bg-app)}
 .shelf{flex:1 1 300px;gap:4px 12px;padding:8px 0;flex-wrap:wrap;min-width:0}
 .library{min-width:0;flex:1 1 140px;gap:4px 10px;flex-wrap:wrap}
 .shelf :global(.processing){padding:0;max-width:100%;gap:6px}
 .controls{padding:8px 0;gap:6px 18px;flex-wrap:wrap;color:var(--fg-muted);font-size:var(--text-sm)}
 .choices{gap:2px;background:var(--paper-200);padding:3px;border-radius:9px}
 .choices button[aria-pressed=true]{background:var(--bg-raised);box-shadow:var(--shadow-seg)}
 .focus .ribbon{background:var(--reading-paper);padding:0}
 .focus .controls{width:100%}
 .focus .choices{background:transparent}
 @container(max-width:1020px){
  .ribbon{display:block}
  .shelf{padding:5px 0}
  .controls{padding:4px 0 8px}
 }
 .controls button{
  min-height:32px;min-width:30px;border:0;border-radius:6px;background:none;color:inherit;
  display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:4px 6px;font-size:var(--text-sm)
 }
 .controls button:hover:not(:disabled){color:var(--accent);background:var(--accent-soft)}
 .controls button[aria-pressed=true]{color:var(--accent-strong);background:var(--accent-soft);font-weight:600;opacity:1}
 .controls button:disabled:not([aria-pressed=true]){opacity:.42}
 .choices button{padding-inline:13px}
 .pages,.reading-tools{font-variant-numeric:tabular-nums;gap:2px}
 .pages input{padding:0 2px;text-align:center;width:48px;height:29px;margin-right:4px;appearance:textfield}
 input::-webkit-inner-spin-button,input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
 .pages span{margin-left:6px;font-size:var(--text-xs)}
 .reading-tools{margin-left:auto}
 .reading-tools .concentrate{margin-left:4px;color:var(--accent);padding-inline:10px}
 .track{background:var(--line);height:2px;flex:none}
 .track div{height:100%;background:var(--accent);transition:width .2s}
 .message{color:var(--accent-strong);margin:0;padding:10px var(--gutter);background:var(--accent-soft);font-size:var(--text-sm)}
 .message[role=alert]{color:var(--status-failed-fg);background:var(--status-failed-bg)}
 .paper{position:relative;min-height:240px;flex:1;overflow-wrap:anywhere;background:var(--reading-paper)}
 .paper :global(.scroller){padding:0 var(--gutter) 18vh;container-type:inline-size}
 .paper :global(.colhead){background:var(--reading-paper);padding:10px 0;gap:26px}
 .paper :global(.kind){font-weight:600;letter-spacing:.08em}
 .paper :global(section){padding:20px 0 28px}
 .paper :global(section[data-page]:last-child){min-height:100%}
 .paper :global(.row){gap:26px;align-items:stretch}
 .paper :global(.pagehead){font-size:var(--text-xs);letter-spacing:.04em;margin-bottom:16px}
 .paper :global(.pagehead::before){content:'';height:1px;width:24px;background:var(--accent-line)}
 .paper :global(.para){padding:0 0 16px;margin:0 0 20px;border-left:none;border-bottom:1px solid var(--line)}
 .paper :global(.para:last-child){border-bottom:none;margin-bottom:0;padding-bottom:0}
 .paper :global(.para.cited){box-shadow:-3px 0 var(--accent);padding-left:14px}
 .paper :global(.para .en),.paper :global(.para .zh),.paper :global(p.notes){
  font-family:var(--reading-face);font-size:var(--reading-size);line-height:var(--reading-leading);color:var(--fg);font-weight:inherit
 }
 .paper :global(.para .en){font-size:calc(var(--reading-size) * 1.12);line-height:calc(var(--reading-leading) - .18);text-wrap:pretty}
 .paper :global(.para .zh){margin-top:12px;padding:1px 0 1px 15px;border-left:2px solid var(--lavender-200);font-size:calc(.95 * var(--reading-size));line-height:var(--reading-leading);color:var(--ink-700)}
 .paper :global(.para .earlier){color:var(--fg-muted)}
 .paper :global(.add-note){position:static;opacity:1;margin-top:10px;height:26px;border:0;border-radius:4px;color:var(--fg-muted);background:none;padding:0 4px}
 .paper :global(.add-note:hover){background:var(--accent-soft);color:var(--accent)}
 .paper :global(.notes-col){padding:18px;background:var(--accent-soft);border-radius:9px;align-self:start}
 .paper :global(p.notes){padding:0;border:none;font-size:calc(.93 * var(--reading-size));color:var(--accent-strong)}
 .paper :global(.pdfpage){box-shadow:var(--shadow-panel)}
 .paper :global(.pdfpage canvas){height:auto!important}
 .paper.single :global(.scroller > *){max-width:760px;margin-inline:auto}
 .paper.single :global(.colhead){display:none}
 .paper.hideTranslation :global(.para .zh),.paper.hideNotes :global(.para .note-card){display:none}
 .paper.single :global(.notes-col::before),.paper.triple :global(.notes-col::before){
  content:'细读 · AI 分析';display:block;font-size:var(--text-xs);color:var(--kind-analysis);margin-bottom:8px
 }
 @container(min-width:881px){
  .paper.triple :global(.notes-col::before){display:none}
 }
 @container(min-width:900px){
  .paper.single.margins :global(.scroller > *){max-width:1040px}
  .paper.single.margins :global(.para){
   display:grid;grid-template-columns:minmax(0,1fr) min(26%,260px);column-gap:36px;align-items:start;grid-auto-flow:dense
  }
  .paper.single.margins :global(.para > *){grid-column:1;min-width:0}
  .paper.single.margins :global(.para > .note-card){
   grid-column:2;margin:0 0 8px;border:0;border-left:2px solid var(--accent-line);border-radius:0;
   padding:4px 0 6px 15px;background:transparent
  }
  .paper.single.margins :global(.add-note){justify-self:start}
 }
 .paper :global(.note-card){overflow-wrap:anywhere}
 .paper :global(.note-card .text){line-height:1.75}
 .paper :global(.pagehead){margin-block:8px 22px}
 @media(hover:hover) and (pointer:fine){
  .paper :global(.para:not(:hover):not(:focus-within) .add-note){opacity:0}
  .paper :global(.para .add-note){margin-block:2px -12px}
 }
 .focus{position:fixed;inset:0;z-index:9;min-height:0;overflow:auto}
 .focus .controls{justify-content:space-between;padding-inline:max(var(--gutter),calc((100% - 800px)/2))}
 .focus .paper:not(.margins) :global(.scroller > *){max-width:760px}
 @container (max-width:880px){
  .triple :global(.row){grid-template-columns:1fr 1fr!important}
  .triple :global(.notes-col){grid-column:1/-1}
  .triple :global(.colhead){display:none}
 }
 @container(max-width:760px){
  .paper :global(.row){grid-template-columns:minmax(0,1fr)!important;gap:18px}
  .paper :global(.colhead){display:none}
  .paper :global(.pdfpage){position:static}
  .paper :global(.notes-col::before){content:'细读 · AI 分析';display:block;font-size:var(--text-xs);color:var(--kind-analysis);margin-bottom:8px}
  .paper :global(.para){padding-bottom:18px;margin-bottom:18px}
  .controls{gap:4px 12px}
  .choices button{padding-inline:10px}
 }
 @container(max-width:580px){
  .library{gap:4px 10px}
  .controls{justify-content:space-between;padding-block:5px}
  .pages span{display:none}
  .reading-tools{margin:0}
  .controls,.pages,.choices{gap:1px}
  .controls{row-gap:5px}
  .choices button{padding-inline:8px}
  .pages input{width:38px}
  .concentrate span{display:none}
  .controls button{min-width:27px}
  .reading-tools{gap:0}
  .reading-tools button{padding-inline:3px}
  .focus .controls{gap:6px}
  .focus .choices{order:3}
  .shelf{gap:4px}
  .shelf :global(.processing){gap:2px}
  .reading-tools .concentrate{padding:4px;margin-left:2px}
  .paper :global(.term){grid-template-columns:1fr;gap:3px}
 }
 @container(max-width:370px){
  .controls button{font-size:13px;min-width:24px;padding-inline:2px}
  .pages input{width:30px;margin:0 3px 0 0}
  .choices button{padding-inline:4px}
  .pages,.reading-tools{font-size:12px}
  .reading-tools .concentrate{padding:0;margin-left:0}
 }
 /* 两种语言按段落成对排列，笔记只在空间充足时独占一栏。 */
 @container(min-width:880px){
  .paper.parallel.single :global(.scroller > *){max-width:1160px}
  .paper.parallel.single :global(.para){
   display:grid;grid-template-columns:minmax(0,1.08fr) minmax(0,1fr);gap:8px 32px;align-items:start;grid-auto-flow:row
  }
  .paper.parallel.single :global(.para > *){grid-column:1/-1;min-width:0;justify-self:start}
  .paper.parallel.single :global(.para .en){grid-area:1/1;margin:0}
  .paper.parallel.single :global(.para :is(.zh,.blocked,.missing):nth-child(2)){grid-area:1/2;margin:0;padding:1px 0 0;border:none;font-size:var(--reading-size)}
  .paper.parallel.single :global(.para > .note-card){grid-column:1/-1;margin:4px 0;padding:4px 12px;background:transparent;border:0;border-left:2px solid var(--accent-line);border-radius:0}
  .paper.parallel.single :global(.para .add-note){margin-top:0}
 }
 @container(min-width:1220px){
  .paper.parallel.single.margins :global(.scroller > *){max-width:1320px}
  .paper.parallel.single.margins :global(.para){grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,.54fr);grid-auto-flow:dense}
  .paper.parallel.single.margins :global(.para > .note-card){grid-column:3;margin:0;width:100%}
  .paper.parallel.single.margins :global(.para > .add-note){grid-column:1}
 }
 @container(max-width:420px){
  .reading-tools :global(.type){min-width:29px;font-size:16px}
  .reading-tools{gap:0}
 }
</style>
