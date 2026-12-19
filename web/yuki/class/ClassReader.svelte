<script lang="ts">
 // One class's transcript: English speech with the Chinese alongside, a table of
 // contents and synchronized playback owned by the application shell.
 import {playback, type Track} from './playback.svelte';
 import Modal from '../../src/components/Modal.svelte';
 import {onMount,untrack} from 'svelte';
 import {api,ApiError,type Project,type ReadingMention,type Transcript} from '../../src/lib/api';
 import {chapterStarts,clock,speakerLabel} from '../../src/lib/classroom';
 import NoteText from '../../src/components/notes/NoteText.svelte';
 import {concepts} from '../../src/lib/concepts.svelte';
 import NoteCards from '../../src/components/notes/NoteCards.svelte';
 import AddNote from '../../src/components/notes/AddNote.svelte';
 import {placeNotes,marksFor,paragraphAt,type NoteAnchor,type NoteSide} from '../../src/lib/notes';
 import {notes} from '../../src/lib/notes.svelte';
 import {readingLinks,mentionLinks} from '../../src/lib/mentions.svelte';
 import {citations} from '../../src/lib/citations.svelte';

 type Ready=Extract<Transcript,{available:true}>;
 let {track,title,projectId,sessionId,data,jump,onparagraph,onproject,onupload}:{
  track:Track|null;title:string;projectId:string;sessionId:string;data:Ready;
  jump:{index:number;seq:number;flash?:boolean};
  onparagraph:(index:number)=>void;
  onproject:(p:Project)=>void;
  onupload:()=>void;
 }=$props();

 const paragraphs=$derived(data.paragraphs);
 const chapters=$derived(chapterStarts(paragraphs));
 const toc=$derived([...chapters.entries()].map(([index,title])=>({index,title,startMs:paragraphs[index].startMs})));
 const issues=$derived(new Map((data.contentAudit||[]).map(a=>[a.segmentIndex,a.issues])));
 // 段落来源默认收起，只在左侧时间下给一个小入口，避免每段多占一行。
 let sourceOpen=$state<string|null>(null);
 const audio=$derived(data.audio);
 const playable=$derived(!!track?.matched);
 const offset=$derived((audio?.offsetMs||0)/1000);

 // Notes for this class. Each belongs to a moment (subtitle time), so it stays with the paragraph
 // of that moment even when the transcript is made again; marked words are found in it if still there.
 const mine=$derived(placeNotes(
  notes.forSession(sessionId),
  paragraphs.flatMap(p=>[{para:p.id,side:'original' as const,text:p.english},{para:p.id,side:'translation' as const,text:p.chinese}]),
  n=>n.anchor.type==='session'&&paragraphs.length?paragraphs[paragraphAt(paragraphs,n.anchor.atMs)].id:null,
  {keepAtHome:true}));
 const anchor=(atMs:number,side?:NoteSide):NoteAnchor=>({type:'session',sessionId,srtId:data.srtId,atMs,...(side?{side}:{})});
 const anchorText=(atMs:number,side:NoteSide)=>JSON.stringify(anchor(atMs,side));
 /** A note at the moment the recording is at now (subtitle time). */
 function noteNow(){if(!current)return;notes.request({anchor:anchor(Math.max(0,Math.round((playback.element.currentTime-offset)*1000)))});}

 // References named or read aloud in this class (card 031), found by the server without a model.
 // They come after the transcript; if they cannot be read the transcript simply has no links.
 let mentions=$state<ReadingMention[]>([]);
 const mentionKey=$derived(projectId+'|'+sessionId+'|'+data.srtId);
 $effect(()=>{
  const key=mentionKey;
  untrack(()=>{mentions=[];api.readingMentions(projectId,sessionId).then(r=>{if(key===mentionKey)mentions=r.mentions;},()=>{});});
 });
 const links=$derived(readingLinks.on?mentionLinks(mentions,projectId):new Map());
 // Back in the transcript: the reading's "← 回到 讲稿" has done its job (else it would linger on that reading).
 onMount(()=>{if(citations.back?.label==='讲稿')citations.back=null;});

 let scroller:HTMLElement;
 const current=$derived(playback.owns(track));
 const playing=$derived(current&&playback.playing);
 const active=$derived.by(()=>{
  if(!current||!playable)return -1;
  const ms=(playback.time-offset)*1000;
  for(let i=paragraphs.length-1;i>=0;i--){
   if(ms>=paragraphs[i].startMs&&ms<paragraphs[i].endMs)return i;
  }
  return -1;
 });
 const overrun=$derived(current&&playable&&playback.duration>0&&(paragraphs.at(-1)?.endMs||0)/1000+offset>playback.duration+3);
 let visible=$state(0),message=$state(''),autoScrollUntil=0;
 $effect(()=>{
  if(playing&&playback.follow&&active>=0)scrollTo(active,true);
 });

 // ---- scrolling ----
 function scrollTo(index:number,smooth=false){
  const el=scroller?.querySelector<HTMLElement>('[data-p="'+index+'"]');if(!el)return;
  autoScrollUntil=Date.now()+1200;
  el.scrollIntoView({behavior:smooth?'smooth':'auto',block:smooth?'center':'start'});
 }
 // User scrolling suspends follow mode until the reader asks to return.
 function userScroll(){if(Date.now()>autoScrollUntil&&playing)playback.follow=false;}
 function onScroll(){
  if(!scroller)return;
  const top=scroller.getBoundingClientRect().top+8;
  const items=scroller.querySelectorAll<HTMLElement>('[data-p]');
  let index=0;for(const el of items){if(el.getBoundingClientRect().bottom>top){index=Number(el.dataset.p);break;}}
  if(index!==visible){visible=index;onparagraph(index);}
 }
 // Opening a class (or the URL) asks for a paragraph.
 let lastJump=-1;
 // The first paragraph means the top, so the legend and first heading stay visible.
 // (setTimeout, not requestAnimationFrame: rAF does not run in a background window.)
 let flash=$state(-1);
 $effect(()=>{const j=jump;if(j.seq===lastJump)return;lastJump=j.seq;setTimeout(()=>{
  const i=Math.min(j.index,paragraphs.length-1);
  if(j.flash){scrollTo(i);flash=i;setTimeout(()=>{if(flash===i)flash=-1;},3000);}
  else if(i<=0){autoScrollUntil=Date.now()+600;scroller?.scrollTo({top:0});}else scrollTo(i);
 },30);});

 // ---- controls ----
 function seek(index:number,only=false){
  if(!playable||!track)return;
  const p=paragraphs[index],start=p.startMs/1000+offset;
  if(start<0||current&&playback.duration>0&&start>=playback.duration){
   message='该段时间超出录音范围，请检查录音与字幕，或校准时间。';
   return;
  }
  message='';
  playback.play(track,start,only?p.endMs/1000+offset:undefined);
 }
 function seekMs(ms:number){
  if(playable&&track)playback.play(track,Math.max(0,ms/1000+offset));
 }
 function backToCurrent(){playback.follow=true;if(active>=0)scrollTo(active,true);}

 // ---- alignment with the subtitles ----
 let offsetInput=$state(untrack(()=>String((data.audio?.offsetMs||0)/1000)));
 let binding=$state(false),calibrate=$state(false);
 async function bind(change:{offsetMs:number}|{bindCurrent:true}){
  binding=true;message='';
  try{onproject(await api.audioBinding(projectId,sessionId,change));message='录音时间关联已保存。';calibrate=false;}
  catch(e){message=e instanceof ApiError?e.message:String(e);}
  finally{binding=false;}
 }
 function saveOffset(){const n=Number(offsetInput);if(!Number.isFinite(n)||Math.abs(n)>86400){message='偏移应在正负 86400 秒以内。';return;}bind({offsetMs:Math.round(n*1000)});}
