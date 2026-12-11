// Concept index (docs/tasks/011-concept-index.md, 016-concept-index-ui.md): types, labels, and the
// matching rules for underlining entries in the reader. The rules are the server's (lib/concepts.mjs
// needleOf / findAll); test/concepts-ui.test.mjs checks that both find the same places.

export type EntryType='person'|'concept'|'text'|'theme';
export type RelationKind='related'|'author'|'contrast'|'influence'|'theme';
export interface ConceptEntry{id:string;type:EntryType;name:string;aliases:string[];chinese?:string;note?:string;origin?:'term'|'manual';created?:string;updated?:string;}
export interface ConceptStats{hits:number;weeks:number;courses:number;courseIds:string[];crossCourse:boolean;}
export type ConceptListItem=ConceptEntry&ConceptStats;
export interface ConceptRelation{id:string;from:string;to:string;kind:RelationKind;note?:string;origin?:string;created?:string;}
export interface SkippedWeek{projectId:string;name:string;reason:string;}
/** Where a place is: the week, and the page, passage or classroom moment. */
export interface ConceptPlace{projectId:string;weekName?:string;courseId?:string|null;course?:string|null;week?:number|null;
 kind?:'ppt'|'reading'|'session';sourceId?:string;source?:string;page?:number;pageIndex?:number;printedPage?:string;
 sessionId?:string;session?:string;atMs?:number;endMs?:number;speaker?:'Lecturer'|'Student'|'Unclear speaker';excerpt?:string;}
export interface ConceptHit extends ConceptPlace{key:string;matched:string;count:number;origin:'auto';hidden:boolean;}
export interface ConceptAnchor{kind:'ppt'|'reading'|'session';sourceId:string;quote:string;page?:number;pageIndex?:number;atMs?:number;loc?:string;}
export interface FiledPlace extends ConceptPlace{id:string;anchor:ConceptAnchor;created:string;origin:'manual';status:'found'|'moved'|'lost'|'unavailable';reason?:string;}
export interface EntrySummary{id:string;type:EntryType;name:string;chinese:string;}
export interface EntryDetail{entry:ConceptEntry;hits:ConceptHit[];hidden:ConceptHit[];manual:FiledPlace[];
 relations:(ConceptRelation&{direction:'out'|'in';other:EntrySummary|null})[];mergedFrom:{id:string;name:string;type:EntryType}[];skippedWeeks:SkippedWeek[];}
export interface DeletePlan{id:string;name:string;relations:number;manualHits:number;mergedFrom:number;keeps:string;}

export const ENTRY_TYPES:{id:EntryType;label:string}[]=[{id:'person',label:'人物'},{id:'concept',label:'概念'},{id:'text',label:'文本'},{id:'theme',label:'主题'}];
export const typeLabel=(t:EntryType)=>ENTRY_TYPES.find(x=>x.id===t)?.label||t;
export const RELATION_KINDS:{id:RelationKind;label:string;reverse:string}[]=[
 {id:'related',label:'相关',reverse:'相关'},
 {id:'author',label:'提出或写了',reverse:'提出者或作者是'},
 {id:'contrast',label:'对照或反驳',reverse:'对照或反驳'},
 {id:'influence',label:'影响了',reverse:'受影响于'},
 {id:'theme',label:'属于主题',reverse:'这个主题包括'},
];
/** How a relation reads from this entry's side. */
export function relationText(kind:RelationKind,direction:'out'|'in'){const k=RELATION_KINDS.find(r=>r.id===kind);return k?(direction==='out'?k.label:k.reverse):kind;}

/** The source of a place in words: the kind of text, never mixed with AI content (AGENTS.md rule 2). */
export function sourceLabel(p:ConceptPlace){
 if(p.kind==='ppt')return '课件原文';
 if(p.kind==='reading')return '文献原文';
 if(p.speaker==='Lecturer')return '讲师说';
 if(p.speaker==='Student')return '学生说';
 return '说话人不明';
}
const clock=(ms:number)=>{const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60;return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(r).padStart(2,'0');};
/** Where in the week: "Reading.pdf · PDF 第 3 页", "课件 · 第 12 页", "Lecture · 3:14". */
export function placeText(p:ConceptPlace){
 if(p.kind==='ppt')return [p.source,p.page?'第 '+p.page+' 页':''].filter(Boolean).join(' · ');
 if(p.kind==='reading')return [p.source,p.pageIndex!=null?'PDF 第 '+(p.pageIndex+1)+' 页'+(p.printedPage?'（页码 '+p.printedPage+'）':''):'页码未提供'].filter(Boolean).join(' · ');
 if(p.kind==='session')return [p.session,p.atMs!=null?clock(p.atMs):''].filter(Boolean).join(' · ');
 return '';
}
/** "Gothic · 第 3 周", or the week's own name when it is not in a course. */
export function weekText(p:ConceptPlace){
 if(p.course)return p.course+(p.week?' · 第 '+p.week+' 周':' · '+(p.weekName||''));
 return (p.weekName||'')+(p.week?' · 第 '+p.week+' 周':'');
}
/** The reader address of a place (same routes as 我的笔记). */
export function placeHash(p:ConceptPlace){
 const w='#/w/'+encodeURIComponent(p.projectId),enc=encodeURIComponent;
 if(p.kind==='ppt'&&p.sourceId)return w+'/read/ppt/'+enc(p.sourceId)+'/p/'+(p.page||1);
 if(p.kind==='reading'&&p.sourceId)return w+'/read/ref/'+enc(p.sourceId)+'/p/'+((p.pageIndex??0)+1);
 if(p.kind==='session'&&p.sessionId)return w+'/class/'+enc(p.sessionId)+'/t/'+(p.atMs??0);
 return w;
}

