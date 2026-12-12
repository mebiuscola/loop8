<script lang="ts">
 // The home page (card 029): every course at a glance. The app opens here (user decision 2026-12-06).
 // Next class with a countdown, this week's work in three columns (课前 / 课中 / 课后), where reading
 // left off, and the semester loop: each course a row, each week one cell in three parts.
 import {store} from '../../lib/store.svelte';
 import {router,courseHref,coursePageHref} from '../../lib/router.svelte';
 import {groupWeeks,weekLabel} from '../../lib/courses';
 import {weekStages,nextClass,currentWeeks,countdown,dayText,today,stageNames,stageWord,type StageName,type StageWeek,type Todo} from '../../lib/week-stages';

 const weeks=$derived(store.projects as StageWeek[]);
 const courseName=(id?:string)=>store.courses.find(c=>c.id===id)?.name||'未归类';
 const stagesOf=$derived(new Map(weeks.map(w=>[w.id,weekStages(w,now)])));

 // Today, refreshed every minute and when the window comes back, so countdowns follow midnight.
 let now=$state(new Date());
 $effect(()=>{
  const tick=()=>{const d=new Date();if(d.toDateString()!==now.toDateString())now=d;};
  const timer=setInterval(tick,60000);addEventListener('visibilitychange',tick);
  return ()=>{clearInterval(timer);removeEventListener('visibilitychange',tick);};
 });
 const dateLine=$derived(dayText(today(now)).replace(/^(\d+ 月 \d+ 日) /,'$1 · '));

 const upcoming=$derived(nextClass(weeks,now));
 const upcomingStages=$derived(upcoming?stagesOf.get(upcoming.week.id)!:null);

 // ---- this week's work ----
 let filter=$state<string>('all');
 const filters=$derived(store.courses.filter(c=>weeks.some(w=>w.courseId===c.id)));
 // A course that is gone (or the only one left, when the buttons hide) no longer filters.
 const activeFilter=$derived(filters.length>1&&filters.some(c=>c.id===filter)?filter:'all');
 const current=$derived(currentWeeks(weeks,now).filter(w=>activeFilter==='all'||w.courseId===activeFilter));
 const columns=$derived.by(()=>{
  const out:Record<StageName,{todo:Todo;week:StageWeek}[]>={pre:[],inClass:[],post:[]};
  for(const week of current)for(const todo of stagesOf.get(week.id)!.todos)out[todo.stage].push({todo,week});
  return out;
 });
 const columnHint:Record<StageName,string>={pre:'上课前要准备的',inClass:'上过课、记录未齐',post:'课后整理'};

 // ---- where reading left off ----
 const recent=$derived(router.recentPlaces().map(r=>({...r,week:weeks.find(w=>w.id===r.weekId)})).filter(r=>r.week).slice(0,4));
 const when=(at:number)=>{const d=new Date(at);return (d.getMonth()+1)+'.'+String(d.getDate()).padStart(2,'0');};

 // ---- semester loop ----
 const loop=$derived.by(()=>{
  const {groups,loose}=groupWeeks(store.courses,weeks);
  const rows:{id:string;name:string;course:{id:string}|null;weeks:StageWeek[]}[]=groups.filter(g=>g.weeks.length);
  if(loose.length)rows.push({id:'',name:'未归类',course:null,weeks:loose});
  return rows;
 });
 const cellLabel=(w:StageWeek)=>{const s=stagesOf.get(w.id)!;return weekLabel(w)+'：'+(['pre','inClass','post'] as StageName[]).map(n=>stageNames[n]+' '+stageWord[s[n].kind]).join('，');};
</script>

