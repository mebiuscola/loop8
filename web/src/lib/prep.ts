// Words and small helpers for the 课前问题 workspace (docs/tasks/009-prep-questions-ui.md).
import type {PrepChange,PrepParagraph,PrepQuestion,PrepSource,PrepStatus,JobKind,PrepRunning} from './api';

export const statusLabel:Record<PrepStatus,string>={unanswered:'未作答',draft:'草稿',discussing:'讨论中',final:'已定稿'};
export const sourceLabel:Record<PrepSource,string>={ai_generated:'AI 生成',ai_revised:'AI 修改',manual:'我改过'};
export const versionLabel:Record<string,string>={draft:'AI 起草',accept:'接受建议',manual:'我改过',restore:'退回旧版本'};
export const changeLabel:Record<PrepChange['kind'],string>={replace:'修改这段',insert:'新增一段',delete:'删去这段'};

/** Job endpoints for a running request: API and ChatGPT requests use /api/prep/jobs, Antigravity /api/acp/jobs. */
export const jobKind=(running:Pick<PrepRunning,'transport'>):JobKind=>running.transport==='acp'?'acp':'prep';

export function wordCount(paragraphs:Pick<PrepParagraph,'english'>[]){
 return paragraphs.reduce((n,p)=>n+(p.english.match(/[A-Za-z0-9\u00C0-\u024F]+(?:['’-][A-Za-z0-9\u00C0-\u024F]+)*/g)||[]).length,0);
}

/** Notes shown with a question in the list. */
export function questionFlags(q:Pick<PrepQuestion,'origin'|'found'|'inBb'>){
 const flags:string[]=[];
 if(q.origin==='manual')flags.push('我添加的');
 else if(!q.found)flags.push('原文中找不到');
 else if(!q.inBb)flags.push('介绍里已没有');
 return flags;
}

export type DiffPart={text:string;kind:'same'|'del'|'ins'};
/** Word-level difference between two paragraphs, for showing a suggested change in place. */
export function wordDiff(before:string,after:string):DiffPart[]{
 const a=before.split(/(\s+)/).filter(Boolean),b=after.split(/(\s+)/).filter(Boolean);
 if(a.length*b.length>250000)return [{text:before,kind:'del'},{text:after,kind:'ins'}];
 const lcs=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)lcs[i][j]=a[i]===b[j]?lcs[i+1][j+1]+1:Math.max(lcs[i+1][j],lcs[i][j+1]);
 const out:DiffPart[]=[],push=(text:string,kind:DiffPart['kind'])=>{const last=out.at(-1);if(last?.kind===kind)last.text+=text;else out.push({text,kind});};
 let i=0,j=0;
 while(i<a.length||j<b.length){
  if(i<a.length&&j<b.length&&a[i]===b[j]){push(a[i],'same');i++;j++;}
  else if(j>=b.length||i<a.length&&lcs[i+1][j]>=lcs[i][j+1])push(a[i++],'del');
  else push(b[j++],'ins');
 }
 return out;
}

/** The answer as it is shown: each paragraph with the open changes that belong to it, and inserted ones in place. */
export type AnswerRow={kind:'paragraph';paragraph:PrepParagraph;change?:PrepChange}|{kind:'insert';change:PrepChange};
export function answerRows(q:Pick<PrepQuestion,'answer'|'suggestion'>):AnswerRow[]{
 const open=(q.suggestion?.changes||[]).filter(c=>c.state==='open'),rows:AnswerRow[]=[];
 const inserts=(after:string|null)=>open.filter(c=>c.kind==='insert'&&(c.after??null)===after).map(change=>({kind:'insert' as const,change}));
 rows.push(...inserts(null));
 for(const p of q.answer.paragraphs){
  rows.push({kind:'paragraph',paragraph:p,change:open.find(c=>c.kind!=='insert'&&c.paragraphId===p.id)});
  rows.push(...inserts(p.id));
 }
 // An insert whose anchor paragraph is gone goes at the end.
 const shown=new Set(rows.flatMap(r=>r.change?[r.change.id]:[]));
 rows.push(...open.filter(c=>!shown.has(c.id)&&c.kind==='insert').map(change=>({kind:'insert' as const,change})));
 return rows;
}

/** A suggestion for a paragraph changed after it was made can only be rejected or reworded. */
export function changeOutdated(change:PrepChange,q:Pick<PrepQuestion,'answer'|'suggestion'>){
 if(change.kind==='insert'||!q.suggestion)return false;
 const p=q.answer.paragraphs.find(p=>p.id===change.paragraphId);
 return !p||(p.rev??0)>q.suggestion.baseRev;
}

/** The answer in the course description: the text before, the quote, and after (case and spacing tolerant). */
export function quoteParts(text:string,quote:string):[string,string,string]|null{
 // A part's quote joins its original sentences with " … ": the mark runs from the first to the last.
 const pieces=quote.split(/\s+(?:…|\.\.\.)\s+/).map(p=>p.trim()).filter(Boolean);
 if(!pieces.length)return null;
 let start=-1,end=0;
 for(const piece of pieces){
  const words=piece.split(/\s+/).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/['’‘]/g,"['’‘]").replace(/["“”]/g,'["“”]'));
  const re=new RegExp(words.join('\\s+'),'ig');re.lastIndex=end;
  const match=re.exec(text);if(!match)return null;
  if(start<0)start=match.index;end=match.index+match[0].length;
 }
 return [text.slice(0,start),text.slice(start,end),text.slice(end)];
}

export const formatTime=(iso:string)=>{const d=new Date(iso);return isNaN(+d)?'':d.toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});};

