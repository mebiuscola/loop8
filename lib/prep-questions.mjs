// Pre-class questions (docs/tasks/008-prep-questions.md, 010-prep-groups.md): the questions a
// week's Blackboard course description asks, grouped under their premise ("Read X and answer the
// following questions"), and the student's answers to them.
//
// Stored per week in Prep/questions.json, not in project.json, because answers, versions and
// discussion grow long. project.json only keeps the small `prep` summary (prepSummary).
//
// Schema 2: groups[] hold a premise (checked word for word like a question) and the readings it
// names, matched to this week's reference files; questions[] carry groupId (null: loose question)
// and their original number. Schema 1 files are not migrated (the user chose to clear them).
//
// Invariants:
// - A found question records the sentence it came from (`quote`) and whether that sentence is
//   really in the course description (`found`); the model's wording is never trusted blindly.
// - Each answer paragraph carries its source: ai_generated, ai_revised or manual.
// - The model writes an answer directly only when there is none. Otherwise its result becomes a
//   suggestion of per-paragraph changes that the student accepts or rejects one by one.
// - A paragraph changed after a suggestion was made cannot take that suggestion as it is.
// - The list is the student's (docs/tasks/026-prep-edit.md): finding again never overwrites a
//   question, number, premise or remark they edited, never brings back one they deleted
//   (`dismissed` keeps the normalised quotes) and never re-sorts a list they put in order
//   (`order`: the top-level sequence of 'g:<groupId>' and 'q:<loose questionId>'; without it the
//   list follows the description).
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {rename} from 'node:fs/promises';
import {json,save} from './core.mjs';

export const SOURCES=['ai_generated','ai_revised','manual'];
export const DISCUSS_MODES=['revise','concise','chinese','on-topic','hints'];
const MAX_DISMISSED=500;
const MAX_QUESTIONS=60,MAX_GROUPS=20,MAX_READINGS=8,MAX_NOTES=6,MAX_PARAGRAPHS=40,MAX_PARAGRAPH=8000,MAX_VERSIONS=50,MAX_CHAT=200,MANUAL_VERSION_MS=10*60*1000;

const id=prefix=>prefix+'_'+randomUUID().replace(/-/g,'').slice(0,10);
const now=()=>new Date().toISOString();
const fail=(message,status=400)=>Object.assign(Error(message),{httpStatus:status});

