<script lang="ts">
 import {sessionTitle,speakerName} from '../../lib/session-title';
 // Global search box (card 026): every course and week, grouped by source; a result opens its place.
 import {onMount,tick} from 'svelte';
 import Icon from '../Icon.svelte';
 import {router} from '../../lib/router.svelte';
 import {store} from '../../lib/store.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import {search,GROUP_LABEL,searchable} from '../../lib/search.svelte';
 import {clock} from '../../lib/notes';
 import type {SearchHit,SearchGroupId} from '../../lib/api';

 let dialog=$state<HTMLDialogElement>(),input=$state<HTMLInputElement>(),list=$state<HTMLElement>();
 let only=$state<SearchGroupId|null>(null);
 onMount(()=>{dialog?.showModal();input?.focus();input?.select();return ()=>dialog?.close();});

 // Within a source, hits from the week you are in come first, then the rest of its course (review round 3).
 const here=$derived(router.route.page==='course'?router.route.courseId:null);
 const hereCourse=$derived(here?store.projects.find(p=>p.id===here)?.courseId??null:null);
 const rank=(h:SearchHit)=>h.projectId===here?0:hereCourse&&h.courseId===hereCourse?1:2;
 const groups=$derived((search.result?.groups||[]).map(g=>search.full[g.id]||g).map(g=>({...g,hits:g.hits.map((h,i)=>[h,i] as const).sort((a,b)=>rank(a[0])-rank(b[0])||a[1]-b[1]).map(([h])=>h)})));
 const total=$derived(groups.reduce((n,g)=>n+g.total,0));
 const shown=$derived(groups.filter(g=>g.total&&(!only||g.id===only)));
 $effect(()=>{if(only&&!groups.some(g=>g.id===only&&g.total))only=null;});

 const FIELD:Record<string,string>={original:'原文',translation:'译文',subtitle:'字幕',note:'笔记',quote:'划线原话'};
 function fieldLabel(hit:SearchHit){
  if('sessionId' in hit)return hit.field==='original'?'讲稿英文':hit.field==='translation'?'讲稿中文':'字幕（还没有讲稿）';
  return FIELD[hit.field]||'';
 }
 function fieldKind(hit:SearchHit){
  if(hit.field==='note'||hit.field==='quote')return 'mine';
  if('sessionId' in hit)return 'speech';
  return hit.field==='translation'?'translation':'original';
 }
 const weekLabel=(hit:SearchHit)=>[hit.course,hit.week?'第 '+hit.week+' 周':'',hit.weekName].filter(Boolean).join(' · ');
 function place(hit:SearchHit){
  if('key' in hit)return [hit.source,hit.pageIndex===null?'页码未提供':'PDF 第 '+(hit.pageIndex+1)+' 页',hit.printedPage?'印刷页 '+hit.printedPage:''].filter(Boolean).join(' · ');
  if('sessionId' in hit)return [sessionTitle({type:hit.sessionType,title:hit.session}),clock(hit.atMs),hit.speaker?speakerName[hit.speaker]||hit.speaker:''].filter(Boolean).join(' · ');
  return hit.where+(hit.gone?'（原处已删除）':'');
 }
 function parts(s:{text:string;marks:[number,number][]}){
  const out:{text:string;mark:boolean}[]=[];let at=0;
  // Neighbouring hits separated only by spaces ("world literature") are one highlight, not two.
  const marks:[number,number][]=[];
  for(const [a,b] of [...s.marks].sort((x,y)=>x[0]-y[0])){const last=marks.at(-1);if(last&&!s.text.slice(last[1],a).trim())last[1]=Math.max(last[1],b);else marks.push([a,b]);}
  for(const [a,b] of marks){if(a>at)out.push({text:s.text.slice(at,a),mark:false});out.push({text:s.text.slice(a,b),mark:true});at=b;}
  if(at<s.text.length)out.push({text:s.text.slice(at),mark:false});
  return out;
 }
 const hitKey=(hit:SearchHit,i:number)=>hit.projectId+'|'+('key' in hit?hit.sourceId+hit.key:'sessionId' in hit?hit.sessionId+hit.atMs:hit.noteId)+'|'+i;

 // ↑ ↓ move between the input and the results; Enter opens the focused result.
 const buttons=()=>[...(list?.querySelectorAll<HTMLButtonElement>('button.hit')||[])];
 function inputKey(e:KeyboardEvent){
  if(e.key==='ArrowDown'){e.preventDefault();buttons()[0]?.focus();}
  else if(e.key==='Enter'){e.preventDefault();void openFirst();}
 }
 // Enter right after typing opens the first result of what is typed now, not of the previous words.
 async function openFirst(){
  if(search.loading||search.result?.query!==search.query){await search.search();await tick();}
  buttons()[0]?.click();
 }
 function listKey(e:KeyboardEvent){
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
  const all=buttons(),i=all.indexOf(document.activeElement as HTMLButtonElement);if(i<0)return;
  e.preventDefault();
  if(e.key==='ArrowUp'&&i===0)input?.focus();else all[Math.min(all.length-1,Math.max(0,i+(e.key==='ArrowDown'?1:-1)))]?.focus();
 }
 async function pick(id:SearchGroupId|null){only=id;await tick();list?.scrollTo({top:0});}
 // Closes on a click on the dimmed area only: a drag that starts in the box (selecting the words) does not close it.
 let pressedOutside=false;
 function backdrop(e:MouseEvent){if(e.target===dialog&&pressedOutside)search.close();}
