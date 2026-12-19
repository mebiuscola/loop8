<script lang="ts">
 import {store} from '../src/lib/store.svelte';
 import {router,courseHref,coursePageHref} from '../src/lib/router.svelte';
 import {sessionTitle} from '../src/lib/session-title';
 import {groupWeeks,weekLabel} from '../src/lib/courses';
 import {weekStages,nextClass,currentWeeks,dayText,today,stageNames,stageWord,type StageName,type StageWeek,type Todo} from '../src/lib/week-stages';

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


 // ---- where reading left off ----
 const recent=$derived(router.recentPlaces().flatMap(r=>{
  const week=weeks.find(w=>w.id===r.weekId);
  if(!week)return [];
  const parts=r.hash.split('/');
  // 删除的材料和仅打开过的空页面都不能当成阅读进度。
  if(r.workspace==='read'?!week.files?.some(f=>f.id===parts[5]):!week.sessions?.some(s=>s.id===parts[4]))return [];
  return [{...r,week}];
 }));
 const when=(at:number)=>{const d=new Date(at);return (d.getMonth()+1)+'.'+String(d.getDate()).padStart(2,'0');};

 // ---- semester loop ----
 const loop=$derived.by(()=>{
  const {groups,loose}=groupWeeks(store.courses,weeks);
  const rows:{id:string;name:string;course:{id:string}|null;weeks:StageWeek[]}[]=groups;
  if(loose.length)rows.push({id:'',name:'未归类',course:null,weeks:loose});
  return rows;
 });
 const started=(w:StageWeek)=>{const s=stagesOf.get(w.id)!;return (['pre','inClass','post'] as StageName[]).some(n=>s[n].kind!=='idle');};
 const finished=(w:StageWeek)=>{const s=stagesOf.get(w.id)!;return (['pre','inClass','post'] as StageName[]).every(n=>s[n].kind==='done');};
 // 课程行显示正在进行的那周：最新一周还没动、前面有一周做到一半时，先显示那一周。
 const latest=(group:typeof loop[number])=>{
  const newest=group.course?group.weeks.at(-1):group.weeks[0];
  if(!newest||started(newest))return newest;
  const ordered=group.course?[...group.weeks].reverse():group.weeks;
  const open=ordered.find(w=>started(w));
  return open&&!finished(open)?open:newest;
 };
 const cellLabel=(w:StageWeek)=>{const s=stagesOf.get(w.id)!;return weekLabel(w)+'：'+(['pre','inClass','post'] as StageName[]).map(n=>stageNames[n]+' '+stageWord[s[n].kind]).join('，');};
 import Schedule from './Schedule.svelte';
 import Cover from './Cover.svelte';
 import Icon from '../src/components/Icon.svelte';
 import {courseActions} from '../src/lib/course-actions.svelte';
 let {oncreate}:{oncreate:()=>void}=$props();
 // 没有阅读记录和排课时，挑有进度的课程周，避免落到空的未归类周。
 const fallback=$derived.by(()=>{
  const active=loop.filter(g=>g.course).map(latest).filter((w):w is StageWeek=>!!w);
  return active.find(started)??active[0]??weeks.find(started)??weeks[0];
 });
 const focus=$derived(recent[0]?.week??upcoming?.week??weeks.find(w=>w.id===router.lastCourse())??fallback);
 const resume=$derived(recent[0]);
 function weekSummary(w:StageWeek){
  const count=w.files?.filter(f=>['ppt','reading','bb'].includes(f.role)).length??0;
  return [w.week?'第 '+w.week+' 周':'',count+' 份材料',(w.sessions?.length??0)+' 节课堂'].filter(Boolean).join(' · ');
 }
 function placeTitle(item:typeof resume){
  const w=item.week!;
  const parts=item.hash.split('/');
  if(item.workspace==='class'){
   const session=w.sessions?.find(s=>s.id===parts[4]);
   return session?sessionTitle(session):w.name;
  }
  return w.files?.find(f=>f.id===parts[5])?.name.replace(/\.[a-z0-9]{2,5}$/i,'')||w.name;
 }
 let page=$state<'courses'|'recent'|'semester'>('courses');
 const views=[['courses','我的课程'],['recent','最近打开'],['semester','学期进度']] as const;
 const stages:StageName[]=['pre','inClass','post'];
 const todos=$derived(stages.flatMap(s=>columns[s]).sort((a,b)=>
  Number(b.todo.kind==='failed')-Number(a.todo.kind==='failed')||
  Number(b.week===upcoming?.week)-Number(a.week===upcoming?.week)));
 const taskLink=(t:Todo)=>t.action?courseHref(t.weekId,'overview',t.action):t.href;
 const guide=[
  ['课前','导入课件与文献','把本周的阅读材料和老师的问题放在一起。'],
  ['课中','对照讲稿听课','添加录音和字幕，按时间回到课堂原话。'],
  ['课后','从笔记回到原文','用概念索引串联各周的阅读与讨论。']
 ];
