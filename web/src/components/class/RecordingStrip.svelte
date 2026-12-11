<script lang="ts">
 // "录音和字幕" (card 023): one line saying which subtitles the class uses, and a list of every
 // subtitle version to switch, add Lecturer / Student labels, delete recognised ones and download.
 // A standalone block so the redesigned week page can place it in its class workspace as is.
 import Modal from '../Modal.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import {api,ApiError,type AsrStatus,type Project,type Session,type SourceFile,type SubtitleDeletePlan} from '../../lib/api';

 let {project,session,asr,locked=false,recognising=false,onrecognize,onchanged}:{project:Project;session:Session;asr:AsrStatus|null;locked?:boolean;recognising?:boolean;onrecognize:()=>void;onchanged:()=>Promise<void>}=$props();

 const recording=$derived(session.audio?project.files.find(f=>f.id===session.audio!.fileId):undefined);
 const versions=$derived(project.files.filter(f=>f.role==='srt'&&f.sessionId===session.id));
 const current=$derived(versions.find(f=>f.id===session.srtId));
 let open=$state(false),busy=$state(''),error=$state('');
 let confirm=$state<SubtitleDeletePlan|null>(null);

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
 const label=(f:SourceFile)=>act('label',()=>api.transcribe(project.id,session.id,{model:f.origin!.model,labelOnly:true}));
 async function askDelete(f:SourceFile){
  error='';
  try{confirm=await api.subtitleDeletePlan(project.id,f.id);}catch(e){error=e instanceof ApiError?e.message:String(e);}
 }
 async function remove(){
  const plan=confirm;if(!plan)return;
  await act('delete',()=>api.subtitleDelete(project.id,plan.fileId));
  if(!error)confirm=null;
 }
</script>

<section class="strip" aria-label="录音和字幕">
 <div class="line">
  <span class="item">{#if recording}录音 <strong>{recording.name}</strong>{:else}<span class="muted">没有录音</span>{/if}</span>
  <span class="item">{#if current}使用中：<strong>{title(current)}</strong> <span class="muted">{current.origin?detail(current):current.name}</span>{:else}<span class="muted">还没有字幕</span>{/if}</span>
  <span class="end">
   {#if recording&&!recognising}<button class="btn btn-quiet" disabled={locked||!!busy} onclick={onrecognize}>识别录音</button>{/if}
   {#if versions.length}<button class="btn btn-quiet" aria-expanded={open} onclick={()=>open=!open}>{open?'收起':'管理字幕（'+versions.length+' 份）'}</button>{/if}
  </span>
 </div>
 {#if open}
  <ul class="versions" aria-label="本节的字幕">
   {#each versions as f (f.id)}
    {@const inUse=f.id===session.srtId}
    {@const basis=!!session.generation&&session.sourceSrtId===f.id}
    <li class:current={inUse}>
     <span class="mark" aria-hidden="true">{inUse?'●':'○'}</span>
     <span class="what"><span class="name"><strong>{title(f)}</strong>{#if inUse}<span class="tag ok">使用中</span>{/if}{#if basis&&!inUse}<span class="tag">现在的讲稿按它生成</span>{/if}</span>
      <small>{detail(f)}{#if f.origin?.replacedBy} · 已有新的识别结果，重新生成讲稿后自动删除{/if}</small></span>
     <span class="actions">
      {#if !inUse&&!f.origin?.replacedBy}<button class="btn btn-quiet" disabled={locked||!!busy} onclick={()=>use(f)}>改用</button>{/if}
      {#if canLabel(f)&&!recognising}<button class="btn btn-quiet" disabled={locked||!!busy} onclick={()=>label(f)}>补标讲师和学生</button>{/if}
      {#if f.origin&&!inUse&&!basis}<button class="btn btn-quiet danger" disabled={locked||!!busy} onclick={()=>askDelete(f)}>删除</button>{/if}
      <a class="btn btn-quiet" href={api.sourceUrl(project.id,f.id)}>SRT</a>
      <a class="btn btn-quiet" href={api.subtitleUrl(project.id,f.id,'vtt')}>WebVTT</a>
      <a class="btn btn-quiet" href={api.subtitleUrl(project.id,f.id,'txt')}>纯文本</a>
     </span>
    </li>
   {/each}
  </ul>
  {#if versions.some(f=>f.origin)}<p class="hint muted">同一个模型再识别一次会替换它之前的那份；上传的字幕不会被替换或删除。</p>{/if}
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
 .strip{display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-2) var(--space-4);border-bottom:1px solid var(--line);font-size:var(--text-sm);}
 .line{display:flex;flex-wrap:wrap;gap:var(--space-2) var(--space-4);align-items:center;}
 .item{min-width:0;}
 .end{margin-left:auto;display:flex;gap:var(--space-1);}
 .muted{color:var(--fg-muted);}
 .versions{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-surface);}
 .versions li{display:flex;gap:var(--space-2);align-items:center;padding:var(--space-2) var(--space-3);border-top:1px solid var(--line);}
 .versions li:first-child{border-top:0;}
 .versions li.current .mark{color:var(--accent);}
 .what{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1;}
 .name{display:flex;align-items:center;flex-wrap:wrap;}
 .what small{color:var(--fg-muted);font-size:var(--text-xs);}
 .actions{display:flex;flex-wrap:wrap;gap:var(--space-1);justify-content:flex-end;}
 .tag{display:inline-block;margin-left:var(--space-2);padding:0 var(--space-2);border-radius:999px;background:var(--status-idle-bg);color:var(--status-idle-fg);font-size:var(--text-xs);font-weight:normal;}
 .tag.ok{background:var(--status-done-bg);color:var(--status-done-fg);}
 .danger{color:var(--status-failed-fg);}
 .btn.danger:not(.btn-quiet){border-color:var(--status-failed-fg);}
 .hint{margin:0;font-size:var(--text-xs);}
</style>