</script>

<div class="class-reader">
 <div class="scroll" role="region" aria-label="讲稿" bind:this={scroller} onscroll={onScroll} onwheel={userScroll} ontouchmove={userScroll}>
  <div class="text">
   <h1>{title}</h1>
   <p class="legend"><span class="k speech">课堂发言</span>英文，按字幕整理 · <span class="k translation">译文</span>中文对照{#if data.legacy} · 旧版讲稿，时间由文字恢复{/if}{#if mentions.length} · <label class="links-switch" title="讲稿里提到本周或本课程参考文献的标题、作者，或念到原文时，加一条虚线，点击打开双语阅读"><input type="checkbox" checked={readingLinks.on} onchange={e=>readingLinks.set((e.currentTarget as HTMLInputElement).checked)}/>文献链接</label>{/if}</p>
   {#each paragraphs as p,i (p.id)}
    {#if chapters.has(i)}<h2 id={'ch-'+i}>{chapters.get(i)}</h2>{/if}
    <section class="para" class:playing={i===active} class:flash={i===flash} data-p={i}>
     <div class="meta">
      <span class="speaker {p.speaker==='Lecturer'?'lecturer':p.speaker==='Student'?'student':'unclear'}" title={speakerLabel[p.speaker]}>{p.speaker==='Lecturer'?'讲师':p.speaker==='Student'?'学生':'发言人不明'}</span>
      <button class="time" type="button" onclick={()=>seek(i)} disabled={!playable} title={playable?'从这里播放':audio?'录音未关联当前字幕':'上传录音后可播放'}>{clock(p.startMs)}</button>
      {#if issues.has(i)}<span class="check" title={issues.get(i)!.join('；')}>待核对</span>{/if}
      <button class="source-toggle" type="button" aria-expanded={sourceOpen===p.id} onclick={()=>sourceOpen=sourceOpen===p.id?null:p.id}>来源</button>
     </div>
     <div class="speech-text">
     <p class="en" lang="en" data-note-anchor={anchorText(p.startMs,'original')}><NoteText text={p.english} marks={marksFor(mine.placed,p.id,'original')} terms={concepts.terms(p.english)} links={links.get(p.id)}/></p>
     <p class="zh" lang="zh-CN" data-note-anchor={anchorText(p.startMs,'translation')}><NoteText text={p.chinese} marks={marksFor(mine.placed,p.id,'translation')}/></p>
     <NoteCards items={mine.placed.filter(x=>x.para===p.id)} onplay={playable?seekMs:undefined}/>
     {#if sourceOpen===p.id}<div class="source">
      <p>字幕 {clock(p.startMs)} → {clock(p.endMs)} · 第 {p.cueIds[0]}–{p.cueIds.at(-1)} 条 · {p.speaker}</p>
      {#if p.corrections.length}<p>识别修正：{p.corrections.join('；')}</p>{/if}
      {#if issues.has(i)}<p class="warn">内容待核对：{issues.get(i)!.join('；')}</p>{/if}
      {#if playable}<button class="btn btn-quiet" type="button" onclick={()=>seek(i,true)}>只听这一段</button>{/if}
     </div>{/if}
     </div>
     <AddNote anchor={anchor(p.startMs)}/>
    </section>
   {/each}
  </div>
  {#if toc.length}
   <nav class="toc" aria-label="目录">
    <h3>目录</h3>
    {#each toc as c,n (c.index)}
     {@const next=toc[n+1]?.index??Infinity}
     <button type="button" class:on={(active>=0?active:visible)>=c.index&&(active>=0?active:visible)<next} onclick={()=>scrollTo(c.index)}><span>{c.title}</span><small>{clock(c.startMs)}</small></button>
    {/each}
   </nav>
  {/if}
 </div>

 <div class="tools">
  {#if !audio}
   <span class="muted">上传本节录音后，可点击段落时间播放。</span>
   <button class="btn" type="button" onclick={onupload}>上传录音</button>
  {:else}
   {#if !audio.matched}
    <div class="unbound">
     <span>录音还没有关联当前字幕。确认这份录音对应当前字幕后再关联。</span>
     <button class="btn" type="button" disabled={binding} onclick={()=>bind({bindCurrent:true})}>关联当前字幕</button>
    </div>
   {/if}
   {#if current&&playable}
    <label><input type="checkbox" role="switch" bind:checked={playback.follow}/>跟随讲稿</label>
    <button class="btn btn-sm btn-quiet" type="button" onclick={backToCurrent} disabled={active<0}>回到当前段</button>
    <button class="btn btn-sm note-now" type="button" onclick={noteNow} title="在录音当前的时间点写一条我的笔记">此刻记一笔</button>
   {/if}
   <button class="btn btn-sm btn-quiet" type="button" onclick={()=>{message='';calibrate=true;}}>时间校准</button>
  {/if}
  {#if !calibrate&&message}<span role="status">{message}</span>
  {:else if overrun}<span role="status">字幕末段超出录音长度，请核对文件或校准时间。</span>{/if}
 </div>
</div>

{#if calibrate}
 <Modal title="时间校准" onclose={()=>calibrate=false} busy={binding}>
  <label>录音时间 = 字幕时间 ＋ <input type="number" step="0.1" bind:value={offsetInput}/> 秒</label>
  <p>用于开头时差，中途剪辑过的录音需要重新对齐字幕。</p>
  {#if message}<p role="status">{message}</p>{/if}
  {#snippet actions()}<button class="btn btn-primary" type="button" disabled={binding} onclick={saveOffset}>保存</button>{/snippet}
 </Modal>
{/if}

<style>
 .class-reader{display:flex;flex-direction:column;height:100%;min-height:0;container-type:inline-size;}
 .scroll{background:var(--reading-paper);flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:var(--space-6);padding:clamp(20px,4cqw,48px) clamp(16px,5cqw,72px) 16vh;}
 .scroll:has(.toc){grid-template-columns:minmax(0,1fr) min(18cqw,224px);}
 .text{max-width:820px;width:100%;justify-self:center;overflow-wrap:anywhere;}
 h1{font-family:var(--font-reading);font-size:clamp(24px,3.6cqw,36px);line-height:1.4;margin-bottom:var(--space-3);}
 .legend{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-1);margin:0 0 var(--space-4);color:var(--fg-muted);font-size:var(--text-xs);}
 .links-switch,label{display:inline-flex;align-items:center;gap:var(--space-2);cursor:pointer;}
 .speech{color:var(--kind-speech);}
 .translation{color:var(--kind-translation);}
 h2{font-size:var(--text-lg);margin:var(--space-5) 0 var(--space-1);padding-top:var(--space-4);border-top:1px solid var(--line);}
 .para{position:relative;display:grid;grid-template-columns:82px minmax(0,1fr);gap:var(--space-4);padding:var(--space-5) 0;border-bottom:1px solid var(--line);scroll-margin-top:var(--space-4);}
 .para.playing,.para.flash{background:var(--accent-soft);box-shadow:inset 2px 0 var(--accent);}
 .meta{display:flex;flex-direction:column;align-items:flex-start;gap:var(--space-1);padding-block:4px;color:var(--accent);font-size:var(--text-xs);}
 .time{border:0;background:transparent;padding:0;font-family:var(--font-mono);font-size:var(--text-xs);color:var(--fg-muted);}
 .time:enabled{color:var(--accent);border-bottom:1px dotted var(--accent-line);}
 .time:hover:enabled{text-decoration:underline;color:var(--accent);}
 .speaker{font-weight:var(--weight-bold);letter-spacing:.08em;}
 .student{color:var(--status-done-fg);}
 .unclear,.check,.warn,.unbound{color:var(--status-stale-fg);}
 .en,.zh{margin:0;white-space:pre-wrap;font-family:var(--reading-face);font-weight:var(--weight-regular);}
 .en{font-size:calc(var(--reading-size)*1.12);line-height:calc(var(--reading-leading) - .18);}
 .zh{color:var(--ink-700);font-size:var(--reading-size);line-height:var(--reading-leading);margin-top:var(--space-2);}
 .source{margin-top:var(--space-2);font-size:var(--text-xs);color:var(--fg-muted);}
 .source-toggle{border:0;background:none;padding:0;font:inherit;color:var(--fg-muted);cursor:pointer;}
 .source-toggle:hover,.source-toggle[aria-expanded=true]{color:var(--accent);}
 .source p{margin:var(--space-1) 0;}
 .toc{position:sticky;top:0;align-self:start;max-height:52vh;overflow:auto;display:flex;flex-direction:column;gap:2px;font-size:var(--text-xs);}
 .toc h3{font:inherit;color:var(--fg-muted);margin:0 var(--space-2) var(--space-2);}
 .toc button{display:flex;justify-content:space-between;gap:var(--space-2);text-align:left;padding:var(--space-2);border:0;border-radius:var(--radius-sm);background:transparent;color:var(--fg-muted);overflow-wrap:anywhere;}
 .toc button:hover{background:var(--bg-hover);color:var(--fg);}
 .toc button.on{background:var(--accent-soft);color:var(--accent-strong);}
 .toc small{font-variant-numeric:tabular-nums;flex:none;}
 .tools,.unbound{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2);}
 .tools{justify-content:center;padding:var(--space-2) var(--space-4);border-top:1px solid var(--line);font-size:var(--text-xs);color:var(--fg-muted);}
 .note-now{color:var(--kind-mine);border-color:var(--note-card-line);background:var(--note-card-bg);}
 input[type=number]{width:100px;}
 @container(max-width:840px){.scroll:has(.toc){grid-template-columns:minmax(0,1fr);}.toc{display:none;}}
 @container(max-width:540px){.tools{gap:var(--space-1);padding-inline:var(--space-1);}.tools button{padding-inline:var(--space-1);}.para{grid-template-columns:minmax(0,1fr);gap:var(--space-1);padding-block:var(--space-3);}.meta{flex-direction:row;gap:var(--space-2);}}
</style>
