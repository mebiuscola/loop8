// Fixed acceptance tests for docs/tasks/019-transcription-whisper.md: Whisper large-v3-turbo through
// whisper.cpp's server, downloaded as a program archive and a model, offered only where it can run.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import {zipFixture} from './helpers/zip-fixture.mjs';
import {createInstaller} from '../lib/asr/install.mjs';
import {components,MODELS} from '../lib/asr/catalog.mjs';
import {createEngine,readAnswer,wavBytes,deviceOf} from '../lib/asr/engines/whisper-cpp.mjs';
import {buildCues} from '../lib/asr/cues.mjs';
import {asrService} from '../lib/asr/service.mjs';

test('the Whisper program and model are pinned, Windows only, and the model needs both',()=>{
 const win=components('win32','x64'),linux=components('linux','x64');
 const program=win.find(c=>c.id==='whisper-cpp'),model=win.find(c=>c.id==='whisper-turbo');
 assert(program.supported&&model.supported);
 assert.equal(linux.find(c=>c.id==='whisper-cpp').supported,false);
 assert.equal(program.files[0].unpack,'zip-files');assert(program.files[0].entries.includes('whisper-server.exe'));assert(program.files[0].entries.includes('ggml-cuda.dll'));
 for(const c of [program,model])for(const f of c.files){assert.match(f.sha256,/^[0-9a-f]{64}$/);assert(f.size>100e6);}
 assert.deepEqual(MODELS.find(m=>m.id==='whisper-turbo').needs,['runtime','vad','whisper-cpp','whisper-turbo']);
});

test('on a system without the Whisper program, Whisper is not offered',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'asr-whisper-offer-'));
 try{
  const status=await asrService(root).status();
  if(process.platform==='win32'&&process.arch==='x64')assert(status.models.some(m=>m.id==='whisper-turbo'));
  else{assert(!status.models.some(m=>m.id==='whisper-turbo'));assert.throws(()=>asrService(root).model('whisper-turbo'),/没有这个识别模型/);}
 }finally{await rm(root,{recursive:true,force:true});}
});

test('a program archive is unpacked to just the named files, and a missing one fails the download',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'asr-whisper-zip-'));
 const good=zipFixture([['Release/whisper-server.exe','server'],['Release/ggml.dll','ggml'],['Release/test-vad.exe','not wanted']]),bad=zipFixture([['Release/whisper-server.exe','server']]);
 const served={'/example.com/good.zip':good,'/example.com/bad.zip':bad};
 const server=http.createServer((req,res)=>{const body=served[req.url];res.writeHead(body?200:404);res.end(body);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const old=process.env.CLASSROOM_ASR_MIRROR;process.env.CLASSROOM_ASR_MIRROR='http://127.0.0.1:'+server.address().port;
 const sha=b=>createHash('sha256').update(b).digest('hex');
 const entry=(id,body)=>({id,name:id,dir:'w/'+id,supported:true,files:[{path:'bin',url:'https://example.com/'+id+'.zip',size:body.length,sha256:sha(body),unpack:'zip-files',strip:'Release/',entries:['whisper-server.exe','ggml.dll']}]});
 try{
  const installer=createInstaller(root,{list:()=>[entry('good',good),entry('bad',bad)]});
  installer.start('good');installer.start('bad');await installer.wait('good');await installer.wait('bad');
  const status=Object.fromEntries((await installer.status()).map(c=>[c.id,c]));
  assert.equal(status.good.installed,true);
  assert.deepEqual((await readdir(path.join(root,'w/good/bin'))).sort(),['ggml.dll','whisper-server.exe']);
  assert.equal(await readFile(path.join(root,'w/good/bin/whisper-server.exe'),'utf8'),'server');
  assert.equal(status.bad.installed,false);assert.match(status.bad.job.error,/ggml\.dll/);
 }finally{
  if(old===undefined)delete process.env.CLASSROOM_ASR_MIRROR;else process.env.CLASSROOM_ASR_MIRROR=old;
  server.close();await rm(root,{recursive:true,force:true});
 }
});

test('Whisper answers become word times for subtitles, with or without word timing',()=>{
 // Pieces of a word join it; the first piece of each segment starts a new word.
 const pieces=readAnswer({text:' Hello. Bye.',segments:[{start:0,end:1,text:' Hello.',words:[{word:' Hel',start:0,end:0.2},{word:'lo',start:0.2,end:0.4},{word:'.',start:0.4,end:0.5},{word:'[_TT_50]',start:1,end:1}]},{start:1,end:2,text:'Bye.',words:[{word:'Bye.',start:1.1,end:1.5}]}]});
 assert.deepEqual(buildCues([{startMs:0,endMs:2000,...pieces}]).map(c=>c.text).join(' '),'Hello. Bye.');
 const withWords=readAnswer({text:' Hello there. Next.',segments:[{start:0,end:2,text:' Hello there.',words:[{word:' Hello',start:0.1,end:0.6},{word:' there.',start:0.7,end:1.4}]},{start:2.5,end:3.5,text:' Next.'}]});
 assert.equal(withWords.text,'Hello there. Next.');
 assert.deepEqual(withWords.tokens,[' Hello',' there.',' Next.']);assert.deepEqual(withWords.timestamps,[0.1,0.7,2.5]);
 const cues=buildCues([{startMs:10000,endMs:14000,...withWords}]);
 assert.equal(cues[0].startMs,10100);assert.match(cues.map(c=>c.text).join(' '),/Hello there\. Next\./);
 assert.deepEqual(readAnswer({text:'',segments:[]}),{text:''});
 const wav=wavBytes(Float32Array.from([0,0.5,-1,1.2]));
 assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt32LE(24),16000);assert.equal(wav.length,44+8);assert.equal(wav.readInt16LE(46),16384);assert.equal(wav.readInt16LE(50),32767);
 assert.equal(deviceOf('ggml_cuda_init: found 1 CUDA devices:'),'显卡');assert.equal(deviceOf('load_backend: loaded CPU backend'),'处理器');
});

