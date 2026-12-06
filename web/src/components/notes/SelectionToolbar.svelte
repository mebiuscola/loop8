<script lang="ts">
 // Selecting words in an original, a translation or a transcript offers "划线" and "批注" next to them.
 import {onMount} from 'svelte';
 import {notes,selectionMark} from '../../lib/notes.svelte';
 import {ApiError} from '../../lib/api';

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
 const place=$derived.by(()=>{
  if(!mark)return '';
  const r=mark.rect,top=r.top>56?r.top-40:r.bottom+8,left=Math.min(innerWidth-170,Math.max(8,r.left+r.width/2-80));
  return `top:${top}px;left:${left}px`;
 });
</script>

<svelte:document onmouseup={update} onkeyup={e=>{if(e.shiftKey||e.key.startsWith('Arrow'))update();}}/>

{#if mark}
 <!-- mousedown is cancelled so the selection stays while a button is pressed. -->
 <div class="toolbar" style={place} role="toolbar" aria-label="我的笔记" tabindex="-1" onmousedown={e=>e.preventDefault()}>
  <button type="button" disabled={busy} onclick={highlight}>划线</button>
  <button type="button" disabled={busy} onclick={annotate}>批注</button>
  {#if error}<span class="error" role="alert">{error}</span>{/if}
 </div>
{/if}

<style>
 .toolbar{position:fixed;z-index:30;display:flex;align-items:center;gap:2px;padding:3px;border:1px solid var(--note-card-line);border-radius:var(--radius-md);background:var(--bg-raised);box-shadow:var(--shadow-panel);}
 button{height:28px;padding:0 var(--space-3);border:0;border-radius:var(--radius-sm);background:transparent;color:var(--kind-mine);font-size:var(--text-sm);font-weight:var(--weight-medium);cursor:pointer;}
 button:hover:not(:disabled){background:var(--note-card-bg);}
 .error{max-width:260px;padding:0 var(--space-2);color:var(--status-failed-fg);font-size:var(--text-xs);}
</style>
