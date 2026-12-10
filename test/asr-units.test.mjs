// Fixed acceptance tests for card 018 (docs/tasks/018-transcription-parakeet.md): subtitle cues,
// reading WAV recordings, and downloads that never leave a half-checked file behind.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile,readdir,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';import {gzipSync} from 'node:zlib';
import http from 'node:http';import path from 'node:path';import os from 'node:os';
import {buildCues,toSrt,toVtt,MAX_CUE_MS,MAX_CUE_CHARS} from '../lib/asr/cues.mjs';
import {openRecording,resampler,ffmpegDuration} from '../lib/asr/audio.mjs';
import {createInstaller,tarFiles,sourceUrl} from '../lib/asr/install.mjs';
import {parseSrt} from '../lib/core.mjs';
import {timeMs} from '../lib/transcript.mjs';
import {wav} from './helpers/wav.mjs';

test('speech segments become readable, ordered subtitle cues',()=>{
 const words='So today we turn to the novel itself. What does the narrator know, and when does she know it? I want us to read slowly.'.split(' ');
 const tokens=words.map(w=>' '+w),timestamps=words.map((_,i)=>i*0.4),durations=words.map(()=>0.3);
 const segments=[{startMs:1000,endMs:1000+words.length*400,text:words.join(' '),tokens,timestamps,durations},{startMs:20000,endMs:23000,text:'A second, untimed segment without tokens.'}];
 const cues=buildCues(segments);
 assert(cues.length>=4,'long speech is split');
 for(const [i,c] of cues.entries()){
  assert(c.endMs>c.startMs);assert(c.endMs-c.startMs<=MAX_CUE_MS);assert(c.text.length<=MAX_CUE_CHARS);
  if(i)assert(c.startMs>=cues[i-1].endMs,'cues never overlap');
 }
 assert.equal(cues[0].startMs,1000);
 assert(cues.some(c=>c.text.endsWith('itself.')),'a sentence end closes a cue');
 assert.equal(cues.map(c=>c.text).join(' '),words.join(' ')+' A second, untimed segment without tokens.');
 const parsed=parseSrt(toSrt(cues));
 assert.equal(parsed.length,cues.length);
 assert.deepEqual(parsed.map(c=>timeMs(c.start)),cues.map(c=>c.startMs));
 assert(toVtt(cues).startsWith('WEBVTT\n\n00:00:01.000 --> '));
});

test('tokens that continue a word join it, and times stay inside the segment',()=>{
 const cues=buildCues([{startMs:0,endMs:2000,text:'Ask not.',tokens:[' A','sk',' not','.'],timestamps:[0,0.2,0.4,0.6],durations:[0.2,0.2,0.2,0.1]}]);
 assert.deepEqual(cues.map(c=>c.text),['Ask not.']);
 assert(cues[0].endMs<=2000);
});

