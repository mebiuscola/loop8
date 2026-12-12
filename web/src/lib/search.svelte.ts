// Global search (card 026): the query, its results, and opening a result at its place.
// Opening a result in another week first lets that week load; the reading paragraph to mark and a
// note to open for editing are applied once it is shown (see SearchLauncher.svelte).
import {api,ApiError,type SearchHit,type SearchGroupId,type SearchResult,type NoteAnchor} from './api';
import {router,courseHref} from './router.svelte';

export const GROUP_LABEL:Record<SearchGroupId,string>={reading:'参考文献',transcript:'讲稿',notes:'我的笔记'};
const CJK=/[぀-ヿ㐀-鿿豈-﫿가-힯]/;
/** Worth searching: one Chinese/Japanese/Korean character, or two other characters. */
export const searchable=(q:string)=>{const t=q.trim();return CJK.test(t)?t.length>=1:t.length>=2;};

/** What to do once the week of a result is shown. */
export type Pending={projectId:string;focus?:{sourceId:string;key:string;excerpt:string|null;side:'original'|'translation'};editNote?:string};

const enc=encodeURIComponent;
const readHref=(projectId:string,kind:'ref'|'ppt',sourceId:string,pageIndex:number|null)=>courseHref(projectId,'read',kind+'/'+enc(sourceId)+'/p/'+((pageIndex??0)+1));

/** Where a result opens, and what is applied when it is shown. */
export function target(hit:SearchHit):{href:string;pending?:Pending}{
 const id=hit.projectId;
 if('key' in hit)return {href:readHref(id,'ref',hit.sourceId,hit.pageIndex),pending:{projectId:id,focus:{sourceId:hit.sourceId,key:hit.key,excerpt:hit.matched,side:hit.field==='translation'?'translation':'original'}}};
 if('sessionId' in hit)return {href:courseHref(id,'class',enc(hit.sessionId)+'/t/'+hit.atMs)};
 const a:NoteAnchor=hit.anchor;
 if(hit.gone||a.type==='week'||a.type==='source'&&hit.sourceRole!=='ppt'&&hit.sourceRole!=='reading')return {href:courseHref(id,'overview'),pending:{projectId:id,editNote:hit.noteId}};
 if(a.type==='reading'){
  const side=a.side==='translation'?'translation':'original';
  return {href:readHref(id,'ref',a.sourceId,a.pageIndex),pending:{projectId:id,focus:{sourceId:a.sourceId,key:a.key,excerpt:a.quote||null,side}}};
 }
 if(a.type==='ppt')return {href:readHref(id,'ppt',a.sourceId,a.pageIndex)};
 if(a.type==='session')return {href:courseHref(id,'class',enc(a.sessionId)+'/t/'+a.atMs)};
 // A note on a whole material: its first page (courseware or reference).
 return {href:readHref(id,hit.sourceRole==='ppt'?'ppt':'ref',(a as {sourceId:string}).sourceId,0)};
}

class Search{
 open=$state(false);
 query=$state('');
 result=$state<SearchResult|null>(null);
 loading=$state(false);
 error=$state('');
 /** Groups shown in full (asked again with a larger limit). */
 full=$state<Partial<Record<SearchGroupId,SearchResult['groups'][number]>>>({});
 pending=$state<Pending|null>(null);
 private run=0;
 private timer:ReturnType<typeof setTimeout>|undefined;

 show(){this.open=true;}
 close(){this.open=false;}
 toggle(){this.open=!this.open;}
 /** Searches after a short pause in typing. */
 type(q:string){
  this.query=q;clearTimeout(this.timer);
  if(!searchable(q)){this.run++;this.result=null;this.error='';this.loading=false;this.full={};return;}
  this.loading=true;
  this.timer=setTimeout(()=>void this.search(),220);
 }
 async search(){
  clearTimeout(this.timer);
  const q=this.query,run=++this.run;
  if(!searchable(q))return;
  this.loading=true;this.error='';
  try{const r=await api.search(q);if(run===this.run){this.result=r;this.full={};}}
  catch(e){if(run===this.run){this.error=e instanceof ApiError?e.message:String(e);this.result=null;}}
  finally{if(run===this.run)this.loading=false;}
 }
 async showAll(group:SearchGroupId){
  const q=this.query,run=this.run;
  try{const r=await api.search(q,{group,limit:500});if(run===this.run&&r.groups[0])this.full={...this.full,[group]:r.groups[0]};}
  catch(e){if(run===this.run)this.error=e instanceof ApiError?e.message:String(e);}
 }
 /** Opens a result: closes the search box and goes to the place. */
 go(hit:SearchHit){
  const t=target(hit);
  this.pending=t.pending||null;this.open=false;
  router.go(t.href);
 }
}
export const search=new Search();
