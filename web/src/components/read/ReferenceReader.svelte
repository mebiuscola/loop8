<script lang="ts">
 import {onMount,untrack} from 'svelte';
 import Modal from '../Modal.svelte';
 import {api,type ReferenceReader,type ReferenceParagraph} from '../../lib/api';
 import {openPdf,drawPage,type PdfDoc} from '../../lib/pdf';
 import NoteText from '../notes/NoteText.svelte';
 import {concepts} from '../../lib/concepts.svelte';
 import NoteCards from '../notes/NoteCards.svelte';
 import LostNotes from '../notes/LostNotes.svelte';
 import AddNote from '../notes/AddNote.svelte';
 import {placeNotes,marksFor,type NoteAnchor,type NoteSide} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';
 import {alignSentences,counterpart,type SentencePairs} from '../../lib/sentence-align';

 let {projectId,reader,columns,jump,cite=null,onpage,onpages,canRepair,repairLocked,onrepair}:{projectId:string;reader:ReferenceReader;columns:{original:boolean;translation:boolean};jump:{page:number;seq:number};cite?:{key:string;excerpt:string|null;side?:'original'|'translation';seq:number}|null;onpage:(n:number,sourceId:string)=>void;onpages:(n:number)=>void;canRepair:boolean;repairLocked:boolean;onrepair:(index:number,restore:boolean)=>void}=$props();
 let confirmPage=$state<number|null>(null);

 // 我的笔记 on this reference, found again by their words in the current paragraphs.
 const mine=$derived(placeNotes(
  notes.forSource(reader.sourceId).filter(n=>n.anchor.type==='reading'),
  reader.paragraphs.flatMap(para=>[{para:para.key,side:'original' as const,text:para.english},{para:para.key,side:'translation' as const,text:para.chinese||''}]),
  n=>n.anchor.type==='reading'?n.anchor.key:null));
 const anchor=(para:ReferenceParagraph,side?:NoteSide):NoteAnchor=>({type:'reading',sourceId:reader.sourceId,key:para.key,pageIndex:para.pageIndex??null,side:side||'original'});
 const anchorText=(para:ReferenceParagraph,side:NoteSide)=>JSON.stringify(anchor(para,side));

 let scroller:HTMLElement;
 let doc=$state<PdfDoc|null>(null),pdfError=$state('');

 // Paragraphs grouped by PDF page; those without a page go last.
 const groups=$derived.by(()=>{
  const byPage=new Map<number,ReferenceParagraph[]>(),loose:ReferenceParagraph[]=[];
  for(const p of reader.paragraphs){if(p.pageIndex===null||p.pageIndex===undefined)loose.push(p);else{const l=byPage.get(p.pageIndex)||[];l.push(p);byPage.set(p.pageIndex,l);}}
  const lastIndex=Math.max(-1,...byPage.keys());
  const count=Math.max(doc?.numPages||0,lastIndex+1);
  // A paragraph that runs on from an earlier page is shown there; this page says where it went.
  const carried=new Map<number,number>();
  for(const p of reader.paragraphs)if(p.pageIndex!==null&&p.pageIndex!==undefined&&p.endPageIndex!==undefined&&p.endPageIndex>p.pageIndex)for(let i=p.pageIndex+1;i<=p.endPageIndex;i++)if(!carried.has(i))carried.set(i,p.pageIndex);
  return {pages:Array.from({length:count},(_,i)=>({index:i,paragraphs:byPage.get(i)||[],carriedFrom:carried.get(i)})),loose};
 });
 $effect(()=>{onpages(groups.pages.length);});

 const shown=$derived([columns.original&&reader.pdf,columns.translation].filter(Boolean).length);
 const template=$derived(columns.original&&reader.pdf&&columns.translation?'minmax(320px,1fr) minmax(320px,1fr)':'1fr');

 // Draw each PDF page when it comes near the view.
 const drawn=new Map<number,{cancel:()=>void}>();
 let drawState=$state<Record<number,'ready'|'error'>>({});
 let cancelPdf:()=>void=()=>{};
 onMount(()=>{
  let alive=true;
  if(reader.pdf)openPdf(api.referenceFileUrl(projectId,reader.sourceId)).then(r=>{if(!alive){r.cancel();return;}doc=r.doc;cancelPdf=r.cancel;}).catch(e=>{pdfError='原始 PDF 无法打开：'+(e?.message||e);});
  return ()=>{alive=false;drawn.forEach(d=>d.cancel());cancelPdf();};
 });

 function draw(canvas:HTMLCanvasElement,index:number){
  const observer=new IntersectionObserver(entries=>{
   if(!entries.some(e=>e.isIntersecting)||!doc||drawn.has(index))return;
   const width=canvas.parentElement!.clientWidth;
   const job=drawPage(doc,index,canvas,width);drawn.set(index,job);
   job.done.then(()=>drawState[index]='ready').catch(()=>drawState[index]='error');
  },{root:scroller,rootMargin:'600px 0px'});
  observer.observe(canvas);
  return {destroy(){observer.disconnect();}};
 }

 // Scroll position right after our own jump to a chosen page. While the view is still there,
 // the chosen page stays shown (the last pages may not reach the top); any scrolling by the
 // reader, however soon after the jump, updates it.
 let jumpTop=-1;
 onMount(()=>{
  const visible=new Set<number>();
  const observer=new IntersectionObserver(entries=>{
   for(const e of entries){const n=Number((e.target as HTMLElement).dataset.page);if(e.isIntersecting)visible.add(n);else visible.delete(n);}
   if(!visible.size||Math.abs(scroller.scrollTop-jumpTop)<2)return;
   onpage(Math.min(...visible),reader.sourceId);
  },{root:scroller,rootMargin:'-40px 0px -60% 0px'});
  const watch=()=>scroller.querySelectorAll('section[data-page]').forEach(s=>observer.observe(s));
  watch();
  const mo=new MutationObserver(watch);mo.observe(scroller,{childList:true});
  return ()=>{observer.disconnect();mo.disconnect();};
 });

 // Go to a page chosen in the toolbar once — also when its section only appears later — but
 // never again when the data refreshes (PDF loaded, translation progress), so the reader's own
 // scrolling is kept.
 const sectionCount=$derived(groups.pages.length);
 let applied=-1;
 $effect(()=>{
  const {page,seq}=jump;sectionCount;
  if(seq===applied)return;
  const target=scroller?.querySelector<HTMLElement>(`section[data-page="${page}"]`);
  if(!target)return;
  applied=seq;
  const header=scroller.querySelector<HTMLElement>('.colhead')?.offsetHeight||0;
  scroller.scrollTo({top:page===1?0:target.offsetTop-header});
  jumpTop=scroller.scrollTop;
 });

 // ---- A Reading citation (card 025): bring its paragraph into view, flash it, mark the quoted words. ----
 // The quoted words are marked with the browser's CSS highlight, so the text and my notes' marks
 // are left as they are; where the words cannot be found again only the paragraph is marked.
 let flashKey=$state(''),citeApplied=-1;
 const paraEl=(key:string)=>scroller?.querySelector<HTMLElement>(`.para[data-key="${CSS.escape(key)}"]`)||null;
 function align(el:HTMLElement){
  const header=scroller.querySelector<HTMLElement>('.colhead')?.offsetHeight||0;
  const top=el.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop;
  scroller.scrollTo({top:Math.max(0,top-header-Math.max(24,scroller.clientHeight/4))});
  jumpTop=scroller.scrollTop;
 }
 function markExcerpt(el:HTMLElement,excerpt:string|null,side:'original'|'translation'='original'){
  const registry=(globalThis as {CSS?:{highlights?:Map<string,unknown>}}).CSS?.highlights,H=(globalThis as {Highlight?:new(...r:Range[])=>unknown}).Highlight;
  registry?.delete('cite-excerpt');
  const en=el.querySelector(side==='translation'?'.zh':'.en');if(!en||!excerpt||!registry||!H)return;
  // Text nodes and their places in the paragraph's words, spaces folded the same way on both sides.
  const nodes:{node:Text;from:number}[]=[];let flat='';const map:number[]=[];
  const walker=document.createTreeWalker(en,NodeFilter.SHOW_TEXT);
  for(let n=walker.nextNode() as Text|null;n;n=walker.nextNode() as Text|null){
   nodes.push({node:n,from:map.length});
   for(let i=0;i<n.data.length;i++){const c=/\s/.test(n.data[i])?' ':n.data[i];if(c===' '&&flat.endsWith(' '))continue;flat+=c;map.push(nodes.length-1,i);}
  }
  const want=excerpt.replace(/\s+/g,' ').trim();let at=flat.indexOf(want),len=want.length;
  if(at<0){const head=want.slice(0,80);at=head.length>=20?flat.indexOf(head):-1;len=head.length;}
  if(at<0)return;
  const point=(k:number)=>({node:nodes[map[k*2]].node,offset:map[k*2+1]});
  const a=point(at),z=point(at+len-1),range=document.createRange();
  range.setStart(a.node,a.offset);range.setEnd(z.node,z.offset+1);
  registry.set('cite-excerpt',new H(range));
 }
 $effect(()=>{
  const c=cite;sectionCount;columns.translation;
  if(!c){flashKey='';(globalThis as {CSS?:{highlights?:Map<string,unknown>}}).CSS?.highlights?.delete('cite-excerpt');return;}
  if(c.seq===citeApplied||!scroller)return;
  const el=paraEl(c.key);if(!el)return;
  citeApplied=c.seq;
  untrack(()=>{
   align(el);markExcerpt(el,c.excerpt,c.side);
   flashKey=c.key;setTimeout(()=>{if(flashKey===c.key)flashKey='';},2500);
   // Pages above may still be drawing and push the paragraph down: keep it in place until the reader scrolls.
   let moved=false;const stop=()=>moved=true;
   for(const t of ['wheel','pointerdown','keydown','touchstart'])scroller.addEventListener(t,stop,{once:true,passive:true});
   for(const ms of [250,800,1600])setTimeout(()=>{if(!moved&&cite?.seq===c.seq){const again=paraEl(c.key);if(again)align(again);}},ms);
  });
 });
 onMount(()=>()=>{(globalThis as {CSS?:{highlights?:Map<string,unknown>}}).CSS?.highlights?.delete('cite-excerpt');});

 // ---- Sentence pairs (card 037): click or select words in a paragraph's original or translation,
 // and the matching sentences on both sides are marked. Pairs are worked out in the browser from the
 // two texts (lib/sentence-align.ts); the marks are CSS highlights, so the reader's own selection,
 // my notes and the concept underlines are left as they are.
 const byKey=$derived(new Map(reader.paragraphs.map(p=>[p.key,p])));
 const pairCache=new Map<string,{en:string;zh:string;pairs:SentencePairs}>();
 function pairsOf(para:ReferenceParagraph){
  const hit=pairCache.get(para.key);
  if(hit&&hit.en===para.english&&hit.zh===para.chinese)return hit.pairs;
  const pairs=alignSentences(para.english,para.chinese);
  pairCache.set(para.key,{en:para.english,zh:para.chinese,pairs});
  return pairs;
 }
 const highlights=()=>(globalThis as {CSS?:{highlights?:Map<string,unknown>}}).CSS?.highlights;
 let pairShown='';
 function clearPairs(){highlights()?.delete('sentence-pair');pairShown='';}
 /** Characters of the element's text before (node, offset). */
 function textOffset(el:HTMLElement,node:Node,offset:number){
  const r=document.createRange();r.selectNodeContents(el);
  try{r.setEnd(node,offset);}catch{return 0;}
  return r.toString().length;
 }
 /** A DOM range over characters [from, to) of the element's text. */
 function textRange(el:HTMLElement,from:number,to:number){
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let at=0,range:Range|null=null;
  for(let n=walker.nextNode() as Text|null;n;n=walker.nextNode() as Text|null){
   const end=at+n.data.length;
   if(!range&&from<end||!range&&from===end&&from===to){range=document.createRange();range.setStart(n,from-at);}
   if(range&&to<=end){range.setEnd(n,to-at);return range;}
   at=end;
  }
  return null;
 }
 function linkSentences(){
  const sel=getSelection(),H=(globalThis as {Highlight?:new(...r:Range[])=>unknown}).Highlight,registry=highlights();
  if(!registry||!H)return;
  if(!sel?.rangeCount){clearPairs();return;}
  const range=sel.getRangeAt(0);
  if(!scroller.contains(range.commonAncestorContainer)){clearPairs();return;}
  const ranges:Range[]=[],shown:string[]=[];
  const sides=[...scroller.querySelectorAll<HTMLElement>('.para > .en, .para > .zh:not(.earlier)')].filter(el=>range.intersectsNode(el)).slice(0,40);
  for(const el of sides){
   const box=el.parentElement!,para=byKey.get(box.dataset.key||'');
   if(!para?.chinese)continue;
   const side=el.classList.contains('en')?'en':'zh',otherEl=box.querySelector<HTMLElement>(side==='en'?':scope > .zh':':scope > .en');
   const text=side==='en'?para.english:para.chinese;
   if(!otherEl||el.textContent!==text||otherEl.textContent!==(side==='en'?para.chinese:para.english))continue;
   const from=el.contains(range.startContainer)?textOffset(el,range.startContainer,range.startOffset):0;
   const to=el.contains(range.endContainer)?textOffset(el,range.endContainer,range.endOffset):text.length;
   const pairs=pairsOf(para),found=counterpart(pairs,side,from,to);
   if(!found.other.length)continue;
   const add=(target:HTMLElement,spans:{start:number;end:number}[],list:number[])=>{for(const i of list){const r=textRange(target,spans[i].start,spans[i].end);if(r)ranges.push(r);}};
   add(el,pairs[side],found.own);add(otherEl,pairs[side==='en'?'zh':'en'],found.other);
   shown.push(para.key+':'+side+':'+found.own.join(','));
  }
  const id=shown.join('|');
  // A second click on the same sentence takes the marks away.
  if(!ranges.length||range.collapsed&&id===pairShown){clearPairs();return;}
  registry.set('sentence-pair',new H(...ranges));pairShown=id;
 }
 function onPointerUp(e:PointerEvent){
  if(e.button!==0||(e.target as HTMLElement).closest?.('button,a,mark,.concept-term,input,textarea,[role="button"]'))return;
  // After the browser has placed the caret or finished the selection.
  setTimeout(linkSentences,0);
 }
 function onKeyUp(e:KeyboardEvent){
  if(e.key==='Escape'){clearPairs();return;}
  if(e.shiftKey&&e.key.startsWith('Arrow'))linkSentences();
 }
 onMount(()=>clearPairs);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="scroller" bind:this={scroller} onpointerup={onPointerUp} onkeyup={onKeyUp}>
 <div class="colhead" style:grid-template-columns={template}>
  {#if columns.original&&reader.pdf}<span class="source-label">原页</span>{/if}
  {#if columns.translation}<span class="source-label translation">双语译文</span>{/if}
 </div>
 {#if pdfError}<p class="warn">{pdfError}</p>{/if}
 {#if !reader.pdf&&columns.original}<p class="warn">这份参考文献没有可显示的原始 PDF，只显示文字。</p>{/if}
 {#if !shown}<p class="empty">请在上方至少勾选一栏。</p>{/if}
 {#if columns.translation&&mine.lost.length}<LostNotes items={mine.lost}/>{/if}
 {#if reader.terminology&&columns.translation&&(reader.terminology.terms.length||reader.terminology.status!=='complete'||!reader.terminology.current)}
  {@const g=reader.terminology}
  <!-- AI-compiled from this reference only; kept apart from the original and the translation. -->
  <details class="glossary">
   <summary><span class="ai">AI 整理</span>本文术语 {g.terms.length} 条{#if g.status!=='complete'} · 只完成了一部分{/if}{#if !g.current} · 原文解析已更新，下次翻译时重新整理{/if}</summary>
   {#if g.terms.length}
    <dl>
     {#each g.terms as t (t.english+'|'+(t.scope||''))}
      <div class="term">
       <dt lang="en">{t.english}</dt>
       <dd><span lang="zh-CN">{t.chinese}</span>{#if t.alternatives?.length}<span class="alt">（也译作 {t.alternatives.join('、')}）</span>{/if}
        {#if t.scope}<small>{t.scope}</small>{/if}
        {#if t.pages.length}<small class="pages">PDF 第 {t.pages.slice(0,6).join('、')}{t.pages.length>6?' 等':''} 页</small>{/if}
       </dd>
      </div>
     {/each}
    </dl>
   {:else}<p class="missing">没有整理出需要统一的术语。</p>{/if}
   <p class="note">翻译前从这篇文献本身整理，翻译时每段只带上段内出现的术语；不使用课件的本周术语表。</p>
  </details>
 {/if}

 {#each groups.pages as g (g.index)}
  {@const n=g.index+1}
  {@const printed=g.paragraphs.find(p=>p.printedPage)?.printedPage}
  <section data-page={n} aria-label={'PDF 第 '+n+' 页'}>
   <header class="pagehead">
    <span>PDF 第 {n} 页{#if printed} · 印刷页 {printed}{/if}</span>
    {#if canRepair}
     {@const origin=reader.pageOrigins?.[g.index]}
     {#if origin}<span>本页文字：{origin==='mineru'?'MinerU 补识别':'PDF 自带文字'}</span>{/if}
     {#if origin==='mineru'}
      <button class="btn btn-quiet" disabled={repairLocked} onclick={()=>onrepair(g.index,true)}>恢复原来的文字</button>
     {:else}
      <button class="btn btn-quiet" disabled={repairLocked} onclick={()=>{if(reader.reusableOcrPages?.includes(g.index))onrepair(g.index,false);else confirmPage=g.index;}}>补识别本页</button>
     {/if}
    {/if}
   </header>
   <div class="row" style:grid-template-columns={template}>
    {#if columns.original&&reader.pdf}
     <div class="col">
      <div class="pdfpage" class:ready={drawState[g.index]==='ready'}>
       {#if doc}<canvas use:draw={g.index} aria-label={'原页 PDF 第 '+n+' 页'}></canvas>{/if}
       {#if drawState[g.index]!=='ready'}<span class="placeholder">{drawState[g.index]==='error'?'这一页无法绘制。':'正在加载原页…'}</span>{/if}
      </div>
     </div>
    {/if}
    {#if columns.translation}
     <div class="col">
      {#if g.carriedFrom!==undefined}<p class="carry">本页开头的文字接在第 {g.carriedFrom+1} 页的段落里。</p>{/if}
      {#each g.paragraphs as para (para.key)}
       <div class="para {para.kind}" data-key={para.key} class:cited={cite?.key===para.key} class:flash={flashKey===para.key}>
        <p class="en" lang="en" data-note-anchor={anchorText(para,'original')}><NoteText text={para.english} marks={marksFor(mine.placed,para.key,'original')} terms={concepts.terms(para.english)}/></p>
        {#if para.chinese}<p class="zh" lang="zh-CN" data-note-anchor={anchorText(para,'translation')}><NoteText text={para.chinese} marks={marksFor(mine.placed,para.key,'translation')}/></p>
        {:else if para.status==='blocked'}<p class="blocked">模型过滤 · 待补译</p>
        {:else if para.earlierChinese}<p class="zh earlier" lang="zh-CN">{para.earlierChinese}</p><p class="missing">分段时的旧译文 · 待整段重新翻译</p>
        {:else}<p class="missing">尚未翻译</p>{/if}
        {#if para.endPageIndex!==undefined&&para.pageIndex!==null&&para.endPageIndex>para.pageIndex}<p class="carry">续至第 {para.endPageIndex+1} 页</p>{/if}
        <NoteCards items={mine.placed.filter(x=>x.para===para.key)}/>
        <AddNote anchor={anchor(para)}/>
       </div>
      {:else}
       {#if g.carriedFrom===undefined}<p class="missing">本页没有解析出正文。</p>{/if}
      {/each}
     </div>
    {/if}
   </div>
  </section>
 {/each}

 {#if groups.loose.length&&columns.translation}
  <section>
   <header class="pagehead">页码未提供</header>
   {#each groups.loose as para (para.key)}
    <div class="para" data-key={para.key} class:cited={cite?.key===para.key} class:flash={flashKey===para.key}><p class="en" lang="en" data-note-anchor={anchorText(para,'original')}><NoteText text={para.english} marks={marksFor(mine.placed,para.key,'original')} terms={concepts.terms(para.english)}/></p>{#if para.chinese}<p class="zh" lang="zh-CN" data-note-anchor={anchorText(para,'translation')}><NoteText text={para.chinese} marks={marksFor(mine.placed,para.key,'translation')}/></p>{:else}<p class="missing">尚未翻译</p>{/if}<NoteCards items={mine.placed.filter(x=>x.para===para.key)}/><AddNote anchor={anchor(para)}/></div>
   {/each}
  </section>
 {/if}
</div>

{#if confirmPage!==null}
 <Modal title={'补识别 PDF 第 '+(confirmPage+1)+' 页'} onclose={()=>confirmPage=null}>
  <p>将这一页（1 页）单独上传到 MinerU 识别，会使用 MinerU 额度。识别结果将替换本页文字，有变化的段落需要重新翻译。</p>
  {#snippet actions()}<button class="btn btn-primary" disabled={repairLocked} onclick={()=>{if(confirmPage!==null)onrepair(confirmPage,false);confirmPage=null;}}>确认补识别</button>{/snippet}
 </Modal>
{/if}

<style>
 .scroller{position:absolute;inset:0;overflow:auto;padding:0 var(--space-4) var(--space-6);}
 .colhead{position:sticky;top:0;z-index:2;display:grid;gap:var(--space-4);padding:var(--space-3) 0 var(--space-2);background:var(--bg-app);border-bottom:1px solid var(--line);}
 section{padding:var(--space-3) 0 var(--space-4);border-bottom:1px solid var(--line);}
 .pagehead{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2);margin-bottom:var(--space-2);font-size:var(--text-sm);font-weight:var(--weight-medium);color:var(--fg-muted);}
 .row{display:grid;gap:var(--space-4);align-items:start;}
 .col{min-width:0;}
 .pdfpage{position:sticky;top:44px;min-height:240px;background:var(--bg-raised);border:1px solid var(--line);border-radius:var(--radius-sm);overflow:hidden;display:grid;place-items:center;}
 .pdfpage.ready{min-height:0;}
 canvas{display:block;max-width:100%;}
 .placeholder{position:absolute;font-size:var(--text-xs);color:var(--fg-muted);}
 .para{position:relative;padding:0 0 var(--space-3) var(--space-3);border-left:2px solid var(--kind-translation);margin-bottom:var(--space-3);}
 .para.title,.para.heading{font-weight:var(--weight-bold);}
 /* The paragraph a Deep Dive citation points to: a stronger line that stays, and a short flash. */
 .para.cited{border-left:3px solid var(--accent);}
 .para.flash{background:var(--accent-soft);transition:background .6s;}
 .en{margin:0 0 var(--space-1);font-family:var(--font-reading);font-weight:var(--weight-reading);font-size:var(--text-reading);line-height:1.7;color:var(--fg);}
 .zh{margin:0;font-family:var(--font-reading);font-weight:var(--weight-reading);font-size:var(--text-reading);line-height:1.7;color:var(--fg-secondary);}
 .zh.earlier{color:var(--fg-muted);}
 .missing{margin:0;font-size:var(--text-sm);color:var(--fg-subtle);}
 .carry{margin:var(--space-1) 0 0;font-size:var(--text-sm);color:var(--fg-subtle);}
 .blocked{margin:0;font-size:var(--text-sm);color:var(--status-stopped-fg);}
 .warn{margin:var(--space-3) 0;font-size:var(--text-sm);color:var(--status-stopped-fg);}
 .empty{padding:var(--space-5) 0;color:var(--fg-muted);}
 .glossary{margin:var(--space-3) 0;padding:var(--space-2) var(--space-3);border:1px solid var(--line);border-left:2px solid var(--kind-analysis);border-radius:var(--radius-sm);background:var(--bg-raised);font-size:var(--text-sm);}
 .glossary summary{cursor:pointer;color:var(--fg-muted);}
 .ai{margin-right:var(--space-2);font-size:var(--text-xs);font-weight:var(--weight-medium);color:var(--kind-analysis);}
 .glossary dl{margin:var(--space-2) 0 0;max-height:320px;overflow:auto;display:grid;gap:var(--space-1);}
 .term{display:grid;grid-template-columns:minmax(120px,220px) 1fr;gap:var(--space-3);padding:var(--space-1) 0;border-bottom:1px solid var(--line);}
 .term dt{font-family:var(--font-reading);font-weight:var(--weight-reading);color:var(--ink-700);}
 .term dd{margin:0;display:flex;flex-wrap:wrap;gap:var(--space-1) var(--space-2);align-items:baseline;}
 .term small{color:var(--fg-muted);font-size:var(--text-xs);}
 .alt{color:var(--fg-muted);}
 .glossary .note{margin:var(--space-2) 0 0;color:var(--fg-subtle);font-size:var(--text-xs);}
</style>
