// Card 030 fixed acceptance tests: consistent renderings across a lecture and across a reference,
// quotations in Deep Dive checked against the supplied original, and prompts that describe the
// fields the program sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {mergeReferenceTerms,relevantReferenceTerms} from '../lib/reference-terms.mjs';
import {translateScriptSegments} from '../lib/script-translation.mjs';
import {renderReadingCitations} from '../lib/deep-dive.mjs';

const skill=name=>readFile(new URL('../skills/'+name+'.md',import.meta.url),'utf8');

test('one English term from two glossary parts with differently worded senses becomes one entry with the other sense attached',()=>{
 const units=[{text:'Auerbach reads mimesis closely.',pageIndex:0},{text:'Plato condemns mimesis.',pageIndex:4}];
 const terms=mergeReferenceTerms([
  [{english:'mimesis',chinese:'摹仿',scope:'Auerbach 意义上的对现实的再现',pages:[1]}],
  [{english:'Mimesis',chinese:'模仿',scope:'柏拉图批评的模仿',pages:[5]}],
 ],units);
 assert.equal(terms.length,1,'the same English is never sent as two competing entries');
 assert.equal(terms[0].chinese,'摹仿','the reading-order first rendering stays preferred');
 assert.deepEqual(terms[0].pages,[1,5]);
 assert.deepEqual(terms[0].alternatives,['模仿']);
 assert.deepEqual(terms[0].alternativeSenses,[{chinese:'模仿',scope:'柏拉图批评的模仿'}]);
 assert.deepEqual(relevantReferenceTerms(terms,'mimesis again'),[{english:'mimesis',chinese:'摹仿',scope:'Auerbach 意义上的对现实的再现',alternatives:['模仿'],alternativeSenses:[{chinese:'模仿',scope:'柏拉图批评的模仿'}]}]);
 // Same rendering in another part: nothing to choose between.
 const same=mergeReferenceTerms([[{english:'figura',chinese:'喻象',scope:'a',pages:[1]}],[{english:'figura',chinese:'喻象',scope:'b',pages:[2]}]],[{text:'figura',pageIndex:0},{text:'figura',pageIndex:1}]);
 assert.equal(same.length,1);assert.equal(same[0].alternatives,undefined);assert.equal(same[0].alternativeSenses,undefined);
});

test('a lecture is translated with the renderings its earlier paragraphs chose, only where the term occurs',async()=>{
 const segments=[
  {chapter:'Mimesis',speaker:'Lecturer',cueIds:[1],english:'Auerbach opens Mimesis with the scar of Odysseus.'},
  {chapter:'Mimesis',speaker:'Student',cueIds:[2],english:'Why does Auerbach compare Homer with Genesis?'},
  {chapter:'Method',speaker:'Lecturer',cueIds:[3],english:'Let us turn to the method.'},
 ];
 const inputs=[],replies=[
  {chinese:'奥尔巴赫在《摹仿论》开篇讲奥德修斯的伤疤。',terms:[{english:'Auerbach',chinese:'奥尔巴赫'},{english:'Mimesis',chinese:'《摹仿论》'},{english:'Genesis',chinese:'《创世记》'},{english:'',chinese:'空'}]},
  {chinese:'为什么奥尔巴赫把荷马和《创世记》比较？',terms:[{english:'Auerbach',chinese:'奥厄巴赫'},{english:'Homer',chinese:'荷马'}]},
  {chinese:'我们来看方法。'},
 ];
 const stages=[];
 const model={object:async(name,system,user,validate)=>{const input=JSON.parse(user);inputs.push(input);const value=replies[inputs.length-1];validate(value);return value;}};
 const out=await translateScriptSegments({model,prompt:'translation prompt',segments,stage:async text=>stages.push(text)});
 assert.deepEqual(out.map(s=>s.chinese),replies.map(r=>r.chinese));
 assert.deepEqual(out[0].cueIds,[1],'segments keep every field');
 assert.equal(out[0].terms,undefined,'chosen renderings are not stored in the transcript');
 assert.deepEqual(inputs[0],{english:segments[0].english,speaker:'Lecturer',chapter:'Mimesis',returnTerms:true});
 // "Genesis" was not in the first paragraph, so the first reply cannot fix it; "Auerbach" keeps its first rendering.
 assert.deepEqual(inputs[1].establishedTerms,[{english:'Auerbach',chinese:'奥尔巴赫'}]);
 assert.equal(inputs[2].establishedTerms,undefined,'no terms occur in the third paragraph');
 assert.equal(stages.length,3);
 await assert.rejects(translateScriptSegments({model:{object:async(n,s,u,validate)=>{const v={chinese:'  '};validate(v);return v;}},prompt:'p',segments:[segments[0]],stage:async()=>{}}),/chinese/);
});

test('inline quotations and quotations with omissions are checked against the cited original',()=>{
 const evidence=[{cite:'R1',evidenceKind:'original',text:'Distance is an analytical scale, not an excuse to ignore form. The author’s claim is modest.',source:'Moretti.pdf',pageIndex:1,reference:'x'}];
 const md=[
  '作者说距离是 "an analytical scale, not an excuse" [R1]，并非放弃形式。',
  '但他并没有写 "distance abolishes all forms" [R1]。',
  '> Distance is an analytical scale … ignore form. [R1]',
  "> The author's claim is modest. [R1]",
  '> Distance ignores form ... analytical scale [R1]',
  '这是“中文的转述”[R1]，不是原文引文。',
 ].join('\n\n');
 const r=renderReadingCitations(md,evidence,'p');
 assert.deepEqual(r.quoteChecks.map(q=>[q.quote,q.verified]),[
  ['an analytical scale, not an excuse',true],
  ['distance abolishes all forms',false],
  ['Distance is an analytical scale … ignore form.',true],
  ["The author's claim is modest.",true],
  ['Distance ignores form ... analytical scale',false],
 ],'Chinese paraphrase in quotation marks is not treated as an original quotation; omitted parts must appear in order');
 assert.equal(r.issues.filter(i=>i.kind==='quote').length,2);
 const lines=r.text.split('\n\n');
 assert.match(lines[1],/〔引文待核对〕/);assert.doesNotMatch(lines[0],/〔引文待核对〕/);
 assert.match(lines[4],/〔引文待核对〕/);assert.doesNotMatch(lines[2],/〔引文待核对〕/);
});

test('prompts describe the fields the program sends and asks for',async()=>{
 const translation=await skill('translation');
 for(const word of ['establishedTerms','returnTerms','"terms"','[unclear'])assert(translation.includes(word),'translation.md mentions '+word);
 assert.match(await skill('reference_translation'),/alternativeSenses/);
 const script=await skill('class_script');
 assert.match(script,/Lecturer:/,'class_script explains speaker labels written in the SRT');
 assert.match(script,/previousForContinuityOnly[^.]*chapter/,'class_script keeps the chapter title across batches');
 for(const name of ['deep_dive','weekly_synthesis'])assert.match(await skill(name),/inline/i,name+'.md explains inline quotations are checked');
});
