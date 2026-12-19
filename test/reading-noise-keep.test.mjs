// Card 041: short lines of the work that repeat with only their numbers changed must stay in the
// reading; true running heads, footers, JSTOR notices and covers still leave it. All text below is
// invented; no model is called (a fetch that is called fails the test).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {hiddenBlocks,readingNoise} from '../lib/reading-noise.mjs';
import {readingIndex} from '../lib/reading-index.mjs';
import {referenceDocument,referenceProgress,translateReference} from '../lib/reference-study.mjs';
import {contentListDocument,contentHash} from '../lib/materials.mjs';
import {readingParagraphs} from '../lib/reading-paragraphs.mjs';

const motif=n=>`Motif ${n} in literature is not necessarily fixed (p. ${49+n}).`;
const body=(topic,page)=>`The essay turns on page ${page} to ${topic}, and it reads the passage slowly, sentence by sentence.`;
const block=(type,text,page,extra={})=>({type,text,page_idx:page,...extra});
const docOf=list=>contentListDocument(list,{id:'ref',name:'Reading.pdf',role:'reading'});
const keptTexts=list=>{const doc=docOf(list),hidden=hiddenBlocks(doc);return doc.blocks.filter((b,i)=>!hidden.has(i)).map(b=>b.text);};
const printed=(page,first=45)=>block('page_number',String(first+page),page);

/** The four-page reading of the report: 3 body paragraphs and 11 numbered motif lines on three pages. */
function motifReading(){
 const list=[block('text',body('the question of motifs',1),0)];
 for(let n=1;n<=4;n++)list.push(block('text',motif(n),0));
 for(let n=5;n<=8;n++)list.push(block('text',motif(n),1));
 list.push(block('text',body('variation',2),1));
 for(let n=9;n<=11;n++)list.push(block('text',motif(n),2));
 list.push(block('text',body('the end of the argument',4),3));
 return list;
}

async function setup(list){
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-noise-keep-'));
 const file={id:'ref',role:'reading',name:'Reading.pdf',stored:'Reading.pdf',parsed:'ref/blocks.json',parseStatus:'ready'};
 const p={id:'Week_K',name:'Keep week',files:[file],sessions:[],materialRevision:1,revision:1,outputStorageVersion:1};
 await mkdir(path.join(dir,'Parsed','ref'),{recursive:true});await mkdir(path.join(dir,'Source'),{recursive:true});
 await writeFile(path.join(dir,'Source','Reading.pdf'),'pdf');
 await writeFile(path.join(dir,'Parsed','ref','blocks.json'),JSON.stringify(docOf(list)));
 return {dir,file,p};
}

/** No model, no network: any request fails the test. */
async function offline(work){
 const original=globalThis.fetch,calls=[];
 globalThis.fetch=async(...args)=>{calls.push(String(args[0]));throw Error('no network in this test');};
 try{await work();}finally{globalThis.fetch=original;}
 assert.deepEqual(calls,[],'no request was sent');
}

test('1–2. eleven body lines that differ only in their numbers all stay; the reading has its 14 paragraphs',async()=>{
 const list=motifReading();
 assert.deepEqual(keptTexts(list),list.map(b=>b.text),'nothing is set aside');
 const {dir,file,p}=await setup(list);
 try{await offline(async()=>{
  const {units}=await referenceDocument(p,file,dir);
  assert.equal(units.length,14);
  assert.deepEqual(units.map(u=>u.text),list.map(b=>b.text),'in the order of the work');
  assert.deepEqual(units.filter(u=>u.text.startsWith('Motif')).map(u=>u.pageIndex),[0,0,0,0,1,1,1,1,2,2,2]);
 });}finally{await rm(dir,{recursive:true,force:true});}
});

test('the same lines told apart by letters stayed before and still stay',()=>{
 const list=motifReading().map(b=>({...b,text:b.text.replace(/Motif (\d+)/,(_,n)=>'Motif '+'abcdefghijk'[n-1]).replace(/\(p\. \d+\)/,'(p. l)')}));
 assert.equal(keptTexts(list).length,14);
});

