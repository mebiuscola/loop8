// 卡 043（原卡 034）。全部文件均在临时目录内生成。
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {EventEmitter,once} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {speakerTurns} from '../lib/asr/speakers.mjs';
import {prunable} from '../lib/asr/versions.mjs';
import {migrateWeek} from '../lib/week.mjs';
import {readingIndex,hydrateReading,resolveReadingReference} from '../lib/reading-index.mjs';
import {locateReadingReference} from '../lib/reading-locate.mjs';

async function tempDir(t){
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-034-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 return dir;
}

function runSpeaker(dir,simulate){
 const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()});
 return speakerTurns({file:path.join(dir,'speakers.json'),key:'test',spawnImpl(){
  setImmediate(()=>simulate(child));
  return child;
 }});
}

test('说话人子进程退出后仍读取最后一段输出，再缓存完整结果',async t=>{
 const dir=await tempDir(t),turns=[{speaker:0,startMs:0,endMs:1000}];
 const result=await runSpeaker(dir,child=>{
  child.stdout.write('{"turns":');
  child.emit('exit',0);
  setImmediate(()=>{
   child.stdout.end(JSON.stringify(turns)+'}');
   child.emit('close',0);
  });
 });
 assert.deepEqual(result,turns);
 assert.deepEqual(JSON.parse(await readFile(path.join(dir,'speakers.json'),'utf8')).turns,turns);
});

test('说话人子进程提前关闭输入管道时正常报告失败，保留字幕',async t=>{
 const dir=await tempDir(t);
 const result=runSpeaker(dir,child=>{
  child.emit('exit',1);
  child.stdin.emit('error',Object.assign(Error('broken pipe'),{code:'EPIPE'}));
  child.emit('close',1);
 });
 await assert.rejects(result,/字幕仍会保存/);
});

test('引文摘录与阅读页显示相同的上标，原始引用仍能通过校验',async t=>{
 const dir=await tempDir(t),raw='A footnote. $^{1}$ Another sentence.';
 const file={id:'r',role:'reading',name:'Paper.pdf',stored:'Paper.pdf',parsed:'blocks.json'};
 const project={id:'Week_test',files:[file],sessions:[]};
 await mkdir(path.join(dir,'Source'));
 await mkdir(path.join(dir,'Parsed'));
 await writeFile(path.join(dir,'Source',file.stored),'fixture');
 await writeFile(path.join(dir,'Parsed',file.parsed),JSON.stringify({schema:'classroom.blocks.v1',blocks:[{type:'text',pageIndex:0,text:raw}]}));
 const index=await readingIndex(project,dir),{reference}=hydrateReading(index,index.units[0]);
 const located=await locateReadingReference(project,dir,reference);
 assert.equal(located.status,'found');
 assert.equal(located.excerpt,'A footnote.¹ Another sentence.');
 assert.equal(located.excerpt,located.paragraph.english);
 assert.equal((await resolveReadingReference(project,dir,reference)).excerpt,raw);
});

const version=(id,replacedBy)=>({id,role:'srt',name:id+'.srt',stored:id+'.srt',sessionId:'lesson',
 origin:{kind:'asr',audioId:'audio',model:'fake',...(replacedBy?{replacedBy}:{})}});

test('读取旧周时失效的替换标记不再触发自动清理，仍有效的标记保留',()=>{
 const session={id:'lesson',srtId:'new'};
 const files=[version('orphan','missing'),version('old','new'),version('new')];
 const project=migrateWeek({schemaVersion:2,files,sessions:[session]});
 assert.equal(project.files[0].origin.replacedBy,undefined);
 assert.deepEqual(prunable(project.files,session,null).map(f=>f.id),['old']);
});

test('删除新版字幕后，讲稿依据的旧版在返回值和保存的清单里都不再标为已替换',async t=>{
 const root=await tempDir(t);
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),
  env:{...process.env,CLASSROOM_DATA:root,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 t.after(async()=>{if(child.exitCode===null){const closed=once(child,'close');child.kill();await closed;}});
 let log='';child.stdout.on('data',b=>log+=b);
 for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
 const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base);
 const api=async(url,body)=>{
  const r=await fetch(base+'/api/projects'+url,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{});
  assert(r.ok,r.statusText);return r.json();
 };
 const p=await api('',{name:'Test'}),route='/'+p.id,dir=path.join(root,'classes',p.id);
 const manifest=path.join(dir,'project.json');
 p.sessions=[{id:'lesson',srtId:'uploaded',generation:'test',sourceSrtId:'old'}];
 p.files=[version('old','new'),version('new'),{id:'uploaded',role:'srt',sessionId:'lesson',name:'user.srt',stored:'user.srt'}];
 await mkdir(path.join(dir,'Source'),{recursive:true});
 for(const file of p.files)await writeFile(path.join(dir,'Source',file.stored),file.id);
 await writeFile(manifest,JSON.stringify(p));
 assert.equal((await api(route+'/subtitle-delete-plan?file=new')).deletable,true);
 const result=await api(route+'/subtitle-delete',{fileId:'new',confirm:true});
 for(const saved of [result,JSON.parse(await readFile(manifest,'utf8'))]){
  assert.deepEqual(saved.files.map(f=>f.id),['old','uploaded']);
  assert.equal(saved.files[0].origin.replacedBy,undefined);
  assert.equal(saved.sessions[0].srtId,'uploaded');
 }
});
