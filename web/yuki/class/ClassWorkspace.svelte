<script lang="ts">
 import {sessionTitle} from '../../src/lib/session-title';
 import {untrack} from 'svelte';
 import StatusBadge from '../../src/components/StatusBadge.svelte';
 import ErrorNote from '../../src/components/ErrorNote.svelte';
 import TaskButtons from '../../src/components/TaskButtons.svelte';
 import ClassReader from './ClassReader.svelte';
 import RecordingStrip from '../../src/components/class/RecordingStrip.svelte';
 import RecognizeDialog from '../../src/components/class/RecognizeDialog.svelte';
 import {api,ApiError,type AsrStatus,type Project,type Session,type Transcript} from '../../src/lib/api';
 import {router,courseHref} from '../../src/lib/router.svelte';
 import {store} from '../../src/lib/store.svelte';
 import {askContext} from '../../src/lib/ask-context.svelte';
 import {scriptStatus} from '../../src/lib/classroom';
 import {isActive,lockText,taskStage} from '../../src/lib/task-controls';
 import {taskDisplay} from '../../src/lib/status';

 import {playback,type Track} from './playback.svelte';
 let {project,rest}:{project:Project;rest:string}=$props();

 // rest = "<sessionId>/p/<paragraph>", or "<sessionId>/t/<ms>" for a moment cited in an answer.
 const parsed=$derived.by(()=>{
  const [id,mark,n]=rest.split('/');
  return {sessionId:id||'',paragraph:mark==='p'?Math.max(0,(Number(n)||1)-1):0,timeMs:mark==='t'&&/^\d+$/.test(n||'')?Number(n):null};
 });
 const sessions=$derived(project.sessions);
 const session=$derived(sessions.find(s=>s.id===parsed.sessionId)||sessions[0]||null);
 const href=(s:Session,paragraph=0)=>courseHref(project.id,'class',encodeURIComponent(s.id)+(paragraph?'/p/'+(paragraph+1):''));

 const status=$derived(session?scriptStatus(project,session):null);
 const taskKey=$derived('script:'+session?.id);
 const task=$derived(project.tasks?.[taskKey]);
 const uploadLock=$derived(session?lockText(project,['session:'+session.id]):null);
 const srt=$derived(session?project.files.find(f=>f.id===session.srtId):undefined);
 const recording=$derived(session?.audio?project.files.find(f=>f.id===session.audio!.fileId):undefined);

 // ---- local speech recognition of the recording (card 018) ----
 const asrKey=$derived('transcribe:'+session?.id);
 const asrTask=$derived(project.tasks?.[asrKey]);
 const subtitles=$derived(session?project.files.filter(f=>f.role==='srt'&&f.sessionId===session.id):[]);
 let asr=$state<AsrStatus|null>(null);
 $effect(()=>{if(recording&&!asr)untrack(()=>api.asrStatus().then(s=>asr=s,()=>{}));});
 const readyModels=$derived(asr?.models.filter(m=>!m.missing.length)||[]);
 const asrHint=$derived(asr&&!readyModels.length?'识别前要先在设置里下载语音识别组件（约 0.8 GB，只需一次）。':'');
 // Choosing the model and the Lecturer / Student step happens in one dialog (card 024).
 let recognizeOpen=$state(false);
 async function openRecognize(){
  actionError='';menuOpen=false;
  try{asr=await api.asrStatus();recognizeOpen=true;}catch(e){actionError=e instanceof ApiError?e.message:String(e);}
 }
 async function recognize(o:{model?:string;speakers?:boolean;fresh?:boolean}={}){
  if(!session)return;
  starting=true;actionError='';menuOpen=false;
  try{await api.transcribe(project.id,session.id,o);recognizeOpen=false;await store.refresh();}
  catch(e){actionError=e instanceof ApiError?e.message:String(e);recognizeOpen=false;}
  finally{starting=false;}
 }
 const refreshAll=async()=>{await store.refresh();asr=await api.asrStatus().catch(()=>asr);};
 async function useSubtitles(fileId:string){
  if(!session)return;
  menuOpen=false;actionError='';
  try{await api.sessionSrt(project.id,session.id,fileId);await store.refresh();}
  catch(e){actionError=e instanceof ApiError?e.message:String(e);}
 }
 const openAsrSettings=()=>{try{localStorage.setItem('classroom.next.settingsSection','asr');}catch{/* private mode */}};

 // ---- transcript, cached per class and version ----
 let transcripts=$state<Record<string,Transcript|null>>({});
 let loadError=$state('');
 // The reader stays mounted for one class and version (readerKey); a change to the
 // recording or its alignment (versionKey) refreshes the data underneath it.
 const readerKey=$derived(session?.generation?project.id+'|'+session.id+'|'+session.generation:'');
 const versionKey=$derived(readerKey?readerKey+'|'+JSON.stringify(session!.audio||null):'');
 $effect(()=>{
  const key=versionKey,id=session?.id;
  if(!key||!id)return;
  untrack(()=>{
   if(key in transcripts)return;
   transcripts[key]=null;loadError='';
   api.transcript(project.id,id).then(t=>transcripts[key]=t,e=>{delete transcripts[key];loadError=e instanceof ApiError?e.message:String(e);});
  });
 });
 let previous:{key:string;data:Transcript}|null=null;
 const transcript=$derived.by(()=>{
  const now=versionKey?transcripts[versionKey]:null;
  if(now){previous={key:readerKey,data:now};return now;}
  return previous?.key===readerKey&&readerKey?previous.data:null;
 });

 // ---- position: the paragraph in view is kept in the URL ----
 let seq=0;
 let jump=$state({index:0,seq:0,flash:false});
 $effect(()=>{
  const p=parsed.paragraph,t=parsed.timeMs;session?.id;
  if(t===null){untrack(()=>jump={index:p,seq:++seq,flash:false});return;}
  // A cited moment: wait for the transcript, open the paragraph containing it, then keep a normal URL.
  if(!transcript?.available||!session)return;
  const list=transcript.paragraphs;let index=list.findIndex(x=>t<x.endMs);if(index<0)index=list.length-1;
  untrack(()=>{jump={index,seq:++seq,flash:true};router.remember(href(session,index));});
 });
 function onParagraph(n:number){if(session)router.remember(href(session,n));}

 $effect(()=>{
  if(!session){askContext.set(null);return;}
  askContext.set({label:sessionTitle(session),scope:session.id,focus:null});
 });
 $effect(()=>()=>askContext.set(null));

 // ---- the one primary action ----
 const action=$derived.by(()=>{
  if(!session||!status||!session.srtId)return null;
  if(status.kind==='done')return null;
  return status.kind==='stale'?'更新讲稿':status.kind==='stopped'?'继续生成讲稿':status.kind==='failed'?'重新生成讲稿':'生成讲稿';
 });
 let starting=$state(false),actionError=$state('');
 async function generate(){
  if(!session)return;
  starting=true;actionError='';menuOpen=false;
  try{await api.process(project.id,'session',session.id);await store.refresh();}
  catch(e){actionError=e instanceof ApiError?e.message:String(e);}
  finally{starting=false;}
 }

 // ---- uploads (subtitles and recording of this class) ----
 let srtInput=$state<HTMLInputElement>(),audioInput=$state<HTMLInputElement>();
 let uploading=$state(''),uploadNote=$state('');
 const AUDIO=/\.(mp3|m4a|wav|ogg|webm|flac|aac)$/i;
 async function upload(files:FileList|File[]|null){
  if(!session||!files)return;
  if(uploadLock){actionError=uploadLock;return;}
  uploadNote='';actionError='';
  for(const file of Array.from(files)){
   const isSrt=/\.srt$/i.test(file.name),isAudio=AUDIO.test(file.name);
   if(!isSrt&&!isAudio){actionError=file.name+'：请上传 .srt 字幕，或 MP3、M4A、WAV、OGG、WebM、FLAC、AAC 录音。';continue;}
   try{
    uploading='正在保存 '+file.name+'…';
    const p=isSrt?await api.uploadSrt(project.id,session.id,file):await api.uploadAudio(project.id,session.id,file,f=>uploading='正在上传 '+file.name+' · '+Math.round(f*100)+'%');
    const last=(p as any).lastUpload;
    uploadNote=last?.kind==='reused'?'内容相同的文件已存在，沿用 '+last.name+'。':last?.kind==='renamed'?'同名文件内容不同，已另存为 '+last.name+'。':(isSrt?'字幕已保存。':'录音已保存。');
   }catch(e){actionError=e instanceof ApiError?e.message:String(e);}
  }
  uploading='';
  await store.refresh();
 }
 let dragging=$state(false);
 function drop(e:DragEvent){e.preventDefault();dragging=false;upload(e.dataTransfer?.files||null);}

 const track=$derived.by(():Track|null=>{
  if(!session?.audio||!recording)return null;
  const audio=transcript?.available&&transcript.audio?.fileId===recording.id?transcript.audio:null;
  return {projectId:project.id,sessionId:session.id,title:sessionTitle(session),fileId:recording.id,
   url:audio?.url||api.sourceUrl(project.id,recording.id),offsetMs:session.audio.offsetMs,matched:!!audio?.matched};
 });
 $effect(()=>{
  const next=track;
  if(next&&transcript)untrack(()=>{if(playback.owns(next))playback.track=next;});
 });
 const subtitleReady=$derived(asrTask?.status==='complete'&&asrTask.result&&!asrTask.result.adopted&&session?.srtId!==asrTask.result.fileId&&subtitles.some(f=>f.id===asrTask.result?.fileId));
 const display=$derived((isActive(asrTask)?taskDisplay(asrTask):null)||taskDisplay(task));
 let materials=$state(false);
 let menuOpen=$state(false);
 let menuWrap=$state<HTMLElement>();
 function outside(event:MouseEvent){if(menuOpen&&menuWrap&&!menuWrap.contains(event.target as Node))menuOpen=false;}
 const pick=(input?:HTMLInputElement)=>{menuOpen=false;input?.click();};
