<script lang="ts">
 import {onMount} from 'svelte';
 import UsageSection from './UsageSection.svelte';
 import AcpTraces from './AcpTraces.svelte';
 import FieldList,{type Field} from './FieldList.svelte';
 import AccountCard from './AccountCard.svelte';
 import ApiCard from './ApiCard.svelte';
 import AssignSection from './AssignSection.svelte';
 import JobView from './JobView.svelte';
 import RemoteAccess from './RemoteAccess.svelte';
 import AsrSettings from './AsrSettings.svelte';
 import {api} from '../../lib/api';
 import {JobRun} from '../../lib/jobs.svelte';
 import {SettingsModel} from '../../lib/settings.svelte';

 type Section='services'|'usage'|'assign'|'preview'|'asr'|'remote'|'advanced';
 const sections:[Section,string,string][]=[
  ['services','服务与账号','登录 AI 账号、添加 API 连接，以及参考文献解析用的 MinerU。'],
  ['assign','模型分配','选一个默认模型，需要时为某项功能单独指定。'],
  ['usage','用量统计','查看本机发出的模型请求，记录翻译前后的每周剩余额度。'],
  ['preview','原页预览','课件原页图片的生成方式。'],
  ['asr','语音识别','把课堂录音在本机识别成字幕。'],
  ['remote','手机和平板','通过 Tailscale 在手机和平板上打开本应用。'],
  ['advanced','高级','并发数、分段长度等。一般不需要修改。'],
 ];
 const KEY='classroom.next.settingsSection';
 let section=$state<Section>((()=>{try{const v=localStorage.getItem(KEY) as Section;return sections.some(s=>s[0]===v)?v:'services';}catch{return 'services';}})());
 $effect(()=>{try{localStorage.setItem(KEY,section);}catch{/* private mode */}});

 const model=new SettingsModel();
 onMount(()=>{
  model.load();
  // Arriving from "去设置填写" (a reference that failed for lack of a MinerU token): open the card that fixes it.
  let focus='';try{focus=sessionStorage.getItem('settings-focus')||'';sessionStorage.removeItem('settings-focus');}catch{/* private mode */}
  if(focus==='mineru'){section='services';setTimeout(()=>document.getElementById('settings-mineru')?.scrollIntoView({block:'start',behavior:'smooth'}),300);}
 });

 const dirtyOf=(s:Section)=>s==='remote'||s==='asr'||s==='usage'?false:s==='services'?model.servicesDirty:s==='assign'?model.assignDirty:s==='preview'?model.previewDirty:model.advancedDirty;
 const dirty=$derived(!!model.saved&&dirtyOf(section));
 const otherDirty=$derived(model.saved?sections.filter(([id])=>id!==section&&dirtyOf(id)).map(([,label])=>label):[]);

 const mineruFields=$derived.by(():Field[]=>{
  const s=model.saved;const langs:[string,string][]=[['en','英文 (en)'],['ch','中文 (ch)'],['japan','日文 (japan)'],['korean','韩文 (korean)'],['latin','拉丁字母 (latin)']];
  if(s?.mineruLanguage&&!langs.some(([v])=>v===s.mineruLanguage))langs.push([s.mineruLanguage,s.mineruLanguage]);
  return [
   {key:'mineruToken',label:'MinerU API Token',type:'password',placeholder:s?.hasMineruToken&&!model.mineru.clearMineruToken?'已保存，留空则保留':'粘贴 Token'},
   {key:'mineruLanguage',label:'文档语言',type:'select',choices:langs},
   {key:'uploadConcurrency',label:'同时解析的文件数',type:'number',min:1,max:8},
  ];
 });
 const previewFields:Field[]=[
  {key:'previewEngine',label:'预览方式',type:'select',choices:[['auto','自动选择'],['powerpoint','本机 PowerPoint'],['libreoffice','LibreOffice'],['manual','手动提供 PDF 预览']]},
  {key:'browserPath',label:'Edge / Chrome 程序路径',type:'text',placeholder:'留空自动查找',hint:'用于绘制原页'},
  {key:'libreOfficePath',label:'LibreOffice 程序路径',type:'text',placeholder:'留空自动查找'},
 ];
 const advancedFields:Field[]=[
  {key:'acpConcurrency',label:'Antigravity 同时请求数',type:'select',choices:[[1,'1'],[2,'2']],hint:'要超过 2，需先有 Google 官方说明。Claude 订阅也使用这个数。'},
  {key:'chatgptConcurrency',label:'ChatGPT 同时请求数',type:'select',choices:[[1,'1'],[2,'2'],[3,'3'],[4,'4'],[5,'5']],hint:'最多 5。调高会更快用完 ChatGPT 额度；额度用完时会暂停所有 ChatGPT 请求。'},
  {key:'contextConcurrency',label:'材料背景整理并发数',type:'number',min:1,max:8},
  {key:'parseConcurrency',label:'材料解析并发数',type:'number',min:1,max:4},
  {key:'chunkChars',label:'分段字符数',type:'number',min:1500,max:15000},
  {key:'structuredOutput',label:'使用结构化 JSON 输出（模型不支持时取消）',type:'checkbox'},
  {key:'compactPptImages',label:'压缩课件图片后再发送给模型',type:'checkbox'},
  {key:'acpTrace',label:'保存 Antigravity / Claude 完整过程（排查问题用；含课程内容，只存在本机）',type:'checkbox'},
 ];
 const mineruTest=new JobRun();
 async function testMineru(kind:'mineru-connection'|'mineru'){
  const m=$state.snapshot(model.mineru);if(!m.mineruToken)delete m.mineruToken;
  try{await mineruTest.run(()=>api.settingsTest(kind,{...m,uploadConcurrency:Number(m.uploadConcurrency),mineruMode:'cloud',mineruModel:'vlm'}));}catch{/* shown below */}
 }
 function beforeUnload(e:BeforeUnloadEvent){if(sections.some(([id])=>model.saved&&dirtyOf(id)))e.preventDefault();}
