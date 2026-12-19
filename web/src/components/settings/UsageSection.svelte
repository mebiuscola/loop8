<script lang="ts">
 import {onMount} from 'svelte';
 import {api,type UsageReport,type UsagePeriod,type UsageCounts} from '../../lib/api';
 const providers:Record<string,string>={'chatgpt-plan':'ChatGPT 订阅','antigravity-acp':'Antigravity','claude-acp':'Claude 订阅',api:'API'};
 const periods:[UsagePeriod,string][]=[['today','今天'],['week','近七天'],['measurement','记录时段']];
 const number=(n:number|null)=>n==null?'—':n.toLocaleString('zh-CN');
 const time=(at:number)=>new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
 let report=$state<UsageReport|null>(null),busy=$state(false),error=$state(''),value=$state<number>();
 const meter=$derived(report?.meter);
 const active=$derived(!!meter&&!meter.end);
 const valid=$derived(value!==undefined&&Number.isFinite(value)&&value>=0&&value<=100);
 let copyState=$state('');
 async function copyReport(text:string){
  try{await navigator.clipboard.writeText(text);copyState='已复制诊断摘要';}
  catch{copyState='复制受限，请展开诊断明细并选中文字复制。';}
 }
 async function refresh(period:UsagePeriod=report?.period??'week',action?:'start'|'end'){
  if(busy)return;
  busy=true;error='';copyState='';
  try{
   if(action&&value!==undefined){await api.usageReading(action,value);value=undefined;}
   report=await api.usage(period);
  }catch(e){error=(e as Error).message;}
  finally{busy=false;}
 }
 onMount(()=>{void refresh();});
</script>

