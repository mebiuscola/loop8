<script lang="ts">
 // Dialogs opened from the selection toolbar ("加入概念索引", "归到条目…") and the small card of an
 // underlined entry in the reader (docs/tasks/016-concept-index-ui.md).
 import {onMount} from 'svelte';
 import Modal from '../Modal.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import {api,ApiError} from '../../lib/api';
 import {concepts} from '../../lib/concepts.svelte';
 import {router} from '../../lib/router.svelte';
 import {ENTRY_TYPES,typeLabel,type EntryType,type ConceptListItem} from '../../lib/concepts';

 const fail=(e:unknown)=>e instanceof ApiError?e.message:String(e);
 const dialog=$derived(concepts.dialog);
 let busy=$state(false),error=$state(''),done=$state<{entry:ConceptListItem;filed:boolean;fileError?:string}|null>(null);
 // ---- 加入概念索引 ----
 let type=$state<EntryType>('concept'),name=$state(''),aliases=$state(''),chinese=$state('');
 // ---- 归到条目… ----
 let search=$state('');
 let shown:typeof dialog=null;
 $effect(()=>{
  if(dialog===shown)return;shown=dialog;
  busy=false;error='';done=null;search='';
  if(dialog?.kind==='create'){type=/^\p{Lu}/u.test(dialog.quote)&&dialog.quote.split(' ').length<=3?'person':'concept';name=Array.from(dialog.quote.replace(/\s+/g,' ').trim()).slice(0,120).join('');aliases='';chinese='';}
 });
 const close=()=>{concepts.dialog=null;};
 // Moving to another page closes the dialog and the card.
 let place=router.route;
 $effect(()=>{const r=router.route;if(r!==place){place=r;concepts.dialog=null;concepts.card=null;}});
 const splitAliases=(v:string)=>v.split(/[,，;；\n]/).map(s=>s.trim()).filter(Boolean);

 async function create(event:SubmitEvent){
  event.preventDefault();if(!dialog||dialog.kind!=='create'||!name.trim())return;
  busy=true;error='';
  try{
   let entry=await api.createConcept({type,name:name.trim(),aliases:splitAliases(aliases),chinese:chinese.trim()});
   // A theme is never found by its name: the selected words are filed under it instead. The entry
   // exists either way, so a failure here is reported on the result, not as a form error to retry.
   let filed=false,fileError='';
   if(type==='theme'&&dialog.anchor){try{await api.fileConceptHit(entry.id,dialog.projectId,dialog.anchor);filed=true;}catch(e){fileError=fail(e);}}
   await concepts.load(true);entry=concepts.byId(entry.id)||entry;
   done={entry,filed,fileError};
  }catch(e){error=fail(e);}
  finally{busy=false;}
 }
 const matches=$derived.by(()=>{
  const q=search.trim().toLowerCase(),list=concepts.list;
  const found=q?list.filter(e=>[e.name,...e.aliases,e.chinese||''].some(a=>a.toLowerCase().includes(q))):list;
  return found.slice(0,50);
 });
 async function file(entry:ConceptListItem){
  if(!dialog||dialog.kind!=='file'||busy)return;
  busy=true;error='';
  try{await api.fileConceptHit(entry.id,dialog.projectId,dialog.anchor);await concepts.load(true);done={entry:concepts.byId(entry.id)||entry,filed:true};}
  catch(e){error=fail(e);}
  finally{busy=false;}
 }

 // ---- the card of an underlined entry ----
 const card=$derived(concepts.card);
 const cardEntry=$derived(card?concepts.byId(card.entryId):null);
 const cardStyle=$derived.by(()=>{
  if(!card)return '';
  const r=card.rect,top=r.bottom+260<innerHeight?r.bottom+6:Math.max(8,r.top-176),left=Math.min(innerWidth-300,Math.max(8,r.left));
  return `top:${top}px;left:${left}px`;
 });
 let cardEl=$state<HTMLElement>();
 // The readers scroll inside their own panes; scroll events do not bubble, so listen while capturing.
 onMount(()=>{const hide=()=>{if(concepts.card)concepts.card=null;};document.addEventListener('scroll',hide,true);return ()=>document.removeEventListener('scroll',hide,true);});
 function outside(e:MouseEvent){if(card&&cardEl&&!cardEl.contains(e.target as Node)&&!(e.target as Element)?.closest?.('.concept-term'))concepts.card=null;}
</script>

<svelte:window onmousedown={outside} onkeydown={e=>{if(e.key==='Escape'&&card)concepts.card=null;}}/>

