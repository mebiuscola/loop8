<script lang="ts">
 // A Reading citation in AI text (card 025). A click opens the cited paragraph in the bilingual
 // reading page of this app; resting on it (or keyboard focus) shows a small card with the quoted
 // words and the paragraph's translation, unless the hover card is turned off (citations.preview).
 import {onDestroy} from 'svelte';
 import type {CitationLocation} from '../lib/api';
 import {citations,citationRef,citationHref} from '../lib/citations.svelte';
 import {router} from '../lib/router.svelte';

 let {courseId,href,text}:{courseId:string;href:string;text:string}=$props();
 const ref=$derived(citationRef(href));
 const target=$derived(ref?citationHref(courseId,ref):href);

 let link=$state<HTMLAnchorElement>();
 let card=$state<HTMLElement>();
 let open=$state(false),where=$state<CitationLocation|null>(null),failed=$state(''),note=$state('');
 let place=$state({top:0,left:0,above:false});
 let openTimer:ReturnType<typeof setTimeout>|undefined,closeTimer:ReturnType<typeof setTimeout>|undefined,noteTimer:ReturnType<typeof setTimeout>|undefined;
 const id='cite-card-'+Math.random().toString(36).slice(2,9);
 const page=(w:CitationLocation)=>w.pageIndex===null?'页码未提供':'PDF 第 '+(w.pageIndex+1)+' 页'+(w.printedPage?' · 印刷页 '+w.printedPage:'');
 const canOpen=(w:CitationLocation|null)=>!w||!['removed','invalid'].includes(w.status);

 function position(){
  if(!link)return;
  const r=link.getBoundingClientRect(),width=Math.min(380,innerWidth-16),above=r.bottom+260>innerHeight&&r.top>260;
  place={top:above?innerHeight-r.top+6:r.bottom+6,left:Math.max(8,Math.min(r.left,innerWidth-width-8)),above};
 }
 function enter(){
  clearTimeout(closeTimer);
  if(!citations.preview||!ref||open)return;
  clearTimeout(openTimer);
  openTimer=setTimeout(()=>{
   position();open=true;failed='';
   citations.locate(courseId,ref).then(w=>where=w,e=>failed=e?.message||String(e));
  },350);
 }
 function leave(event?:FocusEvent|MouseEvent){
  const next=(event as FocusEvent)?.relatedTarget as Node|null;
  if(next&&(card?.contains(next)||link?.contains(next)))return;
  clearTimeout(openTimer);clearTimeout(closeTimer);
  closeTimer=setTimeout(()=>open=false,event?.type==='blur'?0:200);
 }
 $effect(()=>{if(!citations.preview){clearTimeout(openTimer);open=false;}});
 // The card follows the link when any area scrolls (the Deep Dive scrolls inside its own box).
 $effect(()=>{
  if(!open)return;
  const move=(e:Event)=>{if(!card?.contains(e.target as Node))position();};
  document.addEventListener('scroll',move,true);addEventListener('resize',move);
  return ()=>{document.removeEventListener('scroll',move,true);removeEventListener('resize',move);};
 });

 async function follow(event:MouseEvent){
  if(!ref)return;
  // Ctrl/⌘/Shift/middle click keep their usual meaning on the in-app address.
  if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  const known=where||await citations.peek(courseId,ref);
  if(known&&!canOpen(known)){
   note=known.message;clearTimeout(noteTimer);noteTimer=setTimeout(()=>note='',8000);
   return;
  }
  // Only a click in the Deep Dive document itself records where to scroll back to (not one in the Ask panel).
  const doc=link?.closest<HTMLElement>('[data-dive-body]');
  citations.remember({hash:location.hash,label:location.hash.includes('/deepdive')?'Deep Dive':'上一处',sourceId:known&&canOpen(known)?known.sourceId:null,scroll:doc?doc.scrollTop:-1});
  open=false;
  router.go(target);
 }
 // The card is placed on the page body: a work area with container queries would otherwise be what
 // its fixed position is measured from.
 function portal(node:HTMLElement){document.body.appendChild(node);return {destroy(){node.remove();}};}
 onDestroy(()=>{clearTimeout(openTimer);clearTimeout(closeTimer);clearTimeout(noteTimer);});
