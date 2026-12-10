// Whisper through whisper.cpp (card 019). The Silero VAD of the sherpa-onnx runtime cuts the speech,
// as for Parakeet; each part is sent to a whisper-server process that this engine starts on a free
// local port with the model loaded once, and stops when the recording is done. whisper.cpp uses the
// NVIDIA card when its CUDA library loads, otherwise the processor; `device` says which.
import {spawn} from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import {RATE} from '../audio.mjs';
import {createDetector,recognitionThreads} from './sherpa-onnx.mjs';

const START_MS=180000;   // the first use on a new card may compile its GPU code (PTX) for a few minutes

/** 16-bit mono WAV of float samples, the form whisper-server reads without FFmpeg. */
export function wavBytes(samples){
 const data=Buffer.alloc(samples.length*2);
 for(let i=0;i<samples.length;i++)data.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(samples[i]*32767))),i*2);
 const head=Buffer.alloc(44);
 head.write('RIFF',0);head.writeUInt32LE(36+data.length,4);head.write('WAVE',8);head.write('fmt ',12);head.writeUInt32LE(16,16);
 head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);head.writeUInt32LE(RATE,24);head.writeUInt32LE(RATE*2,28);head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);
 head.write('data',36);head.writeUInt32LE(data.length,40);
 return Buffer.concat([head,data]);
}

/**
 * The text and word times of one whisper-server answer (verbose_json), as tokens in the form
 * ../cues.mjs reads: seconds from the part's start, a leading space starting a new word. Words come
 * from `words` when the server gives them, otherwise each segment's words share its time.
 */
export function readAnswer(answer){
 const tokens=[],timestamps=[],durations=[];
 for(const segment of answer?.segments||[]){
  const start=Number(segment.start)||0,end=Math.max(start,Number(segment.end)||start);
  const words=Array.isArray(segment.words)&&segment.words.length?segment.words.map(w=>({text:String(w.word??w.text??''),start:Number(w.start),end:Number(w.end)})):null;
  // `words` may be pieces of words (a piece without a leading space continues the word before), so
  // they are kept as they are; only the first of a segment always starts a new word. Special tokens go.
  if(words&&words.every(w=>Number.isFinite(w.start)&&Number.isFinite(w.end))){
   let first=true;
   for(const w of words){if(!w.text.trim()||/^\s*(\[_|<\|)/.test(w.text))continue;tokens.push(first&&!/^\s/.test(w.text)?' '+w.text:w.text);first=false;timestamps.push(w.start);durations.push(Math.max(0,w.end-w.start));}
  }
  else{
   const parts=String(segment.text||'').trim().split(/\s+/).filter(Boolean),span=end-start;
   parts.forEach((text,i)=>{tokens.push(' '+text);timestamps.push(start+span*i/parts.length);durations.push(span/parts.length);});
  }
 }
 const text=String(answer?.text??tokens.join('')).replace(/\s+/g,' ').trim();
 return tokens.length?{text,tokens,timestamps,durations}:{text};
}

function freePort(){
 return new Promise((resolve,reject)=>{const server=net.createServer();server.unref();server.on('error',reject);server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port));});});
}

/** whisper-server's own words about how it starts, reduced to what the user can act on. */
function startFailure(log){
 if(/VCRUNTIME|MSVCP|0xc0000135|vcomp/i.test(log))return 'Whisper 识别程序无法启动：这台电脑缺少 Microsoft Visual C++ 运行库。请安装微软的 "Visual C++ Redistributable (x64)" 后再试。';
 if(/failed to (load|read|open) model|invalid model|failed to initialize whisper context/i.test(log))return 'Whisper 模型无法读取，请到设置 → 语音识别重新下载 Whisper 模型。';
 if(/out of memory|cudaMalloc/i.test(log))return '显卡内存不足，Whisper 无法启动。请关闭占用显卡的程序后再试，或改用 Parakeet。';
 return 'Whisper 识别程序无法启动。请到设置 → 语音识别重新下载"Whisper 识别程序"后再试。';
}
export const deviceOf=log=>/ggml_cuda_init: found [1-9]|using CUDA|CUDA0/i.test(log)?'显卡':'处理器';

/**
 * One request to the local server with node:http: no response timeout, because the first request on
 * a new card can wait minutes while the driver compiles the GPU code. Stopped by `signal` instead.
 */