{#if card&&cardEntry}
 <div class="card" style={cardStyle} bind:this={cardEl} role="dialog" aria-label="概念索引条目">
  <p class="kind">概念索引 · {typeLabel(cardEntry.type)}{#if cardEntry.crossCourse}<span class="cross">跨课程</span>{/if}</p>
  <p class="name">{cardEntry.name}{#if cardEntry.chinese}<span class="zh">{cardEntry.chinese}</span>{/if}</p>
  <p class="count">出现在 {cardEntry.weeks} 周{cardEntry.courses>1?' · '+cardEntry.courses+' 门课':''}</p>
  <div class="row">
   <a class="btn btn-primary" href={'#/concepts/'+encodeURIComponent(cardEntry.id)} onclick={()=>concepts.card=null}>打开条目</a>
   <button class="btn btn-quiet" type="button" onclick={()=>concepts.setUnderline(false)}>关闭下划线</button>
  </div>
 </div>
{/if}

{#if dialog?.kind==='create'}
 <Modal title="加入概念索引" onclose={close} busy={busy} closeLabel={done?'关闭':'取消'}>
  {#if done}
   <p>已加入「{done.entry.name}」{done.entry.type==='theme'?'。':'：出现在 '+done.entry.weeks+' 周。'}{done.filed?'选中的原文已归到这个主题。':''}</p>
   {#if done.fileError}<p><ErrorNote text={'选中的原文没能归进去：'+done.fileError}/></p>{/if}
  {:else}
   <form id="concept-create" class="form" onsubmit={create}>
    <label>类型<select bind:value={type}>{#each ENTRY_TYPES as t (t.id)}<option value={t.id}>{t.label}</option>{/each}</select></label>
    <label>名称<input type="text" bind:value={name} maxlength="120" required/></label>
    <label>别名（可选，用逗号分开）<input type="text" bind:value={aliases} placeholder="例如：das Unheimliche，诡异"/></label>
    <label>中文（可选）<input type="text" bind:value={chinese} maxlength="120"/></label>
    <p class="hint">应用会在所有周的原文里查找这个名称和别名（译文和 AI 内容不算）。{type==='theme'?'主题不按名称查找，选中的这段原文会归到这个主题。':''}</p>
    {#if error}<ErrorNote text={error}/>{/if}
   </form>
  {/if}
  {#snippet actions()}
   {#if done}<a class="btn btn-primary" href={'#/concepts/'+encodeURIComponent(done.entry.id)} onclick={close}>打开条目</a>
   {:else}<button class="btn btn-primary" type="submit" form="concept-create" disabled={busy||!name.trim()}>保存</button>{/if}
  {/snippet}
 </Modal>
{:else if dialog?.kind==='file'}
 <Modal title="归到条目" onclose={close} busy={busy} closeLabel={done?'关闭':'取消'}>
  {#if done}
   <p>已归到「{done.entry.name}」。</p>
  {:else}
   <blockquote class="quote">{dialog.quote.length>240?dialog.quote.slice(0,240)+'…':dialog.quote}</blockquote>
   <label class="search">搜索条目<input type="search" bind:value={search} placeholder="名称、别名或中文"/></label>
   {#if !concepts.loaded&&!concepts.error}<p class="hint">正在读取概念索引…</p>{/if}
   <ul class="pick">
    {#each matches as e (e.id)}
     <li><button type="button" disabled={busy} onclick={()=>file(e)}>{e.name}</button><span class="meta">{typeLabel(e.type)} · {e.weeks} 周</span></li>
    {:else}
     {#if concepts.loaded}<li class="hint">{concepts.list.length?'没有符合的条目。':'还没有条目。可以先用"加入概念索引"建一个。'}</li>{/if}
    {/each}
   </ul>
   {#if error}<ErrorNote text={error}/>{/if}
  {/if}
  {#snippet actions()}
   {#if done}<a class="btn btn-primary" href={'#/concepts/'+encodeURIComponent(done.entry.id)} onclick={close}>打开条目</a>{/if}
  {/snippet}
 </Modal>
{/if}

<style>
 .card{position:fixed;z-index:35;width:290px;padding:var(--space-3);border:1px solid var(--line-strong);border-top:3px solid var(--concept-strong);border-radius:var(--radius-md);background:var(--bg-raised);box-shadow:var(--shadow-panel);font-size:var(--text-sm);}
 .card p{margin:0 0 var(--space-1);}
 .kind{font-size:var(--text-xs);color:var(--fg-muted);}
 .cross{margin-left:var(--space-2);padding:0 var(--space-1);border-radius:var(--radius-sm);background:var(--concept-soft);color:var(--concept-strong);}
 .name{font-size:var(--text-lg);font-weight:var(--weight-bold);}
 .zh{margin-left:var(--space-2);font-size:var(--text-sm);font-weight:normal;color:var(--fg-muted);}
 .count{color:var(--fg-muted);}
 .row{display:flex;gap:var(--space-2);margin-top:var(--space-2);}
 .row a{text-decoration:none;}
 .form{display:flex;flex-direction:column;gap:var(--space-2);}
 label{display:flex;flex-direction:column;gap:2px;font-size:var(--text-xs);color:var(--fg-muted);}
 input,select{height:32px;padding:0 var(--space-2);border:1px solid var(--line-strong);border-radius:var(--radius-sm);background:var(--bg-raised);font-size:var(--text-sm);color:var(--fg);}
 .hint{margin:0;font-size:var(--text-xs);color:var(--fg-muted);}
 .quote{margin:0 0 var(--space-2);padding:var(--space-2) var(--space-3);border-left:3px solid var(--kind-original);background:var(--bg-surface);font-family:var(--font-reading);}
 .search{margin-bottom:var(--space-2);}
 .pick{list-style:none;margin:0;padding:0;max-height:300px;overflow:auto;display:flex;flex-direction:column;gap:2px;}
 .pick li{display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);}
 .pick button{flex:1;text-align:left;padding:var(--space-1) var(--space-2);border:0;border-radius:var(--radius-sm);background:transparent;font-size:var(--text-sm);}
 .pick button:hover:not(:disabled){background:var(--concept-soft);}
 .meta{font-size:var(--text-xs);color:var(--fg-muted);white-space:nowrap;}
</style>
