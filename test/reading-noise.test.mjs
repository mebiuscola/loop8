import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {downloadNotice,invisibleText,hiddenBlocks} from '../lib/reading-noise.mjs';
import {pageBlocks} from '../lib/pdf-text.mjs';
import {readingIndex} from '../lib/reading-index.mjs';
import {referenceDocument} from '../lib/reference-study.mjs';
import {contentHash} from '../lib/materials.mjs';

// All wording below is invented; addresses are from the documentation ranges.
const W=510,H=802;
const item=(str,x,y,size=7.6,eol=true)=>({str,transform:[size,0,0,size,x,y],width:str.length*size*0.45,height:size,hasEOL:eol});
const stamp=[item('This content downloaded from',245,55,8),...Array.from({length:12},()=>item('\u0000',158,45,8)),item('192.0.2.10 on Thu, 03 D ec 2026 02:51:36 UTC',150,45,8),item('All use subject to https://about.jstor.org/terms',170,33,8)];

test('JSTOR download notices and control-character lines are recognised; a paragraph that quotes one is not',()=>{
 for(const text of ['This content downloaded from','192.0.2.10 on Thu, 03 D ec 2026 02:51:36 UTC','2001:db8::1 on Mon, 01 Jan 2024 00:00:00 UTC','All use subject to https://about.jstor.org/terms','This content downloaded from 198.51.100.7 on Thu, 03 Dec 2026 02:51:36 UTC All use subject to https://about.jstor.org/terms'])
  assert(downloadNotice(text),text);
 for(const text of ['The archive notes that this content downloaded from the library was incomplete, and the scholars who used it '.repeat(4),'Chapter 3 on Thu and Fri','In 1984 on Tuesday the strike began.'])
  assert(!downloadNotice(text),text);
 assert(invisibleText('\u0000'));assert(invisibleText(' ​\u0001 '));assert(!invisibleText('—'));assert(!invisibleText('a'));
});

test('a scanned page: notices and filler lines are set aside, OCR lines of one paragraph stay together, a real indent still starts one',()=>{
 // OCR gives each line its own size and a wandering left edge; one indented paragraph start.
 const sizes=[7.42,8.64,8.98,7.47,8.2,7.62,7.23,8.01,7.52,7.91,7.86,7.62,7.23,7.47];
 const xs=[35,40.5,34.8,39.9,35.6,40.3,36.2,34.5,38.9,35.1,46.8,36.0,35.4,39.1];
 const words=['found that the old harbour ledgers recorded every cargo by','weight alone, so that the sailors who loaded the ships','appear nowhere in them. The clerk who kept them wrote in','three languages and switched between them in mid-sentence','whenever the subject turned to money, weather or the long','delays at the customs house, a habit the essay returns to','again and again with care for the workers whose names are','mostly lost and whose labour shaped the port and the town','that grew around it, and that the critic insists on reading.','The ledger is therefore the frame of the whole argument.','A second paragraph begins here with an indented first line','that the scan places a little to the right of the margin','and continues back at the margin for several more lines','before it ends with a full stop at the close of the page.'];
 const body=words.map((w,i)=>item(w,xs[i],700-i*12.2,sizes[i]));
 const {blocks}=pageBlocks([...body,...stamp],W,H);
 const text=blocks.filter(b=>b.type==='text');
 assert.equal(text.length,2,JSON.stringify(text.map(b=>b.text.slice(0,30))));
 assert.match(text[0].text,/^found that the old harbour .*the whole argument\.$/);
 assert(text[1].text.startsWith('A second paragraph'));
 assert.deepEqual(blocks.filter(b=>b.type==='discarded').map(b=>b.text.slice(0,12)),['This content','192.0.2.10 o','All use subj']);
 assert(!blocks.some(b=>invisibleText(b.text)),'no empty filler block is left');
});

test('a scanned paragraph continues into the next column, past short lines beside a box and a large stray OCR symbol',()=>{
 const left=['Whenever the question of maps comes up, what often comes first to','mind is a conversation I overheard years ago between two friends','who were then about seven, about the cards that they had traded','and sorted all through the long summer before the school year','began again, and through which they learned much of the history','of the coast and its quarrels through sailing; they saw the de-','cline of two fleets from the end of the pier. They'].map((w,i)=>item(w,35+(i%2)*3,700-i*12.2,[7.4,8.6,7.5,8.2,7.6,7.2,8.0][i]));
 // Narrow lines beside a box at the top of the right column, then the full width again.
 const right=[item('learned the meaning of com-',265,700,7.5),item('pass bearings, what it means for',262,687.8,8.9),item('a small boat to be steered and',266,675.6,7.4),item('trimmed by somebody else.',263,663.4,8.2),
  // OCR read this whole line at a much larger size because of the tall symbol.
  item('? They knew something about',262,651.2,11.7),item('tides, shoals, lighthouses and the way the harbour',262,639,7.6),item('pilots spoke to each other, and the essay ends here.',264,626.8,7.9)];
 const {blocks}=pageBlocks([...left,...right],W,H);
 const text=blocks.filter(b=>b.type==='text');
 assert.equal(text.length,1,JSON.stringify(text.map(b=>b.text.slice(0,24))));
 assert.match(text[0].text,/end of the pier\. They learned the meaning of compass bearings, .* by somebody else\. \? They knew something about tides/);
 assert.match(text[0].text,/decline of two fleets/);
});

