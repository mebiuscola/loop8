// Recognised subtitle versions of a class (card 024). Each recording keeps at most one recognised
// version per model: a new recognition replaces the older one. A version the class uses (`srtId`) or
// its current script was made from is kept until neither holds, so an existing script still opens.
// Uploaded subtitles are originals (AGENTS.md rule 1) and are never replaced or deleted here.
export const isRecognised=f=>f?.role==='srt'&&f.origin?.kind==='asr';
const used=(session,scriptSrtId)=>new Set([session.srtId,scriptSrtId].filter(Boolean));

/** Marks older versions of the same session, recording and model as replaced by `file`; returns them. */
export function markReplaced(files,session,file){
 const out=files.filter(f=>f.id!==file.id&&isRecognised(f)&&f.sessionId===session.id&&f.origin.audioId===file.origin.audioId&&f.origin.model===file.origin.model);
 for(const f of out)f.origin.replacedBy=file.id;
 return out;
}

// 新版被删后，保留下来的旧版仍可使用。读取旧周时也修复以前留下的标记。
export function clearMissingReplacements(files){
 const marked=files.filter(f=>isRecognised(f)&&f.origin.replacedBy);
 if(!marked.length)return;
 const ids=new Set(files.map(f=>f.id));
 for(const f of marked)if(!ids.has(f.origin.replacedBy))delete f.origin.replacedBy;
}

/** Replaced versions that nothing uses any more, to delete. */
export function prunable(files,session,scriptSrtId){
 const keep=used(session,scriptSrtId);
 return files.filter(f=>isRecognised(f)&&f.sessionId===session.id&&f.origin.replacedBy&&!keep.has(f.id));
}

/** What deleting one subtitle version would do. Only recognised versions nothing uses can go. */
export function deletePlan(files,session,file,scriptSrtId){
 const inUse=session.srtId===file.id,scriptBasis=scriptSrtId===file.id,recognised=isRecognised(file);
 const reason=!recognised?'上传的字幕是原件，只能在删除这节课时一起删除。':inUse?'这节课正在用这份字幕，先改用别的再删。':scriptBasis?'现在的讲稿是按这份字幕生成的，重新生成讲稿后才能删。':'';
 return {fileId:file.id,name:file.name,model:file.origin?.modelName||null,recognised,inUse,scriptBasis,deletable:!reason,reason};
}