test('3. a bibliography: one author, the same title in different years, one entry at the foot of each page',()=>{
 const years=[1998,2004,2011];
 for(const type of ['text','ref_text']){
  const list=[];
  for(let page=0;page<4;page++){list.push(block('text',body('the sources',page+1),page));if(page<3)list.push(block(type,`Lindqvist, Maja. The Motif and Its Variants. Uppsala: Fabula Press, ${years[page]}.`,page));list.push(printed(page));}
  assert.equal(keptTexts(list).filter(t=>t.startsWith('Lindqvist')).length,3,type);
 }
 // A whole page of entries that differ only in year and edition number.
 const entries=[];for(let page=0;page<3;page++)for(let k=0;k<4;k++)entries.push(block('text',`Lindqvist, Maja. Motif Studies, vol. ${k+1}. Uppsala: Fabula Press, ${1990+page*4+k}.`,page));
 entries.push(block('text',body('late work',4),3));
 assert.equal(keptTexts(entries).length,13);
});

test('4. a quotation cited at the foot of each page, only the page cited changes',()=>{
 const pages=[112,118,131],list=[];
 for(let page=0;page<4;page++){list.push(block('text',body('the quotation',page+1),page));if(page<3)list.push(block('text',`“The motif returns, altered, in every retelling” (Lindqvist 2004, ${pages[page]})`,page));list.push(printed(page));}
 assert.equal(keptTexts(list).filter(t=>t.startsWith('“The motif')).length,3);
});

test('5. numbered footnotes and endnotes, as footnotes or as body text, stay',()=>{
 for(const type of ['page_footnote','footnote','text']){
  const list=[];
  for(let page=0;page<4;page++){list.push(block('text',body('the notes',page+1),page));if(page<3)list.push(block(type,`${page+1} Ibid., Lindqvist, The Motif, 45`,page));list.push(printed(page));}
  assert.equal(keptTexts(list).filter(t=>/Ibid/.test(t)).length,3,type);
 }
 // Endnotes: many to a page, numbered in sequence.
 const notes=[];let n=1;for(let page=0;page<3;page++)for(let k=0;k<5;k++)notes.push(block('text',`${n++}. See Lindqvist, The Motif, ${40+n}.`,page));
 notes.push(block('text',body('the last page',4),3));
 assert.equal(keptTexts(notes).length,16);
});

test('6. a refrain repeated in a poem stays, also once on each page',()=>{
 const refrain='And still the river keeps its name.';
 const stanza=page=>[block('text','Over the stones the evening falls, page '+(page+1)+',',page),block('text',refrain,page),block('text','the ferry waits, the lantern calls;',page),block('text',refrain,page),block('text','Under the bridge the swallows turn.',page)];
 const list=[0,1,2,3].flatMap(stanza);
 assert.equal(keptTexts(list).filter(t=>t===refrain).length,8);
 const once=[0,1,2,3].flatMap(page=>[block('text','Over the stones the evening falls, page '+(page+1)+',',page),block('text',refrain,page),block('text','Under the bridge the swallows turn.',page)]);
 assert.equal(keptTexts(once).filter(t=>t===refrain).length,4);
});

test('7. a line spoken again and again in a play stays',()=>{
 const line='CHORUS. The tide comes in, the tide goes out.';
 const list=[];for(let page=0;page<4;page++)list.push(block('text','MARA. Then I will wait here until morning, act '+(page+1)+'.',page),block('text',line,page),block('text','PILOT. You will wait a long time.',page),block('text',line,page));
 assert.equal(keptTexts(list).filter(t=>t===line).length,8);
});

