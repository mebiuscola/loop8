<script lang="ts">
 // My notes written on one paragraph, shown under it with their own label and colour, apart
 // from the original, the translation and AI analysis. Bare highlights show only as marks.
 import Icon from '../Icon.svelte';
 import {clock,type Placed} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';
 let {items,onplay}:{items:Placed[];onplay?:(ms:number)=>void}=$props();
 const cards=$derived(items.filter(p=>p.note.text||p.start<0));
 const short=(s:string)=>s.length>90?s.slice(0,90)+'…':s;
</script>

{#each cards as p (p.note.id)}
 {@const a=p.note.anchor}
 <div class="note-card {p.note.color}">
  <div class="head">
   <span class="mine">我的笔记</span>
   {#if a.type==='session'}
    {#if onplay}<button type="button" class="time" onclick={()=>onplay(a.atMs)} title="从这里播放"><Icon name="play" size={12}/>{clock(a.atMs)}</button>{:else}<span class="time">{clock(a.atMs)}</span>{/if}
   {/if}
   {#if p.status==='moved'}<span class="moved" title="原文重新解析、翻译或讲稿重新生成后，按笔记划下的原话找到了这里">原文有变化，已移到这里</span>{/if}
   <button type="button" class="edit" onclick={()=>notes.request({anchor:a,note:p.note})}>编辑</button>
  </div>
  {#if 'quote' in a&&a.quote&&p.start<0}<blockquote>{short(a.quote)}</blockquote>{/if}
  {#if p.note.text}<p class="text">{p.note.text}</p>{:else}<p class="bare">（只有划线）</p>{/if}
 </div>
{/each}

<style>
 .note-card{margin:var(--space-2) 0 0;padding:var(--space-2) var(--space-3);border:1px solid var(--note-card-line);border-left:3px solid var(--kind-mine);border-radius:var(--radius-sm);background:var(--note-card-bg);font-size:var(--text-sm);}
 .head{display:flex;align-items:center;gap:var(--space-2);flex-wrap:wrap;font-size:var(--text-xs);}
 .mine{font-weight:var(--weight-medium);color:var(--kind-mine);}
 .time{border:0;background:transparent;padding:0;color:var(--kind-mine);font-variant-numeric:tabular-nums;font-size:var(--text-xs);}
 button.time{cursor:pointer;display:inline-flex;align-items:center;gap:4px;}
 button.time:hover{text-decoration:underline;}
 .moved{color:var(--status-stopped-fg);}
 .edit{margin-left:auto;border:0;background:transparent;padding:0;color:var(--fg-muted);font-size:var(--text-xs);cursor:pointer;}
 .edit:hover{color:var(--fg);text-decoration:underline;}
 blockquote{margin:var(--space-1) 0 0;padding-left:var(--space-2);border-left:2px solid var(--line-strong);color:var(--fg-muted);}
 .text{margin:var(--space-1) 0 0;white-space:pre-wrap;overflow-wrap:anywhere;}
 .bare{margin:var(--space-1) 0 0;color:var(--fg-subtle);}
</style>
