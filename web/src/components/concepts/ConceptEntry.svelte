<script lang="ts">
 // One entry of the concept index: where it occurs, week by week, and what the user keeps with it
 // (docs/tasks/016-concept-index-ui.md). Sources stay apart: each place says which kind of text it is.
 import {untrack} from 'svelte';
 import Modal from '../Modal.svelte';
 import Menu from '../Menu.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import {api,ApiError} from '../../lib/api';
 import {concepts} from '../../lib/concepts.svelte';
 import {router} from '../../lib/router.svelte';
 import {ENTRY_TYPES,RELATION_KINDS,typeLabel,relationText,sourceLabel,placeText,weekText,placeHash,
  type EntryDetail,type EntryType,type RelationKind,type ConceptHit,type FiledPlace,type DeletePlan} from '../../lib/concepts';

 let {entryId}:{entryId:string}=$props();
 const fail=(e:unknown)=>e instanceof ApiError?e.message:String(e);
 let detail=$state<EntryDetail|null>(null),missing=$state(false),error=$state(''),busy=$state(false);
 // 我的说明 as typed, and as last saved: a reload after another change keeps unsaved words.
 let note=$state(''),noteBase=$state(''),noteSaved=$state('');
 let run=0;
 async function load(id=entryId){
  const mine=++run;
  try{const d=await api.concept(id);if(mine===run){const clean=note===noteBase;detail=d;missing=false;error='';noteBase=d.entry.note||'';if(clean)note=noteBase;}}
  catch(e){if(mine!==run)return;if(e instanceof ApiError&&e.status===404){missing=true;detail=null;}else error=fail(e);}
 }
 $effect(()=>{const id=entryId;untrack(()=>{detail=null;missing=false;note='';noteBase='';void load(id);void concepts.load();});});
 /** Runs a change, then reads the entry (and the list behind the reader's underlines) again. */
 async function act(change:()=>Promise<unknown>){
  if(busy)return false;busy=true;error='';
  try{await change();await load();void concepts.load(true);return true;}
  catch(e){error=fail(e);return false;}
  finally{busy=false;}
 }

 // ---- places, by week ----
 type Group<T>={key:string;title:string;items:T[]};
 function byWeek<T extends {projectId:string}>(list:T[]):Group<T>[]{
  const out:Group<T>[]=[];
  for(const h of list){let g=out.find(g=>g.key===h.projectId);if(!g){g={key:h.projectId,title:weekText(h as never)||'已删除的一周',items:[]};out.push(g);}g.items.push(h);}
  return out;
 }
 const weeks=$derived(detail?byWeek(detail.hits):[]);
 const kindClass=(h:{kind?:string;speaker?:string})=>h.kind==='session'?(h.speaker==='Lecturer'?'speech':'speech other'):'original';
 /** The excerpt with the matched words in bold. */
 function excerptParts(h:ConceptHit){
  const text=h.excerpt||'',at=text.toLowerCase().indexOf((h.matched||'').toLowerCase());
  if(!h.matched||at<0)return [{text,bold:false}];
  return [{text:text.slice(0,at),bold:false},{text:text.slice(at,at+h.matched.length),bold:true},{text:text.slice(at+h.matched.length),bold:false}];
 }
 const statusText:Record<FiledPlace['status'],string>={found:'原处',moved:'位置已更新',lost:'原文已变化',unavailable:'暂时读不到'};

 // ---- my words ----
 const noteDirty=$derived(!!detail&&note!==noteBase);
 async function saveNote(){if(await act(()=>api.updateConcept(entryId,{note})))noteSaved='已保存';}

 // ---- edit ----
 let editing=$state(false),eType=$state<EntryType>('concept'),eName=$state(''),eAliases=$state(''),eChinese=$state('');
 function openEdit(){if(!detail)return;const e=detail.entry;eType=e.type;eName=e.name;eAliases=e.aliases.join('，');eChinese=e.chinese||'';error='';editing=true;}
 async function saveEdit(event:SubmitEvent){
  event.preventDefault();
  if(await act(()=>api.updateConcept(entryId,{type:eType,name:eName.trim(),aliases:eAliases.split(/[,，;；]/).map(s=>s.trim()).filter(Boolean),chinese:eChinese.trim()})))editing=false;
 }

 // ---- relations ----
 let rKind=$state<RelationKind>('related'),rOther=$state(''),rNote=$state('');
 const others=$derived(concepts.list.filter(e=>e.id!==entryId));
 async function addRelation(event:SubmitEvent){
  event.preventDefault();if(!rOther)return;
  if(await act(()=>api.addConceptRelation({from:entryId,to:rOther,kind:rKind,note:rNote.trim()}))){rOther='';rNote='';}
 }

 // ---- merge, delete, remove: each asks first ----
 type Confirm={kind:'merge';from:string}|{kind:'delete';plan:DeletePlan}|{kind:'relation';id:string;text:string}|{kind:'filed';id:string;text:string}|{kind:'pick-merge'};
 let confirm=$state<Confirm|null>(null),mergeSearch=$state(''),entryMenu=$state(false);
 const mergeChoices=$derived.by(()=>{const q=mergeSearch.trim().toLowerCase();return others.filter(e=>!q||[e.name,...e.aliases,e.chinese||''].some(a=>a.toLowerCase().includes(q))).slice(0,50);});
 async function askDelete(){try{confirm={kind:'delete',plan:await api.conceptDeletePlan(entryId)};}catch(e){error=fail(e);}}
 async function confirmed(){
  const c=confirm;if(!c)return;
  if(c.kind==='delete'){
   // Not through act(): reading the deleted entry again would only flash "条目不存在".
   if(busy)return;busy=true;error='';
   try{await api.deleteConcept(entryId);confirm=null;void concepts.load(true);router.go('#/concepts');}
   catch(e){error=fail(e);}
   finally{busy=false;}
   return;
  }
  if(c.kind==='merge'){if(await act(()=>api.mergeConcept(entryId,c.from)))confirm=null;return;}
  if(c.kind==='relation'){if(await act(()=>api.deleteConceptRelation(c.id)))confirm=null;return;}
  if(c.kind==='filed'){if(await act(()=>api.removeConceptHit(entryId,c.id)))confirm=null;return;}
 }
 const nameOf=(id:string)=>concepts.byId(id)?.name||'';
