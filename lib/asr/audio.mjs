// Turns a recording into 16 kHz mono float samples, a few seconds at a time, without changing the
// original file. FFmpeg decodes every format; plain PCM WAV is read directly so tests and Linux
// machines without FFmpeg still work.
import {open} from 'node:fs/promises';
import {spawn} from 'node:child_process';

export const RATE=16000;

/** Reads the header of a PCM WAV file, or returns null when it is not one we can read directly. */
export async function wavInfo(file){
 const handle=await open(file,'r');
 try{
  const head=Buffer.alloc(65536),{bytesRead}=await handle.read(head,0,head.length,0);
  if(bytesRead<44||head.toString('ascii',0,4)!=='RIFF'||head.toString('ascii',8,12)!=='WAVE')return null;
  let offset=12,format;
  while(offset+8<=bytesRead){
   const id=head.toString('ascii',offset,offset+4),size=head.readUInt32LE(offset+4),body=offset+8;
   if(id==='fmt '){format={code:head.readUInt16LE(body),channels:head.readUInt16LE(body+2),rate:head.readUInt32LE(body+4),bits:head.readUInt16LE(body+14)};}
   else if(id==='data'){
    if(!format)return null;
    const pcm16=format.code===1&&format.bits===16,float=format.code===3&&format.bits===32;
    if(!pcm16&&!float||!format.channels||!format.rate)return null;
    const bytes=Math.min(size,(await handle.stat()).size-body),frame=format.channels*format.bits/8;
    return {...format,dataOffset:body,frames:Math.floor(bytes/frame),durationMs:Math.floor(bytes/frame/format.rate*1000)};
   }
   offset=body+size+(size&1);
  }
  return null;
 }finally{await handle.close();}
}

/** Linear resampler that keeps its position between blocks. */
export function resampler(from,to=RATE){
 const step=from/to;let position=0,last=0,base=0;   // position is in input frames from the start
 return block=>{
  const out=[];
  while(true){
   const index=Math.floor(position)-base;
   if(index+1>=block.length)break;
   const frac=position-Math.floor(position),a=index<0?last:block[index],b=block[index+1];
   out.push(a+(b-a)*frac);position+=step;
  }
  if(block.length){last=block[block.length-1];base+=block.length;}
  return Float32Array.from(out);
 };
}

async function* wavSamples(file,info,startMs,signal){
 const frame=info.channels*info.bits/8,startFrame=Math.min(info.frames,Math.floor(startMs*info.rate/1000));
 const handle=await open(file,'r'),resample=info.rate===RATE?null:resampler(info.rate);
 try{
  const framesPerBlock=info.rate*2,buffer=Buffer.alloc(framesPerBlock*frame);
  for(let at=startFrame;at<info.frames;at+=framesPerBlock){
   signal?.throwIfAborted();
   const count=Math.min(framesPerBlock,info.frames-at),{bytesRead}=await handle.read(buffer,0,count*frame,info.dataOffset+at*frame);
   const frames=Math.floor(bytesRead/frame),mono=new Float32Array(frames);
   for(let i=0;i<frames;i++){
    let sum=0;
    for(let c=0;c<info.channels;c++){const o=i*frame+c*info.bits/8;sum+=info.bits===16?buffer.readInt16LE(o)/32768:buffer.readFloatLE(o);}
    mono[i]=sum/info.channels;
   }
   yield resample?resample(mono):mono;
   if(frames<count)break;
  }
 }finally{await handle.close();}
}

/** Duration in ms from FFmpeg's banner ("Duration: 01:02:03.45"), or 0 when unknown. */
export function ffmpegDuration(text){
 const m=String(text).match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
 return m?Math.round(((+m[1]*60 + +m[2])*60 + +m[3])*1000):0;
}

export function probeDuration(ffmpeg,file){
 return new Promise(resolve=>{
  const child=spawn(ffmpeg,['-hide_banner','-nostdin','-i',file],{windowsHide:true,stdio:['ignore','ignore','pipe']});let text='';
  child.stderr.on('data',b=>{if(text.length<65536)text+=b;});
  child.on('error',()=>resolve(0));child.on('close',()=>resolve(ffmpegDuration(text)));
 });
}

async function* ffmpegSamples(ffmpeg,file,startMs,signal){
 const args=['-hide_banner','-nostdin','-loglevel','error',...(startMs>0?['-ss',(startMs/1000).toFixed(3)]:[]),'-i',file,'-vn','-ac','1','-ar',String(RATE),'-f','f32le','pipe:1'];
 const child=spawn(ffmpeg,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});let errors='',rest=Buffer.alloc(0);
 child.stderr.on('data',b=>{if(errors.length<4000)errors+=b;});
 const exited=new Promise(resolve=>{child.on('close',code=>resolve(code));child.on('error',error=>resolve(error));});
 const stop=()=>child.kill();signal?.addEventListener('abort',stop,{once:true});
 try{
  for await(const chunk of child.stdout){
   signal?.throwIfAborted();
   const bytes=rest.length?Buffer.concat([rest,chunk]):chunk,usable=bytes.length-bytes.length%4;
   rest=Buffer.from(bytes.subarray(usable));
   const samples=new Float32Array(usable/4);
   for(let i=0;i<samples.length;i++)samples[i]=bytes.readFloatLE(i*4);
   yield samples;
  }
  const code=await exited;
  signal?.throwIfAborted();
  if(code!==0)throw Error('录音解码失败'+(code instanceof Error?'：找不到 FFmpeg。':'。请确认录音文件完整、能正常播放。'));
 }finally{signal?.removeEventListener('abort',stop);if(child.exitCode===null)child.kill();}
}

/**
 * Opens a recording for reading from `startMs`. Returns {durationMs, samples} where samples is an
 * async iterator of Float32Array blocks at 16 kHz mono.
 */
export async function openRecording(file,{ffmpeg,startMs=0,signal}={}){
 const wav=await wavInfo(file);
 if(wav)return {durationMs:wav.durationMs,samples:wavSamples(file,wav,startMs,signal)};
 if(!ffmpeg)throw Error('这种录音格式需要 FFmpeg 才能解码：请到设置 → 语音识别下载"录音解码"。');
 return {durationMs:await probeDuration(ffmpeg,file),samples:ffmpegSamples(ffmpeg,file,startMs,signal)};
}