test('WAV recordings are read as 16 kHz mono from any position',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'asr-wav-'));
 try{
  const file=path.join(dir,'stereo.wav');
  await writeFile(file,wav({rate:44100,channels:2,seconds:3,bursts:[[1,1]]}));
  let rec=await openRecording(file);
  assert.equal(rec.durationMs,3000);
  let total=0,loud=0;
  for await(const block of rec.samples){for(const v of block)if(Math.abs(v)>0.1)loud++;total+=block.length;}
  assert(Math.abs(total-48000)<=2,'3 s at 16 kHz, got '+total);
  assert(loud/16000>0.7&&loud/16000<0.95,'about 1 s of tone, got '+loud);
  rec=await openRecording(file,{startMs:2000});
  total=0;for await(const block of rec.samples)total+=block.length;
  assert(Math.abs(total-16000)<=2,'reading from 2 s leaves 1 s');
  await writeFile(path.join(dir,'song.mp3'),Buffer.from('not a wav'));
  await assert.rejects(openRecording(path.join(dir,'song.mp3')),/FFmpeg/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('resampling in blocks matches resampling at once',()=>{
 const input=Float32Array.from({length:4410},(_,i)=>Math.sin(i/7));
 const whole=resampler(44100)(input),split=resampler(44100),parts=[];
 for(let i=0;i<input.length;i+=1000)parts.push(...split(input.subarray(i,i+1000)));
 assert.equal(parts.length,whole.length);
 assert(parts.every((v,i)=>Math.abs(v-whole[i])<1e-6));
 assert.equal(ffmpegDuration('  Duration: 01:02:03.50, start: 0.000000'),3723500);
});

function tar(files){
 const blocks=[];
 for(const [name,body] of Object.entries(files)){
  const h=Buffer.alloc(512);h.write('package/'+name,0);h.write('0000644\0',100);h.write('0000000\0',108);h.write('0000000\0',116);
  h.write(body.length.toString(8).padStart(11,'0')+'\0',124);h.write('00000000000\0',136);h.write('        ',148);h.write('0',156);h.write('ustar\0',257);h.write('00',263);
  let sum=0;for(const b of h)sum+=b;h.write(sum.toString(8).padStart(6,'0')+'\0 ',148);
  blocks.push(h,body,Buffer.alloc((512-body.length%512)%512));
 }
 return Buffer.concat([...blocks,Buffer.alloc(1024)]);
}

test('downloads are checked before they are installed, and a bad one leaves nothing behind',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'asr-install-'));
 const model=Buffer.from('model bytes'),pack=gzipSync(tar({'index.js':Buffer.from('module.exports=1'),'lib/addon.node':Buffer.from('native')}));
 const served={'/example.com/model.onnx':model,'/example.com/pack.tgz':pack,'/example.com/bad.onnx':Buffer.from('tampered!!!')};
 const server=http.createServer((req,res)=>{const body=served[req.url];res.writeHead(body?200:404);res.end(body);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const mirror='http://127.0.0.1:'+server.address().port,old=process.env.CLASSROOM_ASR_MIRROR;process.env.CLASSROOM_ASR_MIRROR=mirror;
 const sha=b=>createHash('sha256').update(b).digest('hex');
 const list=()=>[
  {id:'good',name:'Good',dir:'models/good',supported:true,files:[{path:'model.onnx',url:'https://example.com/model.onnx',size:model.length,sha256:sha(model)},
   {path:'node_modules/pack',url:'https://example.com/pack.tgz',size:pack.length,integrity:'sha512-'+createHash('sha512').update(pack).digest('base64'),unpack:'tgz'}]},
  {id:'bad',name:'Bad',dir:'models/bad',supported:true,files:[{path:'bad.onnx',url:'https://example.com/bad.onnx',size:11,sha256:sha(Buffer.from('the original'))}]}
 ];
 try{
  assert.equal(sourceUrl('https://huggingface.co/a/b.onnx'),mirror+'/huggingface.co/a/b.onnx');
  const installer=createInstaller(root,{list});
  installer.start('good');installer.start('bad');
  await installer.wait('good');await installer.wait('bad');
  const status=Object.fromEntries((await installer.status()).map(c=>[c.id,c]));
  assert.equal(status.good.installed,true);assert.equal(status.good.job.status,'done');
  assert.deepEqual(await readFile(path.join(root,'models/good/model.onnx')),model);
  assert.equal(await readFile(path.join(root,'models/good/node_modules/pack/lib/addon.node'),'utf8'),'native');
  assert.equal(status.bad.installed,false);assert.equal(status.bad.job.status,'error');assert.match(status.bad.job.error,/校验不符/);
  await assert.rejects(access(path.join(root,'models/bad')));
  assert.deepEqual((await readdir(path.join(root,'models'))).sort(),['good']);
  assert.deepEqual(await readdir(path.join(root,'.downloads')),[]);
  assert.throws(()=>tarFiles(tar({'../escape':Buffer.from('x')})),/不安全/);
 }finally{
  if(old===undefined)delete process.env.CLASSROOM_ASR_MIRROR;else process.env.CLASSROOM_ASR_MIRROR=old;
  server.close();await rm(root,{recursive:true,force:true});
 }
});
