// MinerU writes small raised text in scanned readings (footnote numbers above all) as inline LaTeX:
// "modern era. $^{1}$ They". The reader shows text as typed and the translation copied it, so
// simple spans are turned back into the characters a reader sees on the page (¹, §, ·, H₂O).
// Anything this cannot render exactly (fractions, unknown commands, $$…$$) is left as it is.

const SUP={0:'⁰',1:'¹',2:'²',3:'³',4:'⁴',5:'⁵',6:'⁶',7:'⁷',8:'⁸',9:'⁹','+':'⁺','-':'⁻','=':'⁼','(':'⁽',')':'⁾',
 a:'ᵃ',b:'ᵇ',c:'ᶜ',d:'ᵈ',e:'ᵉ',f:'ᶠ',g:'ᵍ',h:'ʰ',i:'ⁱ',j:'ʲ',k:'ᵏ',l:'ˡ',m:'ᵐ',n:'ⁿ',o:'ᵒ',p:'ᵖ',r:'ʳ',s:'ˢ',t:'ᵗ',u:'ᵘ',v:'ᵛ',w:'ʷ',x:'ˣ',y:'ʸ',z:'ᶻ',
 '*':'*','†':'†','‡':'‡','°':'°','′':'′','″':'″',',':',',' ':''};
const SUB={0:'₀',1:'₁',2:'₂',3:'₃',4:'₄',5:'₅',6:'₆',7:'₇',8:'₈',9:'₉','+':'₊','-':'₋','=':'₌','(':'₍',')':'₎',
 a:'ₐ',e:'ₑ',h:'ₕ',i:'ᵢ',j:'ⱼ',k:'ₖ',l:'ₗ',m:'ₘ',n:'ₙ',o:'ₒ',p:'ₚ',r:'ᵣ',s:'ₛ',t:'ₜ',u:'ᵤ',v:'ᵥ',x:'ₓ',',':',',' ':''};
const SYMBOLS={S:'§',P:'¶',dagger:'†',ddagger:'‡',ast:'*',star:'⋆',cdot:'·',bullet:'•',times:'×',div:'÷',pm:'±',mp:'∓',
 circ:'°',degree:'°',prime:'′',approx:'≈',sim:'~',le:'≤',leq:'≤',ge:'≥',geq:'≥',ne:'≠',neq:'≠',equiv:'≡',
 to:'→',rightarrow:'→',leftarrow:'←',leftrightarrow:'↔',Rightarrow:'⇒',Leftarrow:'⇐',Leftrightarrow:'⇔',
 ldots:'…',dots:'…',cdots:'⋯',infty:'∞',partial:'∂',textendash:'–',textemdash:'—',
 '%':'%','&':'&','#':'#','$':'$','_':'_','{':'{','}':'}'};
const SPACES={',':' ',';':' ',':':' ','!':'',' ':' ',quad:' ',qquad:' '};
const WRAPPERS=new Set(['mathrm','mathit','mathbf','mathsf','mathtt','mathnormal','boldsymbol','operatorname','rm','it','bf']);
const TEXT=new Set(['text','textrm','textit','textbf','textsf','texttt','textup','emph','mbox']);

/** The characters of one $…$ body, or null when it is not a simple span. */
function render(body){
 let i=0,scriptOnly=true,any=false;
 const fail=()=>{throw null;};
 const command=()=>{ // after the backslash
  const m=/^(?:[A-Za-z]+|.)/.exec(body.slice(i));if(!m)fail();i+=m[0].length;return m[0];
 };
 const skip=()=>{while(i<body.length&&/\s/.test(body[i]))i++;};
 // Text-mode argument: kept as written, spaces included; only plain characters.
 const textArg=()=>{skip();if(body[i]!=='{')fail();const end=body.indexOf('}',i);if(end<0)fail();const t=body.slice(i+1,end);if(/[\\{}$^_]/.test(t))fail();i=end+1;return t;};
 // One math atom: a group, a command or a character.
 const atom=()=>{
  skip();if(i>=body.length)fail();
  const c=body[i];
  if(c==='{'){i++;const out=sequence('}',false);if(body[i]!=='}')fail();i++;return out;}
  if(c==='\\'){i++;const name=command();
   if(name in SPACES)return SPACES[name];
   if(name in SYMBOLS)return SYMBOLS[name];
   if(WRAPPERS.has(name))return atom();
   if(TEXT.has(name))return textArg();
   fail();}
  if(c==='~'){i++;return ' ';}
  if(/[}^_$&]/.test(c))fail();
  i++;return c;
 };
 const script=(map)=>{const raw=atom().replace(/\s+/g,' ').trim();if(!raw)fail();let out='';for(const ch of raw){if(!(ch in map))fail();out+=map[ch];}return out;};
 function sequence(stop,top){
  let out='';
  while(true){
   skip();if(i>=body.length||body[i]===stop)return out;
   if(body[i]==='^'||body[i]==='_'){const map=body[i]==='^'?SUP:SUB;i++;out+=script(map);any=true;continue;}
   const piece=atom();if(top&&piece.trim())scriptOnly=false;out+=piece;any=true;
  }
 }
 try{const out=sequence(null,true);if(i!==body.length||!any||!out)return null;return {text:out,scriptOnly};}catch(e){if(e===null)return null;throw e;}
}

const CJK=/[　-〿㐀-鿿＀-￯]/;
/** Plain characters for the simple inline LaTeX spans in a text; everything else unchanged. */
export function plainInlineMath(value){
 const text=typeof value==='string'?value:'';
 if(!text.includes('$'))return text;
 let out='',i=0;
 while(i<text.length){
  const open=text.indexOf('$',i);
  if(open<0){out+=text.slice(i);break;}
  // $$…$$ (display math) and an escaped \$ are kept.
  if(text[open+1]==='$'){const end=text.indexOf('$$',open+2);const stop=end<0?text.length:end+2;out+=text.slice(i,stop);i=stop;continue;}
  if(text[open-1]==='\\'){out+=text.slice(i,open+1);i=open+1;continue;}
  const close=text.indexOf('$',open+1),body=close<0?'':text.slice(open+1,close);
  // Prices ("$5 and $10") are not maths: a body that is not clearly LaTeX must hug its dollars.
  // A plain body (no LaTeX syntax) must be one word hugging its dollars, and the closing dollar must
  // not open the next span ("$5. Later$^{1}$").
  const latex=/[\\^_{}]/.test(body),tight=body&&!/\s/.test(body)&&!/[\d\\^_{]/.test(text[close+1]||'');
  const span=close>open&&!body.includes('\n')&&body.length<=200&&(latex||tight);
  if(!span){out+=text.slice(i,open+1);i=open+1;continue;}
  const result=render(body);
  // A span this cannot render is kept whole, dollars included.
  if(!result){out+=text.slice(i,close+1);i=close+1;continue;}
  let before=text.slice(i,open),after=close+1;
  if(result.scriptOnly){
   // A raised note number sits on the word or punctuation before it.
   // Only when the next word does not start right after it ("the $^{13}$C isotope" stays apart).
   const next=text[close+1]||'';
   if((!next||/^[°′″]+$/.test(result.text)||/[\s.,;:!?)\]}"'’”，。；：！？）]/.test(next))&&/\S[ \t]+$/.test(out+before))before=before.replace(/[ \t]+$/,'');
   if(/^ (?=\S)/.test(text.slice(after))&&CJK.test(text[after+1]))after++;
  }
  out+=before+result.text;i=after;
 }
 return out;
}
