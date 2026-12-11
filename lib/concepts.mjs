// Concept index across weeks and courses (docs/tasks/011-concept-index.md).
//
// Entries (people, concepts, texts, themes) live in data/concepts.json:
//   {schema:1, entries, relations, manualHits, hidden, dismissedTerms}
// Places where an entry occurs are never stored: they are found again on every read, by matching
// the entry's name and aliases word for word in the week's ORIGINAL text only (courseware page
// text, reference text, classroom transcript paragraphs). AI guides, Deep Dive, translations and
// image descriptions are never searched, so AI output can never prove that a week covered something.
// Passages the user files under an entry ("manual hits") are anchored by their own words and found
// again after re-parsing; when the words are gone the hit is kept and marked lost.
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {json,save} from './core.mjs';
import {contentHash,BLOCK_SCHEMA} from './materials.mjs';
import {sourcePath} from './storage.mjs';
import {readingIndex,hydrateReading,readingBlock} from './reading-index.mjs';
import {loadTranscript} from './transcript.mjs';
import {weeklyTerminology} from './terminology.mjs';
import {readReferenceTerms} from './reference-terms.mjs';
import {termText} from './ppt-review.mjs';
import {plainInlineMath} from './inline-math.mjs';

export const ENTRY_TYPES=['person','concept','text','theme'];
export const RELATION_KINDS=['related','author','contrast','influence','theme'];
export const HIT_KINDS=['ppt','reading','session'];
const SCHEMA=1,MAX_ALIASES=30,EXCERPT=90;
const NOISE_KINDS=new Set(['header','footer','page_number','discarded']);

const file=data=>path.join(data,'concepts.json');
const empty=()=>({schema:SCHEMA,entries:[],relations:[],manualHits:[],hidden:[],dismissedTerms:[]});
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const newId=prefix=>prefix+randomUUID().replace(/-/g,'').slice(0,12);
const now=()=>new Date().toISOString();

/** Reads the index; a missing or unreadable file is an empty index (old data needs no migration). */
export async function readConcepts(data){
 const value=await json(file(data),null),store=empty();
 if(value&&typeof value==='object')for(const key of Object.keys(store))if(key!=='schema'&&Array.isArray(value[key]))store[key]=value[key];
 return store;
}
let queue=Promise.resolve();
/** Runs one read-change-write at a time, so concurrent requests never overwrite each other. */
export function mutate(data,change){
 const run=queue.then(async()=>{const store=await readConcepts(data);const result=await change(store);await save(file(data),store);return result;});
 queue=run.catch(()=>{});return run;
}

// ---------------------------------------------------------------- matching

// Raised and lowered characters (a note number shown as ¹, lib/inline-math.mjs) are kept as they are:
// NFKC would turn "era.¹" into "era.1" in excerpts. They never join a word, so "uncanny¹" is found.
const RAISED=/[\u00b2\u00b3\u00b9\u02b0-\u02b8\u1d2c-\u1d6a\u1d9b-\u1dbf\u2070-\u209f\u2c7c]/;
const nfkc=s=>s.replace(/[^\u00b2\u00b3\u00b9\u02b0-\u02b8\u1d2c-\u1d6a\u1d9b-\u1dbf\u2070-\u209f\u2c7c]+/g,m=>m.normalize('NFKC'));   // runs, so accents still join
/** Same normalisation as the reading index, but keeps letter case and raised characters. */
const norm=s=>nfkc(String(s??'')).replace(/[\u00ad\u200b]/g,'').replace(/\s+/g,' ');
const CJK=/[぀-ヿ㐀-鿿豈-﫿가-힯]/;
const wordChar=c=>!!c&&!RAISED.test(c)&&/[\p{L}\p{N}]/u.test(c);
function lowerSameLength(text){const lower=text.toLowerCase();return lower.length===text.length?lower:[...text].map(c=>{const l=c.toLowerCase();return l.length===c.length?l:c;}).join('');}

/**
 * How one name or alias is matched: Chinese/Japanese/Korean text as a plain substring; other text on
 * word boundaries, ignoring case, except capitalised names of people and texts (so "Said" never
 * matches the verb "said").
 */
