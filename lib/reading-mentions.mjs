// References named or read aloud in a class transcript (card 026). Found locally, never by a model:
// a reading's title (from its first headings and its file name), its author (named both in the file
// name and near the start of the reading, or on an "Author(s):" line), and runs of at least eight
// words that the speaker reads from the reading's text. Anything doubtful is left unlinked: short or
// common titles, a surname that is also an ordinary word in this transcript, a phrase that fits two
// readings, a common phrase.
import {loadTranscript} from './transcript.mjs';
import {readingIndex} from './reading-index.mjs';
import {referenceProgress} from './reference-study.mjs';

const STOPS=new Set(('the a an and or of to in is are was were be been being this that these those it its as for with by from on at we you they their our not but can could would should will have has had do does did which what how where when who why than then into about also such more most some any only '
 +'i me my mine he him his she her hers them us your yours there here so if just very one two all no yes there\'s it\'s that\'s let let\'s get got go going like well now okay ok really because over out up down off again still even much many way thing things say says').split(' '));
// Words that name a kind of file rather than a work: never enough for a title on their own.
const FILE_WORDS=new Set('week weeks reading readings lecture lectures seminar chapter chapters ch notes note pdf scan scanned jstor copy draft final version vol volume part pp page pages excerpt excerpts extract handout required optional'.split(' '));
const GENERIC=/^(?:introduction|abstract|contents|table of contents|preface|foreword|notes|references|bibliography|acknowledge?ments|conclusions?|index|appendix(?: [a-z0-9]+)?|works cited|(?:chapter|part|section) [\w.]+)$/i;
const ARTICLE=/^(?:the|a|an)$/;

