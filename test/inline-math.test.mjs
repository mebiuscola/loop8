import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {contentListDocument} from '../lib/materials.mjs';
import {plainInlineMath} from '../lib/inline-math.mjs';
import {referenceDocument,referenceProgress,translateReference} from '../lib/reference-study.mjs';
import {mineruCloud} from '../lib/mineru-cloud.mjs';

// Card 022: a scanned reading parsed by MinerU carried footnote numbers as LaTeX ("$^{1}$"); the
// reader showed it as typed and the translation copied it. The stored parse is not rewritten:
// what is shown, exported and sent to the model is converted, so keys, notes and translations stay.

test('simple inline LaTeX becomes plain characters',()=>{
 const cases=[
  ['prior to the modern era. $^{1}$ They invoke','prior to the modern era.¹ They invoke'],
  ['era.$^{12}$','era.¹²'],
  ['a claim $^ { 3 }$ here','a claim³ here'],
  ['notes $^{1,2}$ and $^{*}$ and $^{\\dagger}$','notes¹,² and* and†'],
  ['在现代以前并不存在。$^{1}$ 他们把','在现代以前并不存在。¹他们把'],
  ['see $\\S$ 4 and 20 $^{\\circ}$C','see § 4 and 20°C'],
  ['H$_{2}$O and $\\mathrm{H}_{2}\\mathrm{O}$','H₂O and H₂O'],
  ['$1990$ and $x$ and a $\\cdot$ b','1990 and x and a · b'],
  ['p. 3 $\\times$ 4 $\\pm$ 1 $\\to$ 5 $\\ldots$','p. 3 × 4 ± 1 → 5 …'],
 ];
 for(const [input,expected] of cases)assert.equal(plainInlineMath(input),expected,input);
});

test('real formulas, currency and plain text are left alone',()=>{
 for(const text of [
  'It costs $5 and $10 today.',
  'A fraction $\\frac{a}{b}$ stays.',
  'Display math $$x^{2}$$ stays.',
  'Unknown $\\foo{1}$ stays.',
  '“[k]itsch is a product of the industrial revolution” (Art and Culture 9).',
  'a $x y$ b',
  '',
 ])assert.equal(plainInlineMath(text),text,text);
 assert.equal(plainInlineMath(null),'');
 // A price before a footnote does not pair with the footnote's dollar.
 assert.equal(plainInlineMath('It cost $5. Later$^{1}$ he left.'),'It cost $5. Later¹ he left.');
 // A note at the start of a line stays on its line; a raised prefix stays with its word.
 assert.equal(plainInlineMath('end of note.\n$^{2}$ Second note'),'end of note.\n² Second note');
 assert.equal(plainInlineMath('the $^{13}$C isotope'),'the ¹³C isotope');
 // Running it twice changes nothing more.
 const once=plainInlineMath('era. $^{1}$ They');assert.equal(plainInlineMath(once),once);
});

test('MinerU is asked for formulas only when the file is not a reading',async()=>{
 const sent=[];
 const fetch=async(url,init)=>{sent.push(JSON.parse(init.body));return new Response('',{status:500});};
 for(const role of ['reading','ppt'])
  await assert.rejects(mineruCloud({mineruToken:'t'},'/tmp/x.pdf',async()=>{},{fetch,source:{id:'s'+role,name:'x.pdf',role}}),/HTTP 500/);
 assert.equal(sent[0].enable_formula,false,'reading');
 assert.equal(sent[1].enable_formula,true,'courseware');
});

async function setup(texts){
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-inline-math-'));
 const file={id:'ref',role:'reading',name:'Reading.pdf',stored:'Reading.pdf',parsed:'ref/blocks.json',parseStatus:'ready'};
 const p={id:'Week_M',name:'Math week',files:[file],sessions:[],materialRevision:1,revision:1,outputStorageVersion:1};
 await mkdir(path.join(dir,'Parsed','ref'),{recursive:true});await mkdir(path.join(dir,'Source'),{recursive:true});
 await writeFile(path.join(dir,'Source','Reading.pdf'),'pdf');
 await writeFile(path.join(dir,'Parsed','ref','blocks.json'),JSON.stringify(contentListDocument(texts.map(text=>({type:'text',text,page_idx:0})),file)));
 return {dir,file,p};
}

test('stored readings and translations show plain characters and keep their translations',async()=>{
 const {dir,file,p}=await setup(['Not before the modern era. $^{1}$ They invoke the middle class.','Second paragraph.']);
 try{
  const before=await referenceProgress(p,file,dir);
  // A translation saved by an earlier version, under the key of the text as it was parsed.
  const entries={[before.paragraphs[0].key]:{chinese:'在现代以前并不存在。$^{1}$ 他们援引中产阶级。',status:'complete'}};
  await writeFile(path.join(dir,'Parsed','ref','reference-translation.json'),JSON.stringify({entries}));
  const after=await referenceProgress(p,file,dir);
  assert.equal(after.paragraphs[0].english,'Not before the modern era.¹ They invoke the middle class.');
  assert.equal(after.paragraphs[0].chinese,'在现代以前并不存在。¹他们援引中产阶级。');
  assert.equal(after.paragraphs[0].status,'complete','no new translation is needed');
  assert.equal(after.paragraphs[0].key,before.paragraphs[0].key,'keys (and notes on them) stay the same');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('the translation model is sent plain characters',async()=>{
 const {dir,file,p}=await setup(['First claim. $^{1}$ More text.','Second claim $^{2}$.']);
 try{
  const calls=[];
  const model={
   object:async(name,system,user,validate)=>{calls.push(user);const value=name.startsWith('参考文献术语')?{terms:[]}:{chinese:'译文'};validate(value);return value;},
   text:async(name,system,user)=>{calls.push(user);const input=JSON.parse(user);return JSON.stringify({translations:input.items.map(i=>({id:i.id,chinese:'译文 '+i.english}))});},
  };
  const settings={parseConcurrency:1,modelRoutes:{},modelProfiles:[],defaultProfileId:'',model:'fixture',baseUrl:'https://example.test',apiKey:'x'};
  await translateReference(p,file,settings,{dir,model,prompts:{reference_translation:'t',reference_terminology:'g'},stage:async()=>{},putClass:async()=>{},signal:new AbortController().signal});
  assert(calls.length>0);
  for(const user of calls)assert(!user.includes('$^{'),'no LaTeX sent: '+user.slice(0,120));
  assert(calls.some(user=>user.includes('First claim.¹ More text.')));
  const {units}=await referenceDocument(p,file,dir);
  assert.match(units[0].text,/\$\^\{1\}\$/,'the stored parse itself is not rewritten');
 }finally{await rm(dir,{recursive:true,force:true});}
});
