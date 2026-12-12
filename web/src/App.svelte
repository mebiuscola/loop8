<script lang="ts">
 import {onMount} from 'svelte';
 import Sidebar from './components/Sidebar.svelte';
 import TopBar from './components/TopBar.svelte';
 import AskPanel from './components/AskPanel.svelte';
 import NotesPanel from './components/notes/NotesPanel.svelte';
 import NoteEditor from './components/notes/NoteEditor.svelte';
 import SelectionToolbar from './components/notes/SelectionToolbar.svelte';
 import {notes} from './lib/notes.svelte';
 import ReadWorkspace from './components/read/ReadWorkspace.svelte';
 import ClassWorkspace from './components/class/ClassWorkspace.svelte';
 import DeepDiveWorkspace from './components/deepdive/DeepDiveWorkspace.svelte';
 import OverviewWorkspace from './components/overview/OverviewWorkspace.svelte';
 import PrepWorkspace from './components/prep/PrepWorkspace.svelte';
 import SettingsPage from './components/settings/SettingsPage.svelte';
 import ConceptsPage from './components/concepts/ConceptsPage.svelte';
 import ConceptEntry from './components/concepts/ConceptEntry.svelte';
 import ConceptDialogs from './components/concepts/ConceptDialogs.svelte';
 import HomePage from './components/home/HomePage.svelte';
 import CoursePage from './components/home/CoursePage.svelte';
 import {concepts} from './lib/concepts.svelte';
 import {store} from './lib/store.svelte';
 import {router} from './lib/router.svelte';

 const read=(key:string,fallback:boolean)=>{try{const v=localStorage.getItem(key);return v===null?fallback:v==='1';}catch{return fallback;}};
 const write=(key:string,value:boolean)=>{try{localStorage.setItem(key,value?'1':'0');}catch{/* private mode */}};

 const SIDEBAR_KEY='classroom.next.sidebarCollapsed';
 let askOpen=$state(read('classroom.next.askOpen',false));   // collapsed by default (IA decision Q4)
 // 我的笔记 opens in the same side area as Ask; one of the two at a time.
 let notesOpen=$state(read('classroom.next.notesOpen',false));
 $effect(()=>write('classroom.next.askOpen',askOpen));
 $effect(()=>write('classroom.next.notesOpen',notesOpen));

 // The course list. On a narrow window it collapses by itself so the workspace keeps its width. On a
 // middling window it also folds while 提问 or 我的笔记 is open, so work area and panel stay side by
 // side (a panel covering the page was a past complaint). Between the two the panel floats instead.
 // Only the user's own choice outside those rules is remembered; a choice made while a rule applies
 // lasts until the window size or the panel changes.
 type WindowSize='narrow'|'float'|'mid'|'wide';
 let windowSize=$state<WindowSize>('wide');
 let savedCollapsed=$state(read(SIDEBAR_KEY,false));
 let manualCollapsed=$state<boolean|null>(null);
 // Below 1024px the course list folds by itself, so the five workspace pills always fit (card 034).
 let compact=$state(false);
 onMount(()=>{
  const queries:[WindowSize,MediaQueryList][]=[['narrow',matchMedia('(max-width: 760px)')],['float',matchMedia('(max-width: 900px)')],['mid',matchMedia('(max-width: 1280px)')]];
  const fit=()=>{windowSize=queries.find(([,q])=>q.matches)?.[0]??'wide';};
  const small=matchMedia('(max-width: 1024px)'),fitSmall=()=>{compact=small.matches;};
  fit();fitSmall();for(const [,q] of queries)q.addEventListener('change',fit);small.addEventListener('change',fitSmall);
  return ()=>{for(const [,q] of queries)q.removeEventListener('change',fit);small.removeEventListener('change',fitSmall);};
 });
 const route=$derived(router.route);
 $effect(()=>{store.open(route.page==='course'?route.courseId:null);});
 $effect(()=>{notes.open(route.page==='course'?route.courseId:null);});
 store.start();
 // The reader underlines entries of the concept index: read the list once a week is open.
 $effect(()=>{if(route.page==='course')void concepts.load();});

 const showAsk=$derived(route.page==='course'&&askOpen&&!!store.current);
 const showNotes=$derived(route.page==='course'&&notesOpen&&!askOpen&&!!store.current);
 const panelOpen=$derived(showAsk||showNotes);
 const autoFold=$derived(windowSize==='narrow'||compact||windowSize==='mid'&&panelOpen);
 const sidebarCollapsed=$derived(manualCollapsed??(autoFold||savedCollapsed));
 $effect(()=>{void windowSize;void compact;void panelOpen;manualCollapsed=null;});
 function setCollapsed(value:boolean){
  if(autoFold){manualCollapsed=value;return;}
  manualCollapsed=null;savedCollapsed=value;write(SIDEBAR_KEY,value);
 }
 // Escape anywhere in the side panel closes it, unless something inside (a menu, a dialog, an
 // input method) has already used the key.
 function panelKey(event:KeyboardEvent){
  if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
  event.preventDefault();
  if(showAsk)askOpen=false;else notesOpen=false;
 }
