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
  <fieldset>
   <legend>用哪个模型</legend>
   <div class="models">
    {#each asr.models as m (m.id)}
     <label class="model" class:off={!!m.missing.length}>
      <input type="radio" name="asr-model" value={m.id} bind:group={model} disabled={!!m.missing.length}/>
      <span class="body2">
       <span class="name"><strong>{m.name}</strong>{#if m.id===asr.defaultModel}<span class="tag">默认</span>{/if}</span>
       <span class="sum">{m.summary}</span>
       {#if m.languages}<span class="lang">{m.languages}</span>{/if}
       {#if m.missing.length}<span class="lang">还没有下载 · <a href="#/settings" onclick={toSettings}>去设置下载</a></span>{/if}
      </span>
     </label>
    {/each}
   </div>
  </fieldset>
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
 .body{display:flex;flex-direction:column;gap:var(--space-4);}
 fieldset{border:0;margin:0;padding:0;min-width:0;}
 legend{font-weight:var(--weight-bold);font-size:var(--text-sm);margin-bottom:var(--space-2);}
 .models{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:var(--space-2);}
 .model{position:relative;display:flex;gap:var(--space-3);align-items:flex-start;padding:var(--space-3) var(--space-4);border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg-raised);cursor:pointer;transition:border-color var(--ease),box-shadow var(--ease);}
 .model:hover:not(.off){border-color:var(--line-strong);}
 .model:has(input:checked){border-color:var(--accent);box-shadow:0 0 0 1px var(--accent);background:var(--accent-soft);}
 .model.off{cursor:default;opacity:.7;}
 .model input{margin-top:4px;}
 .body2{display:flex;flex-direction:column;gap:4px;min-width:0;}
 .name{display:flex;align-items:center;gap:var(--space-2);}
 .sum{font-size:var(--text-sm);color:var(--fg);}
 .lang{font-size:var(--text-xs);color:var(--fg-muted);}
 .lang a{color:var(--accent);}
 .option{display:flex;gap:var(--space-3);align-items:flex-start;cursor:pointer;padding:var(--space-3) var(--space-4);border:1px solid var(--line);border-radius:var(--radius-md);}
 .option.off{cursor:default;}
 .option.off strong{color:var(--fg-muted);}
 .option input{margin-top:3px;}
 .option span{display:flex;flex-direction:column;gap:2px;}
 small{color:var(--fg-muted);font-size:var(--text-xs);}
 small a{color:var(--accent);}
 .tag{display:inline-flex;align-items:center;height:20px;padding:0 var(--space-2);border-radius:var(--radius-pill);background:var(--status-done-bg);color:var(--status-done-fg);font-size:var(--text-xs);font-weight:var(--weight-bold);}
 .muted{color:var(--fg-muted);margin:0;font-size:var(--text-sm);}
 p{margin:0;}
 .note{padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);background:var(--status-stale-bg);color:var(--status-stale-fg);font-size:var(--text-sm);}
</style>