/** Collapses whitespace, quote styles and dashes so a quote can be checked against the text. */
export function normalizeText(text){
 return String(text||'').normalize('NFKC').replace(/[‘’‛′]/g,"'").replace(/[“”‟″]/g,'"')
  .replace(/[‐-―−]/g,'-').replace(/…/g,'...').replace(/[­​]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
}
export const textHash=text=>createHash('sha256').update(normalizeText(text)).digest('hex').slice(0,16);

export const SCHEMA=2;
export const emptyState=()=>({schema:SCHEMA,bbHash:'',found:null,groups:[],questions:[]});

export function prepFile(dir){return path.join(dir,'Prep','questions.json');}

/** Reads a week's questions; a week without Prep/, or with data from before schema 2, has none. */
export async function readPrep(dir){
 const value=await json(prepFile(dir),null);
 if(!value||value.schema!==SCHEMA||!Array.isArray(value.questions)||!Array.isArray(value.groups))return emptyState();
 return {...emptyState(),...value};
}

/** One writer at a time per week: read latest → change → save. */
export function prepStore(){
 const tails=new Map();
 return {
  read:readPrep,
  update(dir,change){
   const previous=tails.get(dir)||Promise.resolve();
   const run=previous.catch(()=>{}).then(async()=>{
    const state=await readPrep(dir);const result=await change(state);
    // Data from before schema 2 is not migrated (the user chose to start again); it is set aside, not overwritten.
    const old=await json(prepFile(dir),null);if(old&&old.schema!==SCHEMA)await rename(prepFile(dir),path.join(dir,'Prep','questions.v'+(Number(old.schema)||1)+'.json')).catch(()=>{});
    await save(prepFile(dir),state);return {state,result};
   });
   tails.set(dir,run);run.finally(()=>{if(tails.get(dir)===run)tails.delete(dir);}).catch(()=>{});
   return run;
  }
 };
}

export function question(state,questionId){
 const q=state.questions.find(q=>q.id===questionId);if(!q)throw fail('题目不存在。',404);return q;
}
export function group(state,groupId){
 const g=state.groups.find(g=>g.id===groupId);if(!g)throw fail('题组不存在。',404);return g;
}

export const openChanges=q=>(q.suggestion?.changes||[]).filter(c=>c.state==='open');
/** 未作答 / 草稿 / 讨论中 / 已定稿. */
export function questionStatus(q){
 if(q.final)return 'final';
 if(openChanges(q).length)return 'discussing';
 if(q.answer?.paragraphs?.length)return 'draft';
 return 'unanswered';
}
function counts(questions){
 const out={total:0,unanswered:0,draft:0,discussing:0,final:0};
 for(const q of questions){out.total++;out[questionStatus(q)]++;}
 return out;
}
export function prepSummary(state,bbText){
 return {...counts(state.questions),bbChanged:state.found!==null&&state.bbHash!==textHash(bbText||'')};
}

/** The view the browser reads: questions with their status and words, plus whether the description changed. */
export function prepView(state,bbText,running={}){
 const summary=prepSummary(state,bbText),source=normalizeText(bbText);
 return {found:state.found,bbChanged:summary.bbChanged,summary,finding:running.find||null,
  manualOrder:Array.isArray(state.order),order:prepSections(state,bbText).map(({g,qs})=>({groupId:g?g.id:null,questions:qs.map(q=>q.id)})),
  groups:state.groups.map(g=>({...g,notes:g.notes||[],premiseEdited:!!g.premiseEdited,position:positionIn(source,g.quote),summary:counts(state.questions.filter(q=>q.groupId===g.id))})),
  questions:state.questions.map(q=>({...q,notes:q.notes||[],textEdited:!!q.textEdited,position:positionIn(source,q.quote),status:questionStatus(q),words:wordCount(q.answer?.paragraphs||[]),running:running[q.id]||null}))};
}
export const wordCount=paragraphs=>paragraphs.reduce((n,p)=>n+(String(p.english||'').match(/[A-Za-z0-9À-ɏ]+(?:['’-][A-Za-z0-9À-ɏ]+)*/g)||[]).length,0);

// ---- Finding questions -------------------------------------------------------------------------

/**
 * A quote may be several original sentences joined by " … " (a part made of several questions,
 * or two questions merged by hand): it is in the description when every piece is.
 */
export const quoteSegments=quote=>normalizeText(quote).split(' ... ').map(s=>s.trim()).filter(Boolean);
export const inSource=(source,quote)=>{const segs=quoteSegments(quote);return segs.length>0&&segs.every(s=>source.includes(s));};
/** Where a sentence (or the first piece of a joined quote) starts in the (normalised) description, or null when it is not there. */
export function positionIn(source,quote){const segs=quoteSegments(quote);if(!segs.length||!segs.every(s=>source.includes(s)))return null;return source.indexOf(segs[0]);}
/**
 * Sentences near a premise or question that explain or qualify it ("Think about the narrator.",
 * "Hint: see chapter 2."). Only sentences really in the description are kept, word for word.
 */
function cleanNotes(list,source){
 const out=[];
 for(const n of Array.isArray(list)?list.slice(0,MAX_NOTES*2):[]){
  const text=String(typeof n==='string'?n:n?.text||'').trim();
  if(!text||text.length>1000||!inSource(source,text)||out.includes(text))continue;
  out.push(text);if(out.length>=MAX_NOTES)break;
 }
 return out;
}
const stripNumber=quote=>String(quote).trim().replace(/^\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)]\s+/i,'');
function foundItems(list,source,limit){
 const out=[];
 for(const item of list.slice(0,limit)){
  // The question is the original sentence (without its number), never the model's rewording.
  const quote=typeof item==='string'?item:item?.quote,given=typeof item==='string'?item:item?.text;
  const text=given===''?'':typeof quote==='string'&&quote.trim()?stripNumber(quote):typeof given==='string'?given:'';
  if(!text.trim())continue;
  const q=typeof quote==='string'&&quote.trim()?quote.trim():text.trim();
  const number=typeof item?.number==='string'||typeof item?.number==='number'?String(item.number).trim().slice(0,12):'';
  out.push({number,text:text.trim().slice(0,4000),quote:q.slice(0,4000),found:inSource(source,q),notes:cleanNotes(item?.notes,source)});
 }
 return out;
}

/** Validates the model's questions and checks each quote against the course description. */
export function checkFound(raw,bbText){
 const list=Array.isArray(raw?.questions)?raw.questions:null;if(!list)throw Error('模型没有返回题目列表。');
 return foundItems(list,normalizeText(bbText),MAX_QUESTIONS).map(({number,notes,...q})=>q);
}

/**
 * Validates grouped questions: each premise and question is checked against the description,
 * and each named reading is matched to this week's references only through the ids it was given
 * (refs: [{ref, sourceId, name}]). Loose questions (no premise) come back apart. The older flat
 * reply {questions:[...]} reads as loose questions.
 */
export function checkFoundGroups(raw,bbText,refs=[]){
 const groupsIn=Array.isArray(raw?.groups)?raw.groups:[],looseIn=Array.isArray(raw?.questions)?raw.questions:[];
 if(!Array.isArray(raw?.groups)&&!Array.isArray(raw?.questions))throw Error('模型没有返回题目列表。');
 const source=normalizeText(bbText),byRef=new Map(refs.map(r=>[r.ref,r.sourceId])),groups=[];
 for(const g of groupsIn.slice(0,MAX_GROUPS)){
  // The premise is the original sentence; a reworded premise from the model is used only when there is no quote.
  const premise=typeof g?.quote==='string'&&g.quote.trim()?g.quote.trim():typeof g?.premise==='string'?g.premise.trim():'';if(!premise)continue;
  const quote=typeof g.quote==='string'&&g.quote.trim()?g.quote.trim().slice(0,4000):premise;
  const readings=(Array.isArray(g.readings)?g.readings:[]).slice(0,MAX_READINGS).map(r=>({text:String(typeof r==='string'?r:r?.text||'').trim().slice(0,300),sourceId:byRef.get(r?.ref)||null})).filter(r=>r.text||r.sourceId);
  groups.push({premise:premise.slice(0,4000),quote,found:inSource(source,quote),readings,notes:cleanNotes(g.notes,source),questions:foundItems(Array.isArray(g.questions)?g.questions:[],source,MAX_QUESTIONS)});
 }
 return {groups,questions:foundItems(looseIn,source,MAX_QUESTIONS)};
}

/**
 * One block per part (docs/tasks/039-prep-parts.md): the questions under one premise or heading
 * (a lecture's questions, a seminar's questions) become a single question to answer as a whole.
 * The block's text keeps every original sentence with its number, one per line; its quote joins
 * the original sentences with " … " so each can still be checked against the description.
 * Questions under no part stay one by one.
 */
export function combineParts(found){
 return {...found,groups:found.groups.map(g=>({...g,questions:g.questions.length>1?[joinParts(g.questions)]:g.questions}))};
}
function joinParts(items){
 const notes=[];for(const q of items)for(const n of q.notes||[])if(!notes.includes(n)&&notes.length<MAX_NOTES)notes.push(n);
 return {number:'',text:items.map(q=>(q.number?q.number+'. ':'')+q.text).join('\n').slice(0,4000),
  quote:items.map(q=>q.quote).join(' … ').slice(0,4000),found:items.every(q=>q.found),notes,parts:items.length};
}

/**
 * Merges newly found questions into the list. Questions whose sentence is still in the
 * description keep their answers; ones whose sentence is gone are marked, never deleted;
 * manual questions are left alone; new ones are added at the end.
 */
export function mergeFound(state,found,bbText){
 const {groups=[],questions=[]}=Array.isArray(found)?{questions:found}:found;
 const source=normalizeText(bbText),known=new Map(),knownGroups=new Map(),dismissed=new Set(state.dismissed||[]);
 const gone=item=>dismissed.has(normalizeText(item.quote));
 const recheck=item=>{
  const there=inSource(source,item.quote);
  // `found`: the quote was ever in the description; `inBb`: a found quote is still there.
  if(item.found)item.inBb=there;else if(there){item.found=true;item.inBb=true;}
 };
 for(const q of state.questions){
  if(q.origin!=='extracted')continue;
  recheck(q);known.set(normalizeText(q.quote),q);known.set(normalizeText(q.text),q);
 }
 for(const g of state.groups){
  if(g.origin==='extracted')recheck(g);
  knownGroups.set(normalizeText(g.quote),g);knownGroups.set(normalizeText(g.premise),g);
 }
 let added=0,addedGroups=0;
 /**
  * A part found for the first time over questions found one by one before (older weeks): the
  * questions become the part. The first one with an answer (or the first) carries it; the others
  * go when they have no answer, and stay as they are when they do, so no answer is lost.
  */
 const absorbParts=(item,groupId)=>{
  const segs=quoteSegments(item.quote);
  const olds=state.questions.filter(q=>q.origin==='extracted'&&!q.textEdited&&segs.includes(normalizeText(q.quote)));
  if(!olds.length)return false;
  const answered=q=>q.answer.paragraphs.length>0||!!q.suggestion;
  const keep=olds.find(answered)||olds[0];
  for(const q of olds){
   if(q===keep||answered(q))continue;
   keep.chat=[...keep.chat,...q.chat].slice(-MAX_CHAT);
   state.questions.splice(state.questions.indexOf(q),1);
   if(state.order)state.order=state.order.filter(k=>k!=='q:'+q.id);
  }
  keep.text=item.text;keep.quote=item.quote;keep.number='';keep.found=item.found;keep.inBb=true;
  if(!keep.notesEdited)keep.notes=item.notes||[];
  if(groupId&&!keep.groupMoved)keep.groupId=groupId;
  known.set(normalizeText(item.quote),keep);
  return true;
 };
 const addQuestions=(items,groupId)=>{
  for(const item of items){
   const same=known.get(normalizeText(item.quote))||known.get(normalizeText(item.text));
   if(!same&&gone(item))continue;
   if(same){
    // A known question goes back under its premise unless the student moved it by hand.
    if(same!==true&&groupId&&!same.groupMoved&&(!same.groupId||!state.groups.some(g=>g.id===same.groupId))){same.groupId=groupId;if(!same.number)same.number=item.number||'';}
    if(same!==true&&same.origin==='extracted'&&!same.notesEdited&&item.notes?.length)same.notes=item.notes;
    // Questions found earlier show the original sentence again, unless the student reworded them.
    if(same!==true&&same.origin==='extracted'&&!same.textEdited&&item.text)same.text=item.text;
    continue;
   }
   known.set(normalizeText(item.quote),true);known.set(normalizeText(item.text),true);
   if(item.parts>1&&absorbParts(item,groupId))continue;
   if(state.questions.length>=MAX_QUESTIONS)break;
   const q=newQuestion({text:item.text,quote:item.quote,origin:'extracted',found:item.found,inBb:true,groupId,number:item.number||'',notes:item.notes||[]});
   if(state.order)placeNew(state,q,source);else state.questions.push(q);added++;
  }
 };
 // Only groups from before this find are matched: two tasks with the same wording stay apart.
 for(const item of groups){
  let g=knownGroups.get(normalizeText(item.quote))||knownGroups.get(normalizeText(item.premise));
  if(g&&g.matched)g=null;
  if(!g&&gone(item)){addQuestions(item.questions,null);continue;}
  if(!g){
   // Past the limit, the questions still arrive, without their premise.
   if(state.groups.length>=MAX_GROUPS){addQuestions(item.questions,null);continue;}
   g=newGroup({premise:item.premise,quote:item.quote,origin:'extracted',found:item.found,readings:item.readings,notes:item.notes||[]});
   state.groups.push(g);addedGroups++;
   if(state.order)insertTop(state,'g:'+g.id,positionIn(source,g.quote),source);
  }
  else{
   // The teacher's remarks follow the description; readings the student set by hand are kept,
   // otherwise a new match fills the ones still unmatched.
   if(!g.notesEdited&&item.notes?.length)g.notes=item.notes;
   if(g.origin==='extracted'&&!g.premiseEdited)g.premise=item.premise;
   if(!g.readingsEdited&&item.readings.some(r=>r.sourceId)&&!g.readings.some(r=>r.sourceId))g.readings=item.readings;
  }
  Object.defineProperty(g,'matched',{value:true,enumerable:false,configurable:true});
  addQuestions(item.questions,g.id);
 }
 for(const g of state.groups)delete g.matched;
 addQuestions(questions,null);
 if(!state.order)sortByDescription(state,source);
 state.bbHash=textHash(bbText);state.found=now();
 return {added,addedGroups,total:state.questions.length};
}

/**
 * Puts found groups and questions in the order they appear in the description. Items not in it
 * (added by hand, or no longer there) keep their place after the item before them.
 */
export function sortByDescription(state,source){
 const sort=list=>{
  let last=-1;const keyed=list.map((x,i)=>{const at=positionIn(source,x.quote);const key=at===null?last+0.5:at;if(at!==null)last=at;return {x,key,i};});
  return keyed.sort((a,b)=>a.key-b.key||a.i-b.i).map(k=>k.x);
 };
 state.groups=sort(state.groups);state.questions=sort(state.questions);
}

// ---- A hand-made order ------------------------------------------------------------------------

const topKey=(state,q)=>q.groupId&&state.groups.some(g=>g.id===q.groupId)?'g:'+q.groupId:'q:'+q.id;
/** Where a top-level entry starts in the description (a group by its premise, a loose question by its sentence). */
function topPosition(state,key,source){
 const [kind,id]=[key.slice(0,1),key.slice(2)];
 const item=kind==='g'?state.groups.find(g=>g.id===id):state.questions.find(q=>q.id===id);
 return item?positionIn(source,item.quote):null;
}
/** Puts a new top-level entry right after the entry it follows in the description. */
function insertTop(state,key,at,source){
 state.order=state.order.filter(k=>k!==key);
 let index=0,best=-1;
 if(at!==null)state.order.forEach((k,i)=>{const p=topPosition(state,k,source);if(p!==null&&p<at&&p>best){best=p;index=i+1;}});
 state.order.splice(index,0,key);
}
/** A newly found question in a hand-ordered list: after the last question of its group, or by the description. */
function placeNew(state,q,source){
 const mates=q.groupId?state.questions.filter(x=>x.groupId===q.groupId):[];
 if(mates.length){state.questions.splice(state.questions.indexOf(mates.at(-1))+1,0,q);return;}
 state.questions.push(q);
 if(!q.groupId)insertTop(state,'q:'+q.id,positionIn(source,q.quote),source);
}
/** After a question changed group by hand: a loose one gets its own entry next to where it was. */
function fixTop(state,q,beforeKey){
 if(!state.order)return;
 const key='q:'+q.id;state.order=state.order.filter(k=>k!==key);
 if(topKey(state,q)!==key)return;
 const at=state.order.indexOf(beforeKey);state.order.splice(at<0?state.order.length:at+1,0,key);
}
/**
 * The student's own order: sections of [{groupId|null, questions:[ids]}] listing every question
 * and group exactly once. Questions may change group this way (counted as moved by hand).
 */
export function orderSections(state,sections){
 if(!Array.isArray(sections))throw fail('顺序无效。');
 const qs=[],gs=[],top=[];
 for(const s of sections){
  const ids=Array.isArray(s?.questions)?s.questions:null;if(!ids)throw fail('顺序无效。');
  const g=s.groupId?group(state,s.groupId):null;
  if(g){if(gs.includes(g))throw fail('题组重复。');gs.push(g);top.push('g:'+g.id);}
  for(const qid of ids){
   const q=question(state,qid);if(qs.some(x=>x.q===q))throw fail('题目重复。');
   qs.push({q,groupId:g?g.id:null});if(!g)top.push('q:'+q.id);
  }
 }
 if(qs.length!==state.questions.length)throw fail('顺序里缺少题目，请刷新后再排。');
 if(gs.length!==state.groups.length)throw fail('顺序里缺少题组，请刷新后再排。');
 for(const {q,groupId} of qs)if(q.groupId!==groupId){q.groupId=groupId;q.groupMoved=true;}
 state.questions=qs.map(x=>x.q);state.groups=gs;state.order=top;
 return state.order;
}
const dismiss=(state,item,list)=>{
 const key=normalizeText(item.quote);
 if(item.origin!=='extracted'||!key||list.some(x=>x!==item&&normalizeText(x.quote)===key))return;
 state.dismissed=[...(state.dismissed||[]).filter(k=>k!==key),key].slice(-MAX_DISMISSED);
};

export function newQuestion({text,quote='',origin,found=false,inBb=true,groupId=null,number='',notes=[]}){
 return {id:id('q'),groupId,number,notes,text,origin,quote,found,inBb,created:now(),final:false,answer:{rev:0,paragraphs:[]},evidence:[],uncertainty:'',suggestion:null,versions:[],chat:[]};
}
export function newGroup({premise,quote='',origin,found=false,readings=[],notes=[]}){
 return {id:id('g'),premise,quote:quote||premise,origin,found,inBb:true,readings,notes,readingsEdited:false,created:now()};
}

// ---- Editing the list --------------------------------------------------------------------------

const cleanNumber=n=>n===undefined||n===null?'':String(n).trim().slice(0,12);
const cleanQuestionText=text=>{if(typeof text!=='string'||!text.trim()||text.length>4000)throw fail('题目应为 1–4000 个字符。');return text.trim();};

/** add / edit / split / merge / move. Answers move with their question; a merge keeps the first answer. */
export function editQuestions(state,b){
 const action=b.action;
 if(action==='add'){
  if(state.questions.length>=MAX_QUESTIONS)throw fail('一周最多 '+MAX_QUESTIONS+' 道题。');
  const groupId=b.groupId?group(state,b.groupId).id:null;
  const q=newQuestion({text:cleanQuestionText(b.text),origin:'manual',found:true,inBb:true,groupId,number:cleanNumber(b.number)});
  const afterQ=b.after?state.questions.find(x=>x.id===b.after):null;
  const after=afterQ?state.questions.indexOf(afterQ):-1;state.questions.splice(after<0?state.questions.length:after+1,0,q);
  if(state.order&&!groupId)fixTop(state,q,afterQ?topKey(state,afterQ):null);
  return q;
 }
 const q=question(state,b.questionId);
 if(action==='edit'){
  if(b.text===undefined&&b.number===undefined&&b.notes===undefined)throw fail('没有要改的内容。');
  if(b.text!==undefined){
   const text=cleanQuestionText(b.text);
   if(text!==q.text){
    if(q.origin==='extracted'&&q.originalText===undefined)q.originalText=q.text;
    q.text=text;q.textEdited=q.originalText===undefined||text!==q.originalText;
   }
  }
  if(b.number!==undefined)q.number=cleanNumber(b.number);
  if(b.notes!==undefined){q.notes=cleanNotesInput(b.notes);q.notesEdited=true;}
  return q;
 }
 if(action==='group'){const before=topKey(state,q);q.groupId=b.groupId?group(state,b.groupId).id:null;q.groupMoved=true;fixTop(state,q,before);return q;}
 if(action==='split'){
  if(!Array.isArray(b.parts)||b.parts.length<2||b.parts.length>10)throw fail('拆分应得到 2–10 道题。');
  const texts=b.parts.map(cleanQuestionText),at=state.questions.indexOf(q);
  q.text=texts[0];
  const rest=texts.slice(1).map(text=>newQuestion({text,quote:q.quote,origin:q.origin,found:q.found,inBb:q.inBb,groupId:q.groupId}));
  state.questions.splice(at+1,0,...rest);
  if(state.order&&!q.groupId){const keys=rest.map(x=>'q:'+x.id),i=state.order.indexOf('q:'+q.id);state.order.splice(i<0?state.order.length:i+1,0,...keys);}
  return [q,...rest];
 }
 if(action==='merge'){
  const other=question(state,b.otherId);if(other===q)throw fail('请选择另一道题合并。');
  // Merging never throws away an answer: when both have one, the student keeps or deletes one first.
  if(q.answer.paragraphs.length&&other.answer.paragraphs.length)throw fail('两道题都有答案，不能直接合并。请先删除其中一道题（会先显示影响）再合并。');
  // Without a given text the two keep their numbers, one per line, as a part found together does.
  const numbered=x=>(x.number?x.number+'. ':'')+x.text;
  if(b.text===undefined){q.text=cleanQuestionText(numbered(q)+'\n'+numbered(other));q.number='';}
  else q.text=cleanQuestionText(b.text);
  for(const n of other.notes||[])if(!(q.notes||=[]).includes(n)&&q.notes.length<MAX_NOTES)q.notes.push(n);
  if(q.origin==='extracted'&&other.origin==='extracted'&&other.quote&&!normalizeText(q.quote).includes(normalizeText(other.quote)))q.quote=q.quote+' … '+other.quote;
  if(!q.answer.paragraphs.length&&other.answer.paragraphs.length){q.answer=other.answer;q.evidence=other.evidence;q.uncertainty=other.uncertainty;q.versions=other.versions;q.final=other.final;q.suggestion=other.suggestion;}
  q.chat=[...q.chat,...other.chat].slice(-MAX_CHAT);
  state.questions.splice(state.questions.indexOf(other),1);
  if(state.order)state.order=state.order.filter(k=>k!=='q:'+other.id);
  return q;
 }
 if(action==='move'){
  if(state.order&&topKey(state,q)==='q:'+q.id)throw fail('清单已手动排过顺序，请用 prep-order 调整。');
  const to=Number(b.to);if(!Number.isInteger(to)||to<0||to>=state.questions.length)throw fail('位置无效。');
  state.questions.splice(state.questions.indexOf(q),1);state.questions.splice(to,0,q);return q;
 }
 throw fail('未知操作。');
}

const cleanNotesInput=list=>{
 if(!Array.isArray(list)||list.length>MAX_NOTES)throw fail('说明最多 '+MAX_NOTES+' 条。');
 return list.map(n=>String(n??'').trim()).filter(Boolean).map(n=>n.slice(0,1000));
};
const cleanPremise=text=>{if(typeof text!=='string'||!text.trim()||text.length>4000)throw fail('前提应为 1–4000 个字符。');return text.trim();};
function cleanReadings(list){
 if(!Array.isArray(list)||list.length>MAX_READINGS)throw fail('指定文献最多 '+MAX_READINGS+' 篇。');
 return list.map(r=>({text:String(r?.text||'').trim().slice(0,300),sourceId:typeof r?.sourceId==='string'&&r.sourceId?r.sourceId:null})).filter(r=>r.text||r.sourceId);
}

/**
 * add / edit / readings / move / delete a group. Deleting a group never deletes a question:
 * its questions become loose questions with their answers.
 */
export function groupDeletePlan(state,groupId){
 const g=group(state,groupId),qs=state.questions.filter(q=>q.groupId===g.id);
 return {groupId:g.id,premise:g.premise,questions:qs.length,answered:qs.filter(q=>q.answer.paragraphs.length).length};
}
export function editGroups(state,b){
 const action=b.action;
 if(action==='add'){
  if(state.groups.length>=MAX_GROUPS)throw fail('一周最多 '+MAX_GROUPS+' 个题组。');
  const g=newGroup({premise:cleanPremise(b.premise),origin:'manual',found:true,readings:b.readings?cleanReadings(b.readings):[]});
  state.groups.push(g);return g;
 }
 const g=group(state,b.groupId);
 if(action==='edit'){
  if(b.premise===undefined&&b.notes===undefined)throw fail('没有要改的内容。');
  if(b.premise!==undefined){
   const premise=cleanPremise(b.premise);
   if(premise!==g.premise){
    // A found premise keeps its origin and original sentence, so the two can be compared.
    if(g.origin==='extracted'){if(g.originalPremise===undefined)g.originalPremise=g.premise;g.premiseEdited=premise!==g.originalPremise;}
    g.premise=premise;
   }
  }
  if(b.notes!==undefined){g.notes=cleanNotesInput(b.notes);g.notesEdited=true;}
  return g;
 }
 if(action==='readings'){g.readings=cleanReadings(b.readings);g.readingsEdited=true;return g;}
 if(action==='move'){
  if(state.order)throw fail('清单已手动排过顺序，请用 prep-order 调整。');
  const to=Number(b.to);if(!Number.isInteger(to)||to<0||to>=state.groups.length)throw fail('位置无效。');
  state.groups.splice(state.groups.indexOf(g),1);state.groups.splice(to,0,g);return g;
 }
 if(action==='delete'){
  dismiss(state,g,state.groups);
  const members=state.questions.filter(q=>q.groupId===g.id);
  for(const q of members)q.groupId=null;
  state.groups.splice(state.groups.indexOf(g),1);
  // In a hand-made order its questions take the group's place.
  if(state.order){const at=state.order.indexOf('g:'+g.id);state.order=state.order.filter(k=>k!=='g:'+g.id&&!members.some(q=>k==='q:'+q.id));state.order.splice(at<0?state.order.length:at,0,...members.map(q=>'q:'+q.id));}
  return g;
 }
 throw fail('未知操作。');
}

export function deletePlan(state,questionId){
 const q=question(state,questionId);
 return {questionId:q.id,text:q.text,status:questionStatus(q),paragraphs:q.answer.paragraphs.length,versions:q.versions.length,chat:q.chat.length};
}
export function deleteQuestion(state,questionId){
 const q=question(state,questionId);dismiss(state,q,state.questions);
 state.questions.splice(state.questions.indexOf(q),1);
 if(state.order)state.order=state.order.filter(k=>k!=='q:'+q.id);
 return q;
}

// ---- Answers and versions ----------------------------------------------------------------------

function cleanParagraph(p){
 if(!p||typeof p.english!=='string'||typeof (p.chinese??'')!=='string')throw fail('段落格式无效。');
 if(p.english.length>MAX_PARAGRAPH||(p.chinese||'').length>MAX_PARAGRAPH)throw fail('一段最多 '+MAX_PARAGRAPH+' 个字符。');
 return {english:p.english.trim(),chinese:(p.chinese||'').trim()};
}
/** Model paragraphs: at least one non-empty English paragraph. */
export function modelParagraphs(list){
 if(!Array.isArray(list))throw Error('模型没有返回段落。');
 const out=list.slice(0,MAX_PARAGRAPHS).map(p=>({english:String(p?.english??'').trim(),chinese:String(p?.chinese??'').trim()})).filter(p=>p.english);
 if(!out.length)throw Error('模型返回的答案为空。');
 return out;
}

function snapshot(q,why){
 const last=q.versions.at(-1),at=now(),paragraphs=structuredClone(q.answer.paragraphs);
 // Typing saves often; consecutive manual saves within a few minutes form one version.
 if(why==='manual'&&last?.why==='manual'&&Date.parse(at)-Date.parse(last.at)<MANUAL_VERSION_MS){Object.assign(last,{rev:q.answer.rev,at,paragraphs});return;}
 q.versions.push({rev:q.answer.rev,at,why,paragraphs});
 if(q.versions.length>MAX_VERSIONS)q.versions.splice(0,q.versions.length-MAX_VERSIONS);
}
function bump(q,why){q.answer.rev++;q.final=false;snapshot(q,why);}

/** First AI draft for an empty answer. */
export function applyDraft(q,result){
 const rev=q.answer.rev+1;
 q.answer.paragraphs=result.paragraphs.map(p=>({id:id('p'),...p,source:'ai_generated',chineseStale:false,rev}));
 q.evidence=result.evidence||[];q.uncertainty=result.uncertainty||'';q.suggestion=null;
 bump(q,'draft');
}

/**
 * The student's own save. `paragraphs` is the whole answer in order; a paragraph with a known id
 * keeps its source unless its text changed, which makes it manual. Stale `rev` → 409.
 */
export function saveAnswer(q,rev,paragraphs){
 if(rev!==q.answer.rev)throw fail('答案已在别处更新，请刷新后再改。',409);
 if(!Array.isArray(paragraphs)||paragraphs.length>MAX_PARAGRAPHS)throw fail('答案最多 '+MAX_PARAGRAPHS+' 段。');
 const old=new Map(q.answer.paragraphs.map(p=>[p.id,p])),next=q.answer.rev+1,out=[];let changed=paragraphs.length!==q.answer.paragraphs.length;
 for(const [i,input] of paragraphs.entries()){
  const clean=cleanParagraph(input);if(!clean.english&&!clean.chinese)continue;
  const before=typeof input.id==='string'?old.get(input.id):null;
  if(before&&before.english===clean.english&&before.chinese===clean.chinese){out.push(before);if(q.answer.paragraphs[i]?.id!==before.id)changed=true;continue;}
  changed=true;
  out.push({id:before?.id||id('p'),...clean,source:'manual',chineseStale:!!before&&before.english!==clean.english&&before.chinese===clean.chinese&&!!clean.chinese,rev:next});
 }
 if(!changed&&out.length===q.answer.paragraphs.length)return false;
 q.answer.paragraphs=out;bump(q,'manual');
 return true;
}

export function restoreVersion(q,rev){
 const version=q.versions.find(v=>v.rev===rev);if(!version)throw fail('没有这个版本。',404);
 const next=q.answer.rev+1;
 q.answer.paragraphs=version.paragraphs.map(p=>({...p,rev:next}));
 bump(q,'restore');
}

export function setFinal(q,final){
 if(final){
  if(!q.answer.paragraphs.length)throw fail('还没有答案，不能定稿。');
  if(openChanges(q).length)throw fail('还有没处理的 AI 建议，请先接受或拒绝。');
 }
 q.final=!!final;
}

// ---- Suggestions -------------------------------------------------------------------------------

/**
 * Compares the current answer with a whole revised answer and lists per-paragraph changes:
 * paragraphs are aligned on their English text; unmatched ones become replace / insert / delete.
 */
export function diffParagraphs(current,revised){
 const a=current.map(p=>normalizeText(p.english)),b=revised.map(p=>normalizeText(p.english));
 const lcs=Array.from({length:a.length+1},()=>new Array(b.length+1).fill(0));
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)lcs[i][j]=a[i]===b[j]?lcs[i+1][j+1]+1:Math.max(lcs[i+1][j],lcs[i][j+1]);
 const changes=[];let i=0,j=0,last=null;
 const flush=(olds,news)=>{
  const n=Math.max(olds.length,news.length);
  for(let k=0;k<n;k++){
   const o=olds[k],r=news[k];
   if(o&&r)changes.push({kind:'replace',paragraphId:o.id,english:r.english,chinese:r.chinese});
   else if(o)changes.push({kind:'delete',paragraphId:o.id});
   else{changes.push({kind:'insert',after:olds.at(-1)?.id??last,english:r.english,chinese:r.chinese});}
  }
 };
 let olds=[],news=[];
 while(i<a.length||j<b.length){
  if(i<a.length&&j<b.length&&a[i]===b[j]){
   flush(olds,news);olds=[];news=[];
   if(current[i].chinese!==revised[j].chinese&&revised[j].chinese)changes.push({kind:'replace',paragraphId:current[i].id,english:current[i].english,chinese:revised[j].chinese,chineseOnly:true});
   last=current[i].id;i++;j++;
  }
  else if(j>=b.length||i<a.length&&lcs[i+1][j]>=lcs[i][j+1])olds.push(current[i++]);
  else news.push(revised[j++]);
 }
 flush(olds,news);
 // Insertions after the same paragraph keep their order: each one goes after the previous insert.
 return changes.map(c=>({id:id('c'),...c,state:'open'}));
}

/** Stores a model result as the open suggestion (replacing an older one). */
export function setSuggestion(q,{paragraphs,instruction,mode,note,evidence,uncertainty}){
 const changes=diffParagraphs(q.answer.paragraphs,paragraphs);
 // A suggestion reopens a finished answer: it is under discussion again.
 if(changes.length)q.final=false;
 q.suggestion=changes.length?{id:id('s'),baseRev:q.answer.rev,at:now(),mode,instruction:instruction||'',note:note||'',evidence:evidence||[],uncertainty:uncertainty||'',changes}:null;
 return changes.length;
}

/** accept / reject / accept-edited one change. */
export function decideChange(q,changeId,action,edited){
 const change=(q.suggestion?.changes||[]).find(c=>c.id===changeId);if(!change)throw fail('这条建议不存在或已处理。',404);
 if(change.state!=='open')throw fail('这条建议已处理。');
 if(!['accept','reject','accept-edited'].includes(action))throw fail('未知操作。');
 if(action==='reject'){change.state='rejected';settle(q);return;}
 const base=q.suggestion.baseRev,list=q.answer.paragraphs,at=change.paragraphId?list.findIndex(p=>p.id===change.paragraphId):-1;
 if(change.kind!=='insert'&&at<0)throw fail('这段已被删除，这条建议不能再用。',409);
 if(change.kind!=='insert'&&list[at].rev>base&&action==='accept')throw fail('这段在建议之后被改过，只能拒绝，或改成你的话再接受。',409);
 if(change.kind==='delete'&&action==='accept-edited')throw fail('删除建议只能接受或拒绝。');
 const next=q.answer.rev+1;
 const text=action==='accept-edited'?cleanParagraph(edited||{}):{english:change.english,chinese:change.chinese};
 if(action==='accept-edited'&&!text.english)throw fail('请填写英文段落。');
 const source=action==='accept-edited'?'manual':'ai_revised';
 if(change.kind==='delete')list.splice(at,1);
 else if(change.kind==='replace')list[at]={...list[at],...text,source:change.chineseOnly&&action==='accept'?list[at].source:source,chineseStale:false,rev:next};
 else{
  const added={id:id('p'),...text,source,chineseStale:false,rev:next};
  // After the paragraph it followed, or after the previous accepted insert from this suggestion.
  const anchor=change.after?list.findIndex(p=>p.id===change.after):-1;
  let pos=change.after?(anchor<0?list.length:anchor+1):0;
  while(pos<list.length&&q.suggestion.changes.some(c=>c.kind==='insert'&&c.insertedId===list[pos].id&&c.after===change.after))pos++;
  list.splice(pos,0,added);change.insertedId=added.id;
 }
 change.state=action==='accept-edited'?'edited':'accepted';
 bump(q,'accept');settle(q);
}
function settle(q){if(q.suggestion&&!openChanges(q).length)q.suggestion=null;}

export function addChat(q,...messages){q.chat.push(...messages.map(m=>({at:now(),...m})));if(q.chat.length>MAX_CHAT)q.chat.splice(0,q.chat.length-MAX_CHAT);}

// ---- Evidence ----------------------------------------------------------------------------------

/** Maps the model's cite IDs back to the passages it was given; unknown IDs are dropped. */
export function citedEvidence(list,passages){
 const byCite=new Map(passages.map(p=>[p.cite,p])),out=[],seen=new Set();
 for(const item of Array.isArray(list)?list:[]){
  const cite=typeof item==='string'?item:item?.cite,p=byCite.get(cite);if(!p||seen.has(cite))continue;seen.add(cite);
  out.push({cite,sourceId:p.sourceId,source:p.source,kind:p.kind,pageIndex:p.pageIndex??null,printedPage:p.printedPage??null,use:typeof item?.use==='string'?item.use.slice(0,500):''});
 }
 return out;
}

/** Markdown export of a week's questions and current answers. */
/**
 * The order the page and the export show: groups and loose questions as they appear in the
 * description; neighbouring loose questions form one section.
 */
export function prepSections(state,bbText=''){
 if(Array.isArray(state.order))return orderedSections(state);
 const source=normalizeText(bbText),ids=new Set(state.groups.map(g=>g.id));
 const items=[...state.groups.map((g,i)=>({g,qs:state.questions.filter(q=>q.groupId===g.id),at:positionIn(source,g.quote),i})),
  ...state.questions.filter(q=>!q.groupId||!ids.has(q.groupId)).map(q=>({g:null,qs:[q],at:positionIn(source,q.quote),i:state.questions.indexOf(q)}))];
 // Items not in the description follow the item stored before them (groups by their first question).
 for(const it of items)if(it.g)it.i=it.qs.length?state.questions.indexOf(it.qs[0])-0.5:state.questions.length+state.groups.indexOf(it.g);
 let last=-1;for(const it of [...items].sort((a,b)=>a.i-b.i)){if(it.at===null)it.at=last+0.5;else last=it.at;}
 items.sort((a,b)=>a.at-b.at||a.i-b.i);
 const out=[];
 for(const it of items){const prev=out.at(-1);if(!it.g&&prev&&!prev.g)prev.qs.push(...it.qs);else out.push({g:it.g,qs:[...it.qs]});}
 return out;
}

/** A hand-made order: entries as listed; anything not listed yet (older entries) follows at the end. */
function orderedSections(state){
 const out=[],seenG=new Set(),seenQ=new Set();
 const push=(g,q)=>{
  if(g){if(seenG.has(g.id))return;seenG.add(g.id);const qs=state.questions.filter(x=>x.groupId===g.id);qs.forEach(x=>seenQ.add(x.id));out.push({g,qs});return;}
  if(seenQ.has(q.id))return;seenQ.add(q.id);const prev=out.at(-1);if(prev&&!prev.g)prev.qs.push(q);else out.push({g:null,qs:[q]});
 };
 const groupOf=q=>q.groupId?state.groups.find(g=>g.id===q.groupId)||null:null;
 for(const key of state.order){
  const id=key.slice(2);
  if(key.startsWith('g:')){const g=state.groups.find(x=>x.id===id);if(g)push(g,null);}
  else{const q=state.questions.find(x=>x.id===id);if(q)push(groupOf(q),q);}
 }
 for(const q of state.questions)push(groupOf(q),q);
 for(const g of state.groups)push(g,null);
 return out;
}

export function prepMarkdown(title,state,names={},bbText=''){
 const label={unanswered:'未作答',draft:'草稿',discussing:'讨论中',final:'已定稿'};
 const lines=['# 课前问题 · '+title,''];
 const sections=prepSections(state,bbText);
 let groupNo=0;
 for(const {g,qs} of sections){
  if(g){
   lines.push('## 题组 '+(++groupNo),'','> '+g.premise.replace(/\n+/g,' '),'');
   if(g.notes?.length)lines.push(...g.notes.map(n=>'> '+n.replace(/\n+/g,' ')),'');
   if(g.readings.length)lines.push('指定文献：'+g.readings.map(r=>r.sourceId&&names[r.sourceId]?names[r.sourceId]:r.text+(r.sourceId?'':'（本周没有上传）')).join('；'),'');
  }
  else if(state.groups.length)lines.push('## 其他问题','');
  for(const [i,q] of qs.entries())questionMarkdown(lines,q,(q.number||String(i+1))+'. ',label);
 }
 return lines.join('\n');
}
function questionMarkdown(lines,q,prefix,label){
  // A part is one block: its questions keep their own lines (docs/tasks/039-prep-parts.md).
  if(!q.number&&q.text.includes('\n'))lines.push('### '+q.text.split('\n')[0],...q.text.split('\n').slice(1).map(l=>'### '+l),'');
  else lines.push('### '+prefix+q.text.replace(/\n+/g,' '),'');
  if(q.notes?.length)lines.push(...q.notes.map(n=>'> '+n.replace(/\n+/g,' ')),'');
  // Only what is there: no "未作答" or "还没有答案" reminders.
  const marks=[q.final?label.final:'',q.origin==='manual'?'我添加的题目':''].filter(Boolean);
  if(marks.length)lines.push(marks.join(' · '),'');
  if(!q.answer.paragraphs.length)return;
  lines.push('#### Answer','',...q.answer.paragraphs.flatMap(p=>[p.english,'']));
  lines.push('#### 中文对照','',...q.answer.paragraphs.flatMap(p=>[p.chinese||'（无中文）','']));
  if(q.evidence.length)lines.push('#### 依据（AI 起草时使用）','',...q.evidence.map(e=>'- '+e.source+(e.pageIndex!==null&&e.pageIndex!==undefined?' · 第 '+(e.pageIndex+1)+' 页':'')+(e.use?'：'+e.use:'')),'');
}
