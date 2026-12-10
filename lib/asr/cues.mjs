// Turns recognised speech segments into subtitle cues, and cues into SRT / WebVTT / plain text.
export const MAX_CUE_MS=7000,MAX_CUE_CHARS=84,MIN_CUE_MS=300;

/**
 * Words with absolute times. A segment is {startMs,endMs,text,tokens?,timestamps?,durations?}; token
 * times are seconds from the segment start, and a token starting with a space begins a new word.
 * Without token times the segment's words share its time evenly.
 */
export function segmentWords(segment){
 const {startMs,endMs}=segment;
 if(Array.isArray(segment.tokens)&&segment.tokens.length&&segment.timestamps?.length===segment.tokens.length){
  const words=[];
  segment.tokens.forEach((token,i)=>{
   const start=startMs+Math.round(segment.timestamps[i]*1000),end=Math.min(endMs,start+Math.round((segment.durations?.[i]??0.08)*1000));
   const last=words.at(-1);
   if(!last||/^\s/.test(token)||!last.text)words.push({text:token.trim(),startMs:start,endMs:end});
   else{last.text+=token;last.endMs=Math.max(last.endMs,end);}
  });
  return words.filter(w=>w.text);
 }
 const parts=String(segment.text||'').trim().split(/\s+/).filter(Boolean),span=Math.max(1,endMs-startMs);
 return parts.map((text,i)=>({text,startMs:startMs+Math.round(span*i/parts.length),endMs:startMs+Math.round(span*(i+1)/parts.length)}));
}

/** Groups words into cues: a cue ends at a sentence end, a long pause, 7 seconds or 84 characters. */
export function buildCues(segments){
 const cues=[];
 for(const segment of segments){
  let cue=null;
  const close=()=>{if(cue){cues.push(cue);cue=null;}};
  for(const word of segmentWords(segment)){
   if(cue&&(word.startMs-cue.endMs>1000||word.endMs-cue.startMs>MAX_CUE_MS||cue.text.length+1+word.text.length>MAX_CUE_CHARS))close();
   if(!cue)cue={startMs:word.startMs,endMs:word.endMs,text:word.text};
   else{cue.text+=' '+word.text;cue.endMs=Math.max(cue.endMs,word.endMs);}
   if(/[.?!]["')\]]?$/.test(word.text)&&cue.endMs-cue.startMs>=1500)close();
  }
  close();
 }
 // Times never overlap or run backwards, and every cue lasts long enough to read.
 for(let i=0;i<cues.length;i++){
  const cue=cues[i],previous=cues[i-1];
  if(previous&&cue.startMs<previous.endMs)cue.startMs=previous.endMs;
  cue.endMs=Math.max(cue.endMs,cue.startMs+MIN_CUE_MS);
  const next=cues[i+1];
  if(next&&cue.endMs>next.startMs)cue.endMs=Math.max(cue.startMs+1,next.startMs);
 }
 return cues;
}

const pad=(n,w=2)=>String(n).padStart(w,'0');
export function stamp(ms,separator=','){
 ms=Math.max(0,Math.round(ms));
 return pad(Math.floor(ms/3600000))+':'+pad(Math.floor(ms/60000)%60)+':'+pad(Math.floor(ms/1000)%60)+separator+pad(ms%1000,3);
}

export function toSrt(cues){
 return cues.map((c,i)=>`${i+1}\n${stamp(c.startMs)} --> ${stamp(c.endMs)}\n${c.text}\n`).join('\n');
}
export function toVtt(cues){
 return 'WEBVTT\n\n'+cues.map(c=>`${stamp(c.startMs,'.')} --> ${stamp(c.endMs,'.')}\n${c.text}\n`).join('\n');
}
export function toText(cues){
 return cues.map(c=>c.text).join('\n')+'\n';
}
