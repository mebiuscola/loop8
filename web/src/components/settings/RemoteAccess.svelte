<script lang="ts">
 // Phone and tablet access through Tailscale Serve (card 014). Saved on its own, not with the save bar.
 import {onMount} from 'svelte';
 import {api,type RemoteAccess} from '../../lib/api';

 let status=$state<RemoteAccess|null>(null);
 let enabled=$state(false),hosts=$state(''),logins=$state('');
 let loadError=$state(''),error=$state(''),message=$state(''),saving=$state(false),copied=$state(false);

 const lines=(t:string)=>t.split(/[\n,]+/).map(x=>x.trim()).filter(Boolean);
 function adopt(s:RemoteAccess){status=s;enabled=s.enabled;hosts=s.hosts.join('\n');logins=s.logins.join('\n');}
 onMount(()=>{
  api.remoteAccess().then(adopt,e=>{loadError=(e as Error).message;});
  // A phone refused a moment ago shows up here without reloading (only while nothing is being edited).
  const timer=setInterval(async()=>{if(!status||status.remote||dirty||saving)return;try{const s=await api.remoteAccess();if(!dirty&&!saving)adopt(s);}catch{/* next time */}},5000);
  return ()=>clearInterval(timer);
 });

 const dirty=$derived(!!status&&(enabled!==status.enabled||lines(hosts).join('\n')!==status.hosts.join('\n')||lines(logins).join('\n')!==status.logins.join('\n')));
 const command=$derived(status?`tailscale serve --bg ${status.port}`:'');

 async function save(){
  saving=true;error='';message='';
  try{adopt(await api.saveRemoteAccess({enabled,hosts:lines(hosts),logins:lines(logins)}));message=!enabled?'已保存，只允许本机访问。':status?.logins.length?'已保存，手机和平板现在可以访问。':'已保存。还没有允许的账号：用手机访问一次，被拒绝的账号会显示在这里。';}
  catch(e){error=(e as Error).message;}
  finally{saving=false;}
 }
 function allowRejected(){
  const r=status?.lastRejected;if(!r)return;
  if(!lines(logins).includes(r.login))logins=[...lines(logins),r.login].join('\n');
  if(!lines(hosts).includes(r.host))hosts=[...lines(hosts),r.host].join('\n');
 }
 async function copy(){try{await navigator.clipboard.writeText(command);copied=true;setTimeout(()=>copied=false,1500);}catch{/* select by hand */}}
</script>

{#if loadError}<p class="error">{loadError}</p>
{:else if !status}<p class="muted">正在读取…</p>
{:else if status.remote}
 <section class="card">
  <p>你正在用手机或平板通过 Tailscale 访问（账号 {status.login}）。</p>
  <p class="muted">这里的设置只能在电脑上修改。远程访问时也不能修改其他设置、登录或退出模型账号、删除或清除内容；这些请回到电脑上操作。</p>
 </section>
{:else}
 <div class="cards">
  <section class="card">
   <header><h2>第一次设置</h2><p>通过 Tailscale 在手机和平板上打开本应用。只有登录了你的 Tailscale 账号的设备能访问，资料不会公开到互联网。</p></header>
   <ol class="steps">
    <li>在这台电脑和手机、平板上安装 Tailscale，并登录同一个账号。</li>
    <li>在 Tailscale 网页后台的 DNS 页面打开 MagicDNS 和 HTTPS Certificates。证书会被公开记录电脑名称，所以开启前先把 tailnet 名称换成随机名，并把这台电脑的名称改成不含个人信息的名字。</li>
    <li>
     在这台电脑上打开命令提示符，运行下面的命令。它会显示一个以 <code>.ts.net</code> 结尾的地址，把它填到下面。
     <div class="command"><code>{command}</code><button class="btn" onclick={copy}>{copied?'已复制':'复制'}</button></div>
     <small class="muted">只用 <code>tailscale serve</code>，不要用 <code>tailscale funnel</code>（funnel 会公开到互联网，本应用也会拒绝）。不再需要时运行 <code>tailscale serve reset</code> 关闭。</small>
    </li>
    <li>填写地址和你的 Tailscale 账号，打开开关并保存。然后在手机浏览器打开 <code>https://</code> 加上这个地址。</li>
   </ol>
  </section>

  <section class="card">
   <header><h2>访问设置</h2><p>关闭时与以前一样，只有这台电脑能打开本应用。</p></header>
   <label class="check"><input type="checkbox" bind:checked={enabled}/><span>允许手机和平板通过 Tailscale 访问</span></label>
   <label class="field"><span>本机的 Tailscale 地址</span><textarea rows="2" bind:value={hosts} placeholder="desk.tail1234.ts.net" spellcheck="false"></textarea><small>每行一个，最多 8 个。</small></label>
   <label class="field"><span>允许的 Tailscale 账号</span><textarea rows="2" bind:value={logins} placeholder="you@example.com" spellcheck="false"></textarea><small>登录 Tailscale 用的账号（通常是邮箱）。不确定时，先保存地址并打开开关，用手机访问一次，被拒绝的账号会显示在这里。</small></label>
   {#if status.lastRejected}
    <div class="notice" role="status">
     <span>刚才有设备用账号 <strong>{status.lastRejected.login}</strong> 访问被拒绝。</span>
     <button class="btn" onclick={allowRejected}>允许这个账号</button>
    </div>
   {/if}
   <p class="muted">手机和平板上不能修改设置、登录或退出模型账号、删除或清除内容；阅读、课堂、课前问题、提问和启动生成都可以（生成在这台电脑上运行，会用模型额度）。这台电脑睡眠时手机无法打开。</p>
   <div class="actions">
    {#if error}<span class="error">{error}</span>{:else if message}<span class="muted" role="status">{message}</span>{/if}
    <button class="btn btn-primary" disabled={!dirty||saving} onclick={save}>{saving?'正在保存…':'保存'}</button>
   </div>
  </section>
 </div>
{/if}

<style>
 .cards{display:flex;flex-direction:column;gap:var(--space-4);max-width:1080px;}
 .card{padding:var(--space-4) var(--space-5);border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-surface);display:flex;flex-direction:column;gap:var(--space-3);}
 .card header h2{font-size:var(--text-lg);}
 .card header p,.card p{margin:var(--space-1) 0 0;font-size:var(--text-sm);}
 .steps{margin:0;padding-left:var(--space-5);display:flex;flex-direction:column;gap:var(--space-2);font-size:var(--text-sm);}
 .command{display:flex;align-items:center;gap:var(--space-2);margin:var(--space-2) 0;}
 .command code{padding:var(--space-1) var(--space-2);border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--bg-raised);}
 .check{display:flex;align-items:center;gap:var(--space-2);font-size:var(--text-sm);}
 .field{display:flex;flex-direction:column;gap:var(--space-1);font-size:var(--text-sm);max-width:520px;}
 .field textarea{font:inherit;padding:var(--space-2);border:1px solid var(--line-strong);border-radius:var(--radius-sm);background:var(--bg-raised);resize:vertical;}
 .field small,small{color:var(--fg-muted);font-size:var(--text-xs);}
 .notice{display:flex;align-items:center;gap:var(--space-3);padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);background:var(--status-stopped-bg);color:var(--status-stopped-fg);font-size:var(--text-sm);}
 .actions{display:flex;align-items:center;justify-content:flex-end;gap:var(--space-3);}
 .muted{color:var(--fg-muted);}
 .error{color:var(--status-failed-fg);font-size:var(--text-sm);}
</style>
