<script lang="ts">
 // "我的笔记": every note of the week in one list, grouped by where it was written. A note opens
 // its place in the reader or the class; week notes (not on any text) open for editing.
 import Icon from '../../src/components/Icon.svelte';
 import ErrorNote from '../../src/components/ErrorNote.svelte';
 import {api,type Project} from '../../src/lib/api';
 import {noteWhere,type Note} from '../../src/lib/notes';
 import {notes} from '../../src/lib/notes.svelte';
 import {router,courseHref} from '../../src/lib/router.svelte';

 let {project,onclose}:{project:Project;onclose:()=>void}=$props();
 import {search} from '../../src/lib/search.svelte';
 let query=$state('');
 const needle=$derived(query.trim().toLowerCase());
 function matches(n:Note){
  const quote='quote' in n.anchor?n.anchor.quote:'';
  return [quote,n.text,groupOf(n),noteWhere(project,n.anchor)].some(s=>s?.toLowerCase().includes(needle));
 }
 let filter=$state<'all'|'note'|'highlight'>('all');

 // Same order as the server's list: week notes, then materials in their order, then classes.
 const rank=(n:Note)=>{
  const a=n.anchor,files=project.files.map(f=>f.id),sessions=project.sessions.map(s=>s.id);
  const where=a.type==='week'?0:a.type==='session'?2:1;
  const owner='sourceId' in a?files.indexOf(a.sourceId):a.type==='session'?sessions.indexOf(a.sessionId):0;
  return [where,owner<0?1e6:owner,'pageIndex' in a?a.pageIndex??-1:-1,a.type==='session'?a.atMs:a.type==='ppt'?a.paragraph:0];
 };
 const sorted=$derived([...notes.list].sort((x,y)=>{const a=rank(x),b=rank(y);for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];return x.created.localeCompare(y.created);}));
 const shown=$derived(sorted.filter(n=>(filter==='all'||n.kind===filter)&&(!needle||matches(n))));
 const groups=$derived.by(()=>{
  const out:{title:string;items:Note[]}[]=[];
  for(const n of shown){const title=groupOf(n);const last=out.at(-1);if(last?.title===title)last.items.push(n);else out.push({title,items:[n]});}
  return out;
 });

 // The heading a note is listed under (same rule as lib/notes.mjs noteGroup).
 function groupOf(n:Note){
  const a=n.anchor;
  if(a.type==='week')return '本周';
  if(a.type==='session'){const s=project.sessions.find(s=>s.id===a.sessionId);return s?s.type+' · '+s.title:'已删除的课堂';}
  return project.files.find(f=>f.id===a.sourceId)?.name||'已删除的材料';
 }
 function detail(n:Note){
  const heading=groupOf(n),label=noteWhere(project,n.anchor);
  if(label===heading)return n.kind==='highlight'?'划线':n.anchor.type==='week'?'随记':'材料笔记';
  const location=label.startsWith(heading+' · ')?label.slice(heading.length+3):label;
  return location+(n.kind==='highlight'?' · 划线':'');
 }
 /** Where a note opens; null when its material or class was deleted (it then opens for editing). */
 function hrefOf(n:Note){
  const a=n.anchor,enc=encodeURIComponent;
  if('sourceId' in a&&!project.files.some(f=>f.id===a.sourceId))return null;
  if(a.type==='session'&&!project.sessions.some(s=>s.id===a.sessionId))return null;
  if(a.type==='ppt')return courseHref(project.id,'read','ppt/'+enc(a.sourceId)+'/p/'+(a.pageIndex+1));
  if(a.type==='reading')return courseHref(project.id,'read','ref/'+enc(a.sourceId)+'/p/'+((a.pageIndex??0)+1));
  if(a.type==='session')return courseHref(project.id,'class',enc(a.sessionId)+'/t/'+a.atMs);
  if(a.type==='source'){const f=project.files.find(f=>f.id===a.sourceId);if(f?.role==='ppt')return courseHref(project.id,'read','ppt/'+enc(f.id)+'/p/1');if(f?.role==='reading')return courseHref(project.id,'read','ref/'+enc(f.id)+'/p/1');}
  return null;
 }
 function open(n:Note){
  const href=hrefOf(n),a=n.anchor;
  if(!href){notes.request({anchor:a,note:n});return;}
  if(a.type==='reading')search.pending={projectId:project.id,focus:{sourceId:a.sourceId,key:a.key,excerpt:a.quote||null,side:a.side}};
  router.go(href);
  if(matchMedia('(max-width:1000px)').matches)onclose();
 }
 const short=(s:string,max=120)=>s.length>max?s.slice(0,max)+'…':s;
</script>