</script>

<dialog bind:this={dialog} class="search" aria-label="搜索" oncancel={e=>{e.preventDefault();search.close();}} onpointerdown={e=>pressedOutside=e.target===dialog} onclick={backdrop}>
 <div class="box">
  <div class="bar">
   <Icon name="search" size={18}/>
   <input bind:this={input} type="search" aria-label="搜索全部课程" placeholder="搜索所有课程的参考文献、讲稿和笔记" autocomplete="off" spellcheck="false"
    value={search.query} oninput={e=>search.type(e.currentTarget.value)} onkeydown={inputKey}/>
   {#if search.loading}<span class="state" role="status">搜索中…</span>{/if}
   <button type="button" class="btn btn-quiet close" onclick={()=>search.close()} title="关闭（Esc）"><Icon name="close" size={16}/><span class="visually-hidden">关闭</span></button>
  </div>

  {#if search.result&&total}
   <div class="chips" role="group" aria-label="按来源筛选">
    <button type="button" class="chip" class:on={!only} aria-pressed={!only} onclick={()=>pick(null)}>全部 <span>{total}</span></button>
    {#each groups as g (g.id)}{#if g.total}<button type="button" class="chip" class:on={only===g.id} aria-pressed={only===g.id} onclick={()=>pick(g.id)}>{GROUP_LABEL[g.id]} <span>{g.total}</span></button>{/if}{/each}
   </div>
  {/if}

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="results" bind:this={list} onkeydown={listKey}>
   {#if search.error}<ErrorNote text={search.error}/>{/if}
   {#if !searchable(search.query)}
    <p class="hint">输入中文或英文（英文至少两个字母）。空格隔开的几个词要出现在同一段里；用英文双引号包住的按整个词组搜。不分大小写和重音。</p>
   {:else if search.result&&!total&&!search.loading}
    <p class="hint">没有找到「{search.result.query}」。</p>
   {/if}
   {#each shown as g (g.id)}
    <section aria-label={GROUP_LABEL[g.id]}>
     <h3>{GROUP_LABEL[g.id]} <span>{g.total}</span></h3>
     <ul>
      {#each g.hits as hit,i (hitKey(hit,i))}
       <li><button type="button" class="hit" onclick={()=>search.go(hit)}>
        <span class="meta" title={weekLabel(hit)+" · "+place(hit)}><span class="field {fieldKind(hit)}">{fieldLabel(hit)}</span><span class="week">{weekLabel(hit)}</span><span class="place">{place(hit)}</span></span>
        <span class="text" lang={hit.field==='translation'||hit.field==='note'?'zh-CN':undefined}>{#each parts(hit.snippet) as part,j (j)}{#if part.mark}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</span>
       </button></li>
      {/each}
     </ul>
     {#if g.hits.length<g.total}{#if search.full[g.id]}<p class="hint">只显示前 {g.hits.length} 条；多加一个词可以缩小范围。</p>{:else}<button type="button" class="btn btn-quiet more" onclick={()=>search.showAll(g.id)}>显示全部 {g.total} 条</button>{/if}{/if}
    </section>
   {/each}
   {#if search.result?.skipped.length}<p class="hint">暂时读不到：{search.result.skipped.map(s=>s.name+'（'+s.reason+'）').join('、')}</p>{/if}
  </div>
  <footer>只搜本机已有的文字（参考文献原文和译文、讲稿、我的笔记），不调用模型 · ↑↓ 选择 · Enter 打开 · Esc 关闭</footer>
 </div>
</dialog>

<style>
 dialog.search{width:min(760px,calc(100vw - 24px));max-height:min(78vh,820px);margin:10vh auto auto;padding:0;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-raised);color:var(--fg);box-shadow:var(--shadow-panel);}
 dialog.search[open]{display:flex;}
 dialog.search::backdrop{background:var(--backdrop);}
 .box{display:flex;flex-direction:column;min-height:0;width:100%;}
 .bar{display:flex;align-items:center;gap:var(--space-2);padding:var(--space-3) var(--space-3) var(--space-3) var(--space-4);border-bottom:1px solid var(--line);color:var(--fg-muted);}
 .bar input,.bar input:focus,.bar input:focus-visible{flex:1;min-width:0;border:0;outline:0;box-shadow:none;background:transparent;font:inherit;font-size:var(--text-md);color:var(--fg);padding:var(--space-1) 0;}
 .bar input::-webkit-search-cancel-button{display:none;}
 .state{font-size:var(--text-xs);color:var(--fg-subtle);white-space:nowrap;}
 .close{padding:0 var(--space-2);}
 .chips{display:flex;flex-wrap:wrap;gap:var(--space-1);padding:var(--space-2) var(--space-4);border-bottom:1px solid var(--line);}
 .chip{border:1px solid var(--line);background:var(--bg-surface);color:var(--fg-muted);border-radius:999px;padding:var(--space-1) var(--space-3);font-size:var(--text-xs);cursor:pointer;}
 .chip span{color:var(--fg-subtle);margin-left:var(--space-1);}
 .chip.on{border-color:var(--accent);color:var(--accent-strong);background:var(--accent-soft);}
 .results{flex:1;min-height:0;overflow:auto;padding:var(--space-2) var(--space-2) var(--space-3);}
 .hint{margin:var(--space-3) var(--space-3);color:var(--fg-muted);font-size:var(--text-sm);}
 section+section{margin-top:var(--space-2);}
 h3{margin:var(--space-2) var(--space-2) var(--space-1);font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--fg-muted);letter-spacing:.02em;}
 h3 span{font-weight:var(--weight-regular);color:var(--fg-subtle);margin-left:var(--space-1);}
 ul{list-style:none;margin:0;padding:0;}
 .hit{display:flex;flex-direction:column;gap:var(--space-1);width:100%;text-align:left;border:0;background:transparent;color:inherit;font:inherit;padding:var(--space-2) var(--space-2);border-radius:var(--radius-sm);cursor:pointer;}
 .hit:hover,.hit:focus-visible{background:var(--accent-soft);outline:0;}
 .hit:focus-visible{box-shadow:inset 0 0 0 2px var(--focus);}
 .meta{display:flex;flex-wrap:nowrap;align-items:baseline;gap:var(--space-2);min-width:0;font-size:var(--text-xs);color:var(--fg-subtle);}
 /* One line for every source: the place gives way first, then the week (review round 4). */
 .meta>.field{flex:none;}
 .meta>.week{flex:0 1 auto;min-width:4em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .meta>.place{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .week{color:var(--fg-muted);font-weight:var(--weight-medium);}
 .field{flex:none;padding:0 var(--space-1);border-left:2px solid currentColor;font-weight:var(--weight-medium);}
 .field.original{color:var(--kind-original);}
 .field.translation{color:var(--kind-translation);}
 .field.speech{color:var(--kind-speech);}
 .field.mine{color:var(--kind-mine);}
 .text{font-family:var(--font-reading);font-weight:var(--weight-reading);font-size:var(--text-sm);line-height:1.55;color:var(--fg);overflow-wrap:anywhere;}
 mark{background:var(--note-yellow);color:inherit;border-radius:var(--radius-sm);}
 .more{margin:var(--space-1) var(--space-2);font-size:var(--text-xs);}
 footer{padding:var(--space-2) var(--space-4);border-top:1px solid var(--line);font-size:var(--text-xs);color:var(--fg-subtle);}
 @media (max-width:600px){dialog.search{margin-top:var(--space-3);max-height:calc(100vh - 24px);}footer{display:none;}}
</style>
