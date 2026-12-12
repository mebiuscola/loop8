<script lang="ts">
 import {store} from '../src/lib/store.svelte';
 import {router,courseHref,coursePageHref} from '../src/lib/router.svelte';
 import {groupWeeks,weekLabel} from '../src/lib/courses';
 import {weekStages,nextClass,currentWeeks,countdown,dayText,today,stageNames,stageWord,type StageName,type StageWeek,type Todo} from '../src/lib/week-stages';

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


 // ---- where reading left off ----
 const recent=$derived(router.recentPlaces().map(r=>({...r,week:weeks.find(w=>w.id===r.weekId)})).filter(r=>r.week).slice(0,4));
 const when=(at:number)=>{const d=new Date(at);return (d.getMonth()+1)+'.'+String(d.getDate()).padStart(2,'0');};

 // ---- semester loop ----
 const loop=$derived.by(()=>{
  const {groups,loose}=groupWeeks(store.courses,weeks);
  const rows:{id:string;name:string;course:{id:string}|null;weeks:StageWeek[]}[]=groups;
  if(loose.length)rows.push({id:'',name:'未归类',course:null,weeks:loose});
  return rows;
 });
 const cellLabel=(w:StageWeek)=>{const s=stagesOf.get(w.id)!;return weekLabel(w)+'：'+(['pre','inClass','post'] as StageName[]).map(n=>stageNames[n]+' '+stageWord[s[n].kind]).join('，');};
 import Icon from '../src/components/Icon.svelte';
 import {courseActions} from '../src/lib/course-actions.svelte';
 let {oncreate}:{oncreate:()=>void}=$props();
 const focus=$derived(recent[0]?.week??upcoming?.week??weeks.find(w=>w.id===router.lastCourse())??weeks[0]);
 const resume=$derived(recent[0]);
 function placeTitle(item:typeof resume){
  const w=item.week!;
  const parts=item.hash.split('/');
  return item.workspace==='class'?w.sessions?.find(s=>s.id===parts[4])?.title||w.name:
   w.files?.find(f=>f.id===parts[5])?.name.replace(/\.[a-z0-9]{2,5}$/i,'')||w.name;
 }
 const stages:StageName[]=['pre','inClass','post'];
 const todos=$derived(stages.flatMap(s=>columns[s]));
 const guide=[
  ['课前','导入课件与文献','把本周的阅读材料和老师的问题放在一起。'],
  ['课中','对照讲稿听课','添加录音和字幕，按时间回到课堂原话。'],
  ['课后','从笔记回到原文','用概念索引串联各周的阅读与讨论。']
 ];
</script>

