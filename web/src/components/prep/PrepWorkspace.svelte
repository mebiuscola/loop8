<script lang="ts">
 // 课前问题: the questions in this week's course description and the student's answers
 // (docs/tasks/009-prep-questions-ui.md), grouped under their premise with the readings it names
 // (docs/tasks/010-prep-groups.md). The model only ever suggests changes to an answer;
 // the student accepts them one by one or edits the answer directly. The list itself is the
 // student's to edit (docs/tasks/026-prep-edit.md): 编辑 turns it into boxes and move buttons.
 import {flipMenu} from '../../lib/menu-flip';
 import {onDestroy} from 'svelte';
 import PrepListEditor from './PrepListEditor.svelte';
 import Modal from '../Modal.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import Icon from '../Icon.svelte';
 import {api,ApiError,type Project,type PrepView,type PrepQuestion,type PrepChange,type PrepDiscussMode,type PrepJobStart,type JobKind,type PrepSource,type PrepParagraph,type PrepGroup,type PrepReading} from '../../lib/api';
 import {router,courseHref} from '../../lib/router.svelte';
 import {type AnswerRow,moveQuestionInOrder,statusLabel,sourceLabel,versionLabel,changeLabel,questionFlags,wordCount,wordDiff,answerRows,changeOutdated,quoteParts,jobKind,formatTime} from '../../lib/prep';

 let {project,rest=''}:{project:Project;rest?:string}=$props();
 const fail=(e:unknown)=>e instanceof ApiError?e.message:String(e);

 // ---- loading -------------------------------------------------------------------------------
 let view=$state<PrepView|null>(null),loadError=$state(''),actionError=$state('');
 let loadedFor='';
 async function load(){
  const id=project.id;
  try{const next=await api.prep(id);if(id===project.id){view=next;loadError='';}}
  catch(e){if(id===project.id)loadError=fail(e);}
 }
 // Reload when the week changes or its saved data changes (the summary is written with every answer change).
 $effect(()=>{const key=project.id+'|'+((project as {revision?:number}).revision??0)+'|'+JSON.stringify(project.prep??null)+'|'+(project.bbText??'').length;if(key!==loadedFor){loadedFor=key;load();}});

 const questions=$derived(view?.questions??[]);
 const groups=$derived(view?.groups??[]);
 // The list order comes from the server (prepSections in lib/prep-questions.mjs): the course
 // description's order, or the student's own once they moved something.
 type Section={key:string;group:PrepGroup|null;questions:PrepQuestion[]};
 const order=$derived(view?.order??[]);
 const sections=$derived.by(()=>{
  const out:Section[]=[];
  for(const s of order){
   const group=s.groupId?groups.find(g=>g.id===s.groupId)??null:null;
   const qs=s.questions.map(id=>questions.find(q=>q.id===id)).filter((q):q is PrepQuestion=>!!q);
   if(!group&&!qs.length)continue;
   out.push({key:group?.id??'loose-'+qs[0].id,group,questions:qs});
  }
  return out;
 });
 let editing=$state(false);
 // Phone width (design review round 2, P0-C): the three columns become levels. The list first; a chosen
 // question (its id in the address) shows the answer with a way back; the discussion is a bottom sheet.
 let talkOpen=$state(false);
 const groupOf=(q:PrepQuestion)=>q.groupId?groups.find(g=>g.id===q.groupId)??null:null;
 const readingName=(r:PrepReading)=>r.sourceId?view?.readings.find(x=>x.sourceId===r.sourceId)?.name??null:null;
 const readHref=(sourceId:string)=>courseHref(project.id,'read','ref/'+encodeURIComponent(sourceId)+'/p/1');
 /** A part found as one block: several original questions, one per line. */
 const isBlock=(q:PrepQuestion)=>!q.number&&q.text.includes('\n');
 const premiseShort=(g:PrepGroup)=>g.premise.length>60?g.premise.slice(0,58)+'…':g.premise;
 const selected=$derived(questions.find(q=>q.id===rest)??sections[0]?.questions[0]??null);
 function select(q:PrepQuestion){if(edit)void saveEdit();router.go(courseHref(project.id,'prep',q.id));}
 // Per-question panels close when another question opens.
 let shownId='';
 $effect(()=>{const id=selected?.id??'';if(id!==shownId){shownId=id;showQuote=false;talkOpen=false;renaming=false;menuOpen=false;moveOpen=false;rewording=null;}});

 // ---- requests that are running -------------------------------------------------------------
 // Requests started here are followed until they end so a failure can be shown; any request
 // (also from another window) keeps the view refreshing while it runs.
 type Watch={kind:JobKind;id:string;questionId:string;stage:string};
 let watching=$state<Watch[]>([]),jobErrors=$state<Record<string,string>>({}),findNote=$state('');
 let timer:ReturnType<typeof setInterval>|null=null;
 const busy=$derived(watching.length>0||!!view?.finding||questions.some(q=>q.running));
 $effect(()=>{if(busy&&!timer)timer=setInterval(tick,1000);else if(!busy&&timer){clearInterval(timer);timer=null;}});
 onDestroy(()=>{if(timer)clearInterval(timer);});
 let ticking=false;
 async function tick(){
  if(ticking)return;ticking=true;
  try{
   for(const w of [...watching]){
    try{
     const job=await api.job(w.kind,w.id);
     if(job.status==='running'){w.stage=job.stage||'';continue;}
     if(job.status==='error')jobErrors[w.questionId]=job.message||'AI 请求失败。';
     else if(job.status==='success'&&w.questionId==='find')findNote=(job as {result?:{message?:string}}).result?.message||job.message||'';
     else if(job.status==='cancelled')jobErrors[w.questionId]='已停止。';
    }catch{/* the job is gone (service restarted): stop following it */}
    watching=watching.filter(x=>x!==w);
   }
   await load();
  }finally{ticking=false;}
 }
 function follow(started:PrepJobStart,questionId:string){
  delete jobErrors[questionId];
  watching=[...watching,{kind:started.transport==='acp'?'acp':'prep',id:started.id,questionId,stage:''}];
  load();
 }
 const runningStage=(questionId:string)=>watching.find(w=>w.questionId===questionId)?.stage||'';
 async function stop(q:PrepQuestion|null){
  const running=q?q.running:view?.finding;if(!running?.jobId)return;
  try{await api.cancelJob(jobKind(running),running.jobId);}catch(e){actionError=fail(e);}
 }

 // ---- finding and managing questions --------------------------------------------------------
 const hasBb=$derived(!!project.bbText?.trim()||project.files.some(f=>f.role==='bb'&&/\.(md|txt)$/i.test(f.name)));
 async function find(){
  actionError='';
  findNote='';
  try{follow(await api.prepFind(project.id),'find');}catch(e){actionError=fail(e);}
 }
 // Adding a question: to a group (its id) or to the questions without a premise (null).
 let addingTo=$state<string|null|undefined>(undefined),newText=$state('');
 async function addQuestion(e:SubmitEvent){
  e.preventDefault();if(!newText.trim()||addingTo===undefined)return;actionError='';
  const groupId=addingTo,last=sections.find(s=>(s.group?.id??null)===groupId)?.questions.at(-1);
  try{const r=await api.prepQuestion(project.id,{action:'add',text:newText.trim(),groupId,after:last?.id});newText='';addingTo=undefined;await load();router.go(courseHref(project.id,'prep',r.result));}
  catch(err){actionError=fail(err);}
 }
 // Groups: a premise is written or corrected by hand, its readings chosen from this week's references.
 let groupMenu=$state<string|null>(null);
 let premiseEdit=$state<{groupId:string|null;text:string}|null>(null);
 async function savePremise(e:SubmitEvent){
  e.preventDefault();if(!premiseEdit?.text.trim())return;actionError='';
  const {groupId,text}=premiseEdit;
  try{await api.prepGroup(project.id,groupId?{action:'edit',groupId,premise:text.trim()}:{action:'add',premise:text.trim()});premiseEdit=null;await load();}
  catch(err){actionError=fail(err);}
 }
 let readingsEdit=$state<{group:PrepGroup;chosen:string[];other:PrepReading[]}|null>(null);
 function editReadings(g:PrepGroup){readingsEdit={group:g,chosen:g.readings.filter(r=>r.sourceId&&readingName(r)).map(r=>r.sourceId!),other:g.readings.filter(r=>!r.sourceId||!readingName(r))};}
 async function saveReadings(){
  if(!readingsEdit)return;actionError='';
  const {group,chosen,other}=readingsEdit;
  const readings=[...(view?.readings??[]).filter(r=>chosen.includes(r.sourceId)).map(r=>({text:r.name,sourceId:r.sourceId})),...other];
  try{await api.prepGroup(project.id,{action:'readings',groupId:group.id,readings});readingsEdit=null;await load();}
  catch(err){actionError=fail(err);}
 }
 let groupDeleting=$state<{groupId:string;premise:string;questions:number;answered:number}|null>(null);
 async function planGroupDelete(g:PrepGroup){try{groupDeleting=await api.prepGroupDeletePlan(project.id,g.id);}catch(e){actionError=fail(e);}}
 async function deleteGroup(){
  if(!groupDeleting)return;deleteBusy=true;
  try{await api.prepGroup(project.id,{action:'delete',groupId:groupDeleting.groupId,confirm:true});groupDeleting=null;await load();}
  catch(e){actionError=fail(e);}finally{deleteBusy=false;}
 }
 let moveOpen=$state(false);
 async function moveToGroup(q:PrepQuestion,groupId:string|null){
  actionError='';
  try{await api.prepQuestion(project.id,{action:'group',questionId:q.id,groupId});await load();}catch(e){actionError=fail(e);}
 }
 let renaming=$state(false),renameText=$state('');
 async function rename(e:SubmitEvent){
  e.preventDefault();if(!selected)return;actionError='';
  try{await api.prepQuestion(project.id,{action:'edit',questionId:selected.id,text:renameText});renaming=false;await load();}catch(err){actionError=fail(err);}
 }
 /** Up or down: within its group, or past a neighbouring group for a question without one. */
 const neighbour=(q:PrepQuestion,by:-1|1)=>moveQuestionInOrder(order,q.id,by);
 async function move(q:PrepQuestion,by:-1|1){
  const next=neighbour(q,by);if(!next)return;
  try{await api.prepOrder(project.id,next);await load();}catch(e){actionError=fail(e);}
 }
 const talkShown=$derived(!!selected&&(selected.answer.paragraphs.length>0||selected.chat.length>0||!!selected.running));
 let deleting=$state<{questionId:string;text:string;paragraphs:number;versions:number;chat:number}|null>(null),deleteBusy=$state(false);
 async function planDelete(q=selected){if(!q)return;try{deleting=await api.prepDeletePlan(project.id,q.id);}catch(e){actionError=fail(e);}}
 async function confirmDelete(){
  if(!deleting)return;deleteBusy=true;
  try{const gone=deleting.questionId;await api.prepDelete(project.id,gone);deleting=null;await load();if(selected?.id===gone||rest===gone)router.go(courseHref(project.id,'prep'));}
  catch(e){actionError=fail(e);}finally{deleteBusy=false;}
 }
 let showQuote=$state(false);
 const quote=$derived(selected?quoteParts(view?.courseInfo??project.bbText??'',selected.quote):null);

 // ---- writing the answer --------------------------------------------------------------------
 // Typing changes a local copy of the whole answer; it is saved when a box loses focus and after a
 // pause. The server marks every changed paragraph as the student's own. Saves run one at a time;
 // typing that continues during a save stays and is saved next.
 type EditPara={key:string;id?:string;english:string;chinese:string};
 type Edit={questionId:string;rev:number;paragraphs:EditPara[]};
 let edit=$state<Edit|null>(null);
 let saving=$state(false),saveNote=$state('');
 let pause:ReturnType<typeof setTimeout>|null=null,pending:Promise<void>|null=null,again=false,keys=0;
 const newKey=()=>'new-'+(++keys);
 const fromSaved=(q:PrepQuestion):EditPara[]=>q.answer.paragraphs.map(p=>({key:p.id,id:p.id,english:p.english,chinese:p.chinese}));
 const paragraphsOf=(q:PrepQuestion):EditPara[]=>edit?.questionId===q.id?edit.paragraphs:fromSaved(q);
 const filled=(list:EditPara[])=>list.filter(p=>p.english.trim()||p.chinese.trim());
 function isDirty(target:Edit|null){
  if(!target)return false;
  const saved=questions.find(q=>q.id===target.questionId)?.answer.paragraphs??[],mine=filled(target.paragraphs);
  return mine.length!==saved.length||mine.some((p,i)=>p.english!==saved[i].english||p.chinese!==saved[i].chinese||p.id!==saved[i].id);
 }
 const dirty=$derived(isDirty(edit));
 /** The local copy for question q, starting one (and saving another question's copy) when needed. */
 function editFor(q:PrepQuestion):Edit{
  if(edit?.questionId!==q.id){if(edit)void saveEdit();edit={questionId:q.id,rev:q.answer.rev,paragraphs:fromSaved(q)};}
  return edit!;
 }
 function change(q:PrepQuestion,index:number,field:'english'|'chinese',value:string){
  const target=editFor(q);target.paragraphs[index][field]=value;saveNote='';
  if(pause)clearTimeout(pause);pause=setTimeout(()=>void saveEdit(),2500);
 }
 function addParagraph(q:PrepQuestion){
  const target=editFor(q);target.paragraphs.push({key:newKey(),english:'',chinese:''});
  const n=target.paragraphs.length;setTimeout(()=>document.querySelector<HTMLTextAreaElement>(`[aria-label="第 ${n} 段英文"]`)?.focus());
 }
 // Removing a paragraph takes two clicks: the first turns × into “删去？”, the second removes it (a slip of the mouse loses nothing).
 let confirmPara=$state('');
 function removeParagraph(q:PrepQuestion,index:number){
  const key=q.id+':'+index;
  if(confirmPara!==key){confirmPara=key;setTimeout(()=>{if(confirmPara===key)confirmPara='';},4000);return;}
  confirmPara='';editFor(q).paragraphs.splice(index,1);void saveEdit();
 }
 function writeYourself(q:PrepQuestion){
  if(edit&&edit.questionId!==q.id)void saveEdit();
  edit={questionId:q.id,rev:q.answer.rev,paragraphs:[{key:newKey(),english:'',chinese:''}]};
  setTimeout(()=>document.querySelector<HTMLTextAreaElement>('[aria-label="第 1 段英文"]')?.focus());
 }
 async function persist(target:Edit){
  const q=questions.find(x=>x.id===target.questionId);
  if(!q){if(edit===target)edit=null;return;}
  if(!isDirty(target))return;
  const sent=filled(target.paragraphs).map(p=>({...p}));
  saving=true;actionError='';
  try{
   await api.prepAnswer(project.id,target.questionId,target.rev,sent.map(({id,english,chinese})=>({id,english,chinese})));
   saveNote='已保存';
   await load();
   const saved=questions.find(x=>x.id===target.questionId);
   if(edit===target&&saved){
    // New paragraphs get the ids the server gave them, in the order they were sent.
    sent.forEach((p,k)=>{const local=target.paragraphs.find(x=>x.key===p.key);if(local&&!local.id&&saved.answer.paragraphs[k])local.id=saved.answer.paragraphs[k].id;});
    target.rev=saved.answer.rev;
    if(!isDirty(target))edit=null;
   }
  }catch(e){
   actionError=fail(e);
   if(e instanceof ApiError&&(e.status===409||e.status===404)){if(edit===target)edit=null;await load();}
  }finally{saving=false;}
 }
 function saveEdit():Promise<void>{
  if(pause){clearTimeout(pause);pause=null;}
  if(pending){again=true;return pending;}
  const target=edit;if(!target)return Promise.resolve();
  pending=(async()=>{
   try{await persist(target);}finally{pending=null;}
   if(again){again=false;if(edit)await saveEdit();}
  })();
  return pending;
 }
 /** Before a server-side change to an answer: save what was typed, then show the server's answer. */
 async function settle(q:PrepQuestion){await saveEdit();if(edit?.questionId===q.id&&!isDirty(edit))edit=null;}
 // Leaving the page with unsaved typing asks first.
 function beforeUnload(e:BeforeUnloadEvent){if(dirty){e.preventDefault();e.returnValue='';}}

 // What the answer shows: paragraphs (as typed, while editing) with their open suggestions, and
 // suggested new paragraphs in place.
 type Row={kind:'insert';key:string;change:PrepChange}|{kind:'paragraph';key:string;index:number;source:PrepSource;stale:boolean;change?:PrepChange;paragraph?:PrepParagraph};
 function rowsFor(q:PrepQuestion):Row[]{
  const base=answerRows(q),out:Row[]=[];
  const insertRows=base.filter((r):r is Extract<AnswerRow,{kind:'insert'}>=>r.kind==='insert');
  const inserts=(after:string|null):Row[]=>insertRows.filter(r=>(r.change.after??null)===after).map(r=>({kind:'insert',key:r.change.id,change:r.change}));
  if(edit?.questionId!==q.id){
   for(const r of base)out.push(r.kind==='insert'?{kind:'insert',key:r.change.id,change:r.change}:{kind:'paragraph',key:r.paragraph.id,index:q.answer.paragraphs.indexOf(r.paragraph),source:r.paragraph.source,stale:!!r.paragraph.chineseStale,change:r.change,paragraph:r.paragraph});
   return out;
  }
  out.push(...inserts(null));
  edit.paragraphs.forEach((p,i)=>{
   const saved=p.id?q.answer.paragraphs.find(x=>x.id===p.id):undefined;
   const changed=!saved||saved.english!==p.english||saved.chinese!==p.chinese;
   const row=base.find(r=>r.kind==='paragraph'&&!!p.id&&r.paragraph.id===p.id);
   out.push({kind:'paragraph',key:p.key,index:i,source:changed?'manual':saved.source,stale:!!saved?.chineseStale&&!changed,change:row?.change,paragraph:saved});
   if(p.id)out.push(...inserts(p.id));
  });
  const shown=new Set(out.map(r=>r.key));
  out.push(...insertRows.filter(r=>!shown.has(r.change.id)).map(r=>({kind:'insert' as const,key:r.change.id,change:r.change})));
  return out;
 }

 // ---- AI --------------------------------------------------------------------------------------
 async function draft(q:PrepQuestion){
  actionError='';await settle(q);
  try{follow(await api.prepDraft(project.id,q.id),q.id);}catch(e){actionError=fail(e);}
 }
 let messages=$state<Record<string,string>>({});
 async function discuss(q:PrepQuestion,mode:PrepDiscussMode){
  actionError='';await settle(q);
  try{follow(await api.prepDiscuss(project.id,q.id,mode,mode==='revise'?messages[q.id]:undefined),q.id);if(mode==='revise')messages[q.id]='';}
  catch(e){actionError=fail(e);}
 }
 function send(e:SubmitEvent){e.preventDefault();if(selected&&messages[selected.id]?.trim())discuss(selected,'revise');}

 // ---- suggestions -----------------------------------------------------------------------------
 let rewording=$state<{changeId:string;english:string;chinese:string}|null>(null);
 async function decide(q:PrepQuestion,c:PrepChange,action:'accept'|'reject'|'accept-edited'){
  actionError='';await settle(q);
  try{await api.prepChange(project.id,q.id,c.id,action,action==='accept-edited'&&rewording?{english:rewording.english,chinese:rewording.chinese}:undefined);rewording=null;await load();}
  catch(e){actionError=fail(e);await load();}
 }

 // ---- final, versions, export -----------------------------------------------------------------
 async function setFinal(q:PrepQuestion,final:boolean){
  actionError='';await settle(q);
  try{await api.prepFinal(project.id,q.id,final);await load();}catch(e){actionError=fail(e);}
 }
 let versionsOpen=$state(false),preview=$state<number|null>(null);
 async function restore(q:PrepQuestion,rev:number){
  actionError='';
  try{await api.prepRestore(project.id,q.id,rev);versionsOpen=false;await load();}catch(e){actionError=fail(e);}
 }
 let copied=$state(false);
 async function copy(q:PrepQuestion){
  try{await navigator.clipboard.writeText(q.answer.paragraphs.map(p=>p.english).join('\n\n'));copied=true;setTimeout(()=>copied=false,1500);}
  catch{actionError='无法写入剪贴板，请手动选择文字复制。';}
 }
 let menuOpen=$state(false);

 const pageOf=(e:PrepQuestion['evidence'][number])=>e.kind==='reference'&&e.printedPage?'第 '+e.printedPage+' 页':e.pageIndex!==null?'第 '+(e.pageIndex+1)+' 页':'';
 const modeLabel:Record<string,string>={revise:'',concise:'更简洁',chinese:'重写中文','on-topic':'检查是否切题',hints:'只给提示',draft:'起草'};
