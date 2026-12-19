<script lang="ts">
 // Settings → 语音识别 (card 018): the parts local speech recognition needs, downloaded only when the
 // user clicks. Not saved with the save bar; each download stands on its own.
 import {onMount} from 'svelte';
 import {api,ApiError,type AsrStatus,type AsrComponent} from '../../lib/api';

 let status=$state<AsrStatus|null>(null),loadError=$state(''),error=$state('');
 const running=$derived(!!status?.components.some(c=>c.job?.status==='running'));
 async function refresh(){try{status=await api.asrStatus();loadError='';}catch(e){loadError=e instanceof ApiError?e.message:String(e);}}
 onMount(()=>{
  refresh();
  const timer=setInterval(()=>{if(running)refresh();},1000);
  return ()=>clearInterval(timer);
 });
 async function act(run:()=>Promise<AsrStatus>){error='';try{status=await run();}catch(e){error=e instanceof ApiError?e.message:String(e);}}
 const mb=(n:number)=>n>=1e9?(n/1e9).toFixed(2)+' GB':Math.max(1,Math.round(n/1e6))+' MB';
 const missingAll=$derived(status?.components.filter(c=>c.supported&&!c.installed&&c.job?.status!=='running')||[]);
 async function installSome(list:AsrComponent[]){for(const c of list)await act(()=>api.asrInstall(c.id));}
 const installAll=()=>installSome(missingAll);
 function stateText(c:AsrComponent){
  if(c.job?.status==='running')return '下载中 '+Math.floor(c.job.received/Math.max(1,c.job.total)*100)+'%';
  if(c.installed)return '已下载';
  if(!c.supported)return '这台电脑不支持';
  return '未下载';
 }
</script>

{#if loadError}<p class="error">{loadError}</p>
{:else if !status}<p class="muted">正在读取…</p>
{:else}
 <div class="cards">
  <section class="card">
   <header>
    <h2>本机识别录音</h2>
    <p>在课堂页把录音识别成字幕。识别全部在这台电脑上进行，录音不会上传。下面的组件只在你点“下载”时从网上取一次，下载后核对校验值，放在应用文件夹的 asr 文件夹里。</p>
   </header>
   <ul class="models" aria-label="识别模型">
    {#each status.models as m (m.id)}
     <li><strong>{m.name}</strong><span class="muted">{m.languages}{m.summary?' · '+m.summary:''}</span>
      {#if m.missing.length}<span class="tag">还需要：{m.missing.join('、')}</span>
       {@const need=status.components.filter(c=>m.missingIds.includes(c.id)&&c.supported&&c.job?.status!=='running')}
       {#if need.length&&status.models.length>1}<button class="btn" onclick={()=>installSome(need)}>下载这些（{mb(need.reduce((n,c)=>n+c.size,0))}）</button>{/if}
      {:else}<span class="tag ok">可以使用</span>{/if}
      {#if status.models.length>1}{#if m.id===status.defaultModel}<span class="tag ok">默认</span>{:else if !m.missing.length}<button class="btn btn-quiet" onclick={()=>act(()=>api.asrDefault(m.id))}>设为默认</button>{/if}{/if}</li>
    {/each}
   </ul>
   {#if status.models.length>1}<p class="muted">识别时在课堂页的“识别录音”小窗里选模型，预先选好的是默认模型；每个模型给同一段录音只留一份结果，再识别会替换它。</p>{/if}
   <p class="muted">自动区分讲师和学生：{status.speakers?.installed?'已可用，每次识别后自动标出。':'可选。下载“讲师 / 学生区分模型”（约 46 MB）后，每次识别都会自动标出。'}说得最多且明显占优的人标为讲师，其他能分清的人标为学生，拿不准的不标；没有明显的主讲人时都不标。这是机器判断，生成讲稿时照此使用。</p>
   {#if missingAll.length>1}<div><button class="btn btn-primary" onclick={installAll}>全部下载（{mb(missingAll.reduce((n,c)=>n+c.size,0))}）</button></div>{/if}
   {#if error}<p class="error">{error}</p>{/if}
  </section>

  <section class="card">
   <header><h2>组件</h2><p>语音识别要用的程序和模型，下载到本机后离线运行。</p></header>
   <table>
    <thead><tr><th>组件</th><th>大小</th><th>许可 · 来源</th><th>状态</th><th></th></tr></thead>
    <tbody>
     {#each status.components as c (c.id)}
      <tr>
       <td>{c.name}</td>
       <td class="num">{mb(c.size)}</td>
       <td class="muted">{c.license} · {c.credit}</td>
       <td>
        <span class="state" class:ok={c.installed}>{stateText(c)}</span>
        {#if c.job?.status==='running'}<progress max={c.job.total} value={c.job.received}></progress>{/if}
        {#if c.job?.status==='error'}<span class="error">{c.job.error}</span>{/if}
       </td>
       <td class="end">
        {#if c.job?.status==='running'}<button class="btn" onclick={()=>act(()=>api.asrInstallCancel(c.id))}>取消</button>
        {:else if c.supported}<button class="btn" onclick={()=>act(()=>api.asrInstall(c.id))}>{c.installed?'重新下载':'下载'}</button>{/if}
       </td>
      </tr>
     {/each}
    </tbody>
   </table>
   <p class="fine">许可：Parakeet 模型按 CC-BY-4.0 署名使用；Whisper 模型和 whisper.cpp 为 MIT 许可，Whisper 识别程序里带有 NVIDIA 的 CUDA 运行库；FFmpeg 为 GPL 程序。本应用只把 FFmpeg 和 Whisper 识别程序当作独立程序调用。Whisper 第一次在显卡上运行时，显卡驱动可能要先准备几分钟。</p>
  </section>
 </div>
{/if}

<style>
 .cards{display:flex;flex-direction:column;gap:var(--card-gap);}
 .card{padding:var(--card-pad);border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-raised);box-shadow:var(--shadow-card);display:flex;flex-direction:column;gap:var(--space-3);}
 .card header h2{font-size:var(--text-lg);}
 .card header p{margin:var(--space-1) 0 0;color:var(--fg-muted);font-size:var(--text-sm);}
 .models{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--space-2);font-size:var(--text-sm);}
 .models li{display:flex;gap:var(--space-3);align-items:center;flex-wrap:wrap;}
 .tag{padding:2px var(--space-2);border-radius:999px;background:var(--status-idle-bg);color:var(--status-idle-fg);font-size:var(--text-xs);}
 .tag.ok,.ok{color:var(--status-done-fg);}
 .tag.ok{background:var(--status-done-bg);}
 table{width:100%;border-collapse:collapse;font-size:var(--text-sm);}
 th{text-align:left;font-weight:var(--weight-medium);color:var(--fg-muted);font-size:var(--text-xs);padding:var(--space-1) var(--space-2);border-bottom:1px solid var(--line);}
 td{height:52px;padding:var(--space-2);border-bottom:1px solid var(--line);vertical-align:middle;}
 tbody tr:last-child td{border-bottom:0;}
 .fine{margin:0;max-width:72ch;color:var(--fg-subtle);font-size:var(--text-xs);line-height:1.6;}
 td .error{display:block;margin-top:var(--space-1);}
 .num,.state{white-space:nowrap;}
 .end{text-align:right;white-space:nowrap;}
 progress{display:block;width:140px;margin-top:var(--space-1);}
 .muted{color:var(--fg-muted);}
 .error{color:var(--status-failed-fg);}
</style>
