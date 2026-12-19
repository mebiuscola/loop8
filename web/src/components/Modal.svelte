<script lang="ts">
 // A modal dialog. It opens when mounted; Escape or the close button calls onclose (unless busy).
 // The close button says “取消” where the dialog asks for a decision, “关闭” where it only shows something.
 import {onMount,type Snippet} from 'svelte';
 import {layers} from '../lib/layers.svelte';
 let {title,onclose,busy=false,wide=false,closeLabel='取消',children,actions}:{title:string;onclose:()=>void;busy?:boolean;wide?:boolean;closeLabel?:string;children:Snippet;actions?:Snippet}=$props();
 let dialog=$state<HTMLDialogElement>();
 onMount(()=>{layers.closeMenus();dialog?.showModal();return ()=>dialog?.close();});
</script>

<dialog bind:this={dialog} class:wide oncancel={e=>{e.preventDefault();if(!busy)onclose();}} onkeydown={e=>{if(e.key==='Escape'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();e.stopPropagation();if(!busy)onclose();}}} aria-label={title}>
 <h2>{title}</h2>
 <div class="content">{@render children()}</div>
 <div class="actions">
  <button class="btn btn-quiet" type="button" onclick={onclose} disabled={busy}>{closeLabel}</button>
  {#if actions}{@render actions()}{/if}
 </div>
</dialog>

<style>
 dialog{width:min(460px,calc(100vw - 32px));max-height:calc(100vh - 64px);padding:var(--space-5) var(--space-5) var(--space-4);border:1px solid var(--line);border-radius:var(--radius-lg);background:var(--bg-raised);color:var(--fg);box-shadow:var(--shadow-panel);display:flex;flex-direction:column;gap:var(--space-3);}
 dialog:not([open]){display:none;}
 dialog.wide{width:min(820px,calc(100vw - 32px));}
 dialog::backdrop{background:var(--backdrop);}
 h2{font-size:var(--text-lg);margin:0;font-weight:var(--weight-heavy);font-family:var(--font-display);}
 .content{overflow:auto;min-height:0;font-size:var(--text-sm);line-height:1.7;}
 .actions{display:flex;justify-content:flex-end;gap:var(--space-2);margin:var(--space-2) calc(-1 * var(--space-5)) 0;padding:var(--space-4) var(--space-5) 0;border-top:1px solid var(--line);}
</style>
