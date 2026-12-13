<script lang="ts">
 // A course page (card 029): its weeks as cards, newest first, each in three parts (课前 · 课中 ·
 // 课后) with one next step. "添加一周" opens the course list's dialog (week after the last one).
 import {store} from '../../lib/store.svelte';
 import {courseHref} from '../../lib/router.svelte';
 import {courseActions} from '../../lib/course-actions.svelte';
 import {MAX_WEEK,weekTopic} from '../../lib/courses';
 import {weekStages,weekClassDay,lastClassDate,dayText,stageNames,stageWord,type StageName,type StageWeek} from '../../lib/week-stages';

 let {courseId}:{courseId:string}=$props();
 const course=$derived(store.courses.find(c=>c.id===courseId)??null);
 const weeks=$derived((store.projects as StageWeek[]).filter(w=>w.courseId===courseId)
  .sort((a,b)=>(b.week??0)-(a.week??0)||String(b.created||'').localeCompare(String(a.created||''))));
 const cards=$derived(weeks.map(w=>({week:w,stages:weekStages(w)})));
 const isDone=(s:ReturnType<typeof weekStages>)=>s.pre.kind==='done'&&s.inClass.kind==='done'&&s.post.kind==='done';
 const isIdle=(s:ReturnType<typeof weekStages>)=>s.pre.kind==='idle'&&s.inClass.kind==='idle'&&s.post.kind==='idle';

 let filter=$state<'all'|'open'|'done'>('all');
 const shown=$derived(cards.filter(c=>filter==='all'||(filter==='done')===isDone(c.stages)));
 const lastClass=$derived(lastClassDate(weeks));
 // The week the add dialog will pick: after the last one, else the first free one (as the course list).
 const nextWeek=$derived.by(()=>{
  const used=new Set(weeks.map(w=>w.week).filter(Boolean));let n=Math.max(0,...used as Set<number>)+1;
  if(n>MAX_WEEK){n=1;while(used.has(n)&&n<=MAX_WEEK)n++;}
  return n;
 });
 const parts:StageName[]=['pre','inClass','post'];
</script>

{#if !course}
 <section class="message">
  {#if store.loaded}<h1>找不到这门课程</h1><p>它可能已被删除。</p>{:else}<p class="muted">正在打开课程…</p>{/if}
 </section>
{:else}
 <div class="course" role="region" aria-label={'课程 '+course.name}>
  <header class="head">
   <span class="badge" aria-hidden="true">{Array.from(course.name)[0]}</span>
   <div class="title">
    <h1>{course.name}</h1>
    <p>{weeks.length} 周{lastClass?' · 上一节课 '+dayText(lastClass):''}</p>
   </div>
   <button class="btn btn-primary btn-lg" onclick={()=>courseActions.addWeek(course.id)}>添加一周</button>
  </header>

  <div class="bar">
   <div class="seg" role="group" aria-label="筛选周">
    <button aria-pressed={filter==='all'} onclick={()=>filter='all'}>全部周</button>
    <button aria-pressed={filter==='open'} onclick={()=>filter='open'}>未完成</button>
    <button aria-pressed={filter==='done'} onclick={()=>filter='done'}>已完成</button>
   </div>
   <small>每张卡片分三段：课前 · 课中 · 课后</small>
  </div>

  <div class="grid">
   {#each shown as {week,stages} (week.id)}
    <a class="card card-hover week" href={courseHref(week.id)}>
     <div class="top">
      <span class="wk">{week.week?'W'+week.week:'—'}</span>
      {#if weekClassDay(week)}<span class="date">{dayText(weekClassDay(week)!)}</span>{/if}
      <span class="chip" class:done={isDone(stages)} class:running={!isDone(stages)&&!isIdle(stages)}>{isDone(stages)?'已完成':isIdle(stages)?'未开始':'进行中'}</span>
     </div>
     <h2>{weekTopic(week,course.name)||'第 '+week.week+' 周'}</h2>
     <ul class="parts">
      {#each parts as p (p)}
       <li class={stages[p].kind}><i aria-hidden="true"></i><span class="name">{stageNames[p]}</span><span>{stages[p].text}</span><span class="visually-hidden">（{stageWord[stages[p].kind]}）</span></li>
      {/each}
     </ul>
     <p class="next">{stages.next?'下一步：'+stages.next.text:'这一周都完成了'}</p>
    </a>
   {/each}
   {#if filter!=='done'&&nextWeek<=MAX_WEEK}
    <button class="add" onclick={()=>courseActions.addWeek(course.id)}>
     <strong>＋ 添加第 {nextWeek} 周</strong>
     <small>可以给这一周起个名字</small>
    </button>
   {/if}
  </div>
 </div>
{/if}

<style>
 .course{max-width:var(--page-wide);margin:0 auto;padding:var(--space-6) var(--space-6) 56px;display:flex;flex-direction:column;gap:var(--space-4);}
 .message{max-width:560px;margin:var(--space-6) auto;}
 .muted{color:var(--fg-muted);}
 .head{display:flex;align-items:center;gap:var(--space-4);}
 .badge{display:grid;place-items:center;width:48px;height:48px;border-radius:var(--radius-md);background:var(--accent-soft);color:var(--accent-strong);font-size:var(--text-xl);font-weight:var(--weight-heavy);}
 .title{flex:1;min-width:0;}
 .title h1{margin:0;font-size:var(--text-2xl);}
 .title p{margin:2px 0 0;color:var(--fg-muted);font-size:var(--text-sm);}
 .bar{display:flex;align-items:center;justify-content:space-between;gap:var(--space-3);flex-wrap:wrap;}
 .bar small{color:var(--fg-muted);font-size:var(--text-xs);}
 .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:var(--space-4);}
 .week{display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-4);color:var(--fg);text-decoration:none;}
 .top{display:flex;align-items:center;gap:var(--space-2);}
 .wk{font-weight:var(--weight-heavy);color:var(--accent-strong);}
 .date{font-size:var(--text-xs);color:var(--fg-muted);}
 .top .chip{margin-left:auto;}
 .chip.done{background:var(--status-done-bg);color:var(--status-done-fg);}
 .chip.running{background:var(--status-running-bg);color:var(--status-running-fg);}
 .week h2{margin:0;font-size:var(--text-lg);}
 .parts{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:var(--text-sm);}
 .parts li{display:grid;grid-template-columns:10px 3em 1fr;align-items:center;gap:var(--space-2);color:var(--fg-muted);}
 .parts i{width:10px;height:10px;border-radius:50%;background:var(--line-strong);}
 .parts li.done i{background:var(--progress-done);}
 .parts li.running i{background:var(--progress-running);}
 .parts li.failed i{background:var(--status-failed-fg);}
 .parts li.failed{color:var(--status-failed-fg);}
 .parts .name{color:var(--fg);font-weight:var(--weight-medium);}
 .next{margin:var(--space-1) 0 0;padding-top:var(--space-2);border-top:1px solid var(--line);font-size:var(--text-sm);color:var(--accent-strong);font-weight:var(--weight-medium);}
 .add{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--space-1);min-height:180px;border:1px dashed var(--line-strong);border-radius:var(--radius-md);background:transparent;color:var(--fg-muted);cursor:pointer;transition:border-color var(--ease),color var(--ease);}
 .add:hover{border-color:var(--accent-line);color:var(--accent-strong);}
 .add small{font-size:var(--text-xs);}
</style>
