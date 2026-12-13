<script lang="ts">
 import {onMount} from 'svelte';
 import Icon from '../../src/components/Icon.svelte';
 let {paper,close,onpage}:{paper:HTMLElement;close:()=>void;onpage:(n:number)=>void}=$props();
 let field:HTMLInputElement;
 let query=$state(''),index=$state(0),version=$state(0);
 type Match={block:HTMLElement;offset:number;length:number};
 // 先在整段纯文本上查找，只给当前结果建 Range，跨划线、概念链接也能匹配。
 function find(value:string){
  const term=value.trim(),results:Match[]=[];
  if(!term)return results;
  const pattern=new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+'),'giu');
  for(const block of paper.querySelectorAll<HTMLElement>('.para p.en,.para p.zh,p.notes')){
   if(block.classList.contains('zh')&&paper.classList.contains('hideTranslation'))continue;
   for(const match of (block.textContent||'').matchAll(pattern)){
    results.push({block,offset:match.index!,length:match[0].length});
   }
  }
  return results;
 }
 const hits=$derived.by(()=>{void version;return find(query);});
 const pos=$derived(hits.length?Math.min(index,hits.length-1):0);
 function move(step:number){
  if(hits.length)index=(pos+step+hits.length)%hits.length;
 }
 function mark(hit:Match){
  const {block,offset,length}=hit;
  const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
  const range=new Range();
  let n=0;
  for(let node=walker.nextNode() as Text|null;node;node=walker.nextNode() as Text|null){
   const end=n+node.length;
   if(n<=offset&&offset<end)range.setStart(node,offset-n);
   if(end>=offset+length){
    range.setEnd(node,offset+length-n);
    const scroller=block.closest<HTMLElement>('.scroller');
    if(scroller){
     // 不把上一页留在可见区顶端，否则阅读进度和提问会指向上一页。
     const section=block.closest<HTMLElement>('section[data-page]');
     const head=scroller.querySelector<HTMLElement>('.colhead')?.offsetHeight||0;
     const start=section?section.getBoundingClientRect().top-head:-Infinity;
     const target=range.getBoundingClientRect().top-Math.max(head+12,scroller.clientHeight*.32);
     scroller.scrollTop+=Math.max(start,target)-scroller.getBoundingClientRect().top;
     if(section?.dataset.page)onpage(Number(section.dataset.page));
    }
    if(typeof Highlight!=='undefined')CSS.highlights.set('yuki-found',new Highlight(range));
    else block.classList.add('located');
    break;
   }
   n=end;
  }
  return ()=>{CSS.highlights?.delete('yuki-found');block.classList.remove('located');};
 }
 $effect(()=>{
  const hit=hits[pos];
  if(hit)return mark(hit);
 });
 onMount(()=>{
  field.focus();
  // PDF 画布和批注刷新不应重置查找位置。
  const observer=new MutationObserver(changes=>{
   for(const change of changes){
    if(change.type==='attributes'){
     if(change.target===paper&&paper.classList.contains('hideTranslation')!==change.oldValue?.split(' ').includes('hideTranslation')){version++;return;}
     continue;
    }
    const target=change.target instanceof Element?change.target:change.target.parentElement;
    if(target?.closest('.pdfpage,.note-card'))continue;
    version++;return;
   }
  });
  observer.observe(paper,{childList:true,subtree:true,characterData:true,attributeOldValue:true,attributeFilter:['class']});
  return ()=>observer.disconnect();
 });
 function key(e:KeyboardEvent){
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
  if(e.key==='Enter'&&e.target===field){e.preventDefault();move(e.shiftKey?-1:1);}
 }
</script>
<div class="searchbar" role="search" aria-label="材料查找">
 <div class="query">
  <Icon name="search" size={16}/>
  <input aria-label="查找材料文字" placeholder="查找当前显示的文字" autocomplete="off" onkeydown={key} bind:this={field} bind:value={query} oninput={()=>index=0}/>
  <output aria-label="匹配位置">{query.trim()?hits.length?(pos+1)+' / '+hits.length:'无匹配':''}</output>
 </div>
 <button aria-label="上一个匹配" title="上一个匹配（Shift + Enter）" disabled={!hits.length} onclick={()=>move(-1)}><Icon name="chevron-left" size={16}/></button>
 <button aria-label="下一个匹配" title="下一个匹配（Enter）" disabled={!hits.length} onclick={()=>move(1)}><Icon name="chevron-right" size={16}/></button>
 <button aria-label="关闭材料查找" title="关闭（Esc）" onclick={close}><Icon name="close" size={16}/></button>
</div>
<style>
 .searchbar,.query,button{display:flex;align-items:center;gap:4px}
 .searchbar{justify-content:flex-end;padding:4px var(--gutter) 9px;color:var(--fg-muted);background:var(--bg-app)}
 .query{width:min(380px,100%);min-width:0;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg-raised)}
 .query:focus-within{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-soft)}
 input{flex:1;min-width:0;padding:4px;height:34px;font-size:14px}
 input,input:focus{border:none;outline:none;box-shadow:none}
 output{font-size:12px;white-space:nowrap;font-variant-numeric:tabular-nums}
 button{border:0;color:inherit;background:transparent;border-radius:6px;padding:8px}
 button:enabled:hover{color:var(--accent);background:var(--accent-soft)}
 :global(.paper .located){outline:2px solid var(--accent)}
 :global(::highlight(yuki-found)){color:#fff;background-color:#55458c}
</style>
