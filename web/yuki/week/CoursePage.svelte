<script lang="ts">
 import Cover from '../Cover.svelte';
 import Icon from '../../src/components/Icon.svelte';
 import {store} from '../../src/lib/store.svelte';
 import {courseHref} from '../../src/lib/router.svelte';
 import {courseActions} from '../../src/lib/course-actions.svelte';
 import {MAX_WEEK} from '../../src/lib/courses';
 import {weekStages,weekClassDay,lastClassDate,dayText,stageNames,stageWord,type StageName} from '../../src/lib/week-stages';

 let {courseId}:{courseId:string}=$props();
 const parts:StageName[]=['pre','inClass','post'];
 const course=$derived(store.courses.find(c=>c.id===courseId));
 const weeks=$derived(store.projects.filter(w=>w.courseId===courseId)
  .sort((a,b)=>(b.week??0)-(a.week??0)||String(b.created||'').localeCompare(String(a.created||''))));
 const entries=$derived(weeks.map(week=>{
  const stages=weekStages(week);
  const done=parts.every(p=>stages[p].kind==='done');
  return {week,stages,done,day:weekClassDay(week)};
 }));
 const complete=$derived(entries.filter(e=>e.done).length);
 let filter=$state<'all'|'open'|'done'>('all');
 const shown=$derived(entries.filter(e=>filter==='all'||(filter==='done')===e.done));
 const lastClass=$derived(lastClassDate(weeks));
 const nextWeek=$derived.by(()=>{
  const used=new Set(weeks.map(w=>w.week??0));
  let n=Math.max(0,...used)+1;
  if(n>MAX_WEEK){n=1;while(used.has(n))n++;}
  return n;
 });
</script>

