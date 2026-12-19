// Keeps a dropdown (`.menu-list`, placed absolutely under its ⋯ button) inside what can be seen:
// it opens upward when there is not enough room below, and scrolls inside itself when neither side
// has room (design review round 2, P0-A). "Room" is the window clipped by every scrolling ancestor.
export function flipMenu(node:HTMLElement){
 const place=()=>{
  node.classList.remove('up');node.style.maxHeight='';node.style.overflowY='';
  const anchor=node.parentElement;if(!anchor)return;
  const r=anchor.getBoundingClientRect();
  let top=0,bottom=innerHeight;
  for(let p=anchor.parentElement;p&&p!==document.body;p=p.parentElement){
   const s=getComputedStyle(p);
   if(/(auto|scroll|hidden|clip)/.test(s.overflowY)){const b=p.getBoundingClientRect();top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom);}
  }
  const margin=8,gap=4,h=node.scrollHeight;
  const below=bottom-r.bottom-gap-margin,above=r.top-top-gap-margin;
  const up=h>below&&above>below;
  if(up)node.classList.add('up');
  const room=Math.max(120,up?above:below);
  if(h>room){node.style.maxHeight=Math.round(room)+'px';node.style.overflowY='auto';}
 };
 place();
 return {destroy(){}};
}
