// What the local speech recognition can download and run (docs/tasks/018-transcription-parakeet.md).
// Every file is pinned by size and checksum; a new model is one more entry in MODELS, and only a new
// file format needs a new engine in ./engines/.
const NPM='https://registry.npmjs.org';
const HF='https://huggingface.co';
const GH='https://github.com';

function runtimeFiles(platform=process.platform,arch=process.arch){
 const files=[{path:'node_modules/sherpa-onnx-node',url:NPM+'/sherpa-onnx-node/-/sherpa-onnx-node-2.0.3.tgz',size:15082,integrity:'sha512-aReA35w32vyoFvX6W1D7nfcN2E7ITOSvs7IU8hjSIN2GaiqIJnjpGhTECC+TwL37DqCTWHqWAMVCQdyBgIC2CA==',unpack:'tgz'}];
 const native={
  'win32-x64':{name:'sherpa-onnx-win-x64',integrity:'sha512-UDPUCNmuhWWC0oNMphHjgdRE0M8bVbUFXk9AyyJUuOtubmxhQBLz2sd2v6RWIAXSDh/7GwPbImLqAWI51ITTNQ==',size:8958589},
  'linux-x64':{name:'sherpa-onnx-linux-x64',integrity:'sha512-cORrflhfgu/vD22UAfU4DvwCjKC6cSmVGM2o2fXnM6O9meN8Mpu5enqb/afIi+Nwweo9eS6YmaQcvmT+L6ia2A==',size:11339333}
 }[platform+'-'+arch];
 if(native)files.push({path:'node_modules/'+native.name,url:`${NPM}/${native.name}/-/${native.name}-2.0.3.tgz`,size:native.size,integrity:native.integrity,unpack:'tgz'});
 return files;
}

// whisper.cpp's own Windows build with NVIDIA CUDA 12.4 (release b5454, 2026-10-06). Its CUDA code
// also carries PTX, which the graphics driver compiles for newer cards (RTX 50) on first use. Only
// the server and the libraries it loads are unpacked; without a usable card ggml runs on the processor.
const WHISPER_CPP_FILES=['whisper-server.exe','whisper.dll','ggml.dll','ggml-base.dll','ggml-cuda.dll','cudart64_12.dll','cublas64_12.dll','cublasLt64_12.dll',
 ...['alderlake','cannonlake','cascadelake','haswell','icelake','sandybridge','skylakex','sse42','x64'].map(v=>'ggml-cpu-'+v+'.dll')];

/** Components the user downloads in Settings → 语音识别. `size` is the download size shown to the user. */
export function components(platform=process.platform,arch=process.arch){
 const list=[
  {id:'runtime',name:'识别程序（sherpa-onnx 2.0.3）',dir:'runtime',license:'Apache-2.0',credit:'k2-fsa/sherpa-onnx',files:runtimeFiles(platform,arch),
   supported:['win32-x64','linux-x64'].includes(platform+'-'+arch)},
  {id:'vad',name:'静音切分模型（Silero VAD）',dir:'models/silero-vad',license:'MIT',credit:'snakers4/silero-vad，sherpa-onnx 导出',
   files:[{path:'silero_vad.onnx',url:GH+'/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',size:643854,sha256:'9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'}],supported:true},
  {id:'parakeet-v3',name:'Parakeet TDT 0.6B v3（int8）',dir:'models/parakeet-tdt-0.6b-v3-int8',license:'CC-BY-4.0',credit:'NVIDIA parakeet-tdt-0.6b-v3，sherpa-onnx int8 导出（csukuangfj）',
   files:['encoder.int8.onnx:652282294:1afbe69c1ffdabee94755f42e4daf1d93549131a3da11356bda84fcef0f2c479','decoder.int8.onnx:11845274:0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5','joiner.int8.onnx:6355277:cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98','tokens.txt:93939:d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d']
    .map(line=>{const [name,size,sha256]=line.split(':');return {path:name,url:`${HF}/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/main/${name}`,size:Number(size),sha256};}),supported:true},
  // Card 019: Whisper large-v3-turbo through whisper.cpp (see engines/whisper-cpp.mjs).
  {id:'whisper-cpp',name:'Whisper 识别程序（whisper.cpp，支持 NVIDIA 显卡）',dir:'whisper-cpp',license:'MIT；随附 NVIDIA CUDA 运行库',credit:'ggml-org/whisper.cpp b5454（CUDA 12.4 版）',
   files:[{path:'bin',url:GH+'/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-win-cuda-12.4.0-x64.zip',size:684913404,sha256:'afef0b881c500958921c3f5523b50e59ee2ec9b6f5cbd25b324c51ed308a957a',unpack:'zip-files',strip:'Release/',entries:WHISPER_CPP_FILES,unpacked:1300*1024*1024}],
   supported:platform==='win32'&&arch==='x64'},
  {id:'whisper-turbo',name:'Whisper large-v3-turbo（q8_0）',dir:'models/whisper-large-v3-turbo-q8_0',license:'MIT',credit:'OpenAI Whisper，whisper.cpp ggml 转换（ggerganov）',
   files:[{path:'ggml-large-v3-turbo-q8_0.bin',url:HF+'/ggerganov/whisper.cpp/resolve/0b364b566045a405be7225ee1e415a073e04da77/ggml-large-v3-turbo-q8_0.bin',size:874188075,sha256:'317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1'}],supported:platform==='win32'&&arch==='x64'},
  // Card 020: optional; when installed, every recognition also tells the Lecturer from Students.
  {id:'speakers',name:'讲师 / 学生区分模型（pyannote 分段 + TitaNet 声纹）',dir:'models/speakers',license:'MIT（pyannote）、CC-BY-4.0（NVIDIA TitaNet）',credit:'pyannote segmentation-3.0、NVIDIA titanet_small，sherpa-onnx 导出',
   files:[{path:'segmentation.onnx',url:HF+'/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx',size:5992913,sha256:'220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079'},
    {path:'embedding.onnx',url:GH+'/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/nemo_en_titanet_small.onnx',size:40257283,sha256:'ad4a1802485d8b34c722d2a9d04249662f2ece5d28a7a039063ca22f515a789e'}],supported:true}
 ];
 if(platform==='win32')list.splice(1,0,{id:'ffmpeg',name:'录音解码（FFmpeg 9.0.2，gyan.dev）',dir:'ffmpeg',license:'GPL-3.0',credit:'FFmpeg，gyan.dev 构建',
  files:[{path:'ffmpeg.exe',url:GH+'/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip',size:114768076,sha256:'60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba',unpack:'zip',entry:'ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe'}],supported:true});
 return list;
}

/** Models the class page can pick. `needs` are the components that must be installed first. */
export const MODELS=[
 {id:'parakeet-v3',name:'Parakeet v3',engine:'sherpa-onnx',languages:'英语及 24 种欧洲语言',summary:'用处理器，速度快，平时用它就够。',needs:['runtime','vad','parakeet-v3']},
 // Speech is cut by the same Silero VAD (from the sherpa-onnx runtime), then each part goes to whisper.cpp.
 {id:'whisper-turbo',name:'Whisper large-v3-turbo',engine:'whisper-cpp',languages:'英语（按英语识别）；用显卡',summary:'用 NVIDIA 显卡，专有名词和口音通常更准；第一次启动要等几分钟。',needs:['runtime','vad','whisper-cpp','whisper-turbo']}
];
export const DEFAULT_MODEL='parakeet-v3';
