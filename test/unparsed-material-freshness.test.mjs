import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {materialInputs,refreshMaterialInputs} from '../lib/material-inputs.mjs';
import {materialChanges,weeklyState} from '../lib/workflow.mjs';

// docs/UI-ISSUES.md 2026-12-11: a reading uploaded but not parsed yet is skipped by Deep Dives, so a
// Deep Dive made while it waits must not show "新增《…》· 建议更新" right away. Once it is parsed,
// it is new material and the Deep Dive is out of date.
async function week(){
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-unparsed-'));
 await mkdir(path.join(dir,'Parsed','ref'),{recursive:true});await mkdir(path.join(dir,'Source'),{recursive:true});
 await writeFile(path.join(dir,'Parsed','ref','blocks.json'),JSON.stringify({blocks:[{type:'text',text:'Reading text',page_idx:0}]}));
 await writeFile(path.join(dir,'Source','Waiting.pdf'),'%PDF-1.4 not parsed yet');await writeFile(path.join(dir,'Source','BB.md'),'Week notes');
 const p={materialRevision:1,bbText:'Course intro',sessions:[],files:[
  {id:'ref',role:'reading',name:'Reading.pdf',stored:'Reading.pdf',parsed:'ref/blocks.json',parseStatus:'ready'},
  {id:'wait',role:'reading',name:'Waiting.pdf',stored:'Waiting.pdf',parseStatus:'pending'},
  {id:'notes',role:'bb',name:'BB.md',stored:'BB.md'}]};
 return {dir,p};
}

test('a reading that is not parsed yet is marked pending in the week fingerprints',async()=>{
 const {dir,p}=await week();
 try{
  const inputs=await materialInputs(p,dir);
  assert.equal(inputs.wait.pending,true);
  assert.equal(inputs.ref.pending,undefined);assert.equal(inputs.BB_Info.pending,undefined);
  assert.equal(inputs.notes.pending,undefined,'a text course description is read as it is, without parsing');
  p.files[1].parseStatus='failed';p.files[1].parsed='wait/blocks.json';
  assert.equal((await materialInputs(p,dir)).wait.pending,true,'a failed parse is not usable either');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('a Deep Dive made while a reading waits for parsing stays current until that reading is parsed',async()=>{
 const {dir,p}=await week();
 try{
  await refreshMaterialInputs(p,dir);
  // What the Deep Dive read: everything except the reading that is not parsed.
  const read=Object.fromEntries(Object.entries(p.materialInputs.sources).filter(([id])=>id!=='wait').map(([id,v])=>[id,{name:v.name,role:v.role,hash:v.hash}]));
  p.weekly={generation:'w',materialInputs:read,materialRevision:1,selectedSessionIds:[],availableSessionIds:[],knownSessionIds:[],sessionInputs:[]};
  assert.deepEqual(materialChanges(p,read),[]);
  assert.equal(weeklyState(p).stale,false);
  // The reading is parsed: now it is new material.
  await mkdir(path.join(dir,'Parsed','wait'),{recursive:true});
  await writeFile(path.join(dir,'Parsed','wait','blocks.json'),JSON.stringify({blocks:[{type:'text',text:'Now readable',page_idx:0}]}));
  Object.assign(p.files[1],{parsed:'wait/blocks.json',parseStatus:'ready'});p.materialRevision++;
  await refreshMaterialInputs(p,dir);
  assert.deepEqual(materialChanges(p,read),[{id:'wait',name:'Waiting.pdf',change:'added'}]);
  assert.equal(weeklyState(p).stale,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('week fingerprints saved before pending existed are recomputed once',async()=>{
 const {dir,p}=await week();
 try{
  p.materialInputs={revision:1,sources:{wait:{name:'Waiting.pdf',role:'reading',hash:'x'}}};
  assert.equal(await refreshMaterialInputs(p,dir),true);
  assert.equal(p.materialInputs.sources.wait.pending,true);
  assert.equal(await refreshMaterialInputs(p,dir),false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
