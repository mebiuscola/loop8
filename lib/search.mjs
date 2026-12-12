// Global search (card 026): one query over every week's reference originals and translations,
// classroom transcripts (or the subtitles of a class without a transcript yet) and my notes.
// Read only: no model is called, no material, translation, transcript or note is changed, and no
// file paths are returned (the reading index cache may be refreshed, as when a reading page opens).
// Each week's searchable text is cached and read again when any file it comes from changes
// (size and modification time), or when the week's project record changes.
import path from 'node:path';
import {readFile,stat} from 'node:fs/promises';
import {parseSrt} from './core.mjs';
import {contentHash} from './materials.mjs';
import {sourcePath} from './storage.mjs';
import {outputPath} from './outputs.mjs';
import {referenceProgress} from './reference-study.mjs';
import {loadTranscript,timeMs} from './transcript.mjs';
import {readNotes,notesFile,noteWhere} from './notes.mjs';

export const SEARCH_GROUPS=['reading','transcript','notes'];
const MAX_QUERY=200,MAX_TERMS=8,SNIPPET=70,DEFAULT_LIMIT=20,MAX_LIMIT=500;

// ---------------------------------------------------------------- matching

/**
 * Folds text for matching without changing its length, so a match found in the folded text is at
 * the same place in the original: letter case and accents are ignored (É → e), full-width forms
 * become plain (Ａ → a), every space becomes one plain space. A character that would fold into
 * more or fewer characters (ﬁ, İ) is kept as it is.
 */
export function fold(text){
 const s=String(text??'');let out='';
 for(let i=0;i<s.length;i++){
  const c=s[i],code=c.charCodeAt(0);
  if(code>=0xd800&&code<=0xdfff){out+=c;continue;}   // half of a pair: kept
  if(/\s/.test(c)){out+=' ';continue;}
  if(code<0x80){out+=c.toLowerCase();continue;}
  const plain=c.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
  out+=plain.length===1?plain:(c.toLowerCase().length===1?c.toLowerCase():c);
 }
 return out;
}

/** The query as terms: words split at spaces, "quoted phrases" kept whole. Folded. */
export function queryTerms(query){
 if(typeof query!=='string')throw Error('请输入要搜索的文字。');
 const q=query.trim();
 if(!q)throw Error('请输入要搜索的文字。');
 if(q.length>MAX_QUERY)throw Error('搜索文字不能超过 '+MAX_QUERY+' 个字符。');
 const terms=[];
 for(const m of q.matchAll(/"([^"]+)"|(\S+)/g)){
  const t=fold((m[1]??m[2]).trim()).replace(/ +/g,' ');
  if(t&&!terms.includes(t))terms.push(t);
 }
 if(!terms.length)throw Error('请输入要搜索的文字。');
 return terms.slice(0,MAX_TERMS);
}

/** Every place of every term in one folded text, sorted, without overlaps. */
function marksIn(folded,terms){
 const all=[];
 for(const t of terms)for(let i=folded.indexOf(t);i>=0;i=folded.indexOf(t,i+1))all.push([i,i+t.length]);
 all.sort((a,b)=>a[0]-b[0]||b[1]-a[1]);
 const out=[];for(const m of all)if(!out.length||m[0]>=out.at(-1)[1])out.push(m);
 return out;
}

/** A short piece of the text around the first mark, with the marks inside it (offsets in the piece). */
function snippet(text,marks){
 const first=marks[0]||[0,0];
 let start=Math.max(0,first[0]-SNIPPET),end=Math.min(text.length,first[1]+SNIPPET*2);
 // Start and end at a space where one is near, so words are not cut.
 if(start>0){const sp=text.lastIndexOf(' ',start+12);if(sp>start-12&&sp<first[0])start=sp+1;}
 if(end<text.length){const sp=text.indexOf(' ',end-12);if(sp>=0&&sp<end+12)end=sp;}
 const lead=start>0?'…':'',piece=text.slice(start,end).replace(/\s/g,' ');
 return {text:lead+piece+(end<text.length?'…':''),marks:marks.filter(([a,b])=>a>=start&&b<=end).map(([a,b])=>[a-start+lead.length,b-start+lead.length])};
}

/**
 * Whether an item matches (every term in at least one of its fields) and, if so, the field to show:
 * the first field holding a term, preferring the one holding the most terms.
 */
