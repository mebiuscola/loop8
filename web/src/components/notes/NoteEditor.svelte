<script lang="ts">
 // Writing or changing one of my notes. Deleting asks once more (AGENTS.md rule 7).
 import {untrack} from 'svelte';
 import Modal from '../Modal.svelte';
 import {ApiError,type Project} from '../../lib/api';
 import {NOTE_COLORS,noteWhere,type NoteColor} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';

 let {project}:{project:Project}=$props();
 const editing=$derived(notes.editing);
 let text=$state(''),color=$state<NoteColor>('yellow'),busy=$state(false),error=$state(''),confirmDelete=$state(false);
 $effect(()=>{const e=notes.editing;untrack(()=>{text=e?.note?.text||'';color=e?.note?.color||'yellow';busy=false;error='';confirmDelete=false;});});
 const quote=$derived(editing&&'quote' in editing.anchor?editing.anchor.quote||'':'');
 const title=$derived(!editing?.note?'写笔记':editing.note.kind==='highlight'?'我的划线':'编辑笔记');
 const close=()=>{if(!busy)notes.editing=null;};
 async function save(){
  const e=notes.editing;if(!e||busy)return;
  busy=true;error='';
  try{
   if(e.note)await notes.edit(e.note.id,{text:text.trim(),color});
   else await notes.create(e.anchor,text.trim(),color);
   notes.editing=null;
  }catch(err){error=err instanceof ApiError?err.message:String(err);}
  finally{busy=false;}
 }
 async function remove(){
  const e=notes.editing;if(!e?.note||busy)return;
  busy=true;error='';
  try{await notes.remove(e.note.id);notes.editing=null;}
  catch(err){error=err instanceof ApiError?err.message:String(err);}
  finally{busy=false;}
 }
 const canSave=$derived(!!text.trim()||!!quote);
</script>

{#if editing}
 <Modal {title} onclose={close} {busy}>
  <p class="where"><span class="mine">我的笔记</span> · {noteWhere(project,editing.anchor)}</p>
  {#if quote}<blockquote>{quote}</blockquote>{/if}
  <label class="field">笔记内容
   <!-- svelte-ignore a11y_autofocus -->
   <textarea bind:value={text} rows="5" maxlength="5000" autofocus placeholder={quote?'写下你对这段话的想法（不写就只保留划线）':'写下你的想法'}></textarea>
  </label>
  <div class="colors" role="radiogroup" aria-label="颜色">
   {#each NOTE_COLORS as c (c.id)}
    <button type="button" role="radio" aria-checked={color===c.id} class="swatch {c.id}" class:on={color===c.id} onclick={()=>color=c.id} title={c.label}>{c.label}</button>
   {/each}
  </div>
  <p class="hint">笔记只属于你：AI 不会改动它；提问和 Deep Dive 用到时会标"（我的笔记）"。</p>
  {#if confirmDelete}<p class="warn" role="alert">删除后不能恢复。确定删除这条{editing.note?.kind==='highlight'?'划线':'笔记'}吗？</p>{/if}
  {#if error}<p class="warn" role="alert">{error}</p>{/if}
  {#snippet actions()}
   {#if editing.note}
    {#if confirmDelete}<button class="btn danger" type="button" disabled={busy} onclick={remove}>确认删除</button>
    {:else}<button class="btn" type="button" disabled={busy} onclick={()=>confirmDelete=true}>删除</button>{/if}
   {/if}
   <button class="btn btn-primary" type="button" disabled={busy||!canSave} onclick={save}>保存笔记</button>
  {/snippet}
 </Modal>
{/if}

<style>
 .where{margin:0 0 var(--space-2);color:var(--fg-muted);font-size:var(--text-xs);}
 .mine{color:var(--kind-mine);font-weight:var(--weight-medium);}
 blockquote{margin:0 0 var(--space-3);padding:var(--space-1) var(--space-2);border-left:2px solid var(--kind-mine);background:var(--note-card-bg);white-space:pre-wrap;max-height:120px;overflow:auto;}
 .field{display:flex;flex-direction:column;gap:var(--space-1);color:var(--fg-muted);font-size:var(--text-xs);}
 textarea{resize:vertical;min-height:96px;padding:var(--space-2);border-radius:var(--radius-sm);border:1px solid var(--line-strong);background:var(--bg-raised);color:var(--fg);font-size:var(--text-sm);}
 .colors{display:flex;gap:var(--space-2);margin-top:var(--space-2);}
 .swatch{width:32px;height:24px;border:1px solid var(--line-strong);border-radius:var(--radius-sm);font-size:var(--text-xs);color:var(--fg-muted);cursor:pointer;}
 .swatch.yellow{background:var(--note-yellow);}
 .swatch.green{background:var(--note-green);}
 .swatch.blue{background:var(--note-blue);}
 .swatch.pink{background:var(--note-pink);}
 .swatch.on{outline:2px solid var(--kind-mine);outline-offset:1px;color:var(--fg);}
 .hint{margin:var(--space-2) 0 0;color:var(--fg-subtle);font-size:var(--text-xs);}
 .warn{margin:var(--space-2) 0 0;color:var(--status-failed-fg);}
 .danger{color:var(--status-failed-fg);border-color:var(--status-failed-fg);}
</style>
