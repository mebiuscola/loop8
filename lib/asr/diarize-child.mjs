// Runs speaker diarization for lib/asr/speakers.mjs in its own process. Reads {runtimeDir,
// segmentation, embedding, audioPath, ffmpeg} as JSON on stdin and writes {turns:[{startMs,endMs,
// speaker}]} or {error} as JSON on stdout. Nothing else is printed there.
import {openRecording} from './audio.mjs';
import {loadRuntime} from './engines/sherpa-onnx.mjs';
import {recognitionThreads} from './engines/sherpa-onnx.mjs';

let input='';for await(const chunk of process.stdin)input+=chunk;
try{
 const {runtimeDir,segmentation,embedding,audioPath,ffmpeg}=JSON.parse(input);
 const sherpa=loadRuntime(runtimeDir),threads=recognitionThreads();
 const recording=await openRecording(audioPath,{ffmpeg,startMs:0});
 const parts=[];let length=0;
 for await(const block of recording.samples){parts.push(block);length+=block.length;}
 const samples=new Float32Array(length);let at=0;for(const p of parts){samples.set(p,at);at+=p.length;}parts.length=0;
 const diarizer=new sherpa.OfflineSpeakerDiarization({segmentation:{pyannote:{model:segmentation},numThreads:threads},embedding:{model:embedding,numThreads:threads},clustering:{numClusters:-1,threshold:0.5},minDurationOn:0.3,minDurationOff:0.5});
 const turns=diarizer.process(samples).map(t=>({startMs:Math.round(t.start*1000),endMs:Math.round(t.end*1000),speaker:t.speaker}));
 process.stdout.write(JSON.stringify({turns}));
}catch(error){process.stdout.write(JSON.stringify({error:String(error?.message||error)}));process.exitCode=1;}
