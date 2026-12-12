<script lang="ts">
 // "识别录音" (card 024): the one place to choose the model and the Lecturer / Student step. Every
 // entry (empty class, the recording strip, later the week page's next step) opens this dialog.
 import Modal from '../Modal.svelte';
 import type {AsrStatus,Project,Session} from '../../lib/api';

 let {asr,project,session,busy=false,onstart,onclose}:{asr:AsrStatus;project:Project;session:Session;busy?:boolean;onstart:(o:{model:string;speakers:boolean;fresh:boolean})=>void;onclose:()=>void}=$props();

 const ready=$derived(asr.models.filter(m=>!m.missing.length));
 let model=$state((()=>{const ok=asr.models.filter(m=>!m.missing.length);return ok.some(m=>m.id===asr.defaultModel)?asr.defaultModel:ok[0]?.id||'';})());
 const speakersReady=$derived(!!asr.speakers?.installed);
 let speakers=$state((()=>!!asr.speakers?.installed)());
 // A version from this model already exists for this recording: recognising again replaces it.
 const existing=$derived(project.files.find(f=>f.role==='srt'&&f.sessionId===session.id&&f.origin?.kind==='asr'&&f.origin.audioId===session.audio?.fileId&&f.origin.model===model&&!f.origin.replacedBy));
 const toSettings=()=>{try{localStorage.setItem('classroom.next.settingsSection','asr');}catch{/* private mode */}onclose();};
</script>

<Modal title="识别录音" {onclose} {busy}>
 <div class="body">
  <p class="muted">在这台电脑上识别，录音不会上传。识别在后台进行，可以先去读别的材料。</p>
  {#if asr.models.length>1}
   <fieldset>
    <legend>用哪个模型</legend>
    {#each asr.models as m (m.id)}
     <label class="option" class:off={!!m.missing.length}>
      <input type="radio" name="asr-model" value={m.id} bind:group={model} disabled={!!m.missing.length}/>
      <span><span class="name"><strong>{m.name}</strong>{#if m.id===asr.defaultModel}<span class="tag">默认</span>{/if}</span>
       <small>{m.summary}{#if m.missing.length} 还没有下载，<a href="#/settings" onclick={toSettings}>去设置下载</a>。{/if}</small></span>
     </label>
    {/each}
   </fieldset>
  {:else if ready[0]}<p>用 <strong>{ready[0].name}</strong> 识别。<small class="muted">{ready[0].summary}</small></p>{/if}
  <label class="option" class:off={!speakersReady}>
   <input type="checkbox" role="switch" bind:checked={speakers} disabled={!speakersReady}/>
   <span><strong>区分讲师和学生</strong>
    <small>{#if speakersReady}按声音区分：说得最多、明显占优的人标为讲师，其他能分清的人标为学生，拿不准的不标。{:else}可选，要先下载区分模型（约 46 MB），<a href="#/settings" onclick={toSettings}>去设置下载</a>。{/if}</small></span>
  </label>
  {#if existing}<p class="note">这段录音已经用这个模型识别过。再识别一次会替换那一份；上传的字幕不受影响。</p>{/if}
 </div>
 {#snippet actions()}
  <button class="btn btn-primary" disabled={busy||!model} onclick={()=>onstart({model,speakers:speakers&&speakersReady,fresh:!!existing})}>{busy?'正在开始…':'开始识别'}</button>
 {/snippet}
</Modal>

<style>
 .body{display:flex;flex-direction:column;gap:var(--space-3);}
 fieldset{border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--space-2);}
 legend{font-weight:var(--weight-medium);margin-bottom:var(--space-1);}
 .option{display:flex;gap:var(--space-2);align-items:flex-start;cursor:pointer;}
 .option.off{cursor:default;}
 .option.off strong{color:var(--fg-muted);}
 .option input{margin-top:3px;}
 .option span{display:flex;flex-direction:column;gap:2px;}
 small{color:var(--fg-muted);font-size:var(--text-xs);}
 .name{display:flex;align-items:center;}
 .tag{margin-left:var(--space-2);padding:0 var(--space-2);border-radius:999px;background:var(--status-done-bg);color:var(--status-done-fg);font-size:var(--text-xs);font-weight:normal;}
 .muted{color:var(--fg-muted);margin:0;}
 p{margin:0;}
 .note{padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);background:var(--status-idle-bg);color:var(--status-idle-fg);}
</style>
