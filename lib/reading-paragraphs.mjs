// Paragraphs for reading and translation, made from the reading index's units. The index keeps
// its own pieces (citations point into them); here a sentence that the parse cut in two is put
// back together:
// - pieces of one block (the index cuts blocks longer than 1500 characters, at any space);
// - a paragraph that runs on past a footnote or figure on the same page, or on to the next page:
//   the first part does not end a sentence and the next body paragraph starts in lower case;
// - across a page break also when the next part starts with a capital (a name, "I", a quotation),
//   decided from the words and the page layout (breakDecision); a break the layout cannot settle
//   is asked of the model once before translating (lib/page-break-check.mjs) and stays apart until then.
// A paragraph longer than MAX characters is divided again, only at the end of a sentence.
import {createHash} from 'node:crypto';
import {HEADLIKE,TITLED} from './reading-noise.mjs';

export const MAX=2500;
const BODY=new Set(['text','paragraph','list','ref_text']);
// Kinds that may sit between the two parts of a running paragraph (and stay where they are).
const BETWEEN=new Set(['page_footnote','footnote','aside_text','image','table','equation','code']);
const ended=text=>/[.!?:"”’)\]…]\s*$/.test(text);
const continues=text=>/^\s*[a-z]/.test(text);
// A line an earlier version left out as a repeated page stamp and card 041 reads again (`restored`).
// In a reading translated before card 041 (`restoredStrict`) it stands as its own paragraph and is
// passed over like a footnote, so the paragraphs around it, their keys and saved translations stay
// as they were. Otherwise only a restored line that looks like a running head (a capital or number
// first, no closing punctuation) is passed over, so it is never joined into a sentence; any other
// restored line is ordinary text.
// A line the text layer took for a header or footer (card 042, `readmitted`) is passed over only when it
// also reads as a running head in capitals or title case; a first line of body text joins its paragraph.
const apart=g=>{if(!g.first.restored)return false;if(g.first.restoredStrict)return true;const value=g.text.replace(/\s+/g,' ').trim();return HEADLIKE(value)&&(!g.first.readmitted||TITLED(value));};
const body=g=>BODY.has(g.first.kind)&&!apart(g);
const between=g=>BETWEEN.has(g.first.kind)||apart(g);

function join(left,right){
 // "compar-" + "ison" is one word; "Anglo-" + "Saxon" keeps its hyphen.
 if(/[a-z]-$/.test(left.trimEnd())&&continues(right))return left.trimEnd().slice(0,-1)+right.trimStart();
 if(/\p{L}-$/u.test(left.trimEnd()))return left.trimEnd()+right.trimStart();
 return left.trimEnd()+' '+right.trimStart();
}

// Words a sentence does not end on; a comma, dash or opening mark at the end means the same.
const OPEN_WORD=/\b(?:the|a|an|of|in|on|at|to|for|from|by|with|and|or|but|nor|as|than|into|onto|upon|between|among|through|about|against|without|within|whether|if|when|while|where|because|although|though|whose|its|their|my|your|our|de|la|le|des|du|von|van)\s*$/i;
const OPEN_MARK=/[,;\-–—(\[“‘]\s*$/;
/** Paragraphs shorter than this that stop without a full stop are titles, captions or list lines. */
export const SHORT=150;
/** The key of a page break for the model's saved answer: the words on both sides. */
export function breakKey(before,after){return createHash('sha256').update(JSON.stringify([before.slice(-400),after.slice(0,400)])).digest('hex').slice(0,32);}

/**
 * Whether a body paragraph that stops without ending its sentence goes on in the first body
 * paragraph of the next page: 'join', 'apart', or 'ask' (only the model can tell).
 * `text` is the paragraph so far; `next` is the group after the break; `indents`: the text indents its paragraphs.
 */
export function breakDecision(text,next,{indents=false}={}){
 if(continues(next.text))return 'join';
 if(text.length<SHORT)return 'apart';
 const before=text.trimEnd();
 if(OPEN_MARK.test(before)||OPEN_WORD.test(before))return 'join';
 // The layout (text layer only): a new paragraph's first line is indented, a carried-over one is not;
 // a line at the margin says so only in a text whose paragraphs are indented (`indents`).
 // A block's position on the page does not help: where a paragraph ends and the next page's text
 // starts is moved about by footnotes, figures and running heads.
 if(next.first.indent===true)return 'apart';
 if(indents&&next.first.indent===false&&!/^\s*\d/.test(next.text))return 'join';
 return 'ask';
}

/** Sentence ends inside a text, as character positions where a new sentence starts. */
function sentenceStarts(text){
 const out=[],pattern=/[.!?…]["”’)\]]*\s+(?=["“‘(\[]?[A-Z0-9])/g;let m;
 while((m=pattern.exec(text)))out.push(m.index+m[0].length);
 return out;
}

/** Cuts text into pieces of at most `max` characters where a sentence ends (or keeps it whole). */
export function splitAtSentences(text,max=MAX){
 if(text.length<=max)return [text];
 const starts=sentenceStarts(text),pieces=[];let from=0;
 while(text.length-from>max){
  // The latest sentence end within the limit; failing that, the first one after it.
  const inside=starts.filter(s=>s>from&&s-from<=max),cut=inside.at(-1)??starts.find(s=>s>from);
  if(!cut)break;
  pieces.push(text.slice(from,cut).trimEnd());from=cut;
 }
 pieces.push(text.slice(from));
 return pieces;
}

/**
 * @param units  reference units in reading order: {unitKey, blockIndex, pageIndex, printedPage, kind, text, indent?, …}
 * @param answers  the model's saved answers for page breaks: Map breakKey → 'join' | 'apart'
 * @returns units for reading and translation; joined ones carry the keys of every part and
 *          `endPageIndex` when they run on to a later page. `checks` on the returned list holds
 *          the page breaks still to be asked: {key, before, after, pageIndex}.
 */
export function readingParagraphs(units,{answers=new Map()}={}){
 // 1. Pieces of one block back together.
 const groups=[];
 for(const u of units){
  const last=groups.at(-1);
  if(last&&Number.isInteger(u.blockIndex)&&last.blockIndex===u.blockIndex)last.parts.push(u);
  else groups.push({blockIndex:u.blockIndex,parts:[u]});
 }
 for(const g of groups){g.text=g.parts.map(u=>u.text).join('');g.first=g.parts[0];}
 // 2. Running paragraphs across pages, footnotes and figures.
 const out=[],checks=[];
 const measured=groups.filter(g=>typeof g.first.indent==='boolean'&&!g.first.restoredStrict),indents=measured.filter(g=>g.first.indent).length>=Math.max(3,measured.length*0.1);
 for(let i=0;i<groups.length;i++){
  const g=groups[i];
  if(g.used)continue;
  let text=g.text,parts=[...g.parts],marks=[{at:0,pageIndex:g.first.pageIndex,printedPage:g.first.printedPage}];
  if(body(g)){
   let current=g;
   for(;;){
    if(ended(text))break;
    let j=groups.indexOf(current)+1;
    while(j<groups.length&&between(groups[j])&&!groups[j].used)j++;
    // A note at the foot of the page that the parse took for body text (an author's note, a source
    // line) ends its own sentences; a long paragraph left unfinished above it goes on at the top of
    // the next page. Up to three such notes are passed over and stay where they are.
    if(text.length>=SHORT){
     let k=j,notes=0;
     while(k<groups.length){
      const n=groups[k];
      if(n.used)break;
      if(between(n)){k++;continue;}
      if(notes<3&&body(n)&&n.first.pageIndex===current.first.pageIndex&&ended(n.text)&&!continues(n.text)){notes++;k++;continue;}
      break;
     }
     const beyond=groups[k];
     // Only when the words make it certain (no question to the model over a note).
     if(notes&&beyond&&!beyond.used&&body(beyond)&&beyond.first.pageIndex===current.first.pageIndex+1&&breakDecision(text,beyond,{indents})==='join')j=k;
    }
    const next=groups[j];
    if(!next||next.used||!body(next))break;
    const from=current.first.pageIndex,to=next.first.pageIndex;
    if(!Number.isInteger(from)||!Number.isInteger(to)||to<from||to>from+1)break;
    if(to===from){if(!continues(next.text))break;}
    else{
     let decision=breakDecision(text,next,{indents});
     if(decision==='ask'){const key=breakKey(text,next.text);decision=answers.get(key)||'ask';if(decision==='ask')checks.push({key,before:text.slice(-400),after:next.text.slice(0,400),pageIndex:to});}
     if(decision!=='join')break;
    }
    const joined=join(text,next.text);
    if(to!==marks.at(-1).pageIndex)marks.push({at:joined.length-next.text.trimStart().length,pageIndex:to,printedPage:next.first.printedPage});
    text=joined;parts.push(...next.parts);next.used=true;current=next;
   }
  }
  // 3. Long paragraphs divided where a sentence ends; each piece keeps the page it starts on.
  let offset=0;const pieces=splitAtSentences(text);
  for(const [k,piece] of pieces.entries()){
   const start=text.indexOf(piece,offset),end=start+piece.length;offset=end;
   const startMark=marks.filter(m=>m.at<=start).at(-1)||marks[0],endMark=marks.filter(m=>m.at<end).at(-1)||startMark;
   const single=parts.length===1&&pieces.length===1;
   const unit={...g.first,unitKey:single?g.first.unitKey:parts.map(u=>u.unitKey).join('+')+(pieces.length>1?'#'+(k+1):''),text:piece,pageIndex:startMark.pageIndex,printedPage:startMark.printedPage??g.first.printedPage};
   if(!single){
    delete unit.previousText;unit.parts=parts.map(u=>u.unitKey);
    // The pieces as they were before joining, so their earlier translations can be shown meanwhile.
    if(pieces.length===1)unit.pieces=parts.map(u=>({pageIndex:u.pageIndex,kind:u.kind,text:u.text}));
   }
   if(endMark.pageIndex!==startMark.pageIndex)unit.endPageIndex=endMark.pageIndex;
   out.push(unit);
  }
 }
 out.checks=checks;
 return out;
}
