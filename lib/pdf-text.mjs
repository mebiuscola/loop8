// Reads the text a PDF already carries (its text layer) with the vendored pdf.js, so born-digital
// readings need no upload and no MinerU quota. Scanned pages have no usable text layer; when too
// many pages lack one (or the text is garbled), the caller falls back to MinerU for the whole file.
import {pathToFileURL,fileURLToPath} from 'node:url';
import path from 'node:path';
import {contentListDocument} from './materials.mjs';
import {downloadNotice} from './reading-noise.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
let lib=null;
async function pdfjs(){
 // pdf.js reports missing optional canvas support while loading in Node; text reading needs none of it.
 lib??=(async()=>{
  const {log,warn}=console;console.log=console.warn=()=>{};
  try{
   const m=await import(pathToFileURL(path.join(ROOT,'public','vendor','pdfjs','pdf.mjs')).href);
   m.GlobalWorkerOptions.workerSrc=pathToFileURL(path.join(ROOT,'public','vendor','pdfjs','pdf.worker.mjs')).href;
   return m;
  }finally{console.log=log;console.warn=warn;}
 })();
 return lib;
}

const BROKEN=/[�-]/gu;           // replacement and private-use characters: a broken font encoding
const arabic=/^\d{1,4}$/;
const roman=/^(?=[ivxlcdm]+$)m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/i;
// In a title, a bare capital I is often the first word of a sentence.
const titleNumber=word=>arabic.test(word)||word===word.toLowerCase()&&roman.test(word)&&!['i','mix'].includes(word);
const median=values=>{const v=[...values].sort((a,b)=>a-b);return v.length?v[Math.floor(v.length/2)]:0;};

/**
 * One page's text items as blocks. Lines are items on one baseline (a small raised footnote mark
 * stays on its line). Running headers, footers and the printed page number at the page edges are
 * set apart from the body. Body lines become paragraphs at a blank line, a first-line indent, a
 * short sentence-final line, a change of type size, or a jump to another column. Small type at the
 * bottom of the page is kept as footnotes; very small type elsewhere (figure labels) as one aside.
 */
