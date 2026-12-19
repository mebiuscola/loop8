<script lang="ts">
 import {onMount} from 'svelte';
 import SettingsEditor from '../../src/components/settings/SettingsPage.svelte';

 // Keep the editor mounted while moving around the page so unsaved drafts survive.
 let root:HTMLDivElement;
 let destinations=$state.raw<HTMLElement[]>([]);
 onMount(()=>{
  const body=root.querySelector<HTMLElement>('.settings .body');
  if(!body)return;
  const update=()=>{
   body.scrollTop=0;
   const nav=root.querySelector<HTMLElement>('.settings .nav');
   const selected=nav?.querySelector<HTMLElement>('[aria-current=page]');
   if(nav&&selected){
    const a=nav.getBoundingClientRect(),b=selected.getBoundingClientRect();
    if(b.left<a.left||b.right>a.right)nav.scrollLeft+=b.left-a.left-(a.width-b.width)/2;
   }
   root.querySelector<HTMLElement>('.y-contents')?.scrollTo(0,0);
   destinations=Array.from(body.querySelectorAll<HTMLElement>('.cards > .card > header h2, :scope > h3'));
  };
  update();
  const observer=new MutationObserver(update);
  // Only top-level insertions (loading or changing category), never edits inside a card.
  observer.observe(body,{childList:true});
  return ()=>observer.disconnect();
 });
 function jump(heading:HTMLElement){
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'start'});
 }
</script>

<div class="y-settings" bind:this={root}>
 <SettingsEditor/>
 {#if destinations.length>1}
  <nav class="y-contents" aria-label="本页定位">
   {#each destinations as heading (heading)}
    <button type="button" onclick={()=>jump(heading)}>{heading.textContent?.replace(/ (账号|订阅)$/,'')}</button>
   {/each}
  </nav>
 {/if}
</div>
