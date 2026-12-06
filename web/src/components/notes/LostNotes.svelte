<script lang="ts">
 // My notes whose words are no longer in the current text (re-parsed, re-translated). They are
 // kept with the words they marked; the user decides whether to delete them.
 import type {Note} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';
 let {items}:{items:Note[]}=$props();
</script>

{#if items.length}
 <details class="lost">
  <summary>{items.length} 条我的笔记找不到原处（原文已变化）</summary>
  {#each items as n (n.id)}
   <div class="item">
    {#if 'quote' in n.anchor&&n.anchor.quote}<blockquote>{n.anchor.quote}</blockquote>{/if}
    {#if n.text}<p>{n.text}</p>{/if}
    <button type="button" class="btn btn-quiet" onclick={()=>notes.request({anchor:n.anchor,note:n})}>查看或删除</button>
   </div>
  {/each}
 </details>
{/if}

<style>
 .lost{margin:var(--space-2) 0;padding:var(--space-2) var(--space-3);border:1px dashed var(--note-card-line);border-radius:var(--radius-sm);background:var(--note-card-bg);font-size:var(--text-sm);}
 summary{cursor:pointer;color:var(--kind-mine);}
 .item{padding:var(--space-2) 0;border-top:1px solid var(--note-card-line);}
 .item:first-of-type{margin-top:var(--space-2);}
 blockquote{margin:0;padding-left:var(--space-2);border-left:2px solid var(--line-strong);color:var(--fg-muted);}
 p{margin:var(--space-1) 0;white-space:pre-wrap;}
</style>
