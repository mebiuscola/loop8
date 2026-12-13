<script lang="ts">
 import {reading,saveReading,papers,spacing,faces} from './read/preferences.svelte';
 $effect(saveReading);
 import Header from './Header.svelte';
 import Catalogue from './Catalogue.svelte';
 import Player from './class/Player.svelte';
 import Desk from './Desk.svelte';
 import AskPanel from '../src/components/AskPanel.svelte';
 import NotesPanel from './tools/NotesPanel.svelte';
 import NoteEditor from '../src/components/notes/NoteEditor.svelte';
 import SelectionToolbar from '../src/components/notes/SelectionToolbar.svelte';
 import {notes} from '../src/lib/notes.svelte';
 import ReadWorkspace from './read/ReadWorkspace.svelte';
 import ClassWorkspace from './class/ClassWorkspace.svelte';
 import DeepDiveWorkspace from './study/DeepDiveWorkspace.svelte';
 import OverviewWorkspace from './week/OverviewWorkspace.svelte';
 import PrepWorkspace from './study/PrepWorkspace.svelte';
 const loadSettings=()=>import('./tools/SettingsPage.svelte');
 import ConceptsPage from './tools/ConceptsPage.svelte';
 import ConceptEntry from './tools/ConceptEntry.svelte';
 import ConceptDialogs from '../src/components/concepts/ConceptDialogs.svelte';
 import CoursePage from './week/CoursePage.svelte';
 import {concepts} from '../src/lib/concepts.svelte';
 import {store} from '../src/lib/store.svelte';
 import {router} from '../src/lib/router.svelte';

 const read=(key:string,fallback:boolean)=>{try{const v=localStorage.getItem(key);return v===null?fallback:v==='1';}catch{return fallback;}};
 const write=(key:string,value:boolean)=>{try{localStorage.setItem(key,value?'1':'0');}catch{/* private mode */}};

 let catalogue=$state(false),creatingCourse=$state(false);
 let askOpen=$state(read('classroom.yuki.askOpen',false));   // collapsed by default (IA decision Q4)
 // 我的笔记 opens in the same side area as Ask; one of the two at a time.
 let notesOpen=$state(read('classroom.yuki.notesOpen',false));
 $effect(()=>write('classroom.yuki.askOpen',askOpen));
 $effect(()=>write('classroom.yuki.notesOpen',notesOpen));

 const route=$derived(router.route);
 let content:HTMLElement;
 const section=$derived(route.page==='course'?route.courseId+'/'+route.workspace:route.page==='concepts'?route.entryId||'concepts':route.page==='courseIndex'?route.courseId:route.page);
 $effect(()=>{void section;content?.scrollTo(0,0);});
 $effect(()=>{store.open(route.page==='course'?route.courseId:null);});
 $effect(()=>{notes.open(route.page==='course'?route.courseId:null);});
 store.start();
 // The reader underlines entries of the concept index: read the list once a week is open.
 $effect(()=>{if(route.page==='course')void concepts.load();});

 const showAsk=$derived(route.page==='course'&&askOpen&&!!store.current);
 const showNotes=$derived(route.page==='course'&&notesOpen&&!askOpen&&!!store.current);
 function panelKey(event:KeyboardEvent){
  if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
  event.preventDefault();
  if(showAsk)askOpen=false;else notesOpen=false;
 }
</script>

<div class="frame">
  <Header bind:askOpen bind:notesOpen askAvailable={route.page==='course'&&!!store.current} onbrowse={()=>catalogue=true}/>
  <Catalogue bind:open={catalogue} bind:creatingCourse/>
  {#if store.connectionError}
   <p class="banner" role="alert">{store.connectionError}</p>
  {/if}
  <div class="body">
  <main bind:this={content}
   style:--reading-size={reading.size+'px'} style:--reading-leading={spacing[reading.leading]}
   style:--reading-paper={papers[reading.paper]} style:--reading-face={faces[reading.face]} class="content" class:flush={route.page==='settings'||route.page==='course'&&(route.workspace==='read'||route.workspace==='class'||route.workspace==='deepdive'||route.workspace==='prep')}>
   {#if route.page==='settings'}
    {#await loadSettings()}
     <p class="loading" role="status">正在打开设置…</p>
    {:then module}
     <module.default/>
    {:catch}
     <p class="message" role="alert">未能加载设置，请刷新页面后重试。</p>
    {/await}
   {:else if route.page==='concepts'}
    {#if route.entryId}{#key route.entryId}<ConceptEntry entryId={route.entryId}/>{/key}{:else}<ConceptsPage/>{/if}
   {:else if route.page==='course'}
    {#if store.currentError}
     <section class="message"><h1>无法打开这一周</h1><p>{store.currentError}</p></section>
    {:else if !store.current||store.current.id!==route.courseId}
     <p class="loading">正在打开这一周…</p>
    {:else if route.workspace==='read'}
     <ReadWorkspace project={store.current} rest={route.rest}/>
    {:else if route.workspace==='class'}
     <ClassWorkspace project={store.current} rest={route.rest}/>
    {:else if route.workspace==='prep'}
     <PrepWorkspace project={store.current} rest={route.rest}/>
    {:else if route.workspace==='overview'}
     {#key store.current.id}<OverviewWorkspace project={store.current}/>{/key}
    {:else}
     <DeepDiveWorkspace project={store.current} rest={route.rest}/>
    {/if}
   {:else if route.page==='courseIndex'}
    {#key route.courseId}<CoursePage courseId={route.courseId}/>{/key}
   {:else if store.loaded&&!store.connectionError}
    <Desk oncreate={()=>creatingCourse=true}/>
   {/if}
  </main>

 {#if showAsk&&store.current}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="ask-slot" onkeydown={panelKey}><AskPanel project={store.current} onclose={()=>askOpen=false}/></div>
 {:else if showNotes&&store.current}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="ask-slot" onkeydown={panelKey}>{#key store.current.id}<NotesPanel project={store.current} onclose={()=>notesOpen=false}/>{/key}</div>
 {/if}
 </div>
 <Player/>
 {#if route.page==='course'&&store.current&&store.current.id===route.courseId}
  <SelectionToolbar/>
  <NoteEditor project={store.current}/>
 {/if}
 <ConceptDialogs/>
</div>

<style>
 .frame,.body{display:flex;min-width:0;min-height:0}
 .frame{height:100vh;height:100dvh;flex-direction:column}
 .body{flex:1;position:relative}
 main{min-width:0;flex:1;overflow:auto}
 main.flush{overflow:hidden}
 .ask-slot{width:var(--ask-width);flex:none;background:var(--bg-raised)}
 .loading,.message,.banner{padding:20px var(--y-gutter)}
 .banner{color:var(--status-failed-fg);background:var(--status-failed-bg)}
 @media(max-width:1000px){.ask-slot{position:absolute;inset:0 0 0 auto;width:min(100%,390px);z-index:12;box-shadow:var(--shadow-panel)}}
</style>
