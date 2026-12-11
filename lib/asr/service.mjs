// What server.mjs needs from local speech recognition: which models are ready, and running one
// over a class recording to produce subtitle text. See docs/tasks/018-transcription-parakeet.md.
import {access} from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {components,MODELS,DEFAULT_MODEL} from './catalog.mjs';
import {createInstaller,installed,componentPaths} from './install.mjs';
import {transcribe,checkpointDir} from './transcribe.mjs';
import {buildCues,toSrt} from './cues.mjs';

const FAKE=()=>process.env.CLASSROOM_ASR_FAKE==='1';
const FAKE_MODEL={id:'fake',name:'测试模型',engine:'fake',languages:'测试',needs:[]};

export function asrService(root){
 const installer=createInstaller(root);
 // A model is offered only where all its parts can be installed (Whisper's program is Windows only).
 const usable=m=>m.needs.every(id=>component(id)?.supported);
 const models=()=>FAKE()?[FAKE_MODEL,...MODELS.filter(usable)]:MODELS.filter(usable);
 const component=id=>components().find(c=>c.id===id);

 /** FFmpeg from the download on Windows; elsewhere the system one, if any. */
 async function ffmpegPath(){
  const own=component('ffmpeg');
  if(own){const file=componentPaths(root,own)['ffmpeg.exe'];return await installed(root,own)?file:null;}
  const probe=spawnSync('ffmpeg',['-version'],{windowsHide:true,stdio:'ignore'});
  return probe.status===0?'ffmpeg':null;
 }
 async function missing(model){
  const out=[];
  for(const id of [...model.needs,...(component('ffmpeg')&&model.engine!=='fake'?['ffmpeg']:[])]){const c=component(id);if(!c||!await installed(root,c))out.push(c||{id,name:id});}
  return out;
 }
 async function status(){
  return {
   components:await installer.status(),
   models:await Promise.all(models().map(async m=>{const lack=await missing(m);return {id:m.id,name:m.name,languages:m.languages,missing:lack.map(c=>c.name),missingIds:lack.map(c=>c.id)};})),
   defaultModel:FAKE()?'fake':DEFAULT_MODEL
  };
 }
 function model(id){
  const found=models().find(m=>m.id===(id||(FAKE()?'fake':DEFAULT_MODEL)));
  if(!found)throw Error('没有这个识别模型。');
  return found;
 }
 /** Throws a user-facing message when the model cannot run yet. */
 async function ready(id){
  const m=model(id),lack=await missing(m);
  if(lack.length)throw Error('请先到设置 → 语音识别下载：'+lack.map(c=>c.name).join('、')+'。');
  return m;
 }
 async function engineFor(m,signal){
  if(m.engine==='fake')return (await import('./engines/fake.mjs')).createEngine();
  const runtimeDir=path.join(root,component('runtime').dir),vadModel=componentPaths(root,component('vad'))['silero_vad.onnx'];
  await access(path.join(runtimeDir,'node_modules','sherpa-onnx-node','package.json'));
  if(m.engine==='whisper-cpp'){
   const {createEngine}=await import('./engines/whisper-cpp.mjs');
   return createEngine({signal,runtimeDir,vadModel,server:path.join(componentPaths(root,component('whisper-cpp')).bin,'whisper-server.exe'),model:componentPaths(root,component('whisper-turbo'))['ggml-large-v3-turbo-q8_0.bin']});
  }
  const {createEngine}=await import('./engines/sherpa-onnx.mjs');
  return createEngine({runtimeDir,vadModel,model:componentPaths(root,component(m.id))});
 }
 /**
  * Recognises one recording. Returns {srt, cues, durationMs}. Finished segments survive a stop
  * (see ./transcribe.mjs); `fresh` starts over.
  */
 async function run({classDir,sessionId,audio,audioPath,modelId,fresh,signal,onProgress}){
  const m=await ready(modelId),engine=await engineFor(m,signal);
  try{
   const {segments,durationMs}=await transcribe({audioPath,audioSha256:audio.sha256,model:m.id,dir:checkpointDir(classDir,sessionId,audio.id,m.id),engine,ffmpeg:await ffmpegPath(),fresh,signal,
    onProgress:value=>onProgress?.({...value,device:engine.device})});
   const cues=buildCues(segments.filter(s=>s.text.trim()));
   if(!cues.length)throw Error('录音里没有识别出语音。请确认录音能正常播放、有人说话。');
   return {srt:toSrt(cues),cues:cues.length,durationMs,model:m};
  }finally{await engine.close();}
 }
 return {status,model,ready,run,install:id=>installer.start(id),cancelInstall:id=>installer.cancel(id),close:()=>installer.close(),waitInstall:id=>installer.wait(id)};
}
