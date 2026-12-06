<script lang="ts">
 // Writing or changing one of my notes in a small floating window: no backdrop, so the page behind
 // stays readable, scrollable and selectable while writing. Drag it by its title bar, resize it from
 // the corner, fold it to its title bar; the place and size are remembered. On a narrow window it
 // sits at the bottom instead. Unsaved words are kept in this browser until saved or dropped.
 // Deleting asks once more (AGENTS.md rule 7).
 import {onMount,tick,untrack} from 'svelte';
 import {ApiError,type Project} from '../../lib/api';
 import {NOTE_COLORS,noteWhere,type NoteColor} from '../../lib/notes';
 import {notes,drafts} from '../../lib/notes.svelte';

 let {project}:{project:Project}=$props();
 const editing=$derived(notes.editing);
 let text=$state(''),color=$state<NoteColor>('yellow'),busy=$state(false),error=$state(''),confirmDelete=$state(false),restored=$state(false),closing=$state(false);
 let win=$state<HTMLElement>(),area=$state<HTMLTextAreaElement>();

 // Load the note (or the draft left for it) whenever another note opens.
 $effect(()=>{const e=notes.editing;untrack(()=>{
  const d=e?drafts.get(project.id,e):null;
  text=d?d.text:e?.note?.text||'';color=d?d.color:e?.note?.color||'yellow';
  restored=!!d;busy=false;error='';confirmDelete=false;closing=false;
  if(e){
   if(!returnTo)returnTo=document.activeElement instanceof HTMLElement&&!win?.contains(document.activeElement)?document.activeElement:null;
   collapsed=false;void tick().then(()=>area?.focus());
  }else{
   // Give focus back to where the user was reading, if it is still on the page.
   const back=returnTo;returnTo=null;
   if(back?.isConnected&&(!document.activeElement||document.activeElement===document.body))back.focus({preventScroll:true});
  }
 });});
 let returnTo:HTMLElement|null=null;
 // Another place picked, or the same note asked for again: unfold so the question or the note is seen.
 $effect(()=>{if(notes.reveal)untrack(()=>{collapsed=false;void tick().then(()=>area?.focus());});});
 const changed=$derived(!!editing&&(text.trim()!==(editing.note?.text||'').trim()||(!!editing.note&&color!==editing.note.color)||(!editing.note&&!!text.trim())));
 // Tell the store whether switching away would lose words, and keep the draft in this browser.
 $effect(()=>{const e=editing,c=changed,t=text,k=color;untrack(()=>{
  notes.dirty=c;
  if(!e)return;
  if(c)drafts.set(project.id,e,t,k);else drafts.clear(project.id,e);
 });});

 const quote=$derived(editing&&'quote' in editing.anchor?editing.anchor.quote||'':'');
 const title=$derived(!editing?.note?'写笔记':editing.note.kind==='highlight'?'我的划线':'编辑笔记');
 // A new note's place cannot be picked again exactly (another moment, another selection), so its
 // unsaved words would be out of reach: ask before closing it. An existing note keeps its draft.
 const close=()=>{if(busy)return;if(changed&&!editing?.note){collapsed=false;closing=true;return;}notes.close();};
 async function save(){
  const e=notes.editing;if(!e||busy)return false;
  busy=true;error='';
  try{
   if(e.note)await notes.edit(e.note.id,{text:text.trim(),color});
   else await notes.create(e.anchor,text.trim(),color);
   drafts.clear(project.id,e);notes.dirty=false;closing=false;
   if(notes.pending)notes.proceed();else notes.close();
   return true;
  }catch(err){error=err instanceof ApiError?err.message:String(err);return false;}
  finally{busy=false;}
 }
 function discard(){const e=notes.editing;if(e)drafts.clear(project.id,e);if(closing){closing=false;notes.close();}else notes.proceed();}
 async function remove(){
  const e=notes.editing;if(!e?.note||busy)return;
  busy=true;error='';
  try{await notes.remove(e.note.id);drafts.clear(project.id,e);notes.close();}
  catch(err){error=err instanceof ApiError?err.message:String(err);}
  finally{busy=false;}
 }
 const canSave=$derived(!!text.trim()||!!quote);

 // Where the window sits and how big it is (remembered in this browser).
 const PLACE='classroom.next.noteWindow',MIN_W=300,MIN_H=220,GAP=8;
 // x/y/w/h are what the user chose; sx/sy/sw/sh are what fits the browser window now, so a
 // briefly small browser does not shrink the remembered size.
 let x=$state(0),y=$state(0),w=$state(380),h=$state(420),collapsed=$state(false),narrow=$state(false);
 let vw=$state(innerWidth),vh=$state(innerHeight);
 const sw=$derived(Math.max(MIN_W,Math.min(w,vw-2*GAP))),sh=$derived(Math.max(MIN_H,Math.min(h,vh-2*GAP)));
 const sx=$derived(Math.max(GAP,Math.min(x,vw-sw-GAP))),sy=$derived(Math.max(GAP,Math.min(y,vh-(collapsed?44:sh)-GAP)));
 function clamp(){x=sx;y=sy;}
 function remember(){try{localStorage.setItem(PLACE,JSON.stringify({x,y,w,h}));}catch{}}
 onMount(()=>{
  let saved:{x?:number;y?:number;w?:number;h?:number}={};
  try{saved=JSON.parse(localStorage.getItem(PLACE)||'{}')||{};}catch{}
  const num=(v:unknown,d:number)=>typeof v==='number'&&Number.isFinite(v)?v:d;
  w=num(saved.w,380);h=num(saved.h,420);
  x=num(saved.x,innerWidth-w-24);y=num(saved.y,112);
  const mq=matchMedia('(max-width:760px)');narrow=mq.matches;
  const onMq=()=>narrow=mq.matches;mq.addEventListener('change',onMq);
  return ()=>mq.removeEventListener('change',onMq);
 });
 // The user resized the window from its corner: keep that size.
 $effect(()=>{
  const el=win;if(!el)return;
  const ro=new ResizeObserver(()=>{
   if(narrow||collapsed||drag)return;
   const nw=Math.round(el.offsetWidth),nh=Math.round(el.offsetHeight);
   if(Math.abs(nw-sw)>1||Math.abs(nh-sh)>1){w=nw;h=nh;remember();}
  });
  ro.observe(el);return ()=>ro.disconnect();
 });
 let drag:{px:number;py:number;x:number;y:number}|null=null;
 function down(event:PointerEvent){
  if(narrow||event.button!==0||(event.target as Element).closest('button'))return;
  drag={px:event.clientX,py:event.clientY,x:sx,y:sy};
  try{(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);}catch{}
  event.preventDefault();
 }
 function move(event:PointerEvent){if(!drag)return;x=drag.x+event.clientX-drag.px;y=drag.y+event.clientY-drag.py;clamp();}
 function up(){if(!drag)return;drag=null;remember();}
 // Arrow keys move the window when its title bar has focus.
 function headKey(event:KeyboardEvent){
  if(narrow||event.target!==event.currentTarget)return;
  const step=event.shiftKey?40:10,d:Record<string,[number,number]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
  const m=d[event.key];if(!m)return;
  event.preventDefault();x=sx+m[0];y=sy+m[1];clamp();remember();
 }
 // Escape closes only when focus is inside this window, so it never interrupts reading.
 function key(event:KeyboardEvent){
  // Escape that cancels an input method's candidates (Chinese pinyin) is not meant for the window.
  if(event.key!=='Escape'||event.isComposing||event.keyCode===229)return;
  event.stopPropagation();
  if(notes.pending){notes.pending=null;return;}
  if(closing){closing=false;return;}
  if(confirmDelete){confirmDelete=false;return;}
  close();
 }