// ---------------------------------------------------------------- matching (same as the server)

// Raised characters (a note number ¹) stay as they are and never join a word, as on the server.
const RAISED=/[\u00b2\u00b3\u00b9\u02b0-\u02b8\u1d2c-\u1d6a\u1d9b-\u1dbf\u2070-\u209f\u2c7c]/;
const nfkc=(s:string)=>s.replace(/[^\u00b2\u00b3\u00b9\u02b0-\u02b8\u1d2c-\u1d6a\u1d9b-\u1dbf\u2070-\u209f\u2c7c]+/g,m=>m.normalize('NFKC'));   // runs, so accents still join
const norm=(s:string)=>nfkc(String(s??'')).replace(/[\u00ad\u200b]/g,'').replace(/\s+/g,' ');
const CJK=/[぀-ヿ㐀-鿿豈-﫿가-힯]/;
const wordChar=(c:string|undefined)=>!!c&&!RAISED.test(c)&&/[\p{L}\p{N}]/u.test(c);
function lowerSameLength(text:string){const lower=text.toLowerCase();return lower.length===text.length?lower:[...text].map(c=>{const l=c.toLowerCase();return l.length===c.length?l:c;}).join('');}
interface Needle{key:string;cjk:boolean;caseSensitive:boolean;}
function needleOf(alias:string,type:EntryType):Needle{
 const text=norm(alias).trim(),cjk=CJK.test(text),caseSensitive=!cjk&&(type==='person'||type==='text')&&/\p{Lu}/u.test(text);
 return {key:caseSensitive?text:lowerSameLength(text),cjk,caseSensitive};
}
function needles(e:ConceptEntry){
 if(e.type==='theme')return [];
 const seen=new Set<string>(),out:Needle[]=[];
 for(const a of [e.name,...(e.aliases||[])]){const n=needleOf(a,e.type),k=(n.caseSensitive?'C':'i')+n.key;if(n.key.length<(n.cjk?1:2)||seen.has(k))continue;seen.add(k);out.push(n);}
 return out;
}
export interface TermRange{start:number;end:number;entry:ConceptEntry;}
/**
 * The paragraph as the server searches it (NFKC, no soft hyphens or zero-width spaces, runs of
 * white space as one space), with where each searched character came from in the shown text.
 */
function searchable(text:string){
 let out='';const from:number[]=[],to:number[]=[];let i=0,space=false;
 for(const ch of text){
  const start=i;i+=ch.length;
  if(ch==='\u00ad'||ch==='\u200b')continue;
  if(/\s/.test(ch)){if(space){to[to.length-1]=i;continue;}space=true;out+=' ';from.push(start);to.push(i);continue;}
  space=false;
  for(const c of nfkc(ch)){for(let k=0;k<c.length;k++){out+=c[k];from.push(start);to.push(i);}}
 }
 return {text:out,from,to};
}
/**
 * Where entries occur in a paragraph as it is shown, found the way the server finds them.
 * Overlapping matches keep the earliest, then the longest. Places the user hid as
 * "不是这个意思" are still underlined here (the card's counts leave them out).
 */
export function termRanges(text:string,entries:ConceptEntry[]):TermRange[]{
 if(!text||!entries.length)return [];
 const s=searchable(text),lower=lowerSameLength(s.text),list:TermRange[]=[];
 for(const entry of entries)for(const n of needles(entry)){
  const hay=n.caseSensitive?s.text:lower;
  for(let i=hay.indexOf(n.key);i>=0;i=hay.indexOf(n.key,i+1)){const end=i+n.key.length;if(n.cjk||!wordChar(hay[i-1])&&!wordChar(hay[end]))list.push({start:i,end,entry});}
 }
 list.sort((a,b)=>a.start-b.start||b.end-a.end);
 const kept:TermRange[]=[];for(const r of list)if(!kept.length||r.start>=kept[kept.length-1].end)kept.push(r);
 return kept.map(r=>({start:s.from[r.start],end:s.to[r.end-1],entry:r.entry}));
}