export function pageBlocks(items,width,height){
 const parts=items.filter(i=>typeof i.str==='string').map(i=>({str:i.str,x:i.transform[4],y:i.transform[5],width:i.width,size:Math.abs(i.transform[3])||i.height||10,eol:!!i.hasEOL}));
 // Body size: the type size carrying the most characters (many tiny chart labels must not win).
 const weight=new Map();for(const p of parts){const n=p.str.trim().length;if(n){const k=Math.round(p.size*2)/2;weight.set(k,(weight.get(k)||0)+n);}}
 const body=[...weight].sort((a,b)=>b[1]-a[1])[0]?.[0]||10;
 const lines=[];let line=null;
 for(const p of parts){
  const mark=line&&p.size<body*0.75&&Math.abs(p.y-line.y)<body*0.8;
  if(!line||(!mark&&Math.abs(line.y-p.y)>Math.min(line.size,p.size)*0.5)){line={y:p.y,x:p.x,size:p.str.trim()?p.size:0,text:'',runs:new Map()};lines.push(line);}
  else if(!mark&&p.str.trim())line.size=Math.max(line.size,p.size);
  if(!line.text.trim()&&p.str.trim())line.x=p.x;
  if(p.str.trim()){
   // The size most of the line's letters are set in (one large OCR symbol does not change it).
   const k=Math.round(p.size*100)/100;line.runs.set(k,(line.runs.get(k)||0)+p.str.trim().length);
   // A distinct page-number column also allows upper-case Roman numerals. OCR may
   // divide ordinary prose into word-sized items, so a new item alone is insufficient.
   const gap=p.x-line.lastEnd>body*1.5;
   if(gap&&roman.test(line.text.trim()))line.leadingNumber=line.text.trim();
   line.trailingNumber=gap&&roman.test(p.str.trim())?p.str.trim():null;
   line.lastEnd=p.x+p.width;
  }
  line.text+=p.str;
  if(p.eol)line=null;
 }
 // OCR layers may hold lines of control characters only; they carry nothing to read.
 const kept=lines.map(l=>({...l,size:l.size||body,main:[...l.runs].sort((a,b)=>b[1]-a[1])[0]?.[0]||l.size||body,text:l.text.replace(/\s+/g,' ').replace(/[\p{Cc}\p{Cf}]/gu,'').trim()})).filter(l=>l.text);

 let pageNumber=null;const blocks=[],content=[],labels=[];
 // How long a full line of body text runs (card 042): a line that long at the top is the page's
 // first line of text, not a running head, even when it starts with a number ("1984 was …").
 const measured=kept.filter(l=>l.text.length>20&&Math.abs(l.size-body)<body*0.15),fullLine=measured.length>=5?median(measured.map(l=>l.text.length)):0;
 // A short note at the foot of the page: a number, words, and the end of a sentence ("12 Ibid., 45.").
 // A journal footer ("214 New Literary History (1998)") has no sentence in it: a note has a comma or several words.
 const footnote=text=>/^\d{1,3}[.)]?\s+\S/.test(text)&&/[.!?]["”’]?$/.test(text)&&/\p{L}{2}/u.test(text)&&(/[,;]/.test(text)||text.split(' ').length>=5);
 for(const l of kept){
  if(downloadNotice(l.text)){blocks.push({type:'discarded',text:l.text});continue;}   // "This content downloaded from …"
  const top=l.y>height*0.91,bottom=l.y<height*0.07,words=l.text.split(' ');
  if((top||bottom)&&l.size<body*0.75){blocks.push({type:'discarded',text:l.text});continue;}   // stamps, download notes
  if((top||bottom)&&(arabic.test(l.text)||roman.test(l.text))){pageNumber??=l.text;continue;}
  const numbered=l.leadingNumber||l.trailingNumber||[words[0],words.at(-1)].find(titleNumber);
  const running=top?words.length<=14&&!(fullLine&&l.text.length>=fullLine*0.85):words.length<=6&&!footnote(l.text);
  if(numbered&&(top||bottom)&&running){pageNumber??=numbered;blocks.push({type:top?'header':'footer',text:l.text});continue;}
  // Very small type inside the page (chart and figure labels) is kept together, apart from the prose.
  if(l.size<body*0.7){labels.push(l.text);continue;}
  content.push(l);
 }

 // Usual line spacing and full line length come from prose lines only, so chart labels or a
 // table on the same page do not make ordinary lines look like paragraph breaks.
 const prose=l=>l.text.length>20&&Math.abs(l.size-body)<body*0.15;
 const usual=median(content.slice(1).map((l,i)=>prose(l)&&prose(content[i])?content[i].y-l.y:0).filter(g=>g>0))||body*1.2;
 const full=median(content.filter(prose).map(l=>l.text.length))||median(content.map(l=>l.text.length));
 // A scanned page's OCR layer gives every line its own estimated type size and a slightly
 // different left edge. There, only a clear change of size, an indent measured from the column's
 // usual margin, or a sentence that has ended starts a new paragraph.
 const long=content.filter(l=>l.text.length>20),sizes=new Map();
 for(const l of long){const k=Math.round(l.size*100);sizes.set(k,(sizes.get(k)||0)+1);}
 const ocr=long.length>=8&&sizes.size>=5&&Math.max(...sizes.values())<long.length*0.6;
 const margin=l=>median(long.filter(o=>Math.abs(o.x-l.x)<width*0.25).map(o=>o.x))||l.x;
 // One line read at an odd size (a tall stray symbol) is evened out by the lines around it.
 if(ocr)content.forEach((l,i)=>{l.even=median([content[i-1],l,content[i+1]].filter(o=>o&&Math.abs(o.x-l.x)<width*0.25).map(o=>o.main));});
 let para=null;
 // Whether a paragraph's first line is indented: one carried over from the previous page starts at the margin.
 const close=()=>{if(!para)return;const small=median(para.sizes)<body*0.92&&para.y<height*0.4;blocks.push({type:small?'page_footnote':'text',text:para.text,...(typeof para.indent==='boolean'?{indent:para.indent}:{})});para=null;};
 const firstIndent=(l,next)=>{
  if(!next||next.y>=l.y||Math.abs(next.x-l.x)>=width*0.25)return undefined;
  const edge=margin(l);return Math.abs(next.x-edge)<body*0.8?l.x-edge>body*(ocr?1.1:0.6):undefined;
 };
 content.forEach((l,i)=>{
  const prev=content[i-1],next=content[i+1];
  if(prev){
   const gap=prev.y-l.y,sameColumn=Math.abs(l.x-prev.x)<width*0.25;
   // An indented line starts a paragraph when the line after it returns to the margin
   // (a hanging indent, as in a bibliography, keeps its lines together).
   const ended=/[.!?:;"”’)\]]$/.test(prev.text);
   if(ocr){
    // A sentence still running (no closing mark, next line in lower case) continues the paragraph,
    // also into the next column or past a figure.
    const flowing=/^[a-z]/.test(l.text)&&!/[.!?:"”’)\]]$/.test(prev.text);
    if(!flowing){
     const edge=margin(l),before=content[i-2];
     const indented=sameColumn&&l.x-edge>body*1.1&&(!next||Math.abs(next.x-edge)<body*0.8);
     // A paragraph's last line is short next to the lines around it (columns narrow beside a box).
     const around=Math.max(before&&Math.abs(before.x-prev.x)<width*0.25?before.text.length:0,sameColumn?l.text.length:0)||full;
     if(gap<=0||gap>usual*1.45||!sameColumn&&gap>usual*0.5||indented
      ||prev.text.length<Math.min(full,around)*0.7&&ended
      ||Math.abs(l.even-prev.even)>body*0.3)close();
    }
   }else{
    const indented=sameColumn&&l.x>prev.x+body*0.6&&(!next||Math.abs(next.x-prev.x)<body*0.3);
    if(gap<=0||gap>usual*1.45||!sameColumn&&gap>usual*0.5||indented
     ||prev.text.length<full*0.7&&ended
     ||Math.abs(l.size-prev.size)>body*0.15)close();
   }
  }
  if(!para)para={text:l.text,sizes:[l.size],y:l.y,indent:firstIndent(l,next)};
  else{
   // Join a word broken across lines ("compar-" + "ison"); keep real hyphens before capitals.
   para.text=/[a-z]-$/.test(para.text)&&/^[a-z]/.test(l.text)?para.text.slice(0,-1)+l.text:para.text+' '+l.text;
   para.sizes.push(l.size);para.y=l.y;
  }
 });
 close();
 if(labels.length)blocks.push({type:'aside_text',text:labels.join(' ')});
 return {blocks,pageNumber};
}

/** Reads every page's text layer: blocks, the printed page number, and how readable the text is. */
export async function readTextLayer(bytes){
 const m=await pdfjs();
 const task=m.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,disableFontFace:true,useSystemFonts:false,verbosity:0});
 try{
  const doc=await task.promise,pages=[];
  for(let i=0;i<doc.numPages;i++){
   const page=await doc.getPage(i+1),view=page.getViewport({scale:1});
   const {blocks,pageNumber}=pageBlocks((await page.getTextContent()).items,view.width,view.height);
   const text=blocks.filter(b=>b.type==='text'||b.type==='page_footnote').map(b=>b.text).join('\n');
   const letters=(text.match(/[\p{L}\p{N}]/gu)||[]).length,broken=(text.match(BROKEN)||[]).length;
   pages.push({pageIndex:i,blocks,pageNumber,letters,garbled:broken>Math.max(2,letters*0.02)});
   page.cleanup();
  }
  return pages;
 }finally{await task.destroy().catch(()=>{});}
}