</script>

<svelte:window onbeforeunload={beforeUnload}/>

<div class="settings">
 <nav class="nav" aria-label="设置分类">
  {#each sections as [id,label] (id)}
   <button class:on={section===id} aria-current={section===id?'page':undefined} onclick={e=>{section=id;model.error='';model.message='';e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest',behavior:'smooth'});}}>
    {label}{#if model.saved&&dirtyOf(id)}<span class="dot" title="有未保存的修改">●</span>{/if}
   </button>
  {/each}
 </nav>

 <div class="main">
  <div class="body">
   {#if model.loadError}<p class="error">{model.loadError}</p>
   {:else if !model.saved}<p class="muted">正在读取设置…</p>
   {:else}
    {@const info=sections.find(s=>s[0]===section)!}
    <h1>{info[1]}</h1>
    <p class="lead">{info[2]}</p>

    {#if section==='services'}
     <div class="cards">
      <AccountCard kind="acp" {model}/>
      <AccountCard kind="claude" {model}/>
      <AccountCard kind="chatgpt" {model}/>
      <ApiCard {model}/>
      <section class="card" id="settings-mineru">
       <header><h2>MinerU</h2><p>扫描版参考文献的云端识别。自带文字的 PDF 直接读取文字，不上传、不占额度；课件不会上传到 MinerU。</p></header>
       <FieldList fields={mineruFields} draft={model.mineru}/>
       {#if model.saved.hasMineruToken}<label class="check"><input type="checkbox" bind:checked={model.mineru.clearMineruToken}/>保存时清除已存 Token</label>{/if}
       <div class="tests">
        <button class="btn" disabled={mineruTest.state.running} onclick={()=>testMineru('mineru-connection')}>检查连接</button>
        <button class="btn" disabled={mineruTest.state.running} onclick={()=>testMineru('mineru')}>测试解析</button>
       </div>
       <JobView job={mineruTest.state}/>
      </section>
     </div>
    {:else if section==='usage'}
     <UsageSection/>
    {:else if section==='assign'}
     <AssignSection {model}/>
    {:else if section==='preview'}
     <FieldList fields={previewFields} draft={model.preview}/>
    {:else if section==='remote'}
     <RemoteAccess/>
    {:else if section==='asr'}
     <AsrSettings/>
    {:else}
     <FieldList fields={advancedFields} draft={model.advanced}/>
     <AcpTraces enabled={model.saved?.acpTrace===true}/>
    {/if}
   {/if}
  </div>

  {#if model.saved&&section!=='remote'&&section!=='asr'&&section!=='usage'}
   <footer class="savebar">
    <span class="state" class:warn={dirty} role="status">
     {#if model.error}<span class="error">{model.error}</span>
     {:else if dirty}本页有未保存的修改
     {:else if otherDirty.length}{otherDirty.join('、')}有未保存的修改
     {:else}{model.message||'所有修改已保存'}{/if}
    </span>
    <button class="btn btn-primary" onclick={()=>{if(section!=='remote'&&section!=='asr'&&section!=='usage')model.save(section);}} disabled={!dirty||model.saving}>{model.saving?'正在保存…':'保存'}</button>
   </footer>
  {/if}
 </div>
</div>

<style>
 .settings{display:flex;flex-direction:column;height:100%;min-height:0;}
 /* Sections are tabs above the page, so settings never add a third column next to the app sidebar. */
 .nav{display:flex;gap:var(--space-5);flex:none;padding:0 max(var(--space-6),calc((100% - 880px) / 2));border-bottom:1px solid var(--line);background:var(--bg-app);overflow-x:auto;}
 .nav button{position:relative;display:flex;align-items:center;gap:6px;height:44px;padding:0;border:0;border-radius:0;background:transparent;font-size:var(--text-sm);font-weight:var(--weight-medium);color:var(--fg-muted);white-space:nowrap;}
 .nav button{flex:none;}
 .nav button:hover{color:var(--fg);}
 /* Phone width: the tabs scroll sideways; a fade at the right edge says there is more. */
 @media (max-width:640px){.nav{padding:0 var(--space-4);gap:var(--space-4);scrollbar-width:none;-webkit-mask-image:linear-gradient(to right,black calc(100% - 40px),transparent);mask-image:linear-gradient(to right,black calc(100% - 40px),transparent);}.nav::after{content:'';flex:none;width:24px;}}
 .nav button.on{color:var(--accent);}
 .nav button.on::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:2px;background:var(--accent);}
 .nav button:focus-visible{outline:0;box-shadow:var(--focus-ring);border-radius:4px;}
 .dot{width:6px;height:6px;border-radius:50%;background:var(--status-stopped-fg);font-size:0;}
 .main{flex:1;display:flex;flex-direction:column;min-height:0;}
 .body{flex:1;overflow:auto;scrollbar-gutter:stable both-edges;padding:32px var(--space-6) 64px;}
 .body>:global(*){max-width:880px;margin-left:auto;margin-right:auto;}
 h1{font-size:var(--text-2xl);}
 .lead{margin:var(--space-2) auto var(--space-5);max-width:880px;color:var(--fg-muted);font-size:var(--text-sm);font-weight:var(--weight-regular);text-wrap:pretty;}
 .cards{display:flex;flex-direction:column;gap:var(--card-gap);}
 .card{padding:var(--card-pad);border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-raised);box-shadow:var(--shadow-card);display:flex;flex-direction:column;gap:var(--space-3);}
 .card header h2{font-size:var(--text-lg);font-weight:var(--weight-heavy);}
 .card header p{margin:var(--space-1) 0 0;max-width:640px;color:var(--fg-muted);font-size:var(--text-sm);text-wrap:pretty;}
 .check{display:flex;align-items:center;gap:var(--space-2);font-size:var(--text-sm);}
 .tests{display:flex;gap:var(--space-2);}
 .savebar{display:flex;align-items:center;justify-content:flex-end;gap:var(--space-3);padding:var(--space-3) max(var(--space-6),calc((100% - 880px) / 2));border-top:1px solid var(--line);background:var(--bg-raised);}
 .state{font-size:var(--text-sm);color:var(--fg-muted);}
 .state.warn{color:var(--status-stopped-fg);}
 .error{color:var(--status-failed-fg);}
 .muted{color:var(--fg-muted);}
 @media (max-width:640px){.body{padding:var(--space-5) var(--space-4) 64px;scrollbar-gutter:auto;}}
</style>