</script>

<div class="frame" class:sidebar-collapsed={sidebarCollapsed} class:with-ask={showAsk||showNotes}>
 <div class="sidebar-slot"><Sidebar bind:collapsed={()=>sidebarCollapsed,setCollapsed}/></div>

 <div class="main">
  <TopBar bind:askOpen bind:notesOpen askAvailable={route.page==='course'&&!!store.current}/>
  {#if store.connectionError}
   <p class="banner" role="alert">{store.connectionError}</p>
  {/if}
  <main class="content" class:flush={route.page==='settings'||route.page==='course'&&(route.workspace==='read'||route.workspace==='class'||route.workspace==='deepdive'||route.workspace==='prep')}>
   {#if route.page==='settings'}
    <SettingsPage/>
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
     <OverviewWorkspace project={store.current}/>
    {:else}
     <DeepDiveWorkspace project={store.current} rest={route.rest}/>
    {/if}
   {:else if route.page==='courseIndex'}
    {#key route.courseId}<CoursePage courseId={route.courseId}/>{/key}
   {:else if store.loaded&&!store.connectionError}
    <HomePage/>
   {/if}
  </main>
 </div>

 {#if showAsk&&store.current}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="ask-slot" onkeydown={panelKey}><AskPanel project={store.current} onclose={()=>askOpen=false}/></div>
 {:else if showNotes&&store.current}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="ask-slot" onkeydown={panelKey}><NotesPanel project={store.current} onclose={()=>notesOpen=false}/></div>
 {/if}
 {#if route.page==='course'&&store.current&&store.current.id===route.courseId}
  <SelectionToolbar/>
  <NoteEditor project={store.current}/>
 {/if}
 <ConceptDialogs/>
</div>

<style>
 .frame{display:grid;grid-template-columns:var(--sidebar-width) minmax(0,1fr);height:100vh;}
 .frame.sidebar-collapsed{grid-template-columns:var(--sidebar-collapsed) minmax(0,1fr);}
 .frame.with-ask{grid-template-columns:var(--sidebar-width) minmax(0,1fr) var(--ask-width);}
 .frame.sidebar-collapsed.with-ask{grid-template-columns:var(--sidebar-collapsed) minmax(0,1fr) var(--ask-width);}
 .sidebar-slot,.ask-slot{min-height:0;}
 /* Too narrow for work area and side panel even with the course list folded: the panel floats over
    the work area below the top bar instead of squeezing it. */
 @media (max-width:900px){
  .frame.with-ask{grid-template-columns:var(--sidebar-width) minmax(0,1fr);}
  .frame.sidebar-collapsed.with-ask{grid-template-columns:var(--sidebar-collapsed) minmax(0,1fr);}
  .ask-slot{position:fixed;z-index:30;top:var(--topbar-height);right:0;bottom:0;width:min(var(--ask-width),calc(100vw - var(--space-4)));display:flex;flex-direction:column;box-shadow:var(--shadow-panel);}
  .ask-slot>:global(aside){flex:1;min-height:0;}
 }
 .main{display:flex;flex-direction:column;min-width:0;min-height:0;}
 /* Only the content scrolls; the top bar never moves. */
 .content{flex:1;overflow:auto;padding:var(--space-4) var(--space-5);}
 /* Workspaces with their own toolbar and scrolling fill the area edge to edge. */
 .content.flush{padding:0;overflow:hidden;}
 .banner{margin:0;padding:var(--space-2) var(--space-5);background:var(--status-failed-bg);color:var(--status-failed-fg);font-size:var(--text-sm);}
 .message{max-width:560px;margin:var(--space-6) auto;}
 .message h1{font-size:var(--text-xl);margin-bottom:var(--space-2);}
 .message p{color:var(--fg-muted);}
 .loading{color:var(--fg-muted);}
</style>
