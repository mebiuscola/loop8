// Test-only engine (CLASSROOM_ASR_FAKE=1): finds loud stretches and "recognises" each as a sentence
// naming its own time, so tests can check timing, resume and subtitles without a real model.
import {RATE} from '../audio.mjs';

const FRAME=320;   // 20 ms

export async function createEngine({variant}={}){
 return {
  detector(base){
   let pending=[],speech=null,silent=0,at=base;
   const out=[];
   const end=()=>{if(speech){out.push({start:speech.start,samples:Float32Array.from(speech.samples)});speech=null;}};
   const frame=samples=>{
    const rms=Math.sqrt(samples.reduce((n,v)=>n+v*v,0)/samples.length);
    if(rms>0.01){
     if(!speech)speech={start:at,samples:[]};
     speech.samples.push(...samples);silent=0;
     if(speech.samples.length>=20*RATE)end();
    }else if(speech){silent++;if(silent>=15)end();else speech.samples.push(...samples);}
    at+=samples.length;
   };
   return {
    accept(samples){
     pending.push(...samples);
     while(pending.length>=FRAME)frame(pending.splice(0,FRAME));
     return out.splice(0);
    },
    flush(){if(pending.length)frame(pending.splice(0));end();return out.splice(0);}
   };
  },
  async recognize(samples,{startMs=0}={}){
   await new Promise(resolve=>setTimeout(resolve,Number(process.env.CLASSROOM_ASR_FAKE_DELAY_MS||0)));
   const seconds=(startMs/1000).toFixed(1),length=(samples.length/RATE).toFixed(1);
   return {text:(variant?variant+' speech':'Speech')+` at ${seconds} seconds lasting ${length} seconds.`};
  },
  close(){}
 };
}
