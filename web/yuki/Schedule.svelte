<script lang="ts">
 import Icon from '../src/components/Icon.svelte';
 import {courseHref} from '../src/lib/router.svelte';
 import {dayText,today,daysUntil,countdown,nextClass,type StageWeek} from '../src/lib/week-stages';
 let {weeks,now,courseName}:{weeks:StageWeek[];now:Date;courseName:(id?:string)=>string}=$props();
 const next=$derived(nextClass(weeks,now));
 const sessions=$derived(weeks.flatMap(week=>(week.sessions||[]).filter(s=>s.date).map(session=>({session,week}))));
 let offset=$state(0), selected=$state('');
 const dates=$derived(Array.from({length:7},(_,i)=>{
  const date=new Date(now.getFullYear(),now.getMonth(),now.getDate()+i+offset);
  const key=today(date);
  return {key,date,items:sessions.filter(item=>item.session.date===key)};
 }));
 const months=$derived(dates[0].date.getMonth()===dates[6].date.getMonth()?String(dates[0].date.getMonth()+1):
  (dates[0].date.getMonth()+1)+'–'+(dates[6].date.getMonth()+1));
 const day=$derived(dates.find(d=>d.key===selected)??dates.find(d=>d.items.length)??dates[0]);
 const distance=$derived(daysUntil(day.key,now));
 function move(n:number){offset=n;selected='';}
</script>
<section aria-label="课程日程">
 <header>
  <h2>课程日程 <span>{months} 月</span></h2>
  <div>
   {#if offset!==0}<button class="today" onclick={()=>{move(0);selected=today(now);}}>今天</button>{/if}
   <button aria-label="前七天" onclick={()=>move(offset-7)}><Icon name="chevron-left" size={16}/></button>
   <button aria-label="后七天" onclick={()=>move(offset+7)}><Icon name="chevron-right" size={16}/></button>
  </div>
 </header>
 <div class="strip">
  {#each dates as d (d.key)}
   <button aria-label={dayText(d.key)+'，'+d.items.length+' 节课'} aria-pressed={day.key===d.key} class:marked={d.items.length>0} class:today={d.key===today(now)} onclick={()=>selected=d.key}>
    <span>{d.key===today(now)?'今':'日一二三四五六'[d.date.getDay()]}</span>
    <b>{d.date.getDate()}</b>
   </button>
  {/each}
 </div>
 <div class="events" aria-live="polite">
  {#each day.items as {week,session}}
   <a href={courseHref(week.id,'class',encodeURIComponent(session.id))}>
    <div><small>{countdown(distance)} · {courseName(week.courseId)}</small><strong>{session.title||session.type}</strong></div>
    <Icon name="chevron-right" size={17}/>
   </a>
  {:else}
   <div class="empty">
    <span>{dayText(day.key)} 没有排课</span>
    {#if next}<button onclick={()=>{move(Math.floor(next!.days/7)*7);selected=next!.session.date!;}}>下一节课 · {dayText(next.session.date!)} →</button>
    {:else}<small>添加课堂日期后，日程将在这里显示。</small>{/if}
   </div>
  {/each}
 </div>
</section>
<style>
 section{display:flex;flex-direction:column;border:1px solid var(--line);background:var(--bg-raised);border-radius:16px;padding:22px 24px 12px;min-width:0}
 header,header div,button,a,.empty{display:flex;align-items:center}
 header,a{justify-content:space-between}
 h2{font:600 18px var(--font-ui)}
 h2 span{font-size:13px;font-weight:450;color:var(--fg-muted);margin-left:4px}
 button{color:var(--ink-700);border:0;background:transparent;min-width:30px;min-height:30px;border-radius:7px;justify-content:center;font-size:13px}
 button:hover{background:var(--y-tint)}
 .today{color:var(--accent);font-weight:600}
 .strip{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:14px 0 18px}
 .strip button{flex-direction:column;position:relative;gap:5px;height:68px;padding:4px 0 9px;border-radius:10px;color:var(--fg-muted);font-size:12px}
 .strip b{font-size:16px;color:var(--fg);line-height:1.3}
 .strip .today{background:var(--accent-soft);color:var(--accent)}
 .strip [aria-pressed=true]{color:var(--on-accent);background:var(--accent)}
 .strip .today b,.strip [aria-pressed=true] b{color:inherit}
 .marked::after{content:'';width:4px;height:4px;border-radius:50%;background:currentColor;position:absolute;bottom:6px}
 .events{flex:1;max-height:120px;overflow:auto;border-top:1px solid var(--line)}
 a,.empty{padding:14px 4px 8px;text-decoration:none;gap:12px;color:var(--fg)}
 a+a{border-top:1px solid var(--line)}
 a:hover,.empty button{color:var(--accent)}
 a div{min-width:0}
 a :global(svg){flex:none;color:var(--fg-muted)}
 strong,small{display:block;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
 small{color:var(--fg-muted);font-size:13px}
 strong{font-size:17px;line-height:1.5;margin-top:5px}
 .empty{align-items:flex-start;flex-direction:column;font-size:14px;gap:3px}
 .empty button{padding:0}
 .empty small{white-space:normal}
 @container(max-width:1020px){section{padding:16px 15px 8px}.strip{gap:2px;margin:8px 0 12px}}
</style>
