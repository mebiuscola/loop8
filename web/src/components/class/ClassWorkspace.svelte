<script lang="ts">
 import {untrack} from 'svelte';
 import StatusBadge from '../StatusBadge.svelte';
 import ErrorNote from '../ErrorNote.svelte';
 import TaskButtons from '../TaskButtons.svelte';
 import ClassReader from './ClassReader.svelte';
 import {api,ApiError,type AsrStatus,type Project,type Session,type Transcript} from '../../lib/api';
 import {router,courseHref} from '../../lib/router.svelte';
 import {store} from '../../lib/store.svelte';
 import {askContext} from '../../lib/ask-context.svelte';
 import {scriptStatus} from '../../lib/classroom';
 import {isActive,lockText,taskStage} from '../../lib/task-controls';
 import {taskDisplay} from '../../lib/status';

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
 const recognized=$derived(subtitles.filter(f=>f.origin?.kind==='asr'&&f.origin.audioId===recording?.id));
 let asr=$state<AsrStatus|null>(null);
 $effect(()=>{if(recording&&!asr)untrack(()=>api.asrStatus().then(s=>asr=s,()=>{}));});
 const readyModels=$derived(asr?.models.filter(m=>!m.missing.length)||[]);
 // The model last chosen here is remembered for the next class.
 let asrModel=$state((()=>{try{return localStorage.getItem('classroom.next.asrModel')||'';}catch{return '';}})());
 $effect(()=>{const id=asrModel;untrack(()=>{try{if(id)localStorage.setItem('classroom.next.asrModel',id);}catch{/* private mode */}});});
 const chosenModel=$derived(readyModels.some(m=>m.id===asrModel)?asrModel:'');
 const asrHint=$derived(asr&&!readyModels.length?'识别前要先在设置里下载语音识别组件（约 0.8 GB，只需一次）。':'');
 const minutes=(ms:number)=>(ms/60000).toFixed(ms<600000?1:0);
 // Recognised subtitles made before the speaker models were there: label them without recognising again.
 const canLabel=$derived(!!asr?.speakers?.installed&&srt?.origin?.kind==='asr'&&srt.origin.audioId===recording?.id&&(!srt.origin.speakers||!!srt.origin.speakers.error));
 async function recognize(fresh=false,model?:string){
  if(!session)return;
  starting=true;actionError='';menuOpen=false;
  try{await api.transcribe(project.id,session.id,model||chosenModel||undefined,fresh);await store.refresh();}
  catch(e){actionError=e instanceof ApiError?e.message:String(e);}
  finally{starting=false;}
 }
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
 const readerKey=$derived(session?.generation?session.id+'|'+session.generation:'');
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
  askContext.set({label:session.type+' · '+session.title,scope:session.id,focus:null});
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
   <p>在"概览"中添加一节课（Lecture / Seminar）后会出现在这里。</p>
   <a class="btn btn-primary" href={courseHref(project.id,'overview')}>去概览添加课堂</a>
  </div>
 {:else if session&&status}
  <div class="toolbar">
   <select aria-label="选择课堂" value={session.id} onchange={e=>router.go(href(sessions.find(s=>s.id===(e.currentTarget as HTMLSelectElement).value)!))}>
    {#each sessions as s (s.id)}<option value={s.id}>{s.type} · {s.title}{s.date?' · '+s.date:''}</option>{/each}
   </select>
   <ul class="have" aria-label="本节材料">
    <li class:yes={!!srt} title={srt?.name||'还没有字幕'}>{srt?.origin?'字幕（自动识别）':'字幕'} {srt?'✓':'–'}</li>
    <li class:yes={!!recording} title={recording?.name||'还没有录音（可选）'}>录音 {recording?'✓':'–'}</li>
    {#if session.generation&&status?.kind==='stale'}<li class="stale" title="字幕已更换，建议更新讲稿">讲稿待更新</li>
    {:else}<li class:yes={!!session.generation} title={session.generation?'已生成':'未生成'}>讲稿 {session.generation?'✓':'–'}</li>{/if}
   </ul>
   <a class="link" href={courseHref(project.id,'deepdive',encodeURIComponent(session.id))}>查看本节 Deep Dive</a>
   <div class="end">
    {#if asrTask&&isActive(asrTask)}<TaskButtons courseId={project.id} taskKey={asrKey} task={asrTask} primary disabled={starting}/>
    {:else if task&&isActive(task)}<TaskButtons courseId={project.id} {taskKey} {task} primary disabled={starting}/>
    {:else if action}<button class="btn btn-primary" onclick={generate} disabled={starting}>{starting?'正在开始…':action}</button>{/if}
    <div class="menu" bind:this={menuWrap}>
     <button class="btn btn-quiet icon" onclick={()=>menuOpen=!menuOpen} aria-haspopup="menu" aria-expanded={menuOpen} title="更多">⋯</button>
     {#if menuOpen}
      <div class="menu-list" role="menu">
       <button role="menuitem" disabled={!!uploadLock||!!uploading} onclick={()=>pick(srtInput)}>{srt?'替换字幕':'上传字幕'}</button>
       <button role="menuitem" disabled={!!uploadLock||!!uploading} onclick={()=>pick(audioInput)}>{recording?'替换录音':'上传录音'}</button>
       {#if recording&&!isActive(asrTask)}<button role="menuitem" disabled={starting||!!uploadLock} onclick={()=>recognize(asrTask?.status==='complete')}>{asrTask&&asrTask.status!=='complete'?'继续识别录音':recognized.length?'重新识别录音':'把录音识别为字幕'}</button>{/if}
       {#if canLabel&&!isActive(asrTask)}<button role="menuitem" disabled={starting||!!uploadLock} onclick={()=>recognize(false,srt?.origin?.model)}>区分讲师和学生</button>{/if}
       {#if subtitles.length>1}
        <div class="menu-sep" role="separator"></div><span class="menu-label">本节使用的字幕</span>
        {#each subtitles as f (f.id)}<button role="menuitemradio" aria-checked={f.id===session.srtId} disabled={!!uploadLock} onclick={()=>useSubtitles(f.id)}>{f.id===session.srtId?'● ':'○ '}{f.origin?'自动识别（'+f.origin.modelName+'）':f.name}</button>{/each}
       {/if}
       {#if session.generation&&status.kind==='done'}<button role="menuitem" disabled={starting} onclick={generate}>重新生成讲稿</button>{/if}
       {#if session.generation||srt||recording}<div class="menu-sep" role="separator"></div><span class="menu-label">下载</span>{/if}
       {#if session.generation}<a role="menuitem" href={api.outputUrl(project.id,'Class_Script_Bilingual.md',session.id)}>双语讲稿（Markdown）</a>{/if}
       {#if srt}<a role="menuitem" href={api.sourceUrl(project.id,srt.id)}>{srt.origin?'字幕（SRT，自动识别）':'字幕原件'}</a>
        <a role="menuitem" href={api.subtitleUrl(project.id,srt.id,'vtt')}>字幕（WebVTT）</a>
        <a role="menuitem" href={api.subtitleUrl(project.id,srt.id,'txt')}>字幕文字（纯文本）</a>{/if}
       <div class="menu-sep" role="separator"></div>
       <a role="menuitem" href={courseHref(project.id,'overview')}>重命名、删除这节课（在概览中）</a>
      </div>
     {/if}
    </div>
   </div>
  </div>

  <div class="statusline">
   <StatusBadge kind={((isActive(asrTask)?taskDisplay(asrTask):null)||taskDisplay(task))?.kind||status.kind} text={((isActive(asrTask)?taskDisplay(asrTask):null)||taskDisplay(task))?.text||status.text}/>
   {#if isActive(asrTask)}<span class="note">录音识别{taskStage(asrTask)?' · '+taskStage(asrTask).replace(/^识别中 · /,''):''}</span>{#if asrTask?.recognized?.totalMs}<progress class="asr" max={asrTask.recognized.totalMs} value={asrTask.recognized.doneMs} aria-label="识别进度"></progress>{/if}
   {:else if asrTask?.status==='complete'&&asrTask.result&&!asrTask.result.adopted&&session.srtId!==asrTask.result.fileId&&subtitles.some(f=>f.id===asrTask.result?.fileId)}<span class="note">录音已识别为字幕（{asrTask.result.cues} 条）；本节仍使用你上传的字幕。</span><button class="btn btn-quiet" onclick={()=>useSubtitles(asrTask.result!.fileId)}>改用识别的字幕</button>
   {:else if asrTask?.status==='error'&&asrTask.error&&!asrTask.dismissed}<ErrorNote text={'录音识别未完成：'+asrTask.error}/>
   {:else if srt?.origin?.speakers}<span class="note">{srt.origin.speakers.error?'未能区分讲师和学生，字幕没有标说话人。':srt.origin.speakers.lecturer?'字幕里的讲师'+(srt.origin.speakers.students?'和学生':'')+'由机器按声音区分（讲师约占 '+srt.origin.speakers.lecturerShare+'%）。':'录音里没有明显的主讲人，字幕没有标说话人。'}</span>{/if}
   {#if isActive(task)&&taskStage(task)}<span class="note">{taskStage(task)}</span>{/if}
   {#if uploadLock&&!isActive(asrTask)}<span class="note">{uploadLock}</span>{/if}
   {#if status.kind==='stale'&&session.generation}<span class="note">下面仍显示旧讲稿，更新后替换。</span>{/if}
   {#if uploading}<span class="note">{uploading}</span>{:else if uploadNote}<span class="note">{uploadNote}</span>{/if}
   {#if actionError}<ErrorNote text={actionError}/>{:else if status.kind==='failed'&&task?.error}<ErrorNote text={task.error}/>{/if}
  </div>

  <div class="body">
   {#if !session.srtId}
    <div class="drop" class:on={dragging} role="region" aria-label="上传字幕" ondragover={e=>{e.preventDefault();dragging=true;}} ondragleave={()=>dragging=false} ondrop={drop}>
     {#if recording}
      <h2>{isActive(asrTask)?'正在把录音识别为字幕':'把录音识别为字幕，或上传字幕'}</h2>
      <p>{isActive(asrTask)?'识别在后台进行，可以先去读别的材料；完成后字幕会出现在这里，然后就能生成讲稿。':'讲稿按字幕整理。可以在这台电脑上把录音识别成字幕（录音不会上传），也可以上传已有的 .srt 字幕。'}</p>
      {#if !isActive(asrTask)}
       <div class="row">
        {#if readyModels.length>1}<select aria-label="识别模型" bind:value={asrModel}>{#each readyModels as m (m.id)}<option value={m.id}>{m.name}</option>{/each}</select>{/if}
        <button class="btn btn-primary" onclick={()=>recognize(false)} disabled={starting||!!uploadLock||!readyModels.length&&!!asr}>{starting?'正在开始…':asrTask&&['paused','error','cancelled','interrupted'].includes(asrTask.status)?'继续识别':'识别为字幕'}</button>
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
     <p>{isActive(task)?'可以在右上角"后台任务"查看进度。完成后会显示在这里。':'点右上角"'+(action||'生成讲稿')+'"，按字幕整理出英文原段和中文对照，区分 Lecturer / Student。生成在后台进行，不会自动开始。'}</p>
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
     <ClassReader projectId={project.id} sessionId={session.id} data={transcript} {jump} onparagraph={onParagraph} onproject={()=>store.refresh()} onupload={()=>audioInput?.click()}/>
    {/key}
   {/if}
  </div>
 {/if}
</div>

<style>
 .hidden{display:none;}
 .class{display:flex;flex-direction:column;height:100%;min-height:0;container-type:inline-size;}
 .toolbar{display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;padding:var(--space-2) var(--space-4);background:var(--bg-surface);border-bottom:1px solid var(--line);}
 select{min-width:0;max-width:420px;height:32px;border-radius:var(--radius-sm);border:1px solid var(--line-strong);background:var(--bg-raised);font-size:var(--text-sm);}
 .have{display:flex;gap:var(--space-2);margin:0;padding:0;list-style:none;font-size:var(--text-xs);}
 .have li{padding:2px var(--space-2);border-radius:999px;background:var(--status-idle-bg);color:var(--status-idle-fg);}
 .have li.yes{background:var(--status-done-bg);color:var(--status-done-fg);}
 .have li.stale{background:var(--status-stale-bg);color:var(--status-stale-fg);}
 .link{font-size:var(--text-sm);color:var(--accent);}
 .end{margin-left:auto;display:flex;align-items:center;gap:var(--space-2);}
 .icon{width:32px;padding:0;justify-content:center;}
 .menu{position:relative;}
 .menu-list{position:absolute;right:0;top:calc(100% + var(--space-1));min-width:240px;padding:var(--space-1);background:var(--bg-raised);border:1px solid var(--line);border-radius:var(--radius-md);box-shadow:var(--shadow-panel);z-index:10;display:flex;flex-direction:column;}
 .menu-list a,.menu-list button{display:flex;align-items:center;gap:var(--space-1);padding:var(--space-2) var(--space-3);border:0;border-radius:var(--radius-sm);background:transparent;color:var(--fg);text-decoration:none;font-size:var(--text-sm);text-align:left;}
 .menu-list a:hover,.menu-list button:hover{background:var(--sand-100);}
 .menu-sep{height:1px;margin:var(--space-1) 0;background:var(--line);}
 .menu-label{padding:var(--space-1) var(--space-3);font-size:var(--text-xs);color:var(--fg-muted);}
 .statusline{display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;padding:var(--space-2) var(--space-4);border-bottom:1px solid var(--line);font-size:var(--text-sm);}
 .note{color:var(--fg-muted);}
 .body{flex:1;min-height:0;position:relative;}
 .empty,.drop{max-width:560px;margin:var(--space-6) auto;padding:0 var(--space-4);}
 .drop{padding:var(--space-5);border:1px dashed var(--line-strong);border-radius:var(--radius-md);background:var(--bg-surface);}
 .drop.on{border-color:var(--accent);background:var(--accent-soft);}
 .empty h2,.drop h2{font-size:var(--text-lg);margin-bottom:var(--space-2);}
 .empty p,.drop p{color:var(--fg-muted);}
 .row{display:flex;gap:var(--space-2);flex-wrap:wrap;margin:var(--space-3) 0 var(--space-2);}
 small{color:var(--fg-muted);font-size:var(--text-xs);}
 .loading{padding:var(--space-5);color:var(--fg-muted);}
 .hint{font-size:var(--text-sm);}
 .hint a{color:var(--accent);}
 progress.asr{width:160px;}
 /* A narrow work area keeps the toolbar on one line: the subtitle / recording / script marks are
    left out (the notice below the toolbar and the ⋯ menu say the same). */
 @container (max-width:900px){.have{display:none;}select{max-width:260px;}}
</style>