</script>

<svelte:window onclick={outside} onkeydown={e=>{if(e.key==='Escape')menuOpen=false;}}/>

<input class="hidden" type="file" accept=".srt" bind:this={srtInput} onchange={e=>{upload((e.currentTarget as HTMLInputElement).files);(e.currentTarget as HTMLInputElement).value='';}}/>
<input class="hidden" type="file" accept=".mp3,.m4a,.wav,.ogg,.webm,.flac,.aac,audio/*" bind:this={audioInput} onchange={e=>{upload((e.currentTarget as HTMLInputElement).files);(e.currentTarget as HTMLInputElement).value='';}}/>

<div class="class">
 {#if !sessions.length}
  <div class="empty">
   <h2>本周还没有课堂记录</h2>
   <p>在"本周"页添加一节课（Lecture / Seminar）后会出现在这里。</p>
   <a class="btn btn-primary" href={courseHref(project.id,'overview')}>去本周页添加课堂</a>
  </div>
 {:else if session&&status}
  <div class="toolbar">
   <select aria-label="选择课堂" value={session.id} onchange={e=>router.go(href(sessions.find(s=>s.id===(e.currentTarget as HTMLSelectElement).value)!))}>
    {#each sessions as s (s.id)}<option value={s.id}>{sessionTitle(s)}{s.date?' · '+s.date:''}</option>{/each}
   </select>
   {#if track&&!playback.owns(track)}
    <button class="listen btn btn-sm" onclick={()=>track&&playback.play(track)}><span aria-hidden="true"></span>播放录音</button>
   {/if}
   {#if session.generation&&(recording||subtitles.length)}
    <button class="btn btn-quiet btn-sm" aria-expanded={materials} onclick={()=>materials=!materials}>录音与字幕 {materials?'⌃':'⌄'}</button>
   {/if}
   <a class="btn btn-quiet btn-sm link" href={courseHref(project.id,'deepdive',encodeURIComponent(session.id))}>本节 Deep Dive</a>
   <div class="end">
    {#if asrTask&&isActive(asrTask)}<TaskButtons courseId={project.id} taskKey={asrKey} task={asrTask} primary disabled={starting}/>
    {:else if task&&isActive(task)}<TaskButtons courseId={project.id} {taskKey} {task} primary disabled={starting}/>
    {:else if action}<button class="btn btn-primary" onclick={generate} disabled={starting}>{starting?'正在开始…':action}</button>{/if}
    <div class="menu" bind:this={menuWrap}>
     <button class="btn btn-quiet icon" onclick={()=>menuOpen=!menuOpen} aria-haspopup="menu" aria-expanded={menuOpen} title="更多" aria-label="更多课堂操作">⋯</button>
     {#if menuOpen}
      <div class="menu-list" role="menu">
       <button role="menuitem" disabled={!!uploadLock||!!uploading} onclick={()=>pick(srtInput)}>{srt?'替换字幕':'上传字幕'}</button>
       <button role="menuitem" disabled={!!uploadLock||!!uploading} onclick={()=>pick(audioInput)}>{recording?'替换录音':'上传录音'}</button>
       {#if session.generation&&status.kind==='done'}<button role="menuitem" disabled={starting} onclick={generate}>重新生成讲稿</button>{/if}
       {#if session.generation||recording}<div class="menu-sep" role="separator"></div><span class="menu-label">下载</span>{/if}
       {#if recording}<a role="menuitem" href={api.sourceUrl(project.id,recording.id)}>课堂录音</a>{/if}
       {#if session.generation}<a role="menuitem" href={api.outputUrl(project.id,'Class_Script_Bilingual.md',session.id)}>双语讲稿（Markdown）</a>{/if}
       <div class="menu-sep" role="separator"></div>
       <a role="menuitem" href={courseHref(project.id,'overview')}>重命名、删除这节课（在本周页）</a>
      </div>
     {/if}
    </div>
   </div>
  </div>

  {#if status.kind!=='done'||isActive(task)||isActive(asrTask)||asrTask?.status==='error'&&!asrTask.dismissed||subtitleReady||uploading||uploadNote||uploadLock||actionError}
  <div class="statusline">
   <StatusBadge kind={display?.kind||status.kind} text={display?.text||status.text}/>
   {#if isActive(asrTask)}<span class="note">录音识别{taskStage(asrTask)?' · '+taskStage(asrTask).replace(/^识别中 · /,''):''}</span>{#if asrTask?.recognized?.totalMs}<progress class="asr" max={asrTask.recognized.totalMs} value={asrTask.recognized.doneMs} aria-label="识别进度"></progress>{/if}
   {:else if subtitleReady&&asrTask?.result}<span class="note">录音已识别为字幕（{asrTask.result.cues} 条）；本节仍使用你上传的字幕。</span><button class="btn btn-quiet" onclick={()=>useSubtitles(asrTask.result!.fileId)}>改用识别的字幕</button>
   {:else if asrTask?.status==='error'&&asrTask.error&&!asrTask.dismissed}<ErrorNote text={'录音识别未完成：'+asrTask.error}/>
   {/if}
   {#if isActive(task)&&taskStage(task)}<span class="note">{taskStage(task)}</span>{/if}
   {#if uploadLock&&!isActive(asrTask)}<span class="note">{uploadLock}</span>{/if}
   {#if status.kind==='stale'&&session.generation}<span class="note">下面仍显示旧讲稿，更新后替换。</span>{/if}
   {#if uploading}<span class="note">{uploading}</span>{:else if uploadNote}<span class="note">{uploadNote}</span>{/if}
   {#if actionError}<ErrorNote text={actionError}/>{:else if status.kind==='failed'&&task?.error}<ErrorNote text={task.error}/>{/if}
  </div>

  {/if}
  {#if (materials||!session.generation)&&(recording||subtitles.length)}<div class="materials"><RecordingStrip {project} {session} {asr} locked={!!uploadLock||starting} uploadLocked={!!uploadLock||!!uploading}
   recognising={isActive(asrTask)} onrecognize={openRecognize} onupload={kind=>pick(kind==='srt'?srtInput:audioInput)} onchanged={refreshAll}/></div>{/if}

  <div class="body">
   {#if !session.srtId}
    <div class="drop" class:on={dragging} role="region" aria-label="上传字幕" ondragover={e=>{e.preventDefault();dragging=true;}} ondragleave={()=>dragging=false} ondrop={drop}>
     {#if recording}
      <h2>{isActive(asrTask)?'正在把录音识别为字幕':'把录音识别为字幕，或上传字幕'}</h2>
      <p>{isActive(asrTask)?'识别在后台进行，可以先去读别的材料；完成后字幕会出现在这里，然后就能生成讲稿。':'讲稿按字幕整理。可以在这台电脑上把录音识别成字幕（录音不会上传），也可以上传已有的 .srt 字幕。'}</p>
      {#if !isActive(asrTask)}
       <div class="row">
        {#if asrTask&&['paused','error','cancelled','interrupted'].includes(asrTask.status)}<button class="btn btn-primary" onclick={()=>recognize({model:asrTask?.request?.model})} disabled={starting||!!uploadLock}>{starting?'正在开始…':'继续识别'}</button>
        {:else}<button class="btn btn-primary" onclick={openRecognize} disabled={starting||!!uploadLock||!readyModels.length&&!!asr}>识别为字幕…</button>{/if}
        <button class="btn" onclick={()=>srtInput?.click()} disabled={!!uploading||!!uploadLock}>选择 .srt 字幕</button>
       </div>
       {#if asrHint}<p class="hint">{asrHint} <a href="#/settings" onclick={openAsrSettings}>去设置下载</a></p>{/if}
      {/if}
     {:else}
      <h2>先上传这节课的字幕或录音</h2>
      <p>讲稿按字幕整理，时间来自字幕。只有录音时，可以在这台电脑上把录音识别成字幕；有录音时还可以点段落时间播放。</p>
      <div class="row">
       <button class="btn btn-primary" onclick={()=>srtInput?.click()} disabled={!!uploading||!!uploadLock}>选择 .srt 字幕</button>
       <button class="btn" onclick={()=>audioInput?.click()} disabled={!!uploading||!!uploadLock}>上传录音</button>
      </div>
     {/if}
     {#if !isActive(asrTask)}<small>也可以把文件直接拖到这里。</small>{/if}
    </div>
   {:else if !session.generation}
    <div class="empty">
     <h2>{status.kind==='running'?'讲稿正在生成':'还没有讲稿'}</h2>
     <p>{isActive(task)?'可以在"后台任务"查看进度。完成后会显示在这里。':'点上方"'+(action||'生成讲稿')+'"，按字幕整理出英文原段和中文对照，区分 Lecturer / Student。生成在后台进行，不会自动开始。'}</p>
     {#if !recording}<button class="btn" onclick={()=>audioInput?.click()} disabled={!!uploading||!!uploadLock}>上传录音（可选）</button>{/if}
    </div>
   {:else if loadError}
    <div class="empty"><h2>无法读取讲稿</h2><p>{loadError}</p><button class="btn" onclick={()=>{loadError='';const k=versionKey;delete transcripts[k];transcripts={...transcripts};}}>重试</button></div>
   {:else if !transcript}
    <p class="loading">正在读取讲稿…</p>
   {:else if !transcript.available}
    <div class="empty"><h2>讲稿暂时无法按段落显示</h2><p>{transcript.message}</p>{#if session.generation}<a class="btn" href={api.outputUrl(project.id,'Class_Script_Bilingual.md',session.id)}>下载 Markdown 讲稿</a>{/if}</div>
   {:else}
    {#key readerKey}
     <ClassReader {track} title={sessionTitle(session)} projectId={project.id} sessionId={session.id} data={transcript} {jump} onparagraph={onParagraph} onproject={()=>store.refresh()} onupload={()=>audioInput?.click()}/>
    {/key}
   {/if}
  </div>
 {/if}
</div>


{#if recognizeOpen&&asr&&session}<RecognizeDialog {asr} {project} {session} busy={starting} onstart={o=>recognize(o)} onclose={()=>recognizeOpen=false}/>{/if}
<style>
 .hidden{display:none;}
 .class{display:flex;flex-direction:column;height:100%;min-height:0;container-type:inline-size;}
 .toolbar{display:flex;align-items:center;gap:var(--space-2);flex-wrap:wrap;padding:var(--space-2) var(--y-gutter);border-bottom:1px solid var(--line);}
 select{min-width:0;max-width:min(300px,45cqw);font-size:var(--text-sm);border-color:transparent;background-color:transparent;padding-left:0;color:var(--fg);}
 .link,.listen{color:var(--accent);}
 .listen span{width:0;height:0;border:5px solid transparent;border-right:0;border-left:8px solid currentColor;}
 .materials{max-height:34%;overflow:auto;overflow-wrap:anywhere;}
 .end{margin-left:auto;display:flex;align-items:center;gap:var(--space-2);}
 .icon{width:32px;padding:0;justify-content:center;}
 .menu{position:relative;}
 .statusline{display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;min-height:44px;padding:var(--space-2) var(--space-5);border-bottom:1px solid var(--line);background:var(--paper-50);font-size:var(--text-sm);}
 .note{color:var(--fg-muted);}
 .body{flex:1;min-height:0;position:relative;overflow:auto;}
 .empty,.drop{max-width:560px;margin:var(--space-6) auto;padding:0 var(--space-4);}
 .drop{padding:var(--space-6);border-block:1px solid var(--line-strong);text-align:center;}
 .drop .row{justify-content:center;}
 .drop.on{border-color:var(--accent);background:var(--accent-soft);}
 .empty h2,.drop h2{font-size:var(--text-lg);margin-bottom:var(--space-2);}
 .empty p,.drop p{color:var(--fg-muted);}
 .row{display:flex;gap:var(--space-2);flex-wrap:wrap;margin:var(--space-3) 0 var(--space-2);}
 small{color:var(--fg-muted);font-size:var(--text-xs);}
 .loading{padding:var(--space-5);color:var(--fg-muted);}
 .hint{font-size:var(--text-sm);}
 .hint a{color:var(--accent);}
 progress.asr{width:160px;}
 @container(max-width:600px){
  .toolbar{column-gap:var(--space-1);row-gap:0;padding:var(--space-1) var(--space-3);}
  .toolbar>.btn{padding-inline:var(--space-1);}
  .end{order:-1;}
  select{order:-2;flex:1;max-width:calc(100% - 50px);}
  .toolbar::before{content:'';flex-basis:100%;height:0;}
  .toolbar>.btn{order:1;}
  .drop{padding:var(--space-4);}
 }
</style>
