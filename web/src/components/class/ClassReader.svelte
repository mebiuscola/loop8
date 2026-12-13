<script lang="ts">
 // One class's transcript: English speech with the Chinese alongside, a table of
 // contents, and the recording on its own row below (never covering the text).
 import {onMount,untrack} from 'svelte';
 import {api,ApiError,type Project,type ReadingMention,type Transcript} from '../../lib/api';
 import {chapterStarts,clock,speakerLabel} from '../../lib/classroom';
 import NoteText from '../notes/NoteText.svelte';
 import {concepts} from '../../lib/concepts.svelte';
 import NoteCards from '../notes/NoteCards.svelte';
 import AddNote from '../notes/AddNote.svelte';
 import {placeNotes,marksFor,paragraphAt,type NoteAnchor,type NoteSide} from '../../lib/notes';
 import {notes} from '../../lib/notes.svelte';
 import {readingLinks,mentionLinks} from '../../lib/mentions.svelte';
 import {citations} from '../../lib/citations.svelte';
 import Icon from '../Icon.svelte';
 import Menu from '../Menu.svelte';
 import Modal from '../Modal.svelte';

 type Ready=Extract<Transcript,{available:true}>;
 let {projectId,sessionId,data,jump,onparagraph,onproject,onupload}:{
  projectId:string;sessionId:string;data:Ready;
  jump:{index:number;seq:number;flash?:boolean};
  onparagraph:(index:number)=>void;
  onproject:(p:Project)=>void;
  onupload:()=>void;
 }=$props();

 const paragraphs=$derived(data.paragraphs);
 const chapters=$derived(chapterStarts(paragraphs));
 const toc=$derived([...chapters.entries()].map(([index,title])=>({index,title,startMs:paragraphs[index].startMs})));
 const issues=$derived(new Map((data.contentAudit||[]).map(a=>[a.segmentIndex,a.issues])));
 const audio=$derived(data.audio);
 const playable=$derived(!!audio?.matched);
 const offset=$derived((audio?.offsetMs||0)/1000);

 // 我的笔记 of this class. Each belongs to a moment (subtitle time), so it stays with the paragraph
 // of that moment even when the transcript is made again; marked words are found in it if still there.
 const mine=$derived(placeNotes(
  notes.forSession(sessionId),
  paragraphs.flatMap(p=>[{para:p.id,side:'original' as const,text:p.english},{para:p.id,side:'translation' as const,text:p.chinese}]),
  n=>n.anchor.type==='session'&&paragraphs.length?paragraphs[paragraphAt(paragraphs,n.anchor.atMs)].id:null,
  {keepAtHome:true}));
 const anchor=(atMs:number,side?:NoteSide):NoteAnchor=>({type:'session',sessionId,srtId:data.srtId,atMs,...(side?{side}:{})});
 const anchorText=(atMs:number,side:NoteSide)=>JSON.stringify(anchor(atMs,side));
 /** A note at the moment the recording is at now (subtitle time). */
 function noteNow(){if(!player)return;notes.request({anchor:anchor(Math.max(0,Math.round((player.currentTime-offset)*1000)))});}

 // References named or read aloud in this class (card 031), found by the server without a model.
 // They come after the transcript; if they cannot be read the transcript simply has no links.
 let mentions=$state<ReadingMention[]>([]);
 const mentionKey=$derived(projectId+'|'+sessionId+'|'+data.srtId);
 $effect(()=>{
  const key=mentionKey;
  untrack(()=>{mentions=[];api.readingMentions(projectId,sessionId).then(r=>{if(key===mentionKey)mentions=r.mentions;},()=>{});});
 });
 const links=$derived(readingLinks.on?mentionLinks(mentions,projectId):new Map());
 // Back in the transcript: the reading's “← 回到 讲稿” has done its job (else it would linger on that reading).
 onMount(()=>{if(citations.back?.label==='讲稿')citations.back=null;});

 let scroller:HTMLElement;
 let player=$state<HTMLAudioElement>();
 let active=$state(-1),visible=$state(0),follow=$state(true),playing=$state(false),stopAt:number|null=null;
 let message=$state(''),autoScrollUntil=0;

 // ---- playback position, speed and "follow" are remembered per class ----
 const POS_KEY='classroom.next.playback';
 const posKey=$derived(projectId+'/'+sessionId);
 type Saved={time:number;rate:number;follow:boolean};
 const readAll=():Record<string,Saved>=>{try{return JSON.parse(localStorage.getItem(POS_KEY)||'{}');}catch{return {};}};
 // Until the saved position has been applied to a newly opened recording, nothing is saved:
 // the new player starts at 0:00, and saving that (pressing play before the recording is ready,
 // or a jump the format does not accept at once) used to replace the real position for good.
 let pending=$state<number|null>(null),tries=0;
 function savePosition(el=player){
  if(!el||pending!==null)return;
  const all=readAll();all[posKey]={time:el.currentTime,rate:el.playbackRate,follow};
  try{localStorage.setItem(POS_KEY,JSON.stringify(all));}catch{/* private mode */}
 }
 let rate=$state(1);
 let now=$state(0),duration=$state(0),moreOpen=$state(false);
 const fmt=(t:number)=>{if(!Number.isFinite(t)||t<0)t=0;const h=Math.floor(t/3600),m=Math.floor(t%3600/60),sec=Math.floor(t%60);return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(sec).padStart(2,'0');};
 async function toggle(){if(!player)return;if(player.paused){try{await player.play();}catch{message='无法播放这份录音。请检查格式。';}}else player.pause();}
 onMount(()=>{
  const saved=readAll()[untrack(()=>posKey)];
  if(saved){rate=saved.rate||1;follow=saved.follow??true;if(Number.isFinite(saved.time)&&saved.time>0)pending=saved.time;}
 });
 // Leaving the class saves from the player itself (the bound variable may already be cleared).
 $effect(()=>{const el=player;if(!el)return;return ()=>savePosition(el);});
 /** Applies the saved position once the recording can seek; checked again on the next updates. */
 function restore(){
  if(!player||pending===null||player.readyState<1)return;
  const target=Math.min(Number.isFinite(player.duration)?player.duration:Infinity,pending);
  if(tries>0&&Math.abs(player.currentTime-target)<0.5){pending=null;return;}   // a jump was made and landed close enough
  if(tries++>=5){pending=null;return;}   // the recording does not accept the jump; give up rather than loop
  player.currentTime=target;
 }
 function onLoaded(){
  if(!player)return;
  player.playbackRate=rate;duration=Number.isFinite(player.duration)?player.duration:0;
  restore();
  const end=paragraphs.at(-1)!.endMs/1000+offset;
  message=Number.isFinite(player.duration)&&end>player.duration+3?'字幕末段超出录音长度，请核对文件或校准时间。':'';
 }
 let lastSave=0;
 function onTime(){
  if(!player)return;
  now=player.currentTime;
  if(pending!==null)restore();
  if(stopAt!==null&&player.currentTime>=stopAt){player.pause();stopAt=null;}
  if(Date.now()-lastSave>5000){lastSave=Date.now();savePosition();}
  if(!playable)return;
  const ms=(player.currentTime-offset)*1000;let index=-1;
  for(let i=paragraphs.length-1;i>=0;i--){const p=paragraphs[i];if(ms>=p.startMs&&ms<p.endMs){index=i;break;}}
  if(index===active)return;
  active=index;
  if(follow&&index>=0&&!player.paused)scrollTo(index,true);
 }

 // ---- scrolling ----
 function scrollTo(index:number,smooth=false){
  const el=scroller?.querySelector<HTMLElement>('[data-p="'+index+'"]');if(!el)return;
  autoScrollUntil=Date.now()+1200;
  el.scrollIntoView({behavior:smooth?'smooth':'auto',block:smooth?'center':'start'});
 }
 // User scrolling stops following the recording; “回到当前段” turns it back on.
 function userScroll(){if(Date.now()>autoScrollUntil&&follow&&playing)follow=false;}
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
 async function seek(index:number,only=false){
  if(!player||!playable)return;
  const p=paragraphs[index],t=p.startMs/1000+offset;
  if(t<0||Number.isFinite(player.duration)&&t>=player.duration){message='该段时间超出录音范围，请检查录音与字幕，或校准时间。';return;}
  stopAt=only?p.endMs/1000+offset:null;pending=null;
  player.currentTime=t;follow=true;
  try{await player.play();}catch{message='无法播放这份录音。请检查格式，或点击播放器的播放按钮。';}
 }
 /** Plays from a moment given in subtitle time (a note's time). */
 async function seekMs(ms:number){
  if(!player||!playable)return;
  stopAt=null;pending=null;player.currentTime=Math.max(0,ms/1000+offset);follow=true;
  try{await player.play();}catch{/* paused is fine: the position is set */}
 }
 const nudge=(s:number)=>{if(!player)return;stopAt=null;pending=null;player.currentTime=Math.max(0,Math.min(Number.isFinite(player.duration)?player.duration:Infinity,player.currentTime+s));};
 function backToCurrent(){follow=true;if(active>=0)scrollTo(active,true);}
 $effect(()=>{if(player)player.playbackRate=rate;});

 // ---- alignment with the subtitles ----
 let offsetInput=$state(untrack(()=>String((data.audio?.offsetMs||0)/1000)));
 let binding=$state(false),calibrate=$state(false),calError=$state('');
 async function bind(change:{offsetMs:number}|{bindCurrent:true}){
  binding=true;message='';
  calError='';
  try{onproject(await api.audioBinding(projectId,sessionId,change));message='录音时间关联已保存。';calibrate=false;}
  catch(e){const m=e instanceof ApiError?e.message:String(e);if(calibrate)calError=m;else message=m;}
  finally{binding=false;}
 }
 function saveOffset(){const n=Number(offsetInput);if(!Number.isFinite(n)||Math.abs(n)>86400){calError='偏移应在正负 86400 秒以内。';return;}bind({offsetMs:Math.round(n*1000)});}