// ---- Putting the list in order by hand (docs/tasks/026-prep-edit.md) ------------------------------
/** One block of the list: a group with its questions, or neighbouring questions without a premise. */
export type OrderSection={groupId:string|null;questions:string[]};
const copyOrder=(order:OrderSection[])=>order.map(s=>({groupId:s.groupId,questions:[...s.questions]}));
/** Neighbouring loose blocks become one, empty loose blocks go. */
function tidy(order:OrderSection[]){
 const out:OrderSection[]=[];
 for(const s of order){
  if(!s.groupId&&!s.questions.length)continue;
  const prev=out.at(-1);
  if(!s.groupId&&prev&&!prev.groupId)prev.questions.push(...s.questions);else out.push(s);
 }
 return out;
}
/**
 * Moves a question one place up (-1) or down (1). Inside a group it stays in the group; a question
 * without a premise steps over a neighbouring group. Null when it cannot move that way.
 */
export function moveQuestionInOrder(order:OrderSection[],questionId:string,by:-1|1):OrderSection[]|null{
 const next=copyOrder(order),si=next.findIndex(s=>s.questions.includes(questionId));if(si<0)return null;
 const s=next[si],qi=s.questions.indexOf(questionId),to=qi+by;
 if(to>=0&&to<s.questions.length){[s.questions[qi],s.questions[to]]=[s.questions[to],s.questions[qi]];return next;}
 if(s.groupId)return null;
 const ni=si+by;if(ni<0||ni>=next.length)return null;
 s.questions.splice(qi,1);
 next.splice(by>0?ni+1:ni,0,{groupId:null,questions:[questionId]});
 return tidy(next);
}
/** Moves a group with its questions one block up or down. */
export function moveGroupInOrder(order:OrderSection[],groupId:string,by:-1|1):OrderSection[]|null{
 const next=copyOrder(order),si=next.findIndex(s=>s.groupId===groupId),ni=si+by;
 if(si<0||ni<0||ni>=next.length)return null;
 [next[si],next[ni]]=[next[ni],next[si]];
 return tidy(next);
}
/** The teacher's remarks as one box: one remark per line. */
export const notesText=(notes:string[])=>notes.join('\n');
export const notesFromText=(text:string)=>text.split('\n').map(s=>s.trim()).filter(Boolean);