export function needleOf(alias,type){
 const text=norm(alias).trim(),cjk=CJK.test(text),caseSensitive=!cjk&&(type==='person'||type==='text')&&/\p{Lu}/u.test(text);
 return {alias:text,cjk,caseSensitive,key:caseSensitive?text:lowerSameLength(text)};
}
const needleKey=n=>(n.caseSensitive?'C':'i')+(n.cjk?'z':'w')+':'+n.key;
export function entryNeedles(entry){
 if(entry.type==='theme')return [];   // themes are abstract: only filed passages and relations
 const seen=new Set(),out=[];
 for(const alias of [entry.name,...(entry.aliases||[])]){const n=needleOf(alias,entry.type);if(n.key.length<(n.cjk?1:2)||seen.has(needleKey(n)))continue;seen.add(needleKey(n));out.push(n);}
 return out;
}
/** Start offsets of every match of the needle in the text (text and lower have the same length). */
export function findAll(text,lower,needle){
 const hay=needle.caseSensitive?text:lower,out=[];let i=hay.indexOf(needle.key);
 while(i>=0){const end=i+needle.key.length;if(needle.cjk||!wordChar(hay[i-1])&&!wordChar(hay[end]))out.push(i);i=hay.indexOf(needle.key,i+1);}
 return out;
}
function excerpt(text,at,length){
 const start=Math.max(0,at-EXCERPT),end=Math.min(text.length,at+length+EXCERPT);
 return (start>0?'…':'')+text.slice(start,end).trim()+(end<text.length?'…':'');
}

// ---------------------------------------------------------------- a week's original text

function parsedFile(dir,name){
 const root=path.resolve(dir,'Parsed'),target=path.resolve(root,String(name)),relative=path.relative(root,target);
 if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw Error('解析结果路径无效。');
 return target;
}
async function stamp(target){try{const s=await stat(target);return s.size+':'+s.mtimeMs;}catch{return '-';}}
/** Changes whenever a material, its parsed text or a transcript changes. */
async function weekKey(p,dir){
 const parts=[];
 for(const f of p.files||[]){
  parts.push([f.id,f.role,f.stored,f.parsed,f.externalAnalysis,f.sha256,f.sessionId]);
  try{parts.push(await stamp(sourcePath(dir,f.stored)));}catch{parts.push('-');}
  for(const name of [f.parsed,f.externalAnalysis])if(name)try{parts.push(await stamp(parsedFile(dir,name)));}catch{parts.push('-');}
  if(f.role==='reading')parts.push(await stamp(path.join(dir,'Parsed',f.id,'reference-terms.json')));
 }
 for(const s of p.sessions||[]){
  const folder=path.join(dir,'Output','Sessions',String(s.id));
  parts.push([s.id,s.title,s.generation,s.srtId],await stamp(path.join(folder,'Transcript_Reader.json')),await stamp(path.join(folder,'Class_Script_Bilingual.md')));
 }
 return contentHash(JSON.stringify(parts));
}
async function pptUnits(dir,f){
 if(f.externalAnalysis){
  const report=await json(parsedFile(dir,f.externalAnalysis),null);
  // A report made from an earlier version of the original is not this original's text:
  // fall back to the parsed blocks below.
  if(Array.isArray(report?.pages)&&report.source?.sha256===contentHash(await readFile(sourcePath(dir,f.stored))))return report.pages.filter(pg=>Number.isInteger(pg?.page)).map(pg=>({kind:'ppt',sourceId:f.id,source:f.name,page:pg.page,loc:'p'+pg.page,text:(pg.originalText||[]).map(b=>b?.text).filter(t=>typeof t==='string').join('\n')}));
 }
 if(f.parsed&&/\.json$/i.test(f.parsed)){
  const doc=await json(parsedFile(dir,f.parsed),null);
  if(doc?.schema!==BLOCK_SCHEMA||!Array.isArray(doc.blocks))return [];
  const pages=new Map();
  for(const b of doc.blocks){
   // Same filter as the reading index: drops AI status lines, uncertainty notes and image descriptions.
   const block=b&&readingBlock(b,doc.provenance);
   if(!block||block.evidenceKind!=='original'||block.pageIndex===null||/^\[(?:AI PDF recovery status|Uncertainty)\]/.test(block.text))continue;
   pages.set(block.pageIndex,(pages.get(block.pageIndex)||'')+block.text+'\n');
  }
  return [...pages].sort((a,b)=>a[0]-b[0]).map(([index,text])=>({kind:'ppt',sourceId:f.id,source:f.name,page:index+1,loc:'p'+(index+1),text}));
 }
 return [];
}
async function readingUnits(p,dir,failed){
 if(!(p.files||[]).some(f=>f.role==='reading'))return {units:[],index:null};
 let index;try{index=await readingIndex(p,dir);}catch{for(const f of p.files.filter(f=>f.role==='reading'))failed.add('reading|'+f.id);failed.retry=true;return {units:[],index:null};}
 const units=[];
 // Not parsed yet, or its parse no longer matches the original: filed passages wait, they are not "changed".
 for(const source of index.sources)if(!source.available)failed.add('reading|'+source.sourceId);
 for(const unit of index.units){
  if(unit.evidenceKind!=='original'||NOISE_KINDS.has(unit.kind))continue;
  try{const r=hydrateReading(index,unit);units.push({kind:'reading',sourceId:r.sourceId,source:r.source,pageIndex:r.pageIndex,printedPage:r.printedPage,loc:unit.key,text:plainInlineMath(r.text)});}catch{failed.add('reading|'+unit.sourceId);failed.retry=true;}
 }
 return {units,index};
}
async function sessionUnits(p,dir,failed){
 const units=[];
 for(const s of p.sessions||[]){
  if(!s.generation)continue;
  // A transcript whose subtitles changed is not current text; that is "changed", not a read failure.
  let timeline;try{timeline=await loadTranscript(dir,s,p.files||[],s.generation);}catch(e){if(e.code&&e.code!=='ENOENT'){failed.add('session|'+s.id);failed.retry=true;}continue;}
  for(const para of timeline.paragraphs)units.push({kind:'session',sourceId:s.id,source:s.title,sessionId:s.id,session:s.title,atMs:para.startMs,endMs:para.endMs,speaker:para.speaker,loc:'t'+para.startMs,text:para.english});
 }
 return units;
}
/** Glossary terms of the week that were checked against its originals (courseware and references). */
async function weekTerms(p,dir,index){
 const terms=[];
 try{for(const t of await weeklyTerminology(p,dir))terms.push({english:t.english,chinese:t.chinese});}catch{/* unreadable report: no terms */}
 for(const source of index?.sources||[]){
  if(!source.available)continue;
  const saved=await readReferenceTerms(dir,source.sourceId,source).catch(()=>null);
  if(saved?.current)for(const t of saved.terms)if(t?.english&&t?.chinese)terms.push({english:t.english,chinese:t.chinese});
 }
 return terms;
}

