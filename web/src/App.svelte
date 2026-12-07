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
 import {concepts} from './lib/concepts.svelte';
 import {store} from './lib/store.svelte';
 import {router,courseHref} from './lib/router.svelte';

 const read=(key:string,fallback:boolean)=>{try{const v=localStorage.getItem(key);return v===null?fallback:v==='1';}catch{return fallback;}};
 const write=(key:string,value:boolean)=>{try{localStorage.setItem(key,value?'1':'0');}catch{/* private mode */}};

 const SIDEBAR_KEY='classroom.next.sidebarCollapsed';
 let sidebarCollapsed=$state(read(SIDEBAR_KEY,false));
 let askOpen=$state(read('classroom.next.askOpen',false));   // collapsed by default (IA decision Q4)
 // On a narrow window the course list collapses by itself so the workspace keeps its width; it can
 // still be opened with its own button. Only the user's own choice on a wide window is remembered,
 // and it comes back when the window is wide again.
 let narrowWindow=false;
 $effect(()=>{const collapsed=sidebarCollapsed;if(!narrowWindow)write(SIDEBAR_KEY,collapsed);});
 // 我的笔记 opens in the same side area as Ask; one of the two at a time.
 let notesOpen=$state(read('classroom.next.notesOpen',false));
 $effect(()=>write('classroom.next.askOpen',askOpen));
 $effect(()=>write('classroom.next.notesOpen',notesOpen));
 onMount(()=>{
  const narrow=matchMedia('(max-width: 760px)');
  const fit=()=>{narrowWindow=narrow.matches;sidebarCollapsed=narrow.matches||read(SIDEBAR_KEY,false);};
  fit();narrow.addEventListener('change',fit);
  return ()=>narrow.removeEventListener('change',fit);
 });

 const route=$derived(router.route);
 $effect(()=>{store.open(route.page==='course'?route.courseId:null);});
 $effect(()=>{notes.open(route.page==='course'?route.courseId:null);});
 store.start();
 // The reader underlines entries of the concept index: read the list once a week is open.
 $effect(()=>{if(route.page==='course')void concepts.load();});

 // Opening the app without a location returns to the last course.
 $effect(()=>{
  if(route.page!=='home'||!store.loaded)return;
  const last=router.lastCourse();
  if(last&&store.projects.some(p=>p.id===last))router.go(courseHref(last));
 });

 const showAsk=$derived(route.page==='course'&&askOpen&&!!store.current);
 const showNotes=$derived(route.page==='course'&&notesOpen&&!askOpen&&!!store.current);
</script>

<div class="frame" class:sidebar-collapsed={sidebarCollapsed} class:with-ask={showAsk||showNotes}>
 <div class="sidebar-slot"><Sidebar bind:collapsed={sidebarCollapsed}/></div>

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
     <section class="message"><h1>无法打开课程</h1><p>{store.currentError}</p></section>
    {:else if !store.current||store.current.id!==route.courseId}
     <p class="loading">正在打开课程…</p>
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
   {:else if store.loaded&&!store.connectionError}
    <section class="message">
     <h1>{store.projects.length?'选择一门课程':'开始整理第一周课程'}</h1>
     <p>{store.projects.length?'从左侧课程列表打开一周的课程。':'在左侧点"新建一周"，然后添加课程介绍、课件和参考文献。'}</p>
    </section>
   {/if}
  </main>
 </div>

 {#if showAsk&&store.current}
  <div class="ask-slot"><AskPanel project={store.current} onclose={()=>askOpen=false}/></div>
 {:else if showNotes&&store.current}
  <div class="ask-slot"><NotesPanel project={store.current} onclose={()=>notesOpen=false}/></div>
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
