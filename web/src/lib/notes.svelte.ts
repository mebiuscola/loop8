// 我的笔记 of the open week: the list, and the note being written or edited (one at a time).
import {api,ApiError,type Note,type NoteAnchor,type NoteColor} from './api';
import {CONTEXT} from './notes';

/** What the note editor shows: a new note at an anchor, or an existing note. */
export type Editing={anchor:NoteAnchor;note?:Note};

class NotesStore{
 projectId=$state<string|null>(null);
 list=$state<Note[]>([]);
 loaded=$state(false);
 error=$state('');
 editing=$state<Editing|null>(null);
 private loading=0;

 /** Loads the notes of a week (or clears them when no week is open). */
 open(projectId:string|null){
  if(projectId===this.projectId)return;
  this.projectId=projectId;this.list=[];this.loaded=false;this.error='';this.editing=null;
  if(projectId)void this.reload();
 }
 async reload(){
  const id=this.projectId,run=++this.loading;if(!id)return;
  try{const list=await api.notes(id);if(run===this.loading&&id===this.projectId){this.list=list;this.loaded=true;this.error='';}}
  catch(e){if(id===this.projectId)this.error=e instanceof ApiError?e.message:String(e);}
 }
 async create(anchor:NoteAnchor,text='',color:NoteColor='yellow'){
  const id=this.projectId;if(!id)return null;
  const note=await api.createNote(id,anchor,text,color);
  if(id===this.projectId)this.list=[...this.list,note];
  return note;
 }
 async edit(noteId:string,change:{text?:string;color?:NoteColor}){
  const id=this.projectId;if(!id)return;
  const note=await api.editNote(id,noteId,change);
  if(id===this.projectId)this.list=this.list.map(n=>n.id===noteId?note:n);
 }
 async remove(noteId:string){
  const id=this.projectId;if(!id)return;
  await api.deleteNote(id,noteId);
  if(id===this.projectId)this.list=this.list.filter(n=>n.id!==noteId);
 }
 /** Notes of one material, or of one class. */
 forSource(sourceId:string){return this.list.filter(n=>'sourceId' in n.anchor&&n.anchor.sourceId===sourceId&&n.anchor.type!=='source');}
 forSession(sessionId:string){return this.list.filter(n=>n.anchor.type==='session'&&n.anchor.sessionId===sessionId);}
}
export const notes=new NotesStore();

/** Reads the anchor a paragraph offers (data-note-anchor) — the place without the marked words. */
export function anchorOf(el:Element|null):NoteAnchor|null{
 const host=el?.closest?.('[data-note-anchor]') as HTMLElement|null;
 if(!host)return null;
 try{return JSON.parse(host.dataset.noteAnchor||'');}catch{return null;}
}

/** The current selection as marked words inside one paragraph, or null. */
export function selectionMark(){
 const s=getSelection();
 if(!s||s.isCollapsed||!s.rangeCount)return null;
 const range=s.getRangeAt(0);
 const start=range.startContainer.nodeType===1?range.startContainer as Element:range.startContainer.parentElement;
 const end=range.endContainer.nodeType===1?range.endContainer as Element:range.endContainer.parentElement;
 const host=start?.closest('[data-note-anchor]');
 if(!host||host!==end?.closest('[data-note-anchor]'))return null;
 const before=document.createRange();before.selectNodeContents(host);before.setEnd(range.startContainer,range.startOffset);
 const text=host.textContent||'',from=before.toString().length,quote=range.toString(),to=from+quote.length;
 const trimmed=quote.trim();if(!trimmed)return null;
 const lead=quote.length-quote.trimStart().length,a=from+lead,b=a+trimmed.length;
 if(text.slice(a,b)!==trimmed||to>text.length)return null;
 const base=anchorOf(host);if(!base)return null;
 return {
  anchor:{...base,quote:trimmed,prefix:text.slice(Math.max(0,a-CONTEXT),a),suffix:text.slice(b,b+CONTEXT)} as NoteAnchor,
  rect:range.getBoundingClientRect(),
 };
}
