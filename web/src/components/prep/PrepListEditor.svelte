<script lang="ts">
 // Editing the question list by hand (docs/tasks/026-prep-edit.md): every question, number,
 // premise and remark is a box saved when it loses focus; questions and groups move up and down.
 // A found sentence the student changed keeps its original, shown with a way back to it.
 import Icon from '../Icon.svelte';
 import {api,ApiError,type PrepGroup,type PrepQuestion} from '../../lib/api';
 import {type OrderSection,moveQuestionInOrder,moveGroupInOrder,notesText,notesFromText} from '../../lib/prep';

 type Section={key:string;group:PrepGroup|null;questions:PrepQuestion[]};
 let {projectId,sections,order,onsaved,onerror,ondeletequestion,ondeletegroup}:{
  projectId:string;sections:Section[];order:OrderSection[];
  onsaved:()=>Promise<void>;onerror:(message:string)=>void;
  ondeletequestion:(q:PrepQuestion)=>void;ondeletegroup:(g:PrepGroup)=>void;
 }=$props();
 const fail=(e:unknown)=>e instanceof ApiError?e.message:String(e);

 let busy=$state(false);
 async function run(work:()=>Promise<unknown>){
  busy=true;
  try{await work();await onsaved();}catch(e){onerror(fail(e));await onsaved();}finally{busy=false;}
 }
 function saveQuestion(q:PrepQuestion,change:{text?:string;number?:string;notes?:string[]}){
  if(change.text!==undefined&&(change.text.trim()===q.text||!change.text.trim()))delete change.text;
  if(change.number!==undefined&&change.number.trim()===q.number)delete change.number;
  if(change.notes!==undefined&&notesText(change.notes)===notesText(q.notes))delete change.notes;
  if(!Object.keys(change).length)return;
  void run(()=>api.prepQuestion(projectId,{action:'edit',questionId:q.id,...change}));
 }
 function saveGroup(g:PrepGroup,change:{premise?:string;notes?:string[]}){
  if(change.premise!==undefined&&(change.premise.trim()===g.premise||!change.premise.trim()))delete change.premise;
  if(change.notes!==undefined&&notesText(change.notes)===notesText(g.notes))delete change.notes;
  if(!Object.keys(change).length)return;
  void run(()=>api.prepGroup(projectId,{action:'edit',groupId:g.id,...change}));
 }
 /** Joins a question to the one above it in the same block: one part, answered as a whole (docs/tasks/040-prep-parts.md). */
 function mergeUp(above:PrepQuestion,q:PrepQuestion){void run(()=>api.prepQuestion(projectId,{action:'merge',questionId:above.id,otherId:q.id}));}
 function reorder(next:OrderSection[]|null){if(next)void run(()=>api.prepOrder(projectId,next));}
 const upQ=(q:PrepQuestion)=>moveQuestionInOrder(order,q.id,-1),downQ=(q:PrepQuestion)=>moveQuestionInOrder(order,q.id,1);
 const upG=(g:PrepGroup)=>moveGroupInOrder(order,g.id,-1),downG=(g:PrepGroup)=>moveGroupInOrder(order,g.id,1);
 /** Rows grow with their text where the browser supports it; the value is reset when the saved text changes. */
 const lines=(text:string)=>Math.min(6,Math.max(1,Math.ceil(text.length/38),text.split('\n').length));
</script>

