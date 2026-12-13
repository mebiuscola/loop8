<script lang="ts">
 // The one floating menu used everywhere (card 028): items are buttons with role="menuitem".
 // Escape or a click outside closes it; opening another menu or a dialog closes it too.
 import {onMount,type Snippet} from 'svelte';
 import {layers} from '../lib/layers.svelte';
 let {label,onclose,align='end',children}:{label:string;onclose:()=>void;align?:'start'|'end';children:Snippet}=$props();
 let el=$state<HTMLElement>(),host=$state<HTMLElement>();
 let trigger:HTMLElement|null=null;
 // Placed against the window (fixed), so a scrolling list around it never clips it; it opens upward
 // when there is no room below.
 let pos=$state('');
 // The menu moves to <body> while open: a workspace with container queries (layout containment) would
 // otherwise become the reference box for position:fixed and the menu would land off screen
 // (design review round 2, P0-A). The host stays where Svelte put it, so removal is unaffected.
 onMount(()=>{
  const done=layers.openMenu(onclose);
  const anchor=host?.parentElement;
  trigger=anchor?.querySelector<HTMLElement>('[aria-haspopup="menu"]')??null;
  if(el)document.body.appendChild(el);
  const r=(trigger??anchor)?.getBoundingClientRect();
  if(r&&el){
   const h=el.offsetHeight,w=el.offsetWidth,gap=4,margin=8;
   // Below when it fits; otherwise on the side with more room, never past the window (it scrolls instead).
   const below=innerHeight-r.bottom-gap-margin,above=r.top-gap-margin;
   const down=h<=below||below>=above,room=Math.max(120,down?below:above),height=Math.min(h,room);
   const top=down?r.bottom+gap:r.top-gap-height;
   const left=align==='end'?Math.max(gap,r.right-w):Math.min(r.left,innerWidth-w-gap);
   pos=`top:${Math.round(top)}px;left:${Math.round(left)}px`+(h>room?`;max-height:${Math.round(room)}px;overflow-y:auto`:'');
  }
  // Wait a tick so the click that opened the menu does not close it.
  const t=setTimeout(()=>addEventListener('mousedown',outside));
  const scrolled=(event:Event)=>{if(!el?.contains(event.target as Node))onclose();};
  addEventListener('scroll',scrolled,true);
  el?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus({preventScroll:true});
  return ()=>{el?.remove();done();clearTimeout(t);removeEventListener('mousedown',outside);removeEventListener('scroll',scrolled,true);};
 });
 function outside(event:MouseEvent){const t=event.target as Node;if(!el?.contains(t)&&!trigger?.contains(t))onclose();}
 function dismiss(){onclose();trigger?.focus({preventScroll:true});}
 function key(event:KeyboardEvent){
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismiss();return;}
  if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
  const items=[...(el?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')||[])];if(!items.length)return;
  const i=items.indexOf(document.activeElement as HTMLElement);event.preventDefault();
  items[(i+(event.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
 }
</script>

<svelte:window onkeydown={e=>{if(e.key==='Escape'&&!e.defaultPrevented)dismiss();}} onresize={onclose}/>
<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="menu-host" bind:this={host}><div class="menu {align}" role="menu" aria-label={label} tabindex="-1" bind:this={el} style={pos} onkeydown={key}>
 {@render children()}
</div></div>

<style>
 .menu-host{display:contents;}
 .menu{position:fixed;z-index:40;min-width:200px;display:flex;flex-direction:column;padding:6px;border:1px solid var(--line);border-radius:var(--radius-control);background:var(--bg-raised);box-shadow:var(--shadow-panel);}
 .menu :global([role^="menuitem"]){display:flex;align-items:center;gap:var(--space-2);width:100%;height:34px;padding:0 10px;border:0;border-radius:6px;background:transparent;color:var(--fg);font-size:var(--text-sm);font-weight:var(--weight-medium);text-decoration:none;text-align:left;white-space:nowrap;}
 .menu :global([role^="menuitem"]:disabled){color:var(--fg-subtle);}
 .menu :global([role^="menuitem"]:not(:disabled):hover),.menu :global([role^="menuitem"]:focus-visible){background:var(--bg-hover);outline:none;}
 .menu :global([role^="menuitem"].danger){color:var(--status-failed-fg);}
 .menu :global(hr){width:100%;margin:6px 0;border:0;border-top:1px solid var(--line);}
 .menu :global(.menu-label){padding:6px 10px 2px;font-size:var(--text-xs);font-weight:var(--weight-bold);color:var(--fg-subtle);}
</style>
