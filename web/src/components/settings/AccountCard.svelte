<script lang="ts">
 // An account-based service (Antigravity, Claude or ChatGPT): sign in once, then its models can be chosen anywhere.
 // Claude runs through Claude Code on this computer (claude-agent-acp.exe): its sign-in is Claude Code's own.
 import {onMount} from 'svelte';
 import JobView from './JobView.svelte';
 import ModelRow from './ModelRow.svelte';
 import {api,ApiError,type ChatgptStatus} from '../../lib/api';
 import {acpAccount,claudeAccount,acpErrorStatus} from '../../lib/acp-account.svelte';
 import {providerOf,isAcpKind,KIND_NAMES,type AccountKind,type SettingsModel} from '../../lib/settings.svelte';

 let {kind,model}:{kind:AccountKind;model:SettingsModel}=$props();
 const acp=$derived(isAcpKind(kind)),claude=$derived(kind==='claude'),name=$derived(KIND_NAMES[kind]);
 const program=$derived(claude?model.claudeExecutable:model.acpExecutable);
 // Sorted by name so the list does not reorder after a save.
 const inUse=$derived(model.profiles.filter(p=>providerOf(p)===kind&&model.saved?.modelProfiles.some(x=>x.id===p.id)).sort((a,b)=>(a.name||'').localeCompare(b.name||'')));
 const available=$derived(model.accountModels[kind]);
 const nameOf=(id:string)=>available.find(m=>m.modelId===id)?.name||id;

 // ---- Antigravity ----
 // Sign-in state is shared (lib/acp-account) so it survives switching settings pages.
 const account=$derived(kind==='claude'?claudeAccount:acpAccount),job=$derived(account.job),quiet=$derived(account.quiet);
 // The backend makes an account action wait for any Antigravity or Claude account action under way
 // (they share one program pool), so both cards' sign-in and sign-out buttons wait too.
 const accountsBusy=$derived(acpAccount.busy||claudeAccount.busy);
 let showPath=$state(false);
 // The backend signs in and lists models as two steps: "login" only authenticates
 // (reusing a valid sign-in), "inspect" opens a session and reads the model list.
 // A saved Google sign-in stays valid between visits. On opening the page we quietly
 // read the model list ("inspect" never opens a sign-in page): success means still signed in.
 const acpStatus=$derived(account.status),acpProblem=$derived(account.problem);
 function failed(e:unknown){const m=(e as Error).message||'';account.status=acpErrorStatus(m);account.problem=m;}
 async function silentCheck(){
  account.status='checking';account.problem='';
  try{
   const result:any=await quiet.run(()=>api.modelTest('inspect',model.accountProbe(kind)));
   if(Array.isArray(result?.models))model.setAccountModels(kind,result.models);
   if(kind==='acp')model.setThinkingLevels(result?.thinking?.options||[]);
   account.status='ok';
  }catch(e){failed(e);}
 }
 async function signIn(){
  try{
   if(account.status!=='ok'){await job.run(()=>api.modelTest('login',model.accountProbe(kind)));account.status='ok';account.problem='';}
   const result:any=await job.run(()=>api.modelTest('inspect',model.accountProbe(kind)));
   const models=Array.isArray(result?.models)?result.models:[];
   model.setAccountModels(kind,models);if(kind==='acp')model.setThinkingLevels(result?.thinking?.options||[]);account.status='ok';account.problem='';
   job.state.message=models.length?'已登录，读取到 '+models.length+' 个可用模型。现在可以在“模型分配”中选择它们。':'已登录，但 '+name+' 没有返回可用模型。请稍后点“刷新可用模型”重试。';
  }catch(e){if(account.status!=='ok')failed(e);/* the message is shown by JobView */}
 }
 let confirmLogout=$state(false),logoutMessage=$state('');
 // Signed in (or models read before) is enough to sign out; no model needs to be chosen first.
 const canLogout=$derived(inUse.length>0||acpStatus==='ok'||available.length>0);
 async function logout(){
  confirmLogout=false;logoutMessage='正在退出…';
  // Without a chosen model, sign out with the same account probe that signing in uses.
  try{const probe=model.accountProbe(kind);const r=await api.acpLogout(inUse[0]?.id||probe.id,inUse.length?undefined:probe);logoutMessage=r?.message||'已退出登录。';model.setAccountModels(kind,[]);account.status='needLogin';account.problem='';}
  catch(e){logoutMessage=(e as Error).message;}
 }

 // ---- ChatGPT ----
 let status=$state<ChatgptStatus|null>(null),chatError=$state(''),authUrl=$state(''),waiting=$state(false);
 async function refresh(){try{status=await api.chatgptStatus();chatError='';}catch(e){chatError=(e as Error).message;}}
 async function chatSignIn(reconsent=false){
  chatError='';authUrl='';
  try{
   const {authorizationUrl}=await api.chatgptLogin(reconsent);
   const u=new URL(authorizationUrl);
   if(u.origin!=='https://auth.openai.com'||u.pathname!=='/api/accounts/authorize')throw new Error('授权地址无效。');
   authUrl=authorizationUrl;waiting=true;
   for(let i=0;i<120&&waiting;i++){await new Promise(r=>setTimeout(r,2500));await refresh();if(status?.connected){await readChatModels();break;}if(!status?.pending)break;}
  }catch(e){chatError=e instanceof ApiError?e.message:(e as Error).message;}
  finally{waiting=false;authUrl='';}
 }
 async function readChatModels(){try{model.setAccountModels('chatgpt',(await api.chatgptModels()).models);chatError='';}catch(e){chatError=(e as Error).message;}}
 async function disconnect(){try{await api.chatgptDisconnect();model.setAccountModels('chatgpt',[]);await refresh();}catch(e){chatError=(e as Error).message;}}
 // Only check when the account has been used before, so a fresh install starts nothing.
 onMount(()=>{if(!acp)refresh();else if(account.status==='unknown'&&!model.saved?.testCopy&&!account.busy&&program&&(inUse.length||available.length))silentCheck();});
 const acpLabel=$derived(
  acpStatus==='checking'?'正在确认登录…':
  acpStatus==='ok'?'已登录 · 可用模型 '+available.length+' 个':
  acpStatus==='needLogin'?'需要登录':
  acpStatus==='error'?'无法确认登录':
  available.length?'可用模型 '+available.length+' 个':'尚未登录');
