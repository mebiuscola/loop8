<script lang="ts">
 import Icon from '../../src/components/Icon.svelte';
 import {reading,papers,spacing,faces,layouts,resetReading} from './preferences.svelte';
 let {reference=false}:{reference?:boolean}=$props();
 const uid=$props.id();
 let trigger:HTMLButtonElement,panel:HTMLDivElement;
 function place(){
  if(!trigger||!panel)return;
  const rect=trigger.getBoundingClientRect();
  panel.style.right=Math.max(10,Math.min(innerWidth-338,innerWidth-rect.right))+'px';
  panel.style.top=Math.max(10,Math.min(innerHeight-420,rect.bottom+9))+'px';
 }
 function close(){panel.hidePopover();trigger.focus();}
</script>

<svelte:window onresize={place}/>
<button bind:this={trigger} class="type" title="阅读偏好" aria-label="阅读偏好" popovertarget={uid} onclick={place}>Aa</button>
<div class="settings" id={uid} bind:this={panel} popover="auto" role="group" aria-label="阅读偏好">
 <header>
  <strong>阅读偏好</strong>
  <button onclick={resetReading} class="reset">恢复默认</button>
  <button aria-label="关闭阅读偏好" onclick={close}><Icon name="close" size={16}/></button>
 </header>
 <div class="option">
  <span>字号</span>
  <div class="step">
   <button disabled={reading.size<=15} aria-label="减小字号" onclick={()=>reading.size--}>A−</button>
   <output aria-label="正文字号">{reading.size}</output>
   <button disabled={reading.size>=24} aria-label="增大字号" onclick={()=>reading.size++}>A+</button>
  </div>
 </div>
 <div class="option">
  <span>字体</span>
  <div>
   {#each Object.keys(faces) as face}
    {@const key=face as keyof typeof faces}
    <button style:font-family={faces[key]} aria-pressed={reading.face===key} onclick={()=>reading.face=key}>{face}</button>
   {/each}
  </div>
 </div>
 <div class="option">
  <span>行距</span>
  <div>
   {#each Object.keys(spacing) as leading}
    {@const key=leading as keyof typeof spacing}
    <button aria-pressed={reading.leading===key} onclick={()=>reading.leading=key}>{leading}</button>
   {/each}
  </div>
 </div>
 <div class="option">
  <span>纸色</span>
  <div>
   {#each Object.keys(papers) as paper}
    {@const key=paper as keyof typeof papers}
    <button aria-pressed={reading.paper===key} onclick={()=>reading.paper=key}><i style:background={papers[key]}></i>{paper}</button>
   {/each}
  </div>
 </div>
 {#if reference}
  <div class="option">
   <span>双语</span>
   <div>
    {#each Object.keys(layouts) as layout}
     {@const key=layout as keyof typeof layouts}
     <button aria-pressed={reading.layout===key} onclick={()=>reading.layout=key}>{layout}</button>
    {/each}
   </div>
  </div>
 {/if}
 <p>{reference&&reading.layout==='并排'?'单独显示译文且宽度足够时，原文和译文左右对齐。':'字号、字体、行距和纸色用于阅读、课前问题、讲稿和课后复习。'}</p>
</div>

<style>
 button{display:inline-flex;justify-content:center;align-items:center;gap:4px;font:inherit;cursor:pointer;color:var(--ink-700);border:0;background:transparent;border-radius:7px;min-height:34px;padding:0 6px}
 button.type{min-width:34px;font:600 18px Georgia,serif;letter-spacing:-.04em}
 button:hover:not(:disabled),.type:has(+ :popover-open){background:var(--accent-soft);color:var(--accent)}
 .settings{position:fixed;inset:auto;margin:0;padding:14px 18px 16px;width:min(328px,100vw - 20px);max-height:calc(100dvh - 22px);background:var(--bg-raised);border:1px solid var(--line);border-radius:15px;box-shadow:var(--shadow-panel);color:var(--fg);font:14px/1.5 var(--font-ui);white-space:normal;overflow:auto}
 header,.option,.option div{display:flex;align-items:center}
 header{border-bottom:1px solid var(--line);padding-bottom:9px;gap:5px}
 strong{font-weight:600;font-size:16px}
 .reset{margin-left:auto;font-size:13px;color:var(--accent)}
 .option{margin-top:14px;gap:14px}
 .option>span{color:var(--fg-muted);font-size:13px}
 .option div{flex:1;border-radius:9px;padding:3px;gap:2px;background:var(--bg-app)}
 .option button,output{flex:1;font-size:13px;padding:0;white-space:nowrap}
 button:disabled{cursor:default;opacity:.35}
 button[aria-pressed=true]{box-shadow:0 1px 4px #1f1d351a,0 0 0 1px var(--line);background:white;color:var(--accent-strong);font-weight:600}
 output{text-align:center;font-size:16px;font-variant-numeric:tabular-nums}
 .step button{font-size:16px;font-family:Georgia,serif}
 i{width:15px;height:15px;border-radius:50%;border:1px solid #28203a2e}
 p{font-size:12px;line-height:1.7;color:var(--fg-muted);margin:14px 0 0}
</style>
