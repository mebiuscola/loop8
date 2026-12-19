import test from 'node:test';
import assert from 'node:assert/strict';
import {translationBatches} from '../lib/translation-batch.mjs';
import {simulateBatches,fixtures} from '../scripts/reference-batch-simulation.mjs';
import {planReferenceBatches} from '../lib/reference-batches.mjs';

for(const {name,items,terms} of fixtures()){
 test('合成分批保序与预算 · '+name,()=>{
  const baseline=translationBatches(items,{maxItems:12,maxChars:4000,samePage:false});
  for(const limit of [12,16,20,24]){
   const plan=simulateBatches(items,terms,limit);
   assert.deepEqual(plan.flatMap(b=>b.items),items);
   assert.equal(new Set(plan.flatMap(b=>b.items.map(i=>i.id))).size,items.length);
   if(limit===12)assert.deepEqual(plan.map(b=>b.items),baseline);
   for(const b of plan){
    assert.ok(b.items.length<=limit);assert.ok(b.chars<=4000||b.items.length===1);
    if(b.items.length>12){
     assert.ok(b.chars<=2400);assert.ok(b.items.every(i=>i.english.length<=200));
     assert.ok(b.inputChars+b.outputReserve+1800<=20000);
     assert.ok(b.outputReserve<=4096);
    }
   }
   if(limit>12&&['短脚注','书目','标题','极短尾批'].includes(name))assert.ok(plan.length<baseline.length);
   if(['长引文','超长单段','普通长段','密集术语'].includes(name))assert.equal(plan.length,baseline.length);
  }
 });
}
test('默认按原有边界分批，准确标注结束原因',()=>{
 const items=Array.from({length:15},(_,i)=>({id:String(i+1),english:'a'.repeat(i<12?50:1800)}));
 const plan=planReferenceBatches(items,4000);
 assert.deepEqual(plan.map(b=>[b.items.length,b.reason]),[[12,'items'],[2,'chars'],[1,'end']]);
});
test('候选对小上下文、低输出预算回退，短尾向前均分',()=>{
 const {items,terms}=fixtures()[0];
 for(const options of [{contextChars:4500},{outputBudget:900}]){
  const batches=simulateBatches(items,terms,24,options);
  assert.ok(batches.every(b=>b.items.length<=12));
 }
 const balanced=simulateBatches(items.slice(0,49),terms,16);
 assert.deepEqual(balanced.map(b=>b.items.length),[16,16,9,8]);
});
