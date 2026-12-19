// Sentence pairs inside one paragraph of a reference and its translation (card 037).
// Worked out here, from the two texts alone: no model is asked and nothing is saved, so every
// translation already made can be read sentence by sentence. Sentences are split by their
// end marks, then matched in order by length (Gale–Church style), helped by the numbers and
// Latin-letter words that a Chinese translation keeps; one sentence may match two or three.

export type Span={start:number;end:number};
export type SentencePairs={en:Span[];zh:Span[];groups:{en:number[];zh:number[]}[]};

// Words ending in a full stop that do not end a sentence.
const ABBREVIATIONS=new Set(['mr','mrs','ms','dr','prof','st','sr','jr','vs','cf','vol','vols','pp','p','ed','eds','trans','tr','no','nos','fig','figs','ch','chap','sec','ibid','op','cit','al','esp','ca','c','repr','rev','i.e','e.g','viz','n','nn','ff','f','col','cols','bk','pt','pl']);

/** Trim the spaces at both ends of a span, so marks hug the words. */
function trimmed(text:string,start:number,end:number):Span{
 while(start<end&&/\s/.test(text[start]))start++;
 while(end>start&&/\s/.test(text[end-1]))end--;
 return {start,end};
}
function close(text:string,parts:number[]):Span[]{
 const out:Span[]=[];let from=0;
 for(const at of [...parts,text.length]){const s=trimmed(text,from,at);if(s.end>s.start)out.push(s);from=at;}
 return out;
}

/** English (or any Latin-script) sentences: a stop, question or exclamation mark (and any closing
 *  quote or bracket after it), then a space and a capital, digit, quote or bracket. */
export function englishSentences(text:string):Span[]{
 const cuts:number[]=[];
 const re=/[.!?…]+["'”’)\]]*(?=\s+["'“‘(\[]?[A-Z0-9À-Ý])/g;
 for(let m=re.exec(text);m;m=re.exec(text)){
  const end=m.index+m[0].length;
  if(m[0][0]==='.'&&m[0].length===1){
   const word=/([A-Za-z][A-Za-z.]*)\.$/.exec(text.slice(Math.max(0,m.index-12),m.index+1))?.[1]||'';
   // "J. Smith", "Mr. Smith", "pp. 12", "e.g. Kant"
   if(/^[A-Z]$/.test(word)||ABBREVIATIONS.has(word.toLowerCase()))continue;
  }
  cuts.push(end);
 }
 return close(text,cuts);
}

/** Chinese sentences: 。！？ (and an ellipsis), with any closing quote or bracket after them;
 *  an English stop, question or exclamation mark counts when a space follows. */
export function chineseSentences(text:string):Span[]{
 const cuts:number[]=[];
 const re=/(?:[。！？]+|……)[”’」』）)\]]*|[!?]+["'”’)\]]*(?=\s)|\.["'”’)\]]*(?=\s+[一-鿿“‘「『(（])/g;
 for(let m=re.exec(text);m;m=re.exec(text))cuts.push(m.index+m[0].length);
 return close(text,cuts);
}

// Numbers and Latin-letter words (names, titles, kept terms) that a translation carries over.
function anchors(text:string):Set<string>{
 const out=new Set<string>();
 for(const m of text.matchAll(/\d+(?:[.,]\d+)?|[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]{2,}/g))out.add(m[0].toLowerCase());
 return out;
}

// Which counts of sentences may match each other, and what each costs before lengths are compared.
const BEADS:[number,number,number][]=[[1,1,0],[1,2,.8],[2,1,.8],[1,3,1.6],[3,1,1.6],[2,2,2.5],[1,4,2.4],[4,1,2.4],[1,0,3],[0,1,3]];

/** Sentence pairs of one paragraph and its translation, in order. */
export function alignSentences(english:string,chinese:string):SentencePairs{
 const en=englishSentences(english),zh=chineseSentences(chinese);
 const pairs:SentencePairs={en,zh,groups:[]};
 if(!en.length||!zh.length)return pairs;
 const all=(n:number)=>Array.from({length:n},(_,i)=>i);
 if(en.length===1||zh.length===1){pairs.groups.push({en:all(en.length),zh:all(zh.length)});return pairs;}
 // Lengths as shares of the paragraph, so the language pair's ratio does not matter.
 const share=(spans:Span[])=>{const l=spans.map(s=>s.end-s.start),t=l.reduce((a,b)=>a+b,0)||1;return l.map(x=>x/t);};
 const a=share(en),b=share(zh);
 const enAnchors=en.map(s=>anchors(english.slice(s.start,s.end))),zhAnchors=zh.map(s=>anchors(chinese.slice(s.start,s.end)));
 const sum=(xs:number[],from:number,n:number)=>{let t=0;for(let i=from;i<from+n;i++)t+=xs[i];return t;};
 function cost(i:number,j:number,di:number,dj:number,penalty:number){
  const x=sum(a,i,di),y=sum(b,j,dj);
  let c=penalty+(x-y)**2/((x+y)/2+.02)*12;
  // A number or name found on both sides pulls the two together; found on one side only, it pushes them apart.
  if(di&&dj){
   const left=new Set<string>(),right=new Set<string>();
   for(let k=i;k<i+di;k++)enAnchors[k].forEach(w=>left.add(w));
   for(let k=j;k<j+dj;k++)zhAnchors[k].forEach(w=>right.add(w));
   for(const w of right)c+=left.has(w)?-.8:.3;
  }
  return c;
 }
 const N=en.length,M=zh.length,INF=Infinity;
 const best:number[][]=Array.from({length:N+1},()=>Array(M+1).fill(INF));
 const back:([number,number]|null)[][]=Array.from({length:N+1},()=>Array(M+1).fill(null));
 best[0][0]=0;
 for(let i=0;i<=N;i++)for(let j=0;j<=M;j++){
  if(best[i][j]===INF)continue;
  for(const [di,dj,p] of BEADS){
   if(i+di>N||j+dj>M)continue;
   const c=best[i][j]+cost(i,j,di,dj,p);
   if(c<best[i+di][j+dj]){best[i+di][j+dj]=c;back[i+di][j+dj]=[di,dj];}
  }
 }
 const groups:{en:number[];zh:number[]}[]=[];
 for(let i=N,j=M;i>0||j>0;){
  const [di,dj]=back[i][j]!;
  groups.unshift({en:all(di).map(k=>i-di+k),zh:all(dj).map(k=>j-dj+k)});
  i-=di;j-=dj;
 }
 pairs.groups=groups;
 return pairs;
}

/** The sentences on the other side that match the sentences touching [from, to) on this side. */
export function counterpart(pairs:SentencePairs,side:'en'|'zh',from:number,to:number):{own:number[];other:number[]}{
 const spans=pairs[side],own:number[]=[];
 spans.forEach((s,i)=>{if(from===to?from>=s.start&&from<=s.end:s.start<to&&s.end>from)own.push(i);});
 if(!own.length&&from===to){
  // A click between sentences (on a space) belongs to the sentence before it.
  let before=-1;spans.forEach((s,i)=>{if(s.end<=from)before=i;});if(before>=0)own.push(before);
 }
 const other=new Set<number>(),self=new Set<number>(own);
 const otherSide=side==='en'?'zh':'en';
 for(const g of pairs.groups)if(g[side].some(i=>self.has(i))){g[side].forEach(i=>self.add(i));g[otherSide].forEach(i=>other.add(i));}
 return {own:[...self].sort((x,y)=>x-y),other:[...other].sort((x,y)=>x-y)};
}
