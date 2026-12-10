// What server.mjs needs from local speech recognition: which models are ready, and running one
// over a class recording to produce subtitle text. See docs/tasks/018-transcription-parakeet.md.
import {access} from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {components,MODELS,DEFAULT_MODEL} from './catalog.mjs';
import {createInstaller,installed,componentPaths} from './install.mjs';
import {transcribe,checkpointDir} from './transcribe.mjs';
import {buildCues,toSrt} from './cues.mjs';
import {speakerTurns,labelCues,labelled} from './speakers.mjs';

const FAKE=()=>process.env.CLASSROOM_ASR_FAKE==='1';
const FAKE_MODEL={id:'fake',name:'测试模型',engine:'fake',languages:'测试',needs:[]};

export function asrService(root){
 const installer=createInstaller(root);
 const models=()=>FAKE()?[FAKE_MODEL,...MODELS]:MODELS;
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
  for(const id of [...model.needs,...(component('ffmpeg')&&model.engine!=='fake'?['ffmpeg']:[])]){const c=component(id);if(!c||!await installed(root,c))out.push(c?.name||id);}
  return out;
 }
 async function status(){
  return {
   components:await installer.status(),
   models:await Promise.all(models().map(async m=>({id:m.id,name:m.name,languages:m.languages,missing:await missing(m)}))),
   defaultModel:FAKE()?'fake':DEFAULT_MODEL,
   speakers:await (async()=>{const sp=component('speakers');return {installed:!!sp&&await installed(root,sp)};})()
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
  if(lack.length)throw Error('请先到设置 → 语音识别下载：'+lack.join('、')+'。');
  return m;
 }
 async function engineFor(m){
  if(m.engine==='fake')return (await import('./engines/fake.mjs')).createEngine();
  const {createEngine}=await import('./engines/sherpa-onnx.mjs');
  const runtimeDir=path.join(root,component('runtime').dir);
  await access(path.join(runtimeDir,'node_modules','sherpa-onnx-node','package.json'));
  return createEngine({runtimeDir,vadModel:componentPaths(root,component('vad'))['silero_vad.onnx'],model:componentPaths(root,component(m.id))});
 }
 /**
  * Recognises one recording. Returns {srt, cues, durationMs}. Finished segments survive a stop
  * (see ./transcribe.mjs); `fresh` starts over.
  */
 async function run({classDir,sessionId,audio,audioPath,modelId,fresh,signal,onProgress}){
  const m=await ready(modelId),engine=await engineFor(m);
  try{
   const {segments,durationMs}=await transcribe({audioPath,audioSha256:audio.sha256,model:m.id,dir:checkpointDir(classDir,sessionId,audio.id,m.id),engine,ffmpeg:await ffmpegPath(),fresh,signal,onProgress});
   const cues=buildCues(segments.filter(s=>s.text.trim()));
   if(!cues.length)throw Error('录音里没有识别出语音。请确认录音能正常播放、有人说话。');
   const {cues:final,speakers}=await labelSpeakers({cues,classDir,sessionId,audio,audioPath,m,signal,onProgress:()=>onProgress?.({doneMs:durationMs,totalMs:durationMs,phase:'speakers'})});
   return {srt:toSrt(final),cues:final.length,durationMs,model:m,speakers};
  }finally{engine.close();}
 }
 /**
  * Lecturer / Student labels when the speaker models are installed (card 020); without them, or when
  * they fail, the cues stay unlabelled and `speakers` says why. Tests give turns in CLASSROOM_ASR_FAKE_SPEAKERS.
  */
 async function labelSpeakers({cues,classDir,sessionId,audio,audioPath,m,signal,onProgress}){
  const sp=component('speakers');let turns;
  if(m.engine==='fake'){if(!process.env.CLASSROOM_ASR_FAKE_SPEAKERS)return {cues,speakers:null};turns=JSON.parse(process.env.CLASSROOM_ASR_FAKE_SPEAKERS);}
  else{
   if(!sp||!await installed(root,sp))return {cues,speakers:null};
   onProgress();
   const files=componentPaths(root,sp);
   try{turns=await speakerTurns({file:path.join(checkpointDir(classDir,sessionId,audio.id,m.id),'speakers.json'),key:audio.sha256+'|'+sp.files.map(f=>f.sha256).join(','),runtimeDir:path.join(root,component('runtime').dir),segmentation:files['segmentation.onnx'],embedding:files['embedding.onnx'],audioPath,ffmpeg:await ffmpegPath(),signal});}
   catch(error){if(signal?.aborted)throw error;return {cues,speakers:{error:error.message}};}
  }
  const {labels,summary}=labelCues(cues,turns);
  return {cues:labelled(cues,labels),speakers:summary};
 }
 return {status,model,ready,run,install:id=>installer.start(id),cancelInstall:id=>installer.cancel(id),close:()=>installer.close(),waitInstall:id=>installer.wait(id)};
}