const weekCache=new Map();
/**
 * The week's original text as units, joined once for fast searching, plus its checked glossary terms.
 * Sources that cannot be read are listed in `failed` (filed passages there show as unavailable, not
 * as changed); after an unexpected read error the week is not cached, so the next read tries again.
 */
async function buildWeek(p,dir){
 const key=await weekKey(p,dir),cached=weekCache.get(p.id);
 if(cached?.key===key)return cached;
 const units=[],failed=new Set();
 for(const f of (p.files||[]).filter(f=>f.role==='ppt'))try{units.push(...await pptUnits(dir,f));}catch{failed.add('ppt|'+f.id);failed.retry=true;}
 const reading=await readingUnits(p,dir,failed);units.push(...reading.units);
 units.push(...await sessionUnits(p,dir,failed));
 for(const u of units)u.text=norm(u.text);
 const starts=[];let text='';
 for(const u of units){starts.push(text.length);text+=u.text+'\n\u0000\n';}
 const week={key,units,starts,text,lower:lowerSameLength(text),needleHits:new Map(),failed,terms:await weekTerms(p,dir,reading.index)};
 if(failed.retry)weekCache.delete(p.id);else weekCache.set(p.id,week);
 return week;
}
function unitAt(week,position){let lo=0,hi=week.starts.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(week.starts[mid]<=position)lo=mid;else hi=mid-1;}return lo;}
function needleMatches(week,needle){
 const k=needleKey(needle);
 if(!week.needleHits.has(k))week.needleHits.set(k,findAll(week.text,week.lower,needle).map(pos=>{const unit=unitAt(week,pos);return {unit,at:pos-week.starts[unit]};}));
 return week.needleHits.get(k);
}

// ---------------------------------------------------------------- index (read side)

/**
 * weeks: [{project, dir, unavailable?}] for every week; courses: the course list.
 * Returns everything the views need. Weeks that cannot be read right now are listed in `skipped`.
 */
