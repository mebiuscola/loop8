// Text a database stamps on a downloaded reading that is not part of the work: JSTOR's
// "This content downloaded from … / All use subject to …" line on every page, its cover sheet,
// and invisible control-character lines from OCR layers, and running heads and footers repeated
// at the edge of most pages. The original file and its page images keep all of it; only the
// reading text (reader, translation, questions, Deep Dive) leaves it out.
//
// Card 041 (2026-12-19): a repeated line is set aside only with evidence that it is page furniture,
// never by how often it occurs alone. Lines that differ only in their numbers ("Motif 1 … (p. 50).",
// "Motif 2 … (p. 51).") used to count as one repeated line and were all dropped. When unsure, a
// line stays: a running head left in the text costs less than a sentence of the work lost.

const notices=[
 /^\s*this content downloaded from\b/i,
 /\bcontent downloaded from\s+[0-9a-f.:]{3,}\s+on\b/i,
 // The address-and-time line on its own: "192.0.2.10 on Thu, 03 Dec 2026 02:51:36 UTC".
 /^\s*(?:\d{1,3}\.){3}\d{1,3}\s+on\s+[A-Z][a-z]{2},?\s/,
 /^\s*[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}\s+on\s+[A-Z][a-z]{2},?\s/i,
 /\ball use subject to\s+(?:https?:\/\/)?(?:about\.)?jstor\.org\/terms\b/i,
];
const coverMarks=[
 /collaborating with JSTOR to digitize/i,
 /your use of the JSTOR archive indicates/i,
 /JSTOR is a not-for-profit service/i,
 /stable URL:\s*https?:\/\/(?:www\.)?jstor\.org\/stable/i,
];

/** A short block that is only a download notice (a long paragraph that mentions one is kept). */
export function downloadNotice(text){
 const value=String(text||'').replace(/\s+/g,' ').trim();
 return value.length>0&&value.length<=300&&notices.some(pattern=>pattern.test(value));
}

/** Nothing readable once control and format characters are removed (OCR filler lines). */
export function invisibleText(text){
 return !String(text||'').replace(/[\p{Cc}\p{Cf}\s]/gu,'').length;
}