</script>

<section class="page">
 {#if missing}
  <h1>条目不存在</h1>
  <p class="muted">它可能已被删除，或并入了另一个条目。</p>
 {:else if !detail}
  {#if error}<ErrorNote text={error}/>{:else}<p class="muted">正在查找各周原文…</p>{/if}
 {:else}
  {@const e=detail.entry}
  <header>
   <div class="title">
    <p class="kind">{typeLabel(e.type)}{#if e.origin==='term'} · 来自术语表{/if}</p>
    <h1>{e.name}{#if e.chinese}<span class="zh">{e.chinese}</span>{/if}</h1>
    {#if e.aliases.length}<p class="aliases">又作 {e.aliases.join('、')}</p>{/if}
   </div>
   <div class="actions">
    <button class="btn" type="button" onclick={openEdit}>编辑</button>
    <div class="menu">
     <button class="btn icon" type="button" onclick={()=>entryMenu=!entryMenu} aria-haspopup="menu" aria-expanded={entryMenu} title="更多" aria-label="条目更多操作">⋯</button>
     {#if entryMenu}
      <Menu label="条目更多操作" onclose={()=>entryMenu=false}>
       <button role="menuitem" type="button" onclick={()=>{entryMenu=false;mergeSearch='';confirm={kind:'pick-merge'};}}>把另一个条目并入这里…</button>
       <hr/>
       <button role="menuitem" type="button" class="danger" onclick={()=>{entryMenu=false;askDelete();}}>删除条目…</button>
      </Menu>
     {/if}
    </div>
   </div>
  </header>
  {#if error}<p><ErrorNote text={error}/></p>{/if}
  {#if detail.skippedWeeks.length}<p class="note">暂时读不到：{detail.skippedWeeks.map(s=>s.name).join('、')}。</p>{/if}

  <section class="mine">
   <h2>我的说明</h2>
   <textarea bind:value={note} rows="3" aria-label="我的说明" placeholder="写下你对这个条目的理解（只属于你，AI 不会改动）" oninput={()=>noteSaved=''}></textarea>
   <div class="row"><button class="btn" type="button" disabled={!noteDirty||busy} onclick={saveNote}>保存说明</button>{#if noteSaved}<span class="muted small">{noteSaved}</span>{/if}</div>
  </section>

  <section>
   <h2>出现在 {weeks.length} 周 · {detail.hits.length} 处</h2>
   {#if e.type==='theme'}<p class="muted small">主题不按名称查找。在原文里选中段落，点“归到条目…”放进这里。</p>{/if}
   {#each weeks as g (g.key)}
    <h3>{g.title}</h3>
    <ul class="places">
     {#each g.items as h (h.key)}
      <li class="hit {kindClass(h)}">
       <div class="where"><span class="tag">{sourceLabel(h)}</span><span>{placeText(h)}</span>{#if h.count>1}<span class="muted">· {h.count} 次</span>{/if}</div>
       <p class="excerpt">{#each excerptParts(h) as part, i (i)}{#if part.bold}<strong>{part.text}</strong>{:else}{part.text}{/if}{/each}</p>
       <div class="row"><a href={placeHash(h)}>打开</a><button type="button" class="link" disabled={busy} onclick={()=>act(()=>api.hideConceptHit(entryId,h.key,true))} title="同名但不是这个意思：不再算作这个条目的出现处">不是这个意思</button></div>
      </li>
     {/each}
    </ul>
   {:else}
    {#if e.type!=='theme'}<p class="muted">各周原文里还没找到“{e.name}”{e.aliases.length?'或它的别名':''}。可以加别名，或在原文里选中段落归到这里。</p>{/if}
   {/each}
  </section>

  {#if detail.manual.length}
   <section>
    <h2>我归到这里的原文</h2>
    <ul class="places">
     {#each detail.manual as m (m.id)}
      <li class="filed {m.status}">
       <div class="where"><span class="tag mine">我归的</span><span>{weekText(m)}</span>{#if m.kind}<span>· {placeText(m)}</span>{/if}<span class="status">{statusText[m.status]}</span></div>
       <p class="excerpt">{m.anchor.quote}</p>
       {#if m.reason&&m.status!=='found'&&m.status!=='moved'}<p class="muted small">{m.reason}</p>{/if}
       <div class="row">{#if m.status==='found'||m.status==='moved'}<a href={placeHash(m)}>打开</a>{/if}<button type="button" class="link" disabled={busy} onclick={()=>confirm={kind:'filed',id:m.id,text:m.anchor.quote}}>移除</button></div>
      </li>
     {/each}
    </ul>
   </section>
  {/if}

  {#if detail.hidden.length}
   <section>
    <h2>已隐藏 {detail.hidden.length} 处</h2>
    <p class="muted small">你标为“不是这个意思”的地方，不算在出现次数里。</p>
    <ul class="places">
     {#each detail.hidden as h (h.key)}
      <li class="hidden-place">
       <div class="where"><span class="tag">{sourceLabel(h)}</span><span>{weekText(h)} · {placeText(h)}</span></div>
       <p class="excerpt">{h.excerpt}</p>
       <div class="row"><button type="button" class="link" disabled={busy} onclick={()=>act(()=>api.hideConceptHit(entryId,h.key,false))}>恢复</button></div>
      </li>
     {/each}
    </ul>
   </section>
  {/if}

  <section>
   <h2>相关条目</h2>
   {#if detail.relations.length}
    <ul class="relations">
     {#each detail.relations as r (r.id)}
      <li>
       <span class="muted">{relationText(r.kind,r.direction)}</span>
       {#if r.other}<a href={'#/concepts/'+encodeURIComponent(r.other.id)}>{r.other.name}</a>{:else}<span class="muted">（已删除的条目）</span>{/if}
       {#if r.note}<span class="rnote">{r.note}</span>{/if}
       <button type="button" class="link" disabled={busy} onclick={()=>confirm={kind:'relation',id:r.id,text:relationText(r.kind,r.direction)+' '+(r.other?.name||'')}}>删除</button>
      </li>
     {/each}
    </ul>
   {/if}
   <form class="add" onsubmit={addRelation}>
    <label>关系<select bind:value={rKind}>{#each RELATION_KINDS as k (k.id)}<option value={k.id}>{k.label}</option>{/each}</select></label>
    <label>条目<select bind:value={rOther}><option value="">选择…</option>{#each others as o (o.id)}<option value={o.id}>{o.name}</option>{/each}</select></label>
    <label class="grow">说明（可选）<input type="text" bind:value={rNote} maxlength="500"/></label>
    <button class="btn" type="submit" disabled={busy||!rOther}>添加关系</button>
   </form>
  </section>

  {#if detail.mergedFrom.length}
   <section>
    <h2>并入这里的条目</h2>
    <ul class="relations">
     {#each detail.mergedFrom as m (m.id)}
      <li><span>{m.name}</span><span class="muted">{typeLabel(m.type)}</span><button type="button" class="link" disabled={busy} onclick={()=>act(()=>api.splitConcept(entryId,m.id))}>拆回</button></li>
     {/each}
    </ul>
   </section>
  {/if}
 {/if}
</section>

{#if editing}
 <Modal title="编辑条目" onclose={()=>editing=false} busy={busy}>
  <form id="concept-edit" class="form" onsubmit={saveEdit}>
   <label>类型<select bind:value={eType}>{#each ENTRY_TYPES as t (t.id)}<option value={t.id}>{t.label}</option>{/each}</select></label>
   <label>名称<input type="text" bind:value={eName} maxlength="120" required/></label>
   <label>别名（用逗号分开）<input type="text" bind:value={eAliases}/></label>
   <label>中文<input type="text" bind:value={eChinese} maxlength="120"/></label>
   {#if error}<ErrorNote text={error}/>{/if}
  </form>
  {#snippet actions()}<button class="btn btn-primary" type="submit" form="concept-edit" disabled={busy||!eName.trim()}>保存</button>{/snippet}
 </Modal>
{/if}

{#if confirm}
 {@const c=confirm}
 <Modal title={c.kind==='delete'?'删除条目':c.kind==='merge'||c.kind==='pick-merge'?'并入条目':c.kind==='relation'?'删除关系':'移除这段原文'} onclose={()=>confirm=null} busy={busy}>
  {#if c.kind==='pick-merge'}
   <p>选一个条目并入「{detail?.entry.name}」：它的名称和别名成为这里的别名，它的出现处、关系和归入的原文都转到这里。之后可以拆回。</p>
   <label>搜索<input type="search" bind:value={mergeSearch}/></label>
   <ul class="pick">{#each mergeChoices as o (o.id)}<li><button type="button" onclick={()=>confirm={kind:'merge',from:o.id}}>{o.name}</button><span class="muted small">{typeLabel(o.type)} · {o.weeks} 周</span></li>{/each}</ul>
  {:else if c.kind==='merge'}
   <p>把「{nameOf(c.from)}」并入「{detail?.entry.name}」？之后可以在“并入这里的条目”里拆回。</p>
  {:else if c.kind==='delete'}
   <p>删除「{c.plan.name}」：一并删除 {c.plan.relations} 条关系、{c.plan.manualHits} 段归入的原文{c.plan.mergedFrom?'、'+c.plan.mergedFrom+' 个并入的条目':''}。{c.plan.keeps}</p>
   {#if detail?.entry.origin==='term'}<p class="muted small">这个条目来自术语表；删除后不会再自动建回来。</p>{/if}
  {:else if c.kind==='relation'}
   <p>删除关系“{c.text}”？</p>
  {:else}
   <p>从这个条目移除这段原文？原文本身不受影响。</p><blockquote class="quote">{c.text}</blockquote>
  {/if}
  {#if error}<ErrorNote text={error}/>{/if}
  {#snippet actions()}
   {#if c.kind!=='pick-merge'}<button class="btn btn-primary" type="button" disabled={busy} onclick={confirmed}>{c.kind==='merge'?'并入':c.kind==='filed'?'移除':'删除'}</button>{/if}
  {/snippet}
 </Modal>
{/if}

<style>
 .page{max-width:var(--page-wide);margin:0 auto;padding:var(--space-6) var(--space-6) 56px;}
 .menu{position:relative;}
 .back{margin:0 0 var(--space-2);font-size:var(--text-sm);}
 .back a{text-decoration:none;}
 header{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--space-4);margin-bottom:var(--space-4);}
 .kind{margin:0;font-size:var(--text-xs);color:var(--fg-muted);}
 h1{font-size:var(--text-2xl);line-height:1.3;}
 .zh{margin-left:var(--space-3);font-size:var(--text-xl);font-weight:var(--weight-regular);color:var(--fg-muted);}
 .aliases{margin:var(--space-1) 0 0;font-size:var(--text-sm);color:var(--fg-muted);}
 .actions{display:flex;flex-wrap:wrap;gap:var(--space-2);justify-content:flex-end;}
 section{margin-bottom:var(--space-5);}
 h2{font-size:var(--text-md);margin-bottom:var(--space-2);}
 h3{margin:var(--space-3) 0 var(--space-1);font-size:var(--text-sm);color:var(--fg-muted);font-weight:var(--weight-medium);}
 .muted{color:var(--fg-muted);}
 .small{font-size:var(--text-xs);margin:0 0 var(--space-2);}
 .note{padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);background:var(--status-stopped-bg);color:var(--status-stopped-fg);font-size:var(--text-sm);}
 .mine textarea{width:100%;padding:var(--space-2) var(--space-3);border:1px solid var(--note-card-line);border-left:3px solid var(--kind-mine);border-radius:var(--radius-sm);background:var(--note-card-bg);font-size:var(--text-sm);resize:vertical;}
 .mine h2{color:var(--kind-mine);}
 .row{display:flex;align-items:center;gap:var(--space-3);font-size:var(--text-sm);}
 .places{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--space-2);}
 .places li{padding:var(--space-2) var(--space-3);border:1px solid var(--line);border-left:3px solid var(--kind-original);border-radius:var(--radius-sm);background:var(--bg-raised);}
 .places li.speech{border-left-color:var(--kind-speech);}
 .places li.filed{border-left-color:var(--kind-mine);}
 .places li.hidden-place{opacity:.75;border-style:dashed;}
 .where{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2);font-size:var(--text-xs);color:var(--fg-muted);}
 .tag{padding:0 var(--space-2);border-radius:var(--radius-sm);background:var(--bg-surface);color:var(--kind-original);font-weight:var(--weight-medium);}
 li.speech .tag{color:var(--kind-speech);}
 .tag.mine{color:var(--kind-mine);background:var(--note-card-bg);}
 .status{margin-left:auto;}
 li.lost .status,li.unavailable .status{color:var(--status-stopped-fg);}
 .excerpt{margin:var(--space-1) 0;font-family:var(--font-reading);font-weight:var(--weight-reading);font-size:var(--text-reading);line-height:1.7;}
 .excerpt strong{background:var(--concept-soft);font-weight:var(--weight-bold);}
 .link{border:0;padding:0;background:transparent;color:var(--accent);font-size:var(--text-sm);text-decoration:none;font-weight:var(--weight-medium);}
 .link:hover:not(:disabled){color:var(--fg);}
 .row a{text-decoration:none;}
 .relations{list-style:none;margin:0 0 var(--space-2);padding:0;display:flex;flex-direction:column;gap:var(--space-1);font-size:var(--text-sm);}
 .relations li{display:flex;align-items:baseline;gap:var(--space-2);flex-wrap:wrap;}
 .rnote{color:var(--fg-muted);}
 .add{display:flex;flex-wrap:wrap;align-items:flex-end;gap:var(--space-2);}
 label{display:flex;flex-direction:column;gap:2px;font-size:var(--text-xs);color:var(--fg-muted);}
 label.grow{flex:1;min-width:160px;}
 input,select{font-size:var(--text-sm);}
 .form{display:flex;flex-direction:column;gap:var(--space-2);}
 .pick{list-style:none;margin:var(--space-2) 0 0;padding:0;max-height:280px;overflow:auto;}
 .pick li{display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);}
 .pick button{flex:1;text-align:left;padding:var(--space-1) var(--space-2);border:0;border-radius:var(--radius-sm);background:transparent;font-size:var(--text-sm);}
 .pick button:hover{background:var(--concept-soft);}
 .quote{margin:0;padding:var(--space-2) var(--space-3);border-left:3px solid var(--kind-original);background:var(--bg-surface);font-family:var(--font-reading);font-weight:var(--weight-reading);}
</style>