export async function conceptIndex({data,weeks,courses}){
 const courseName=new Map(courses.map(c=>[c.id,c.name])),meta=new Map(),built=new Map(),skipped=[];
 for(const {project:p,dir,unavailable} of weeks){
  meta.set(p.id,{projectId:p.id,weekName:p.name,courseId:p.courseId||null,course:courseName.get(p.courseId)||null,week:Number.isInteger(p.week)?p.week:null,created:p.created||''});
  if(unavailable){skipped.push({projectId:p.id,name:p.name,reason:unavailable});continue;}
  try{built.set(p.id,await buildWeek(p,dir));}catch(e){skipped.push({projectId:p.id,name:p.name,reason:'读取原文失败'});}
 }
 for(const id of weekCache.keys())if(!meta.has(id))weekCache.delete(id);
 // Read the entries last, after changes already queued (e.g. an entry being created) are written.
 await queue;
 const store=await readConcepts(data);
 return {store,meta,built,skipped,courses};
}
function placeOf(unit){
 const out={kind:unit.kind,sourceId:unit.sourceId,source:unit.source};
 for(const k of ['page','pageIndex','printedPage','sessionId','session','atMs','endMs','speaker'])if(unit[k]!==undefined&&unit[k]!==null)out[k]=unit[k];
 return out;
}
/** Automatic places of one entry: one per unit (page, reference passage or transcript paragraph). */
function autoHits(index,entry){
 const needles=entryNeedles(entry),hidden=new Set(index.store.hidden.filter(h=>h.entryId===entry.id).map(h=>h.key)),out=[];
 if(!needles.length)return out;
 for(const [projectId,week] of index.built){
  // Overlapping matches ("Jacques Lacan" and its alias "Lacan") count once; the longest wins.
  const ranges=new Map();
  for(const needle of needles)for(const m of needleMatches(week,needle)){if(!ranges.has(m.unit))ranges.set(m.unit,[]);ranges.get(m.unit).push({at:m.at,end:m.at+needle.key.length});}
  const byUnit=new Map();
  for(const [i,list] of ranges){
   list.sort((a,b)=>a.at-b.at||b.end-a.end);
   const kept=[];for(const r of list)if(!kept.length||r.at>=kept.at(-1).end)kept.push(r);
   const first=kept[0];byUnit.set(i,{count:kept.length,at:first.at,length:first.end-first.at,matched:week.units[i].text.slice(first.at,first.end)});
  }
  for(const [i,h] of byUnit){
   const unit=week.units[i],key=[projectId,unit.kind,unit.sourceId,unit.loc].join('|');
   out.push({key,...index.meta.get(projectId),...placeOf(unit),matched:h.matched,count:h.count,excerpt:excerpt(unit.text,h.at,h.length),origin:'auto',hidden:hidden.has(key)});
  }
 }
 return out;
}
function distance(unit,anchor){
 if(unit.kind==='session')return Math.abs((unit.atMs||0)-(anchor.atMs||0));
 const a=unit.kind==='ppt'?unit.page:unit.pageIndex,b=unit.kind==='ppt'?anchor.page:anchor.pageIndex;
 return Number.isInteger(a)&&Number.isInteger(b)?Math.abs(a-b):1e9;
}
// Reading text is searched as the reader shows it (simple LaTeX such as a note number as ¹, lib/inline-math.mjs);
// a passage filed while the reader still showed the LaTeX is read the same way.
const quoteOf=anchor=>norm(anchor.kind==='reading'?plainInlineMath(anchor.quote):anchor.quote).trim();
/** Finds a filed passage again: same place → found; elsewhere in the same material → moved; gone → lost. */
function locate(week,anchor){
 const quote=quoteOf(anchor),candidates=week.units.filter(u=>u.kind===anchor.kind&&u.sourceId===anchor.sourceId&&u.text.includes(quote));
 if(!candidates.length)return null;
 const same=candidates.find(u=>u.loc===anchor.loc);
 if(same)return {unit:same,status:'found'};
 return {unit:candidates.sort((a,b)=>distance(a,anchor)-distance(b,anchor))[0],status:'moved'};
}
function manualHits(index,entryId){
 return index.store.manualHits.filter(h=>h.entryId===entryId).map(h=>{
  const {created:_weekCreated,...week0}=index.meta.get(h.projectId)||{projectId:h.projectId};
  const base={...week0,id:h.id,projectId:h.projectId,anchor:h.anchor,created:h.created,origin:'manual'};
  if(!index.meta.has(h.projectId))return {...base,status:'lost',reason:'这一周已删除'};
  const week=index.built.get(h.projectId);
  if(!week)return {...base,status:'unavailable',reason:'这一周暂时读不到'};
  const found=locate(week,h.anchor);
  if(!found&&week.failed.has(h.anchor.kind+'|'+h.anchor.sourceId))return {...base,status:'unavailable',reason:'这份材料暂时读不到'};
  if(!found)return {...base,status:'lost',reason:'原文已变化'};
  return {...base,...placeOf(found.unit),status:found.status,excerpt:excerpt(found.unit.text,found.unit.text.indexOf(quoteOf(h.anchor)),quoteOf(h.anchor).length)};
 });
}
const live=h=>h.status==='found'||h.status==='moved';
const placeKey=h=>[h.projectId,h.kind,h.sourceId,h.page??h.pageIndex??h.atMs].join('|');
function stats(index,entry){
 // A filed passage on a page or paragraph that already has an automatic place is the same place.
 const auto=autoHits(index,entry).filter(h=>!h.hidden),seen=new Set(auto.map(placeKey));
 const manual=manualHits(index,entry.id).filter(live).filter(h=>!seen.has(placeKey(h))&&seen.add(placeKey(h))),places=[...auto,...manual];
 const weeks=new Set(places.map(h=>h.projectId)),courses=new Set(places.map(h=>h.courseId).filter(Boolean));
 return {hits:places.length,weeks:weeks.size,courses:courses.size,crossCourse:courses.size>1,courseIds:[...courses],places};
}
const summary=e=>({id:e.id,type:e.type,name:e.name,chinese:e.chinese||''});
function publicEntry(e){const {mergedFrom,termKey,...rest}=e;return {...rest,aliases:e.aliases||[]};}

