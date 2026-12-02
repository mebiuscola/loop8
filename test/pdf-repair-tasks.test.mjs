import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,readFile,writeFile,rm,mkdir,readdir,symlink} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {contentHash} from '../lib/materials.mjs';
import {recoverMineruArchives} from '../lib/mineru-recovery.mjs';
import {zipFixture} from './helpers/zip-fixture.mjs';
import {pageBlocks} from '../lib/pdf-text.mjs';
import {pageImages} from '../lib/pages.mjs';
const {PDFDocument}=createRequire(import.meta.url)('../vendor/pdf-lib.cjs');
const read=async file=>JSON.parse(await readFile(file,'utf8'));
async function until(check){
 for(let i=0;i<400;i++){const value=await check();if(value)return value;await sleep(25);}
 assert.fail('task timed out');
}
async function pdf(){
 const doc=await PDFDocument.create();
 for(let n=1;n<=3;n++){
  const page=doc.addPage();
  for(let i=0;i<7;i++)page.drawText('Fixture page '+n+' contains locally readable synthetic text',{x:40,y:500-14*i,size:10});
 }
 return Buffer.from(await doc.save());
}

test('an upper-case Roman page number separated from its title by a column gap is retained',()=>{
 const item=(str,x,width,y,hasEOL)=>({str,width,transform:[10,0,0,10,x,y],hasEOL});
 const result=pageBlocks([item('I',40,4,800,false),item('Title',150,20,800,true),item('Paragraph text',40,80,700,true)],595,842);
 assert.equal(result.pageNumber,'I');assert.equal(result.blocks[0].type,'header');
});