<div class="desk">
 <div class="inner">
  <div class="headline"><h1>书桌</h1><span>{dateLine}</span>
   {#if loop.length}<button class="btn btn-quiet" onclick={oncreate}><Icon name="plus" size={16}/>新建课程</button>{/if}
  </div>
  <section class="feature">
   <div class="art"></div>
   <div class="copy">
    {#if focus}
     <strong>{resume?resume.workspace==='class'?'上次听到':'上次读到':upcoming?'即将上课':'最近一周'} <i>／</i> {courseName(focus.courseId)}</strong>
     <h2 title={resume?placeTitle(resume):focus.name}>{resume?placeTitle(resume):focus.name}</h2>
     <p>{resume?weekLabel(focus):upcoming?dayText(upcoming.session.date!)+' · '+(upcoming.session.title||upcoming.session.type):weekLabel(focus)}
      {#if resume?.hash.match(/\/p\/\d+$/)} · 第 {resume.hash.split('/').at(-1)} 页{/if}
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
  {#if weeks.length}
   <div class="columns">
    <section>
     <div class="heading"><h2>本周要做</h2>
      {#if filters.length>1}<select bind:value={filter} aria-label="按课程筛选"><option value="all">全部课程</option>{#each filters as c}<option value={c.id}>{c.name}</option>{/each}</select>{/if}
     </div>
     {#each todos as {todo,week},index}
      <a class="item" href={todo.href}>
       <em>{String(index+1).padStart(2,'0')}</em>
       <div><span class:failed={todo.kind==='failed'}>{todo.text}</span><small>{stageNames[todo.stage]} · {courseName(week.courseId)} {week.week?'W'+week.week:week.name}{todo.detail?' · '+todo.detail:''}</small></div>
       <span class="arrow">→</span>
      </a>
     {:else}<p class="empty">本周暂无待办。</p>{/each}
    </section>
    <section>
     <div class="heading"><h2>下一节课</h2>{#if upcoming}<strong>{countdown(upcoming.days)}</strong>{/if}</div>
     {#if upcoming&&upcomingStages}
      <a class="item" href={upcomingStages.todos.find(t=>t.stage==='pre')?.href??courseHref(upcoming.week.id,'overview')}>
       <div><span>{upcoming.session.title||upcoming.session.type}</span><small>{dayText(upcoming.session.date!)} · {courseName(upcoming.week.courseId)} · {weekLabel(upcoming.week)}</small>
        <small>{upcomingStages.pre.text}</small>
       </div><span class="arrow">→</span>
      </a>
     {:else}
      <p class="empty">在本周页添加课堂日期，就能查看倒计时。</p>
     {/if}
     <div class="heading"><h2>最近打开</h2></div>
     {#each recent as item}
      <a class="item" href={item.hash}>
       <em>{item.workspace==='read'?'§':'¶'}</em>
       <div><span>{placeTitle(item)}</span><small>{courseName(item.week!.courseId)} · {weekLabel(item.week!)}</small></div>
       <time>{when(item.at)}</time>
      </a>
     {:else}<p class="empty">打开过的课件、文献和讲稿会留在这里。</p>{/each}
    </section>
   </div>
  {:else}
   <div class="guide">
    {#each guide as step,i}
     <section><strong><em>0{i+1}</em> {step[0]}</strong><h2>{step[1]}</h2><p>{step[2]}</p></section>
    {/each}
   </div>
  {/if}
  {#if loop.length}
   <section class="semester">
    <div class="heading"><h2>学期进度</h2><small>课前 · 课中 · 课后</small></div>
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
 </div>
</div>
<style>
 .desk{container-type:inline-size}
 .inner{max-width:calc(var(--y-limit) + 2 * var(--y-gutter));padding:32px var(--y-gutter) 70px;margin:auto}
 .headline,.heading,.item,.course,.cells,.cells span,.key{display:flex;align-items:center}
 .headline{gap:20px;margin-bottom:20px;color:var(--fg-muted);font-size:14px}
 .headline button{margin-left:auto}
 h1,h2{font-family:var(--font-display);color:var(--fg);font-weight:var(--weight-heavy)}
 h1{font-size:30px}
 h2{font-size:22px}
 .feature{background:var(--y-sky);border-radius:16px;overflow:hidden;position:relative}
 .art{position:absolute;inset:0 0 0 35%;background:linear-gradient(90deg,var(--y-sky),transparent 43%),url('./window.svg') center right/cover no-repeat}
 .copy{position:relative;padding:clamp(28px,3.4cqw,48px);width:52%;overflow-wrap:anywhere}
 strong{color:var(--accent);font-size:13px;font-weight:600;letter-spacing:.06em}
 strong i{font-style:normal;padding:0 9px;color:var(--accent-line)}
 .copy strong,.copy h2,.copy p{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}
 .copy p{margin:0}
 .feature h2{font-size:clamp(30px,3.5cqw,48px);margin:14px 0 10px;line-height:1.25;letter-spacing:-.018em;font-weight:500;text-wrap:balance}
 p,small,time{color:var(--fg-muted);line-height:1.7}
 p{font-size:15px}
 .feature .btn{margin-top:28px;padding:0 20px;gap:20px}
 .feature .btn span::after{content:"→"}
 .feature .btn span,.arrow{font:20px var(--font-serif)}
 .columns,.guide{display:grid;grid-template-columns:1.15fr 1fr;gap:5cqw;margin-top:30px}
 .guide{grid-template-columns:repeat(3,1fr);gap:4cqw;margin-top:42px}
 .guide section{padding-top:18px;border-top:1px solid var(--line)}
 .guide h2{margin:14px 0 8px}
 .guide em{margin-right:9px}
 section{min-width:0}
 .heading{gap:12px;justify-content:space-between;padding:7px 0 15px;border-bottom:1px solid var(--line);min-height:54px}
 .heading:not(:first-child){margin-top:20px}
 .heading select{width:auto;max-width:60%;height:32px;padding:0 32px 0 10px;font-size:13px;background-color:transparent;border-color:var(--line)}
 a:not(.btn){text-decoration:none;color:var(--fg)}
 .item{gap:14px;min-width:0;padding:17px 0;border-bottom:1px solid var(--line);font-size:16px;overflow-wrap:anywhere}
 .item:last-child{border:0}
 .item div{flex:1;min-width:0}
 em{color:var(--accent);font:italic 22px var(--font-serif);min-width:30px}
 small,time{display:block;font-size:13px;margin-top:4px}
 .arrow,.item:hover span,.course a:hover{color:var(--accent)}
 .item:hover .arrow{transform:translateX(3px)}
 .empty{padding:18px 0;font-size:14px}
 .semester{margin-top:34px}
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
 @container(max-width:740px){
  .inner{padding:20px 18px 40px}
  .columns,.guide{grid-template-columns:minmax(0,1fr);gap:20px;margin-top:18px}
  .art{inset:auto 0 0;height:160px;background:linear-gradient(var(--y-sky),transparent 40%),url('./window.svg') right bottom/cover no-repeat}
  .copy{padding:24px 22px 155px;width:auto}
  .feature .btn{margin-top:16px}
  .headline{gap:9px;font-size:12px;margin-bottom:12px}
  h1{font-size:23px}
  h2{font-size:20px}
  .headline button{padding:0 4px;font-size:13px}
  .course{flex-wrap:wrap;gap:6px}
  .course>a,.course>span{width:auto;flex:1}
  .cells{order:1;flex-basis:100%}
 }
</style>
