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
 /** Another place the user picked while the open note has unsaved words: the editor asks first. */
 pending=$state<Editing|null>(null);
 /** Set by the editor: the open note has words or a colour that are not saved yet. */
 dirty=$state(false);
 /** Counts requests the open window should answer by unfolding and taking focus. */
 reveal=$state(0);
 private loading=0;

 /** Opens the editor at a place. An empty or unchanged note switches at once; unsaved words ask first. */
 request(e:Editing){
  if(this.editing&&editingKey(this.editing)===editingKey(e)){this.pending=null;this.reveal++;return;}
  if(this.editing&&this.dirty){this.pending=e;this.reveal++;return;}
  this.pending=null;this.dirty=false;this.editing=e;
 }
 /** Closes the editor (any draft stays in this browser). */
 close(){this.editing=null;this.pending=null;this.dirty=false;}
 /** Goes on to the place the user picked, after the unsaved note was saved or dropped. */
 proceed(){const next=this.pending;this.pending=null;this.dirty=false;this.editing=next;}

 /** Loads the notes of a week (or clears them when no week is open). */
 open(projectId:string|null){
  if(projectId===this.projectId)return;
  this.projectId=projectId;this.list=[];this.loaded=false;this.error='';this.editing=null;this.pending=null;this.dirty=false;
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

/** Which note an editor shows: an existing note by id, a new one by its place. */
export function editingKey(e:Editing){return e.note?'note:'+e.note.id:'new:'+JSON.stringify(e.anchor);}

// Unsaved words are kept in this browser only (never sent anywhere) until saved, dropped or deleted.
const DRAFTS='classroom.next.noteDrafts',MAX_DRAFTS=50;
/** `base` is the saved note's `updated` when the draft began: a draft older than the note is ignored. */
export type Draft={text:string;color:NoteColor;at:number;base?:string};
function readDrafts():Record<string,Draft>{try{const v=JSON.parse(localStorage.getItem(DRAFTS)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}}
function writeDrafts(all:Record<string,Draft>){
 const keep=Object.entries(all).sort((a,b)=>b[1].at-a[1].at).slice(0,MAX_DRAFTS);
 try{keep.length?localStorage.setItem(DRAFTS,JSON.stringify(Object.fromEntries(keep))):localStorage.removeItem(DRAFTS);}catch{}
}
export const drafts={
 get(projectId:string,e:Editing):Draft|null{
  const d=readDrafts()[projectId+'|'+editingKey(e)];
  if(!d||typeof d.text!=='string')return null;
  if(e.note&&d.base!==e.note.updated){drafts.clear(projectId,e);return null;}
  return d;
 },
 set(projectId:string,e:Editing,text:string,color:NoteColor){const all=readDrafts();all[projectId+'|'+editingKey(e)]={text,color,at:Date.now(),base:e.note?.updated};writeDrafts(all);},
 clear(projectId:string,e:Editing){const all=readDrafts(),k=projectId+'|'+editingKey(e);if(k in all){delete all[k];writeDrafts(all);}},
};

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
