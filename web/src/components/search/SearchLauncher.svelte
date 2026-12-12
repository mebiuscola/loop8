<script lang="ts">
 // The entry to the global search (card 026): one small button in the top bar and Ctrl+K / ⌘K.
 // Kept on its own so the coming redesign can move it without touching the search itself.
 import {untrack} from 'svelte';
 import Icon from '../Icon.svelte';
 import SearchDialog from './SearchDialog.svelte';
 import {search} from '../../lib/search.svelte';
 import {store} from '../../lib/store.svelte';
 import {router} from '../../lib/router.svelte';
 import {citations} from '../../lib/citations.svelte';
 import {notes} from '../../lib/notes.svelte';

 const mac=typeof navigator!=='undefined'&&/Mac|iPhone|iPad/.test(navigator.platform);
 function key(e:KeyboardEvent){
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='k'){e.preventDefault();search.toggle();}
 }

 // A result in another week or workspace: once that page is shown, mark the paragraph or open the note.
 const EXPIRE_MS=20_000;
 let since=0;
 $effect(()=>{const p=search.pending;if(p)untrack(()=>since=Date.now());});
 $effect(()=>{
  const p=search.pending;if(!p)return;
  const route=router.route,current=store.current;
  if(Date.now()-since>EXPIRE_MS){untrack(()=>search.pending=null);return;}
  if(route.page!=='course'||route.courseId!==p.projectId||current?.id!==p.projectId)return;
  if(p.focus){
   if(route.workspace!=='read'||!route.rest.startsWith('ref/'))return;
   const f=p.focus;
   untrack(()=>{search.pending=null;citations.showFound(f.sourceId,f.key,f.excerpt,f.side);});
   return;
  }
  if(p.editNote){
   if(notes.projectId!==p.projectId||!notes.loaded)return;
   const note=notes.list.find(n=>n.id===p.editNote);
   untrack(()=>{search.pending=null;if(note)notes.request({anchor:note.anchor,note});});
  }
 });
</script>

<svelte:window onkeydown={key}/>

<button class="btn btn-quiet" onclick={()=>search.show()} title={'搜索全部课程（'+(mac?'⌘K':'Ctrl+K')+'）'} aria-haspopup="dialog" aria-expanded={search.open}>
 <Icon name="search" size={16}/><span class="label">搜索</span>
</button>
{#if search.open}<SearchDialog/>{/if}

<style>
 @container topbar (max-width:1000px){.label{display:none;}}
</style>