test('8. numbered section headings at the top of the pages stay',()=>{
 const list=[];
 for(let page=0;page<4;page++){if(page<3)list.push(block('text',`Section ${page+1}. The Motif Across Languages`,page,{text_level:1}));list.push(block('text',body('the section',page+1),page),printed(page));}
 assert.equal(keptTexts(list).filter(t=>t.startsWith('Section')).length,3);
 // Without printed page numbers either.
 assert.equal(keptTexts(list.filter(b=>b.type!=='page_number')).filter(t=>t.startsWith('Section')).length,3);
});

test('9. many propositions in the same form stay',()=>{
 const list=[];let n=1;for(let page=0;page<3;page++)for(let k=0;k<4;k++)list.push(block('text',`Proposition ${n}: a motif is recognised only in its repetition ${n++}.`,page));
 list.push(block('text',body('the propositions',4),3));
 assert.equal(keptTexts(list).length,13);
});

test('10. true running heads and footers leave the reading, also two stacked lines and the page’s own number',()=>{
 const list=[];
 for(let page=0;page<5;page++)list.push(
  block('text','COMPARATIVE STUDIES IN MOTIF AND MEMORY',page),
  block('text',`${45+page} Maja Lindqvist · The Motif`,page),
  block('text',body(['ledgers','harbours','tides','towns','memory'][page],page+1),page),
  printed(page),
  block('footer','Copyright © 2004 Fabula Press. All rights reserved.',page));
 assert.deepEqual(keptTexts(list).filter(t=>!/^\d+$/.test(t)),[0,1,2,3,4].map(page=>body(['ledgers','harbours','tides','towns','memory'][page],page+1)));
 const {reasons,restored}=readingNoise(docOf(list));
 assert.equal(reasons.repeated,15);assert.equal(restored.size,0);
 // The same head in title case read as body text could be a refrain: it stays (left in, not lost).
 const titled=list.map(b=>b.text==='COMPARATIVE STUDIES IN MOTIF AND MEMORY'?{...b,text:'Comparative Studies in Motif and Memory'}:b);
 assert.equal(keptTexts(titled).filter(t=>t.startsWith('Comparative')).length,5);
 // The same footer read as body text ends like a sentence: it stays rather than risk a line of the work.
 const unmarked=list.map(b=>b.type==='footer'?{...b,type:'text'}:b);
 assert.equal(keptTexts(unmarked).filter(t=>t.startsWith('Copyright')).length,5);
 // A footer the parser marked, with a date that changes (as before card 041).
 const marked=[];for(let p=1;p<=5;p++)marked.push(block('text',body('the harbour',p),p-1),block('footer','Downloaded by the Library on '+(p+10)+' May 2025',p-1));
 assert.equal(keptTexts(marked).length,5);
});

test('a numbered running head with no printed page numbers to check it against stays (left in, not lost)',()=>{
 const list=[];for(let page=0;page<4;page++)list.push(block('text',`${page+1} THE MOTIF IN LITERATURE`,page),block('text',body('the motif',page+1),page));
 const {hidden,restored}=readingNoise(docOf(list));
 assert.equal(hidden.size,0);
 // The rule before card 041 set aside the heads and also the body paragraphs: they differ only in the page named.
 assert.equal(restored.size,8);
});

test('11–13. JSTOR download notices, the JSTOR cover sheet and invisible lines still leave the reading',()=>{
 const list=[block('text','A Learned Society is collaborating with JSTOR to digitize, preserve and extend access to A Journal',0),block('text','Stable URL',0)];
 for(let page=1;page<=4;page++)list.push(block('text',body('the article',page),page),block('text','This content downloaded from 192.0.2.'+page+' on Thu, 03 Dec 2026 02:51:36 UTC',page),block('text','All use subject to https://about.jstor.org/terms',page),block('text','\u0000\u200b',page));
 assert.deepEqual(keptTexts(list),[1,2,3,4].map(page=>body('the article',page)));
 assert.deepEqual(readingNoise(docOf(list)).reasons,{notice:8,invisible:4,cover:2,repeated:0,readmitted:0});
});

