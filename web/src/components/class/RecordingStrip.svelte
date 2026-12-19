<script lang="ts">
 // “录音和字幕” (cards 024, 034): always shown under the class toolbar. It says which recording and
 // which subtitles the class uses (and which model recognised them), and holds every recording and
 // subtitle action: recognise, upload or replace, and the list of subtitle versions.
 import Modal from '../Modal.svelte';
 import Menu from '../Menu.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import {api,ApiError,type AsrStatus,type Project,type Session,type SourceFile,type SubtitleDeletePlan} from '../../lib/api';

 let {project,session,asr,locked=false,uploadLocked=false,recognising=false,onrecognize,onupload,onchanged}:{
  project:Project;session:Session;asr:AsrStatus|null;locked?:boolean;uploadLocked?:boolean;recognising?:boolean;
  onrecognize:()=>void;onupload:(kind:'srt'|'audio')=>void;onchanged:()=>Promise<void>;
 }=$props();

 const recording=$derived(session.audio?project.files.find(f=>f.id===session.audio!.fileId):undefined);
 const versions=$derived(project.files.filter(f=>f.role==='srt'&&f.sessionId===session.id));
 const current=$derived(versions.find(f=>f.id===session.srtId));
 let open=$state(false),busy=$state(''),error=$state('');
 let confirm=$state<SubtitleDeletePlan|null>(null);
 let uploadMenu=$state(false),rowMenu=$state(''),expanded=$state(false);

 const date=(iso?:string)=>{if(!iso)return '';const d=new Date(iso);return (d.getMonth()+1)+'-'+d.getDate();};
 function title(f:SourceFile){return f.origin?'自动识别 · '+f.origin.modelName:'上传的字幕';}
 function detail(f:SourceFile){
  const o=f.origin;if(!o)return f.name;
  const s=o.speakers;
  const who=!s?'没标说话人':s.error?'区分讲师和学生没有成功':s.lecturer?'已标讲师'+(s.students?'和学生':''):'没有明显的主讲人，未标';
  return [date(o.created)+' 识别',who,o.audioId!==recording?.id?'来自换掉的旧录音':''].filter(Boolean).join(' · ');
 }
 const canLabel=(f:SourceFile)=>!!asr?.speakers?.installed&&!!f.origin&&f.origin.audioId===recording?.id&&!f.origin.replacedBy&&(!f.origin.speakers||!!f.origin.speakers.error)&&asr.models.some(m=>m.id===f.origin!.model&&!m.missing.length);

 async function act(label:string,work:()=>Promise<unknown>){
  busy=label;error='';
  try{await work();await onchanged();}
  catch(e){error=e instanceof ApiError?e.message:String(e);}
  finally{busy='';}
 }
 const use=(f:SourceFile)=>act('use',()=>api.sessionSrt(project.id,session.id,f.id));
 const label=(f:SourceFile)=>{rowMenu='';return act('label',()=>api.transcribe(project.id,session.id,{model:f.origin!.model,labelOnly:true}));};
 async function askDelete(f:SourceFile){
  rowMenu='';error='';
  try{confirm=await api.subtitleDeletePlan(project.id,f.id);}catch(e){error=e instanceof ApiError?e.message:String(e);}
 }
 async function remove(){
  const plan=confirm;if(!plan)return;
  await act('delete',()=>api.subtitleDelete(project.id,plan.fileId));
  if(!error)confirm=null;
 }
 const pick=(kind:'srt'|'audio')=>{uploadMenu=false;onupload(kind);};
</script>