<div class="editor" aria-label="编辑题目清单" aria-busy={busy}>
 <p class="hint">改完点别处就会保存。改过的原句可以随时用回。</p>
 {#each sections as section (section.key)}
  {@const g=section.group}
  <section class="block" class:grouped={!!g} aria-label={g?'题组':'其他问题'}>
   {#if g}
    <div class="row-head">
     <span class="tag">前提</span>
     {#if g.premiseEdited}<span class="edited">已改</span>{/if}
     <span class="moves">
      <button class="btn btn-quiet small" onclick={()=>reorder(upG(g))} disabled={busy||!upG(g)} aria-label="题组上移">↑</button>
      <button class="btn btn-quiet small" onclick={()=>reorder(downG(g))} disabled={busy||!downG(g)} aria-label="题组下移">↓</button>
      <button class="btn btn-quiet small danger" onclick={()=>ondeletegroup(g)} aria-label="删除题组">删除</button>
     </span>
    </div>
    {#key g.premise}
     <textarea class="premise" aria-label="前提" rows={lines(g.premise)} value={g.premise} onblur={e=>saveGroup(g,{premise:e.currentTarget.value})}></textarea>
    {/key}
    {#if g.premiseEdited&&g.originalPremise}
     <p class="original"><span>原句：</span>{g.originalPremise} <button class="link" onclick={()=>saveGroup(g,{premise:g.originalPremise})} disabled={busy}>用原句</button></p>
    {/if}
    {#key notesText(g.notes)}
     <textarea class="notes" aria-label="前提的说明" rows={Math.max(1,g.notes.length)} value={notesText(g.notes)} placeholder="说明（每行一条，可留空）" onblur={e=>saveGroup(g,{notes:notesFromText(e.currentTarget.value)})}></textarea>
    {/key}
   {:else}
    <h2 class="loose">其他问题</h2>
   {/if}
   <ol>
    {#each section.questions as q,i (q.id)}
     <li class="q">
      <div class="row-head">
       {#key q.number}
        <input class="number" aria-label="题号" value={q.number} placeholder={String(i+1)} onblur={e=>saveQuestion(q,{number:e.currentTarget.value})}/>
       {/key}
       {#if q.textEdited}<span class="edited">已改</span>{/if}
       <span class="moves">
        {#if i>0}<button class="btn btn-quiet small" onclick={()=>mergeUp(section.questions[i-1],q)} disabled={busy||!!q.running||!!section.questions[i-1].running} title="和上一题合成一块，一起回答">和上一题合并</button>{/if}
        <button class="btn btn-quiet small" onclick={()=>reorder(upQ(q))} disabled={busy||!upQ(q)} aria-label="上移">↑</button>
        <button class="btn btn-quiet small" onclick={()=>reorder(downQ(q))} disabled={busy||!downQ(q)} aria-label="下移">↓</button>
        <button class="btn btn-quiet small del" onclick={()=>ondeletequestion(q)} disabled={!!q.running} aria-label="删除这道题" title="删除这道题"><Icon name="close" size={14}/></button>
       </span>
      </div>
      {#key q.text}
       <textarea class="qtext" aria-label="题目" rows={lines(q.text)} value={q.text} disabled={!!q.running} onblur={e=>saveQuestion(q,{text:e.currentTarget.value})}></textarea>
      {/key}
      {#if q.textEdited&&q.originalText}
       <p class="original"><span>原句：</span>{q.originalText} <button class="link" onclick={()=>saveQuestion(q,{text:q.originalText})} disabled={busy||!!q.running}>用原句</button></p>
      {/if}
      {#key notesText(q.notes)}
       <textarea class="notes" aria-label="题目的说明" rows={Math.max(1,q.notes.length)} value={notesText(q.notes)} placeholder="说明（每行一条，可留空）" disabled={!!q.running} onblur={e=>saveQuestion(q,{notes:notesFromText(e.currentTarget.value)})}></textarea>
      {/key}
     </li>
    {/each}
   </ol>
  </section>
 {/each}
</div>

<style>
 .editor{display:flex;flex-direction:column;}
 .hint{margin:var(--space-2) var(--space-3) 0;font-size:var(--text-xs);color:var(--fg-muted);}
 .block{padding:var(--space-2);border-bottom:1px solid var(--line);display:flex;flex-direction:column;gap:var(--space-1);}
 .block.grouped>textarea,.block.grouped>.original,.block.grouped>.row-head{margin-left:0;}
 ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--space-2);}
 .grouped ol{padding-left:var(--space-3);border-left:3px solid var(--kind-original);margin-top:var(--space-1);}
 .q{display:flex;flex-direction:column;gap:var(--space-1);}
 .row-head{display:flex;align-items:center;gap:var(--space-2);}
 .moves{margin-left:auto;display:flex;gap:2px;}
 .small{min-height:0;padding:0 var(--space-2);}
 .del{color:var(--fg-subtle);}
 .del:hover:not(:disabled){color:var(--status-failed-fg);background:var(--status-failed-bg);}
 .tag{font-size:var(--text-xs);color:var(--kind-original);font-weight:var(--weight-medium);}
 .edited{font-size:var(--text-xs);color:var(--status-running-fg);}
 .loose{font-size:var(--text-sm);color:var(--fg-muted);margin:0;}
 textarea,input{width:100%;padding:var(--space-1) var(--space-2);border-radius:var(--radius-sm);border:1px solid var(--line-strong);background:var(--bg-raised);font-size:var(--text-sm);field-sizing:content;resize:none;}
 /* The editor shows the questions as the list does: interface text, not reading text. */
 textarea.premise,textarea.qtext{font-family:var(--font-ui);font-size:var(--text-sm);font-weight:var(--weight-medium);line-height:1.5;}
 textarea.notes{font-size:var(--text-xs);color:var(--fg-muted);}
 input.number{width:48px;flex:none;field-sizing:fixed;text-align:center;}
 .original{margin:0;font-size:var(--text-xs);color:var(--fg-muted);font-family:var(--font-reading);font-weight:var(--weight-reading);}
 .original span{font-family:var(--font-ui);}
 .link:hover:not(:disabled){text-decoration:underline;}
 .link{border:0;background:none;padding:0;color:var(--accent);font-size:var(--text-xs);text-decoration:none;font-weight:var(--weight-medium);font-family:var(--font-ui);}
</style>
