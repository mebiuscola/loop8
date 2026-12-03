// Text a database stamps on a downloaded reading that is not part of the work: JSTOR's
// "This content downloaded from … / All use subject to …" line on every page, its cover sheet,
// and invisible control-character lines from OCR layers. The original file and its page images
// keep all of it; only the reading text (reader, translation, questions, Deep Dive) leaves it out.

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
const shape=text=>text.toLowerCase().replace(/\d+/g,'#').replace(/\s+/g,' ').trim();

/**
 * Indices of blocks in a standard block document that are not part of the reading:
 * download notices, invisible lines, every block of a JSTOR cover sheet (first page), and short
 * lines repeated on most pages at once (with numbers and dates allowed to differ).
 */
export function hiddenBlocks(doc){
 const blocks=Array.isArray(doc?.blocks)?doc.blocks:[],hidden=new Set();
 const pages=new Set(blocks.map(b=>b.pageIndex).filter(Number.isInteger));
 const cover=pages.size>1&&blocks.some(b=>b.pageIndex===0&&coverMarks.some(pattern=>pattern.test(blockString(b))));
 const seen=new Map();
 blocks.forEach((b,i)=>{
  if(cover&&b.pageIndex===0){hidden.add(i);return;}
  if(b.image||b.html)return;
  const text=blockString(b);
  if(downloadNotice(text)||invisibleText(text)){hidden.add(i);return;}
  const value=text.replace(/\s+/g,' ').trim();
  if(value.length>=12&&value.length<=160&&Number.isInteger(b.pageIndex)){const k=shape(value);if(!seen.has(k))seen.set(k,{pages:new Set(),indices:[]});const s=seen.get(k);s.pages.add(b.pageIndex);s.indices.push(i);}
 });
 const needed=Math.max(3,Math.ceil(pages.size*0.6));
 for(const {pages:on,indices} of seen.values())if(on.size>=needed)for(const i of indices)hidden.add(i);
 return hidden;
}