{#snippet tokens(s:UsageCounts)}
 <span class="amount">{number(s.total)}{#if s.known<s.requests&&s.known>0}<small> 部分</small>{/if}</span>
{/snippet}
<div class="usage">
 {#if error}
  <div class="warn" role="alert">{error} <button class="btn btn-quiet" disabled={busy} onclick={()=>refresh()}>重新读取</button></div>
 {/if}
 {#if report}
  {#if report.warning}<p class="warn" role="alert">部分本机记录没有保存或无法读取，统计可能不完整。</p>{/if}
  <section class="sheet">
   <header>
    <h2>每周额度</h2>
    <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">查看账户用量 ↗</a>
   </header>
   {#if report.weekly}
    <p>服务最近返回的每周剩余为 <b>{report.weekly.remaining}%</b> · {time(report.weekly.at)}，仅供参考。</p>
   {/if}
   {#if meter}
    <div class="reading">
     <div><small>开始 · {time(meter.start.at)}</small><strong>{meter.start.remaining}%</strong></div>
     {#if meter.end}
      <div><small>结束 · {time(meter.end.at)}</small><strong>{meter.end.remaining}%</strong></div>
      <div><small>账户剩余额度下降</small><strong>{meter.points} 个百分点</strong></div>
     {:else}<p>翻译完成后，等账户用量更新，再填一次剩余百分比。</p>{/if}
    </div>
   {:else}
    <p>打开账户用量，找到「每周限额」。翻译前、后各记录一次剩余百分比。</p>
   {/if}
   <form onsubmit={e=>{e.preventDefault();if(valid)refresh('measurement',active?'end':'start');}}>
    <label>每周剩余
     <span class="field"><input type="number" aria-label="每周剩余百分比" min="0" max="100" step="0.01" placeholder="0–100" required bind:value disabled={busy}/>%</span>
    </label>
    <button class="btn btn-primary" disabled={!valid||busy}>{active?'结束记录':'开始记录'}</button>
    {#if active}<button type="button" class="btn btn-quiet" disabled={!valid||busy} onclick={()=>refresh('measurement','start')}>重新设起点</button>{/if}
   </form>
   <small>这是共享账户的变化，可能包含同期其他使用，显示精度也会影响差值。若额度重置或更换账号，请重新设起点。记录本身不会调用模型。</small>
  </section>
  <header>
   <div class="period" role="group" aria-label="统计范围">
    {#each periods as [id,label]}
     <button aria-pressed={report.period===id} disabled={busy||id==='measurement'&&!meter} onclick={()=>refresh(id)}>{label}</button>
    {/each}
   </div>
   <button class="btn btn-quiet" disabled={busy} onclick={()=>refresh()}>{busy?'读取中…':'刷新'}</button>
  </header>
  {@const chat=report.chatgpt}
  {#if chat?.requests}
   <section class="sheet">
    <header>
     <h2>ChatGPT 用量诊断</h2>
     <button class="btn btn-quiet" disabled={busy} onclick={()=>copyReport(chat.text)}>复制诊断摘要</button>
    </header>
    <div class="split">
     <span><strong>{number(chat.total)}</strong>已知 Token · {chat.known}/{chat.requests} 次有总量</span>
     <span><strong>{number(chat.stages[0].total)}</strong>用量最高 · {chat.stages[0].label}</span>
    </div>
    <p class="tip">{chat.advice}</p>
    {#if chat.flagged.requests}
     <p>重试、失败或相同重发共 {chat.flagged.requests} 次，去重后已知用量 {number(chat.flagged.total)} Token。部分请求可能是必要的补译。</p>
    {/if}
    <details>
     <summary>诊断明细</summary>
     <div class="diagnosis">{chat.text}</div>
    </details>
    <small role="status">{copyState||'仅统计 ChatGPT 订阅。摘要不含原文、文件名或账号，仅在点击时复制。'}</small>
   </section>
  {/if}
  {@const s=report.summary}
  <section class="sheet">
   <h2>本机模型请求</h2>
   <div class="stats">
    <div><small>已发请求</small><strong>{number(s.requests)}</strong></div>
    <div><small>已知 Token</small><strong>{number(s.total)}</strong></div>
    <div><small>其中重试</small><strong>{number(s.retries)}</strong></div>
    <div><small>请求失败</small><strong>{number(s.failed)}</strong></div>
   </div>
   {#if s.requests}
    <div class="split">
     <span>输入 {number(s.input)} <small>含缓存 {number(s.cached)}</small></span>
     <span>输出 {number(s.output)} <small>含推理 {number(s.reasoning)}</small></span>
    </div>
    <small>{s.known} / {s.requests} 次请求返回总量或完整输入输出。未提供的数据用「—」显示。Token 无法直接换算成套餐百分比。</small>
   {:else}
    <p>此时段还没有已结束的模型请求。直接复用已有译文不会增加请求。</p>
   {/if}
   {#if s.retries}
    <p class="tip">有 {s.retries} 次自动重试或补译，已计入请求数。可先检查下方重试较多的步骤是否发生截断或网络中断。</p>
   {/if}
   {#if report.groups.length}
    <div class="groups">
     <div class="row legend"><span>功能与模型</span><span>请求</span><span>重试</span><span>已知 Token</span></div>
     {#each report.groups as g}
      <details>
       <summary class="row">
        <span class="label"><b>{g.label}</b><small>{providers[g.provider]??'其他'} · {g.model}{g.effort?' · '+g.effort:''}</small></span>
        <span>{g.requests}</span><span>{g.retries}</span>{@render tokens(g)}
       </summary>
       <p>失败 {g.failed} 次 · 缺总量 {g.requests-g.known} 次<br/>输入 {number(g.input)}（含缓存 {number(g.cached)}） · 输出 {number(g.output)}（含推理 {number(g.reasoning)}）</p>
      </details>
     {/each}
    </div>
   {/if}
  </section>
  {#if report.translations.length}
   <section class="sheet">
    <h2>最近的文献翻译</h2>
    <small>按本次统计范围内的请求汇总，最多 20 次运行。时间为首次请求结束时间。</small>
    {#each report.translations as r}
     <div class="line">
      <div><b>{time(r.first)}</b> · {r.requests} 次请求
       <small>正文 {r.referenceTranslation??0} · 术语 {r.referenceTerms??0} · 跨页检查 {r.referenceCheck??0} · 其中重试 {r.retries}</small>
      </div>
      <div>{@render tokens(r)} Token</div>
     </div>
    {/each}
   </section>
  {/if}
  {#if report.days.length}
   <section class="sheet">
    <h2>按日统计</h2>
    {#each report.days as d}
     <div class="line"><span>{d.day} · {d.requests} 次请求</span><span>{@render tokens(d)} Token</span></div>
    {/each}
   </section>
  {/if}
  <small>按本机日期和请求结束时间统计。近七天含今天，与套餐重置时间无关。仅从启用本版本后记录，保存在本机，不记录课程正文、文件名或账号。</small>
 {:else if busy}<p role="status">正在读取用量…</p>{/if}
</div>
<style>
 .diagnosis{white-space:pre-wrap;line-height:1.8;padding:var(--space-3) 0;font-size:var(--text-sm);user-select:text}
 .usage,.sheet{display:flex;flex-direction:column;gap:var(--space-4);font-size:var(--text-sm);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 .sheet{background:var(--bg-raised);border:1px solid var(--line);border-radius:var(--radius-md);padding:var(--card-pad);gap:var(--space-3);box-shadow:var(--shadow-card)}
 h2{font-size:var(--text-lg);font-weight:var(--weight-heavy)}
 header,.line,form,label,.field,.reading,.split{display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap}
 header,.line{justify-content:space-between}
 a{text-decoration:none;color:var(--accent);font-weight:var(--weight-medium)}
 a:hover{text-decoration:underline}
 small,p,.legend{color:var(--fg-muted);line-height:1.65;margin:0}
 small,.legend{font-size:var(--text-xs)}
 .warn{color:var(--status-failed-fg)}
 .field{gap:6px}
 input{width:92px;text-align:right}
 .stats,.row{display:grid;gap:var(--space-3);grid-template-columns:repeat(4,minmax(0,1fr))}
 strong{display:block;font-size:var(--text-2xl);font-weight:var(--weight-bold);line-height:1.35}
 .reading{background:var(--accent-soft);border-radius:var(--radius-control);padding:var(--space-3) var(--space-4);justify-content:space-between}
 .reading strong{color:var(--accent-strong);font-size:var(--text-xl)}
 .period{display:flex;background:var(--bg-pressed);padding:3px;border-radius:var(--radius-control)}
 .period button{border:0;border-radius:var(--radius-sm);font-size:var(--text-sm);background:transparent;color:var(--fg-muted);padding:6px 12px}
 .period button[aria-pressed=true]{background:var(--bg-raised);color:var(--accent);box-shadow:var(--shadow-seg);font-weight:var(--weight-bold)}
 .period button:hover:enabled{color:var(--accent)}
 .split{gap:var(--space-2) var(--space-5);border-top:1px solid var(--line);padding-top:var(--space-3)}
 .tip{color:var(--accent-strong);border-left:2px solid var(--accent-line);padding-left:var(--space-3)}
 .row{grid-template-columns:minmax(0,1fr) 12% 12% minmax(95px,20%);text-align:right;align-items:center;padding:var(--space-2) 0}
 .row>:first-child{text-align:left}
 .label small,.line small{display:block}
 .label{padding-left:var(--space-4);overflow-wrap:anywhere}
 summary::before{position:absolute;left:0;color:var(--accent)}
 details,.line{border-top:1px solid var(--line)}
 summary{position:relative}
 summary:hover b,.amount{color:var(--accent-strong)}
 details p{font-size:var(--text-xs);padding:0 0 var(--space-3) var(--space-4)}
 .line{padding-top:var(--space-3)}
 @media(max-width:620px){
  .sheet{padding:var(--space-4)}
  .stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .row{gap:6px;grid-template-columns:minmax(0,1fr) 32px 32px 76px;font-size:var(--text-xs)}
  .period button{padding-inline:8px;font-size:var(--text-xs)}
  .reading{padding:var(--space-3)}
  strong{font-size:var(--text-xl)}
  form,label{gap:var(--space-2)}
 }
</style>
