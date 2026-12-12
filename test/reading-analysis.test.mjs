import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {readingIndex,searchReading,hydrateReading,resolveReadingReference,readingOrientation} from '../lib/reading-index.mjs';
import {generateDeepDive,renderReadingCitations,normalizeInquiry} from '../lib/deep-dive.mjs';
import {contentHash} from '../lib/materials.mjs';
import {pipeline} from '../lib/pipeline.mjs';
const QUOTE='Distance is an analytical scale, not an excuse to ignore form.';
const settings={model:'mock',baseUrl:'http://mock/v1',apiKey:'test-only',contextChars:70000,maxOutputTokens:12000};
async function fixture(fn){const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-reading-'));try{
 await mkdir(path.join(dir,'Source'));await mkdir(path.join(dir,'Parsed/r1'),{recursive:true});await mkdir(path.join(dir,'Parsed/r2'),{recursive:true});
 const p={id:'Week_Reading',name:'Scale and form',bbText:'How does distance change interpretation?',files:[],sessions:[]};
 for(const id of ['r1','r2']){const name=id==='r1'?'Moretti [reading].pdf':'Unlocated.pdf',bytes=Buffer.from('original-'+id);await writeFile(path.join(dir,'Source',name),bytes);p.files.push({id,name,stored:name,role:'reading',sha256:contentHash(bytes),parsed:id+'/blocks.json'});}
 const doc={schema:'classroom.blocks.v1',source:{id:'r1',name:p.files[0].name,role:'reading'},blocks:[{id:'r1:h',type:'heading',pageIndex:0,text:'Distance and literary form'},{id:'r1:body',type:'text',pageIndex:1,text:QUOTE},{id:'r1:footnote',type:'footnote',pageIndex:1,text:'The qualification matters: scale does not replace close reading.'},{id:'r1:page',type:'page_number',pageIndex:1,text:'17'},{id:'r1:end',type:'text',pageIndex:3,text:'The exceptional term cartographic resistance appears near the end.'}]};await writeFile(path.join(dir,'Parsed/r1/blocks.json'),JSON.stringify(doc));await writeFile(path.join(dir,'Parsed/r2/blocks.json'),JSON.stringify({schema:'classroom.blocks.v1',source:{id:'r2',name:p.files[1].name,role:'reading'},blocks:[{id:'r2:b1',type:'text',pageIndex:null,text:'Comparison requires attention to unequal language positions.'}]}));
 await fn({p,dir,doc});
 }finally{await rm(dir,{recursive:true,force:true});}}