export function listView(index){
 const entries=index.store.entries.map(e=>{const {places,...s}=stats(index,e);return {...publicEntry(e),...s};});
 entries.sort((a,b)=>b.weeks-a.weeks||a.name.localeCompare(b.name));
 return {entries,relations:index.store.relations,skippedWeeks:index.skipped};
}
export function entryWithStats(index,id){
 const e=index.store.entries.find(e=>e.id===id);if(!e)throw fail('条目不存在。',404);
 const {places,...s}=stats(index,e);return {...publicEntry(e),...s};
}
const order=(a,b)=>(a.course||'￿').localeCompare(b.course||'￿')||(a.week??999)-(b.week??999)||String(a.created||'').localeCompare(String(b.created||''))||(a.page??a.pageIndex??a.atMs??0)-(b.page??b.pageIndex??b.atMs??0);
export function entryView(index,id){
 const entry=index.store.entries.find(e=>e.id===id);if(!entry)throw fail('条目不存在。',404);
 const auto=autoHits(index,entry).sort(order),byId=new Map(index.store.entries.map(e=>[e.id,e]));
 const relations=index.store.relations.filter(r=>r.from===id||r.to===id).map(r=>{const other=byId.get(r.from===id?r.to:r.from);return {...r,direction:r.from===id?'out':'in',other:other?summary(other):null};});
 return {entry:publicEntry(entry),hits:auto.filter(h=>!h.hidden),hidden:auto.filter(h=>h.hidden),manual:manualHits(index,id).sort(order),relations,mergedFrom:(entry.mergedFrom||[]).map(m=>({id:m.entry.id,name:m.entry.name,type:m.entry.type})),skippedWeeks:index.skipped};
}
function weekCounts(index,entry){const counts=new Map();for(const h of stats(index,entry).places)counts.set(h.projectId,(counts.get(h.projectId)||0)+1);return counts;}
/** Entries in this week that also occur in some other week ("另见"). */
export function weekView(index,projectId){
 if(!index.meta.has(projectId))throw fail('这一周不存在。',404);
 const entries=[];
 for(const e of index.store.entries){
  const counts=weekCounts(index,e);if(!counts.has(projectId)||counts.size<2)continue;
  const elsewhere=[...counts].filter(([id])=>id!==projectId).map(([id,count])=>({...index.meta.get(id),count})).sort(order);
  entries.push({entry:summary(e),here:counts.get(projectId),elsewhere});
 }
 entries.sort((a,b)=>b.elsewhere.length-a.elsewhere.length||a.entry.name.localeCompare(b.entry.name));
 return {projectId,entries,skippedWeeks:index.skipped};
}
/** Entries that occur in two or more weeks of one course, as entry × week counts. */
export function courseView(index,courseId){
 const course=index.courses.find(c=>c.id===courseId);if(!course)throw fail('课程不存在。',404);
 const weeks=[...index.meta.values()].filter(m=>m.courseId===courseId).sort((a,b)=>(a.week??999)-(b.week??999)||a.created.localeCompare(b.created));
 const ids=new Set(weeks.map(w=>w.projectId)),rows=[];
 for(const e of index.store.entries){
  const cells={};for(const [id,count] of weekCounts(index,e))if(ids.has(id))cells[id]=count;
  if(Object.keys(cells).length>=2)rows.push({entry:summary(e),cells});
 }
 rows.sort((a,b)=>Object.keys(b.cells).length-Object.keys(a.cells).length||a.entry.name.localeCompare(b.entry.name));
 return {course:{id:course.id,name:course.name},weeks:weeks.map(w=>({id:w.projectId,name:w.weekName,week:w.week})),rows,skippedWeeks:index.skipped};
}