</script>

<div class="class-reader">
 <div class="scroll" role="region" aria-label="讲稿" bind:this={scroller} onscroll={onScroll} onwheel={userScroll} ontouchmove={userScroll}>
  <div class="text">
   <p class="legend"><span class="source-label speech">课堂发言 · 英文，按字幕整理</span><span class="source-label translation">译文 · 中文对照</span>{#if data.legacy}<span>旧版讲稿，时间由文字恢复</span>{/if}{#if mentions.length}<label class="links-switch" title="讲稿里提到本周或本课程参考文献的标题、作者，或念到原文时，加一条虚线，点击打开双语阅读"><input type="checkbox" checked={readingLinks.on} onchange={e=>readingLinks.set((e.currentTarget as HTMLInputElement).checked)}/>文献链接</label>{/if}</p>
   {#each paragraphs as p,i (p.id)}
    {#if chapters.has(i)}<h2 id={'ch-'+i}>{chapters.get(i)}</h2>{/if}
    {@const prev=paragraphs[i-1]}
    <section class="para" class:playing={i===active} class:flash={i===flash} data-p={i}>
     <div class="meta">
      <button class="time" type="button" onclick={()=>seek(i)} disabled={!playable} title={playable?'从这里播放':audio?'录音未关联当前字幕':'上传录音后可播放'}>{#if playable}<Icon name="play" size={10}/>{/if}{clock(p.startMs)}</button>
      {#if !prev||prev.speaker!==p.speaker||chapters.has(i)}<span class="speaker {p.speaker==='Lecturer'?'lecturer':p.speaker==='Student'?'student':'unclear'}">{speakerLabel[p.speaker]}</span>{/if}
      {#if issues.has(i)}<span class="check" title={issues.get(i)!.join('；')}>待核对</span>{/if}
     </div>
     <div class="lines {p.speaker==='Lecturer'?'lecturer':p.speaker==='Student'?'student':'unclear'}">
     <p class="en" lang="en" data-note-anchor={anchorText(p.startMs,'original')}><NoteText text={p.english} marks={marksFor(mine.placed,p.id,'original')} terms={concepts.terms(p.english)} links={links.get(p.id)}/></p>
     <p class="zh" lang="zh-CN" data-note-anchor={anchorText(p.startMs,'translation')}><NoteText text={p.chinese} marks={marksFor(mine.placed,p.id,'translation')}/></p>
     </div>
     <NoteCards items={mine.placed.filter(x=>x.para===p.id)} onplay={playable?seekMs:undefined}/>
     <AddNote anchor={anchor(p.startMs)}/>
     <details class="source">
      <summary>来源与核对</summary>
      <p>字幕 {clock(p.startMs)} → {clock(p.endMs)} · 第 {p.cueIds[0]}–{p.cueIds.at(-1)} 条 · {p.speaker}</p>
      {#if p.corrections.length}<p>识别修正：{p.corrections.join('；')}</p>{/if}
      {#if issues.has(i)}<p class="warn">内容待核对：{issues.get(i)!.join('；')}</p>{/if}
      {#if playable}<button class="btn btn-quiet" type="button" onclick={()=>seek(i,true)}>只听这一段</button>{/if}
     </details>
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

 <div class="player" aria-label="录音">
  {#if !audio}
   <span class="muted">上传本节录音后，可以点段落时间从那里播放。</span>
   <button class="btn btn-sm" type="button" onclick={onupload}>上传录音</button>
  {:else}
   {#if !audio.matched}
    <div class="unbound">
     <span>录音还没有关联当前字幕。确认这份录音对应当前字幕后再关联。</span>
     <button class="btn btn-sm" type="button" disabled={binding} onclick={()=>bind({bindCurrent:true})}>关联当前字幕</button>
    </div>
   {/if}
   <audio bind:this={player} src={audio.url} preload="metadata"
    onloadedmetadata={onLoaded} ondurationchange={()=>duration=player&&Number.isFinite(player.duration)?player.duration:0} ontimeupdate={onTime} onplay={()=>{playing=true;restore();}} oncanplay={restore} onseeked={()=>{now=player?.currentTime||0;if(pending!==null)restore();}} onpause={()=>{playing=false;savePosition();}}
    onerror={()=>message='浏览器无法播放这份录音的编码，可以换成 MP3 或 WAV。'}></audio>
   <button class="play" type="button" onclick={toggle} aria-label={playing?'暂停':'播放'} title={playing?'暂停':'播放'}><Icon name={playing?'pause':'play'} size={16}/></button>
   <span class="clock">{fmt(now)}<span class="of">{' / '+fmt(duration)}</span></span>
   <input class="seek" type="range" min="0" max={duration||0} disabled={!duration} step="0.1" value={now} aria-label="播放位置" style={'--done:'+(duration?now/duration*100:0)+'%'}
    oninput={e=>{if(!player)return;stopAt=null;pending=null;player.currentTime=Number((e.currentTarget as HTMLInputElement).value);now=player.currentTime;}}/>
   <select class="rate" bind:value={rate} aria-label="播放速度">{#each [0.75,1,1.25,1.5,2] as r (r)}<option value={r}>{r}×</option>{/each}</select>
   <button class="btn btn-sm note-now" type="button" onclick={noteNow} title="在录音当前的时间点写一条我的笔记"><Icon name="note" size={14}/><span class="note-label">此刻记一笔</span></button>
   <span class="more">
    <button class="btn icon" type="button" aria-haspopup="menu" aria-expanded={moreOpen} aria-label="播放的更多操作" title="更多" onclick={()=>moreOpen=!moreOpen}>⋯</button>
    {#if moreOpen}
     <Menu label="播放的更多操作" onclose={()=>moreOpen=false}>
      <button role="menuitem" onclick={()=>{nudge(-10);moreOpen=false;}}>后退 10 秒</button>
      <button role="menuitem" onclick={()=>{nudge(10);moreOpen=false;}}>前进 10 秒</button>
      <hr/>
      <button role="menuitemcheckbox" aria-checked={follow} onclick={()=>{follow=!follow;savePosition();moreOpen=false;}}>跟随讲稿滚动{#if follow}<span class="tick"><Icon name="check" size={16}/></span>{/if}</button>
      <button role="menuitem" disabled={active<0} onclick={()=>{backToCurrent();moreOpen=false;}}>回到正在播放的段落</button>
      <hr/>
      <button role="menuitem" onclick={()=>{calError='';calibrate=true;moreOpen=false;}}>时间校准…</button>
     </Menu>
    {/if}
   </span>
  {/if}
  {#if message}<span class="message" role="status">{message}</span>{/if}
 </div>
</div>

{#if calibrate}
 <Modal title="时间校准" onclose={()=>calibrate=false} busy={binding}>
  <p class="muted">录音开头比字幕早或晚时用它对齐。中途剪辑过的录音需要重新对齐字幕。</p>
  <label class="offset">录音时间 = 字幕时间 ＋ <input type="number" step="0.1" bind:value={offsetInput} aria-label="偏移秒数"/> 秒</label>
  {#if calError}<p class="cal-error" role="alert">{calError}</p>{/if}
  {#snippet actions()}<button class="btn btn-primary" type="button" disabled={binding} onclick={saveOffset}>保存</button>{/snippet}
 </Modal>
{/if}

<style>
 .class-reader{display:flex;flex-direction:column;height:100%;min-height:0;container-type:inline-size;}
 .scroll{flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:minmax(0,1fr) 220px;gap:var(--space-5);padding:var(--space-4) var(--space-5) var(--space-6);}
 .text{max-width:700px;width:100%;justify-self:center;}
 .legend{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2) var(--space-5);margin:0 0 var(--space-4);color:var(--fg-muted);font-size:var(--text-xs);}
 .links-switch{display:inline-flex;align-items:center;gap:var(--space-1);cursor:pointer;}
 h2{font-size:var(--text-lg);margin:var(--space-5) 0 var(--space-3);padding-top:var(--space-2);border-top:1px solid var(--line);}
 .para{position:relative;padding:var(--space-2) var(--space-3);margin:0 0 var(--space-2);border-radius:var(--radius-sm);scroll-margin-top:var(--space-4);}
 .para.playing{background:var(--status-running-bg);}
 .para.flash{box-shadow:inset 3px 0 0 var(--accent);background:var(--accent-soft);transition:background .6s;}
 .meta{display:flex;align-items:center;gap:var(--space-2);margin-bottom:var(--space-1);}
 .time{display:inline-flex;align-items:center;gap:5px;border:0;background:transparent;padding:0;font-size:var(--text-xs);color:var(--fg-muted);font-variant-numeric:tabular-nums;cursor:pointer;}
 .time:hover:not(:disabled){color:var(--accent-strong);}
 .time:disabled{color:var(--fg-muted);cursor:default;}
 .speaker{padding:1px var(--space-2);border-radius:999px;font-size:var(--text-xs);font-weight:var(--weight-bold);}
 /* Who spoke is identity, not status: neutral tags, the lecturer in the accent tint. */
 .speaker.lecturer{color:var(--accent-strong);background:var(--accent-soft);}
 .speaker.student{color:var(--fg);background:var(--paper-150);}
 .speaker.unclear{color:var(--fg-muted);outline:1px dashed var(--line-strong);outline-offset:-1px;}
 .check{font-size:var(--text-xs);color:var(--status-stopped-fg);}
 /* One rule beside the passage, its colour saying who spoke; English above, the Chinese translation below in a quieter tone. */
 .lines{padding-left:var(--space-3);border-left:2px solid var(--line-strong);}
 .lines.lecturer{border-left-color:var(--accent);}
 .lines.unclear{border-left-style:dashed;}
 .en,.zh{margin:0;white-space:pre-wrap;line-height:1.7;font-family:var(--font-reading);font-weight:var(--weight-reading);}
 .en{font-size:var(--text-reading);color:var(--fg);}
 .zh{margin-top:6px;font-size:var(--text-reading);color:var(--fg-secondary);}
 /* 来源与核对: out of the way until the paragraph is pointed at or focused (C7). */
 .source{position:absolute;top:var(--space-2);right:84px;font-size:var(--text-xs);color:var(--fg-muted);opacity:0;transition:opacity .15s;}
 .para:hover .source,.para:focus-within .source,.source[open]{opacity:1;}
 .source[open]{position:static;margin:var(--space-2) 0 0 var(--space-3);padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);background:var(--paper-50);border:1px solid var(--line);}
 .source summary{cursor:pointer;width:max-content;list-style:none;height:22px;display:inline-flex;align-items:center;padding:0 var(--space-2);border:1px solid var(--line);border-radius:var(--radius-pill);background:var(--bg-raised);}
 .source summary::-webkit-details-marker{display:none;}
 .source p{margin:var(--space-1) 0;}
 .warn{color:var(--status-stopped-fg);}
 .toc{position:sticky;top:0;align-self:start;max-height:calc(100vh - 220px);overflow:auto;display:flex;flex-direction:column;gap:2px;font-size:var(--text-sm);}
 .toc h3{font-size:var(--text-xs);color:var(--fg-muted);font-weight:var(--weight-medium);margin:0 0 var(--space-1);}
 .toc button{display:flex;justify-content:space-between;gap:var(--space-2);text-align:left;padding:var(--space-1) var(--space-2);border:0;border-radius:var(--radius-sm);background:transparent;color:var(--fg-muted);}
 .toc button:hover{background:var(--bg-hover);color:var(--fg);}
 .toc button.on{background:var(--accent-soft);color:var(--accent-strong);}
 .toc small{font-variant-numeric:tabular-nums;flex:none;}
 .player{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2) var(--space-3);min-height:60px;padding:var(--space-2) var(--space-5);border-top:1px solid var(--line);background:var(--bg-raised);font-size:var(--text-sm);}
 .play{flex:none;display:grid;place-items:center;width:36px;height:36px;border:0;border-radius:50%;background:var(--accent);color:var(--on-accent);cursor:pointer;box-shadow:var(--shadow-primary);transition:background var(--ease);}
 .play:hover{background:var(--accent-hover);}
 .play:focus-visible{outline:none;box-shadow:var(--focus-ring);}
 .clock{flex:none;min-width:84px;font-variant-numeric:tabular-nums;font-weight:var(--weight-bold);color:var(--fg);}
 .clock .of{color:var(--fg-subtle);font-weight:var(--weight-regular);}
 .seek{flex:1 1 200px;min-width:120px;height:20px;margin:0;appearance:none;-webkit-appearance:none;background:transparent;cursor:pointer;}
 .seek::-webkit-slider-runnable-track{height:4px;border-radius:var(--radius-pill);background:linear-gradient(to right,var(--accent) var(--done),var(--paper-250) var(--done));}
 .seek::-moz-range-track{height:4px;border-radius:var(--radius-pill);background:linear-gradient(to right,var(--accent) var(--done),var(--paper-250) var(--done));}
 .seek::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:var(--bg-raised);border:2px solid var(--accent);box-shadow:var(--shadow-card);}
 .seek::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:var(--bg-raised);border:2px solid var(--accent);}
 .seek:focus-visible{outline:none;}
 .seek:focus-visible::-webkit-slider-thumb{box-shadow:var(--focus-ring);}
 .rate{width:84px;height:var(--control-sm);font-size:var(--text-xs);}
 .note-now{color:var(--accent-strong);border-color:var(--accent-line);}
 .more{position:relative;display:inline-flex;}
 .tick{margin-left:auto;padding-left:var(--space-4);color:var(--accent);display:inline-flex;}
 .offset{display:flex;align-items:center;gap:var(--space-2);flex-wrap:wrap;margin-top:var(--space-3);}
 .offset input{width:84px;}
 .cal-error{margin:var(--space-2) 0 0;color:var(--status-failed-fg);font-size:var(--text-sm);}
 .unbound{flex-basis:100%;display:flex;align-items:center;gap:var(--space-3);color:var(--status-stopped-fg);}
 .muted{color:var(--fg-muted);}
 .message{flex-basis:100%;color:var(--fg-muted);font-size:var(--text-xs);}
 /* Measured on the reader itself, so the open Ask panel also hides the table of contents. */
 @container (max-width:760px){.scroll{grid-template-columns:minmax(0,1fr);padding:var(--space-3) var(--space-3) var(--space-5);}.toc{display:none;}.player{padding:var(--space-2) var(--space-3);gap:var(--space-2);}.seek{order:-1;flex-basis:100%;}.more{margin-left:auto;}}
 /* Phone width: one row of controls under the progress bar; 此刻记一笔 keeps its icon and tooltip. */
 @container (max-width:420px){.note-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}.note-now{padding:0 8px;}.clock .of{font-size:var(--text-xs);}}
</style>
