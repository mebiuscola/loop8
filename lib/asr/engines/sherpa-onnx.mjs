// Runs Parakeet (and later other sherpa-onnx models) inside the server process. Recognition uses
// sherpa-onnx's own worker threads (decodeAsync), so the server keeps answering while it runs.
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {RATE} from '../audio.mjs';

const WINDOW=512;   // Silero VAD reads 32 ms windows at 16 kHz

export function loadRuntime(runtimeDir){
 const require=createRequire(path.join(runtimeDir,'node_modules','sherpa-onnx-node','package.json'));
 try{return require('sherpa-onnx-node');}
 catch(error){throw Object.assign(Error('识别程序无法加载，请到设置 → 语音识别重新下载"识别程序"。'),{cause:error});}
}

/** Half of the processor, so reading and the rest of the app stay responsive. */
export const recognitionThreads=()=>Math.max(1,Math.min(8,Math.floor((os.availableParallelism?.()||os.cpus().length)/2)));

/** Silero VAD from the sherpa-onnx runtime; also cuts speech for other engines (whisper-cpp.mjs). */
export function createDetector(runtimeDir,vadModel,sherpa=loadRuntime(runtimeDir)){
 /** A fresh speech detector; `base` is the sample index of the first sample it will receive. */
 return function detector(base){
   const vad=new sherpa.Vad({sileroVad:{model:vadModel,threshold:0.5,minSpeechDuration:0.25,minSilenceDuration:0.5,maxSpeechDuration:20,windowSize:WINDOW},sampleRate:RATE,debug:false,numThreads:1},60);
   let pending=new Float32Array(0);
   const drain=()=>{const out=[];while(!vad.isEmpty()){const s=vad.front(false);vad.pop();out.push({start:base+s.start,samples:Float32Array.from(s.samples)});}return out;};
   return {
    accept(samples){
     const all=pending.length?Float32Array.from([...pending,...samples]):samples;let i=0;
     for(;i+WINDOW<=all.length;i+=WINDOW)vad.acceptWaveform(all.subarray(i,i+WINDOW));
     pending=all.slice(i);
     return drain();
    },
    flush(){if(pending.length){const last=new Float32Array(WINDOW);last.set(pending);vad.acceptWaveform(last);pending=new Float32Array(0);}vad.flush();return drain();}
   };
 };
}

export async function createEngine({runtimeDir,vadModel,model,threads=recognitionThreads()}){
 const sherpa=loadRuntime(runtimeDir);
 const recognizer=await sherpa.OfflineRecognizer.createAsync({
  featConfig:{sampleRate:RATE,featureDim:80},
  modelConfig:{transducer:{encoder:model['encoder.int8.onnx'],decoder:model['decoder.int8.onnx'],joiner:model['joiner.int8.onnx']},tokens:model['tokens.txt'],numThreads:threads,provider:'cpu',debug:0,modelType:'nemo_transducer'}
 });
 return {
  detector:createDetector(runtimeDir,vadModel,sherpa),
  async recognize(samples){
   const stream=recognizer.createStream();
   stream.acceptWaveform({sampleRate:RATE,samples});
   await recognizer.decodeAsync(stream);
   const r=recognizer.getResult(stream);
   return {text:r.text.trim(),tokens:r.tokens,timestamps:r.timestamps,durations:r.durations};
  },
  close(){}
 };
}
