<script lang="ts">
 // 概念索引: every entry across weeks and courses (docs/tasks/016-concept-index-ui.md).
 import {onMount} from 'svelte';
 import Modal from '../Modal.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import {api,ApiError} from '../../lib/api';
 import {store} from '../../lib/store.svelte';
 import {concepts} from '../../lib/concepts.svelte';
 import {ENTRY_TYPES,typeLabel,type EntryType} from '../../lib/concepts';

 onMount(()=>{void concepts.load(true);});
 let kind=$state<EntryType|'all'>('all'),course=$state('all'),search=$state('');
 const fail=(e:unknown)=>e instanceof ApiError?e.message:String(e);
 const shown=$derived.by(()=>{
  const q=search.trim().toLowerCase();
  return concepts.list.filter(e=>(kind==='all'||e.type===kind)&&(course==='all'||e.courseIds.includes(course))&&(!q||[e.name,...e.aliases,e.chinese||''].some(a=>a.toLowerCase().includes(q))));
 });
 const counts=$derived(Object.fromEntries(ENTRY_TYPES.map(t=>[t.id,concepts.list.filter(e=>e.type===t.id).length])));

 // ---- new entry ----
 let creating=$state(false),busy=$state(false),error=$state('');
 let type=$state<EntryType>('concept'),name=$state(''),aliases=$state(''),chinese=$state('');
 function openCreate(){creating=true;type='concept';name='';aliases='';chinese='';error='';}
 async function create(event:SubmitEvent){
  event.preventDefault();if(!name.trim())return;
  busy=true;error='';
  try{await api.createConcept({type,name:name.trim(),aliases:aliases.split(/[,，;；]/).map(s=>s.trim()).filter(Boolean),chinese:chinese.trim()});await concepts.load(true);creating=false;}
  catch(e){error=fail(e);}
  finally{busy=false;}
 }
</script>