{#if !course}
 <section class="message">
  {#if store.loaded}<h1>找不到这门课程</h1><a href="#/">回到书桌</a>{:else}<p>正在打开课程…</p>{/if}
 </section>
{:else}
 <div class="course" role="region" aria-label={'课程 '+course.name}>
  <header>
   <div class="volume"><Cover id={course.id}/></div>
   <div class="title">
    <a href="#/">书桌</a><span class="separator">/</span>课程目录
    <h1>{course.name}</h1>
    <span>共 {weeks.length} 周 · 已完成 {complete} 周{lastClass?' · 上一节课 '+dayText(lastClass):''}</span>
   </div>
   <button class="btn btn-primary btn-lg" onclick={()=>courseActions.addWeek(course.id)}><Icon name="plus" size={16}/>添加一周</button>
  </header>

  <div class="filters" role="group" aria-label="筛选周">
   <button aria-pressed={filter==='all'} onclick={()=>filter='all'}>全部周</button>
   <button aria-pressed={filter==='open'} onclick={()=>filter='open'}>未完成</button>
   <button aria-pressed={filter==='done'} onclick={()=>filter='done'}>已完成</button>
   <span aria-live="polite">{shown.length} 周</span>
  </div>
  {#each shown as {week,stages,done,day} (week.id)}
   <a class="entry" href={courseHref(week.id)}>
    <div class="number">
     {#if week.week}<span class="visually-hidden">第</span>{String(week.week).padStart(2,'0')}<span class="visually-hidden">周</span>{:else}—{/if}
    </div>
    <div class="subject">
     <h2>{week.name}</h2>
     <small>{#if day}<time datetime={day}>{dayText(day)}</time> · {/if}{done?'已完成':stages.next?'下一步 · '+stages.next.text:'暂无待办'}</small>
    </div>
    <ul>
     {#each parts as p (p)}
      <li class={stages[p].kind}>
       <strong>{stageNames[p]}<span class="visually-hidden">（{stageWord[stages[p].kind]}）</span></strong>
       {stages[p].text}
      </li>
     {/each}
    </ul>
    <span class="arrow" aria-hidden="true">→</span>
   </a>
  {:else}
   <p class="empty">{!weeks.length?'添加第一周，开始整理这门课的材料。':filter==='done'?'还没有已完成的周':'所有周都已完成。'}</p>
  {/each}
  {#if filter!=='done'&&nextWeek<=MAX_WEEK&&weeks.length}
   <button class="add" onclick={()=>courseActions.addWeek(course.id)}><Icon name="plus" size={16}/>添加第 {nextWeek} 周</button>
  {/if}
 </div>
{/if}

<style>
 .course,.message{max-width:calc(var(--y-limit) + 2 * var(--y-gutter));margin:auto;padding:clamp(16px,3vw,38px) var(--y-gutter);container:course/inline-size;overflow-wrap:anywhere;}
 header,.filters,.add{display:flex;align-items:center;gap:var(--space-4);flex-wrap:wrap;}
 .volume{--cover:74px;display:flex;margin-right:8px}
 header{justify-content:space-between;margin-bottom:var(--space-6);}
 .title,.filters,.entry small,li,.empty,.message{font-size:var(--text-xs);color:var(--fg-muted);}
 .title{flex:1 1 260px;min-width:0;}
 .separator{margin-inline:var(--space-3);color:var(--fg-subtle);}
 a{text-decoration:none;}
 .title a:hover,.add:hover{text-decoration:underline;text-underline-offset:4px;}
 h1,h2{font-family:var(--font-serif);line-height:1.4;letter-spacing:-.02em;}
 h1{font-size:clamp(28px,4cqw,40px);font-weight:var(--weight-medium);margin:var(--space-2) 0;}
 h2{font-size:var(--text-xl);font-weight:var(--weight-bold);margin-bottom:6px;}
 .filters{border-bottom:1px solid var(--line-strong);gap:clamp(12px,3cqw,34px);}
 .filters span{margin-left:auto;}
 .filters button,.add{background:none;border:0;padding:var(--space-3) 0;font-size:var(--text-sm);}
 .filters button{border-bottom:2px solid transparent;margin-bottom:-1px;}
 .filters button:hover,.filters button[aria-pressed=true]{color:var(--accent);}
 .filters button[aria-pressed=true]{border-bottom-color:currentColor;font-weight:var(--weight-bold);}
 .entry{display:grid;grid-template-columns:56px minmax(0,1fr) minmax(0,1.25fr) 24px;align-items:center;gap:var(--space-4);padding:var(--space-5) 0;border-bottom:1px solid var(--line);transition:background var(--ease);}
 .entry:hover{background:var(--accent-soft);}
 .entry:hover h2,.add,.number,.arrow{color:var(--accent);}
 .number{font:italic 30px/1.2 Georgia,var(--font-serif);text-align:center;}
 .arrow{font-size:var(--text-xl);}
 ul{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-3);list-style:none;padding:0;margin:0;}
 li strong{display:block;color:var(--fg);font-weight:var(--weight-medium);margin-bottom:3px;}
 li strong::before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:7px;border:1px solid var(--line-strong);}
 .done strong::before{background:var(--accent);border-color:var(--accent);}
 .running strong::before{background:linear-gradient(to right,var(--accent) 50%,transparent 50%);border-color:var(--accent);}
 .failed strong::before{background:var(--status-failed-fg);border-color:var(--status-failed-fg);}
 .failed{color:var(--status-failed-fg);}
 .add{gap:var(--space-2);margin:var(--space-2) auto;}
 .empty{text-align:center;padding-block:var(--space-6);}
 @container course (max-width:780px){
  .entry{grid-template-columns:36px 1fr 24px;gap:var(--space-3);}
  .number{font-size:24px;}
  ul{grid-row:2;grid-column:2/-1;}
 }
 @container course (max-width:480px){
  .volume{--cover:45px;margin-right:0}
  .title{flex-basis:160px}
  ul{grid-column:1/-1;}
  h2{font-size:var(--text-lg);}
 }
</style>
