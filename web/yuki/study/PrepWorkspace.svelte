<script lang="ts">
 import {tick, untrack} from 'svelte';
 import Editor from '../../src/components/prep/PrepWorkspace.svelte';
 import Icon from '../../src/components/Icon.svelte';
 import type {Project} from '../../src/lib/api';
 import {prepParts} from '../../src/lib/week-stages';
 import {router} from '../../src/lib/router.svelte';

 let {project, rest=''}: {project: Project; rest?: string} = $props();
 let host: HTMLDivElement;
 let width = $state(0);
 const narrow = $derived(width < 720);
 const summary = $derived(project.prep);
 let listOpen = $state(true);
 let chatOpen = $state(false);
 let canDiscuss = $state(false);
 // 共用编辑器只在有答案、对话或进行中的任务时挂载讨论栏。
 // 只观察三个面板的增减，不干预输入、保存和答案更新。
 $effect(()=>{
  void project.id;
  const panes=host.querySelector('.prep');
  if(!panes)return;
  const sync=()=>{
   canDiscuss=!!panes.querySelector(':scope > .talk');
   if(!canDiscuss)chatOpen=false;
  };
  sync();
  const observer=new MutationObserver(sync);
  observer.observe(panes,{childList:true});
  return ()=>observer.disconnect();
 });
 let preferred = $state<'list'|'chat'>('list');
 const both = $derived(width >= 1080);
 const list = $derived(listOpen && (!chatOpen || both || preferred === 'list'));
 const chat = $derived(chatOpen && (!listOpen || both || preferred === 'chat'));
 function toggle(side:'list'|'chat'){
  if(side === 'list') {
   listOpen = !list;
   if(!both)chatOpen=false;
  } else {
   chatOpen = !chat;
   if(!both)listOpen=false;
  }
  preferred = side;
 }
 // Keep the editor mounted when a panel is hidden. It owns the answer's local
 // revisions, saving queue, pending suggestions, running jobs and modal state.
 $effect(()=>{
  const id=rest;
  untrack(()=>{
   if(host?.clientWidth<720){
    listOpen=!id;
    chatOpen=false;
   }
   tick().then(()=>host?.querySelector('.answer')?.scrollTo(0,0));
  });
 });
 // Selecting the current item does not change the route on a phone.
 function choose(event:MouseEvent){
  if(narrow && event.target instanceof Element && event.target.closest('.list .item')){
   listOpen=false;
   chatOpen=false;
  }
 }
</script>

