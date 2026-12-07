<script lang="ts">
 // Selecting words in an original, a translation or a transcript offers "划线" and "批注" next to them;
 // on an original also "加入概念索引" and "归到条目…" (docs/tasks/016-concept-index-ui.md).
 import {onMount} from 'svelte';
 import {notes,selectionMark} from '../../lib/notes.svelte';
 import {ApiError} from '../../lib/api';
 import {concepts,conceptAnchor} from '../../lib/concepts.svelte';

 let mark=$state<ReturnType<typeof selectionMark>>(null),busy=$state(false),error=$state('');
 // After the button is let go, the selection is final.
 function update(){setTimeout(()=>{if(!busy){mark=notes.projectId?selectionMark():null;error='';}},0);}
 onMount(()=>{
  const hide=()=>{if(!busy)mark=null;};
  const collapsed=()=>{if(getSelection()?.isCollapsed)hide();};
  document.addEventListener('selectionchange',collapsed);
  document.addEventListener('scroll',hide,true);
  return ()=>{document.removeEventListener('selectionchange',collapsed);document.removeEventListener('scroll',hide,true);};
 });
 async function highlight(){
  if(!mark||busy)return;busy=true;error='';
  try{await notes.create(mark.anchor);getSelection()?.removeAllRanges();mark=null;}
  catch(e){error=e instanceof ApiError?e.message:String(e);}
  finally{busy=false;}
 }
 function annotate(){if(!mark)return;notes.request({anchor:mark.anchor});getSelection()?.removeAllRanges();mark=null;}
 const original=$derived(mark?conceptAnchor(mark.anchor):null);
 function concept(kind:'create'|'file'){
  if(!mark||!original||!notes.projectId)return;
  concepts.dialog={kind,projectId:notes.projectId,quote:original.quote,anchor:original};
  void concepts.load();getSelection()?.removeAllRanges();mark=null;
 }
 const place=$derived.by(()=>{
  if(!mark)return '';
  const r=mark.rect,top=r.top>56?r.top-40:r.bottom+8,width=original?340:160,left=Math.min(innerWidth-width-10,Math.max(8,r.left+r.width/2-width/2));
  return `top:${top}px;left:${left}px`;
 });
</script>

<svelte:document onmouseup={update} onkeyup={e=>{if(e.shiftKey||e.key.startsWith('Arrow'))update();}}/>

{#if mark}
 <!-- mousedown is cancelled so the selection stays while a button is pressed. -->
 <div class="toolbar" style={place} role="toolbar" aria-label="我的笔记" tabindex="-1" onmousedown={e=>e.preventDefault()}>
  <button type="button" disabled={busy} onclick={highlight}>划线</button>
  <button type="button" disabled={busy} onclick={annotate}>批注</button>
  {#if original}
   <span class="sep" aria-hidden="true"></span>
   <button type="button" class="concept" disabled={busy} onclick={()=>concept('create')}>加入概念索引</button>
   <button type="button" class="concept" disabled={busy} onclick={()=>concept('file')}>归到条目…</button>
  {/if}
  {#if error}<span class="error" role="alert">{error}</span>{/if}
 </div>
{/if}

<style>
 .toolbar{position:fixed;z-index:30;display:flex;align-items:center;gap:2px;padding:3px;border:1px solid var(--note-card-line);border-radius:var(--radius-md);background:var(--bg-raised);box-shadow:var(--shadow-panel);}
 button{height:28px;padding:0 var(--space-3);border:0;border-radius:var(--radius-sm);background:transparent;color:var(--kind-mine);font-size:var(--text-sm);font-weight:var(--weight-medium);cursor:pointer;}
 button:hover:not(:disabled){background:var(--note-card-bg);}
 .sep{width:1px;align-self:stretch;margin:2px var(--space-1);background:var(--line);}
 button.concept{color:var(--concept-strong);}
 button.concept:hover:not(:disabled){background:var(--concept-soft);}
 .error{max-width:260px;padding:0 var(--space-2);color:var(--status-failed-fg);font-size:var(--text-xs);}
</style>