// ---------------------------------------------------------------- changes (write side)

function cleanText(value,label,max,{required=false,multiline=false}={}){
 if(value===undefined||value===null){if(required)throw fail(`请填写${label}。`);return '';}
 if(typeof value!=='string')throw fail(`${label}应为文字。`);
 const text=nfkc(value).trim();   // raised characters (a note number ¹) kept, as in matching
 if(required&&!text)throw fail(`请填写${label}。`);
 if(text.length>max)throw fail(`${label}最多 ${max} 个字符。`);
 if(!multiline&&/[\r\n\x00-\x1f]/.test(text))throw fail(`${label}不能换行。`);
 return text;
}
function cleanAliases(value,name){
 if(value===undefined||value===null)return [];
 if(!Array.isArray(value))throw fail('别名应为列表。');
 const seen=new Set([termText(name)]),out=[];
 for(const v of value){const a=cleanText(v,'别名',120);if(!a||seen.has(termText(a)))continue;seen.add(termText(a));out.push(a);}
 if(out.length>MAX_ALIASES)throw fail(`别名最多 ${MAX_ALIASES} 个。`);
 return out;
}
/** A name or alias belongs to one entry only (ignoring case and spacing). */
function checkNames(store,names,exceptId){
 for(const n of names){
  const key=termText(n),owner=store.entries.find(e=>e.id!==exceptId&&[e.name,...(e.aliases||[])].some(a=>termText(a)===key));
  if(owner)throw fail(`「${n}」已经是条目「${owner.name}」的名称或别名。`);
 }
}
function entryFields(input,{partial=false,current={}}={}){
 const out={};
 if(!partial||input.type!==undefined){if(!ENTRY_TYPES.includes(input.type))throw fail('条目类型应为人物、概念、文本或主题。');out.type=input.type;}
 if(!partial||input.name!==undefined)out.name=cleanText(input.name,'名称',120,{required:true});
 if(!partial||input.aliases!==undefined)out.aliases=cleanAliases(input.aliases,out.name??current.name);
 else if(out.name)out.aliases=(current.aliases||[]).filter(a=>termText(a)!==termText(out.name));
 if(!partial||input.chinese!==undefined)out.chinese=cleanText(input.chinese,'中文译法',120);
 if(!partial||input.note!==undefined)out.note=cleanText(input.note,'我的说明',5000,{multiline:true});
 return out;
}
/** Every name an entry stands for, including entries merged into it (for glossary seeding). */
function allNames(entry){return [entry.name,...(entry.aliases||[]),entry.termKey||'',...(entry.mergedFrom||[]).flatMap(m=>allNames(m.entry))].map(termText).filter(Boolean);}
const must=(store,id)=>{const e=store.entries.find(e=>e.id===id);if(!e)throw fail('条目不存在。',404);return e;};