</script>

<svelte:window onbeforeunload={beforeUnload}/>

<div class="fit">
<div class="prep" class:no-talk={!talkShown} class:phone-answer={!!rest&&!!selected} class:talk-open={talkOpen&&talkShown}>
 <!-- Questions -->
 <aside class="list" aria-label="题目清单">
  <div class="list-head">
   <h1>课前问题</h1>
   {#if view&&(questions.length||groups.length)}<button class="btn btn-quiet" class:on={editing} onclick={()=>editing=!editing} aria-pressed={editing}>{editing?'完成':'编辑'}</button>{/if}
   {#if view?.finding}
    <span class="running" role="status">正在找题…</span><button class="btn btn-quiet" onclick={()=>stop(null)} disabled={!view.finding.jobId}>停止</button>
   {:else}
    <button class="btn" class:btn-primary={!!view&&!questions.length} class:btn-quiet={questions.length>0} class:btn-text={questions.length>0} onclick={find} disabled={!view||!hasBb}>{#if questions.length}<Icon name="spark" size={14}/>{/if}{view?.found?'重新找题':'从课程说明找题'}</button>
   {/if}
  </div>
  {#if jobErrors.find}<p class="note"><ErrorNote text={jobErrors.find}/></p>{:else if findNote&&!view?.finding}<p class="note" role="status">{findNote}</p>{/if}
  {#if view&&!hasBb}
   <p class="note">还没有课程说明。先在<a href={courseHref(project.id,'overview')}>本周页</a>粘贴本周 Blackboard 上的课程说明，再来找题。</p>
  {:else if view?.bbChanged}
   <p class="note warn" role="status">课程说明已变化 · 可重新找题（已有的答案会保留）</p>
  {/if}
  {#if loadError}<p class="note"><ErrorNote text={loadError}/></p>{/if}
  {#if editing}
   {#if actionError}<p class="note"><ErrorNote text={actionError}/></p>{/if}
   <PrepListEditor projectId={project.id} {sections} {order} onsaved={load} onerror={m=>actionError=m} ondeletequestion={q=>planDelete(q)} ondeletegroup={g=>planGroupDelete(g)}/>
  {:else}
  {#each sections as section (section.key)}
   {@const g=section.group}
   <section class="group" aria-label={g?'题组':'其他问题'}>
    {#if g}
     <div class="premise-card">
      <div class="premise-top">
       <span class="tag">前提</span>
       <div class="menu">
        <button class="btn btn-quiet small" onclick={()=>groupMenu=groupMenu===g.id?null:g.id} aria-haspopup="menu" aria-expanded={groupMenu===g.id} aria-label="题组更多操作">⋯</button>
        {#if groupMenu===g.id}
         <div class="menu-list" role="menu" use:flipMenu>
          <button role="menuitem" onclick={()=>{groupMenu=null;premiseEdit={groupId:g.id,text:g.premise};}}>改写前提</button>
          <button role="menuitem" onclick={()=>{groupMenu=null;editReadings(g);}}>指定文献</button>
          <button role="menuitem" class="danger" onclick={()=>{groupMenu=null;planGroupDelete(g);}}>删除题组…</button>
         </div>
        {/if}
       </div>
      </div>
      <p class="premise">{g.premise}</p>
      {#if g.notes.length}<ul class="notes">{#each g.notes as n,ni (ni)}<li>{n}</li>{/each}</ul>{/if}
      {#if g.readings.length}
       <ul class="readings">
        {#each g.readings as r,ri (ri)}
         {@const name=readingName(r)}
         <li>{#if name&&r.sourceId}<a href={readHref(r.sourceId)} title="打开这篇文献">{name}</a>{:else}<span class="missing">{r.text} · 本周没有上传这篇</span>{/if}</li>
        {/each}
       </ul>
      {/if}
      {#if g.premiseEdited}<span class="flag edited">已改</span>{/if}
      {#if g.origin==='extracted'&&!g.found}<span class="flag">原文中找不到</span>{:else if g.origin==='extracted'&&!g.inBb}<span class="flag">介绍里已没有</span>{/if}
     </div>
    {:else if groups.length}
     <h2 class="loose">其他问题</h2>
    {/if}
  <ol>
   {#each section.questions as q,i (q.id)}
    <li>
     <!-- A part's questions are one block (docs/tasks/040-prep-parts.md): its numbers are in the text, and nothing reminds of what is not done. -->
     <button class="item" class:on={selected?.id===q.id} class:block={isBlock(q)} onclick={()=>select(q)} aria-current={selected?.id===q.id?'true':undefined}>
      {#if !isBlock(q)}<span class="num">{q.number||i+1}</span>{/if}
      <span class="qtext">{q.text}</span>
      <span class="meta">
       {#if q.status==='final'}<span class="state final">{statusLabel.final}</span>{/if}
       {#if q.words}<span>{q.words} 词</span>{/if}
       {#each questionFlags(q) as flag (flag)}<span class="flag">{flag}</span>{/each}
       {#if q.running}<span class="running">AI 正在回复</span>{/if}
      </span>
     </button>
    </li>
   {/each}
  </ol>
    {#if g&&!section.questions.length}
     {#if addingTo===g.id}{@render addForm()}{:else}<button class="btn btn-quiet add-btn" onclick={()=>{addingTo=g.id;newText='';}}>＋ 这组加一题</button>{/if}
    {/if}
   </section>
  {/each}
  {/if}
  {#if view&&view.found&&!questions.length&&!groups.length}<p class="note">课程说明里没有找到需要回答的题目。可以手动添加。</p>{/if}
  {#if premiseEdit&&!premiseEdit.groupId}
   <form class="add" onsubmit={savePremise}>
    <textarea bind:value={premiseEdit.text} rows="3" aria-label="新题组的前提" placeholder="前提，例如：Read … and answer the following questions"></textarea>
    <div class="row"><button type="button" class="btn btn-quiet" onclick={()=>premiseEdit=null}>取消</button><button class="btn" disabled={!premiseEdit.text.trim()}>新建题组</button></div>
   </form>
  {/if}
  {#if addingTo===null}{@render addForm()}
  {:else if view}
   <div class="row left add-btn"><button class="btn btn-quiet" onclick={()=>{addingTo=null;newText='';}}>＋ 添加题目</button><button class="btn btn-quiet" onclick={()=>premiseEdit={groupId:null,text:''}}>＋ 新建题组</button></div>
  {/if}
 </aside>

 <!-- Answer -->
 <section class="answer" aria-label="答案">
  <div class="phone-bar">
   <a class="phone-back" href={courseHref(project.id,'prep')}><Icon name="chevron-left" size={16}/>全部题目</a>
   {#if talkShown&&selected}<button class="btn btn-sm" type="button" aria-expanded={talkOpen} onclick={()=>talkOpen=!talkOpen}>和 AI 讨论</button>{/if}
  </div>
  {#if !view}
   <p class="note">{loadError?'':'正在读取…'}</p>
  {:else if !selected}
   <div class="empty">
    <h2>还没有题目</h2>
    <p>点左上角“从课程说明找题”，AI 会从本周课程说明里找出要完成的问题，按部分合成一块（例如 lecture 的几道题一块、seminar 的几道题一块），每句都能在原文里对上。也可以手动添加。</p>
   </div>
  {:else}
   {@const q=selected}
   {@const paras=paragraphsOf(q)}
   {@const g=groupOf(q)}
   {#if g}
    <div class="premise-head" aria-label="这道题的前提">
     <span class="ph-label">题组前提</span>
     <p class="premise">{g.premise}</p>
     {#if g.notes.length}<ul class="notes">{#each g.notes as n,ni (ni)}<li>{n}</li>{/each}</ul>{/if}
     {#if g.readings.length}
      <ul class="readings">
       {#each g.readings as r,ri (ri)}
        {@const name=readingName(r)}
        <li>{#if name&&r.sourceId}<a href={readHref(r.sourceId)}>{name}</a>{:else}<span class="missing">{r.text} · 本周没有上传这篇</span>{/if}</li>
       {/each}
      </ul>
     {/if}
    </div>
   {/if}
   <header class="answer-head">
    <div class="qline">
     {#if renaming}
      <form class="rename" onsubmit={rename}>
       <textarea bind:value={renameText} rows="2" aria-label="题目"></textarea>
       <div class="row"><button type="button" class="btn btn-quiet" onclick={()=>renaming=false}>取消</button><button class="btn" disabled={!renameText.trim()}>保存</button></div>
      </form>
     {:else}
      <h2>{#if q.number}<span class="qnum">{q.number}.</span> {/if}{q.text}</h2>
     {/if}
     {#if q.notes.length}<ul class="notes" aria-label="这道题的说明">{#each q.notes as n,ni (ni)}<li>{n}</li>{/each}</ul>{/if}
     <div class="qmeta">
      {#if q.status==='final'||q.status==='discussing'}<span class="state {q.status}">{statusLabel[q.status]}</span>{/if}
      {#each questionFlags(q) as flag (flag)}<span class="flag">{flag}</span>{/each}
      {#if q.textEdited}<span class="flag edited" title={q.originalText?'原句：'+q.originalText:''}>已改</span>{/if}
      {#if q.origin==='extracted'}<button class="link" onclick={()=>showQuote=!showQuote} aria-expanded={showQuote}>原文</button>{/if}
     </div>
    </div>
    <div class="tools">
     {#if q.answer.paragraphs.length}<span class="words">{wordCount(paras)} 词</span>{/if}
     {#if saving}<span class="saved">正在保存…</span>{:else if dirty&&edit?.questionId===q.id}<span class="saved">未保存</span>{:else if saveNote}<span class="saved">{saveNote}</span>{/if}
     {#if q.versions.length}<button class="btn btn-quiet" onclick={()=>{versionsOpen=true;preview=null;}}>历史版本</button>{/if}
     <div class="menu">
      <button class="btn icon" onclick={()=>menuOpen=!menuOpen} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="这道题更多操作">⋯</button>
      {#if menuOpen}
       <div class="menu-list" role="menu" use:flipMenu>
        <button role="menuitem" onclick={()=>{menuOpen=false;copy(q);}} disabled={!q.answer.paragraphs.length}>复制英文答案</button>
        <a role="menuitem" href={api.prepExportUrl(project.id)} download onclick={()=>menuOpen=false}>导出本周问答（Markdown）</a>
        <button role="menuitem" onclick={()=>{menuOpen=false;renaming=true;renameText=q.text;}} disabled={!!q.running}>改写题目</button>
        {#if neighbour(q,-1)}<button role="menuitem" onclick={()=>{menuOpen=false;move(q,-1);}}>上移</button>{/if}
        {#if neighbour(q,1)}<button role="menuitem" onclick={()=>{menuOpen=false;move(q,1);}}>下移</button>{/if}
        {#each groups.filter(x=>x.id!==q.groupId) as other (other.id)}<button role="menuitem" onclick={()=>{menuOpen=false;moveToGroup(q,other.id);}} disabled={!!q.running}>移到：{premiseShort(other)}</button>{/each}
        {#if q.groupId}<button role="menuitem" onclick={()=>{menuOpen=false;moveToGroup(q,null);}} disabled={!!q.running}>移到：其他问题</button>{/if}
        <button role="menuitem" class="danger" onclick={()=>{menuOpen=false;planDelete();}} disabled={!!q.running}>删除这道题…</button>
       </div>
      {/if}
     </div>
     {#if q.answer.paragraphs.length}
      {#if q.final}<button class="btn" onclick={()=>setFinal(q,false)}>取消定稿</button>
      {:else}<button class="btn btn-primary" onclick={()=>setFinal(q,true)} disabled={q.status==='discussing'||!!q.running} title={q.status==='discussing'?'先处理完 AI 建议':''}>定稿</button>{/if}
     {/if}
    </div>
   </header>
   {#if copied}<p class="note" role="status">已复制英文答案。</p>{/if}
   {#if actionError}<p class="note"><ErrorNote text={actionError}/></p>{/if}
   {#if jobErrors[q.id]}<p class="note"><ErrorNote text={jobErrors[q.id]}/></p>{/if}

   {#if showQuote}
    <blockquote class="bb">
     {#if quote}{quote[0]}<mark>{quote[1]}</mark>{quote[2]}{:else}{view?.courseInfo??project.bbText}<span class="note">（这道题的原句不在现在的课程说明里）</span>{/if}
    </blockquote>
   {/if}

   {#if !q.answer.paragraphs.length&&edit?.questionId!==q.id&&!q.suggestion}
    <div class="start">
     {#if q.running}
      <p class="running" role="status">AI 正在起草…{runningStage(q.id)?' '+runningStage(q.id):''}</p>
     {:else}
      <p>还没有答案。可以让 AI 根据{groupOf(q)?.readings.some(r=>readingName(r))?'指定文献和本周材料':'本周课件和参考文献'}起草，帮你读懂这道题，再一起修改；也可以自己写。</p>
      <div class="row"><button class="btn btn-primary" onclick={()=>draft(q)}>和 AI 一起起草</button><button class="btn" onclick={()=>writeYourself(q)}>自己写</button></div>
     {/if}
    </div>
   {:else}
    <ol class="paras">
     {#each rowsFor(q) as row (row.key)}
      {#if row.kind==='insert'}
       {@render suggestion(q,row.change,null)}
      {:else}
       {@const n=row.index+1}
       <li class="para">
        <span class="source {row.source}" title="这段的来源">{sourceLabel[row.source]}</span>
        <div class="fields">
         <textarea class="en" aria-label="第 {n} 段英文" value={paras[row.index]?.english??''} rows="3" oninput={e=>change(q,row.index,'english',e.currentTarget.value)} onblur={()=>{if(edit)void saveEdit();}} disabled={q.running?.kind==='draft'}></textarea>
         <textarea class="zh" aria-label="第 {n} 段中文" value={paras[row.index]?.chinese??''} rows="2" placeholder="中文对照" oninput={e=>change(q,row.index,'chinese',e.currentTarget.value)} onblur={()=>{if(edit)void saveEdit();}}></textarea>
         {#if row.stale}<small class="stale">只改了英文，中文可能未同步。</small>{/if}
        </div>
        <button class="btn btn-quiet x" class:confirm={confirmPara===q.id+':'+row.index} onclick={()=>removeParagraph(q,row.index)} onblur={()=>confirmPara=''} title="删去这一段" aria-label="删去第 {n} 段">{confirmPara===q.id+':'+row.index?'删去？':'×'}</button>
        {#if row.change}{@render suggestion(q,row.change,row.paragraph??null)}{/if}
       </li>
      {/if}
     {/each}
    </ol>
    <div class="row left"><button class="btn btn-quiet" onclick={()=>addParagraph(q)}>＋ 加一段</button>
     {#if q.answer.paragraphs.length&&!q.running}<button class="btn btn-quiet" onclick={()=>draft(q)} title="新的初稿会作为建议，不会覆盖你的答案">让 AI 重新起草</button>{/if}
    </div>
    {#if q.evidence.length||(q.uncertainty&&q.uncertainty!=='暂无')}
     <section class="evidence">
      <h3>依据 <small>（AI 起草时用到的本周材料）</small></h3>
      {#if q.evidence.length}<ul>{#each q.evidence as e (e.cite)}<li><span class="src">{e.source}{pageOf(e)?' · '+pageOf(e):''}</span>{#if e.use}：{e.use}{/if}</li>{/each}</ul>{/if}
      {#if q.uncertainty&&q.uncertainty!=='暂无'}<p><strong>不确定之处：</strong>{q.uncertainty}</p>{/if}
     </section>
    {/if}
   {/if}
  {/if}
 </section>

 <!-- Discussion -->
 <!-- Shown once the question has an answer or a discussion (C10): before that there is nothing to discuss. -->
 {#if talkShown&&selected}
 <aside class="talk" aria-label="讨论">
  <div class="talk-head"><h2>和 AI 讨论</h2><button class="btn btn-quiet icon talk-close" type="button" aria-label="收起讨论" title="收起" onclick={()=>talkOpen=false}><Icon name="close" size={16}/></button></div>
  {#if selected}
   {@const q=selected}
   <ol class="chat">
    {#each q.chat as m,i (i)}
     <li class={m.role}><span class="who">{m.role==='ai'?'AI':'我'}{m.mode&&modeLabel[m.mode]?' · '+modeLabel[m.mode]:''}</span><p>{m.text}</p></li>
    {:else}
     <li class="hint">{q.answer.paragraphs.length?'写下你想怎么改，AI 的修改会显示在答案里，由你逐处决定。':'先起草或自己写一个答案，再来讨论。'}</li>
    {/each}
   </ol>
   {#if q.running}
    <p class="running" role="status">AI 正在回复…{runningStage(q.id)?' '+runningStage(q.id):''} <button class="btn btn-quiet" onclick={()=>stop(q)}>停止</button></p>
   {/if}
   <div class="quick">
    <button class="btn" onclick={()=>discuss(q,'concise')} disabled={!q.answer.paragraphs.length||!!q.running}>更简洁</button>
    <button class="btn" onclick={()=>discuss(q,'on-topic')} disabled={!q.answer.paragraphs.length||!!q.running}>检查是否切题</button>
    <button class="btn" onclick={()=>discuss(q,'hints')} disabled={!q.answer.paragraphs.length||!!q.running}>只给提示</button>
    {#if q.answer.paragraphs.some(p=>p.chineseStale)}<button class="btn" onclick={()=>discuss(q,'chinese')} disabled={!!q.running}>重写中文</button>{/if}
   </div>
   <form class="say" onsubmit={send}>
    <textarea value={messages[q.id]??''} oninput={e=>messages[q.id]=e.currentTarget.value} rows="3" aria-label="想怎么改" placeholder="想怎么改？例如：多讲讲这个概念在文中的位置；举一个原文的例子" disabled={!q.answer.paragraphs.length}></textarea>
    <button class="btn" disabled={!messages[q.id]?.trim()||!q.answer.paragraphs.length||!!q.running}>发送</button>
   </form>
  {/if}
 </aside>
 {/if}
</div>
</div>

{#snippet addForm()}
 <form class="add" onsubmit={addQuestion}>
  <textarea bind:value={newText} rows="3" aria-label="新题目" placeholder="题目原文"></textarea>
  <div class="row"><button type="button" class="btn btn-quiet" onclick={()=>{addingTo=undefined;newText='';}}>取消</button><button class="btn" disabled={!newText.trim()}>添加</button></div>
 </form>
{/snippet}

{#snippet suggestion(q:PrepQuestion,c:PrepChange,p:{english:string;chinese:string}|null)}
 {@const outdated=changeOutdated(c,q)}
 <div class="suggest {c.kind}" role="group" aria-label="AI 建议：{changeLabel[c.kind]}">
  <span class="label">AI 建议 · {c.chineseOnly?'重写中文':changeLabel[c.kind]}</span>
  {#if c.kind==='replace'&&p&&!c.chineseOnly}
   <p class="en">{#each wordDiff(p.english,c.english||'') as part,i (i)}{#if part.kind==='del'}<del>{part.text}</del>{:else if part.kind==='ins'}<ins>{part.text}</ins>{:else}{part.text}{/if}{/each}</p>
   {#if c.chinese}<p class="zh">{c.chinese}</p>{/if}
  {:else if c.kind==='replace'}
   <p class="zh"><ins>{c.chinese}</ins></p>
  {:else if c.kind==='insert'}
   <p class="en"><ins>{c.english}</ins></p>{#if c.chinese}<p class="zh"><ins>{c.chinese}</ins></p>{/if}
  {:else}
   <p class="en"><del>{p?.english}</del></p>
  {/if}
  {#if outdated}<small class="stale">这段在建议之后被你改过，只能拒绝，或改成你的话再接受。</small>{/if}
  {#if rewording?.changeId===c.id}
   <textarea bind:value={rewording.english} rows="3" aria-label="改成我的话（英文）"></textarea>
   <textarea bind:value={rewording.chinese} rows="2" aria-label="改成我的话（中文）"></textarea>
   <div class="row"><button class="btn btn-quiet" onclick={()=>rewording=null}>取消</button><button class="btn" onclick={()=>decide(q,c,'accept-edited')} disabled={!rewording.english.trim()}>确认接受</button></div>
  {:else}
   <div class="row">
    <button class="btn" onclick={()=>decide(q,c,'accept')} disabled={outdated}>接受</button>
    <button class="btn" onclick={()=>decide(q,c,'reject')}>拒绝</button>
    {#if c.kind!=='delete'}<button class="btn btn-quiet" onclick={()=>rewording={changeId:c.id,english:c.english||'',chinese:c.chinese||''}}>改成我的话再接受</button>{/if}
   </div>
  {/if}
 </div>
{/snippet}

{#if versionsOpen&&selected}
 {@const q=selected}
 <Modal title="历史版本" wide closeLabel="关闭" onclose={()=>versionsOpen=false}>
  <ol class="versions">
   {#each q.versions as v,i (v.rev)}
    <li>
     <div class="vhead">
      <button class="link" onclick={()=>preview=preview===v.rev?null:v.rev} aria-expanded={preview===v.rev}>版本 {i+1} · {versionLabel[v.why]||v.why}</button>
      <span class="time">{formatTime(v.at)} · {wordCount(v.paragraphs)} 词</span>
      {#if v.rev===q.answer.rev}<span class="current">当前</span>{:else}<button class="btn" onclick={()=>restore(q,v.rev)}>退回到这个版本</button>{/if}
     </div>
     {#if preview===v.rev}<div class="vbody">{#each v.paragraphs as p (p.id)}<p>{p.english}</p>{/each}</div>{/if}
    </li>
   {/each}
  </ol>
 </Modal>
{/if}

{#if premiseEdit?.groupId}
 <Modal title="改写前提" onclose={()=>premiseEdit=null}>
  <form id="premise-form" onsubmit={savePremise}><textarea bind:value={premiseEdit.text} rows="4" aria-label="前提"></textarea></form>
  {#snippet actions()}<button class="btn" form="premise-form" disabled={!premiseEdit?.text.trim()}>保存</button>{/snippet}
 </Modal>
{/if}

{#if readingsEdit}
 <Modal title="指定文献" onclose={()=>readingsEdit=null}>
  <p class="quoted">{readingsEdit.group.premise}</p>
  {#if view?.readings.length}
   <fieldset class="pick"><legend>本周的参考文献</legend>
    {#each view.readings as r (r.sourceId)}
     <label><input type="checkbox" value={r.sourceId} bind:group={readingsEdit.chosen}/> {r.name}</label>
    {/each}
   </fieldset>
  {:else}<p class="note">本周还没有上传参考文献。</p>{/if}
  {#if readingsEdit.other.length}
   <ul class="readings">{#each readingsEdit.other as r,ri (ri)}<li><span class="missing">{r.text} · 本周没有上传这篇</span> <button class="link" onclick={()=>readingsEdit&&(readingsEdit.other=readingsEdit.other.filter((_,k)=>k!==ri))}>去掉</button></li>{/each}</ul>
  {/if}
  {#snippet actions()}<button class="btn" onclick={saveReadings}>保存</button>{/snippet}
 </Modal>
{/if}

{#if groupDeleting}
 <Modal title="删除题组" onclose={()=>groupDeleting=null} busy={deleteBusy}>
  <p>删除这个前提。{groupDeleting.questions?`它下面的 ${groupDeleting.questions} 道题${groupDeleting.answered?`（${groupDeleting.answered} 道有答案）`:''}会移到“其他问题”，答案、版本和讨论都不动。`:''}课程说明本身不会改动。</p>
  <p class="quoted">{groupDeleting.premise}</p>
  {#snippet actions()}<button class="btn btn-danger" onclick={deleteGroup} disabled={deleteBusy}>{deleteBusy?'正在删除…':'删除题组'}</button>{/snippet}
 </Modal>
{/if}

{#if deleting}
 <Modal title="删除这道题" onclose={()=>deleting=null} busy={deleteBusy}>
  <p>将永久删除这道题{deleting.paragraphs?`、它的答案（${deleting.paragraphs} 段）`:''}{deleting.versions?`、${deleting.versions} 个历史版本`:''}{deleting.chat?`和 ${deleting.chat} 条讨论`:''}。课程说明本身不会改动。</p>
  <p class="quoted">{deleting.text}</p>
  {#snippet actions()}<button class="btn btn-danger" onclick={confirmDelete} disabled={deleteBusy}>{deleteBusy?'正在删除…':'删除'}</button>{/snippet}
 </Modal>
{/if}

<style>
 /* Columns follow the workspace width, not the window: a side panel (我的笔记, 提问) narrows the workspace. */
 .fit{height:100%;min-height:0;container-type:inline-size;}
 .prep{display:grid;grid-template-columns:280px minmax(0,1fr) 320px;height:100%;min-height:0;}
 .prep.no-talk{grid-template-columns:280px minmax(0,1fr);}
 .list,.talk{display:flex;flex-direction:column;min-height:0;overflow:auto;background:var(--paper-50);}
 .list{border-right:1px solid var(--line);}
 .talk{border-left:1px solid var(--line);padding:var(--space-4);gap:var(--space-3);}
 .answer{overflow:auto;padding:var(--space-5) var(--space-6) 64px;min-width:0;}
 .answer>:global(*){max-width:680px;margin-left:auto;margin-right:auto;}
 @container (max-width:1100px){
  .prep{grid-template-columns:240px minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto;}
  .list{grid-row:1 / span 2;}
  .talk{border-left:0;border-top:1px solid var(--line);max-height:45vh;}
  .prep.no-talk{grid-template-columns:240px minmax(0,1fr);}
 }
 @container (max-width:700px){
  .prep{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto;}
  .list{grid-row:auto;max-height:30vh;border-right:0;border-bottom:1px solid var(--line);}
  .prep.no-talk{grid-template-columns:minmax(0,1fr);}
 }
 .phone-bar,.talk-close{display:none;}
 .talk-head{display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);}
 @container (max-width:600px){
  .prep,.prep.no-talk{position:relative;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);}
  .list{grid-row:auto;max-height:none;border:0;}
  .prep:not(.phone-answer)>.answer,.prep.phone-answer>.list,.talk{display:none;}
  .answer{padding:var(--space-3) var(--space-4) 64px;}
  .phone-bar{display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);margin-bottom:var(--space-3);}
  .phone-back{display:inline-flex;align-items:center;gap:4px;color:var(--accent-strong);font-size:var(--text-sm);font-weight:var(--weight-medium);}
  .prep.talk-open>.talk{display:flex;position:absolute;left:0;right:0;bottom:0;z-index:6;max-height:78%;border:1px solid var(--line);border-radius:var(--radius-lg) var(--radius-lg) 0 0;background:var(--bg-raised);box-shadow:var(--shadow-panel);}
  .talk-close{display:inline-flex;}
  .paras>.para{grid-template-columns:minmax(0,1fr) 32px;padding:var(--space-3);}
  .paras>.para>.source{grid-column:1;grid-row:1;justify-self:start;}
  .paras>.para>.x{grid-column:2;grid-row:1;}
  .paras>.para>.fields,.paras>.para>.suggest{grid-column:1 / -1;}
 }
 /* A title inside a 56px workspace toolbar is toolbar text: the interface face, like the controls beside it. */
 h1{font-family:var(--font-ui);font-size:var(--text-md);font-weight:var(--weight-heavy);}
 h2{font-size:var(--text-lg);}
 .talk h2{font-size:var(--text-md);}
 h3{font-size:var(--text-sm);margin:0 0 var(--space-1);}
 .list-head{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2);min-height:56px;padding:var(--space-2) var(--space-3) var(--space-2) var(--space-4);border-bottom:1px solid var(--line);}
 .list-head h1{margin-right:auto;white-space:nowrap;}
 .list-head>.btn:last-child:not(.btn-text){flex:1 0 auto;}
 .list ol{list-style:none;margin:0;padding:var(--space-2);display:flex;flex-direction:column;gap:var(--space-1);}
 .item.block{grid-template-columns:minmax(0,1fr);padding-left:var(--space-3);}
 .item.block .qtext{white-space:pre-line;-webkit-line-clamp:12;line-clamp:12;}
 .item{position:relative;display:grid;grid-template-columns:22px minmax(0,1fr);gap:4px var(--space-2);width:100%;text-align:left;padding:10px var(--space-3) 10px var(--space-2);border:1px solid transparent;border-radius:var(--radius-control);background:transparent;transition:background var(--ease);}
 .item:hover{background:var(--bg-hover);}
 .item.on{background:var(--bg-raised);}
 .item.on::before{content:"";position:absolute;left:4px;top:10px;bottom:10px;width:2px;border-radius:0 2px 2px 0;background:var(--accent);}
 .num{grid-row:span 2;color:var(--fg-subtle);font-size:var(--text-sm);font-weight:var(--weight-bold);text-align:right;}
 .qtext{font-size:var(--text-sm);font-weight:var(--weight-bold);line-height:1.5;display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;}
 .meta,.qmeta{display:flex;flex-wrap:wrap;gap:var(--space-1) var(--space-2);align-items:center;font-size:var(--text-xs);color:var(--fg-muted);}
 .state{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--radius-pill);font-weight:var(--weight-bold);}
 .state.unanswered{color:var(--status-idle-fg);background:var(--status-idle-bg);}
 .state.draft{color:var(--status-running-fg);background:var(--status-running-bg);}
 .state.discussing{color:var(--kind-analysis);background:var(--status-stale-bg);}
 .state.final{color:var(--status-done-fg);background:var(--status-done-bg);}
 .flag{color:var(--status-stopped-fg);}
 .flag.edited{color:var(--status-running-fg);}
 .list-head .btn.on{background:var(--sand-200);}
 .running{color:var(--status-running-fg);font-size:var(--text-sm);}
 .note{margin:var(--space-2) var(--space-3);font-size:var(--text-sm);color:var(--fg-muted);}
 .answer .note{margin:var(--space-2) 0;}
 .warn{color:var(--status-stopped-fg);}
 .add{padding:0 var(--space-3) var(--space-3);display:flex;flex-direction:column;gap:var(--space-2);}
 .add-btn{margin:0 var(--space-3) var(--space-3);align-self:flex-start;}
 .row{display:flex;gap:var(--space-2);justify-content:flex-end;align-items:center;flex-wrap:wrap;}
 .row.left{justify-content:flex-start;margin-top:var(--space-2);}
 textarea{width:100%;resize:none;field-sizing:content;min-height:4.5em;max-height:40vh;font-size:var(--text-sm);}
 .answer-head{display:flex;flex-wrap:wrap;gap:var(--space-3);align-items:center;margin-bottom:var(--space-4);padding-bottom:var(--space-4);border-bottom:1px solid var(--line);}
 .qline{flex:1 1 100%;min-width:0;display:flex;flex-direction:column;gap:var(--space-2);}
 .qline h2{font-size:var(--text-xl);font-weight:var(--weight-heavy);line-height:1.4;white-space:pre-wrap;}
 .rename{display:flex;flex-direction:column;gap:var(--space-2);}
 .tools{display:flex;align-items:center;gap:var(--space-2);margin-left:auto;}
 .words,.saved{font-size:var(--text-xs);color:var(--fg-muted);}
 .link:hover:not(:disabled){text-decoration:underline;}
 .link{border:0;background:none;padding:0;color:var(--accent);font-size:var(--text-xs);text-decoration:none;font-weight:var(--weight-medium);}
 .bb{margin:0 0 var(--space-3);padding:var(--space-3);border-left:3px solid var(--kind-original);background:var(--bg-surface);white-space:pre-wrap;font-size:var(--text-sm);color:var(--fg-muted);max-height:240px;overflow:auto;}
 mark{background:var(--status-stopped-bg);color:var(--fg);}
 .start,.empty{max-width:560px;margin:var(--space-5) auto;text-align:center;color:var(--fg-muted);}
 .start .row{justify-content:center;}
 .paras{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;background:var(--bg-raised);border:1px solid var(--line);border-radius:var(--radius-md);box-shadow:var(--shadow-card);overflow:hidden;}
 .para{display:grid;grid-template-columns:72px minmax(0,1fr) 32px;gap:var(--space-3);align-items:start;padding:var(--space-4) var(--space-3) var(--space-4) var(--space-4);border-bottom:1px solid var(--line);}
 .paras>:last-child{border-bottom:0;}
 .para>.suggest{grid-column:2 / span 2;}
 .source{justify-self:start;margin-top:6px;padding:0 8px;height:22px;display:inline-flex;align-items:center;border-radius:var(--radius-pill);background:var(--paper-200);font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--fg-muted);}
 .source.ai_generated,.source.ai_revised{color:var(--kind-analysis);background:var(--accent-soft);}
 .source.manual{color:var(--fg);}
 .fields{display:flex;flex-direction:column;gap:var(--space-1);}
 .en{font-family:var(--font-reading);font-size:var(--text-reading);font-weight:var(--weight-reading);line-height:1.7;}
 /* Boxes grow with their text where the browser supports it. */
 .fields textarea{resize:none;field-sizing:content;min-height:2.4em;border-color:transparent;background:transparent;padding:4px 8px;margin-left:-8px;width:calc(100% + 8px);border-radius:var(--radius-sm);}
 .fields textarea:hover:not(:focus){background:var(--bg-hover);border-color:transparent;}
 .fields textarea:focus{background:var(--bg-raised);}
 del+ins,ins+del{margin-left:2px;}
 .zh{font-family:var(--font-reading);font-size:var(--text-reading);font-weight:var(--weight-reading);line-height:1.7;color:var(--fg-secondary);}
 textarea.zh{font-size:var(--text-md);line-height:1.6;}
 .fields{gap:6px;}
 .stale{color:var(--status-stopped-fg);font-size:var(--text-xs);}
 .x{min-width:32px;padding:0 6px;justify-content:center;color:var(--fg-subtle);}
 .x.confirm{color:var(--status-failed-fg);background:var(--status-failed-bg);}
 .suggest{border:1px dashed var(--kind-analysis);border-radius:var(--radius-sm);padding:var(--space-2) var(--space-3);background:var(--status-stale-bg);display:flex;flex-direction:column;gap:var(--space-1);}
 .paras>.suggest{margin:var(--space-3) var(--space-4) var(--space-3) 104px;}
 .suggest .label{font-size:var(--text-xs);color:var(--kind-analysis);font-weight:var(--weight-medium);}
 .suggest p{margin:0;white-space:pre-wrap;}
 .suggest .row{justify-content:flex-start;}
 del{color:var(--status-failed-fg);text-decoration:line-through;}
 ins{text-decoration:none;background:var(--status-done-bg);color:var(--status-done-fg);}
 .evidence{margin-top:var(--space-5);padding-top:var(--space-3);border-top:1px solid var(--line);font-size:var(--text-sm);}
 .evidence ul{margin:0;padding-left:var(--space-4);}
 .evidence small{color:var(--fg-muted);font-weight:var(--weight-regular);}
 .src{color:var(--kind-original);font-weight:var(--weight-medium);}
 .chat{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--space-2);flex:1;overflow:auto;min-height:80px;}
 .chat li{font-size:var(--text-sm);}
 .chat p{margin:2px 0 0;white-space:pre-wrap;}
 .chat .who{font-size:var(--text-xs);color:var(--fg-muted);}
 .chat .ai{padding:var(--space-2) var(--space-3);border-radius:var(--radius-control);background:var(--accent-soft);}
 .chat .user{align-self:flex-end;max-width:90%;padding:var(--space-2) var(--space-3);border-radius:var(--radius-control);background:var(--bg-raised);border:1px solid var(--line);}
 .chat .hint{padding:var(--space-3);border:1px dashed var(--line-strong);border-radius:var(--radius-control);color:var(--fg-muted);font-size:var(--text-sm);line-height:1.6;text-wrap:pretty;}
 .quick{display:flex;flex-wrap:wrap;gap:var(--space-1);}
 .quick .btn{height:var(--control-sm);padding:0 12px;border-radius:var(--radius-pill);font-size:var(--text-xs);box-shadow:none;}
 .say{display:flex;flex-direction:column;gap:var(--space-2);align-items:flex-end;padding-top:var(--space-3);border-top:1px solid var(--line);}
 .menu{position:relative;}
 .danger{color:var(--status-failed-fg)!important;}
 .versions{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--space-2);}
 .vhead{display:flex;align-items:center;gap:var(--space-3);}
 .vhead .link{font-size:var(--text-sm);}
 .time{color:var(--fg-muted);font-size:var(--text-xs);margin-right:auto;}
 .current{font-size:var(--text-xs);color:var(--status-done-fg);}
 .vbody{padding:var(--space-2) var(--space-3);font-family:var(--font-reading);font-weight:var(--weight-reading);border-left:2px solid var(--line-strong);}
 .quoted{font-family:var(--font-reading);font-weight:var(--weight-reading);color:var(--fg-muted);}
 .group{border-bottom:1px solid var(--line);padding-bottom:var(--space-1);}
 .premise-card{margin:var(--space-3) var(--space-2) 0;padding:var(--space-2) var(--space-3);display:flex;flex-direction:column;gap:var(--space-1);}
 .premise-top{display:flex;align-items:center;gap:var(--space-2);}
 .premise-top .menu{margin-left:auto;}
 .small{min-height:0;padding:0 var(--space-2);}
 .tag{align-self:flex-start;width:max-content;display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--radius-pill);background:var(--paper-200);font-size:var(--text-xs);color:var(--fg-muted);font-weight:var(--weight-bold);}
 .premise{margin:0;font-family:var(--font-reading);font-weight:var(--weight-reading);font-size:var(--text-sm);line-height:1.5;white-space:pre-wrap;}
 .premise-card .premise{color:var(--fg-muted);display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
 .readings{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:var(--space-1) var(--space-2);font-size:var(--text-xs);}
 .readings a{color:var(--kind-original);}
 .missing{color:var(--status-stopped-fg);}
 .loose{font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--fg-muted);margin:var(--space-4) var(--space-4) 0;}
 .premise-head{margin:0 0 var(--space-4);padding:var(--space-3) var(--space-4);border:1px solid var(--line);border-radius:var(--radius-control);background:var(--paper-50);display:flex;flex-direction:column;gap:var(--space-1);}
 .premise-head .premise{font-size:var(--text-md);}
 .ph-label{font-size:var(--text-xs);font-weight:var(--weight-medium);color:var(--fg-subtle);}
 .notes{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;font-size:var(--text-xs);color:var(--fg-muted);font-family:var(--font-reading);font-weight:var(--weight-reading);}
 .notes li::before{content:'说明 · ';color:var(--kind-original);font-family:var(--font-ui);}
 .premise-head .notes{font-size:var(--text-sm);}
 .qnum{color:var(--fg-muted);margin-right:.3em;}
 .pick{border:0;padding:0;margin:var(--space-2) 0;display:flex;flex-direction:column;gap:var(--space-1);}
 .pick legend{font-size:var(--text-sm);color:var(--fg-muted);margin-bottom:var(--space-1);}
</style>