test('reading tasks repair local text, lock the material, retain translations and reuse page OCR after restore or whole-file parsing',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'classroom-repair-tasks-'));
 const child=spawn(process.execPath,['--import',new URL('./fixtures/pdf-page-service.mjs',import.meta.url).href,'server.mjs'],{
  cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:root,CLASSROOM_TEST_COPY:'1',PORT:'0',MINERU_API_TOKEN:''},windowsHide:true,stdio:['ignore','pipe','pipe']});
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}await rm(root,{recursive:true,force:true,maxRetries:4});});
 let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 const url=await until(()=>log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);
 async function request(route,opts,expected){
  const res=await fetch(url+route,opts),value=await res.json();assert.equal(res.status,expected,value.error);return value;
 }
 const post=(route,data,status)=>request(route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)},status);
 const {id}=await post('/api/projects',{name:'Fixture'},201),route='/api/projects/'+id,bytes=await pdf();
 const {files}=await request(route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'fixture.pdf'},body:bytes},201);
 const file=files[0],week=path.join(root,'classes',id),folder=path.join(week,'Parsed',file.id);
 const start=(engine,pageIndex)=>post(route+'/process',{mode:'reading',sourceId:file.id,engine,pageIndex},202);
 const get=()=>request(route,undefined,200),reader=()=>request(route+'/reference-reader?source='+file.id,undefined,200);
 const key='reading:'+file.id;
 const settled=()=>until(async()=>{const p=await get();return !['running','queued'].includes(p.tasks[key]?.status)&&p;});
 async function run(engine,pageIndex){await start(engine,pageIndex);const p=await settled();assert.equal(p.tasks[key].status,'complete',p.tasks[key].error);return p.files[0];}
 const effective=()=>read(path.join(folder,'blocks.json'));
 await run();
 await start('mineru');
 const failedFull=await settled();
 assert.match(failedFull.tasks[key].error,/MinerU.*Token/);
 assert.equal(failedFull.files[0].error,failedFull.tasks[key].error);
 assert.equal(failedFull.files[0].progress,'解析未完成');
 await failedRepair('restore-page',1,/没有正在使用/);
 const original=await effective();
 await rm(path.join(folder,'base-blocks.json')); // A pre-repair project only has its accepted blocks.
 const first=await reader();
 const cached=Object.fromEntries(first.paragraphs.map((_,i)=>[i,{slot:'reference:'+file.id+':'+file.id+':'+i+':0',output:{chinese:'译文'+i}}]));
 await writeFile(path.join(week,'Parsed','.pipeline.json'),JSON.stringify({version:1,entries:cached}));
 assert.equal((await reader()).summary.completed,3);
 const accepted=(await run('text-layer')).progress;
 assert.equal(accepted,'已重新读取 PDF 自带文字');
 assert.equal((await reader()).summary.completed,3);
 async function failedRepair(engine,pageIndex,message){
  const before=(await get()).files[0];
  await start(engine,pageIndex);
  const state=await settled();
  assert.equal(state.tasks[key].status,'error');assert.match(state.tasks[key].error,message);
  assert.equal(state.files[0].parseStatus,'ready');
  assert.equal(state.files[0].progress,before.progress);assert.equal(state.files[0].error,before.error);
 }
 await failedRepair('page-ocr',1,/MinerU.*Token/);
 // A missing original makes the local reread fail before publishing.
 const projectPath=path.join(week,'project.json'),beforeMissing=await read(projectPath);
 beforeMissing.files[0].stored='missing.pdf';await writeFile(projectPath,JSON.stringify(beforeMissing));
 await failedRepair('text-layer',undefined,/ENOENT/);
 const afterMissing=await read(projectPath);
 afterMissing.files[0].stored=file.stored;await writeFile(projectPath,JSON.stringify(afterMissing));
 assert.deepEqual((await effective()).blocks,original.blocks);

 await post('/api/settings',{mineruToken:'test'},200);
 const setResult=(list,images=[])=>writeFile(path.join(root,'result'),zipFixture([['test_content_list.json',JSON.stringify(list)],...images]));
 const image='images/crop.png',crop=Buffer.from('synthetic page crop');
 await setResult([{type:'text',text:'Replacement text.',page_idx:0},{type:'image',img_path:image,page_idx:0}],[['output/'+image,crop]]);
 await writeFile(path.join(root,'hold'),'');
 await start('page-ocr',1);
 const uploads=async()=>(await readFile(path.join(root,'uploads'),'utf8')).trim().split('\n').map(s=>JSON.parse(s));
 await until(()=>uploads().catch(()=>null));
 assert.deepEqual(await uploads(),[[first.paragraphs[1].english]]);
 const busy=await post(route+'/material-role',{sourceId:file.id,role:'bb'},400);
 assert.match(busy.error,/PDF 解析/);
 await rm(path.join(root,'hold'));
 assert.equal((await settled()).tasks[key].status,'complete');
 let result=await reader();assert.deepEqual(result.pageOrigins,{1:'mineru'});
 assert.deepEqual(result.paragraphs.map(p=>p.chinese),['译文0','','译文2']);
 const patched=await effective(),patches=await read(path.join(folder,'page-ocr.json'));
 assert.equal(patches.patches[0].sourceHash,contentHash(bytes));
 const imageArchive='page-ocr/'+contentHash(bytes)+'-1.zip';
 assert.equal(patches.patches[0].blocks.find(b=>b.image).imageArchive,imageArchive);
 const page={blocks:patched.blocks.filter(b=>b.pageIndex===1)};
 assert.equal(page.blocks.find(b=>b.image).imageArchive,imageArchive);
 assert.deepEqual((await pageImages(week,file,page)).images,['data:image/png;base64,'+crop.toString('base64')]);
 assert.equal((await readdir(path.join(folder,'page-ocr'))).length,1);
 assert.deepEqual(patched.blocks.filter(b=>b.pageIndex!==1),original.blocks.filter(b=>b.pageIndex!==1));
 await run('text-layer');assert.deepEqual((await effective()).blocks,patched.blocks);
 await run('restore-page',1);assert.deepEqual((await effective()).blocks,original.blocks);
 result=await reader();assert.deepEqual(result.reusableOcrPages,[1]);assert.equal(result.summary.completed,3);
 await run('page-ocr',1);assert.deepEqual((await effective()).blocks,patched.blocks);
 assert.equal((await uploads()).length,1);
 await setResult([{type:'text',text:'Invalid page',page_idx:1}]);
 await failedRepair('page-ocr',2,/页号/);
 const beforeCancel=(await get()).files[0];
 await writeFile(path.join(root,'hold'),'');await start('page-ocr',2);
 await until(async()=>(await uploads()).length===3);
 await post(route+'/task-cancel',{key},202);
 const cancelled=await settled();
 assert.equal(cancelled.tasks[key].status,'cancelled');assert.equal(cancelled.files[0].progress,beforeCancel.progress);
 assert.equal(cancelled.files[0].error,beforeCancel.error);assert.equal(cancelled.files[0].parseStatus,'ready');
 await rm(path.join(root,'hold'));
 assert.deepEqual((await effective()).blocks,patched.blocks);
 assert.equal((await readdir(path.join(folder,'page-ocr'))).length,1);
 const fullList=[{type:'text',text:'',page_idx:0},{type:'text',text:'',page_idx:1},{type:'text',text:first.paragraphs[2].english,page_idx:2}];
 await setResult(fullList);
 await run('mineru');result=await reader();assert.deepEqual(result.pageOrigins,{0:'pdf-text-layer',1:'mineru'});
 assert.equal((await run('text-layer')).progress,'没有需要补全的页');
 const base=await read(path.join(folder,'base-blocks.json'));
 const project=await read(projectPath);
 const changed=Buffer.concat([bytes,Buffer.from('\n% second synthetic revision\n')]);
 const stored='second.pdf',sourceHash=contentHash(changed);
 await writeFile(path.join(week,'Source',stored),changed);
 Object.assign(project.files[0],{stored,sha256:sourceHash});await writeFile(projectPath,JSON.stringify(project));
 await run();
 assert.deepEqual((await effective()).blocks,original.blocks);
 assert.deepEqual((await reader()).reusableOcrPages,[]);
 // Compatibility with an already parsed MinerU archive with no source field or sidecars.
 const legacy={...base,sourceHash,blocks:[{id:'old',type:'text',text:'',pageIndex:0},base.blocks.at(-1)]};
 await writeFile(path.join(folder,'blocks.json'),JSON.stringify(legacy));
 await rm(path.join(folder,'base-blocks.json'));await rm(path.join(folder,'page-ocr.json'));
 const latest=await read(projectPath);
 delete latest.files[0].parseSource;await writeFile(projectPath,JSON.stringify(latest));
 assert.equal((await get()).files[0].pdfRepairSource,'mineru');
 assert.equal((await run('text-layer')).progress,'已补全 2 页');
 assert.equal((await uploads()).length,4);
 await request(route+'/parsed?source='+file.id,{method:'POST',body:'Imported fixture'},200);
 assert.equal((await get()).files[0].pdfRepairSource,undefined);
 await post(route+'/process',{mode:'reading',engine:'text-layer',sourceId:file.id},400);
});

