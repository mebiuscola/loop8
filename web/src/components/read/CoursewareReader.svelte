<script lang="ts">
 import {flipMenu} from '../../lib/menu-flip';
 import {onMount} from 'svelte';
 import OriginalPage,{type PreviewMode} from './OriginalPage.svelte';
 import type {CoursewareReader,ReaderPage,RedoPart} from '../../lib/api';
 import type {PdfDoc} from '../../lib/pdf';
 import {boldParts} from '../../lib/reading';
 import NoteText from '../notes/NoteText.svelte';
 import {concepts} from '../../lib/concepts.svelte';
 import NoteCards from '../notes/NoteCards.svelte';
 import LostNotes from '../notes/LostNotes.svelte';
 import AddNote from '../notes/AddNote.svelte';
 import {placeNotes,marksFor,type Note,type NoteAnchor,type NoteSide,type Placed} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';

 let {projectId,reader,columns,jump,onpage,mode='cached',pdf=null,pptx=null,reload=0,pageCount=0,oncheck,checkLocked=false,generating=null,onredo,redoLocked=false,ontrial}:{
  /** Redoes one page (whole, translation or explanation); absent while redo is not possible. */
  onredo?:(pageIndex:number,part:RedoPart)=>void;redoLocked?:boolean;ontrial?:(pageIndex:number)=>void;
  /** While this courseware is being generated: pages in progress (0-based index → current step). */
  generating?:Record<string,{phase?:string}>|null;projectId:string;reader:CoursewareReader;columns:{original:boolean;translation:boolean;notes:boolean};jump:{page:number;seq:number};onpage:(n:number,sourceId:string)=>void;
  /** Marks a parse hint of a page as checked against the original (or undoes it). */
  oncheck?:(page:number,hint:string,checked:boolean)=>Promise<void>;checkLocked?:boolean;
  mode?:PreviewMode;pdf?:Promise<PdfDoc>|null;pptx?:Promise<ArrayBuffer>|null;reload?:number;
  /** Pages in the original file; before any parsing the original pages are still shown. */
  pageCount?:number}=$props();

 const parsed=$derived(!!reader.pages.length);
 const rows=$derived.by(():(ReaderPage&{unparsed?:boolean})[]=>{
  const total=Math.max(reader.pages.length,reader.nativePageCount||0,pageCount||0);
  return Array.from({length:total},(_,i)=>reader.pages.find(x=>x.pageIndex===i)||{sourceId:reader.sourceId,pageIndex:i,paragraphs:[],closeReading:'',unparsed:true});
 });

 // 我的笔记 on each page: found again by their words in the page's current paragraphs.
 const pageNotes=$derived.by(()=>{
  const byPage=new Map<number,Note[]>();
  for(const n of notes.forSource(reader.sourceId))if(n.anchor.type==='ppt'){const l=byPage.get(n.anchor.pageIndex)||[];l.push(n);byPage.set(n.anchor.pageIndex,l);}
  const out=new Map<number,{placed:Placed[];lost:Note[]}>();
  for(const [index,list] of byPage){
   const page=reader.pages.find(x=>x.pageIndex===index);
   const targets=(page?.paragraphs||[]).flatMap((para,i)=>[{para:index+':'+i,side:'original' as const,text:para.english},{para:index+':'+i,side:'translation' as const,text:para.chinese||''}]);
   out.set(index,placeNotes(list,targets,n=>n.anchor.type==='ppt'?n.anchor.pageIndex+':'+n.anchor.paragraph:null));
  }
  return out;
 });
 const noPlaced:Placed[]=[];
 const anchor=(pageIndex:number,paragraph:number,side?:NoteSide):NoteAnchor=>({type:'ppt',sourceId:reader.sourceId,sourceHash:reader.sourceHash,pageIndex,paragraph,side:side||'original'});
 const anchorText=(pageIndex:number,paragraph:number,side:NoteSide)=>JSON.stringify(anchor(pageIndex,paragraph,side));

 let scroller:HTMLElement;
 // Before the deck is read there is nothing to show beside the original: it gets the page alone, centred.
 const cols=$derived(parsed?columns:{original:true,translation:false,notes:false});
 const shown=$derived([cols.original&&'original',cols.translation&&'translation',cols.notes&&'notes'].filter(Boolean) as string[]);
 const template=$derived(shown.map(c=>c==='original'?'minmax(280px,1.15fr)':c==='translation'?'minmax(260px,1fr)':'minmax(220px,.85fr)').join(' ')||'1fr');


 // Report the page at the top of the view.
 // Scroll position right after our own jump to a chosen page. While the view is still there,
 // the chosen page stays shown (the last pages may not reach the top); any scrolling by the
 // reader, however soon after the jump, updates it.
 let jumpTop=-1;
 // The page at the top of the view, kept there when the window or the panels beside the reader change its width.
 let current=1,alive=true;
 function scrollToPage(page:number){
  const target=scroller?.querySelector<HTMLElement>(`section[data-page="${page}"]`);
  if(!target)return false;
  const header=scroller.querySelector<HTMLElement>('.colhead')?.offsetHeight||0;
  scroller.scrollTo({top:page===1?0:target.offsetTop-header});
  jumpTop=scroller.scrollTop;current=page;
  return true;
 }
 onMount(()=>{
  let width=scroller.clientWidth;
  const resize=new ResizeObserver(()=>{if(!alive||!scroller.isConnected||!scroller.clientWidth)return;if(scroller.clientWidth!==width){width=scroller.clientWidth;scrollToPage(current);}});
  resize.observe(scroller);
  const visible=new Map<number,number>();
  const observer=new IntersectionObserver(entries=>{
   for(const e of entries){const n=Number((e.target as HTMLElement).dataset.page);if(e.isIntersecting)visible.set(n,e.boundingClientRect.top);else visible.delete(n);}
   if(!visible.size||Math.abs(scroller.scrollTop-jumpTop)<2)return;
   current=Math.min(...visible.keys());if(alive)onpage(current,reader.sourceId);
  },{root:scroller,rootMargin:'-40px 0px -60% 0px'});
  scroller.querySelectorAll('section[data-page]').forEach(s=>observer.observe(s));
  return ()=>{alive=false;observer.disconnect();resize.disconnect();};
 });

 $effect(()=>{
  const {page}=jump;
  scrollToPage(page);
 });

 // Hints are doubts from parsing; they do not mean the page is unfinished. Checked ones fold away.
 let busyHint=$state('');
 async function check(page:number,hint:string,checked:boolean){
  if(!oncheck)return;busyHint=page+'|'+hint;
  try{await oncheck(page,hint,checked);}finally{busyHint='';}
 }
 // The menu of one page: check the original, try it alone, or do it again.
 let menuPage=$state(-1);
 function outside(e:MouseEvent){if(menuPage>=0&&!(e.target as HTMLElement).closest?.('.pagemenu'))menuPage=-1;}
 const redoItems:[RedoPart,string][]=[['all','重新生成本页'],['translation','只重新翻译本页'],['explanation','只重新解读本页']];
 const pageTypeLabel:Record<string,string>={cover:'封面',agenda:'目录',section:'章节页',content:'',quote:'引文',image:'图片',ending:'结尾'};
