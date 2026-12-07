<script lang="ts">
 // A paragraph's words with my highlights in them, and (originals only) the concept-index entries
 // underlined. Only inline content: the parent element keeps its own tag and offers the place for
 // new notes (data-note-anchor).
 import {segments,type Placed} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';
 import {concepts} from '../../lib/concepts.svelte';
 import type {TermRange} from '../../lib/concepts';
 let {text,marks=[],terms=[]}:{text:string;marks?:Placed[];terms?:TermRange[]}=$props();
 /** Highlights first; plain words are split again where an entry occurs (an entry inside a highlight is not underlined). */
 const parts=$derived.by(()=>{
  const out:{text:string;mark?:Placed;term?:TermRange}[]=[];let at=0;
  for(const part of segments(text,marks)){
   const from=at,to=at+part.text.length;at=to;
   if(part.mark||!terms.length){out.push(part);continue;}
   let i=from;
   for(const t of terms){if(t.start<from||t.end>to)continue;if(t.start>i)out.push({text:text.slice(i,t.start)});out.push({text:text.slice(t.start,t.end),term:t});i=t.end;}
   if(i<to)out.push({text:text.slice(i,to)});
  }
  return out;
 });
 const open=(p:Placed)=>{notes.request({anchor:p.note.anchor,note:p.note});};
 function card(event:Event,t:TermRange){
  const r=(event.currentTarget as HTMLElement).getBoundingClientRect();
  concepts.card={entryId:t.entry.id,rect:{top:r.top,bottom:r.bottom,left:r.left,width:r.width}};
 }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->{#each parts as part, i (i)}{#if part.mark}{@const m=part.mark}<mark class="note-mark {m.note.color}" class:annotated={!!m.note.text} data-note-id={m.note.id} role="button" tabindex="0" title={m.note.text?'我的批注：'+m.note.text:'我的划线 · 点击可加批注或删除'} onclick={()=>open(m)} onkeydown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(m);}}}>{part.text}</mark>{:else if part.term}{@const t=part.term}<span class="concept-term" role="button" tabindex="0" title={'概念索引：'+t.entry.name} onclick={e=>card(e,t)} onkeydown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();card(e,t);}}}>{part.text}</span>{:else}{part.text}{/if}{/each}

<style>
 .note-mark{color:inherit;border-radius:2px;cursor:pointer;padding:0 1px;}
 .note-mark.yellow{background:var(--note-yellow);}
 .note-mark.green{background:var(--note-green);}
 .note-mark.blue{background:var(--note-blue);}
 .note-mark.pink{background:var(--note-pink);}
 /* A highlight with words of mine has a line under it. */
 .note-mark.annotated{box-shadow:inset 0 -2px 0 var(--kind-mine);}
 .note-mark:focus-visible{outline:2px solid var(--kind-mine);outline-offset:1px;}
 /* An entry of the concept index: a faint dotted line, so the original stays easy to read. */
 .concept-term{text-decoration:underline solid var(--concept-line);text-decoration-thickness:2px;text-underline-offset:3px;cursor:pointer;}
 .concept-term:hover{background:var(--concept-soft);}
 .concept-term:hover{text-decoration-color:var(--concept-strong);background:var(--concept-soft);}
 .concept-term:focus-visible{outline:2px solid var(--concept-strong);outline-offset:1px;}
</style>
