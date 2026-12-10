// Builds small WAV files for the speech recognition tests: tone bursts separated by silence.
export function wav({rate=16000,channels=1,seconds=10,bursts=[]}){
 const frames=Math.round(rate*seconds),data=Buffer.alloc(frames*channels*2);
 for(const [start,length] of bursts){
  for(let i=Math.round(start*rate);i<Math.min(frames,Math.round((start+length)*rate));i++){
   const v=Math.round(Math.sin(2*Math.PI*440*i/rate)*12000);
   for(let c=0;c<channels;c++)data.writeInt16LE(v,(i*channels+c)*2);
  }
 }
 const head=Buffer.alloc(44);
 head.write('RIFF',0);head.writeUInt32LE(36+data.length,4);head.write('WAVE',8);head.write('fmt ',12);head.writeUInt32LE(16,16);
 head.writeUInt16LE(1,20);head.writeUInt16LE(channels,22);head.writeUInt32LE(rate,24);head.writeUInt32LE(rate*channels*2,28);head.writeUInt16LE(channels*2,32);head.writeUInt16LE(16,34);
 head.write('data',36);head.writeUInt32LE(data.length,40);
 return Buffer.concat([head,data]);
}