// A stand-in for whisper-server.exe: same arguments, same endpoints, a fixed answer.
const FAKE_SERVER=`
const http=require('node:http');const args=process.argv.slice(2),arg=n=>args[args.indexOf(n)+1];
if(process.env.FAKE_MODE==='crash'){console.error('error while loading shared libraries: VCRUNTIME140.dll was not found');process.exit(1);}
console.error('ggml_cuda_init: found 1 CUDA devices:');
if(process.env.FAKE_MODE==='slow'){setInterval(()=>{},1000);}else
http.createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{
 if(req.url==='/inference'){const ok=body.includes('name="response_format"')&&body.includes('verbose_json')&&body.includes('RIFF')&&arg('-l')==='en'&&arg('-m')==='model.bin';
  res.setHeader('content-type','application/json');res.end(JSON.stringify(ok?{text:' Spoken words.',segments:[{start:0,end:1,text:' Spoken words.'}]}:{text:'bad request',segments:[]}));}
 else res.end('ok');});}).listen(Number(arg('--port')),arg('--host'),()=>console.error('whisper server listening at http://'+arg('--host')+':'+arg('--port')));
`;
test('the engine starts whisper-server on a local port, sends each part as WAV, and stops it',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'asr-whisper-engine-')),script=path.join(dir,'fake-server.cjs');
 await writeFile(script,FAKE_SERVER);
 const spawned=[];
 const {spawn}=await import('node:child_process');
 const spawnImpl=(file,args,options)=>{const child=spawn(process.execPath,[script,...args],options);spawned.push(child);return child;};
 const detector=()=>({accept:()=>[],flush:()=>[]});
 try{
  const engine=await createEngine({detectorImpl:detector,server:path.join(dir,'whisper-server.exe'),model:'model.bin',spawnImpl});
  assert.equal(engine.device,'显卡');
  const answer=await engine.recognize(new Float32Array(16000));
  assert.equal(answer.text,'Spoken words.');assert.deepEqual(answer.tokens,[' Spoken',' words.']);
  await engine.close();assert.notEqual(spawned[0].exitCode??spawned[0].signalCode,null,'the server is stopped');
  // Pausing while the server is still starting (a first-use GPU compile) stops it right away.
  process.env.FAKE_MODE='slow';const pause=new AbortController(),t0=Date.now();setTimeout(()=>pause.abort(),300);
  await assert.rejects(createEngine({detectorImpl:detector,server:path.join(dir,'whisper-server.exe'),model:'model.bin',spawnImpl,signal:pause.signal}),/abort/i);
  assert(Date.now()-t0<5000);assert.notEqual(spawned.at(-1).exitCode??spawned.at(-1).signalCode,null,'the starting server is stopped');
  process.env.FAKE_MODE='crash';
  await assert.rejects(createEngine({detectorImpl:detector,server:path.join(dir,'whisper-server.exe'),model:'model.bin',spawnImpl}),/Visual C\+\+/);
 }finally{delete process.env.FAKE_MODE;for(const c of spawned)c.kill();await rm(dir,{recursive:true,force:true});}
});

test('a part Whisper reports an error for is not saved as silence',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'asr-whisper-error-')),script=path.join(dir,'fake-server.cjs');
 await writeFile(script,`const http=require('node:http');const a=process.argv.slice(2),arg=n=>a[a.indexOf(n)+1];let n=0;
http.createServer((req,res)=>{req.resume();req.on('end',()=>{n++;res.setHeader('content-type','application/json');res.end(JSON.stringify(n>1?{error:'failed to read audio data'}:{text:'',segments:[]}));});}).listen(Number(arg('--port')),arg('--host'),()=>console.error('whisper server listening at http://'+arg('--host')+':'+arg('--port')));`);
 const {spawn}=await import('node:child_process');let child;
 try{
  const engine=await createEngine({detectorImpl:()=>({}),server:path.join(dir,'x.exe'),model:'m',spawnImpl:(f,args,o)=>child=spawn(process.execPath,[script,...args],o)});
  await assert.rejects(engine.recognize(new Float32Array(100)),/没能识别这一段：failed to read audio data/);
  await engine.close();
 }finally{child?.kill();await rm(dir,{recursive:true,force:true});}
});