<div class="home" role="region" aria-label="首页">
 <header class="head">
  <p class="date">{dateLine}</p>
  <h1>全部课程</h1>
 </header>

 {#if !store.courses.length&&!weeks.length}
  <section class="card empty">
   <h2>开始整理第一门课</h2>
   <p>在左侧点"新建课程"，再给它添加一周，放进课件、参考文献和课堂记录。</p>
  </section>
 {:else}
  <section class="card next" aria-label="下一节课">
   {#if upcoming&&upcomingStages}
    <div class="when">
     <span class="label">下一节课</span>
     <strong>{dayText(upcoming.session.date!)}</strong>
     <span class="chip chip-now">{countdown(upcoming.days)}</span>
    </div>
    <div class="what">
     <p class="where">{courseName(upcoming.week.courseId)} · {weekLabel(upcoming.week)}</p>
     <p class="session">{upcoming.session.title?upcoming.session.type+' · '+upcoming.session.title:upcoming.session.type}</p>
     <ul class="facts">
      <li>{upcomingStages.pre.text}</li>
      {#each upcomingStages.todos.filter(t=>t.stage==='pre') as t (t.text)}<li>还要：{t.text}</li>{/each}
     </ul>
    </div>
    <a class="btn btn-primary btn-lg" href={upcomingStages.todos.find(t=>t.stage==='pre')?.href??courseHref(upcoming.week.id,'overview')}>去准备</a>
   {:else}
    <div class="when"><span class="label">下一节课</span><strong>还没有填了日期的课</strong></div>
    <p class="muted">在本周页给课堂填上日期，这里会显示倒计时。</p>
   {/if}
  </section>

  <section class="card todo" aria-labelledby="todo-title">
   <div class="todo-head">
    <h2 id="todo-title">这周要做的事</h2>
    {#if filters.length>1}
     <div class="seg" role="group" aria-label="按课程筛选">
      <button aria-pressed={activeFilter==='all'} onclick={()=>filter='all'}>全部</button>
      {#each filters as c (c.id)}<button aria-pressed={activeFilter===c.id} onclick={()=>filter=c.id}>{c.name}</button>{/each}
     </div>
    {/if}
   </div>
   <div class="columns">
    {#each (['pre','inClass','post'] as StageName[]) as name (name)}
     <div class="column" role="group" aria-label={stageNames[name]}>
      <h3>{stageNames[name]} <span class="n">{columns[name].length}</span><small>{columnHint[name]}</small></h3>
      {#each columns[name] as {todo,week} (todo.href+todo.text)}
       <a class="item" class:failed={todo.kind==='failed'} href={todo.href}>
        <span class="text">{todo.text}</span>
        <span class="meta">{courseName(week.courseId)} {weekLabel(week)}{todo.detail?' · '+todo.detail:''}</span>
       </a>
      {:else}
       <p class="none">没有要做的</p>
      {/each}
     </div>
    {/each}
   </div>
  </section>

  <div class="lower">
   <section class="card cards" aria-label="接着上次读的地方">
    <h2>最近阅读</h2>
    {#if recent.length}
     <ol class="slips">
      {#each recent as r (r.weekId+r.workspace)}
       <li><a href={r.hash}>
        <span class="kind">{r.workspace==='read'?'阅读':'课堂'}</span>
        <span class="place">{courseName(r.week!.courseId)} · {weekLabel(r.week!)}</span>
        <span class="stamp" title="上次打开">{when(r.at)}</span>
       </a></li>
      {/each}
     </ol>
    {:else}
     <p class="muted">读过的课件、文献和讲稿会记在这里。</p>
    {/if}
   </section>

   <section class="card loop" aria-label="学期循环">
    <h2>学期循环 <small>每格三段：课前 · 课中 · 课后</small></h2>
    <div class="rows">
     {#each loop as g (g.id)}
      <div class="row">
       {#if g.course}<a class="course" href={coursePageHref(g.course.id)}>{g.name}</a>{:else}<span class="course">{g.name}</span>{/if}
       <div class="cells">
        {#each g.weeks as w (w.id)}
         {@const s=stagesOf.get(w.id)!}
         <a class="cell" href={courseHref(w.id)} aria-label={cellLabel(w)} title={cellLabel(w)}>
          <span class="wk">{w.week?'W'+w.week:weekLabel(w).slice(0,3)}</span>
          <span class="bars"><i class={s.pre.kind}></i><i class={s.inClass.kind}></i><i class={s.post.kind}></i></span>
         </a>
        {/each}
       </div>
      </div>
     {/each}
    </div>
    <p class="legend"><span><i class="done"></i>完成</span><span><i class="running"></i>进行中</span><span><i class="idle"></i>未开始</span><span><i class="failed"></i>有任务失败</span></p>
   </section>
  </div>
 {/if}
</div>

<style>
 .home{max-width:1120px;margin:0 auto;padding:var(--space-5) var(--space-3) 48px;display:flex;flex-direction:column;gap:var(--space-4);}
 .head{margin-bottom:var(--space-1);}
 .head .date{margin:0;color:var(--fg-muted);font-size:var(--text-xs);font-weight:var(--weight-bold);}
 .head h1{margin:var(--space-1) 0 0;font-size:var(--text-2xl);}
 .card{padding:var(--space-5);}
 h2{margin:0;font-size:var(--text-lg);font-weight:var(--weight-heavy);}
 h2 small{margin-left:var(--space-2);font-size:var(--text-xs);font-weight:var(--weight-regular);color:var(--fg-muted);}
 .muted,.none{color:var(--fg-muted);font-size:var(--text-sm);margin:var(--space-2) 0 0;}
 .empty p{color:var(--fg-muted);}

 .next{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:var(--space-5);}
 .when{display:flex;flex-direction:column;align-items:flex-start;gap:var(--space-1);min-width:150px;}
 .when .label{font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--accent);}
 .when strong{font-size:var(--text-xl);font-weight:var(--weight-heavy);}
 .what p{margin:0;}
 .where{font-weight:var(--weight-bold);}
 .session{color:var(--fg-muted);font-size:var(--text-sm);}
 .facts{display:flex;flex-wrap:wrap;gap:var(--space-2);margin:var(--space-2) 0 0;padding:0;list-style:none;}
 .facts li{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:var(--radius-pill);background:var(--status-idle-bg);font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--fg-muted);}

 .todo-head{display:flex;align-items:center;justify-content:space-between;gap:var(--space-3);flex-wrap:wrap;margin-bottom:var(--space-3);}
 .columns{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-3);}
 .column{display:flex;flex-direction:column;gap:var(--space-2);}
 .column h3{margin:0 0 var(--space-1);font-size:var(--text-sm);font-weight:var(--weight-heavy);display:flex;align-items:center;gap:var(--space-2);}
 .column h3 .n{display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 6px;border-radius:var(--radius-pill);background:var(--accent-soft);color:var(--accent-strong);font-size:var(--text-xs);}
 .column h3 small{margin-left:auto;font-weight:var(--weight-regular);color:var(--fg-muted);font-size:var(--text-xs);}
 .item{display:flex;flex-direction:column;gap:2px;padding:var(--space-3) var(--space-4);border:1px solid var(--line);border-radius:var(--radius-control);background:var(--bg-raised);color:var(--fg);text-decoration:none;transition:border-color var(--ease),box-shadow var(--ease),transform var(--ease);}
 .item:hover{border-color:var(--line-strong);box-shadow:var(--shadow-hover);}
 .item .text{font-size:var(--text-sm);font-weight:var(--weight-bold);}
 .item .meta{font-size:var(--text-xs);color:var(--fg-muted);}
 .item.failed{border-left:3px solid var(--status-failed-fg);}

 .lower{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:var(--space-4);}
 .slips{list-style:none;margin:var(--space-3) 0 0;padding:0;display:flex;flex-direction:column;gap:var(--space-2);}
 .slips a{display:grid;grid-template-columns:3em 1fr auto;align-items:center;gap:var(--space-3);padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);color:var(--fg);text-decoration:none;font-size:var(--text-sm);}
 .slips a:hover{background:var(--bg-hover);}
 .slips .kind{font-size:var(--text-xs);color:var(--accent-strong);font-weight:var(--weight-bold);}
 .slips .stamp{font-size:var(--text-xs);color:var(--fg-muted);}

 .rows{display:flex;flex-direction:column;gap:var(--space-2);margin-top:var(--space-3);}
 .row{display:grid;grid-template-columns:8em 1fr;align-items:center;gap:var(--space-3);}
 .row .course{font-size:var(--text-sm);font-weight:var(--weight-medium);color:var(--fg);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .row a.course:hover{color:var(--accent-strong);}
 .cells{display:flex;flex-wrap:wrap;gap:var(--space-2);}
 .cell{display:flex;flex-direction:column;align-items:center;gap:3px;padding:4px 6px;border-radius:var(--radius-sm);color:var(--fg-muted);text-decoration:none;font-size:var(--text-xs);}
 .cell:hover{background:var(--bg-hover);color:var(--fg);}
 .bars{display:flex;gap:2px;}
 .bars i,.legend i{display:block;width:12px;height:8px;border-radius:2px;background:var(--line);}
 .legend{display:flex;gap:var(--space-3);margin:var(--space-3) 0 0;font-size:var(--text-xs);color:var(--fg-muted);}
 .legend span{display:inline-flex;align-items:center;gap:4px;}
 i.done{background:var(--accent);}
 i.running{background:var(--accent-line);}
 i.idle{background:var(--line-strong);}
 i.failed{background:var(--status-failed-fg);}

 @media (max-width:900px){
  .next{grid-template-columns:1fr;}
  .columns,.lower{grid-template-columns:1fr;}
 }
</style>
