// "我的笔记": the user's own highlights and notes, one file per week (docs/tasks/015-my-notes.md).
// Notes are the user's words, never model output: models may read them (Ask, Deep Dive) as a
// separate, labelled field, but nothing here is ever written by a model.
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {json,save} from './core.mjs';

export const NOTES_SCHEMA=1;
export const NOTE_COLORS=['yellow','green','blue','pink'];
const TYPES=['ppt','reading','session','source','week'];
const MAX_TEXT=5000,MAX_QUOTE=2000,MAX_CONTEXT=60,MAX_NOTES=5000;

export const notesFile=dir=>path.join(dir,'Notes','notes.json');

async function readAll(dir){
 const data=await json(notesFile(dir),null);
 if(!data)return [];
 if(!Array.isArray(data.notes))throw Error('笔记文件格式无效。');
 return data.notes;
}
const usable=n=>n&&typeof n==='object'&&typeof n.id==='string'&&n.anchor&&typeof n.anchor==='object';
/** All notes of a week; a week without notes (every week before this feature) has none. */
export async function readNotes(dir){return (await readAll(dir)).filter(usable);}
/**
 * Notes for counting and for model inputs: a damaged notes file must never block deleting,
 * asking or a Deep Dive, so it counts as no notes there (the notes panel still reports it).
 */
export async function notesOrNone(dir){try{return await readNotes(dir);}catch{return [];}}

// One write at a time per week: read the latest file, change it, write it back.
const queues=new Map();
export function updateNotes(dir,change){
 const file=notesFile(dir),before=queues.get(file)||Promise.resolve();
 const next=before.catch(()=>{}).then(async()=>{
  const notes=await readAll(dir),result=await change(notes);
  await save(file,{schema:NOTES_SCHEMA,notes});
  return result;
 });
 const tail=next.catch(()=>{});queues.set(file,tail);
 tail.then(()=>{if(queues.get(file)===tail)queues.delete(file);});
 return next;
}

const text=(v,max,name)=>{if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||v.length>max)throw Error(name+'应为不超过 '+max+' 个字符的文字。');return v;};
const index=(v,name,{nullable=false}={})=>{if(nullable&&(v===null||v===undefined))return null;if(!Number.isSafeInteger(v)||v<0)throw Error('无效的'+name+'。');return v;};
const side=v=>{if(v===undefined||v===null||v==='')return undefined;if(!['original','translation'].includes(v))throw Error('无效的原文 / 译文位置。');return v;};

/** Checks where a note points and keeps only the known fields. */
export function cleanAnchor(p,a){
 if(!a||typeof a!=='object'||!TYPES.includes(a.type))throw Error('无效的笔记位置。');
 const quote={quote:text(a.quote,MAX_QUOTE,'划线文字'),prefix:text(a.prefix,MAX_CONTEXT,'前文'),suffix:text(a.suffix,MAX_CONTEXT,'后文')};
 if(!quote.quote){delete quote.quote;delete quote.prefix;delete quote.suffix;}
 const file=()=>{const f=p.files.find(f=>f.id===a.sourceId);if(!f)throw Error('笔记所在的材料不存在。');return f;};
 if(a.type==='week')return {type:'week'};
 if(a.type==='source'){file();return {type:'source',sourceId:a.sourceId};}
 if(a.type==='ppt'){const f=file();if(f.role!=='ppt')throw Error('这份材料不是课件。');return {type:'ppt',sourceId:f.id,...(typeof a.sourceHash==='string'&&a.sourceHash.length<=128?{sourceHash:a.sourceHash}:{}),pageIndex:index(a.pageIndex,'页号'),paragraph:index(a.paragraph,'段落'),side:side(a.side)??'original',...quote};}
 if(a.type==='reading'){const f=file();if(f.role!=='reading')throw Error('这份材料不是参考文献。');const key=text(a.key,200,'段落标识');if(!key)throw Error('无效的段落。');return {type:'reading',sourceId:f.id,...(typeof a.sourceHash==='string'&&a.sourceHash.length<=128?{sourceHash:a.sourceHash}:{}),key,pageIndex:index(a.pageIndex,'页号',{nullable:true}),side:side(a.side)??'original',...quote};}
 const s=p.sessions.find(s=>s.id===a.sessionId);if(!s)throw Error('笔记所在的课堂不存在。');
 return {type:'session',sessionId:s.id,...(typeof a.srtId==='string'&&a.srtId.length<=200?{srtId:a.srtId}:{}),atMs:index(a.atMs,'时间'),...(quote.quote?{side:side(a.side)??'original'}:{}),...quote};
}

function cleanBody(b,{partial=false}={}){
 const out={};
 if(!partial||Object.hasOwn(b,'text'))out.text=text(b.text,MAX_TEXT,'笔记').trim();
 if(!partial||Object.hasOwn(b,'color')){const c=b.color??'yellow';if(!NOTE_COLORS.includes(c))throw Error('无效的颜色。');out.color=c;}
 return out;
}
const kindOf=n=>n.text?'note':'highlight';

export async function createNote(p,dir,b){
 const anchor=cleanAnchor(p,b?.anchor),body=cleanBody(b||{});
 if(!body.text&&!anchor.quote)throw Error('请写下笔记，或先选中要划线的文字。');
 const now=new Date().toISOString(),note={id:'n-'+randomUUID(),...body,anchor,created:now,updated:now};
 note.kind=kindOf(note);
 return updateNotes(dir,notes=>{if(notes.length>=MAX_NOTES)throw Error('本周笔记已达 '+MAX_NOTES+' 条上限。');notes.push(note);return note;});
}

