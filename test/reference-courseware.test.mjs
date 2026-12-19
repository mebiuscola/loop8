import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {testPdf} from '../lib/diagnostics.mjs';
import {contentHash} from '../lib/materials.mjs';
import {externalPptDocument,PPT_SCHEMA} from '../lib/ppt-import.mjs';
import {hydrateReading,readingBlock,readingIndex,resolveReadingReference} from '../lib/reading-index.mjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {go,openApp,waitText,text} from './helpers/app.mjs';

test('reference reading and export reuse courseware originals and saved translations without analysis labels',async t=>{
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-reference-courseware-')),id='Week_ReferenceCopy';
 const dir=path.join(data,'classes',id);
 const write=async(name,value)=>{
  const target=path.join(dir,name);
  await mkdir(path.dirname(target),{recursive:true});await writeFile(target,value);
 };
 let child,ui;
 try{
  const bytes=testPdf(),sha256=contentHash(bytes);
  const file={id:'ref',name:'Courseware.pdf',stored:'Courseware.pdf',role:'ppt',sha256,size:bytes.length,parsed:'ref/blocks.json',parseStatus:'ready'};
  const empty={...file,id:'empty',name:'No original.pdf',stored:'No original.pdf',parsed:'empty/blocks.json'};
  const original='A first sentence as printed in the PDF.';
  const repeated='A repeated sentence.';
  const page={page:1,title:'',hidden:false,blank:false,originalText:[
   {text:original,method:'native'},{text:repeated,method:'visual_ocr'},{text:repeated,method:'native'}
  ],speakerNotes:'Speaker notes only.',analysis:['Analysis only.'],visualObservations:[],uncertainties:[],
   inspection:{textExtracted:true,fullPageViewed:true,status:'complete'}};
  const report={schema:PPT_SCHEMA,source:{fileName:file.name,format:'pdf',sha256,pageCount:1},pages:[page]};
  const doc=externalPptDocument(report,file,sha256);doc.provenance='local-ai-ppt';
  const emptyDoc=externalPptDocument({...report,source:{...report.source,fileName:empty.name},pages:[{...page,blank:true,originalText:[]}]},empty,sha256);
  const parsed=JSON.stringify(doc),parsedHash=contentHash(parsed);
  const [native,ocr,repeatedNative]=doc.blocks;
  const inspection=doc.blocks.find(b=>b.evidenceKind==='inspection');
  const oldKey=block=>contentHash(JSON.stringify([0,'text',block.text]))+':1';
  const legacyRow=(b,chinese,key=oldKey(b))=>({key,english:b.text,chinese,pageIndex:0,kind:'text',status:'complete'});
  await write('project.json',JSON.stringify({id,name:'Reference sample',created:new Date().toISOString(),schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,status:'idle',materialRevision:1,revision:1,files:[file,empty],sessions:[],chat:[],bbText:'',tasks:{}}));
  await write('Source/'+file.stored,bytes);await write('Source/'+empty.stored,bytes);
  await write('Parsed/'+file.parsed,parsed);await write('Parsed/'+empty.parsed,JSON.stringify(emptyDoc));
  await write('Parsed/ref/reference-translation.json',JSON.stringify({entries:{
   [oldKey(native)]:{chinese:'[原文 | 原生]\n第一段的译文。',status:'complete',model:'old-model'},
   [oldKey(repeatedNative)]:{chinese:'第二次出现的译文。',status:'complete'},
   [oldKey(inspection)]:{chinese:'不应显示的检查说明。',status:'complete'}
  }}));
  await write('Output/References/ref/Reference_Reader.json',JSON.stringify({sourceHash:sha256,parsedHash,paragraphs:[
   legacyRow(native,'第一段的旧译文。'),legacyRow(ocr,'第一次出现的译文。',null),
   legacyRow(repeatedNative,'第二次出现的译文。'),legacyRow(inspection,'不应显示的检查说明。')
  ]}));
  await write('Parsed/ref/reference-terms.json',JSON.stringify({schema:'classroom.reference-terms.v1',sourceHash:sha256,parsedHash,status:'complete',
   terms:[{english:'External PPT Skill inspection',chinese:'检查记录',pages:[1],scope:''}]}));
  child=spawn(process.execPath,['scripts/test-server.mjs','--data',data,'--port','0'],{cwd:new URL('..',import.meta.url),windowsHide:true,stdio:['ignore','pipe','pipe']});
  let log='';child.stdout.on('data',chunk=>log+=chunk);child.stderr.on('data',chunk=>log+=chunk);
  for(let i=0;i<150&&!log.includes('Classroom Local:');i++)await sleep(30);
  const base=log.match(/Classroom Local: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];assert(base,log);
  const url=base+'/api/projects/'+id;
  const get=async suffix=>{const r=await fetch(url+suffix);assert.equal(r.status,200);return r.json();};
  for(const sourceId of [file.id,empty.id]){
   const changed=await fetch(url+'/material-role',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sourceId,role:'reading'})});
   assert.equal(changed.status,200);
  }
  const reader=await get('/reference-reader?source=ref');
  assert.deepEqual(reader.summary,{total:3,completed:3,blocked:0});
  assert.equal(reader.needsReparse,false);
  assert.deepEqual(reader.filtered,{notice:0,invisible:0,cover:0,repeated:0,readmitted:0,restored:0,furniture:0},'courseware text is never filtered (card 041 counts)');
  assert.equal(reader.stale,false);
  assert.equal(reader.terminology,null,'old glossary came from tagged input');
  assert.deepEqual(reader.paragraphs.map(p=>p.english),[original,repeated,repeated]);
  assert.deepEqual(reader.paragraphs.map(p=>p.chinese),['第一段的译文。','第一次出现的译文。','第二次出现的译文。']);
  assert.equal(reader.paragraphs[0].model,'old-model');
  assert.equal((await get('/reference-reader?source=empty')).needsReparse,true);
  const output=await fetch(url+'/output?scope=reference%3Aref&name=Bilingual.md');
  assert.equal(output.status,200);
  const markdown=await output.text();
  assert.match(markdown,/A first sentence as printed in the PDF\./);
  assert.doesNotMatch(markdown,/Original text \||External PPT Skill inspection|检查说明|Speaker notes only|Analysis only/);

  const project=await get(''),index=await readingIndex(project,dir);
  const evidence=hydrateReading(index,index.units.find(u=>u.sourceId==='ref'));
  const legacyRef=Buffer.from(JSON.stringify({v:1,s:file.id,h:sha256,p:parsedHash,b:0,a:0,z:native.text.length,t:contentHash(native.text)})).toString('base64url');
  for(const token of [evidence.reference,legacyRef]){
   const citation=await resolveReadingReference(project,dir,token);
   assert.equal(citation.excerpt,original);
   assert.equal(citation.context,original);
  }
  assert.deepEqual(await readFile(path.join(dir,'Source',file.stored)),Buffer.from(bytes));
  assert.equal(await readFile(path.join(dir,'Parsed',file.parsed),'utf8'),parsed);
  assert.equal(readingBlock(native,'manual-import').text,native.text,'only remove generated labels in courseware data');

  try{await browserExecutable();}catch{t.diagnostic('No local browser to verify the reference reader');return;}
  ui=await launchRenderer(base,{});
  const course='/w/'+id;
  await openApp(ui,course+'/read/ref/ref/p/1',{width:1280,height:800});
  await waitText(ui,'第一段的译文。','main');
  assert.doesNotMatch(await text(ui,'main'),/Original text \||External PPT Skill inspection|检查说明/);
  await go(ui,'#'+course+'/read/ref/empty/p/1');
  await waitText(ui,'旧课件解析缺少文献原文','main');
  await waitText(ui,'重新解析 PDF','main');
 }finally{
  await ui?.close();
  if(child?.pid&&child.exitCode===null&&child.signalCode===null){
   const closed=new Promise(resolve=>child.once('exit',resolve));
   if(process.platform==='win32')execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
   else child.kill();
   await closed;
  }
  await rm(data,{recursive:true,force:true,maxRetries:4,retryDelay:50});
 }
});