</script>

<!-- Capture: an open card takes Escape before the side panel around it would close. -->
<svelte:window onkeydowncapture={e=>{if(e.key==='Escape'&&open){open=false;e.preventDefault();}}}/>

<a bind:this={link} class="reading-cite" href={target} aria-describedby={open?id:undefined}
 onclick={follow} onmouseenter={enter} onmouseleave={leave} onfocus={enter} onblur={leave}>{text}</a>{#if note}<span class="cite-note" role="status">（{note}）</span>{/if}

{#if open}
 <span bind:this={card} use:portal {id} class="cite-card" role="tooltip" style:top={place.above?null:place.top+'px'} style:bottom={place.above?place.top+'px':null} style:left={place.left+'px'}
  onmouseenter={()=>clearTimeout(closeTimer)} onmouseleave={leave}>
  {#if failed}<span class="msg">无法读取这条引用：{failed}</span>
  {:else if !where}<span class="msg">正在查找原文…</span>
  {:else}
   <span class="where">{where.evidenceKind&&where.evidenceKind!=='original'?'Reading 图像描述（AI，非作者原文）':'Reading 原文'}{where.source?' · '+where.source:''}{where.status!=='removed'&&where.status!=='invalid'&&where.status!=='stale'?' · '+page(where):''}</span>
   {#if where.excerpt}<span class="en" lang="en">{where.excerpt}</span>{/if}
   {#if where.paragraph}
    <span class="label">所在段落译文</span>
    {#if where.paragraph.chinese}<span class="zh" lang="zh-CN">{where.paragraph.chinese}</span>
    {:else if where.paragraph.status==='blocked'}<span class="missing">模型过滤 · 待补译</span>
    {:else if where.paragraph.earlierChinese}<span class="zh earlier" lang="zh-CN">{where.paragraph.earlierChinese}</span><span class="missing">分段时的旧译文 · 待整段重新翻译</span>
    {:else}<span class="missing">尚未翻译</span>{/if}
   {/if}
   {#if where.message}<span class="msg">{where.message}</span>{/if}
   {#if canOpen(where)}<a class="go" href={target} onclick={follow}>到阅读页查看 →</a>{/if}
  {/if}
 </span>
{/if}

<style>
 .cite-note{font-size:var(--text-xs);color:var(--status-stopped-fg);}
 .cite-card{display:block;position:fixed;white-space:normal;font-family:var(--font-ui);text-align:left;text-indent:0;font-weight:var(--weight-regular);z-index:50;width:min(380px,calc(100vw - 16px));max-height:min(360px,60vh);overflow:auto;padding:var(--space-3);background:var(--bg-raised);border:1px solid var(--line);border-left:2px solid var(--kind-translation);border-radius:var(--radius-md);box-shadow:var(--shadow-panel);font-size:var(--text-sm);line-height:1.55;color:var(--fg);}
 .where{display:block;margin:0 0 var(--space-2);font-size:var(--text-xs);color:var(--kind-original);font-weight:var(--weight-medium);}
 .en{display:block;margin:0 0 var(--space-2);padding:0;border:0;font-family:var(--font-reading);font-weight:var(--weight-reading);color:var(--ink-700);}
 .label{display:block;margin:var(--space-2) 0 var(--space-1);font-size:var(--text-xs);color:var(--kind-translation);font-weight:var(--weight-medium);}
 .zh{margin:0;display:-webkit-box;-webkit-line-clamp:6;line-clamp:6;-webkit-box-orient:vertical;overflow:hidden;}
 .missing{display:block;margin:0;color:var(--fg-subtle);}
 .zh.earlier{color:var(--fg-muted);}
 .msg{display:block;margin:var(--space-2) 0 0;color:var(--fg-muted);font-size:var(--text-xs);}
 .go{display:inline-block;margin-top:var(--space-2);font-size:var(--text-xs);}
</style>