test('recovery ignores single-page archives and locally fills gaps in the full archive',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-repair-recovery-'));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}));
 const folder=path.join(dir,'Parsed','r'),bytes=await pdf(),f={id:'r',role:'bb',name:'a.pdf',stored:'a.pdf',sha256:contentHash(bytes)};
 const project={files:[f],revision:1,materialRevision:1};
 await mkdir(path.join(dir,'Source'));await writeFile(path.join(dir,'Source','a.pdf'),bytes);
 await mkdir(path.join(folder,'page-ocr'),{recursive:true});
 const archive=zipFixture([['a_content_list.json',JSON.stringify([{type:'text',text:'',page_idx:0}])]]);
 await writeFile(path.join(folder,'page-ocr','0.zip'),archive);
 assert.deepEqual((await recoverMineruArchives(project,dir,async()=>{})).recovered,[]);
 await writeFile(path.join(folder,'mineru_result.zip'),archive);
 assert.deepEqual((await recoverMineruArchives(project,dir,async()=>{})).recovered,['r']);
 assert.equal((await read(path.join(folder,'blocks.json'))).blocks.filter(b=>b.origin==='pdf-text-layer').length,3);
});

test('page images distinguish archives with identical crop names and stay inside the material folder',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-image-archives-'));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}));
 const file={id:'r'},folder=path.join(dir,'Parsed',file.id),outside=path.join(dir,'Parsed','other');
 await mkdir(path.join(folder,'page-ocr'),{recursive:true});await mkdir(outside);
 const image='images/crop.png',imageArchive='page-ocr/1.zip';
 const full=Buffer.from('full'),single=Buffer.from('single');
 await writeFile(path.join(folder,'mineru_result.zip'),zipFixture([[image,full]]));
 await writeFile(path.join(folder,imageArchive),zipFixture([[image,single]]));
 const images=blocks=>pageImages(dir,file,{blocks});
 const mixed=await images([{image},{image,imageArchive},{image,imageArchive},{image,imageArchive:'page-ocr/missing.zip'}]);
 assert.deepEqual(mixed.images,[full,single].map(b=>'data:image/png;base64,'+b.toString('base64')));
 assert.match(mixed.note,/2\/3/);
 await writeFile(path.join(outside,'1.zip'),zipFixture([[image,full]]));
 for(const invalid of ['../other/1.zip',path.join(outside,'1.zip')])
  await assert.rejects(images([{image,imageArchive:invalid}]),/结果包路径/);
 await symlink(outside,path.join(folder,'linked'),process.platform==='win32'?'junction':'dir');
 await assert.rejects(images([{image,imageArchive:'linked/1.zip'}]),/结果包路径/);
 const names=['a.png','b.png','c.png','d.png'];
 await writeFile(path.join(folder,'mineru_result.zip'),zipFixture(names.map(name=>[name,full])));
 await assert.rejects(images([...names.map(image=>({image})),{image,imageArchive}]),/4 张/);
});