/** A paragraph runs from page 1 to page 2 past a footnote and two motif lines; motif lines are on three pages. */
function runningReading(){
 const start='The argument of the essay is that a motif is never simply repeated: each time it comes back, the context around it has moved, and what the reader recognises is not the motif itself but';
 return [
  block('text',start,0),
  block('page_footnote','1 On recognition see Lindqvist, The Motif, 12.',0),
  block('text',motif(1),0),block('text',motif(2),0),
  block('text',motif(3),1),
  block('text','the distance it has travelled since it was last seen.',1),
  block('text',motif(4),2),block('text',body('the second part',3),2),
  block('text',body('the conclusion',4),3),
 ];
}
const joinedRunning='The argument of the essay is that a motif is never simply repeated: each time it comes back, the context around it has moved, and what the reader recognises is not the motif itself but the distance it has travelled since it was last seen.';
const keyOf=(page,kind,text)=>contentHash(JSON.stringify([page,kind,text]))+':1';

test('14. a paragraph across a page break and past a footnote joins; the footnote stays',async()=>{
 const start='The argument of the essay is that a motif is never simply repeated: each time it comes back, the context around it has moved, and what the reader recognises is not the motif itself but';
 const list=[block('text',start,0),block('page_footnote','1 On recognition see Lindqvist, The Motif, 12.',0),block('text','the distance it has travelled since it was last seen.',1),block('text',body('the end',3),2)];
 const {dir,file,p}=await setup(list);
 try{await offline(async()=>{
  const {units}=await referenceDocument(p,file,dir);
  assert.deepEqual(units.map(u=>u.text),[joinedRunning,'1 On recognition see Lindqvist, The Motif, 12.',body('the end',3)]);
  assert.equal(units[0].endPageIndex,1);
 });}finally{await rm(dir,{recursive:true,force:true});}
});

const head=page=>'Each chapter of the study returns to the archive and to the letters that its subject wrote about '+['harbours','ledgers','tides','towns'][page]+', and every chapter ends where the evidence points to';
/** Each page ends mid-sentence and the next starts with a short line that differs only in its numbers. */
function continuedReading(){
 const list=[];
 for(let page=0;page<4;page++){
  if(page>0)list.push(block('text',`the ${1890+page}s, as the letter of page ${12+page} shows.`,page));
  list.push(block('text',head(page),page));
 }
 list.push(block('text','The study ends here.',3));
 return list;
}

test('a line the old rule dropped is read as ordinary text in a reading with no translation saved before',async()=>{
 const {dir,file,p}=await setup(continuedReading());
 try{await offline(async()=>{
  const {units,paragraphRule}=await referenceDocument(p,file,dir);
  assert.equal(paragraphRule,'v4');
  assert.equal(units.length,5);
  assert.equal(units[0].text,head(0)+' the 1891s, as the letter of page 13 shows.','the next page carries the sentence on');
 });}finally{await rm(dir,{recursive:true,force:true});}
});