<section class="page">
 <header>
  <div>
   <h1>概念索引</h1>
   <p class="lead">同一个人物、概念或文本在不同周、不同课里出现的地方。只查原文，不含译文和 AI 内容。</p>
  </div>
  <div class="head-end">
   <label class="check"><input type="checkbox" role="switch" checked={concepts.underline} onchange={e=>concepts.setUnderline((e.currentTarget as HTMLInputElement).checked)}/>在原文里标出条目</label>
   {#if concepts.list.length}<button class="btn btn-primary" type="button" onclick={openCreate}>新建条目</button>{/if}
  </div>
 </header>

 {#if concepts.list.length}
 <div class="tools">
  <div class="kinds seg" role="group" aria-label="类型">
   <button type="button" class:active={kind==='all'} aria-pressed={kind==='all'} onclick={()=>kind='all'}>全部 <span class="n">{concepts.list.length}</span></button>
   {#each ENTRY_TYPES as t (t.id)}<button type="button" class:active={kind===t.id} aria-pressed={kind===t.id} onclick={()=>kind=t.id}>{t.label}{#if counts[t.id]} <span class="n">{counts[t.id]}</span>{/if}</button>{/each}
  </div>
  <select class="course-filter" aria-label="课程" bind:value={course}><option value="all">全部课程</option>{#each store.courses as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select>
  <input class="grow" type="search" aria-label="搜索" bind:value={search} placeholder="搜索名称、别名或中文"/>
 </div>
 {/if}

 {#if concepts.error}<p><ErrorNote text={concepts.error}/></p>{/if}
 {#if concepts.skipped.length}<p class="note">暂时读不到：{concepts.skipped.map(s=>s.name+'（'+s.reason+'）').join('、')}。这几周的出现处稍后会补上。</p>{/if}

 {#if !concepts.loaded&&!concepts.error}
  <p class="muted">正在查找各周原文…</p>
 {:else if !concepts.list.length}
  <div class="empty-card">
   <h2>还没有条目</h2>
   <p>在阅读页或讲稿里选中一段原文，选"加入概念索引"。两周以上都出现的术语也会自动加入。</p>
   <div class="actions"><button class="btn btn-primary" onclick={openCreate}>新建条目</button></div>
  </div>
 {:else}
  <ul class="list">
   {#each shown as e (e.id)}
    <li>
     <div class="main">
      <a href={'#/concepts/'+encodeURIComponent(e.id)}>{e.name}</a>
      {#if e.chinese}<span class="zh">{e.chinese}</span>{/if}
      {#if e.aliases.length}<span class="aliases">又作 {e.aliases.join('、')}</span>{/if}
     </div>
     <span class="type">{typeLabel(e.type)}</span>
     {#if e.crossCourse}<span class="cross">跨课程</span>{/if}
     <span class="weeks">{e.weeks} 周 · {e.hits} 处</span>
     {#if e.origin==='term'}<span class="origin" title="由课件或参考文献的术语表自动建立">来自术语表</span>{/if}
    </li>
   {:else}
    <li class="muted">没有符合的条目。</li>
   {/each}
  </ul>
 {/if}
</section>

{#if creating}
 <Modal title="新建条目" onclose={()=>creating=false} busy={busy}>
  <form id="concept-new" class="form" onsubmit={create}>
   <label>类型<select bind:value={type}>{#each ENTRY_TYPES as t (t.id)}<option value={t.id}>{t.label}</option>{/each}</select></label>
   <label>名称<input type="text" bind:value={name} maxlength="120" required/></label>
   <label>别名（可选，用逗号分开）<input type="text" bind:value={aliases}/></label>
   <label>中文（可选）<input type="text" bind:value={chinese} maxlength="120"/></label>
   {#if type==='theme'}<p class="muted small">主题不按名称查找：在原文里选中段落，点"归到条目…"放进来。</p>{/if}
   {#if error}<ErrorNote text={error}/>{/if}
  </form>
  {#snippet actions()}<button class="btn btn-primary" type="submit" form="concept-new" disabled={busy||!name.trim()}>保存</button>{/snippet}
 </Modal>
{/if}

<style>
 .page{max-width:var(--page-wide);margin:0 auto;padding:var(--space-6) var(--space-6) 56px;}
 header{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--space-4);margin-bottom:var(--space-4);}
 h1{font-size:var(--text-2xl);}
 .lead{margin:var(--space-2) 0 0;color:var(--fg-muted);font-size:var(--text-sm);max-width:640px;text-wrap:pretty;}
 .head-end{display:flex;align-items:center;gap:var(--space-4);flex:none;}
 .seg .n{color:var(--fg-subtle);font-weight:var(--weight-regular);margin-left:2px;}
 .tools{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-3);margin-bottom:var(--space-3);}
 label{display:flex;flex-direction:column;gap:4px;font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--fg-muted);}
 .grow{flex:1;min-width:180px;}
 .course-filter{min-width:150px;}
 .empty-card{margin:32px auto 0;}
 label.check{flex-direction:row;align-items:center;gap:var(--space-2);height:var(--control);font-size:var(--text-sm);font-weight:var(--weight-medium);color:var(--fg);cursor:pointer;}
 input[type=search],input[type=text],select{font-size:var(--text-sm);}
 .note{padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);background:var(--status-stopped-bg);color:var(--status-stopped-fg);font-size:var(--text-sm);}
 .muted{color:var(--fg-muted);}
 .small{font-size:var(--text-xs);margin:0;}
 .list{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-raised);box-shadow:var(--shadow-card);}
 .list li{display:flex;align-items:center;gap:var(--space-3);min-height:56px;padding:var(--space-2) var(--space-4) var(--space-2) var(--space-5);border-top:1px solid var(--line);font-size:var(--text-sm);}
 .list li:first-child{border-top:0;}
 .main{flex:1;min-width:0;display:flex;align-items:baseline;gap:var(--space-2);flex-wrap:wrap;}
 .main a{font-weight:var(--weight-medium);color:var(--fg);text-decoration:none;font-size:var(--text-md);}
 .main a:hover{color:var(--concept-strong);text-decoration:underline;}
 .zh{color:var(--fg-muted);}
 .aliases{color:var(--fg-subtle);font-size:var(--text-xs);}
 .type{font-size:var(--text-xs);color:var(--fg-muted);}
 .cross{padding:0 var(--space-2);border-radius:var(--radius-sm);background:var(--concept-soft);color:var(--concept-strong);font-size:var(--text-xs);}
 .weeks{min-width:90px;text-align:right;color:var(--fg);}
 .origin{font-size:var(--text-xs);color:var(--fg-subtle);}
 .form{display:flex;flex-direction:column;gap:var(--space-2);}
</style>