test('original reference index contains pointers and token counts, preserves real pages/footnotes and retrieves a late passage',()=>fixture(async({p,dir})=>{
 const index=await readingIndex(p,dir),disk=await readFile(path.join(dir,'Parsed/reading_index.json'),'utf8');assert(!disk.includes(QUOTE),'index does not duplicate the article body');assert(index.units.every(u=>!('text' in u)));const selected=searchReading(index,['cartographic resistance']);assert(selected.some(e=>e.pageIndex===3&&e.text.includes('cartographic resistance')));assert(selected.some(e=>e.sourceId==='r2'&&e.pageIndex===null));
 const body=hydrateReading(index,index.units.find(u=>u.blockId==='r1:body'));assert.equal(body.printedPage,'17');assert.equal(body.pageIndex,1);const ref=await resolveReadingReference(p,dir,body.reference);assert.equal(ref.excerpt,QUOTE);assert.equal(ref.printedPage,'17');assert.equal(ref.source,'Moretti [reading].pdf');assert.equal(await readFile(path.join(dir,'Parsed/reading_index.json'),'utf8'),disk);assert.equal((await readingIndex(p,dir)).fingerprint,index.fingerprint);assert(readingOrientation(index).some(e=>e.sourceId==='r2'));
}));
test('source or parsed replacement invalidates old references; missing and removed materials cannot impersonate current originals',()=>fixture(async({p,dir,doc})=>{
 const index=await readingIndex(p,dir),ref=hydrateReading(index,index.units.find(u=>u.blockId==='r1:body'));doc.blocks[1].text+=' A newly restored qualifier.';await writeFile(path.join(dir,'Parsed/r1/blocks.json'),JSON.stringify(doc));assert.notEqual((await readingIndex(p,dir)).fingerprint,index.fingerprint);await assert.rejects(()=>resolveReadingReference(p,dir,ref.reference),/更新/);
 await writeFile(path.join(dir,'Source',p.files[0].stored),'changed original');const next=await readingIndex(p,dir);assert.equal(next.sources[0].available,false);assert(!next.units.some(u=>u.sourceId==='r1'));await assert.rejects(()=>resolveReadingReference({...p,files:[]},dir,ref.reference),/移除/);
 const bad=Buffer.from(JSON.stringify({v:1,s:'r2',b:-1,a:0,z:2})).toString('base64url');await assert.rejects(()=>resolveReadingReference(p,dir,bad),/范围/);
}));
test('AI image observations and recovery status are not indexed as author text; parser printed pages remain distinct from PDF pages',()=>fixture(async({p,dir})=>{
 const doc={schema:'classroom.blocks.v1',source:{id:'r1'},provenance:'local-ai-pdf',sourceHash:p.files[0].sha256,pageCount:2,blocks:[{id:'a',type:'text',pageIndex:1,evidenceKind:'visual_observation',text:'[image_description | Printed page: xv]\nTwo lines cross in a diagram.'},{id:'b',type:'text',pageIndex:1,text:'[AI PDF recovery status] partial'},{id:'c',type:'text',pageIndex:1,evidenceKind:'uncertainty',text:'[Uncertainty] Small text unclear'}]};await writeFile(path.join(dir,'Parsed/r1/blocks.json'),JSON.stringify(doc));const index=await readingIndex(p,dir),unit=hydrateReading(index,index.units.find(u=>u.sourceId==='r1'));assert.equal(index.sources[0].originalUnits,0);assert.equal(unit.evidenceKind,'visual_observation');assert.equal(unit.printedPage,'xv');assert(!unit.text.includes('Printed page'));assert.equal(index.units.filter(u=>u.sourceId==='r1').length,1);assert.equal(index.sources[0].uncertainties.length,1);
 const rendered=renderReadingCitations('> Two lines cross in a diagram. [R1]',[{...unit,cite:'R1'}],p.id);assert.equal(rendered.quoteChecks[0].verified,false);assert.match(rendered.text,/非作者原文/);
}));
test('inquiry normalization accepts ordinary question shapes without model-managed IDs',()=>{
 assert.equal(normalizeInquiry({questions:['Does scale change form?']}).issues[0].searchQueries[0],'Does scale change form?');assert.deepEqual(normalizeInquiry({issues:[{title:'What is comparison?',searchQueries:'comparison'}]}).issues[0].searchQueries,['comparison']);assert.equal(normalizeInquiry('Why compare?').centralQuestion,'Why compare?');
});
test('problem-driven analysis receives retrieved originals, verifies exact blockquotes, flags invented citations and reuses stable results',()=>fixture(async({p,dir,doc})=>{
 const prompts={deep_dive_plan:'Deep Dive issue plan',deep_dive:'Deep Dive / problem-driven',weekly_synthesis:'Weekly synthesis / questions'},requests=[];const call=async(s,system,user)=>{const input=JSON.parse(user);requests.push({system,input});if(system==='Deep Dive issue plan')return JSON.stringify({centralQuestion:'Does distance erase literary form?',issues:[{question:'Does scale replace close reading?',significance:'The class disputes this inference.',searchQueries:['analytical scale ignore form','close reading qualification']}]});const e=input.readingEvidence.find(e=>e.text.includes(QUOTE));assert(e);assert.equal(e.pageIndex,1);assert.equal(e.printedPage,'17');assert(input.inquiryPlan.issues[0].question.includes('scale'));assert(input.readingCoverage.exhaustive===false);return `## Does scale replace form?\n\n**Reading says**: scale is a choice, not an abolition. [${e.cite}]\n\n> ${QUOTE} [${e.cite}]\n\n> Distance abolishes all forms. [${e.cite}]\n\n**Analysis**: the inference is contested. [R999]`;};
 const model=await pipeline(dir,settings,{scope:'session:s',call}),options={project:p,dir,model,prompts,stage:async()=>{},context:'Navigation summary only: the author abolishes all form.',session:{id:'s',type:'Seminar',title:'Seminar'},classroomEvidence:['[Session s | SRT 00:01:00,000 | Student] Why would scale erase form?']};
 const result=await generateDeepDive(options);assert.match(result.text,/reading-reference\?ref=/);assert.match(result.text,/PDF 第 2 页/);assert.match(result.text,/来源待核对：R999/);assert.deepEqual(result.metadata.quoteChecks.map(q=>q.verified),[true,false]);assert.equal(result.metadata.citationIssues.length,2);assert.equal(result.metadata.centralQuestion,'Does distance erase literary form?');assert.equal(requests.length,2);await generateDeepDive(options);assert.equal(requests.length,2,'unchanged Reading and class evidence reuse both planning and writing');
 const previous=result.metadata.indexFingerprint;doc.blocks[1].text+=' This is a restored qualifier.';await writeFile(path.join(dir,'Parsed/r1/blocks.json'),JSON.stringify(doc));const next=await generateDeepDive(options);assert.notEqual(next.metadata.indexFingerprint,previous);assert.equal(requests.length,4);
}));
test('malformed question planning falls back to evidence-led writing, without blocking the already separate transcript',()=>fixture(async({p,dir})=>{
 let writer=0;const model=await pipeline(dir,settings,{call:async(s,sys,user)=>{if(sys==='plan')return 'not json';writer++;const v=JSON.parse(user);assert.equal(v.planningStatus,'fallback');assert(v.readingEvidence.length);return '## A grounded question\n\n**Analysis**: evidence leaves this unresolved.';}});
 const result=await generateDeepDive({project:p,dir,model,prompts:{deep_dive_plan:'plan',deep_dive:'write'},stage:async()=>{},context:'Navigation',session:{id:'s'},classroomEvidence:[]});assert.equal(writer,1);assert.equal(result.metadata.planningStatus,'fallback');assert.match(result.text,/自动规划|问题规划未完成/);
}));
test('quotation check: bracketed omissions, line-break hyphens and first-letter case pass; titles and changed case elsewhere do not count or fail',()=>{
 const evidence=[{cite:'R1',evidenceKind:'original',text:'Distance is an ana- lytical scale, not an excuse to ignore form.',source:'M.pdf',pageIndex:0,reference:'x'}];
 const r=renderReadingCitations([
  '"Distance is an analytical scale [...] ignore form." [R1]',
  '"distance is an analytical scale" [R1]',
  '本雅明在“The Work of Art in the Age of Mechanical Reproduction”[R1]中提出',
  '"distance is an Analytical scale" [R1]',
 ].join('\n\n'),evidence,'p');
 assert.deepEqual(r.quoteChecks.map(q=>q.verified),[true,true,false],'the title is not checked as a quotation');
});
