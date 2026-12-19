// Who speaks when (card 020): sherpa-onnx speaker diarization (pyannote segmentation + a speaker
// embedding model) over the whole recording, then Lecturer / Student labels on the subtitle cues by
// the user's rule (2026-12-06): the speaker with clearly the most speech is the Lecturer, other clear
// speakers are Students, and anything uncertain gets no label (the class script then says Unclear).
// When no speaker clearly dominates, nothing is labelled. Labels are a machine guess, kept apart in
// the subtitle file's origin so the class script and the reader can say so (AGENTS.md rules 2 and 3).
import {spawn} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const SPEAKER_RULES={
 dominantShare:0.5,    // the Lecturer has at least half of all speech…
 dominantRatio:2,      // …and at least twice as much as anyone else
 cueAgreement:0.7,     // a cue is labelled only if one speaker covers at least 70% of its overlap with speech
 minStudentMs:3000     // a "speaker" with less than 3 s in the whole recording is treated as noise
};

/**
 * Labels for cues from speaker turns ({startMs,endMs,speaker}). Returns {labels, summary}: labels[i]
 * is 'Lecturer', 'Student' or null; summary says what was found.
 */
export function labelCues(cues,turns,rules=SPEAKER_RULES){
 const totals=new Map();
 for(const t of turns)totals.set(t.speaker,(totals.get(t.speaker)||0)+Math.max(0,t.endMs-t.startMs));
 const ranked=[...totals].sort((a,b)=>b[1]-a[1]),all=ranked.reduce((n,[,ms])=>n+ms,0);
 const [top,second]=ranked;
 const dominant=top&&all>0&&top[1]/all>=rules.dominantShare&&(!second||top[1]>=second[1]*rules.dominantRatio)?top[0]:null;
 const summary={speakers:ranked.filter(([,ms])=>ms>=rules.minStudentMs).length,lecturer:dominant!==null,lecturerShare:top&&all?Math.round(top[1]/all*100):0,labelled:0,students:0};
 if(dominant===null)return {labels:cues.map(()=>null),summary};
 const students=new Set();
 const labels=cues.map(cue=>{
  const overlap=new Map();
  for(const t of turns){const ms=Math.min(cue.endMs,t.endMs)-Math.max(cue.startMs,t.startMs);if(ms>0)overlap.set(t.speaker,(overlap.get(t.speaker)||0)+ms);}
  const sum=[...overlap.values()].reduce((n,v)=>n+v,0);if(!sum)return null;
  const [speaker,ms]=[...overlap].sort((a,b)=>b[1]-a[1])[0];
  if(ms/sum<rules.cueAgreement)return null;
  if(speaker===dominant)return 'Lecturer';
  if((totals.get(speaker)||0)<rules.minStudentMs)return null;
  students.add(speaker);return 'Student';
 });
 summary.labelled=labels.filter(Boolean).length;summary.students=students.size;
 return {labels,summary};
}

/** Cue text with its label in front, the way uploaded class subtitles mark speakers. */
export const labelled=(cues,labels)=>cues.map((cue,i)=>labels[i]?{...cue,text:labels[i]+': '+cue.text}:cue);

const CHILD=path.join(path.dirname(fileURLToPath(import.meta.url)),'diarize-child.mjs');

/**
 * Speaker turns for a recording, saved next to the recognition checkpoint (`file`) so a later run of
 * the same recording and models only labels again. Runs in a separate Node process: the diarization
 * call takes the whole recording at once and would otherwise stop the app from answering.
 */
export async function speakerTurns({file,key,runtimeDir,segmentation,embedding,audioPath,ffmpeg,signal,spawnImpl=spawn}){
 try{const saved=JSON.parse(await readFile(file,'utf8'));if(saved.key===key&&Array.isArray(saved.turns))return saved.turns;}catch{/* none yet */}
 signal?.throwIfAborted();
 const child=spawnImpl(process.execPath,[CHILD],{windowsHide:true,stdio:['pipe','pipe','pipe']});
 const stop=()=>child.kill();signal?.addEventListener('abort',stop,{once:true});
 // The child never outlives the app (closing the app mid-way would leave it computing for minutes).
 const onExit=()=>{try{child.kill();}catch{/* already gone */}};
 process.once('exit',onExit);
 let out='',err='',failed=false;
 child.stdout.setEncoding('utf8').on('data',c=>out+=c);
 child.stderr.setEncoding('utf8').on('data',c=>err=(err+c).slice(-4000));
 // 子进程提前结束时，写入可能报 EPIPE。等管道关闭后再读取完整结果和错误信息。
 child.stdin.on('error',()=>{failed=true;});
 child.on('error',()=>{failed=true;});
 let code;
 try{
  const closed=new Promise(resolve=>child.once('close',resolve));
  child.stdin.end(JSON.stringify({runtimeDir,segmentation,embedding,audioPath,ffmpeg}));
  code=await closed;
 }finally{
  signal?.removeEventListener('abort',stop);process.removeListener('exit',onExit);
 }
 signal?.throwIfAborted();
 let answer;try{answer=JSON.parse(out);}catch{}
 if(failed||code!==0||!Array.isArray(answer?.turns))throw Error('区分说话人没有完成'+(answer?.error?'：'+answer.error:/memory/i.test(err)?'：内存不足':'')+'。字幕仍会保存，只是不标讲师和学生。');
 await writeFile(file,JSON.stringify({key,turns:answer.turns,finished:new Date().toISOString()}));
 return answer.turns;
}
