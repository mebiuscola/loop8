<script lang="ts">
 // The home page (card 029, redone 2026-12-13): every course at a glance. The app opens here.
 // Left: this week's work as one list, grouped 课前 / 课中 / 课后 (empty groups are left out), with a
 // course filter. Right: the next class and where reading left off. Below: semester progress, a table
 // with one row per course and one aligned column per week number.
 import {sessionTitle} from '../../lib/classroom';
 import {store} from '../../lib/store.svelte';
 import {router,courseHref,coursePageHref} from '../../lib/router.svelte';
 import {groupWeeks,weekLabel} from '../../lib/courses';
 import {weekStages,nextClass,currentWeeks,countdown,dayText,today,stageNames,stageWord,type StageName,type StageWeek,type Todo} from '../../lib/week-stages';
 import Icon from '../Icon.svelte';

 const weeks=$derived(store.projects as StageWeek[]);
 const courseName=(id?:string)=>store.courses.find(c=>c.id===id)?.name||'未归类';
 const label=(w:StageWeek)=>weekLabel(w,store.courses.find(c=>c.id===w.courseId)?.name);
 // A week chip: the course and the week; a week outside any course is named once, not "未归类 · …".
 const place=(w:StageWeek)=>w.courseId&&store.courses.some(c=>c.id===w.courseId)?courseName(w.courseId)+' · '+label(w):label(w);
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
 const upcomingTodos=$derived(upcomingStages?upcomingStages.todos.filter(t=>t.stage==='pre'):[]);

 // ---- this week's work ----
 let filter=$state<string>('all');
 // On a phone-wide window the course filter is a dropdown, so no name (not even 全部) is cut short.
 let narrow=$state(typeof matchMedia==='function'&&matchMedia('(max-width: 640px)').matches);
 $effect(()=>{const q=matchMedia('(max-width: 640px)'),fit=()=>narrow=q.matches;q.addEventListener('change',fit);return ()=>q.removeEventListener('change',fit);});
 const filters=$derived(store.courses.filter(c=>weeks.some(w=>w.courseId===c.id)));
 // A course that is gone (or the only one left, when the buttons hide) no longer filters.
 const activeFilter=$derived(filters.length>1&&filters.some(c=>c.id===filter)?filter:'all');
 const current=$derived(currentWeeks(weeks,now).filter(w=>activeFilter==='all'||w.courseId===activeFilter));
 const groups=$derived.by(()=>{
  const out:Record<StageName,{todo:Todo;week:StageWeek}[]>={pre:[],inClass:[],post:[]};
  for(const week of current)for(const todo of stagesOf.get(week.id)!.todos)out[todo.stage].push({todo,week});
  // The same step in several weeks ("添加课件或参考文献" in four weeks) is one row naming the weeks.
  const cluster=(items:{todo:Todo;week:StageWeek}[])=>{
   const rows:{text:string;items:{todo:Todo;week:StageWeek}[]}[]=[];
   for(const it of items){const row=rows.find(r=>r.text===it.todo.text);if(row)row.items.push(it);else rows.push({text:it.todo.text,items:[it]});}
   return rows;
  };
  return (['pre','inClass','post'] as StageName[]).map(name=>({name,count:out[name].length,rows:cluster(out[name])})).filter(g=>g.count);
 });
 const todoCount=$derived(groups.reduce((n,g)=>n+g.count,0));
 const groupHint:Record<StageName,string>={pre:'上课前要准备的',inClass:'上过课、记录还没齐',post:'课后整理'};

 // ---- where reading left off ----
 const recent=$derived(router.recentPlaces().map(r=>({...r,week:weeks.find(w=>w.id===r.weekId)})).filter(r=>r.week).slice(0,5));
 const when=(at:number)=>{const d=new Date(at);return (d.getMonth()+1)+' 月 '+d.getDate()+' 日';};

 // ---- semester progress: one row per course, one aligned column per week number ----
 const loop=$derived.by(()=>{
  const {groups,loose}=groupWeeks(store.courses,weeks);
  const rows:{id:string;name:string;course:{id:string}|null;weeks:StageWeek[]}[]=groups.filter(g=>g.weeks.length);
  if(loose.length)rows.push({id:'',name:'未归类',course:null,weeks:loose});
  const numbers=[...new Set(rows.flatMap(r=>r.weeks.map(w=>w.week).filter((n):n is number=>!!n)))].sort((a,b)=>a-b);
  const extra=Math.max(0,...rows.map(r=>r.weeks.filter(w=>!w.week).length));
  return {rows,numbers,extra};
 });
 const cellsOf=(r:{weeks:StageWeek[]})=>[
  ...loop.numbers.map(n=>r.weeks.find(w=>w.week===n)??null),
  ...Array.from({length:loop.extra},(_,i)=>r.weeks.filter(w=>!w.week)[i]??null),
 ];
 const cellLabel=(w:StageWeek)=>{const s=stagesOf.get(w.id)!;return label(w)+'：'+(['pre','inClass','post'] as StageName[]).map(n=>stageNames[n]+' '+stageWord[s[n].kind]).join('，');};
 const progress=$derived.by(()=>{
  let done=0,all=0;
  for(const w of weeks){const s=stagesOf.get(w.id)!;for(const n of ['pre','inClass','post'] as StageName[]){all++;if(s[n].kind==='done')done++;}}
  return {done,all};
 });