<section class="strip" class:expanded aria-label="录音和字幕">
 <!-- Phone width: the strip folds into one line; tapping it shows the details and actions. -->
 <button class="fold" type="button" aria-expanded={expanded} onclick={()=>expanded=!expanded}>
  <span class="fold-title">录音和字幕</span>
  <span class="muted">{[recording?'有录音':'无录音',current?(current.origin?'自动识别字幕':'上传的字幕'):'无字幕'].join(' · ')}</span>
  <span class="chev" aria-hidden="true"></span>
 </button>
 <div class="line">
  <div class="facts">
   <span class="fact"><span class="k">录音</span>{#if recording}<strong title={recording.name}>{recording.name}</strong>{:else}<span class="muted">还没有录音（可选）</span>{/if}</span>
   <span class="fact"><span class="k">字幕</span>{#if current}<span class="v">使用中：<strong>{title(current)}</strong>{' '}<span class="muted">{current.origin?detail(current):current.name}</span></span>{:else}<span class="muted">还没有字幕</span>{/if}</span>
  </div>
  <div class="end">
   {#if recording&&!recognising}<button class="btn btn-quiet btn-sm" disabled={locked||!!busy} onclick={onrecognize}>识别录音</button>{/if}
   {#if versions.length}<button class="btn btn-quiet btn-sm" aria-expanded={open} onclick={()=>open=!open}>{open?'收起字幕版本':'字幕版本（'+versions.length+'）'}</button>{/if}
   <span class="wrap">
    <button class="btn btn-quiet btn-sm" aria-haspopup="menu" aria-expanded={uploadMenu} disabled={uploadLocked} onclick={()=>uploadMenu=!uploadMenu}>上传</button>
    {#if uploadMenu}
     <Menu label="上传录音或字幕" onclose={()=>uploadMenu=false}>
      <button role="menuitem" onclick={()=>pick('srt')}>{current?'替换字幕':'上传字幕'}<small>.srt</small></button>
      <button role="menuitem" onclick={()=>pick('audio')}>{recording?'替换录音':'上传录音'}<small>MP3、M4A、WAV…</small></button>
     </Menu>
    {/if}
   </span>
  </div>
 </div>
 {#if open}
  <ul class="versions" aria-label="本节的字幕">
   {#each versions as f (f.id)}
    {@const inUse=f.id===session.srtId}
    {@const basis=!!session.generation&&session.sourceSrtId===f.id}
    <li class:current={inUse}>
     <span class="mark" aria-hidden="true"></span>
     <span class="what"><span class="name"><strong>{title(f)}</strong>{#if inUse}<span class="tag ok">使用中</span>{/if}{#if basis&&!inUse}<span class="tag">现在的讲稿按它生成</span>{/if}</span>
      <small>{detail(f)}{#if f.origin?.replacedBy} · 已有新的识别结果，重新生成讲稿后自动删除{/if}</small></span>
     <span class="act">{#if !inUse&&!f.origin?.replacedBy}<button class="btn btn-sm" disabled={locked||!!busy} onclick={()=>use(f)}>改用</button>{/if}</span>
     <span class="wrap">
      <button class="btn icon" aria-haspopup="menu" aria-expanded={rowMenu===f.id} aria-label={'更多 · '+title(f)} onclick={()=>rowMenu=rowMenu===f.id?'':f.id}>⋯</button>
      {#if rowMenu===f.id}
       <Menu label={'字幕 · '+title(f)} onclose={()=>rowMenu=''}>
        {#if canLabel(f)&&!recognising}<button role="menuitem" disabled={locked||!!busy} onclick={()=>label(f)}>补标讲师和学生</button><hr/>{/if}
        <span class="menu-label">下载</span>
        <a role="menuitem" href={api.sourceUrl(project.id,f.id)}>SRT 字幕</a>
        <a role="menuitem" href={api.subtitleUrl(project.id,f.id,'vtt')}>WebVTT 字幕</a>
        <a role="menuitem" href={api.subtitleUrl(project.id,f.id,'txt')}>纯文本</a>
        {#if f.origin&&!inUse&&!basis}<hr/><button role="menuitem" class="danger" disabled={locked||!!busy} onclick={()=>askDelete(f)}>删除这份识别结果…</button>{/if}
       </Menu>
      {/if}
     </span>
    </li>
   {/each}
  </ul>
  {#if versions.some(f=>f.origin)}<p class="hint">同一个模型再识别一次会替换它之前的那份；上传的字幕不会被替换或删除。</p>{/if}
 {/if}
 {#if error}<ErrorNote text={error}/>{/if}
</section>

{#if confirm}
 <Modal title="删除这份识别结果？" onclose={()=>confirm=null} busy={busy==='delete'}>
  <p>{confirm.model?'自动识别 · '+confirm.model:confirm.name}</p>
  <p class="muted">只删除这份识别出来的字幕，录音和其他字幕不变。以后可以再识别。</p>
  {#snippet actions()}<button class="btn danger" disabled={busy==='delete'} onclick={remove}>删除</button>{/snippet}
 </Modal>
{/if}

<style>
 .strip{display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-1) var(--space-5);border-bottom:1px solid var(--line);background:var(--bg-app);font-size:var(--text-xs);color:var(--fg-muted);}
 .line{display:flex;flex-wrap:wrap;gap:var(--space-2) var(--space-4);align-items:center;min-height:36px;}
 .facts{display:flex;flex-wrap:wrap;gap:var(--space-1) var(--space-5);min-width:0;flex:1;}
 .fact{display:inline-flex;align-items:baseline;gap:var(--space-2);min-width:0;max-width:100%;}
 .fact strong{font-weight:var(--weight-medium);color:var(--fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .v{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
 .k{flex:none;font-size:var(--text-xs);font-weight:var(--weight-medium);color:var(--fg-subtle);}
 .end{margin-left:auto;display:flex;align-items:center;gap:var(--space-1);}
 .wrap{position:relative;display:inline-flex;}
 .muted{color:var(--fg-muted);font-weight:var(--weight-regular);}
 :global(.menu [role=menuitem] small){margin-left:auto;padding-left:var(--space-4);color:var(--fg-subtle);font-size:var(--text-xs);font-weight:var(--weight-regular);}
 .versions{list-style:none;margin:0 0 var(--space-1);padding:0;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-raised);}
 .versions li{display:grid;grid-template-columns:20px minmax(0,1fr) 88px 32px;gap:var(--space-2);align-items:center;min-height:56px;padding:var(--space-2) var(--space-2) var(--space-2) var(--space-4);border-top:1px solid var(--line);}
 .versions li:first-child{border-top:0;}
 .mark{width:10px;height:10px;border-radius:50%;border:1.5px solid var(--line-strong);}
 .versions li.current .mark{border-color:var(--accent);background:var(--accent);}
 .what{display:flex;flex-direction:column;gap:2px;min-width:0;}
 .name{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2);}
 .what small{color:var(--fg-muted);font-size:var(--text-xs);font-weight:var(--weight-regular);}
 .act{display:flex;justify-content:flex-end;}
 .tag{display:inline-flex;align-items:center;height:22px;padding:0 var(--space-2);border-radius:var(--radius-pill);background:var(--status-idle-bg);color:var(--status-idle-fg);font-size:var(--text-xs);font-weight:var(--weight-bold);}
 .tag.ok{background:var(--status-done-bg);color:var(--status-done-fg);}
 .hint{margin:0;font-size:var(--text-xs);color:var(--fg-muted);}
 p{margin:0;}
 .fold{display:none;align-items:center;gap:var(--space-2);width:100%;min-height:40px;padding:0;border:0;background:transparent;color:var(--fg-muted);font-size:var(--text-xs);text-align:left;cursor:pointer;}
 .fold-title{font-weight:var(--weight-medium);color:var(--fg);font-size:var(--text-sm);}
 .chev{margin-left:auto;width:7px;height:7px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);transition:transform .15s;}
 .expanded .chev{transform:rotate(-135deg);}
 @container (max-width:600px){
  .strip{padding:0 var(--space-3) var(--space-1);}
  .fold{display:flex;}
  .strip:not(.expanded)>.line,.strip:not(.expanded)>.versions,.strip:not(.expanded)>.hint{display:none;}
  .facts{flex-direction:column;flex-basis:100%;}
  .fact{flex-wrap:wrap;}
  .fact strong,.v{white-space:normal;overflow-wrap:anywhere;}
  .end{margin-left:0;flex-wrap:wrap;}
  .versions li{grid-template-columns:20px minmax(0,1fr) auto 32px;padding-left:var(--space-2);}
 }
</style>
