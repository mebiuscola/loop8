<script lang="ts">
 // "＋笔记" on a paragraph: a note on the whole paragraph (or, in a class, at its moment).
 import type {NoteAnchor} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';
 let {anchor}:{anchor:NoteAnchor}=$props();
</script>

<button type="button" class="add-note" aria-label="给这段加笔记" title="给这段加笔记（也可以选中文字划线或批注）" onclick={()=>notes.request({anchor})}>＋笔记</button>

<style>
 .add-note{position:absolute;top:0;right:0;height:22px;padding:0 var(--space-2);border:1px solid var(--note-card-line);border-radius:999px;background:var(--note-card-bg);color:var(--kind-mine);font-size:var(--text-xs);opacity:0;transition:opacity .15s;cursor:pointer;}
 :global(:hover)>.add-note,.add-note:focus-visible{opacity:1;}
</style>
