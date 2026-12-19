// Where a Reading citation sits in the bilingual reading page (card 025).
// A citation records the reading, its fingerprints, the block and the character span it quotes
// (lib/reading-references.mjs); the reading page shows paragraphs joined from reading-index units
// whose keys are "<source>:<block>:<span start>" (lib/reading-index.mjs, lib/reading-paragraphs.mjs).
// The paragraph is found in the same referenceProgress result the reading page shows, so its key
// is the one the page renders. Never calls a model; returns no file paths.
import {resolveReferenceRecord} from './reading-references.mjs';
import {resolveReadingReference} from './reading-index.mjs';
import {referenceProgress} from './reference-study.mjs';
import {plainInlineMath} from './inline-math.mjs';

const squash=s=>String(s||'').replace(/\s+/g,' ').trim();
const unitKeys=u=>Array.isArray(u.parts)?u.parts:[u.unitKey];

/** Index of the reading-page paragraph holding the cited span, or -1. */
export function citedParagraph(units,paragraphs,unitKey,excerpt){
 const hits=[];
 units.forEach((u,i)=>{if(unitKeys(u).includes(unitKey))hits.push(i);});
 if(hits.length<=1)return hits[0]??-1;
 // A long paragraph divided at sentence ends shares its units with its other pieces.
 const quote=squash(excerpt),head=quote.slice(0,80);
 return hits.find(i=>squash(paragraphs[i].english).includes(quote))??hits.find(i=>head&&squash(paragraphs[i].english).includes(head))??hits[0];
}

export async function locateReadingReference(project,dir,encoded){
 const empty={message:'',sourceId:null,source:null,role:null,pageIndex:null,printedPage:null,excerpt:null,evidenceKind:null,paragraph:null};
 let ref;
 try{ref=await resolveReferenceRecord(dir,encoded);}
 catch{return {...empty,status:'invalid',message:'这条引用的本地记录不存在，请重新生成 Deep Dive。'};}
 const file=project.files.find(f=>f.id===ref.s);
 if(!file)return {...empty,status:'removed',message:'这份参考文献已从本周移除。'};
 const named={...empty,sourceId:file.id,source:file.name,role:file.role};
 if(!['reading','ppt'].includes(file.role))return {...named,status:'removed',message:'这份材料已不作为参考文献，阅读页里不再显示。'};
 let data;
 try{data=await resolveReadingReference(project,dir,encoded);}
 catch{return {...named,status:'stale',message:'这份文献在 Deep Dive 生成后重新解析过，这条引用无法精确定位；更新 Deep Dive 后引用会重新对上。'};}
 const found={...named,pageIndex:data.pageIndex,printedPage:data.printedPage,excerpt:plainInlineMath(data.excerpt),evidenceKind:data.evidenceKind};
 if(file.role==='ppt')return {...found,status:'courseware',message:'这份材料已改为课件，已打开课件的这一页。'};
 if(data.evidenceKind!=='original')return {...found,status:'visual',message:'这条引用是 AI 对图片的描述，不是作者原文，不在双语正文里；已打开原文的这一页。'};
 let progress;
 // The same paragraphs and translations the reading page shows (server.mjs reference-reader).
 const task=project.tasks?.['reference:'+file.id];
 try{progress=await referenceProgress(project,file,dir,{includeCheckpoint:task?.status!=='cancelled'&&task?.status!=='paused'});}
 catch{return {...found,status:'page',message:'双语阅读暂时读不到这份文献的段落，已打开原文的这一页。'};}
 const i=citedParagraph(progress.units,progress.paragraphs,`${ref.s}:${ref.b}:${ref.a}`,found.excerpt);
 if(i<0)return {...found,status:'page',message:'双语正文里没有这段（可能被归为页眉、页脚或注释），已打开原文的这一页。'};
 const para=progress.paragraphs[i];
 return {...found,status:'found',pageIndex:para.pageIndex??found.pageIndex,paragraph:{key:para.key,english:para.english,chinese:para.chinese,status:para.status,...(para.earlierChinese?{earlierChinese:para.earlierChinese}:{})}};
}