function matchItem(item,terms){
 const found=item.fields.map(f=>terms.filter(t=>f.folded.includes(t)));
 if(!terms.every(t=>found.some(list=>list.includes(t))))return null;
 let best=0;for(let i=1;i<found.length;i++)if(found[i].length>found[best].length)best=i;
 const field=item.fields[best],marks=marksIn(field.folded,terms);
 return {field:field.name,snippet:snippet(field.text,marks),matched:field.text.slice(marks[0][0],marks[0][1])};
}

// ---------------------------------------------------------------- a week's searchable text

const field=(name,text)=>({name,text:String(text||''),folded:fold(text)});
async function stamp(target){try{const s=await stat(target);return s.size+':'+s.mtimeMs;}catch{return '-';}}
function inside(dir,...parts){
 const root=path.resolve(dir),target=path.resolve(dir,...parts),rel=path.relative(root,target);
 if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw Error('路径无效。');
 return target;
}
/** Changes whenever the project record or a file the search reads changes. */
async function weekKey(p,dir){
 // Task progress is left out (it changes every few seconds while a task runs); only what decides
 // which translations the reading page shows (lib/reading-locate.mjs) is kept.
 const {tasks,...record}=p,taskState=Object.entries(tasks||{}).filter(([k])=>k.startsWith('reference:')).map(([k,t])=>k+'='+t?.status);
 const parts=[JSON.stringify(record),taskState.join(','),await stamp(notesFile(dir)),await stamp(path.join(dir,'Parsed','.pipeline.json'))];
 for(const f of p.files||[]){
  const files=[];
  try{files.push(sourcePath(dir,f.stored));}catch{}
  if(f.role==='reading'){
   try{if(f.parsed)files.push(inside(dir,'Parsed',f.parsed));}catch{}
   for(const name of ['reference-translation.json','page-breaks.json'])try{files.push(inside(dir,'Parsed',f.id,name));}catch{}
   try{files.push(outputPath(dir,p,'reference:'+f.id,'Reference_Reader.json'));}catch{}
  }
  for(const target of files)parts.push(await stamp(target));
 }
 for(const s of p.sessions||[]){
  const folder=path.join(dir,'Output','Sessions',String(s.id));
  parts.push(await stamp(path.join(folder,'Transcript_Reader.json')),await stamp(path.join(folder,'Class_Script_Bilingual.md')));
 }
 return contentHash(parts.join('|'));
}

// An unexpected read error (a file briefly locked, say) marks the week `retry`: its items are used
// for this search but not cached, so the next search reads it again. Expected states (not parsed
// yet, a transcript that no longer matches its subtitles, a damaged notes file) are cached as they are.
const unexpected=(e,state)=>{if(e?.code&&e.code!=='ENOENT')state.retry=true;};
async function readingItems(p,dir,state){
 const out=[];
 for(const file of (p.files||[]).filter(f=>f.role==='reading'&&f.parsed)){
  // The same paragraphs and translations the reading page shows (server.mjs reference-reader).
  const task=p.tasks?.['reference:'+file.id];
  let progress;try{progress=await referenceProgress(p,file,dir,{includeCheckpoint:task?.status!=='cancelled'&&task?.status!=='paused'});}catch(e){unexpected(e,state);continue;}
  for(const para of progress.paragraphs){
   const chinese=para.chinese||para.earlierChinese||'';
   out.push({group:'reading',sourceId:file.id,source:file.name,key:para.key,pageIndex:para.pageIndex,printedPage:para.printedPage||null,
    fields:[field('original',para.english),...(chinese?[field('translation',chinese)]:[])]});
  }
 }
 return out;
}

async function transcriptItems(p,dir,state){
 const out=[];
 for(const s of p.sessions||[]){
  const where={sessionId:s.id,session:s.title,sessionType:s.type};
  let timeline=null;
  if(s.generation)try{timeline=await loadTranscript(dir,s,p.files||[],s.generation);}catch(e){unexpected(e,state);timeline=null;}
  if(timeline){
   for(const para of timeline.paragraphs)out.push({group:'transcript',...where,atMs:para.startMs,endMs:para.endMs,speaker:para.speaker,fields:[field('original',para.english),field('translation',para.chinese)]});
   continue;
  }
  // No transcript yet (or it no longer matches its subtitles): the subtitles of the class, as uploaded or recognised.
  const srt=(p.files||[]).find(f=>f.id===s.srtId&&f.sessionId===s.id&&f.role==='srt');
  if(!srt)continue;
  let cues;try{cues=parseSrt(await readFile(sourcePath(dir,srt.stored),'utf8'));}catch(e){unexpected(e,state);continue;}
  for(const c of cues){let at;try{at=timeMs(c.start);}catch{continue;}out.push({group:'transcript',...where,atMs:at,endMs:null,speaker:null,fields:[field('subtitle',c.text)]});}
 }
 return out;
}