const blockString=b=>[b.text,b.html,...(b.items||[]),...(b.captions||[]),...(b.footnotes||[])].filter(s=>typeof s==='string').join('\n');
const flat=text=>text.replace(/\s+/g,' ').trim();
const shape=text=>text.toLowerCase().replace(/\d+/g,'#').replace(/\s+/g,' ').trim();
const MIN=12,MAX=160;
// The parser itself says these sit at the page edge, apart from the body.
const FURNITURE=new Set(['header','footer','page_number','discarded']);
// Notes, references, lists and marginal text are evidence: never set aside for repeating.
const PROTECTED=new Set(['page_footnote','footnote','ref_text','list','aside_text','equation','code','table','image']);
// A footnote or numbered note the parse took for body text: "1 See …", "12. Ibid., 45", "* Translated by …".
const NOTE_START=/^\s*(?:\d{1,3}[.)]?\s|[*†‡§¶]\s?)/;
// A running head is a title or a name: it starts with a capital or a number and does not end a
// sentence or a clause. A line of verse, a refrain or a sentence usually does one or the other.
const HEADLIKE=value=>/^[\p{Lu}\p{N}]/u.test(value)&&!/[.,;:!?…]["”’]?$/.test(value);
// The same words on every page also need the look of a title or a name: all capitals, or every
// word but the small ones capitalised ("Comparative Studies in Motif and Memory"). A refrain or a
// line of verse ("And the river keeps its own counsel") is written as a sentence and stays.
const SMALL=new Set('a an the of and or nor but in on at to for by with from as into upon than via de del della di da la le les du des et von van der den die das und zu y e o en'.split(' '));
const TITLELIKE=value=>{
 const words=value.match(/\p{L}[\p{L}'’-]*/gu)||[];
 if(!words.length)return false;
 if(value===value.toUpperCase())return true;
 return words.every((w,i)=>/^\p{Lu}/u.test(w)||i>0&&SMALL.has(w.toLowerCase()));
};

/** Blocks every version sets aside: download notices, invisible lines, a JSTOR cover sheet. */
function stamps(blocks){
 const pages=new Set(blocks.map(b=>b.pageIndex).filter(Number.isInteger)),reasons=new Map();
 const cover=pages.size>1&&blocks.some(b=>b.pageIndex===0&&coverMarks.some(pattern=>pattern.test(blockString(b))));
 blocks.forEach((b,i)=>{
  if(cover&&b.pageIndex===0){reasons.set(i,'cover');return;}
  if(b.image||b.html)return;
  const text=blockString(b);
  if(downloadNotice(text))reasons.set(i,'notice');
  else if(invisibleText(text))reasons.set(i,'invisible');
 });
 return {pages,reasons};
}

/** The rule before card 041 (reading index v3), kept to find the lines it dropped: same text once numbers are ignored, on most pages. */
function legacyRepeated(blocks,base,pages){
 const seen=new Map(),out=new Set();
 blocks.forEach((b,i)=>{
  if(base.has(i)||b.image||b.html)return;
  const value=flat(blockString(b));
  if(value.length>=MIN&&value.length<=MAX&&Number.isInteger(b.pageIndex)){const k=shape(value);if(!seen.has(k))seen.set(k,{pages:new Set(),indices:[]});const s=seen.get(k);s.pages.add(b.pageIndex);s.indices.push(i);}
 });
 const needed=Math.max(3,Math.ceil(pages.size*0.6));
 for(const {pages:on,indices} of seen.values())if(on.size>=needed)for(const i of indices)out.add(i);
 return out;
}

/** The printed page number of each PDF page, where the parse found exactly one. */
function printedNumbers(blocks){
 const out=new Map();
 for(const b of blocks)if(b.type==='page_number'&&Number.isInteger(b.pageIndex)&&typeof b.text==='string'&&/^\s*\d{1,5}\s*$/.test(b.text)){
  const n=Number(b.text);out.set(b.pageIndex,out.has(b.pageIndex)&&out.get(b.pageIndex)!==n?null:n);
 }
 return out;
}

/**
 * Lines repeated as page furniture. A group of lines (same text, numbers aside) is set aside only
 * when all of these hold:
 * - on at least 3 pages and at least 60% of the pages, once on each of them;
 * - each sits at the same edge of its page (first or last of the page's text, past blocks already
 *   set aside, page numbers, headers and short scraps), or the parser marked it header/footer;
 * - none is a footnote, reference entry, list or marginal note; a line the parser read as body text
 *   also reads like a running head: it starts with a capital or a number and ends without
 *   punctuation (a refrain, a line of verse or a sentence stays); the same line on every page
 *   is in capitals or title case and does not start like a note ("1 See …");
 * - lines whose numbers differ count only when the changing number is the page's own printed
 *   page number (a running head "124 Journal …"), or the parser marked them header/footer.
 */
function repeatedFurniture(blocks,base,pages){
 const printed=printedNumbers(blocks),hidden=new Set(base),groups=new Map(),byPage=new Map();
 blocks.forEach((b,i)=>{
  if(!Number.isInteger(b.pageIndex))return;
  if(!byPage.has(b.pageIndex))byPage.set(b.pageIndex,[]);byPage.get(b.pageIndex).push(i);
  if(base.has(i)||b.image||b.html||PROTECTED.has(b.type))return;
  const value=flat(blockString(b));
  if(value.length<MIN||value.length>MAX)return;
  const k=shape(value);if(!groups.has(k))groups.set(k,[]);groups.get(k).push({i,page:b.pageIndex,value,furniture:FURNITURE.has(b.type),type:b.type});
 });
 const needed=Math.max(3,Math.ceil(pages.size*0.6));
 const see=i=>!hidden.has(i)&&!FURNITURE.has(blocks[i].type)&&!(blocks[i].type==='aside_text')&&!(flat(blockString(blocks[i])).length<MIN&&!blocks[i].image&&!blocks[i].html);
 // Which edges of its page a line is at: 'top', 'bottom', both, or none.
 function edges(o){
  if(o.furniture)return o.type==='header'?['top']:o.type==='footer'?['bottom']:['top','bottom'];
  const order=byPage.get(o.page).filter(j=>j===o.i||see(j)),out=[];
  if(order[0]===o.i)out.push('top');if(order.at(-1)===o.i)out.push('bottom');
  return out;
 }
 function numbersFit(group){
  // Digits as written: "05" and "5" differ, so any change needs the page number as evidence.
  const numbers=group.map(o=>o.value.match(/\d+/g)||[]);
  const changing=numbers[0].map((_,slot)=>slot).filter(slot=>new Set(numbers.map(n=>n[slot])).size>1);
  if(!changing.length)return false;
  return group.every((o,g)=>o.furniture||changing.every(slot=>printed.has(o.page)&&printed.get(o.page)!==null&&String(printed.get(o.page))===numbers[g][slot]));
 }
 const qualifies=group=>{
  const on=new Set(group.map(o=>o.page));
  if(on.size<needed||on.size!==group.length)return false;
  if(group.some(o=>!o.furniture&&!HEADLIKE(o.value)))return false;
  const same=new Set(group.map(o=>o.value.toLowerCase())).size===1;
  // "1 See …" on every page is a note; "124 Journal …" is a running head only by its page number.
  if(same&&group.some(o=>!o.furniture&&(NOTE_START.test(o.value)||!TITLELIKE(o.value))))return false;
  if(!same&&!numbersFit(group))return false;
  const sides=group.map(edges);
  return ['top','bottom'].some(side=>sides.every(s=>s.includes(side)));
 };
 // Two running lines stacked at the top: once the outer one is set aside, the inner one is at the edge.
 const out=new Set();
 for(let changed=true;changed;){
  changed=false;
  for(const [k,group] of groups)if(qualifies(group)){for(const o of group){out.add(o.i);hidden.add(o.i);}groups.delete(k);changed=true;}
 }
 return out;
}

/**
 * What is set aside in a standard block document, and why:
 * `hidden` (block indices), `reasons` {notice, invisible, cover, repeated} (counts), and `restored`:
 * blocks the rule before card 041 dropped that are now read. Restored lines stand as their own
 * paragraphs (lib/reading-paragraphs.mjs), so every paragraph around them, and its translation, stays as it was.
 */
export function readingNoise(doc){
 const blocks=Array.isArray(doc?.blocks)?doc.blocks:[];
 const {pages,reasons}=stamps(blocks),base=new Set(reasons.keys());
 const repeated=repeatedFurniture(blocks,base,pages),hidden=new Set([...base,...repeated]);
 const restored=new Set([...legacyRepeated(blocks,base,pages)].filter(i=>!hidden.has(i)));
 const counts={notice:0,invisible:0,cover:0,repeated:repeated.size};
 for(const reason of reasons.values())counts[reason]++;
 return {hidden,reasons:counts,restored};
}

/** Indices of blocks in a standard block document that are not part of the reading (see readingNoise). */
export function hiddenBlocks(doc){return readingNoise(doc).hidden;}
