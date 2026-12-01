import path from 'node:path';
import {readFile,writeFile,mkdir,readdir,lstat,rename,rm,cp} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {json,save,atomic} from './core.mjs';
import {artifact} from './week.mjs';
import {projectBase,rememberProject} from './project-merge.mjs';
import {serialByKey} from './concurrency.mjs';

const writeOutput=serialByKey();

// A generation is an input-freshness token, never a directory or saved history.
export function outputPath(dir,p,scope,name){
 checkScope(scope);
 const a=artifact(p,scope),allowed=[...a.names,...(scope==='preparation'?['PPT_Reader.json']:scope==='week'?[]:['Transcript_Reader.json','evidence.json'])];
 if(!allowed.includes(name))throw Error('无效输出文件。');
 return bounded(dir,path.join('Output',a.folder,name));
}
function checkScope(scope){
 if(typeof scope!=='string'||(!/^[-\w]+$/.test(scope)&&!/^reference:[-\w]+$/.test(scope)))throw Error('输出课堂 ID 无效。');
}
function bounded(dir,relative){const root=path.resolve(dir),target=path.resolve(root,relative),rel=path.relative(root,target);if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw Error('输出路径超出课程目录。');return target;}
async function exists(file){try{await lstat(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
async function guard(file){if(!await exists(file))return;const s=await lstat(file);if(s.isSymbolicLink())throw Error('输出目录包含链接，停止迁移或清理。');if(s.isDirectory())for(const name of await readdir(file))await guard(path.join(file,name));}
async function guardParents(dir,folder){
 let parent=dir;
 for(const name of ['Output',...folder.split('/').filter(Boolean)]){
  parent=path.join(parent,name);
  if(await exists(parent)&&!(await lstat(parent)).isDirectory())throw Error('输出路径不是普通目录。');
 }
}
async function remove(dir,name){const target=bounded(dir,name);await guard(target);await rm(target,{recursive:true,force:true});}
const journalName='.output-transaction.json';
function validJournal(j){if(!/^\.output-stage-[\w-]+$/.test(j.stage)||!/^\.output-old-[\w-]+$/.test(j.old)||!j.next?.id)throw Error('输出提交记录无效。');}
function applied(j,p){
 if(j.migration)return p.outputStorageVersion===1;
 const mark=j.published;if(!mark)return false;
 const {scope,kind,generation}=mark;
 const value=scope==='week'?p.weekly:scope==='preparation'?p.preparation:scope.startsWith('reference:')
  ?p.files.find(f=>f.id===scope.slice(10))?.referenceTranslation:p.sessions.find(s=>s.id===scope);
 return (kind==='analysis'?value?.analysis?.generation:value?.generation)===generation;
}
async function filesBelow(dir,prefix=''){
 const out=[];for(const e of await readdir(dir,{withFileTypes:true})){const relative=path.join(prefix,e.name);if(e.isDirectory())out.push(...await filesBelow(path.join(dir,e.name),relative));else out.push(relative);}return out;
}
async function prune(dir,expected){for(const e of await readdir(dir,{withFileTypes:true})){const current=path.join(dir,e.name),source=path.join(expected,e.name);if(!await exists(source)){await guard(current);await rm(current,{recursive:true,force:true});}else if(e.isDirectory())await prune(current,source);}}
async function finish(dir,j,putClass){
 validJournal(j);
 const {scope}=j.published||{};if(j.scoped)checkScope(scope);
 const folder=j.scoped?artifact(j.next,scope).folder:'';
 const output=bounded(dir,path.join('Output',folder)),stage=bounded(dir,j.stage),old=bounded(dir,j.old);
 if(j.scoped)await guardParents(dir,folder);
 if(!j.scoped||folder)await guard(output);
 else await guard(outputPath(dir,j.next,scope,'Weekly_Deep_Dive.md'));
 await guard(stage);await guard(old);
 const staged=await exists(stage);
 if(staged){
  // Keep Output itself stable on Windows: Explorer/file viewers can hold the
  // directory open. Only individual result files are atomically replaced.
  if(!j.backupComplete){
   await remove(dir,j.old);await mkdir(old);
   if(j.scoped&&!folder){
    const week=outputPath(dir,j.next,scope,'Weekly_Deep_Dive.md');if(await exists(week))await cp(week,path.join(old,path.basename(week)));
   }else if(await exists(output))await cp(output,old,{recursive:true});
   j.backupComplete=true;await save(path.join(dir,journalName),j);
  }
  await mkdir(output,{recursive:true});
  for(const relative of await filesBelow(stage)){
   const target=j.scoped?outputPath(dir,j.next,scope,relative):path.join(output,relative);
   const bytes=await readFile(path.join(stage,relative));await atomic(target,bytes);
   if(!(await readFile(target)).equals(bytes))throw Error('输出提交校验失败。');
  }
 }else if(!await exists(output))throw Error('输出提交文件缺失，停止清理。');
 // A generation (or the migration flag) is committed with the metadata. If
 // it is already present after restart, finish cleanup without replaying edits.
 const saved=await putClass(j.next,{base:j.base??null,alreadyApplied:p=>applied(j,p)});
 if(staged&&(!j.scoped||folder&&!j.merge))await prune(output,stage);
 await remove(dir,j.old);await remove(dir,j.stage);
 await rm(path.join(dir,journalName),{force:true});
 return saved;
}
async function recover(p,dir,putClass){
 const j=await json(path.join(dir,journalName),null);
 if(j){
  if(j.next?.id!==p.id||(j.base&&j.base.id!==p.id))throw Error('输出提交记录与课程不匹配。');
  const saved=await finish(dir,j,putClass);
  for(const key of Object.keys(p))delete p[key];
  Object.assign(p,saved??j.next);rememberProject(p);
 }
 // Only application-owned, bounded temporary directories are removed on startup.
 for(const name of await readdir(dir))if(/^\.output-(stage|old)-[\w-]+$/.test(name))await remove(dir,name);
}
export function recoverOutputs(p,dir,putClass){return writeOutput(path.resolve(dir),()=>recover(p,dir,putClass));}
async function commit(p,next,dir,putClass,marker,prepare,signal){
 if(await exists(path.join(dir,journalName)))throw Error('结果尚未提交完成，请重启软件恢复。');
 const id=randomUUID(),j={stage:'.output-stage-'+id,old:'.output-old-'+id,base:projectBase(p)??structuredClone(p),next,...marker};
 const stage=bounded(dir,j.stage);await mkdir(stage);
 try{await prepare(stage);await guard(stage);signal?.throwIfAborted();}catch(e){await remove(dir,j.stage);throw e;}
 await save(path.join(dir,journalName),j);
 // Roll forward from the journal after interruption; readers are blocked while
 // this short commit runs. Never delete the last successful output on build failure.
 await finish(dir,j,putClass);
 for(const key of Object.keys(p))delete p[key];
 Object.assign(p,next);rememberProject(p,projectBase(next)??next);
}
function clearHistory(p){delete p.history;for(const a of [p.preparation,p.weekly,...p.sessions||[]])if(a)delete a.history;}
export function publishCurrent(p,scope,files,metadata,{dir,putClass,getClass,materialSnapshot,signal}){
 return writeOutput(path.resolve(dir),async()=>{
 signal?.throwIfAborted();
 checkScope(scope);
 // The task supplies the fingerprint of the inputs it actually read.
 const follows=scope==='week'||scope!=='preparation'&&!scope.startsWith('reference:');
 const revision=(follows?materialSnapshot?.revision:undefined)??p.materialRevision,inputs=follows?materialSnapshot?.sources:undefined;
 for(const name of Object.keys(files))outputPath(dir,p,scope,name);if(metadata.evidence)outputPath(dir,p,scope,'evidence.json');
 const next=structuredClone(p),target=artifact(next,scope),generation=randomUUID();
 const value={...metadata,generation,materialRevision:revision,...(inputs?{materialInputs:inputs}:{}),generated:new Date().toISOString()};delete value.evidence;delete value.merge;
 if(metadata.kind==='analysis'){
  value.generation=target.value.generation;value.materialRevision=target.value.materialRevision;if(target.value.materialInputs)value.materialInputs=target.value.materialInputs;else delete value.materialInputs;value.generated=target.value.generated;
  value.analysis={...metadata.analysis,generation,generated:new Date().toISOString(),materialRevision:revision,...(inputs?{materialInputs:inputs}:{}),scriptGeneration:target.value.generation,outputRevision:target.value.outputRevision};
 }
 if(metadata.kind==='script'&&getClass){
  const latest=(await getClass(p.id)).sessions.find(s=>s.id===scope);
  if(latest?.analysis?.generation){
   // The script may have started before the analysis was published.
   delete value.analysis;
   const status={...value.artifactStatus};delete status.deepDive;
   value.artifactStatus={...target.value.artifactStatus,...status};
  }
 }
 if(scope==='preparation')next.preparation=value;else if(scope==='week')next.weekly=value;else if(scope.startsWith('reference:'))next.files.find(f=>f.id===scope.slice(10)).referenceTranslation=value;else Object.assign(target.value,value,metadata.kind==='analysis'?{}:{outputRevision:target.value.revision});
 clearHistory(next);next.outputStorageVersion=1;
 await commit(p,next,dir,putClass,{scoped:true,merge:!!metadata.merge,published:{scope,kind:metadata.kind,generation}},async stage=>{
  for(const [name,text] of Object.entries(files))await writeFile(path.join(stage,name),text,'utf8');
  if(metadata.evidence)await save(path.join(stage,'evidence.json'),metadata.evidence);
 },signal);
 return generation;
 });
}
export function migrateOutputs(p,dir,putClass){
 return writeOutput(path.resolve(dir),async()=>{
 await recover(p,dir,putClass);
 if(p.outputStorageVersion===1)return;
 const next=structuredClone(p);clearHistory(next);next.outputStorageVersion=1;
 await commit(p,next,dir,putClass,{migration:true},async stage=>{
  await guard(path.join(dir,'Output'));
  for(const scope of ['preparation','week',...(p.sessions||[]).map(s=>s.id)]){
   const a=artifact(p,scope);if(!a.value?.generation)continue;if(!/^[-\w]+$/.test(a.value.generation))throw Error('输出标记无效。');
   const names=[...a.names,...(scope==='preparation'?['PPT_Reader.json']:scope==='week'?[]:['Transcript_Reader.json','evidence.json'])];
   for(const name of names){
    const oldName=scope==='week'?'Deep_Dive.md':name;
    const legacy=bounded(dir,path.join('Output','.versions',a.value.generation,oldName)),friendly=outputPath(dir,p,scope,name);
    const source=await exists(legacy)?legacy:await exists(friendly)?friendly:scope==='week'&&await exists(path.join(dir,'Output','Deep_Dive.md'))?path.join(dir,'Output','Deep_Dive.md'):null;
    if(!source){if(a.names.includes(name))throw Error('当前结果缺失，未删除旧文件：'+name);continue;}
    const bytes=await readFile(source),target=path.join(stage,a.folder,name);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,bytes);if(!(await readFile(target)).equals(bytes))throw Error('输出迁移校验失败。');
   }
  }
 });
 });
}