</script>

<div class="home" role="region" aria-label="首页">
 <header class="head">
  <div>
   <p class="date">{dateLine}</p>
   <h1>首页</h1>
  </div>
  {#if weeks.length}
   <dl class="summary">
    <div><dt>课程</dt><dd>{loop.rows.length}</dd></div>
    <div><dt>周</dt><dd>{weeks.length}</dd></div>
    <div><dt>本周待办</dt><dd>{todoCount}</dd></div>
    <div title="每周分课前、课中、课后三段，这里数已完成的段"><dt>完成的阶段</dt><dd>{progress.done}<small> / {progress.all}</small></dd></div>
   </dl>
  {/if}
 </header>

 {#if !store.courses.length&&!weeks.length}
  <section class="empty-card">
   <h2>开始整理第一门课</h2>
   <p>在左侧点“新建课程”，再给它添加一周，放进课件、参考文献和课堂记录。</p>
  </section>
 {:else}
  <div class="grid">
   <section class="card todo" aria-labelledby="todo-title">
    <header class="card-head">
     <h2 id="todo-title">这周要做的事</h2>
     <span class="count" aria-label={todoCount+' 件'}>{todoCount}</span>
     {#if filters.length>1}
      <div class="end">
       {#if filters.length>3||narrow}
        <select class="filter" aria-label="按课程筛选" value={activeFilter} onchange={e=>filter=e.currentTarget.value}>
         <option value="all">全部课程</option>
         {#each filters as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </select>
       {:else}
        <div class="seg seg-sm course-filter" role="group" aria-label="按课程筛选">
         <button aria-pressed={activeFilter==='all'} onclick={()=>filter='all'}>全部</button>
         {#each filters as c (c.id)}<button aria-pressed={activeFilter===c.id} title={c.name} onclick={()=>filter=c.id}>{c.name}</button>{/each}
        </div>
       {/if}
      </div>
     {/if}
    </header>
    {#if groups.length}
     {#each groups as g (g.name)}
      <div class="group" role="group" aria-label={stageNames[g.name]}>
       <h3 class="group-head"><span class="stage {g.name}">{stageNames[g.name]}</span><span class="n">{g.count}</span><span class="hint">{groupHint[g.name]}</span></h3>
       <ul class="items">
        {#each g.rows as row (row.text)}
         {#if row.items.length===1}
          {@const {todo,week}=row.items[0]}
          <li><a class="item" href={todo.href}>
           <span class="main">
            <span class="text">{todo.text}</span>
            <span class="meta">{place(week)}{todo.detail?' · '+todo.detail:''}</span>
           </span>
           {#if todo.kind==='failed'}<span class="badge failed">失败</span>{/if}
           <span class="go" aria-hidden="true"><Icon name="chevron-right" size={16}/></span>
          </a></li>
         {:else}
          <li class="item multi">
           <span class="main">
            <span class="text">{row.text}<span class="times">{row.items.length} 周</span></span>
            <span class="weeks">{#each row.items as {todo,week} (todo.href)}<a class="week-chip" href={todo.href} title={place(week)+(todo.detail?' · '+todo.detail:'')}>{#if week.courseId&&week.week&&store.courses.some(c=>c.id===week.courseId)}<span class="chip-course">{courseName(week.courseId)}</span><b>W{week.week}</b>{:else}{label(week)}{/if}</a>{/each}</span>
           </span>
          </li>
         {/if}
        {/each}
       </ul>
      </div>
     {/each}
    {:else}
     <div class="clear">
      <span class="clear-mark" aria-hidden="true"><Icon name="check" size={20}/></span>
      <p><strong>这周的事都做完了</strong><span>新的课件、录音或课前问题加进来后，会出现在这里。</span></p>
     </div>
    {/if}
   </section>

   <div class="card side">
    <section class="next" aria-label="下一节课">
     <header class="side-head"><h2>下一节课</h2>{#if upcoming}<span class="chip chip-now">{countdown(upcoming.days)}</span>{/if}</header>
     {#if upcoming&&upcomingStages}
      <div class="next-body">
       <p class="day"><Icon name="calendar" size={16}/>{dayText(upcoming.session.date!)}</p>
       <p class="where">{place(upcoming.week)}</p>
       <p class="session">{sessionTitle(upcoming.session)}</p>
       <ul class="facts">
        <li>{upcomingStages.pre.text}</li>
        {#each upcomingTodos as t (t.text)}<li>还要：{t.text}</li>{/each}
       </ul>
       <a class="btn btn-primary" href={upcomingTodos[0]?.href??courseHref(upcoming.week.id,'overview')}>去准备</a>
      </div>
     {:else}
      <div class="quiet">
       <span class="quiet-mark" aria-hidden="true"><Icon name="calendar" size={18}/></span>
       <p><strong>还没有排上日期的课</strong><span>给课堂填上日期后，这里会显示倒计时。</span></p>
      </div>
     {/if}
    </section>

    <section class="recent" aria-label="接着上次读的地方">
     <header class="side-head"><h2>最近阅读</h2></header>
     {#if recent.length}
      <ul class="items">
       {#each recent as r (r.weekId+r.workspace)}
        <li><a class="item" href={r.hash}>
         <span class="kind-tile" aria-hidden="true"><Icon name={r.workspace==='read'?'book':'play'} size={16}/></span>
         <span class="main">
          <span class="text">{place(r.week!)}</span>
          <span class="meta">{r.workspace==='read'?'阅读':'课堂'} · {when(r.at)}</span>
         </span>
         <span class="go" aria-hidden="true"><Icon name="chevron-right" size={16}/></span>
        </a></li>
       {/each}
      </ul>
     {:else}
      <div class="quiet">
       <span class="quiet-mark" aria-hidden="true"><Icon name="book" size={18}/></span>
       <p><strong>还没有读过的内容</strong><span>读过的课件、文献和讲稿会记在这里。</span></p>
      </div>
     {/if}
    </section>
   </div>
  </div>

  <section class="card loop" aria-label="学期循环">
   <header class="card-head">
    <h2>学期进度</h2>
    <span class="desc">每周三段：课前 · 课中 · 课后</span>
    <span class="end legend"><span><i class="done"></i>完成</span><span><i class="running"></i>进行中</span><span><i class="idle"></i>未开始</span><span><i class="failed"></i>有任务失败</span></span>
   </header>
   <div class="table-wrap">
    <div class="table" style:grid-template-columns={'minmax(120px,180px) repeat('+(loop.numbers.length+loop.extra)+',minmax(52px,1fr))'}>
     <span class="th corner">课程</span>
     {#each loop.numbers as n (n)}<span class="th">W{n}</span>{/each}
     {#each Array.from({length:loop.extra}) as _, i (i)}<span class="th">{i===0?'未排周次':''}</span>{/each}
     {#each loop.rows as g (g.id)}
      {#if g.course}<a class="course" href={coursePageHref(g.course.id)}>{g.name}</a>{:else}<span class="course">{g.name}</span>{/if}
      {#each cellsOf(g) as w, i (w?.id??'gap'+i)}
       {#if w}
        {@const s=stagesOf.get(w.id)!}
        <a class="cell" href={courseHref(w.id)} aria-label={cellLabel(w)} title={cellLabel(w)}>
         <span class="bars"><i class={s.pre.kind}></i><i class={s.inClass.kind}></i><i class={s.post.kind}></i></span>
        </a>
       {:else}
        <span class="cell gap" aria-hidden="true"></span>
       {/if}
      {/each}
     {/each}
    </div>
   </div>
  </section>
 {/if}
</div>

<style>
 .home{max-width:var(--page-wide);margin:0 auto;padding:var(--space-6) var(--space-6) 56px;display:flex;flex-direction:column;gap:var(--space-5);}

 .head{display:flex;align-items:flex-end;justify-content:space-between;gap:var(--space-5);flex-wrap:wrap;}
 .head .date{margin:0 0 var(--space-1);color:var(--fg-muted);font-size:var(--text-sm);}
 .head h1{font-size:var(--text-2xl);line-height:1.2;}
 .summary{display:flex;gap:var(--space-1);margin:0;}
 .summary div{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:88px;padding:var(--space-2) var(--space-4);border-left:1px solid var(--line);}
 .summary div:first-child{border-left:0;}
 .summary dt{font-size:var(--text-xs);color:var(--fg-muted);}
 .summary dd{margin:0;font-size:var(--text-xl);font-weight:var(--weight-heavy);font-variant-numeric:tabular-nums;line-height:1.2;color:var(--fg);letter-spacing:var(--tracking-tight);}
 .summary dd small{font-size:var(--text-sm);font-weight:var(--weight-medium);color:var(--fg-muted);margin-left:1px;}

 .grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,380px);gap:var(--space-5);align-items:start;}
 .side{display:flex;flex-direction:column;}
 .side>section+section{border-top:1px solid var(--line);}
 .side-head{display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);padding:var(--space-4) var(--card-pad) 0;}
 .side-head h2{font-size:var(--text-lg);}
 .card{overflow:hidden;}
 .card-head h2{font-size:var(--text-lg);white-space:nowrap;}
 .filter{height:var(--control-sm);min-width:150px;font-size:var(--text-sm);}
 .count{display:inline-grid;place-items:center;min-width:24px;height:22px;padding:0 7px;border-radius:var(--radius-pill);background:var(--paper-200);color:var(--fg-muted);font-size:var(--text-xs);font-weight:var(--weight-bold);}

 /* this week's work */
 .group+.group{border-top:1px solid var(--line);}
 .group-head{display:flex;align-items:center;gap:var(--space-2);margin:0;padding:var(--space-3) var(--space-5) var(--space-1);font-size:var(--text-xs);font-weight:var(--weight-medium);color:var(--fg-muted);}
 .group-head .n{font-variant-numeric:tabular-nums;font-weight:var(--weight-medium);color:var(--fg);}
 .group-head .hint{margin-left:var(--space-1);}
 .stage{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--radius-sm);font-size:var(--text-xs);font-weight:var(--weight-bold);background:var(--accent-soft);color:var(--accent-strong);}
 .stage.inClass{background:var(--status-running-bg);color:var(--status-running-fg);}
 .stage.post{background:var(--paper-200);color:var(--ink-700);}
 .items{list-style:none;margin:0;padding:var(--space-1) var(--space-2) var(--space-2);}
 .item{display:flex;align-items:center;gap:var(--space-3);min-height:56px;padding:var(--space-2) var(--space-3);border-radius:var(--radius-control);color:var(--fg);text-decoration:none;transition:background var(--ease);}
 .item:hover{background:var(--bg-hover);color:var(--fg);}
 .item .main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;}
 .item .text{font-size:var(--text-md);font-weight:var(--weight-medium);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .item .meta{font-size:var(--text-xs);color:var(--fg-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .item .go{display:inline-flex;color:var(--fg-subtle);opacity:0;transition:opacity var(--ease);}
 .item:hover .go,.item:focus-visible .go{opacity:1;}
 .item.multi{align-items:flex-start;padding-top:var(--space-3);padding-bottom:var(--space-3);}
 .item.multi:hover{background:none;}
 .times{margin-left:var(--space-2);font-size:var(--text-xs);font-weight:var(--weight-regular);color:var(--fg-muted);}
 .weeks{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;white-space:normal;}
 .week-chip{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:24px;height:26px;padding:0 10px;border:1px solid var(--line);border-radius:var(--radius-pill);background:var(--bg-raised);color:var(--fg);font-size:var(--text-xs);text-decoration:none;transition:border-color var(--ease),background var(--ease);}
 /* Course names can be long: each filter button is cut with an ellipsis (the full name on hover), and the row scrolls on a phone. */
 .course-filter{flex-wrap:nowrap;max-width:100%;overflow-x:auto;}
 .course-filter>button{flex:none;max-width:32ch;overflow:hidden;text-overflow:ellipsis;display:inline-block;line-height:26px;}
 .week-chip{display:inline-flex;align-items:center;gap:6px;max-width:260px;}
 .week-chip .chip-course{min-width:0;max-width:16ch;overflow:hidden;text-overflow:ellipsis;color:var(--fg-muted);}
 .week-chip b{flex:none;font-weight:var(--weight-medium);}
 .week-chip:hover{border-color:var(--accent-line);background:var(--accent-soft);color:var(--accent-strong);}
 .badge.failed{background:var(--status-failed-bg);color:var(--status-failed-fg);}

 .clear{display:flex;align-items:flex-start;gap:var(--space-3);padding:var(--card-pad);}
 .quiet{display:flex;align-items:flex-start;gap:var(--space-3);padding:var(--space-3) var(--card-pad) var(--space-5);}
 .clear-mark,.quiet-mark{flex:none;display:inline-grid;place-items:center;width:36px;height:36px;border-radius:var(--radius-control);background:var(--paper-200);color:var(--ink-500);}
 .clear-mark{background:var(--accent-soft);color:var(--accent-strong);}
 .clear p,.quiet p{margin:0;display:flex;flex-direction:column;gap:2px;}
 .clear strong,.quiet strong{font-size:var(--text-sm);font-weight:var(--weight-medium);}
 .clear span,.quiet span{font-size:var(--text-xs);color:var(--fg-muted);}

 /* next class */
 .next-body{display:flex;flex-direction:column;align-items:flex-start;gap:var(--space-1);padding:var(--space-3) var(--card-pad) var(--space-5);}
 .next-body p{margin:0;}
 .day{display:inline-flex;align-items:center;gap:6px;font-size:var(--text-sm);color:var(--fg-muted);}
 .where{font-size:var(--text-lg);font-weight:var(--weight-bold);}
 .session{font-size:var(--text-sm);color:var(--fg-muted);}
 .facts{display:flex;flex-wrap:wrap;gap:6px;margin:var(--space-2) 0 var(--space-3);padding:0;list-style:none;}
 .facts li{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:var(--radius-pill);background:var(--paper-200);font-size:var(--text-xs);color:var(--ink-700);}

 /* recent */
 .kind-tile{flex:none;display:inline-grid;place-items:center;width:32px;height:32px;border-radius:var(--radius-sm);background:var(--paper-200);color:var(--ink-500);}

 /* semester progress */
 .legend{gap:var(--space-4);font-size:var(--text-xs);color:var(--fg-muted);}
 .legend span{display:inline-flex;align-items:center;gap:6px;}
 .legend i{display:block;width:10px;height:10px;border-radius:3px;}
 .table-wrap{overflow-x:auto;padding:var(--space-2) var(--space-3) var(--space-3);}
 .table{width:100%;}
 .table{display:grid;align-items:center;row-gap:2px;}
 .th{padding:var(--space-2) 0;text-align:center;font-size:var(--text-xs);font-weight:var(--weight-medium);color:var(--fg-muted);}
 .th.corner{text-align:left;padding-left:var(--space-2);}
 .course{padding:0 var(--space-2);font-size:var(--text-sm);font-weight:var(--weight-medium);color:var(--fg);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:40px;}
 a.course:hover{color:var(--accent-strong);}
 .cell{display:flex;align-items:center;justify-content:center;height:40px;border-radius:var(--radius-sm);text-decoration:none;}
 a.cell:hover{background:var(--bg-hover);}
 .cell.gap::after{content:'';width:4px;height:4px;border-radius:50%;background:var(--line);}
 .bars{display:flex;gap:3px;}
 .bars i{display:block;width:12px;height:12px;border-radius:3px;}
 i.done{background:var(--progress-done);}
 i.running{background:var(--progress-running);}
 i.idle{background:var(--progress-idle);}
 i.failed{background:var(--progress-failed);}

 @media (max-width:1180px){
  .grid{grid-template-columns:1fr;}
  .side{display:grid;grid-template-columns:1fr 1fr;}
  .side>section+section{border-top:0;border-left:1px solid var(--line);}
 }
 @media (max-width:760px){
  .home{padding:var(--space-4) var(--space-3) 40px;}
  .todo .card-head{flex-wrap:wrap;}
  .todo .card-head .end{margin-left:0;width:100%;}
  .side{grid-template-columns:1fr;}
  .side>section+section{border-left:0;border-top:1px solid var(--line);}
  .summary{display:none;}
  .legend{display:none;}
 }
</style>