test('a reading translated before keeps its paragraph boundaries until it is translated again, and records the rule',async()=>{
 const {dir,file,p}=await setup(continuedReading());
 const checkpoint=path.join(dir,'Parsed','ref','reference-translation.json');
 await writeFile(checkpoint,JSON.stringify({entries:{[keyOf(0,'text',[0,1,2,3].map(head).join(' '))]:{chinese:'旧',status:'complete'}}}));
 try{
  const progress=await referenceProgress(p,file,dir);
  assert.equal(progress.paragraphRule,'v3');
  assert.deepEqual(progress.paragraphs.filter(r=>r.english.startsWith('the 189')).map(r=>r.english.slice(0,9)),['the 1891s','the 1892s','the 1893s'],'restored lines stand apart');
  assert.equal(progress.paragraphs[0].chinese,'旧');
  const model={object:async()=>{throw Error('unexpected');},text:async(name,system,user)=>JSON.stringify({translations:JSON.parse(user).items.map(i=>({id:i.id,chinese:'新'}))})};
  const settings={parseConcurrency:1,modelRoutes:{},modelProfiles:[],defaultProfileId:'',model:'fixture',baseUrl:'https://example.test',apiKey:'x'};
  await translateReference(p,file,settings,{dir,model,prompts:{reference_translation:'t',reference_terminology:'',page_break_check:''},stage:async()=>{},putClass:async()=>{},signal:new AbortController().signal,publishResult:async()=>{}});
  assert.equal(JSON.parse(await readFile(checkpoint,'utf8')).paragraphRule,'v3','the rule stays with the saved translations');
  assert.equal((await referenceProgress(p,file,dir)).summary.completed,(await referenceProgress(p,file,dir)).summary.total);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('in a new reading, a running head left in the text is passed over, not joined into the sentence',async()=>{
 const start='Each chapter of the study returns to the archive and to the letters that its subject wrote, and every chapter ends where the evidence points to the work of,';
 const list=[];
 for(let page=0;page<4;page++)list.push(block('text',`${126+page} COMPARATIVE LITERATURE`,page),block('text',page===0?start:'and the novel that followed it on page '+(page+1)+' closes the chapter.',page));
 const {dir,file,p}=await setup(list);
 try{await offline(async()=>{
  const {units,paragraphRule}=await referenceDocument(p,file,dir);
  assert.equal(paragraphRule,'v4');
  assert.equal(units.filter(u=>/COMPARATIVE/.test(u.text)).length,4,'kept, each on its own');
  assert(units.some(u=>u.text===start+' and the novel that followed it on page 2 closes the chapter.'),units.map(u=>u.text).join(' | '));
 });}finally{await rm(dir,{recursive:true,force:true});}
});

test('a refrain without end punctuation at the foot of every page stays',()=>{
 const refrain='And the river keeps its own counsel';
 const list=[];for(let page=0;page<4;page++)list.push(block('text','Over the stones the evening falls on stanza '+(page+1)+',',page),block('text',refrain,page));
 assert.equal(keptTexts(list).filter(t=>t===refrain).length,4);
 // Title case too (a villanelle's refrain); only a line in capitals reads as a running head.
 const titled=list.map(b=>b.text===refrain?{...b,text:'And the River Keeps Its Own Counsel'}:b);
 assert.equal(keptTexts(titled).filter(t=>t.startsWith('And the River')).length,4);
 const caps=list.map(b=>b.text===refrain?{...b,text:'AND THE RIVER KEEPS ITS OWN COUNSEL'}:b);
 assert.equal(keptTexts(caps).filter(t=>t.startsWith('AND THE RIVER')).length,0);
});

test('the paragraph rule is saved before the first translation request',async()=>{
 const {dir,file,p}=await setup(continuedReading());
 const checkpoint=path.join(dir,'Parsed','ref','reference-translation.json');
 const seen=[];
 const model={object:async()=>{throw Error('unexpected');},text:async(name,system,user)=>{seen.push(JSON.parse(await readFile(checkpoint,'utf8')).paragraphRule);return JSON.stringify({translations:JSON.parse(user).items.map(i=>({id:i.id,chinese:'新'}))});}};
 const settings={parseConcurrency:1,modelRoutes:{},modelProfiles:[],defaultProfileId:'',model:'fixture',baseUrl:'https://example.test',apiKey:'x'};
 try{
  await translateReference(p,file,settings,{dir,model,prompts:{reference_translation:'t',reference_terminology:'',page_break_check:''},stage:async()=>{},putClass:async()=>{},signal:new AbortController().signal,publishResult:async()=>{}});
  assert(seen.length>0&&seen.every(r=>r==='v4'),JSON.stringify(seen));
  assert.equal((await referenceProgress(p,file,dir)).paragraphRule,'v4');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('numbers that differ only in leading zeros still need the printed page number',()=>{
 const list=[];['05','5','005','0005'].forEach((n,page)=>list.push(block('text',`Chapter ${n} The Motif`,page),block('text',body('the chapter',page+1),page)));
 assert.equal(keptTexts(list).filter(t=>t.startsWith('Chapter')).length,4);
});

test('15–17. a reading translated before the fix keeps every translation, shows the restored lines to translate, and asks nothing until told',async()=>{
 const {dir,file,p}=await setup(runningReading());
 // Translations saved by the version before card 041, which saw only these four paragraphs.
 const before=[[0,'text',joinedRunning],[0,'page_footnote','1 On recognition see Lindqvist, The Motif, 12.'],[2,'text',body('the second part',3)],[3,'text',body('the conclusion',4)]];
 const entries=Object.fromEntries(before.map(([page,kind,text],i)=>[keyOf(page,kind,text),{chinese:'旧译文 '+(i+1),status:'complete',model:'earlier'}]));
 const checkpoint=path.join(dir,'Parsed','ref','reference-translation.json');
 await writeFile(checkpoint,JSON.stringify({entries}));
 await writeFile(path.join(dir,'Parsed','reading_index.json'),JSON.stringify({schema:'classroom.reading-index.v3',fingerprint:'old',sources:[],units:[]}));
 const parsedBefore=await readFile(path.join(dir,'Parsed','ref','blocks.json'));
 try{
  let progress;
  await offline(async()=>{
   progress=await referenceProgress(p,file,dir);
   const index=await readingIndex(p,dir);
   assert.equal(index.schema,'classroom.reading-index.v5','the old index is rebuilt locally');
   assert.equal(index.units.filter(u=>u.restored).length,4);
   assert.deepEqual(index.sources[0].hiddenReasons,{notice:0,invisible:0,cover:0,repeated:0,readmitted:0});
   assert.equal(index.sources[0].restoredBlocks,4);
  });
  assert.deepEqual(progress.summary,{total:8,completed:4,blocked:0});
  assert.deepEqual(progress.paragraphs.filter(r=>r.status==='complete').map(r=>r.chinese),['旧译文 1','旧译文 2','旧译文 3','旧译文 4']);
  assert.deepEqual(progress.paragraphs.filter(r=>r.status==='pending').map(r=>r.english),[motif(1),motif(2),motif(3),motif(4)]);
  assert.equal(progress.pageBreakChecks.length,0,'no page break to ask about');
  assert.deepEqual(JSON.parse(await readFile(checkpoint,'utf8')),{entries},'reading does not rewrite saved translations');
  assert.deepEqual(await readFile(path.join(dir,'Parsed','ref','blocks.json')),parsedBefore,'the parse is untouched');
  // The glossary built before stays current: the parse did not change.
  await writeFile(path.join(dir,'Parsed','ref','reference-terms.json'),JSON.stringify({schema:'classroom.reference-terms.v1',sourceHash:progress.source.sourceHash,parsedHash:progress.source.parsedHash,status:'complete',terms:[{english:'motif',chinese:'母题',scope:'',pages:[1,2,3]}],parts:{}}));
  // Translating when asked sends only the restored lines; no glossary, no page break check.
  const calls=[];
  const model={
   object:async(name)=>{calls.push(name);throw Error('only batches expected');},
   text:async(name,system,user)=>{calls.push(name);const input=JSON.parse(user);return JSON.stringify({translations:input.items.map(i=>({id:i.id,chinese:'新译文 '+i.english}))});},
  };
  const settings={parseConcurrency:1,modelRoutes:{},modelProfiles:[],defaultProfileId:'',model:'fixture',baseUrl:'https://example.test',apiKey:'x'};
  const summary=await translateReference(p,file,settings,{dir,model,prompts:{reference_translation:'t',reference_terminology:'g',page_break_check:'c'},stage:async()=>{},putClass:async()=>{},signal:new AbortController().signal,publishResult:async()=>{}});
  assert.equal(summary.completed,8);
  assert.equal(calls.length,1);assert.match(calls[0],/批量/);
  const after=await referenceProgress(p,file,dir);
  assert.deepEqual(after.paragraphs.map(r=>r.chinese),['旧译文 1','旧译文 2',...[1,2,3,4].map(n=>'新译文 '+motif(n)),'旧译文 3','旧译文 4']);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('in a new reading, a restored sentence that ends with punctuation keeps its place in the reading order',async()=>{
 const list=[block('text','The argument developed in this chapter shows that',0),block('text',motif(2),0),block('text','and therefore the reading of the chapter has to slow down.',0)];
 for(let page=1;page<4;page++)list.push(block('text',motif(2+page),page),block('text',body('the chapter',page+1),page));
 const {dir,file,p}=await setup(list);
 try{await offline(async()=>{
  const {units}=await referenceDocument(p,file,dir);
  assert.deepEqual(units.slice(0,3).map(u=>u.text),list.slice(0,3).map(b=>b.text));
 });}finally{await rm(dir,{recursive:true,force:true});}
});

test('restored lines in a reading translated before do not change how its page breaks are judged',()=>{
 // 40 paragraphs, 5 of them indented: the text indents its paragraphs, so a flush start on the next page continues.
 const units=[];let k=0;
 for(let i=0;i<40;i++)units.push({unitKey:'u'+k,blockIndex:k++,pageIndex:Math.floor(i/10),kind:'text',text:'Paragraph '+i+' ends here.',indent:i%8===0});
 const long='A long paragraph that runs to the foot of the page and is not finished when the page ends, because the argument continues across the page break into its second half and its examples';
 units.push({unitKey:'u'+k,blockIndex:k++,pageIndex:4,kind:'text',text:long,indent:false});
 units.push({unitKey:'u'+k,blockIndex:k++,pageIndex:5,kind:'text',text:'Moretti takes it up again.',indent:false});
 const before=readingParagraphs(units);
 const restored=Array.from({length:11},(_,i)=>({unitKey:'r'+i,blockIndex:100+i,pageIndex:i%4,kind:'text',text:motif(i+1),indent:false,restored:true,restoredStrict:true}));
 const after=readingParagraphs([...units,...restored]);
 assert.equal(before.find(u=>u.text.startsWith('A long')).text,after.find(u=>u.text.startsWith('A long')).text);
 assert(before.find(u=>u.text.startsWith('A long')).text.endsWith('Moretti takes it up again.'));
});

test('a reading translated before with a partial glossary builds the same glossary parts as before',async()=>{
 const {dir,file,p}=await setup(runningReading());
 const entries={[keyOf(3,'text',body('the conclusion',4))]:{chinese:'旧',status:'complete'}};
 await writeFile(path.join(dir,'Parsed','ref','reference-translation.json'),JSON.stringify({entries}));
 const sent=[];
 const model={
  object:async(name,system,user)=>{const input=JSON.parse(user);sent.push(input.pages.map(x=>x.text).join('\n'));return {terms:[]};},
  text:async(name,system,user)=>JSON.stringify({translations:JSON.parse(user).items.map(i=>({id:i.id,chinese:'新'}))}),
 };
 const settings={parseConcurrency:1,modelRoutes:{},modelProfiles:[],defaultProfileId:'',model:'fixture',baseUrl:'https://example.test',apiKey:'x'};
 try{
  await translateReference(p,file,settings,{dir,model,prompts:{reference_translation:'t',reference_terminology:'g',page_break_check:''},stage:async()=>{},putClass:async()=>{},signal:new AbortController().signal,publishResult:async()=>{}});
  assert.equal(sent.length,1);
  assert(!sent[0].includes('necessarily fixed'),'restored lines are not part of the glossary text');
 }finally{await rm(dir,{recursive:true,force:true});}
});
