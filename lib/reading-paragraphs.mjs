// Paragraphs for reading and translation, made from the reading index's units. The index keeps
// its own pieces (citations point into them); here a sentence that the parse cut in two is put
// back together:
// - pieces of one block (the index cuts blocks longer than 1500 characters, at any space);
// - a paragraph that runs on to the next page, or past a footnote or figure on the same page:
//   the first part does not end a sentence and the next body paragraph starts in lower case.
// A paragraph longer than MAX characters is divided again, only at the end of a sentence.

export const MAX=2500;
const BODY=new Set(['text','paragraph','list','ref_text']);
// Kinds that may sit between the two parts of a running paragraph (and stay where they are).
const BETWEEN=new Set(['page_footnote','footnote','aside_text','image','table','equation','code']);
const ended=text=>/[.!?:"”’)\]…]\s*$/.test(text);
const continues=text=>/^\s*[a-z]/.test(text);

function join(left,right){
 // "compar-" + "ison" is one word; a real hyphen before a capital stays.
 if(/[a-z]-$/.test(left.trimEnd())&&continues(right))return left.trimEnd().slice(0,-1)+right.trimStart();
 return left.trimEnd()+' '+right.trimStart();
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
 * @param units  reference units in reading order: {unitKey, blockIndex, pageIndex, printedPage, kind, text, …}
 * @returns units for reading and translation; joined ones carry the keys of every part and
 *          `endPageIndex` when they run on to a later page.
 */
export function readingParagraphs(units){
 // 1. Pieces of one block back together.
 const groups=[];
 for(const u of units){
  const last=groups.at(-1);
  if(last&&Number.isInteger(u.blockIndex)&&last.blockIndex===u.blockIndex)last.parts.push(u);
  else groups.push({blockIndex:u.blockIndex,parts:[u]});
 }
 for(const g of groups){g.text=g.parts.map(u=>u.text).join('');g.first=g.parts[0];}
 // 2. Running paragraphs across pages, footnotes and figures.
 const out=[];
 for(let i=0;i<groups.length;i++){
  const g=groups[i];
  if(g.used)continue;
  let text=g.text,parts=[...g.parts],marks=[{at:0,pageIndex:g.first.pageIndex,printedPage:g.first.printedPage}];
  if(BODY.has(g.first.kind)){
   let current=g;
   for(;;){
    if(ended(text))break;
    let j=groups.indexOf(current)+1;
    while(j<groups.length&&BETWEEN.has(groups[j].first.kind)&&!groups[j].used)j++;
    const next=groups[j];
    if(!next||next.used||!BODY.has(next.first.kind)||!continues(next.text))break;
    const from=current.first.pageIndex,to=next.first.pageIndex;
    if(!Number.isInteger(from)||!Number.isInteger(to)||to<from||to>from+1)break;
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
 return out;
}