</script>

<svelte:window onresize={()=>{vw=innerWidth;vh=innerHeight;}}/>

{#if editing}
 <div bind:this={win} class="note-window" class:collapsed class:narrow role="dialog" aria-modal="false" tabindex="-1" aria-label={title}
  style:left={narrow?null:sx+'px'} style:top={narrow?null:sy+'px'} style:width={narrow?null:sw+'px'} style:height={narrow||collapsed?null:sh+'px'}
  onkeydown={key}>
  <header role="toolbar" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onkeydown={headKey} tabindex="0" title={narrow?'':'拖动可移动；方向键也可以'} aria-label="{title}，拖动或用方向键移动">
   <h2>{title}</h2>
   {#if changed}<span class="unsaved">未保存</span>{/if}
   <button type="button" class="icon-btn" onclick={()=>{collapsed=!collapsed;if(!collapsed)void tick().then(()=>area?.focus());}} aria-expanded={!collapsed} title={collapsed?'展开':'收起'} aria-label={collapsed?'展开笔记窗口':'收起笔记窗口'}>{collapsed?'▢':'–'}</button>
   <button type="button" class="icon-btn" onclick={close} disabled={busy} title="关闭" aria-label="关闭笔记窗口">✕</button>
  </header>
  {#if !collapsed}
   <div class="body">
    {#if closing&&!notes.pending}
     <div class="switch" role="alert">
      <p>这条笔记还没保存，关掉后就找不回来了。要先保存吗？</p>
      <div class="row">
       <button class="btn btn-primary" type="button" disabled={busy||!canSave} onclick={save}>保存</button>
       <button class="btn" type="button" disabled={busy} onclick={discard}>放弃</button>
       <button class="btn btn-quiet" type="button" disabled={busy} onclick={()=>closing=false}>取消</button>
      </div>
     </div>
    {/if}
    {#if notes.pending}
     <div class="switch" role="alert">
      <p>这条笔记还没保存。要先保存，再去写新选的那处吗？</p>
      <div class="row">
       <button class="btn btn-primary" type="button" disabled={busy||!canSave} onclick={save}>保存并切换</button>
       <button class="btn" type="button" disabled={busy} onclick={discard}>放弃</button>
       <button class="btn btn-quiet" type="button" disabled={busy} onclick={()=>notes.pending=null}>取消</button>
      </div>
     </div>
    {/if}
    <p class="where"><span class="mine">我的笔记</span> · {noteWhere(project,editing.anchor)}</p>
    {#if quote}<blockquote>{quote}</blockquote>{/if}
    {#if restored}<p class="hint">已恢复上次没保存的内容。</p>{/if}
    <label class="field">笔记内容
     <textarea bind:this={area} bind:value={text} readonly={busy} maxlength="5000" placeholder={quote?'写下你对这段话的想法（不写就只保留划线）':'写下你的想法'}></textarea>
    </label>
    <div class="colors" role="radiogroup" aria-label="颜色">
     {#each NOTE_COLORS as c (c.id)}
      <button type="button" role="radio" aria-checked={color===c.id} class="swatch {c.id}" class:on={color===c.id} onclick={()=>color=c.id} title={c.label}>{c.label}</button>
     {/each}
    </div>
    <p class="hint">笔记只属于你：AI 不会改动它；提问和 Deep Dive 用到时会标"（我的笔记）"。</p>
    {#if confirmDelete}<p class="warn" role="alert">删除后不能恢复。确定删除这条{editing.note?.kind==='highlight'?'划线':'笔记'}吗？</p>{/if}
    {#if error}<p class="warn" role="alert">{error}</p>{/if}
   </div>
   <div class="actions">
    {#if editing.note}
     {#if confirmDelete}<button class="btn btn-quiet" type="button" disabled={busy} onclick={()=>confirmDelete=false}>不删了</button><button class="btn danger" type="button" disabled={busy} onclick={remove}>确认删除</button>
     {:else}<button class="btn" type="button" disabled={busy} onclick={()=>confirmDelete=true}>删除</button>{/if}
    {/if}
    <span class="spacer"></span>
    <button class="btn btn-quiet" type="button" disabled={busy} onclick={close}>关闭</button>
    <button class="btn btn-primary" type="button" disabled={busy||!canSave} onclick={save}>保存笔记</button>
   </div>
  {/if}
 </div>
{/if}

<style>
 .note-window{position:fixed;z-index:15;display:flex;flex-direction:column;min-width:300px;min-height:44px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);border:1px solid var(--note-card-line);border-radius:var(--radius-md);background:var(--bg-raised);color:var(--fg);box-shadow:var(--shadow-panel);overflow:hidden;resize:both;}
 .note-window.collapsed{resize:none;height:auto;min-height:0;}
 header{display:flex;align-items:center;gap:var(--space-2);padding:var(--space-2) var(--space-2) var(--space-2) var(--space-3);border-bottom:1px solid var(--line);background:var(--note-card-bg);cursor:move;user-select:none;touch-action:none;}
 .collapsed header{border-bottom:none;}
 header:focus-visible{outline:2px solid var(--accent);outline-offset:-2px;}
 h2{flex:1;margin:0;font-size:var(--text-sm);font-weight:var(--weight-bold);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
 .unsaved{color:var(--kind-mine);font-size:var(--text-xs);}
 .icon-btn{width:28px;height:28px;display:grid;place-items:center;border:none;border-radius:var(--radius-sm);background:transparent;color:var(--fg-muted);cursor:pointer;font-size:var(--text-sm);}
 .icon-btn:hover{background:var(--bg-surface);color:var(--fg);}
 .body{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;padding:var(--space-3);font-size:var(--text-sm);}
 .switch{margin:0 0 var(--space-3);padding:var(--space-2);border:1px solid var(--kind-mine);border-radius:var(--radius-sm);background:var(--note-card-bg);}
 .switch p{margin:0 0 var(--space-2);}
 .row{display:flex;flex-wrap:wrap;gap:var(--space-2);}
 .where{margin:0 0 var(--space-2);color:var(--fg-muted);font-size:var(--text-xs);}
 .mine{color:var(--kind-mine);font-weight:var(--weight-medium);}
 blockquote{flex:none;margin:0 0 var(--space-3);padding:var(--space-1) var(--space-2);border-left:2px solid var(--kind-mine);background:var(--note-card-bg);white-space:pre-wrap;max-height:120px;overflow:auto;}
 .field{flex:1;display:flex;flex-direction:column;gap:var(--space-1);min-height:110px;color:var(--fg-muted);font-size:var(--text-xs);}
 textarea{flex:1;resize:none;min-height:80px;padding:var(--space-2);border-radius:var(--radius-sm);border:1px solid var(--line-strong);background:var(--bg-raised);color:var(--fg);font-size:var(--text-sm);}
 .colors{display:flex;gap:var(--space-2);margin-top:var(--space-2);}
 .swatch{width:32px;height:24px;border:1px solid var(--line-strong);border-radius:var(--radius-sm);font-size:var(--text-xs);color:var(--fg-muted);cursor:pointer;}
 .swatch.yellow{background:var(--note-yellow);}
 .swatch.green{background:var(--note-green);}
 .swatch.blue{background:var(--note-blue);}
 .swatch.pink{background:var(--note-pink);}
 .swatch.on{outline:2px solid var(--kind-mine);outline-offset:1px;color:var(--fg);}
 .hint{margin:var(--space-2) 0 0;color:var(--fg-subtle);font-size:var(--text-xs);}
 .warn{margin:var(--space-2) 0 0;color:var(--status-failed-fg);}
 .actions{display:flex;align-items:center;gap:var(--space-2);padding:var(--space-2) var(--space-3);border-top:1px solid var(--line);}
 .spacer{flex:1;}
 .danger{color:var(--status-failed-fg);border-color:var(--status-failed-fg);}
 /* Narrow window: a sheet along the bottom edge, not draggable; the text above stays readable. */
 .note-window.narrow{left:0;right:0;bottom:0;top:auto;width:auto;max-width:none;height:auto;max-height:55vh;border-radius:var(--radius-md) var(--radius-md) 0 0;resize:none;}
 .narrow header{cursor:default;}
</style>
