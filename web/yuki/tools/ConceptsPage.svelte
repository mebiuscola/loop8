<script lang="ts">
 import {onMount} from 'svelte';
 import Modal from '../../src/components/Modal.svelte';
 import ErrorNote from '../../src/components/ErrorNote.svelte';
 import {api,ApiError} from '../../src/lib/api';
 import {store} from '../../src/lib/store.svelte';
 import {concepts} from '../../src/lib/concepts.svelte';
 import {ENTRY_TYPES,typeLabel,type EntryType} from '../../src/lib/concepts';

 onMount(()=>{void concepts.load(true);});
 let kind=$state<EntryType|'all'>('all'),course=$state('all'),query=$state(''),order=$state('weeks');
 const fold=(s:string)=>s.normalize('NFKC').toLowerCase();
 const needle=$derived(fold(query.trim()));
 const matches=$derived(concepts.list.filter(e=>
  (course==='all'||e.courseIds.includes(course))&&
  (!needle||[e.name,...e.aliases,e.chinese||''].some(s=>fold(s).includes(needle)))
 ));
 const types=$derived([{id:'all',label:'全部',count:matches.length},
  ...ENTRY_TYPES.map(t=>({...t,count:matches.filter(e=>e.type===t.id).length}))] as const);
 const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
 const visible=$derived(matches.filter(e=>kind==='all'||e.type===kind).sort((a,b)=>
  (order==='weeks'?b.weeks-a.weeks:order==='hits'?b.hits-a.hits:0)||collator.compare(a.name,b.name)
 ));
 function reset(){kind='all';course='all';query='';}

 let creating=$state(false),busy=$state(false),error=$state('');
 let type=$state<EntryType>('concept'),name=$state(''),aliases=$state(''),chinese=$state('');
 function openCreate(){
  type=kind==='all'?'concept':kind;
  name='';aliases='';chinese='';error='';creating=true;
 }
 async function create(event:SubmitEvent){
  event.preventDefault();
  if(!name.trim()||busy)return;
  busy=true;error='';
  try{
   await api.createConcept({type,name:name.trim(),aliases:aliases.split(/[,，;；]/).map(s=>s.trim()).filter(Boolean),chinese:chinese.trim()});
   reset();
   await concepts.load(true);
   creating=false;
  }catch(e){error=e instanceof ApiError?e.message:String(e);}
  finally{busy=false;}
 }
</script>

<section class="y-index">
 <header>
  <h1>概念索引</h1>
  <button class="btn btn-primary" type="button" onclick={openCreate}>新建条目</button>
 </header>
 <p>跨周查阅课件、文献和课堂讲稿中的原文。译文和 AI 分析不计入出现次数。</p>
 <div class="y-filters">
  <input type="search" aria-label="搜索条目" bind:value={query} placeholder="搜索名称、别名或中文"/>
  <select aria-label="课程" bind:value={course}>
   <option value="all">全部课程</option>
   {#each store.courses as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
  </select>
  <select aria-label="条目排序" bind:value={order}>
   <option value="weeks">覆盖周数最多</option>
   <option value="hits">出现次数最多</option>
   <option value="name">按名称排序</option>
  </select>
 </div>
 <div class="y-types" role="group" aria-label="类型">
  {#each types as t (t.id)}
   <button type="button" aria-pressed={kind===t.id} onclick={()=>kind=t.id}>{t.label} <span>{t.count}</span></button>
  {/each}
  <label><input type="checkbox" role="switch" checked={concepts.underline} onchange={event=>concepts.setUnderline(event.currentTarget.checked)}/>在阅读页和讲稿里标出条目</label>
 </div>
 {#if concepts.error}<p><ErrorNote text={concepts.error}/></p>{/if}
 {#if concepts.skipped.length}<p>暂时读不到以下周的原文。{concepts.skipped.map(s=>s.name+'（'+s.reason+'）').join('、')}</p>{/if}
 {#if !concepts.loaded}
  {#if !concepts.error}<p role="status">正在查找各周原文…</p>{/if}
 {:else if !concepts.list.length}
  <div class="y-blank">
   <h2>还没有条目</h2>
   <p>在阅读页或讲稿里选中原文，点「加入概念索引」，就能从这里回到出处。</p>
   <p>课件整课检查和文献术语表中跨周出现的术语会自动加入。</p>
  </div>
 {:else if !visible.length}
  <div class="y-blank">
   <p role="status">没有符合的条目。</p>
   <button class="btn" type="button" onclick={reset}>清除筛选</button>
  </div>
 {:else}
  <ul>
   {#each visible as entry (entry.id)}
    <li>
     <a href={'#/concepts/'+encodeURIComponent(entry.id)}>
      <span>{typeLabel(entry.type)}</span>
      <div>
       <strong>{entry.name}</strong>
       {#if entry.chinese}<span>{entry.chinese}</span>{/if}
       {#if entry.aliases.length}<small>又作 {entry.aliases.join('、')}</small>{/if}
       {#if entry.origin==='term'}<small>来自术语表</small>{/if}
      </div>
      <span>{#if entry.crossCourse}<em>跨课程</em>{/if}{entry.weeks} 周 · {entry.hits} 处</span>
      <span aria-hidden="true">→</span>
     </a>
    </li>
   {/each}
  </ul>
 {/if}
</section>

{#if creating}
 <Modal title="新建条目" onclose={()=>creating=false} {busy}>
  <form id="concept-new" onsubmit={create}>
   <label>类型<select bind:value={type}>{#each ENTRY_TYPES as t (t.id)}<option value={t.id}>{t.label}</option>{/each}</select></label>
   <label>名称<input type="text" bind:value={name} maxlength="120" required/></label>
   <label>别名（可选，用逗号分开）<input type="text" bind:value={aliases}/></label>
   <label>中文（可选）<input type="text" bind:value={chinese} maxlength="120"/></label>
   {#if type==='theme'}<p>主题不按名称查找。在原文里选中段落，点「归到条目…」放进来。</p>{/if}
   {#if error}<ErrorNote text={error}/>{/if}
  </form>
  {#snippet actions()}<button class="btn btn-primary" type="submit" form="concept-new" disabled={busy||!name.trim()}>保存</button>{/snippet}
 </Modal>
{/if}