</script>

<div class="desk">
 <div class="inner">
  <div class="headline"><h1>书桌</h1><span>{dateLine}</span>
   {#if loop.length}<button class="btn" onclick={oncreate}><Icon name="plus" size={16}/>新建课程</button>{/if}
  </div>
  <div class="spread" class:single={!weeks.length}>
  <section class="feature">
   <div class="art"></div>
   <div class="copy">
    {#if focus}
     <strong>{resume?resume.workspace==='class'?'上次课堂':'上次读到':upcoming?'即将上课':'最近一周'} <i>／</i> {courseName(focus.courseId)}</strong>
     <h2 title={resume?placeTitle(resume):focus.name}>{resume?placeTitle(resume):focus.name}</h2>
     <p>{resume?weekLabel(focus):upcoming?dayText(upcoming.session.date!)+' · '+sessionTitle(upcoming.session):weekSummary(focus)}
      {#if resume?.hash.match(/\/p\/\d+$/)} · 第 {resume.hash.split('/').at(-1)} {resume.workspace==='class'?'段':'页'}{/if}
     </p>
     <a class="btn btn-lg btn-primary" href={resume?.hash||courseHref(focus.id,'overview')}>{resume?resume.workspace==='class'?'回到课堂':'继续阅读':'进入本周'}<span aria-hidden="true"></span></a>
    {:else if store.courses.length}
     <strong>第一周</strong><h2>{store.courses[0].name}</h2><p>添加一周，开始整理阅读与课堂材料。</p>
     <button class="btn btn-lg btn-primary" onclick={()=>courseActions.addWeek(store.courses[0].id)}>添加一周 <span aria-hidden="true"></span></button>
    {:else}
     <strong>LOOP8 <i>／</i> 阅读室</strong><h2>从第一门课开始</h2>
     <p>每周的文献、课堂与笔记，都从这里翻开。</p>
     <button class="btn btn-lg btn-primary" onclick={oncreate}>新建课程 <span aria-hidden="true"></span></button>
    {/if}
   </div>
  </section>
  {#if weeks.length}<Schedule {weeks} {now} {courseName}/>{/if}
  </div>
  {#if loop.length}
   <div class="spread lower" class:single={!weeks.length}>
    <section aria-label={views.find(v=>v[0]===page)?.[1]}>
     <div class="switches">
      {#each views as [key,name]}
       <button aria-pressed={key===page} onclick={()=>page=key}>{name}</button>
      {/each}
     </div>
     {#if page==='courses'}
      {#each loop as group (group.id)}
       {@const week=latest(group)}
       <div class="book">
        <a class="title" href={group.course?coursePageHref(group.id):courseHref(week!.id,'overview')}>
         <Cover id={group.id}/>
         <div><strong>{group.name}</strong><small>{week?week.name:'还没有添加周'}</small></div>
        </a>
        {#if week}
         {@const stage=stagesOf.get(week.id)!}
         <div class="progress" aria-label={cellLabel(week)} title={cellLabel(week)}>
          {#each stages as n}<span class={stage[n].kind}>{stageNames[n]}</span>{/each}
         </div>
         <a class="jump" href={courseHref(week.id,'overview')} title={weekLabel(week)}>{week.week?'第 '+week.week+' 周':'打开'} <Icon name="chevron-right" size={15}/></a>
        {:else}
         <button class="btn btn-sm" onclick={()=>courseActions.addWeek(group.id)}>添加一周</button>
        {/if}
       </div>
      {/each}
     {:else if page==='recent'}
      {#each recent as item}
       <a class="previous" href={item.hash}>
        <Cover id={item.week.courseId||''}/>
        <div><strong>{placeTitle(item)}</strong><small>{item.workspace==='read'?'阅读':'课堂'} · {courseName(item.week.courseId)} · {weekLabel(item.week)}</small></div>
        <time>{when(item.at)}</time><Icon name="chevron-right" size={16}/>
       </a>
      {:else}<p class="empty">打开文献、课件或课堂后，可以在这里继续。</p>{/each}
     {:else}
   <section class="semester">
    <div class="legend"><small>每周三格，依次为课前 · 课中 · 课后</small></div>
    {#each loop as g}
     <div class="course">
      {#if g.course}<a href={coursePageHref(g.id)}>{g.name}</a>{:else}<span>{g.name}</span>{/if}
      <div class="cells">
       {#each g.weeks as w}
        {@const s=stagesOf.get(w.id)!}
        <a href={courseHref(w.id,'overview')} aria-label={cellLabel(w)} title={cellLabel(w)}>{w.week?'W'+w.week:w.name.slice(0,4)}
         <span>{#each stages as n}<i class={s[n].kind}></i>{/each}</span>
        </a>
       {/each}
      </div>
      {#if g.course}<button class="btn btn-sm btn-quiet" onclick={()=>courseActions.addWeek(g.id)}>添加一周</button>{/if}
     </div>
    {/each}
    <div class="key">{#each Object.entries(stageWord) as [kind,label]}<i class={kind}></i>{label}{/each}</div>
   </section>
     {/if}
    </section>
    {#if weeks.length}
     <section class="tasks">
      <div class="heading">
       <h2>本周待办 <span>{todos.length}</span></h2>
       {#if filters.length>1}<select bind:value={filter} aria-label="按课程筛选"><option value="all">全部课程</option>{#each filters as c}<option value={c.id}>{c.name}</option>{/each}</select>{/if}
      </div>
      {#each todos as {todo,week}}
       <a class="task" href={taskLink(todo)}>
        <span class:failed={todo.kind==='failed'} class="symbol">
         <Icon name={todo.kind==='failed'?'tasks':todo.action==='add-files'?'plus':todo.stage==='pre'?'note':todo.stage==='inClass'?'ask':'book'} size={17}/>
        </span>
        <div>
         <strong>{todo.text}</strong>
         <small>{courseName(week.courseId)} · {week.week?'第 '+week.week+' 周':week.name}{todo.detail&&!todo.action?' · '+todo.detail:''}</small>
        </div>
        <Icon name="chevron-right" size={16}/>
       </a>
      {:else}<p class="empty">本周暂无待办。</p>{/each}
     </section>
    {/if}
   </div>
  {:else}
   <div class="guide">
    {#each guide as step,i}
     <section><strong><em>0{i+1}</em> {step[0]}</strong><h2>{step[1]}</h2><p>{step[2]}</p></section>
    {/each}
   </div>
  {/if}
 </div>
</div>
<style>
 .desk{container-type:inline-size}
 .inner{max-width:calc(var(--y-limit) + 2 * var(--y-gutter));padding:32px var(--y-gutter) 70px;margin:auto}
 .headline,.heading,.task,.course,.cells,.cells span,.key,.switches,.book,.previous,.title,.jump{display:flex;align-items:center}
 .headline{gap:18px;margin-bottom:21px;color:var(--fg-muted);font-size:14px}
 .headline button{margin-left:auto;box-shadow:var(--shadow-primary);font-weight:500}
 h1,h2{font-family:var(--font-ui);line-height:1.4}
 h1{font-size:28px;font-weight:650;letter-spacing:-.02em}
 h2{font-size:19px;font-weight:600}
 .spread{display:grid;grid-template-columns:minmax(0,1.88fr) minmax(312px,1fr);gap:clamp(22px,2.4cqw,38px)}
 .spread.single{grid-template-columns:minmax(0,1fr)}
 .feature{background:var(--y-sky);border-radius:16px;overflow:hidden;position:relative;display:flex;align-items:center;min-height:250px}
 .art{position:absolute;inset:0 0 0 27%;background:url('./window.svg') 100% 56%/cover no-repeat;mask-image:linear-gradient(90deg,transparent 27%,black 62%)}
 .copy{position:relative;padding:30px 0 30px 36px;width:54%;overflow-wrap:anywhere}
 .single .copy{padding:46px;width:58%}
 .single .art{left:35%}
 .copy strong,.guide strong{color:var(--accent);font-size:13px;font-weight:600;letter-spacing:.05em}
 .copy i{font-style:normal;padding:0 6px;color:var(--accent-line)}
 .copy strong,.copy h2,.copy p{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}
 p{margin:0}
 .copy p{max-width:94%}
 .feature h2{font:500 clamp(31px,2.9cqw,43px)/1.21 var(--font-display);margin:13px 0 9px;letter-spacing:-.027em;text-wrap:balance}
 p,small,time{color:var(--fg-muted);line-height:1.65}
 p{font-size:14px}
 .feature .btn{margin-top:24px;padding:0 18px;gap:18px;font-weight:550}
 .feature .btn span::after{content:"→";font:19px var(--font-serif)}
 .lower{margin-top:30px}
 section{min-width:0}
 .switches,.heading{gap:26px;border-bottom:1px solid var(--line);height:54px}
 .switches button{height:100%;color:var(--fg-muted);border:0;background:none;padding:0;position:relative;font-size:17px;font-weight:500}
 .switches button[aria-pressed=true]{color:var(--fg);font-weight:600}
 .switches button[aria-pressed=true]::after{content:"";position:absolute;inset:auto 0 -1px;height:2px;background:var(--accent)}
 .heading{gap:12px;justify-content:space-between}
 .heading span{color:var(--fg-muted);font-size:14px;font-weight:500;margin-left:4px}
 .heading select{max-width:58%;height:32px;padding-left:8px;font-size:13px;background-color:transparent;border-color:transparent;color:var(--fg-muted)}
 .heading select:hover{background-color:var(--bg-raised);border-color:var(--line)}
 a:not(.btn){text-decoration:none;color:var(--fg)}
 .book,.previous,.task{min-height:95px;gap:18px;border-bottom:1px solid var(--line)}
 .book,.previous{padding:0 5px}
 .task,.previous{padding-block:17px}
 .title,.previous>div,.task>div{flex:1;min-width:0}
 .title{gap:18px;padding:17px 0}
 .title div{min-width:0}
 .book strong,.previous strong,.task strong{font-size:16px;font-weight:600;display:block;overflow-wrap:anywhere}
 .task strong{font-size:15px;font-weight:550}
 small,time{display:block;font-size:13px;margin-top:4px;overflow-wrap:anywhere}
 .title small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .task{gap:14px}
 .task :global(svg),.previous :global(svg){color:var(--fg-muted);flex:none}
 .symbol{display:grid;width:36px;height:36px;place-items:center;border:1px solid var(--line);border-radius:10px;background:var(--bg-raised)}
 .symbol :global(svg){color:var(--accent)}
 .symbol.failed :global(svg){color:var(--status-failed-fg)}
 .progress{display:flex;gap:18px;margin-right:2cqw}
 .progress span{display:grid;gap:5px;font-size:12px;color:var(--fg-muted)}
 .progress span::before{content:"";height:4px;width:32px;background:var(--line-strong);border-radius:3px}
 .progress span.done::before{background:var(--accent)}
 .progress span.running::before{background:var(--accent-line)}
 .progress span.failed::before{background:var(--status-failed-fg)}
 .book .jump{height:36px;min-width:78px;justify-content:center;gap:4px;color:var(--accent);border-radius:7px;font-size:14px}
 .jump:hover{background:var(--accent-soft)}
 .task:hover strong,.title:hover strong,.previous:hover strong,.switches button:hover,.course a:hover{color:var(--accent)}
 .empty{padding:22px 0;font-size:14px}
 .guide{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4cqw;margin-top:42px}
 .guide section{padding-top:18px;border-top:1px solid var(--line)}
 .guide h2{margin:14px 0 8px}
 .guide em{margin-right:9px;font:italic 21px var(--font-display)}
 .legend{margin:14px 0}
 .course{gap:18px;border-bottom:1px solid var(--line);padding:14px 0}
 .course>a,.course>span{width:22%;overflow-wrap:anywhere}
 .cells{flex:1;flex-wrap:wrap;gap:6px}
 .cells a{font-size:12px;text-align:center;padding:4px;border-radius:4px}
 .cells span{gap:2px;margin-top:6px}
 .cells a:hover{background:var(--accent-soft)}
 .key{font-size:12px;color:var(--fg-muted);justify-content:end;margin-top:16px;flex-wrap:wrap}
 .key i{margin:0 5px 0 10px}
 .semester i{width:12px;height:6px;border-radius:2px;background:var(--line-strong)}
 i.done{background:var(--accent)}
 i.running{background:var(--accent-line)}
 i.failed{background:var(--status-failed-fg)}
 .failed{color:var(--status-failed-fg)}

 @container(max-width:1100px){
  .copy{padding:24px 0 24px 24px;width:56%}
  .progress{gap:8px;margin-right:0}
  .feature .art{left:36%;background-position:right center}
  .book,.previous,.title{gap:12px}
 }
 @container(max-width:990px){
  .progress{display:none}
  .spread:not(.single) .art{left:36%;mask-image:linear-gradient(90deg,transparent 27%,black 71%)}
 }
 @container(max-width:880px){
  .inner{padding:20px 18px 50px}
  .spread,.guide{grid-template-columns:minmax(0,1fr);gap:20px}
  .spread.lower,.guide{margin-top:16px}
  .spread:not(.single) .art{left:30%;mask-image:linear-gradient(90deg,transparent,black 58%)}
  .feature .copy{padding:26px 0 26px 26px;width:55%}
  .feature{min-height:218px}
  .headline{gap:12px;font-size:13px;margin-bottom:16px}
  h1{font-size:24px}
  .course{flex-wrap:wrap;gap:6px}
  .course>a,.course>span{width:auto;flex:1}
  .cells{order:1;flex-basis:100%}
 }
 @container(max-width:580px){
  .inner{padding:16px 14px 38px}
  .spread{gap:14px}
  .feature .art,.spread:not(.single) .art,.single .art{mask-image:none;inset:auto 0 0;height:104px;background:linear-gradient(var(--y-sky),transparent 44%),url('./window.svg') right bottom/cover no-repeat}
  .feature .copy{width:auto;padding:20px 22px 84px}
  .feature h2{font-size:28px;margin:8px 0}
  .feature .btn{margin-top:14px;height:38px}
  .headline button{font-size:13px;padding:0 10px}
  .headline{gap:8px;font-size:12px}
  .headline h1{font-size:22px}
  .switches{justify-content:space-between;gap:4px}
  .switches button,.switches button[aria-pressed=true],.heading h2{font-size:16px}
  .task,.book,.previous{min-height:78px;--cover:36px;gap:8px}
  .title{padding-block:14px}
  .book .jump{min-width:62px;font-size:13px}
  .title strong,.task strong{font-size:15px}
 }
</style>