const clean=s=>String(s||'').normalize('NFKC').replace(/[­​]/g,'');
/** Words with their places in the text: `norm` is lower case without a final possessive 's. */
// Places are in the text as given (not normalised), so they can be used on it directly.
export function words(text){
 const out=[];
 for(const m of String(text||'').matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)){
  const raw=m[0],lower=raw.normalize('NFKC').toLowerCase().replace(/’/g,'\'');
  out.push({raw,norm:lower.replace(/'s$/,''),start:m.index,end:m.index+raw.length});
 }
 return out;
}
const content=t=>t.length>=3&&!STOPS.has(t)&&!/^\d+$/.test(t);
const letters=tokens=>tokens.reduce((n,t)=>n+t.length,0);
const capital=w=>/^\p{Lu}/u.test(w);
const initial=w=>/^\p{Lu}\.?$/u.test(w);
const titleCase=w=>w.charAt(0).toUpperCase()+w.slice(1).toLowerCase();

/** A phrase good enough to stand for a title: two words of content and some length. */
function titleTokens(text){
 const t=words(text).map(w=>w.norm);
 return t.filter(content).length>=2&&letters(t)>=10?t:null;
}

/** Title and author candidates of one reading. firstPages: the text of blocks on its first two pages. */
export function readingProfile({name,headings=[],firstPages=[]}){
 const titles=[],seen=new Set();
 const addTitle=text=>{
  const value=clean(text).replace(/\s+/g,' ').replace(/[.?!,;:\s]+$/,'').trim();
  if(!value||value.length>200||GENERIC.test(value))return;
  const key=value.toLowerCase();if(seen.has(key))return;
  if(words(value).map(w=>w.norm).filter(t=>content(t)&&!FILE_WORDS.has(t)).length<2)return;
  seen.add(key);titles.push(value);
 };
 for(const h of headings.filter(h=>h.pageIndex===null||h.pageIndex===undefined||h.pageIndex<=1).slice(0,2))addTitle(h.text);
 const stem=clean(name).replace(/\.[a-z0-9]{2,5}$/i,'').replace(/\s*\(\d+\)$/,'').replace(/_/g,' ');
 const segments=stem.split(/\s+[-–—]\s+|\s*[;|]\s*|\s+\(?(?:1[5-9]|20)\d\d[a-z]?\)?\s+/).map(s=>s.replace(/^\s*(?:\d+[.)]?\s+)+/,'').trim()).filter(Boolean);
 const titleKeys=new Set(titles.map(t=>t.toLowerCase())),headingKeys=new Set(headings.map(h=>clean(h.text).trim().toLowerCase()));
 const fileWords=new Set(words(stem).map(w=>w.norm));
 const authors=[],named=new Set();
 const addAuthor=parts=>{
  const kept=parts.filter(w=>!initial(w)&&w.length>1);
  if(!kept.length||kept.length>3)return;
  const surname=titleCase(kept.at(-1)),first=kept.length>1?titleCase(kept[0]):'';
  if(surname.length<2||named.has(surname.toLowerCase()))return;
  named.add(surname.toLowerCase());authors.push({first,surname});
 };
 const nameWords=s=>s.trim().split(/\s+/).filter(Boolean);
 const looksLikeName=parts=>parts.length>=2&&parts.length<=5&&parts.every(w=>initial(w)||/^\p{Lu}[\p{L}'’-]+$/u.test(w));
 for(const line of firstPages.slice(0,60).flatMap(t=>clean(t).split(/\r?\n/))){
  const text=line.trim();if(!text)continue;
  // "Author(s): Edward W. Said" (JSTOR cover sheets) or "By Franco Moretti": the line says what it is.
  const labelled=text.match(/^(?:author\(s\)|authors?|by)\s*:?\s+(.{3,120})$/i);
  if(labelled){for(const one of labelled[1].split(/\s*(?:,|;|&|\band\b)\s*/))if(looksLikeName(nameWords(one)))addAuthor(nameWords(one));continue;}
  // A short line of names only (a byline), whose surname the file name also has.
  if(text.length>60||/\d/.test(text)||titleKeys.has(text.toLowerCase())||headingKeys.has(text.toLowerCase()))continue;
  for(const one of text.split(/\s*(?:,|&|\band\b)\s*/)){
   const parts=nameWords(one);if(!looksLikeName(parts))continue;
   const surname=parts.filter(w=>!initial(w)).at(-1);
   if(surname&&fileWords.has(surname.toLowerCase()))addAuthor(parts);
  }
 }
 // File-name pieces become titles last, so a piece that is the author's name ("Franco Moretti - …") is not one.
 const nameWordsAll=new Set(authors.flatMap(a=>[a.first,a.surname]).filter(Boolean).map(w=>w.toLowerCase()));
 for(const seg of segments){const w=words(seg).filter(x=>!initial(x.raw));if(w.length&&w.every(x=>nameWordsAll.has(x.norm)))continue;addTitle(seg);}
 return {titles,authors};
}

/** Word sequences that stand for a title: the whole title, without a leading article, the main title
 *  before a colon, and (for long titles) an opening of at least four words with three of content. */
function titleForms(title){
 const forms=new Map();
 const add=tokens=>{if(tokens&&tokens.length)forms.set(tokens.join(' '),tokens);};
 const variants=[title,title.split(/\s*[:–—]\s+|:\s*/)[0]];
 for(const v of variants){
  const t=titleTokens(v);if(!t)continue;add(t);
  const bare=ARTICLE.test(t[0])?t.slice(1):null;if(bare&&titleTokens(bare.join(' ')))add(bare);
  const base=bare||t;
  if(base.length>=5)for(let n=4;n<base.length;n++){const head=base.slice(0,n);if(head.filter(content).length>=3)add(head);}
 }
 return [...forms.values()];
}

const QUOTE_MIN=8,QUOTE_GAP=3,GRAM_CAP=40;   // a run found in more places than this is boilerplate: never linked
const quoteOk=tokens=>tokens.length>=12||tokens.filter(content).length>=5;

/**
 * Links in the English of transcript paragraphs.
 * paragraphs: [{id, english}]. readings: [{projectId, sourceId, source, here, profile:{titles, authors},
 * paragraphs:[{key, english, pageIndex}]|null}] (`here`: a reading of this week; quotes are looked for
 * only where paragraphs are given). Returns [{paragraphId, start, end, kind, projectId, sourceId, source,
 * pageIndex, key, excerpt}] in transcript order.
 */
export function findMentions(paragraphs,readings){
 const spoken=paragraphs.map(p=>({id:p.id,tokens:words(p.english)}));
 // Words the transcript uses in lower case are ordinary words here: such a surname alone is not linked.
 const lowerUsed=new Set(spoken.flatMap(p=>p.tokens.filter(w=>w.raw===w.raw.toLowerCase()).map(w=>w.norm)));
 const phrases=[];
 readings.forEach((r,ri)=>{
  for(const title of r.profile?.titles||[])for(const tokens of titleForms(title))phrases.push({ri,kind:'title',tokens,id:'t:'+title.toLowerCase()});
  for(const a of r.profile?.authors||[]){
   const surname=words(a.surname).map(w=>w.norm);if(!surname.length)continue;
   if(a.first)phrases.push({ri,kind:'author',tokens:[...words(a.first).map(w=>w.norm),...surname],id:'a:'+a.surname.toLowerCase()});
   const s=surname.join(' ');
   if(surname.length===1&&s.length>=4&&!STOPS.has(s)&&!lowerUsed.has(s))phrases.push({ri,kind:'author',tokens:surname,id:'a:'+a.surname.toLowerCase(),capital:true});
  }
 });
 // Quotes: eight-word runs of the readings' paragraphs of this week.
 const grams=new Map(),texts=[];
 readings.forEach((r,ri)=>{
  if(!r.here||!Array.isArray(r.paragraphs))return;
  r.paragraphs.forEach((p,pi)=>{
   const tokens=words(p.english);texts.push({ri,pi,tokens});const ti=texts.length-1;
   for(let i=0;i+QUOTE_MIN<=tokens.length;i++){const g=tokens.slice(i,i+QUOTE_MIN).map(w=>w.norm).join(' ');let list=grams.get(g);if(!list)grams.set(g,list=[]);if(list.length<=GRAM_CAP)list.push({ti,i});}
  });
 });
 const out=[];
 for(const p of spoken){
  const t=p.tokens,norms=t.map(w=>w.norm),hits=[];
  // Names and titles: every place a phrase occurs.
  for(const ph of phrases){
   const n=ph.tokens.length;
   for(let i=0;i+n<=norms.length;i++){
    let ok=true;for(let k=0;k<n;k++)if(norms[i+k]!==ph.tokens[k]){ok=false;break;}
    if(!ok||ph.capital&&!capital(t[i].raw))continue;
    hits.push({from:i,to:i+n,ri:ph.ri,kind:ph.kind,id:ph.id});
   }
  }
  // Quotes: the longest run shared with one reading paragraph from each place.
  const quotes=[];
  for(let i=0;i+QUOTE_MIN<=norms.length;){
   const list=grams.get(norms.slice(i,i+QUOTE_MIN).join(' '));
   if(!list||list.length>GRAM_CAP){i++;continue;}
   let best=null,tie=false;
   for(const c of list){
    const r=texts[c.ti].tokens;let k=QUOTE_MIN;while(i+k<norms.length&&c.i+k<r.length&&norms[i+k]===r[c.i+k].norm)k++;
    if(!best||k>best.len){best={...c,len:k};tie=false;}
    else if(k===best.len&&texts[c.ti].ri!==texts[best.ti].ri)tie=true;
   }
   if(tie||!quoteOk(norms.slice(i,i+best.len))){i++;continue;}
   quotes.push({from:i,to:i+best.len,ti:best.ti,rFrom:best.i,rTo:best.i+best.len});i+=best.len;
  }
  // Pieces of one passage read aloud, broken by a misheard word or two, are one link.
  const merged=[];
  for(const q of quotes){const last=merged.at(-1);if(last&&last.ti===q.ti&&q.from-last.to<=QUOTE_GAP&&q.rFrom>=last.rTo){last.to=q.to;last.rTo=q.rTo;}else merged.push({...q});}
  for(const q of merged)hits.push({from:q.from,to:q.to,ri:texts[q.ti].ri,kind:'quote',quote:q});
  // The same words fitting two readings stay unlinked (one of this week wins over the course's);
  // then the longest wins where links would overlap.
  const spans=new Map();
  for(const x of hits){const k=x.from+':'+x.to;if(!spans.has(k))spans.set(k,[]);spans.get(k).push(x);}
  const chosen=[];
  for(const group of spans.values()){
   const here=group.filter(y=>readings[y.ri].here),pool=here.length?here:group;
   const sources=new Set(pool.map(y=>readings[y.ri].projectId+'|'+readings[y.ri].sourceId));
   chosen.push(sources.size>1?{from:group[0].from,to:group[0].to,blocked:true}:pool.find(y=>y.kind==='quote')||pool[0]);
  }
  chosen.sort((a,b)=>(b.to-b.from)-(a.to-a.from)||a.from-b.from);
  const taken=[],done=new Set();
  for(const x of chosen){
   if(taken.some(y=>y.from<x.to&&x.from<y.to))continue;
   const once=x.blocked||x.kind==='quote'?null:readings[x.ri].projectId+'|'+readings[x.ri].sourceId+'|'+x.id;
   if(once&&done.has(once))continue;
   if(once)done.add(once);
   taken.push(x);
  }
  for(const x of taken.filter(y=>!y.blocked).sort((a,b)=>a.from-b.from)){
   const r=readings[x.ri],start=t[x.from].start,end=t[x.to-1].end;
   let key=null,excerpt=null,pageIndex=null;
   if(x.kind==='quote'){
    const {ti,rFrom,rTo}=x.quote,para=r.paragraphs[texts[ti].pi],rt=texts[ti].tokens;
    key=para.key;pageIndex=Number.isInteger(para.pageIndex)?para.pageIndex:null;excerpt=para.english.slice(rt[rFrom].start,rt[rTo-1].end);
   }
   out.push({paragraphId:p.id,start,end,kind:x.kind,projectId:r.projectId,sourceId:r.sourceId,source:r.source,pageIndex,key,excerpt});
  }
 }
 return out;
}

/**
 * The links of one class transcript: readings of this week (titles, authors, quotes) and of the other
 * weeks of its course (titles and authors). `others`: [{project, dir}] of those weeks. Reads only;
 * a reading that cannot be read is left out.
 */
export async function transcriptMentions({project,dir,session,others=[]}){
 let timeline;
 try{timeline=await loadTranscript(dir,session,project.files,session.generation);}catch{return [];}
 const readings=[];
 const profiles=async(p,d,here)=>{
  let index;try{index=await readingIndex(p,d);}catch{return;}
  for(const source of index.sources.filter(s=>s.available)){
   const file=p.files.find(f=>f.id===source.sourceId&&f.role==='reading');if(!file)continue;
   const doc=index.loaded.get(source.sourceId)?.doc,firstPages=[];
   for(const b of doc?.blocks||[]){if(firstPages.length>=60)break;if(Number.isInteger(b.pageIndex)&&b.pageIndex>1)continue;if(typeof b.text==='string'&&b.text.trim())firstPages.push(b.text);}
   let paragraphs=null;
   if(here){
    const task=p.tasks?.['reference:'+file.id];
    // The same paragraphs (and keys) the reading page shows (server.mjs reference-reader).
    try{paragraphs=(await referenceProgress(p,file,d,{includeCheckpoint:task?.status!=='cancelled'&&task?.status!=='paused'})).paragraphs.map(x=>({key:x.key,english:x.english,pageIndex:x.pageIndex}));}catch{paragraphs=[];}
   }
   readings.push({projectId:p.id,sourceId:file.id,source:file.name,here,profile:readingProfile({name:file.name,headings:source.headings||[],firstPages}),paragraphs});
  }
 };
 await profiles(project,dir,true);
 for(const o of others)await profiles(o.project,o.dir,false);
 return findMentions(timeline.paragraphs,readings);
}