</script>

<section class="card">
 <header>
  <div>
   <h2>{kind==='acp'?'Antigravity 账号':claude?'Claude 订阅':'ChatGPT 订阅'}</h2>
   <p>{kind==='acp'?'用你的 Google 账号登录 Antigravity，不需要 API 密钥；用量由 Antigravity 账号计算，额度请到 Antigravity 查看。':claude?'通过这台电脑上的 Claude Code 使用你的 Claude 订阅（Pro / Max），不需要 API 密钥；用量与你平时用 Claude 共用订阅额度。':'用你的 ChatGPT 账号授权，按订阅额度使用。'}</p>
  </div>
  {#if acp}
   <span class="state" class:ok={acpStatus==='ok'} class:warn={acpStatus==='needLogin'||acpStatus==='error'} title={acpProblem||undefined}>{acpLabel}</span>
  {:else}
   <span class="state" class:ok={status?.connected}>{status?.connected?'已连接'+(status.email?' · '+status.email:''):status?.pending||waiting?'等待授权…':'未连接'}</span>
  {/if}
 </header>

 {#if acp}
  {#if claude}
  <div class="line">
   <span class="muted">程序：{model.claudeExecutable?model.claudeSource||'已设置':'未找到随包的 claude-agent-acp.exe'}</span>
   {#if model.claudeExecutable}<button class="btn btn-quiet btn-text" type="button" onclick={()=>showPath=!showPath}>{showPath?'收起':'更改程序位置'}</button>{/if}
  </div>
  {#if showPath||!model.claudeExecutable}
   <label class="path">
    <span>Claude Agent ACP 程序完整路径（claude-agent-acp.exe）</span>
    <input type="text" bind:value={model.claudePath} placeholder={model.claudeExecutable||'C:\\…\\claude-agent-acp.exe'} spellcheck="false"/>
    <small>留空使用{model.saved?.claudeBundled?'随包自带的程序':'已保存的路径'}。也可以从 <a href="https://github.com/agentclientprotocol/claude-agent-acp/releases" target="_blank" rel="noopener noreferrer">Claude Agent ACP 的发布页</a> 下载 Windows 压缩包，完整解压，claude-agent-acp.exe 要和同一包里的 claude.exe 放在同一文件夹。</small>
   </label>
  {/if}
  {:else}
  <div class="line">
   <span class="muted">程序：{model.acpExecutable?model.acpSource||'已设置':'未找到随包的 agy_acp_server.exe'}</span>
   <button class="btn btn-quiet btn-text" type="button" onclick={()=>showPath=!showPath}>{showPath?'收起':'更改程序位置'}</button>
  </div>
  {#if showPath||!model.acpExecutable}
   <label class="path">
    <span>Antigravity 程序完整路径（agy_acp_server.exe 或 agy.exe）</span>
    <input type="text" bind:value={model.acpPath} placeholder={model.acpExecutable||'C:\\…\\agy_acp_server.exe'} spellcheck="false"/>
    <small>留空使用{model.saved?.acpBundled?'随包自带的程序':'已保存的路径'}。独立版需与同版本 localharness_external.exe 放在同一文件夹。</small>
   </label>
  {/if}
  {/if}
  <div class="actions">
   <button class="btn" type="button" disabled={accountsBusy||!program} onclick={signIn}>{acpStatus==='ok'?'刷新可用模型':acpStatus==='needLogin'?'重新登录':'登录并读取模型'}</button>
   {#if canLogout}
    {#if confirmLogout}
     <span class="confirm">退出后，所有 {name} 模型都需要重新登录才能使用。<button class="btn" type="button" onclick={logout}>确定退出</button><button class="btn btn-quiet" type="button" onclick={()=>confirmLogout=false}>取消</button></span>
    {:else}<button class="btn btn-quiet" type="button" disabled={accountsBusy} onclick={()=>confirmLogout=true}>退出登录</button>{/if}
   {/if}
  </div>
  {#if claude&&acpStatus!=='ok'}<p class="muted small">点“{acpStatus==='needLogin'?'重新登录':'登录并读取模型'}”会弹出 Claude Code 的登录窗口，在窗口和浏览器中用你的 Claude 账号完成登录；已登录过 Claude Code 时可能直接完成。登录由 Claude Code 自己处理，本应用不读取账号或令牌。</p>{/if}
  {#if acpStatus==='needLogin'}<p class="muted small">{name} 的登录已失效，点“重新登录”{claude?'，在弹出的窗口中重新登录':'在浏览器中完成授权'}。</p>
  {:else if acpStatus==='error'}<p class="error small">无法确认登录：{acpProblem}</p>{/if}
  {#if logoutMessage}<p class="muted small">{logoutMessage}</p>{/if}
  <JobView job={job.state}/>
 {:else}
  <div class="actions">
   {#if !status?.connected}<button class="btn" type="button" disabled={waiting} onclick={()=>chatSignIn(false)}>登录 ChatGPT</button>{/if}
   {#if status?.permissionDeclined}<button class="btn" type="button" onclick={()=>chatSignIn(true)}>重新授权</button>{/if}
   {#if status?.connected}<button class="btn" type="button" onclick={readChatModels}>{available.length?'刷新可用模型':'读取可用模型'}</button><button class="btn btn-quiet" type="button" onclick={disconnect}>断开连接</button>{/if}
   <a class="btn btn-quiet btn-text" href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">管理使用量</a>
  </div>
  {#if authUrl}<p class="muted small">如果浏览器没有自动打开，请<a href={authUrl} target="_blank" rel="noopener noreferrer">打开 ChatGPT 授权页面</a>，授权由你本人完成。</p>{/if}
  {#if chatError||status?.error}<p class="error small" role="alert">{chatError||status?.error}</p>{/if}
 {/if}

 {#if inUse.length}
  <div class="models">
   <h3>已在使用的模型</h3>
   {#each inUse as p (p.id)}<ModelRow profile={p} {model} label={nameOf(p.model)}/>{/each}
  </div>
 {:else if available.length}
  <p class="muted small">到“模型分配”中为功能选择 {name} 模型后，会出现在这里。</p>
 {/if}
</section>

<style>
 .card{padding:var(--card-pad);border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-raised);box-shadow:var(--shadow-card);display:flex;flex-direction:column;gap:var(--space-3);}
 header{display:flex;justify-content:space-between;align-items:flex-start;gap:var(--space-4);}
 h2{font-size:var(--text-lg);font-weight:var(--weight-heavy);}
 header p{margin:var(--space-1) 0 0;max-width:640px;color:var(--fg-muted);font-size:var(--text-sm);text-wrap:pretty;}
 .state{flex:none;display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:var(--radius-pill);background:var(--status-idle-bg);color:var(--status-idle-fg);font-size:var(--text-xs);font-weight:var(--weight-bold);}
 .state.warn{background:var(--status-stopped-bg);color:var(--status-stopped-fg);}
 .state.ok{background:var(--status-done-bg);color:var(--status-done-fg);}
 .line{display:flex;align-items:center;gap:var(--space-2);font-size:var(--text-sm);}
 .path{display:flex;flex-direction:column;gap:6px;font-size:var(--text-sm);font-weight:var(--weight-bold);}
 .path small{font-weight:var(--weight-regular);}
 .path small{color:var(--fg-muted);font-size:var(--text-xs);}
 .actions{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2);}
 .confirm{display:inline-flex;flex-wrap:wrap;align-items:center;gap:var(--space-2);font-size:var(--text-sm);}
 .models h3{font-size:var(--text-sm);margin:var(--space-2) 0 var(--space-1);color:var(--fg-muted);font-weight:var(--weight-medium);}
 .muted{color:var(--fg-muted);}
 .small{margin:0;font-size:var(--text-xs);}
 .error{color:var(--status-failed-fg);}
</style>