</script>

{#snippet hintList(p:ReaderPage,n:number)}
 {#if p.hints?.length}
  {@const open=p.hints.filter(h=>!h.checked)}
  <details class="hints" class:done={!open.length}>
   <summary>{open.length?'解析提示 '+open.length+' 条 · 可对照原页核对':'解析提示已全部核对（'+p.hints.length+' 条）'}</summary>
   <ul>
    {#each p.hints as h (h.text)}
     <li class:checked={h.checked}>
      <span>{h.text}</span>
      {#if oncheck}<button type="button" class="btn btn-quiet" disabled={checkLocked||busyHint===n+'|'+h.text} onclick={()=>check(n,h.text,!h.checked)}>{h.checked?'撤销':'已核对'}</button>{/if}
     </li>
    {/each}
   </ul>
  </details>
 {/if}
{/snippet}

<svelte:window onclick={outside} onkeydown={e=>{if(e.key==='Escape')menuPage=-1;}}/>

<div class="scroller" class:single={!parsed} bind:this={scroller}>
 {#if parsed}<div class="colhead" style:grid-template-columns={template}>
  {#if cols.original}<span class="source-label">原页</span>{/if}
  {#if cols.translation}<span class="source-label translation">双语译文</span>{/if}
  {#if cols.notes}<span class="source-label ai">细读 · AI 分析</span>{/if}
 </div>{/if}

 {#if !rows.length}
  <p class="empty">这份课件还没有可读的页面。请先在“本周”页为它生成导读。</p>
 {:else if !parsed}
  <div class="empty-note"><span><strong>还没有课件导读。</strong>现在只显示原页；生成后每页旁边会出现译文和细读。</span></div>
 {/if}

 {#each rows as p (p.pageIndex)}
  {@const n=p.pageIndex+1}
  <section data-page={n} aria-label={'第 '+n+' 页'}>
   <header class="pagehead">第 {n} 页{#if p.pageType&&pageTypeLabel[p.pageType]} · {pageTypeLabel[p.pageType]}{/if}
    {#if generating}{@const t=generating[String(p.pageIndex)]}{#if t}<span class="gen">正在生成{t.phase?' · '+t.phase:''}</span>{:else if p.unparsed}<span class="gen wait">等待生成</span>{/if}{/if}
    <span class="pagemenu">
     <button class="pagebtn" type="button" aria-haspopup="menu" aria-expanded={menuPage===p.pageIndex} aria-label={'第 '+n+' 页操作'} onclick={()=>menuPage=menuPage===p.pageIndex?-1:p.pageIndex}>⋯</button>
     {#if menuPage===p.pageIndex}
      <span class="menu-list" role="menu" use:flipMenu>
       {#if ontrial}<button role="menuitem" onclick={()=>{menuPage=-1;ontrial(p.pageIndex);}}>试解析本页…</button>{/if}
       <span class="menu-sep" role="separator"></span>
       {#each redoItems as [part,label] (part)}
        <button role="menuitem" disabled={!onredo||p.unparsed||redoLocked} title={p.unparsed?'这一页还没有导读，请先生成导读。':redoLocked?'请先结束这份课件的 AI 解析任务。':''} onclick={()=>{menuPage=-1;onredo?.(p.pageIndex,part);}}>{label}</button>
       {/each}
       <span class="menu-note">重做时原来的内容保留，新结果保存后替换；失败或停止时保留原结果。</span>
      </span>
     {/if}
    </span></header>
   <div class="row" style:grid-template-columns={template}>
    {#if cols.original}
     <div class="col">
      <!-- The original page stays in view while its translation scrolls (UI issue 28); placeholder while loading (issue 27). -->
      <div class="sticky"><OriginalPage {projectId} {reader} pageIndex={p.pageIndex} mode={mode==='browser'?'cached':mode} {pdf} {pptx} {reload}/></div>
     </div>
    {/if}
    {#if cols.translation}
     {@const mine=pageNotes.get(p.pageIndex)}
     <div class="col translation-col">
      {#if mine?.lost.length}<LostNotes items={mine.lost}/>{/if}
      {#each p.paragraphs as para, i (i)}
       {@const key=p.pageIndex+':'+i}
       {@const placed=mine?.placed||noPlaced}
       <div class="para">
        <p class="en" lang="en" data-note-anchor={anchorText(p.pageIndex,i,'original')}><NoteText text={para.english} marks={marksFor(placed,key,'original')} terms={concepts.terms(para.english)}/></p>
        {#if para.chinese}<p class="zh" lang="zh-CN" data-note-anchor={anchorText(p.pageIndex,i,'translation')}><NoteText text={para.chinese} marks={marksFor(placed,key,'translation')}/></p>{:else}<p class="missing">尚未翻译</p>{/if}
        <NoteCards items={placed.filter(x=>x.para===key)}/>
        <AddNote anchor={anchor(p.pageIndex,i)}/>
       </div>
      {:else}
       <p class="missing">{p.unparsed?'尚未生成译文':'本页没有可翻译的文字'}</p>
      {/each}
     </div>
    {/if}
    {#if cols.notes}
     <div class="col notes-col">
      {#if p.closeReading}
       <p class="notes">{#each boldParts(p.closeReading) as part, i (i)}{#if part.bold}<strong>{part.text}</strong>{:else}{part.text}{/if}{/each}</p>
      {:else}
       <p class="missing">尚未生成细读</p>
      {/if}
      <!-- Parse hints belong with the page's analysis; below the page only when this column is hidden. -->
      {@render hintList(p,n)}
     </div>
    {/if}
   </div>
   {#if !cols.notes}{@render hintList(p,n)}{/if}
  </section>
 {/each}
</div>

<style>
 .scroller{position:absolute;inset:0;overflow:auto;container-type:inline-size;padding:0 var(--space-4) var(--space-6);}
 .scroller.single>*{max-width:880px;margin-left:auto;margin-right:auto;}
 .colhead{position:sticky;top:0;z-index:2;display:grid;gap:var(--space-4);padding:var(--space-3) 0 var(--space-2);background:var(--bg-app);border-bottom:1px solid var(--line);}
 .empty-note{display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;margin:var(--space-4) 0;padding:var(--space-3) var(--space-4);border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-raised);font-size:var(--text-sm);color:var(--fg-muted);}
 .empty-note strong{color:var(--fg);margin-right:var(--space-1);}
 section{padding:var(--space-3) 0 var(--space-4);border-bottom:1px solid var(--line);}
 .pagehead{display:flex;align-items:center;gap:var(--space-3);margin-bottom:var(--space-2);font-size:var(--text-sm);font-weight:var(--weight-medium);color:var(--fg-muted);}
 .row{display:grid;gap:var(--space-4);align-items:start;}
 .col{min-width:0;}
 .sticky{position:sticky;top:44px;}
 .gen{padding:0 var(--space-2);border-radius:var(--radius-sm);background:var(--status-running-bg);color:var(--status-running-fg);font-size:var(--text-xs);font-weight:var(--weight-regular);}
 .gen.wait{background:var(--sand-100);color:var(--fg-muted);}
 /* Page tools sit at the right end of the page header. */
 .pagemenu{position:relative;margin-left:auto;}
 .menu-list{position:absolute;right:0;top:calc(100% + var(--space-1));z-index:5;min-width:220px;padding:var(--space-1);display:flex;flex-direction:column;background:var(--bg-raised);border:1px solid var(--line);border-radius:var(--radius-md);box-shadow:var(--shadow-panel);font-weight:var(--weight-regular);}
 .menu-list button{padding:var(--space-2) var(--space-3);border:0;border-radius:var(--radius-sm);background:transparent;text-align:left;font-size:var(--text-sm);color:var(--fg);}
 .menu-list button:hover:not(:disabled){background:var(--sand-100);}
 .menu-list button:disabled{color:var(--fg-subtle);}
 .menu-list:global(.up){top:auto;bottom:calc(100% + var(--space-1));}
 .menu-sep{height:1px;margin:var(--space-1) 0;background:var(--line);}
 .menu-note{padding:var(--space-1) var(--space-3);font-size:var(--text-xs);color:var(--fg-muted);}
 .pagebtn{display:grid;place-items:center;width:32px;height:28px;padding:0;border:0;border-radius:var(--radius-sm);background:transparent;font-size:var(--text-lg);line-height:1;color:var(--fg-muted);}
 .pagebtn:hover{color:var(--fg);background:var(--bg-pressed);}
 .para{position:relative;padding:0 0 var(--space-3) var(--space-3);border-left:2px solid var(--kind-translation);margin-bottom:var(--space-3);}
 .en{margin:0 0 var(--space-1);font-family:var(--font-reading);font-weight:var(--weight-reading);font-size:var(--text-reading);line-height:1.7;color:var(--fg);}
 .zh{margin:0;font-family:var(--font-reading);font-weight:var(--weight-reading);font-size:var(--text-reading);line-height:1.7;color:var(--fg-secondary);}
 .notes{margin:0;padding-left:var(--space-3);border-left:2px solid var(--kind-analysis);white-space:pre-wrap;font-family:var(--font-reading);font-size:var(--text-reading);font-weight:var(--weight-reading);line-height:1.7;}
 .missing{margin:0;font-size:var(--text-sm);color:var(--fg-subtle);}
 .empty{padding:var(--space-5) 0;color:var(--fg-muted);}
 .hints{margin-top:var(--space-2);font-size:var(--text-xs);color:var(--status-stopped-fg);}
 .hints.done{color:var(--fg-subtle);}
 .hints summary{cursor:pointer;width:max-content;}
 .hints ul{list-style:none;margin:var(--space-1) 0 0;padding:0;display:flex;flex-direction:column;gap:var(--space-1);}
 .notes-col .hints{margin-top:var(--space-3);padding-left:var(--space-3);}
 .notes-col .hints li{flex-direction:column;align-items:flex-start;gap:var(--space-1);}
 .hints li{display:flex;align-items:center;justify-content:space-between;gap:var(--space-3);padding:var(--space-1) var(--space-2);border-radius:var(--radius-sm);background:var(--bg-raised);color:var(--fg-muted);}
 .hints li.checked span{text-decoration:line-through;color:var(--fg-subtle);}
 .hints li .btn{flex:none;height:24px;padding:0 var(--space-2);font-size:var(--text-xs);}
 /* Last, so it wins over the rules above: a narrow reader stacks the columns (original, translation,
    analysis) instead of squeezing them side by side. */
 @container (max-width:760px){
  .row{grid-template-columns:1fr !important;}
  .colhead{display:none;}
  .sticky{position:static;}
 }
</style>