export function createEntry(data,input){
 return mutate(data,store=>{
  const fields=entryFields(input||{});checkNames(store,[fields.name,...fields.aliases]);
  const entry={id:newId('k_'),...fields,origin:'manual',created:now(),updated:now()};
  store.entries.push(entry);return entry;
 });
}
export function updateEntry(data,id,input){
 return mutate(data,store=>{
  const entry=must(store,id),fields=entryFields(input||{},{partial:true,current:entry});
  checkNames(store,[fields.name??entry.name,...(fields.aliases??entry.aliases??[])],id);
  Object.assign(entry,fields,{updated:now()});return entry;
 });
}
export async function deletePlan(data,id){
 const store=await readConcepts(data),entry=must(store,id);
 return {id,name:entry.name,relations:store.relations.filter(r=>r.from===id||r.to===id).length,manualHits:store.manualHits.filter(h=>h.entryId===id).length,mergedFrom:(entry.mergedFrom||[]).length,keeps:'原文、译文、笔记和其他条目不受影响。'};
}
export function deleteEntry(data,id,{confirm}={}){
 if(confirm!==true)throw fail('请先查看删除影响，再确认删除。');
 return mutate(data,store=>{
  const entry=must(store,id);
  // A deleted entry is never created again from the glossaries.
  const names=allNames(entry);
  store.dismissedTerms=[...new Set([...store.dismissedTerms,...names])];
  store.entries=store.entries.filter(e=>e.id!==id);
  store.relations=store.relations.filter(r=>r.from!==id&&r.to!==id);
  store.manualHits=store.manualHits.filter(h=>h.entryId!==id);
  store.hidden=store.hidden.filter(h=>h.entryId!==id);
  return {deleted:id};
 });
}
/** Folds `fromId` into `id`; everything needed to split it out again is kept on the target. */
export function mergeEntries(data,id,fromId){
 return mutate(data,store=>{
  if(id===fromId)throw fail('不能和自己合并。');
  const target=must(store,id),from=must(store,fromId),have=new Set([target.name,...(target.aliases||[])].map(termText));
  const addedAliases=[from.name,...(from.aliases||[])].filter(a=>!have.has(termText(a)));
  if((target.aliases||[]).length+addedAliases.length>MAX_ALIASES)throw fail(`合并后别名会超过 ${MAX_ALIASES} 个，请先删掉一些别名。`);
  const removedRelations=store.relations.filter(r=>(r.from===fromId&&r.to===id)||(r.from===id&&r.to===fromId));
  store.relations=store.relations.filter(r=>!removedRelations.includes(r));
  const moved=[];for(const r of store.relations){if(r.from===fromId){moved.push({id:r.id,end:'from'});r.from=id;}if(r.to===fromId){moved.push({id:r.id,end:'to'});r.to=id;}}
  const hits=store.manualHits.filter(h=>h.entryId===fromId).map(h=>{h.entryId=id;return h.id;});
  const hidden=store.hidden.filter(h=>h.entryId===fromId).map(h=>{h.entryId=id;return h.key;});
  // A moved relation that now duplicates an existing one is set aside and comes back on split.
  const seenRel=new Set();for(const r of [...store.relations]){const k=[r.from,r.to,r.kind].join('|');if(seenRel.has(k)){removedRelations.push(r);store.relations=store.relations.filter(x=>x!==r);}else seenRel.add(k);}
  target.aliases=[...(target.aliases||[]),...addedAliases];
  target.mergedFrom=[...(target.mergedFrom||[]),{entry:from,addedAliases,removedRelations,moved,hits,hidden,at:now()}];
  target.updated=now();
  store.entries=store.entries.filter(e=>e.id!==fromId);
  return target;
 });
}
export function splitEntry(data,id,fromId){
 return mutate(data,store=>{
  const target=must(store,id),record=(target.mergedFrom||[]).find(m=>m.entry.id===fromId);
  if(!record)throw fail('这个条目没有并入过该条目。');
  const added=new Set(record.addedAliases.map(termText));
  target.aliases=(target.aliases||[]).filter(a=>!added.has(termText(a)));
  checkNames(store,[record.entry.name,...(record.entry.aliases||[])]);
  store.relations.push(...record.removedRelations.filter(r=>!store.relations.some(x=>x.id===r.id)));
  for(const {id:rid,end} of record.moved){const r=store.relations.find(r=>r.id===rid);if(r&&r[end]===id)r[end]=fromId;}
  for(const h of store.manualHits)if(record.hits.includes(h.id)&&h.entryId===id)h.entryId=fromId;
  for(const h of store.hidden)if(record.hidden.includes(h.key)&&h.entryId===id)h.entryId=fromId;
  target.mergedFrom=target.mergedFrom.filter(m=>m!==record);target.updated=now();
  store.entries.push(record.entry);
  return record.entry;
 });
}
export function setHidden(data,id,key,hidden){
 if(typeof key!=='string'||!key||key.length>1000)throw fail('缺少要隐藏的位置。');
 return mutate(data,store=>{
  must(store,id);store.hidden=store.hidden.filter(h=>!(h.entryId===id&&h.key===key));
  if(hidden!==false)store.hidden.push({entryId:id,key,at:now()});
  return {entryId:id,key,hidden:hidden!==false};
 });
}
function cleanAnchor(anchor){
 if(!anchor||typeof anchor!=='object'||!HIT_KINDS.includes(anchor.kind))throw fail('位置类型应为课件、参考文献或课堂。');
 if(typeof anchor.sourceId!=='string'||!anchor.sourceId)throw fail('缺少材料或课堂。');
 const quote=cleanText(anchor.quote,'原文',2000,{required:true,multiline:true});
 if(quote.length<2)throw fail('请至少选中两个字。');
 const out={kind:anchor.kind,sourceId:anchor.sourceId,quote};
 for(const k of ['page','pageIndex','atMs'])if(Number.isInteger(anchor[k])&&anchor[k]>=0)out[k]=anchor[k];
 return out;
}
/** Files a passage under an entry; the passage must be in the week's original text right now. */
export async function fileHit(data,index,id,projectId,input){
 const anchor=cleanAnchor(input);
 if(!index.meta.has(projectId))throw fail('这一周不存在。',404);
 const week=index.built.get(projectId);if(!week)throw fail('这一周暂时读不到，请稍后再试。');
 const found=locate(week,{...anchor,loc:null});
 if(!found)throw fail('在这份材料的原文里找不到这段文字（译文和 AI 内容不能归到条目）。');
 anchor.loc=found.unit.loc;for(const k of ['page','pageIndex','atMs'])if(found.unit[k]!==undefined)anchor[k]=found.unit[k];
 return mutate(data,store=>{must(store,id);const hit={id:newId('h_'),entryId:id,projectId,anchor,created:now()};store.manualHits.push(hit);return hit;});
}
export function deleteHit(data,id,hitId,{confirm}={}){
 if(confirm!==true)throw fail('请确认后再移除这处位置。');
 return mutate(data,store=>{
  if(!store.manualHits.some(h=>h.id===hitId&&h.entryId===id))throw fail('这处位置不存在。',404);
  store.manualHits=store.manualHits.filter(h=>h.id!==hitId);return {deleted:hitId};
 });
}
export function addRelation(data,input){
 const {from,to,kind}=input||{},note=cleanText(input?.note,'说明',500);
 if(!RELATION_KINDS.includes(kind))throw fail('关系类型应为相关、提出者或作者、对照或反驳、影响或继承、属于主题。');
 if(from===to)throw fail('不能和自己建立关系。');
 return mutate(data,store=>{
  must(store,from);must(store,to);
  if(store.relations.some(r=>r.from===from&&r.to===to&&r.kind===kind))throw fail('已经有这条关系。');
  const relation={id:newId('r_'),from,to,kind,note,origin:'manual',created:now()};store.relations.push(relation);return relation;
 });
}
export function deleteRelation(data,relationId,{confirm}={}){
 if(confirm!==true)throw fail('请确认后再删除这条关系。');
 return mutate(data,store=>{
  if(!store.relations.some(r=>r.id===relationId))throw fail('关系不存在。',404);
  store.relations=store.relations.filter(r=>r.id!==relationId);return {deleted:relationId};
 });
}
/**
 * Creates a concept entry for every checked glossary term that occurs in the glossaries of two or
 * more weeks, unless it is already an entry's name or alias, or the user deleted it before.
 */
export async function seedFromGlossaries(data,index){
 const groups=new Map(),created=[...index.meta.values()].sort((a,b)=>a.created.localeCompare(b.created));
 for(const {projectId} of created){
  const week=index.built.get(projectId);if(!week)continue;
  for(const t of week.terms){const key=termText(t.english);if(key.length<2)continue;if(!groups.has(key))groups.set(key,{term:t,weeks:new Set()});groups.get(key).weeks.add(projectId);}
 }
 const candidates=[...groups].filter(([,g])=>g.weeks.size>=2);
 const taken=s=>new Set([...s.dismissedTerms,...s.entries.flatMap(allNames)]);
 if(!candidates.some(([key])=>!taken(index.store).has(key)))return [];
 return mutate(data,store=>{
  const used=taken(store),added=[];
  for(const [key,{term}] of candidates){
   if(used.has(key))continue;used.add(key);
   const entry={id:newId('k_'),type:'concept',name:term.english.trim(),aliases:[],chinese:term.chinese.trim(),note:'',origin:'term',termKey:key,created:now(),updated:now()};
   store.entries.push(entry);added.push(entry);
  }
  return added;
 });
}