/**
 * Whether the text layer can replace MinerU. Not when any page's text is garbled (a broken font
 * encoding), and not when more than a few pages have no text at all — that is a scan. A few
 * textless pages (blank pages, full-page figures) are fine in an otherwise born-digital file.
 */
export function textLayerSufficient(pages){
 if(!pages.length||pages.some(p=>p.garbled))return false;
 const withoutText=pages.filter(p=>!p.letters).length,letters=pages.reduce((n,p)=>n+p.letters,0);
 return letters>=200&&withoutText<=Math.max(1,Math.floor(pages.length*0.1));
}

/** The standard block document built from the text layer, in the same shape MinerU results use. */
export function textLayerDocument(pages,source){
 const list=[];
 for(const p of pages){
  for(const b of p.blocks)list.push({type:b.type,text:b.text,page_idx:p.pageIndex,...(typeof b.indent==='boolean'?{indent:b.indent}:{})});
  if(p.pageNumber)list.push({type:'page_number',text:p.pageNumber,page_idx:p.pageIndex});
 }
 const doc=contentListDocument(list,source);
 doc.provenance='pdf-text-layer';
 doc.textLayer={pages:pages.length,withoutText:pages.filter(p=>!p.letters).map(p=>p.pageIndex+1)};
 return doc;
}
