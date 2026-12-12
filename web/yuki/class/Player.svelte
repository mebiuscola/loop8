<script lang="ts">
 import {onDestroy,untrack} from 'svelte';
 import {playback as audio} from './playback.svelte';
 import {clock} from '../../src/lib/classroom';
 import {store} from '../../src/lib/store.svelte';
 import Icon from '../../src/components/Icon.svelte';

 let muted=$state(false);
 // A deleted class or replaced recording must not remain linked to the old transcript.
 $effect(()=>{
  const track=audio.track;
  if(!track||!store.loaded||store.connectionError)return;
  const project=store.projects.find(p=>p.id===track.projectId);
  const session=project?.sessions?.find(s=>s.id===track.sessionId);
  if(!project||project.sessions&&session?.audio?.fileId!==track.fileId)untrack(()=>audio.close());
  else if(session?.audio&&(track.title!==session.title||track.offsetMs!==session.audio.offsetMs)){
   audio.track={...track,title:session.title,offsetMs:session.audio.offsetMs};
  }
 });
 onDestroy(()=>audio.close());
</script>

<svelte:window onpagehide={()=>audio.save()}/>
<audio hidden bind:this={audio.element} preload="metadata"
 onvolumechange={()=>{muted=audio.element.muted;audio.volume=audio.element.volume;}}
 onloadedmetadata={()=>{audio.element.playbackRate=audio.rate;audio.sync();}}
 ontimeupdate={()=>audio.sync()} onseeked={()=>audio.sync()} oncanplay={()=>audio.sync()}
 onplay={()=>audio.playing=true} onpause={()=>{audio.playing=false;audio.save();}}
 onerror={()=>{if(audio.track)audio.error='无法播放录音，请检查文件或换用 MP3、WAV。';}}></audio>

{#if audio.track}
 <section aria-label="录音播放器">
  <div class="controls">
   <button class="cover" title={audio.track.title+' · 返回课堂'} aria-label="返回课堂" onclick={()=>audio.returnToClass()}>
    <strong>{audio.track.title}</strong><span>返回课堂 ↗</span>
   </button>
   <div class="transport">
    <button title="后退 10 秒" aria-label="后退 10 秒" onclick={()=>audio.seek(audio.time-10)}>−10</button>
    <button class="play" aria-label={audio.playing?'暂停录音':'继续播放'} onclick={()=>audio.toggle()}>
     <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d={audio.playing?'M6 4h4v16H6zm8 0h4v16h-4z':'M6 3l15 9-15 9z'}/>
     </svg>
    </button>
    <button title="前进 10 秒" aria-label="前进 10 秒" onclick={()=>audio.seek(audio.time+10)}>+10</button>
   </div>
   <div class="progress">
    <span>{clock(audio.time*1000)}</span>
    <input type="range" aria-label="播放进度" aria-valuetext={clock(audio.time*1000)} value={audio.time} step="0.1" min="0" max={audio.duration} disabled={!audio.duration} oninput={e=>audio.seek(e.currentTarget.valueAsNumber)}/>
    <span>{clock(audio.duration*1000)}</span>
   </div>
   <select aria-label="播放速度" value={audio.rate} onchange={e=>{audio.rate=audio.element.playbackRate=Number(e.currentTarget.value);audio.save();}}>
    {#each audio.rates as r}<option value={r}>{r}×</option>{/each}
   </select>
   <div class="volume">
    <button class="mute" title={muted?'取消静音':'静音'} aria-label={muted?'取消静音':'静音'} onclick={()=>audio.element.muted=!audio.element.muted}>
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
     <path d="M3 9h4l6-5v16l-6-5H3z"/>
     <path d={muted||!audio.volume?'M16 9l6 6m-6 0l6-6':'M16 8q4 4 0 8m3-11q6 7 0 14'}/>
    </svg>
    </button>
    <input aria-label="音量" type="range" min="0" max="1" step="0.01" value={audio.volume} oninput={e=>{audio.element.muted=false;audio.volume=audio.element.volume=e.currentTarget.valueAsNumber;}}/>
   </div>
   <button aria-label="关闭播放器" title="关闭播放器" onclick={()=>audio.close()}><Icon name="close"/></button>
  </div>
  {#if audio.error}<p role="alert">{audio.error}</p>{/if}
 </section>
{/if}

<style>
 section{container-type:inline-size;flex:none;background:var(--bg-surface);border-top:1px solid var(--line);font-size:var(--text-xs);color:var(--fg-muted);}
 .controls,.progress,.transport,.volume{display:flex;align-items:center;gap:var(--space-2);}
 .controls{padding:var(--space-2) clamp(8px,2.2cqw,32px);gap:clamp(6px,1.4cqw,18px);}
 button{border:0;background:transparent;border-radius:var(--radius-sm);padding:0;display:grid;place-items:center;min-width:32px;min-height:32px;}
 button:hover{background:var(--bg-hover);color:var(--accent);}
 .cover{grid-template-columns:minmax(0,1fr);width:18%;justify-items:start;text-align:left;line-height:1.45;}
 .cover span{color:var(--accent);}
 strong{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fg);}
 .play{width:36px;height:36px;background:var(--accent);color:var(--on-accent);border-radius:50%;}
 .play:hover{background:var(--accent-hover);color:var(--on-accent);}
 .progress{flex:1;min-width:0;font-variant-numeric:tabular-nums;}
 input{cursor:pointer;min-width:0;flex:1;margin:0;height:18px;accent-color:var(--accent);}
 .volume{width:clamp(80px,11cqw,120px);gap:2px;}
 .mute{min-width:26px;}
 select{height:var(--control-sm);border-color:transparent;padding-left:var(--space-1);background-color:transparent;}
 p{margin:0 12px 8px;color:var(--status-failed-fg);}
 @container(max-width:720px){
  .controls{flex-wrap:wrap;}
  .cover{flex:1;}
  .progress{order:1;flex-basis:100%;}
  .transport{gap:2px;}
 }
 @container(max-width:430px){
  .controls{gap:4px;}
  .cover{flex-basis:calc(100% - 44px);display:flex;gap:var(--space-2);min-height:22px;}
  .cover span{flex:none;}
  .controls>button{order:0;min-height:24px;}
  .transport,select,.volume{order:1;}
  .volume{margin-left:auto;flex:1;}
  .progress{order:2;}
 }
</style>
