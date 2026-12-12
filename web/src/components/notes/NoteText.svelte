<script lang="ts">
 // A paragraph's words with my highlights in them, references named in it linked (class transcripts,
 // card 031), and (originals only) the concept-index entries underlined. Only inline content: the
 // parent element keeps its own tag and offers the place for new notes (data-note-anchor).
 import {segments,type Placed} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';
 import {concepts} from '../../lib/concepts.svelte';
 import type {TermRange} from '../../lib/concepts';
 import type {TextLink} from '../../lib/mentions.svelte';
 let {text,marks=[],terms=[],links=[]}:{text:string;marks?:Placed[];terms?:TermRange[];links?:TextLink[]}=$props();
 /** Highlights first; plain words are split again where a link lies, the rest where an entry occurs
  *  (an entry inside a highlight or a link is not underlined; a link across a highlight is left out). */
 const parts=$derived.by(()=>{
  const out:{text:string;mark?:Placed;term?:TermRange;link?:TextLink}[]=[];let at=0;
  const plain=(from:number,to:number)=>{
   let i=from;
   for(const t of terms){if(t.start<i||t.end>to)continue;if(t.start>i)out.push({text:text.slice(i,t.start)});out.push({text:text.slice(t.start,t.end),term:t});i=t.end;}
   if(i<to)out.push({text:text.slice(i,to)});
  };
  for(const part of segments(text,marks)){
   const from=at,to=at+part.text.length;at=to;
   if(part.mark||!terms.length&&!links.length){out.push(part);continue;}
   let i=from;
   for(const l of links){if(l.start<i||l.end>to)continue;plain(i,l.start);out.push({text:text.slice(l.start,l.end),link:l});i=l.end;}
   plain(i,to);
  }
  return out.filter(p=>p.text);
 });
 const open=(p:Placed)=>{notes.request({anchor:p.note.anchor,note:p.note});};
 function card(event:Event,t:TermRange){
  const r=(event.currentTarget as HTMLElement).getBoundingClientRect();
  concepts.card={entryId:t.entry.id,rect:{top:r.top,bottom:r.bottom,left:r.left,width:r.width}};
 }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->{#each parts as part, i (i)}{#if part.mark}{@const m=part.mark}<mark class="note-mark {m.note.color}" class:annotated={!!m.note.text} data-note-id={m.note.id} role="button" tabindex="0" title={m.note.text?'我的批注：'+m.note.text:'我的划线 · 点击可加批注或删除'} onclick={()=>open(m)} onkeydown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(m);}}}>{part.text}</mark>{:else if part.link}{@const l=part.link}<a class="reading-mention" href={l.href} title={l.title} onclick={l.go}>{part.text}</a>{:else if part.term}{@const t=part.term}<span class="concept-term" role="button" tabindex="0" title={'概念索引：'+t.entry.name} onclick={e=>card(e,t)} onkeydown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();card(e,t);}}}>{part.text}</span>{:else}{part.text}{/if}{/each}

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
 /* A reference named in a class transcript: a faint dashed line, quieter than a link. */
 .reading-mention{color:inherit;text-decoration:underline dashed var(--kind-translation);text-decoration-thickness:1px;text-underline-offset:3px;}
 .reading-mention:hover{color:var(--accent-strong);text-decoration-style:solid;}
 .concept-term:focus-visible{outline:2px solid var(--concept-strong);outline-offset:1px;}
</style>
