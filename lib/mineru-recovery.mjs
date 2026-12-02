import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {archiveDocument,contentHash} from './materials.mjs';
import {fillArchivedPdf,saveReadingBase} from './reading-parse.mjs';
import {sourcePath} from './storage.mjs';
import {forgetMaterialCache} from './pipeline.mjs';
import {processMaterial} from './material-processing.mjs';

// Local-only recovery: use the ZIP already bound to this material directory.
// Never replace an existing accepted import/AI result, and never call a provider.
// Call at startup or while the project has no running jobs.
export async function recoverMineruArchives(p,dir,putClass){
 const recovered=[],failed=[];
 for(const f of p.files){
  if(f.parsed||!(['reading'].includes(f.role)||f.role==='bb'&&/\.pdf$/i.test(f.name)))continue;
  if(f.aiParse?.status==='running')continue;
  try{
   await processMaterial(dir,f.id,'恢复 MinerU 解析',async()=>{
   let bytes;try{bytes=await readFile(path.join(dir,'Parsed',f.id,'mineru_result.zip'));}catch(e){if(e.code==='ENOENT')return;throw e;}
   const input=sourcePath(dir,f.stored),sourceHash=contentHash(await readFile(input));
   if(f.sha256&&sourceHash!==f.sha256)throw Error('原件已变化，不能直接复用旧 MinerU 结果包。');
   const base=await fillArchivedPdf(archiveDocument(bytes,{id:f.id,name:f.name,role:f.role}),input);
   const doc=await saveReadingBase(path.join(dir,'Parsed',f.id),base,sourceHash);
   await forgetMaterialCache(dir,f.id);
   f.parsed=f.id+'/blocks.json';f.parseSource='mineru';f.parseStatus='ready';f.blocks=doc.blocks.length;f.progress='已收录现有 MinerU 结果包';
   delete f.error;delete f.aiParse;delete f.externalAnalysis;delete f.importSummary;recovered.push(f.id);
   });
  }catch(e){failed.push({sourceId:f.id,message:e.message});}
 }
 if(recovered.length){
  p.revision++;p.materialRevision++;
  // Only old weeks without a task to account for the error need a week-level repair.
  const legacyState=Object.values(p.tasks||{}).every(task=>task.status==='queued');
  if(legacyState&&!p.deletionPending&&p.status!=='running'&&/份材料等待解析/.test(p.error||'')&&p.files.filter(f=>['reading','ppt'].includes(f.role)||f.role==='bb'&&/\.pdf$/i.test(f.name)).every(f=>f.parsed)){
   p.status='idle';p.stage='材料解析已恢复，可继续生成';delete p.error;delete p.failedStage;delete p.parallel;delete p.parallelTasks;
  }
  await putClass(p);
 }
 return {recovered,failed};
}