<div class="study" bind:this={host} bind:clientWidth={width} class:list class:chat class:narrow
     onclickcapture={choose} role="presentation">
 <header class="strip">
  <button class="btn btn-quiet" aria-expanded={list} onclick={()=>toggle('list')}>
   <Icon name="panel" size={16}/>题目清单
  </button>
  {#if summary?.total}
   <span class="progress">{prepParts(summary)}</span>
  {/if}
  <a class="read" href={router.placeHref(project.id,'read')}><Icon name="book" size={16}/>对照原文</a>
  <button class="btn btn-quiet" aria-expanded={chat} disabled={!canDiscuss} title={canDiscuss?'展开或收起讨论':'写下答案后可以讨论'} onclick={()=>toggle('chat')}>
   <Icon name="ask" size={16}/>讨论
  </button>
 </header>
 {#key project.id}
  <Editor {project} {rest}/>
 {/key}
</div>

<style>
 .study {
  height:100%; min-height:0; display:grid; grid-template-rows:auto minmax(0,1fr);
  grid-template-columns:minmax(0,1fr); background:var(--bg-surface); overflow-wrap:anywhere;
  --left:0px; --right:0px;
 }
 .study.list { --left:clamp(250px,23cqi,324px) }
 .study.chat { --right:clamp(270px,24cqi,360px) }
 .strip,.read { display:flex; align-items:center; gap:var(--space-2); font-size:var(--text-sm) }
 .strip { padding:var(--space-2) clamp(10px,2%,32px); border-bottom:1px solid var(--line); color:var(--fg-muted) }
 .strip button { padding-inline:var(--space-3) }
 .strip [aria-expanded=true] { background:var(--accent-soft); color:var(--accent); border-color:transparent }
 .read { margin-left:auto; text-decoration:none; padding:0 var(--space-2); color:var(--fg-muted) }
 .read:hover { color:var(--accent) }
 .progress { font-size:var(--text-xs) }
 .narrow .progress { display:none }
 .narrow .strip { gap:var(--space-1); flex-wrap:wrap }
 .narrow .strip button,.narrow .read { padding-inline:var(--space-1); font-size:var(--text-xs) }
 .study:has(:global(.talk .running)) .strip button:last-child::after {
  content:""; width:7px; height:7px; border-radius:50%; background:var(--status-running-fg);
 }

 /* The three panes are siblings inside the shared editor. Reset its legacy
    breakpoint layout so the answer can also occupy the full writing surface. */
 .study :global(.fit .prep) { grid-template-columns:var(--left) minmax(0,1fr) var(--right); grid-template-rows:minmax(0,1fr) }
 .study :global(.prep .list) { grid-area:1/1; max-height:none; border-bottom:none; border-right:1px solid var(--line); background:var(--paper-50) }
 .study :global(.prep .answer) { background:var(--reading-paper); grid-area:1/2; padding:clamp(22px,4cqi,58px) clamp(18px,5cqi,80px) 100px }
 .study :global(.prep .answer > *) { max-width:740px; margin-inline:auto }
 .study :global(.prep .talk) {
  grid-area:1/3; max-height:none; border:0; border-left:1px solid var(--line);
  padding:var(--space-5) var(--space-4); background:var(--paper-50);
 }
 .study:not(.list) :global(.prep .list),.study:not(.chat) :global(.prep .talk) { display:none }
 /* 窄屏只用上方的清单和讨论开关，避免与共用编辑器的返回栏和抽屉叠加。 */
 .study :global(.phone-bar),.study :global(.talk-close) { display:none }
 .study.narrow :global(.fit .prep) { grid-template-columns:minmax(0,1fr) }
 .study.narrow.list :global(.fit .prep > .list),.study.narrow.chat :global(.fit .prep > .talk) { display:flex }
 .study.narrow:not(.list,.chat) :global(.fit .prep > .answer) { display:block }
 .narrow :global(.fit .prep > *) { grid-area:1/1; border:0 }
 .narrow:is(.list,.chat) :global(.prep .answer) { display:none }

 .study :global(.prep .list-head) { flex-wrap:wrap; padding:var(--space-4); border-bottom:0; gap:var(--space-2) }
 .study :global(.list-head h1) { font:var(--weight-bold) var(--text-md)/1.5 var(--font-ui) }
 .study :global(.list-head .btn) { padding-inline:var(--space-2); font-size:var(--text-xs) }
 .study :global(.list-head .btn:last-child:not(:disabled):not(.btn-primary)) { border:0; background:var(--accent-soft); color:var(--accent) }
 .study :global(.list .item.on) { background:var(--accent-soft); box-shadow:none; border-color:transparent }
 .study :global(.list .item.on::before) { display:none }
 .study :global(.item .num) { color:var(--accent); font:italic var(--text-lg)/1.25 Georgia,serif }
 .study :global(.item .qtext) { font-weight:var(--weight-medium); line-height:1.55 }
 .study :global(.item.on .qtext) { color:var(--accent-strong); font-weight:var(--weight-bold) }
 .study :global(.group .premise-card) { margin:0; padding:var(--space-3) var(--space-4); background:none; border:0 }
 .study :global(.list .menu-list) { min-width:165px }
 .study :global(.answer .menu-list) { width:min(230px,70cqi); min-width:0; right:-12px; max-height:42vh; overflow:auto }
 .study :global(.answer .menu-list > *) { white-space:normal; padding-block:var(--space-2) }
 .study :global(.list .add-btn) { font-size:var(--text-xs); padding-inline:0 }
 .study :global(.list .add-btn button) { padding-inline:var(--space-1); font-size:var(--text-sm) }

 .study :global(.answer .premise-head) {
  padding:0 0 0 var(--space-4); background:none; border:0; border-left:2px solid var(--accent-line);
  border-radius:0; margin-bottom:var(--space-5); color:var(--fg-muted);
 }
 .study :global(.prep .tag),.study :global(.prep .state),.study :global(.prep .source) { padding:0; background:none; font:var(--weight-bold) var(--text-xs)/1.5 var(--font-ui) }
 .study :global(.prep .tag) { color:var(--accent) }
 .study :global(.answer .answer-head) { gap:var(--space-2); margin-bottom:var(--space-5) }
 .study :global(.answer .qline) { gap:var(--space-3) }
 .study :global(.answer .qline h2),.study :global(.answer .empty h2) {
  font:var(--weight-medium) clamp(24px,2.4cqi,34px)/1.4 var(--font-reading); letter-spacing:-.015em;
 }
 .study :global(.answer .qnum) { color:var(--accent); font-style:italic }
 .study :global(.answer .qmeta) { gap:var(--space-3) }
 .study :global(.answer .tools) { flex-wrap:wrap; margin-left:0; width:100%; gap:var(--space-1) }
 .study :global(.tools .words) { margin-right:auto }
 .study :global(.answer .paras) { border:0; box-shadow:none; background:none; overflow:visible }
 .study :global(.paras .para) {
  grid-template-columns:minmax(0,1fr) auto; gap:var(--space-1); padding:var(--space-3) 0 var(--space-5);
 }
 .study :global(.para .source) { grid-area:1/1; color:var(--accent) }
 .study :global(.para .source.manual) { color:var(--kind-mine) }
 .study :global(.para .x) { grid-area:1/2 }
 .study :global(.paras .suggest),.study :global(.para .fields) { grid-column:1/-1; margin:0 }
 .study :global(.paras .suggest) { background:var(--accent-soft); border:0; padding:var(--space-4) }
 .study :global(.paras .en),.study :global(.paras .zh),.study :global(.answer .bb) {
  font:var(--weight-regular) var(--reading-size)/var(--reading-leading) var(--reading-face);
 }
 .study :global(.paras .zh) { color:var(--kind-translation); font-size:var(--reading-size); line-height:var(--reading-leading) }
 .study :global(.answer .start),.study :global(.answer .empty) { text-align:left; line-height:1.8 }
 .study :global(.answer .start .row) { justify-content:flex-start }
 .study :global(.talk .chat li) { padding:var(--space-2) 0; border:none; background:none; align-self:stretch; max-width:100%; line-height:1.8 }
 .study :global(.talk .ai .who) { color:var(--kind-analysis) }
 .study :global(.talk .user .who) { color:var(--kind-mine) }
 .study :global(.talk .quick button) { padding-inline:var(--space-2); font-size:var(--text-xs); border:none; background:var(--accent-soft); color:var(--accent) }
</style>