test('a born-digital page keeps its exact rules: a heading in larger type stays apart from the body',()=>{
 const lines=['Comparative Method',...Array.from({length:9},(_,i)=>'Body line '+i+' continues the argument about scale and form in reading')];
 const items=lines.map((l,i)=>item(l,60,700-i*14,i===0?12:10));
 const {blocks}=pageBlocks(items,595,842);
 assert.deepEqual(blocks.filter(b=>b.type==='text').map(b=>b.text.split(' ')[0]),['Comparative','Body']);
});

test('the cover sheet and stamps repeated on most pages leave the reading text; the article stays',()=>{
 const blocks=[{type:'text',pageIndex:0,text:'A Learned Society is collaborating with JSTOR to digitize, preserve and extend access to A Journal'},{type:'image',pageIndex:0,image:'cover.jpg'},{type:'text',pageIndex:0,text:'Stable URL'}];
 const topics=['ledgers','the harbour','tides','the town','memory'];
 for(let p=1;p<=5;p++)blocks.push({type:'text',pageIndex:p,text:'Body of page '+p+' about '+topics[p-1]+', long enough to read.'},{type:'footer',pageIndex:p,text:'Downloaded by the Library on '+(p+10)+' May 2025'},{type:'text',pageIndex:p,text:'This content downloaded from 192.0.2.'+p+' on Thu, 03 Dec 2026 02:51:36 UTC'},{type:'text',pageIndex:p,text:'\u0000'});
 const hidden=hiddenBlocks({blocks});
 const kept=blocks.filter((b,i)=>!hidden.has(i));
 assert.deepEqual(kept.map(b=>b.pageIndex),[1,2,3,4,5]);
 assert(kept.every(b=>b.text.startsWith('Body of page')));
 // Without the cover marks, the first page is the article's own and stays.
 assert.equal(hiddenBlocks({blocks:[{type:'text',pageIndex:0,text:'An article that begins on its first page.'},{type:'text',pageIndex:1,text:'And continues.'}]}).size,0);
});

test('the reference reader of an already parsed reading leaves the notices out without parsing again',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-noise-'));
 try{
  await mkdir(path.join(dir,'Source'));await mkdir(path.join(dir,'Parsed','r1'),{recursive:true});
  const bytes=Buffer.from('original-r1');await writeFile(path.join(dir,'Source','Scan.pdf'),bytes);
  const p={id:'Week_Noise',name:'Noise',files:[{id:'r1',name:'Scan.pdf',stored:'Scan.pdf',role:'reading',sha256:contentHash(bytes),parsed:'r1/blocks.json',parseSource:'mineru'}],sessions:[]};
  const doc={schema:'classroom.blocks.v1',source:{id:'r1',name:'Scan.pdf',role:'reading'},blocks:[
   {id:'r1:b1',type:'text',pageIndex:0,text:'The essay opens with the harbour.'},
   {id:'r1:b2',type:'page_footnote',pageIndex:0,text:'This content downloaded from 192.0.2.10 on Thu, 03 Dec 2026 02:51:36 UTC'},
   {id:'r1:b3',type:'text',pageIndex:0,text:'\u0000'},
   {id:'r1:b4',type:'text',pageIndex:1,text:'It closes with the town.'},
   {id:'r1:b5',type:'footer',pageIndex:1,text:'All use subject to https://about.jstor.org/terms'}]};
  await writeFile(path.join(dir,'Parsed','r1','blocks.json'),JSON.stringify(doc));
  // An index written by the previous version is rebuilt, not reused.
  await writeFile(path.join(dir,'Parsed','reading_index.json'),JSON.stringify({schema:'classroom.reading-index.v2',fingerprint:'old',sources:[],units:[]}));
  const {units}=await referenceDocument(p,p.files[0],dir);
  assert.deepEqual(units.map(u=>u.text),['The essay opens with the harbour.','It closes with the town.']);
  const index=await readingIndex(p,dir);
  assert.equal(index.sources[0].hiddenBlocks,3);
 }finally{await rm(dir,{recursive:true,force:true});}
});
