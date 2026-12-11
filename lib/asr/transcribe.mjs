// Recording → speech segments → subtitle cues. Every recognised segment is appended to
// segments.jsonl next to a small state file, so a paused, cancelled or interrupted run continues
// after the last finished segment instead of starting again (AGENTS.md rule 5).
import {mkdir,readFile,writeFile,appendFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {RATE,openRecording} from './audio.mjs';

const SCHEMA=1;
export const checkpointDir=(classDir,sessionId,audioId,modelId)=>path.join(classDir,'Parsed','asr',sessionId,audioId,modelId);

/** Finished segments of an earlier run of the same recording and model; a broken last line is dropped. */
export async function readCheckpoint(dir,{audioSha256,model}){
 let state;
 try{state=JSON.parse(await readFile(path.join(dir,'state.json'),'utf8'));}catch{return null;}
 if(state.schema!==SCHEMA||state.audioSha256!==audioSha256||state.model!==model)return null;
 let text='';try{text=await readFile(path.join(dir,'segments.jsonl'),'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
 const segments=[];
 for(const line of text.split('\n')){
  if(!line.trim())continue;
  try{const s=JSON.parse(line);if(Number.isFinite(s.startMs)&&Number.isFinite(s.endMs)&&typeof s.text==='string')segments.push(s);else break;}
  catch{break;}
 }
 return {state,segments};
}

/**
 * Runs `engine` over the recording. Returns {segments, durationMs}. `onProgress({doneMs,totalMs})`
 * is called as audio is read. Throws the signal's reason when stopped. `engine` may be a function
 * that opens it: it is called only when something is left to recognise, so labelling speakers on a
 * finished recording never starts the recogniser (Whisper loads its model into the GPU).
 */
export async function transcribe({audioPath,audioSha256,model,dir,engine,ffmpeg,fresh=false,signal,onProgress=()=>{}}){
 let saved=fresh?null:await readCheckpoint(dir,{audioSha256,model});
 if(!saved){
  await rm(dir,{recursive:true,force:true});await mkdir(dir,{recursive:true});
  saved={state:{schema:SCHEMA,audioSha256,model,done:false,started:new Date().toISOString()},segments:[]};
  await writeFile(path.join(dir,'state.json'),JSON.stringify(saved.state));
 }
 const segments=saved.segments,file=path.join(dir,'segments.jsonl');
 // Rewrite the file so a half-written last line from a crash is gone before appending.
 await writeFile(file,segments.map(s=>JSON.stringify(s)+'\n').join(''));
 if(saved.state.done)return {segments,durationMs:saved.state.durationMs||segments.at(-1)?.endMs||0};
 const resumeMs=segments.at(-1)?.endMs||0,base=Math.round(resumeMs*RATE/1000);
 if(typeof engine==='function')engine=await engine();
 const recording=await openRecording(audioPath,{ffmpeg,startMs:resumeMs,signal});
 const totalMs=recording.durationMs;
 const detector=engine.detector(base);
 let read=base;
 const handle=async found=>{
  for(const part of found){
   signal?.throwIfAborted();
   const startMs=Math.round(part.start*1000/RATE),endMs=Math.round((part.start+part.samples.length)*1000/RATE);
   const result=await engine.recognize(part.samples,{startMs,signal});
   const segment={startMs,endMs,text:result.text||'',...(result.tokens?{tokens:result.tokens,timestamps:result.timestamps,durations:result.durations}:{})};
   segments.push(segment);await appendFile(file,JSON.stringify(segment)+'\n');
  }
 };
 onProgress({doneMs:resumeMs,totalMs});
 for await(const block of recording.samples){
  signal?.throwIfAborted();
  read+=block.length;
  await handle(detector.accept(block));
  onProgress({doneMs:Math.round(read*1000/RATE),totalMs});
 }
 signal?.throwIfAborted();
 await handle(detector.flush());
 const durationMs=Math.max(totalMs,Math.round(read*1000/RATE));
 await writeFile(path.join(dir,'state.json'),JSON.stringify({...saved.state,done:true,durationMs,finished:new Date().toISOString()}));
 onProgress({doneMs:durationMs,totalMs:durationMs});
 return {segments,durationMs};
}
