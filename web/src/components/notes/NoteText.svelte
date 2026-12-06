<script lang="ts">
 // A paragraph's words with my highlights in them. Only inline content: the parent element keeps
 // its own tag and offers the place for new notes (data-note-anchor).
 import {segments,type Placed} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';
 let {text,marks=[]}:{text:string;marks?:Placed[]}=$props();
 const parts=$derived(segments(text,marks));
 const open=(p:Placed)=>{notes.request({anchor:p.note.anchor,note:p.note});};
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->{#each parts as part, i (i)}{#if part.mark}{@const m=part.mark}<mark class="note-mark {m.note.color}" class:annotated={!!m.note.text} data-note-id={m.note.id} role="button" tabindex="0" title={m.note.text?'我的批注：'+m.note.text:'我的划线 · 点击可加批注或删除'} onclick={()=>open(m)} onkeydown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(m);}}}>{part.text}</mark>{:else}{part.text}{/if}{/each}

<style>
 .note-mark{color:inherit;border-radius:2px;cursor:pointer;padding:0 1px;}
 .note-mark.yellow{background:var(--note-yellow);}
 .note-mark.green{background:var(--note-green);}
 .note-mark.blue{background:var(--note-blue);}
 .note-mark.pink{background:var(--note-pink);}
 /* A highlight with words of mine has a line under it. */
 .note-mark.annotated{box-shadow:inset 0 -2px 0 var(--kind-mine);}
 .note-mark:focus-visible{outline:2px solid var(--kind-mine);outline-offset:1px;}
</style>