<aside class="panel" aria-label="我的笔记">
 <header>
  <h2>我的笔记 <span class="count">{shown.length}{#if needle||filter!=='all'}/{notes.list.length}{/if}</span></h2>
  <button class="btn btn-quiet icon" onclick={onclose} title="收起我的笔记"><Icon name="close" size={16}/></button>
 </header>
 <div class="find">
  <Icon name="search" size={16}/>
  <input type="search" aria-label="检索本周笔记" placeholder="搜索笔记、引文或材料名" bind:value={query}/>
 </div>
 <div class="tools">
  <label>
   <select aria-label="显示笔记类型" bind:value={filter}>
    <option value="all">全部</option><option value="note">只看批注</option><option value="highlight">只看划线</option>
   </select>
  </label>
  <button class="btn btn-quiet" type="button" onclick={()=>notes.request({anchor:{type:'week'}})}>写本周笔记</button>
  <a class="btn btn-quiet" href={api.notesExportUrl(project.id)} download>导出</a>
 </div>
 {#if notes.error}<p class="error"><ErrorNote text={notes.error}/></p>{/if}
 <div class="list" aria-live="polite">
  {#each groups as g, gi (gi+'|'+g.title)}
   <h3>{g.title}</h3>
   <ul>
    {#each g.items as n (n.id)}
     <li class={n.color}>
      <button type="button" class="open" onclick={()=>open(n)} title={hrefOf(n)?'打开笔记所在的位置':'编辑这条笔记'}>
       <span class="where">{detail(n)}</span>
       {#if 'quote' in n.anchor&&n.anchor.quote}<span class="quote">{short(n.anchor.quote)}</span>{/if}
       {#if n.text}<span class="text">{short(n.text,240)}</span>{/if}
      </button>
      <button type="button" class="edit" onclick={()=>notes.request({anchor:n.anchor,note:n})}>编辑</button>
     </li>
    {/each}
   </ul>
  {:else}
   <p class="empty">{needle?'没有匹配的笔记。':notes.list.length?'没有这一类笔记。':'还没有笔记。在课件、参考文献或讲稿里选中文字，点"划线"或"批注"；也可以点段落右上角的"＋笔记"。'}</p>
  {/each}
 </div>
</aside>

<style>
 .panel{display:flex;flex-direction:column;height:100%;background:var(--bg-surface);border-left:1px solid var(--line);min-width:0;}
 header{display:flex;align-items:center;justify-content:space-between;padding:0 var(--space-2) 0 var(--space-4);height:56px;border-bottom:1px solid var(--line);}
 h2{font-size:var(--text-md);color:var(--kind-mine);}
 .count{margin-left:var(--space-1);font-size:var(--text-xs);color:var(--fg-muted);font-weight:normal;}
 .icon{width:32px;padding:0;justify-content:center;}
 .find{position:relative;margin:14px 16px 0}
 .find :global(svg){position:absolute;left:12px;top:10px;color:var(--fg-muted)}
 .find input{width:100%;min-width:0;background-color:var(--bg-app);padding-left:36px;font-size:14px}
 .tools{display:flex;align-items:center;gap:var(--space-2);flex-wrap:wrap;padding:var(--space-2) var(--space-4);border-bottom:1px solid var(--line);font-size:var(--text-xs);color:var(--fg-muted);}
 .tools label{display:flex;align-items:center;gap:var(--space-1);}
 .tools select{height:var(--control-sm);font-size:var(--text-sm);}
 .tools .btn{padding-inline:6px;font-size:13px}
 .tools a{text-decoration:none;color:inherit;}
 .error{margin:var(--space-2) var(--space-4);font-size:var(--text-xs);}
 .list{flex:1;overflow-y:auto;padding:var(--space-2) var(--space-4) var(--space-4);}
 h3{margin:var(--space-3) 0 var(--space-1);font-size:var(--text-xs);color:var(--fg-muted);font-weight:var(--weight-medium);}
 ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--space-2);}
 li{position:relative;border:1px solid var(--note-card-line);border-left:3px solid var(--kind-mine);border-radius:var(--radius-sm);background:var(--note-card-bg);}
 .open{display:flex;flex-direction:column;gap:2px;width:100%;padding:var(--space-2) var(--space-6) var(--space-2) var(--space-3);border:0;background:transparent;text-align:left;cursor:pointer;color:var(--fg);}
 .open:hover{background:var(--sand-50);}
 .where{font-size:var(--text-xs);color:var(--fg-muted);}
 .quote{font-size:var(--text-sm);font-family:var(--font-reading);padding:0 var(--space-1);border-radius:2px;width:fit-content;max-width:100%;}
 li.yellow .quote{background:var(--note-yellow);}
 li.green .quote{background:var(--note-green);}
 li.blue .quote{background:var(--note-blue);}
 li.pink .quote{background:var(--note-pink);}
 .text{font-size:var(--text-sm);white-space:pre-wrap;overflow-wrap:anywhere;}
 .edit{position:absolute;top:var(--space-1);right:var(--space-1);border:0;background:transparent;font-size:var(--text-xs);color:var(--fg-muted);cursor:pointer;}
 .edit:hover{color:var(--fg);text-decoration:underline;}
 .empty{color:var(--fg-muted);font-size:var(--text-sm);}
</style>
