export const ACTIVE_STATUSES=new Set(['queued','running','paused']);

export function materialResources(project){
 return (project.files||[]).filter(file=>['ppt','reading'].includes(file.role)||file.role==='bb'&&/\.pdf$/i.test(file.name));
}

export function taskResources(project,key,request={}){
 const [mode,id]=key.split(/:(.*)/s),reads=[],writes=[];
 const materials=materialResources(project);
 if(['script','analysis','week','preparation'].includes(mode)){
  reads.push('bb');
  for(const file of materials)(mode==='preparation'&&!file.parsed?writes:reads).push('material:'+file.id);
 }
 if(mode==='script'||mode==='analysis')reads.push('session:'+id);
 if(mode==='analysis')reads.push('output:script:'+id);
 if(mode==='week'){
  const sessions=request.sessionIds??(project.sessions||[]).filter(session=>session.generation).map(session=>session.id);
  reads.push(...sessions.map(session=>'output:script:'+session));
 }
 if(mode==='reference')reads.push('material:'+id);
 // Recognition writes this class's subtitles and reads its recording (docs/tasks/018-transcription-parakeet.md).
 if(mode==='transcribe')writes.push('session:'+id);
 if(['script','analysis','week','preparation','reference'].includes(mode))writes.push('output:'+key);
 if(mode==='reading'||mode==='ai'){
  const source=id||request.sourceId||project.job?.sourceId;
  if(source)writes.push('material:'+source);
 }
 return {reads:reads.sort(),writes:writes.sort()};
}

export function conflicts(a,b){
 return a.writes.some(resource=>b.writes.includes(resource)||b.reads.includes(resource))||
  b.writes.some(resource=>a.reads.includes(resource));
}

export function blockingTasks(project,changed){
 return Object.entries(project.tasks||{}).filter(([key,task])=>{
  if(!ACTIVE_STATUSES.has(task.status))return false;
  const {reads,writes}=task.resources??taskResources(project,key,task.request||{});
  return changed.some(resource=>reads.includes(resource)||writes.includes(resource));
 }).map(([key])=>key).sort();
}