async function noteItems(p,dir,state){
 let notes;try{notes=await readNotes(dir);}catch(e){unexpected(e,state);return [];}
 // gone: the material or class it was written on was deleted; the note then opens for editing.
 const gone=a=>a.sourceId!==undefined?!(p.files||[]).some(f=>f.id===a.sourceId):a.sessionId!==undefined?!(p.sessions||[]).some(s=>s.id===a.sessionId):false;
 return notes.map(n=>({group:'notes',noteId:n.id,anchor:n.anchor,where:noteWhere(p,n),kind:n.kind,gone:gone(n.anchor),sourceRole:(p.files||[]).find(f=>f.id===n.anchor.sourceId)?.role||null,
  fields:[...(n.text?[field('note',n.text)]:[]),...(n.anchor.quote?[field('quote',n.anchor.quote)]:[])]})).filter(i=>i.fields.length);
}

const cache=new Map();
async function weekItems(p,dir){
 const key=await weekKey(p,dir),hit=cache.get(p.id);
 if(hit?.key===key)return hit.items;
 const state={retry:false};
 const items=[...await readingItems(p,dir,state),...await transcriptItems(p,dir,state),...await noteItems(p,dir,state)];
 if(state.retry)cache.delete(p.id);else cache.set(p.id,{key,items});
 return items;
}

// ---------------------------------------------------------------- search

/**
 * weeks: [{project, dir, unavailable?}]; courses: the course list.
 * group: one of SEARCH_GROUPS to search only that group; limit: hits returned per group.
 */
export async function searchAll({weeks,courses,query,group=null,limit=DEFAULT_LIMIT}){
 const terms=queryTerms(query);
 if(group!==null&&!SEARCH_GROUPS.includes(group))throw Error('无效的搜索范围。');
 const max=Math.min(MAX_LIMIT,Math.max(1,Number.isInteger(limit)?limit:DEFAULT_LIMIT));
 const courseName=new Map(courses.map(c=>[c.id,c.name])),courseOrder=new Map(courses.map((c,i)=>[c.id,i]));
 // Courses in their list order, weeks by number, then by creation; weeks not in a course last.
 const ordered=[...weeks].sort((a,b)=>{
  const x=a.project,y=b.project,cx=courseOrder.get(x.courseId)??1e6,cy=courseOrder.get(y.courseId)??1e6;
  return cx-cy||(Number.isInteger(x.week)?x.week:1e6)-(Number.isInteger(y.week)?y.week:1e6)||String(x.created||'').localeCompare(String(y.created||''));
 });
 const groups=new Map((group?[group]:SEARCH_GROUPS).map(id=>[id,{id,total:0,hits:[]}])),skipped=[];
 for(const {project:p,dir,unavailable} of ordered){
  if(unavailable){skipped.push({projectId:p.id,name:p.name,reason:unavailable});continue;}
  let items;try{items=await weekItems(p,dir);}catch{skipped.push({projectId:p.id,name:p.name,reason:'读取失败'});continue;}
  const week={projectId:p.id,weekName:p.name,courseId:p.courseId||null,course:courseName.get(p.courseId)||null,week:Number.isInteger(p.week)?p.week:null};
  for(const item of items){
   const g=groups.get(item.group);if(!g)continue;
   const m=matchItem(item,terms);if(!m)continue;
   g.total++;
   if(g.hits.length<max){const {fields,group:_g,...place}=item;g.hits.push({...week,...place,field:m.field,matched:m.matched,snippet:m.snippet});}
  }
 }
 for(const id of cache.keys())if(!weeks.some(w=>w.project.id===id))cache.delete(id);
 return {query,terms,groups:[...groups.values()],skipped};
}
