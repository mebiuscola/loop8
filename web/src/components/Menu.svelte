<script lang="ts">
 // The one floating menu used everywhere (card 028): items are buttons with role="menuitem".
 // Escape or a click outside closes it; opening another menu or a dialog closes it too.
 import {onMount,type Snippet} from 'svelte';
 import {layers} from '../lib/layers.svelte';
 let {label,onclose,align='end',children}:{label:string;onclose:()=>void;align?:'start'|'end';children:Snippet}=$props();
 let el=$state<HTMLElement>();
 let trigger:HTMLElement|null=null;
 // Placed against the window (fixed), so a scrolling list around it never clips it; it opens upward
 // when there is no room below.
 let pos=$state('');
 onMount(()=>{
  const done=layers.openMenu(onclose);
  trigger=el?.parentElement?.querySelector<HTMLElement>('[aria-haspopup="menu"]')??null;
  const r=(trigger??el?.parentElement)?.getBoundingClientRect();
  if(r&&el){
   const h=el.offsetHeight,w=el.offsetWidth,gap=4;
   const top=r.bottom+gap+h>innerHeight&&r.top-gap-h>0?r.top-gap-h:r.bottom+gap;
   const left=align==='end'?Math.max(gap,r.right-w):Math.min(r.left,innerWidth-w-gap);
   pos=`top:${Math.round(top)}px;left:${Math.round(left)}px`;
  }
  // Wait a tick so the click that opened the menu does not close it.
  const t=setTimeout(()=>addEventListener('mousedown',outside));
  const scrolled=(event:Event)=>{if(!el?.contains(event.target as Node))onclose();};
  addEventListener('scroll',scrolled,true);
  el?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({preventScroll:true});
  return ()=>{done();clearTimeout(t);removeEventListener('mousedown',outside);removeEventListener('scroll',scrolled,true);};
 });
 function outside(event:MouseEvent){const t=event.target as Node;if(!el?.contains(t)&&!trigger?.contains(t))onclose();}
 function dismiss(){onclose();trigger?.focus({preventScroll:true});}
 function key(event:KeyboardEvent){
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismiss();return;}
  if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
  const items=[...(el?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')||[])];if(!items.length)return;
  const i=items.indexOf(document.activeElement as HTMLElement);event.preventDefault();
  items[(i+(event.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
 }
</script>

<svelte:window onkeydown={e=>{if(e.key==='Escape'&&!e.defaultPrevented)dismiss();}} onresize={onclose}/>
<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="menu {align}" role="menu" aria-label={label} tabindex="-1" bind:this={el} style={pos} onkeydown={key}>
 {@render children()}
</div>

<style>
 .menu{position:fixed;z-index:40;min-width:180px;display:flex;flex-direction:column;padding:var(--space-1);border:1px solid var(--line-strong);border-radius:var(--radius-md);background:var(--bg-raised);box-shadow:var(--shadow-panel);}
 .menu :global([role="menuitem"]){display:flex;align-items:center;gap:var(--space-2);width:100%;padding:7px var(--space-3);border:0;border-radius:var(--radius-sm);background:transparent;color:var(--fg);font-size:var(--text-sm);text-align:left;white-space:nowrap;}
 .menu :global([role="menuitem"]:disabled){color:var(--fg-subtle);}
 .menu :global([role="menuitem"]:not(:disabled):hover),.menu :global([role="menuitem"]:focus-visible){background:var(--bg-hover);outline:none;}
 .menu :global([role="menuitem"].danger){color:var(--status-failed-fg);}
 .menu :global(hr){width:100%;margin:var(--space-1) 0;border:0;border-top:1px solid var(--line);}
</style>
