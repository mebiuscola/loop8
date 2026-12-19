<script lang="ts">
 import {onDestroy,untrack} from 'svelte';
 import type {Project,CitationLocation} from '../../src/lib/api';
 import {citations} from '../../src/lib/citations.svelte';
 import {readerCache,type ReaderKind} from '../../src/lib/reader-cache.svelte';
 import {router,courseHref} from '../../src/lib/router.svelte';
 import Icon from '../../src/components/Icon.svelte';
 import Material from './Material.svelte';

 let {project,rest}:{project:Project;rest:string}=$props();
 const parts=$derived(rest.split('/'));
 const ref=$derived(parts[0]==='cite'?parts[1]:'');
 const decks=$derived(project.files.filter(f=>f.role==='ppt'));
 const readings=$derived(project.files.filter(f=>f.role==='reading'));
 const kind=$derived<ReaderKind>(parts[0]==='ref'||(parts[0]!=='ppt'&&!decks.length&&readings.length)?'ref':'ppt');
 const list=$derived(kind==='ref'?readings:decks);
 const file=$derived(list.find(f=>f.id===parts[1])??list[0]);
 const page=$derived(Math.max(1,parseInt(parts[3])||1));
 const link=(k:ReaderKind,id?:string,n?:number)=>courseHref(project.id,'read',id?
  [k,encodeURIComponent(id),'p',n??readerCache.lastPage(project.id,k,id)].join('/'):k);

 // Resolve in place so Back leads to the source of the link. Ignore late replies after navigation.
 $effect(()=>{
  const token=ref,week=project.id;
  if(!token)return;
  let cancelled=false;
  function resolve(location:CitationLocation){
   if(cancelled)return;
   const id=['invalid','removed'].includes(location.status)?null:location.sourceId;
   citations.show(token,{...location,sourceId:id});
   if(id&&citations.back&&!citations.back.sourceId)citations.back.sourceId=id;
   router.replace(link(location.status==='courseware'?'ppt':'ref',id??undefined,
    location.pageIndex===null?undefined:location.pageIndex+1));
  }
  citations.locate(week,token,{fresh:true}).then(resolve,error=>resolve({
   status:'invalid',message:'无法读取这条引用。'+error.message,sourceId:null,source:null,
   pageIndex:null,printedPage:null,paragraph:null,excerpt:null,evidenceKind:null,role:null
  }));
  return ()=>{cancelled=true;};
 });
 $effect(()=>{
  const id=file?.id;
  if(ref||!id)return;
  untrack(()=>{
   if(citations.focus?.sourceId&&citations.focus.sourceId!==id)citations.focus=null;
   if(citations.back?.sourceId&&citations.back.sourceId!==id)citations.back=null;
  });
 });
 onDestroy(()=>{citations.focus=null;});
</script>

{#snippet library()}
 {#if file}
  <div class="picker">
   <Icon name="book" size={17}/>
   <select aria-label="选择材料" title={file.name} value={file.id} onchange={e=>{
    const id=e.currentTarget.value;
    router.go(link(decks.some(d=>d.id===id)?'ppt':'ref',id));
   }}>
    {#if decks.length}
     <optgroup label={'课件 · '+decks.length}>
      {#each decks as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
     </optgroup>
    {/if}
    {#if readings.length}
     <optgroup label={'参考文献 · '+readings.length}>
      {#each readings as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
     </optgroup>
    {/if}
   </select>
  </div>
 {:else}
  <nav aria-label="材料类型">
   <a href={link('ppt',decks[0]?.id)} aria-current={kind==='ppt'?'page':undefined}>课件 <small>{decks.length}</small></a>
   <a href={link('ref',readings[0]?.id)} aria-current={kind==='ref'?'page':undefined}>参考文献 <small>{readings.length}</small></a>
  </nav>
 {/if}
 {#if citations.back}<a class="back" href={citations.back.hash}>← 回到 {citations.back.label}</a>{/if}
{/snippet}

<section class="room" aria-label="阅读室">
 {#if ref}
  <p class="empty" role="status">正在定位引文…</p>
 {:else if file}
  {#key [project.id,kind,file.id].join('/')}
   <Material {project} {kind} {file} {page} {library} href={n=>link(kind,file.id,n)}/>
  {/key}
 {:else}
  <div class="blank">{@render library()}</div>
  <div class="empty">
   {#if citations.focus?.message}<p role="status">{citations.focus.message}</p>{/if}
   <h2>本周还没有{kind==='ppt'?'课件':'参考文献'}</h2>
   <a class="btn btn-primary" href={courseHref(project.id,'overview')}>去本周页添加文件</a>
  </div>
 {/if}
</section>

<style>
 .room{height:100%;overflow:auto;min-width:0;container-type:inline-size;color:var(--fg);background:var(--bg-surface)}
 .blank,nav{display:flex;gap:16px;align-items:center;flex-wrap:wrap}
 .blank{padding:20px}
 nav a,.back{font-size:var(--text-sm);color:var(--fg-muted);white-space:nowrap;text-decoration:none}
 nav a{padding:7px 0;border-bottom:2px solid transparent}
 nav a[aria-current],nav a:hover,.back{color:var(--accent);border-color:currentColor;font-weight:600}
 small{font-size:var(--text-xs);font-variant-numeric:tabular-nums}
 .picker{display:flex;align-items:center;gap:2px;min-width:0;max-width:100%;color:var(--accent)}
 .picker :global(svg){flex:none}
 select{color:var(--fg);width:auto;max-width:min(400px,25cqw);padding-left:7px;min-width:0;border-color:transparent;background-color:transparent;font-size:15px;font-weight:600;text-overflow:ellipsis}
 select:hover{border-color:var(--line)}
 .empty{text-align:center;padding:clamp(24px,9vh,100px) 18px}
 h2{margin:20px 0;font-family:var(--font-reading)}
 @container(max-width:1020px){select{max-width:60cqw}}
 @container(max-width:580px){select{max-width:100%;font-size:14px}.picker{flex:1}}
</style>