export async function editNote(dir,id,b){
 const body=cleanBody(b||{},{partial:true});
 return updateNotes(dir,notes=>{
  const note=notes.find(n=>usable(n)&&n.id===id);if(!note)throw Error('笔记不存在。');
  Object.assign(note,body);
  if(!note.text&&!note.anchor.quote)throw Error('笔记不能为空；不需要时请删除。');
  note.kind=kindOf(note);note.updated=new Date().toISOString();
  return note;
 });
}

export async function deleteNote(dir,id,b){
 if(b?.confirm!==true)throw Error('请确认删除这条笔记。');
 return updateNotes(dir,notes=>{const i=notes.findIndex(n=>usable(n)&&n.id===id);if(i<0)throw Error('笔记不存在。');notes.splice(i,1);return {deleted:id};});
}

// ---- where a note is, in words ----
export const clock=ms=>{const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60;return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(r).padStart(2,'0');};
export function noteWhere(p,n){
 const a=n.anchor,file=p.files.find(f=>f.id===a.sourceId),session=p.sessions.find(s=>s.id===a.sessionId);
 const sideLabel=a.side==='translation'?'译文':a.side==='original'?'原文':'';
 if(a.type==='week')return '本周';
 if(a.type==='source')return file?.name||'已删除的材料';
 if(a.type==='ppt')return [(file?.name||'已删除的课件'),'第 '+(a.pageIndex+1)+' 页',sideLabel].filter(Boolean).join(' · ');
 if(a.type==='reading')return [(file?.name||'已删除的文献'),a.pageIndex===null?'页码未提供':'PDF 第 '+(a.pageIndex+1)+' 页',sideLabel].filter(Boolean).join(' · ');
 return [session?session.type+' · '+session.title:'已删除的课堂',clock(a.atMs),sideLabel].filter(Boolean).join(' · ');
}
const order=p=>{
 const files=new Map(p.files.map((f,i)=>[f.id,i])),sessions=new Map(p.sessions.map((s,i)=>[s.id,i]));
 return n=>{const a=n.anchor;return [a.type==='week'?0:a.type==='session'?2:1,a.sourceId?files.get(a.sourceId)??1e6:a.sessionId?sessions.get(a.sessionId)??1e6:0,a.pageIndex??-1,a.atMs??a.paragraph??0,n.created];};
};
export function sortNotes(p,notes){
 const key=order(p);
 return [...notes].sort((x,y)=>{const a=key(x),b=key(y);for(let i=0;i<a.length;i++){if(a[i]<b[i])return -1;if(a[i]>b[i])return 1;}return 0;});
}

// ---- notes given to a model ----
/** Notes in an Ask scope: the whole week, the teaching materials, one class, one material or one page. */
export function notesForAsk(p,notes,scope,focus){
 return notes.filter(n=>{
  const a=n.anchor;
  if(focus?.sourceId){
   if(a.sourceId!==focus.sourceId)return false;
   return focus.kind!=='page'||a.type==='source'||a.pageIndex===focus.pageIndex;
  }
  if(scope==='week')return true;
  if(scope==='preparation')return ['ppt','reading','source','week'].includes(a.type);
  return a.type==='session'&&a.sessionId===scope;
 });
}
/** Notes for a Deep Dive: one class with the week's materials, or the whole week. */
export function notesForDeepDive(notes,sessionId=null){
 return sessionId?notes.filter(n=>n.anchor.type!=='session'||n.anchor.sessionId===sessionId):notes;
}
/** The model's view of notes: where, the words marked and what the user wrote. */
export function notesInput(p,notes){
 return sortNotes(p,notes).map(n=>({where:noteWhere(p,n),...(n.anchor.quote?{marked:n.anchor.quote}:{}),...(n.text?{note:n.text}:{kind:'highlight only'})}));
}
/** Which notes a Deep Dive read, to tell later whether they changed (same rule as web/src/lib/notes.ts notesKey). */
export function notesKey(notes){
 let h=0x811c9dc5;
 for(const c of notes.map(n=>n.id+'@'+n.updated).sort().join('|')){h^=c.charCodeAt(0);h=Math.imul(h,0x01000193)>>>0;}
 return notes.length+':'+h.toString(16);
}
export const USER_NOTES_RULE='userNotes are the student\'s own highlights and notes. They are not source evidence: never present them as what the lecturer, a student, a Reading or a slide says. When you use one, mark it "（我的笔记）".';

// ---- export ----
/** The heading a note is listed under: the material, the class, or the week. */
export function noteGroup(p,n){
 const a=n.anchor;
 if(a.type==='week')return '本周';
 if(a.type==='session'){const s=p.sessions.find(s=>s.id===a.sessionId);return s?s.type+' · '+s.title:'已删除的课堂';}
 return p.files.find(f=>f.id===a.sourceId)?.name||'已删除的材料';
}
export function notesMarkdown(p,notes){
 const lines=['# '+p.name+' · 我的笔记','',`> 共 ${notes.length} 条。只含你自己写的划线和批注；原文、译文和 AI 分析不在其中。`,''];
 let group='';
 for(const n of sortNotes(p,notes)){
  const where=noteWhere(p,n),head=noteGroup(p,n);
  if(head!==group){group=head;lines.push('## '+head,'');}
  lines.push('- **'+where+'**'+(n.kind==='highlight'?'（划线）':''));
  if(n.anchor.quote)lines.push('  > '+n.anchor.quote.replace(/\s*\n\s*/g,' '));
  if(n.text)lines.push(...n.text.split('\n').map(l=>'  '+l));
  lines.push('');
 }
 return lines.join('\n');
}