function inference(port,wav,signal){
 const boundary='----classroom'+Math.random().toString(16).slice(2);
 const field=(name,value)=>`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
 const body=Buffer.concat([Buffer.from(field('response_format','verbose_json')+field('temperature','0')+`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="part.wav"\r\nContent-Type: audio/wav\r\n\r\n`),wav,Buffer.from(`\r\n--${boundary}--\r\n`)]);
 return new Promise((resolve,reject)=>{
  const request=http.request({host:'127.0.0.1',port,path:'/inference',method:'POST',signal,headers:{'Content-Type':'multipart/form-data; boundary='+boundary,'Content-Length':body.length}},response=>{
   const chunks=[];response.on('data',c=>chunks.push(c));response.on('error',reject);
   response.on('end',()=>{const text=Buffer.concat(chunks).toString('utf8');if(response.statusCode!==200)return reject(Error('Whisper 识别失败（HTTP '+response.statusCode+'）。'));try{resolve(JSON.parse(text));}catch{reject(Error('Whisper 识别程序的回答无法读取。'));}});
  });
  request.on('error',reject);request.end(body);
 });
}

/** Whether something answers HTTP on the port (whisper-server's start page). */
function answers(port){
 return new Promise(resolve=>{const request=http.get({host:'127.0.0.1',port,path:'/',timeout:1000},response=>{response.resume();resolve(true);});request.on('timeout',()=>{request.destroy();resolve(false);});request.on('error',()=>resolve(false));});
}

export async function createEngine({runtimeDir,vadModel,server,model,threads=recognitionThreads(),spawnImpl=spawn,detectorImpl=null,signal,startMs=START_MS}){
 const detector=detectorImpl||createDetector(runtimeDir,vadModel);
 signal?.throwIfAborted();
 const port=await freePort();
 const child=spawnImpl(server,['-m',model,'--host','127.0.0.1','--port',String(port),'-l','en','-t',String(threads),'-nlp','--no-fallback'],
  {cwd:path.dirname(server),windowsHide:true,stdio:['ignore','pipe','pipe'],
   // Windows finds the libraries beside the program; elsewhere (tests with the Linux build) the loader is told.
   env:process.platform==='win32'?process.env:{...process.env,LD_LIBRARY_PATH:[path.dirname(server),process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')}});
 let log='',exited=null,wake=()=>{};
 const keep=chunk=>{log=(log+chunk).slice(-20000);wake();};
 child.stdout?.on('data',keep);child.stderr?.on('data',keep);
 const ended=new Promise(resolve=>{child.once('exit',code=>{exited=code??-1;wake();resolve();});child.once('error',error=>{keep(String(error.message));exited=-1;wake();resolve();});});
 // The server never outlives the app, even if the app is closed in the middle of a recording.
 const onExit=()=>{try{child.kill();}catch{/* already gone */}};
 process.once('exit',onExit);
 const stop=async()=>{
  process.removeListener('exit',onExit);
  if(exited===null){child.kill();let timer;await Promise.race([ended,new Promise(r=>{timer=setTimeout(r,5000);timer.unref?.();})]);clearTimeout(timer);}
 };
 try{
  // Ready when it says it listens on our port; a pause or stop meanwhile ends the start.
  const until=Date.now()+startMs,ready=new RegExp('listening at http://127\\.0\\.0\\.1:'+port+'\\b'),onAbort=()=>wake();
  signal?.addEventListener('abort',onAbort,{once:true});
  // Its "listening" line may sit in a pipe buffer, so asking the port also counts.
  while(!ready.test(log)&&!await answers(port)){
   signal?.throwIfAborted();
   if(exited!==null)throw Error(startFailure(log));
   if(Date.now()>until)throw Error('Whisper 识别程序启动超时。请重试；第一次在新显卡上使用可能要多等几分钟。');
   await new Promise(resolve=>{const timer=setTimeout(resolve,500);wake=()=>{clearTimeout(timer);resolve();};});
  }
  signal?.removeEventListener('abort',onAbort);
  // A short silent part first, so a first-use GPU compile happens here rather than on real speech.
  await inference(port,wavBytes(new Float32Array(RATE)),signal);
 }catch(error){await stop();throw error;}
 return {
  device:deviceOf(log),
  detector,
  async recognize(samples,{signal:stopSignal}={}){
   let answer;
   try{answer=await inference(port,wavBytes(samples),stopSignal);}
   catch(error){if(stopSignal?.aborted)throw error;throw Error(exited!==null?'Whisper 识别程序意外退出。'+(/out of memory|cudaMalloc/i.test(log)?'显卡内存不足。':''):error.message.startsWith('Whisper')?error.message:'Whisper 识别程序没有回应：'+error.message);}
   if(answer?.error)throw Error('Whisper 没能识别这一段：'+answer.error);
   return readAnswer(answer);
  },
  close:stop
 };
}
