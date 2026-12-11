// Downloads the speech recognition components listed in ./catalog.mjs into the app's asr/ folder.
// A file is fetched to a .part file, checked against its pinned size and checksum, unpacked into a
// staging folder and only then moved into place, so a cancelled or failed download leaves nothing half
// installed. Nothing here touches data/.
import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {mkdir,readFile,rm,rename,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {zipEntries,zipEach} from '../zip.mjs';
import {components} from './catalog.mjs';

const MARK='.installed.json',FILE_LIMIT=1024*1024*1024;
const signature=component=>component.files.map(f=>f.path+':'+(f.sha256||f.integrity)).join('|');

export function asrRoot(appRoot){return process.env.CLASSROOM_ASR_DIR||path.join(appRoot,'asr');}

/** Where a download really comes from; tests point CLASSROOM_ASR_MIRROR at a local server. */
export function sourceUrl(url,mirror=process.env.CLASSROOM_ASR_MIRROR){
 if(!mirror)return url;
 const u=new URL(url);return mirror.replace(/\/$/,'')+'/'+u.host+u.pathname;
}

export async function installed(root,component){
 try{const mark=JSON.parse(await readFile(path.join(root,component.dir,MARK),'utf8'));return mark.signature===signature(component);}
 catch{return false;}
}

/** Every file of `component` inside the install folder (absolute paths), keyed by catalog path. */
export function componentPaths(root,component){
 return Object.fromEntries(component.files.map(f=>[f.path,path.join(root,component.dir,f.path)]));
}

/** Reads a .tar buffer; yields {name,bytes} for regular files with the leading "package/" removed. */
export function tarFiles(buffer){
 const out=[];let offset=0,longName='';
 while(offset+512<=buffer.length){
  const header=buffer.subarray(offset,offset+512);
  if(header.every(b=>b===0))break;
  const text=(start,length)=>header.toString('utf8',start,start+length).replace(/\0.*$/s,'');
  const size=parseInt(text(124,12).trim()||'0',8),type=String.fromCharCode(header[156]||48),prefix=text(345,155);
  let name=longName||(prefix?prefix+'/':'')+text(0,100);longName='';
  const body=buffer.subarray(offset+512,offset+512+size);
  offset+=512+Math.ceil(size/512)*512;
  if(type==='L'){longName=body.toString('utf8').replace(/\0.*$/s,'');continue;}
  if(type==='x'){const m=body.toString('utf8').match(/\d+ path=([^\n]*)\n/);if(m)longName=m[1];continue;}
  if(type!=='0'&&type!=='\0')continue;
  name=name.split('/').slice(1).join('/');
  if(!name||name.split('/').some(part=>part==='..'||part==='')||path.isAbsolute(name))throw Error('下载的程序包含不安全的路径。');
  out.push({name,bytes:Buffer.from(body)});
 }
 return out;
}

function checksum(file){
 if(file.sha256)return {hash:createHash('sha256'),matches:h=>h.digest('hex')===file.sha256};
 const [algo,value]=file.integrity.split(/-(.*)/s);
 return {hash:createHash(algo),matches:h=>h.digest('base64')===value};
}

async function download(file,target,{signal,onBytes,fetchImpl=fetch}){
 const response=await fetchImpl(sourceUrl(file.url),{signal,redirect:'follow'});
 if(!response.ok||!response.body)throw Error('下载失败（HTTP '+response.status+'）：'+path.basename(new URL(file.url).pathname));
 const check=checksum(file);let size=0;
 const counter=new TransformStream({transform(chunk,controller){size+=chunk.length;if(size>file.size)throw Error('下载的文件比预期大，已停止。');check.hash.update(chunk);onBytes(chunk.length);controller.enqueue(chunk);}});
 await pipeline(Readable.fromWeb(response.body.pipeThrough(counter)),createWriteStream(target),{signal});
 if(size!==file.size||!check.matches(check.hash))throw Error('下载的文件校验不符，已删除：'+path.basename(new URL(file.url).pathname)+'。请稍后重试。');
}

/** One install at a time per component; progress is kept in memory for the settings page. */
export function createInstaller(root,{fetchImpl=fetch,list=()=>components()}={}){
 const jobs=new Map();
 async function status(){
  return Promise.all(list().map(async c=>({id:c.id,name:c.name,license:c.license,credit:c.credit,supported:c.supported,
   size:c.files.reduce((n,f)=>n+f.size,0),installed:await installed(root,c),job:jobs.get(c.id)?.public||null})));
 }
 function start(id){
  const component=list().find(c=>c.id===id);
  if(!component)throw Error('没有这个语音识别组件。');
  if(!component.supported)throw Error('这台电脑的系统不支持这个组件。');
  if(jobs.get(id)?.public.status==='running')return jobs.get(id).public;
  const controller=new AbortController(),total=component.files.reduce((n,f)=>n+f.size,0);
  const job={controller,public:{status:'running',received:0,total,started:new Date().toISOString(),error:''}};
  jobs.set(id,job);
  job.done=run(component,job).then(()=>{job.public.status='done';},error=>{
   job.public.status=controller.signal.aborted?'cancelled':'error';
   job.public.error=controller.signal.aborted?'已取消。':error.message;
  });
  return job.public;
 }
 async function run(component,job){
  const temp=path.join(root,'.downloads',component.id),staging=path.join(root,component.dir+'.staging'),final=path.join(root,component.dir);
  await rm(temp,{recursive:true,force:true});await rm(staging,{recursive:true,force:true});
  await mkdir(temp,{recursive:true});await mkdir(staging,{recursive:true});
  try{
   for(const [index,file] of component.files.entries()){
    const part=path.join(temp,index+'.part');
    await download(file,part,{signal:job.controller.signal,fetchImpl,onBytes:n=>job.public.received+=n});
    const target=path.join(staging,file.path);
    if(file.unpack==='tgz'){
     for(const entry of tarFiles(gunzipSync(await readFile(part)))){
      const out=path.join(target,entry.name);await mkdir(path.dirname(out),{recursive:true});await writeFile(out,entry.bytes);
     }
    }else if(file.unpack==='zip'){
     const [entry]=zipEntries(await readFile(part),name=>name===file.entry,400*1024*1024);
     if(!entry)throw Error('下载的压缩包里没有 '+file.entry+'。');
     await mkdir(path.dirname(target),{recursive:true});await writeFile(target,entry.bytes);
    }else if(file.unpack==='zip-files'){
     // Several named files of one archive (a program and its libraries), put side by side in `path`.
     const wanted=new Map(file.entries.map(name=>[(file.strip||'')+name,name])),found=new Set();
     await zipEach(await readFile(part),name=>wanted.has(name),async entry=>{
      const out=path.join(target,wanted.get(entry.name));await mkdir(path.dirname(out),{recursive:true});await writeFile(out,entry.bytes);found.add(entry.name);
     },{maxBytes:FILE_LIMIT,maxTotal:file.unpacked||FILE_LIMIT});
     const lost=[...wanted.keys()].filter(name=>!found.has(name));
     if(lost.length)throw Error('下载的压缩包里没有 '+lost.join('、')+'。');
    }else{await mkdir(path.dirname(target),{recursive:true});await rename(part,target);}
    await rm(part,{force:true});
   }
   await writeFile(path.join(staging,MARK),JSON.stringify({signature:signature(component),installed:new Date().toISOString()}));
   await rm(final,{recursive:true,force:true});await mkdir(path.dirname(final),{recursive:true});await rename(staging,final);
  }finally{
   await rm(temp,{recursive:true,force:true});await rm(staging,{recursive:true,force:true});
  }
 }
 function cancel(id){jobs.get(id)?.controller.abort();return jobs.get(id)?.public||null;}
 async function close(){for(const job of jobs.values()){job.controller.abort();await job.done;}}
 return {status,start,cancel,close,wait:id=>jobs.get(id)?.done};
}

