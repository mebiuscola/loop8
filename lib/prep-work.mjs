// Model work and routes for pre-class questions (docs/tasks/008-prep-questions.md).
// Storage rules live in lib/prep-questions.mjs; this file gathers evidence, calls the model
// and writes results back without ever overwriting the student's answer.
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {parseJson} from './core.mjs';
import {pptPages,pageText} from './pages.mjs';
import {readingIndex,searchReading} from './reading-index.mjs';
import {sourcePath} from './storage.mjs';
import {resolveModel,isAcpProvider} from './model-routing.mjs';
import * as prep from './prep-questions.mjs';

const PASSAGE_CHARS=3500,EVIDENCE_SHARE=0.45,MAX_EVIDENCE=120000;
const terms=text=>[...new Set(String(text).toLowerCase().match(/[a-z0-9]{3,}|[㐀-鿿]/g)||[])];

/** The course description: the saved Blackboard text and any uploaded description text files. */
export async function courseInfo(p,dir){
 const parts=[p.bbText||''];
 for(const f of (p.files||[]).filter(f=>f.role==='bb'&&/\.(md|txt)$/i.test(f.name)).sort((a,b)=>a.id.localeCompare(b.id))){
  try{parts.push(await readFile(sourcePath(dir,f.stored),'utf8'));}catch{}
 }
 return parts.filter(s=>s.trim()).join('\n\n');
}

/** This week's references, numbered R1, R2… for the model, which may only name these. */
export function weekReadings(p){
 return (p.files||[]).filter(f=>f.role==='reading').map((f,i)=>({ref:'R'+(i+1),sourceId:f.id,name:f.name}));
}

/**
 * Passages from this week's parsed courseware slides and references only. Classroom subtitles
 * and generated outputs are never evidence for a pre-class answer. `focus`: reference ids the
 * question's premise names; their passages come first and take most of the budget.
 */
export async function gatherEvidence(p,dir,query,budget,focus=[]){
 const words=terms(query),score=text=>{const lower=text.toLowerCase();return words.reduce((n,t)=>n+lower.split(t).length-1,0);};
 const slides=[],refs=[],focused=[];
 for(const f of (p.files||[]).filter(f=>f.role==='ppt'&&f.parsed)){
  try{for(const page of await pptPages(dir,f)){const text=pageText(page).trim();if(text)slides.push({kind:'courseware',sourceId:f.id,source:f.name,pageIndex:page.pageIndex,text:text.slice(0,PASSAGE_CHARS)});}}catch{}
 }
 if((p.files||[]).some(f=>f.role==='reading'&&f.parsed)){
  try{
   const index=await readingIndex(p,dir),named=new Set(focus);
   const passage=e=>({kind:'reference',sourceId:e.sourceId,source:e.source,pageIndex:e.pageIndex??null,printedPage:e.printedPage??null,text:String(e.text).slice(0,PASSAGE_CHARS)});
   if(named.size){
    const only={...index,sources:index.sources.filter(s=>named.has(s.sourceId)),units:index.units.filter(u=>named.has(u.sourceId))};
    if(only.units.length)for(const e of searchReading(only,[query],{maxUnits:16,perQuery:8}))focused.push(passage(e));
   }
   const rest={...index,sources:index.sources.filter(s=>!named.has(s.sourceId)),units:index.units.filter(u=>!named.has(u.sourceId))};
   if(rest.units.length)for(const e of searchReading(rest,[query],{maxUnits:named.size?8:18}))refs.push(passage(e));
  }catch{}
 }
 const ranked=slides.map((s,i)=>({s,i,n:score(s.text)})).sort((a,b)=>b.n-a.n||a.i-b.i).map(v=>v.s);
 // Alternate the best slide and reference passages so both kinds of source reach the model.
 const order=[...focused];for(let i=0;i<Math.max(ranked.length,refs.length);i++){if(refs[i])order.push(refs[i]);if(ranked[i])order.push(ranked[i]);}
 const out=[];let left=budget;
 for(const item of order){const size=item.text.length+200;if(size>left)continue;left-=size;out.push({cite:'E'+(out.length+1),...item});}
 return out;
}

/** Asks the model for JSON, retrying once with the reason when the reply cannot be used. */
async function ask(complete,settings,system,input,check,options,stats={}){
 const user=JSON.stringify(input);let error;
 for(let attempt=0;attempt<2;attempt++){
  stats.attempts=attempt+1;
  const raw=await complete(settings,system,attempt?user+'\n\nFormatting retry: '+JSON.stringify({error:error.message}):user,{...options,json:true,usageRetry:attempt>0});
  options.signal?.throwIfAborted();
  try{return check(parseJson(String(raw||'')));}catch(e){error=e;}
 }
 throw Error('模型回复格式不对，已重试一次：'+error.message);
}

/**
 * deps: {complete, skill, config, dirFor, getClass, saveSummary(id, summary), jobs:{api, chatgpt}, startAcp(work), interaction(job, model)}
 */
export function prepService(deps){
 const store=prep.prepStore(),running=new Map();   // `${weekId}|${questionId or 'find'}` → {kind, jobId, transport, started}
 const runningFor=id=>{const out={};for(const [key,value] of running){const [week,q]=key.split('|');if(week===id)out[q]=value;}return out;};

 /** Refreshes project.json's `prep` from the latest week and questions; a week that never looked for questions gets none. */
 async function summary(p,dir){
  const latest=await deps.getClass(p.id),state=await store.read(dir);
  if(state.found===null&&!state.questions.length&&!state.groups.length&&!latest.prep)return null;
  const next=prep.prepSummary(state,await courseInfo(latest,dir));
  if(JSON.stringify(next)!==JSON.stringify(latest.prep||null))await deps.saveSummary(p.id,next);
  return next;
 }
 /** Writes Prep/ only while the week still exists (a request may finish after the week was deleted). */
 async function update(p,dir,change){
  const alive=async()=>{const week=await deps.getClass(p.id).catch(()=>null);if(!week||week.weekDeletionPending)throw Error('这一周已删除或正在删除。');};
  await alive();
  const out=await store.update(dir,async state=>{await alive();return change(state);});
  await summary(p,dir);return out;
 }

 /** Starts a model request as a job; one per question (or one find per week) at a time. */
 async function start(p,key,kind,task,work){
  const runKey=p.id+'|'+key;if(running.has(runKey))throw Error(key==='find'?'正在找题，请等这次完成。':'这道题正在等 AI 回复，请等这次完成或先停止。');
  // Registered before any await, so a double click cannot start two requests.
  const entry={kind,transport:null,started:new Date().toISOString(),jobId:null};running.set(runKey,entry);
  let selected;
  try{selected=resolveModel(await deps.config(),task);}catch(e){running.delete(runKey);throw e;}
  const transport=entry.transport=selected.provider==='chatgpt-plan'?'chatgpt':isAcpProvider(selected.provider)?'acp':'api';
  const body=async job=>{
   // How long the request waited for a free model slot before it started (shown with the result).
   const timing={queuedMs:Date.now()-Date.parse(entry.started)};
   try{return await work(selected,{...job,...deps.interaction(job,selected.model),route:task},timing);}
   finally{if(running.get(runKey)===entry)running.delete(runKey);}
  };
  try{
   const job=transport==='acp'?deps.startAcp(body):deps.jobs[transport].start(body);
   entry.jobId=job.id;return {id:job.id,transport};
  }catch(e){running.delete(runKey);throw e;}
 }

 async function find(p,dir){
  const info=await courseInfo(p,dir);
  if(!info.trim())throw Error('还没有课程说明。请先粘贴 Blackboard 上的课程说明。');
  return start(p,'find','find','prepQuestions',async(model,interaction,timing)=>{
   const system=await deps.skill('prep_questions'),refs=weekReadings(p),stats={},asked=Date.now();
   const found=await ask(deps.complete,model,system,{courseInfo:info,readings:refs.map(({ref,name})=>({ref,name}))},raw=>prep.combineParts(prep.checkFoundGroups(raw,info,refs)),interaction,stats);
   timing.modelMs=Date.now()-asked;timing.attempts=stats.attempts;
   // Merge against the description as it is now; if it changed meanwhile, only the quotes are checked again.
   const latest=await deps.getClass(p.id),now=await courseInfo(latest,dir),source=prep.normalizeText(now);
   const recheck=item=>({...item,found:prep.inSource(source,item.quote)});
   const {result}=await update(latest,dir,state=>prep.mergeFound(state,{groups:found.groups.map(g=>({...recheck(g),questions:g.questions.map(recheck)})),questions:found.questions.map(recheck)},now));
   // Each block is one part (a premise's questions, or neighbouring questions without one).
   const blocks=[...found.groups.flatMap(g=>g.questions),...found.questions];
   const total=blocks.reduce((n,q)=>n+(q.parts||1),0);
   const sec=ms=>Math.round(ms/1000);
   // Plain words (C14): no "0 个题组", no "新加 0 道", and the time only when the wait was long.
   const wait=sec(timing.queuedMs+timing.modelMs);
   const took=wait>=20?`用时 ${wait} 秒`+(timing.queuedMs>=2000?`（排队 ${sec(timing.queuedMs)} 秒）`:''):'';
   const parts=[`找到 ${total} 道题`+(blocks.length<total?`，合成 ${blocks.length} 部分`:'')];
   if(total)parts.push(result.added?`新加 ${result.added} 部分`:'都已在清单里');
   if(timing.attempts>1)parts.push('第一次回复格式不对，已重试');
   if(took)parts.push(took);
   return {message:parts.join(' · '),...result,timing};
  });
 }

 /** The premise a question sits under, the readings it names and the other questions of its group. */
 function context(p,state,q){
  const g=q.groupId?state.groups.find(g=>g.id===q.groupId):null;if(!g)return {premise:null,siblings:[],focus:[]};
  const names=new Map((p.files||[]).map(f=>[f.id,f.name]));
  return {
   premise:{text:g.premise,notes:g.notes||[],readings:g.readings.filter(r=>r.sourceId&&names.has(r.sourceId)).map(r=>names.get(r.sourceId)),notUploaded:g.readings.filter(r=>!(r.sourceId&&names.has(r.sourceId))).map(r=>r.text)},
   siblings:state.questions.filter(x=>x.groupId===g.id&&x.id!==q.id).map(x=>({number:x.number||'',text:x.text})),
   focus:g.readings.map(r=>r.sourceId).filter(id=>id&&names.has(id))
  };
 }
 function answerInput(q){return q.answer.paragraphs.map(p=>({id:p.id,english:p.english,chinese:p.chinese,source:p.source,chineseStale:!!p.chineseStale}));}

 async function draft(p,dir,questionId){
  const state=await store.read(dir),q=prep.question(state,questionId),ctx=context(p,state,q);
  return start(p,questionId,'draft','prepAnswer',async(model,interaction)=>{
   const info=await courseInfo(p,dir),budget=Math.min(MAX_EVIDENCE,Math.floor((model.contextChars||60000)*EVIDENCE_SHARE));
   const passages=await gatherEvidence(p,dir,(ctx.premise?ctx.premise.text+'\n':'')+q.text,budget,ctx.focus);
   const system=await deps.skill('prep_answer');
   const result=await ask(deps.complete,model,system,{question:q.text,number:q.number||'',notes:q.notes||[],premise:ctx.premise,siblings:ctx.siblings,courseInfo:info.slice(0,8000),passages:passages.map(({cite,kind,source,pageIndex,printedPage,text})=>({cite,kind,source,page:pageIndex===null?null:pageIndex+1,printedPage,text})),coverage:{passages:passages.length,note:'retrieved subset of this week\'s courseware and references; no classroom recording'}},raw=>({paragraphs:prep.modelParagraphs(raw.paragraphs),evidence:prep.citedEvidence(raw.evidence,passages),uncertainty:typeof raw.uncertainty==='string'?raw.uncertainty.slice(0,4000):''}),interaction);
   const {result:outcome}=await update(p,dir,state=>{
    const target=state.questions.find(x=>x.id===questionId);if(!target)return 'gone';
    // Only an answer that is still empty takes the draft directly; otherwise it waits as a suggestion.
    if(!target.answer.paragraphs.length){prep.applyDraft(target,result);prep.addChat(target,{role:'ai',text:'已生成初稿。'+(result.uncertainty&&result.uncertainty!=='暂无'?'\n不确定之处：'+result.uncertainty:''),kind:'draft'});return 'applied';}
    const n=prep.setSuggestion(target,{...result,mode:'draft',instruction:'重新起草'});
    prep.addChat(target,{role:'ai',text:n?'你已经有答案，新的初稿放在建议里，逐处决定是否采用。':'新的初稿和现在的答案相同。',kind:'draft'});
    return n?'suggested':'same';
   });
   return {message:{applied:'已生成初稿',suggested:'初稿已作为建议',same:'初稿与现有答案相同',gone:'题目已删除'}[outcome],outcome};
  });
 }

 const PRESET={concise:'更简洁',chinese:'重写中文对照','on-topic':'检查是否切题',hints:'只给提示'};
 async function discuss(p,dir,questionId,mode,message){
  if(!prep.DISCUSS_MODES.includes(mode))throw Error('未知讨论方式。');
  if(mode==='revise'&&(typeof message!=='string'||!message.trim()))throw Error('请写下想怎么改。');
  if(typeof message==='string'&&message.length>4000)throw Error('意见最多 4000 个字符。');
  const state=await store.read(dir),q=prep.question(state,questionId);
  if(!q.answer.paragraphs.length)throw Error('还没有答案。请先起草或自己写。');
  if(mode==='chinese'&&!q.answer.paragraphs.some(p=>p.chineseStale))throw Error('没有需要重写的中文对照。');
  const instruction=(message||'').trim()||PRESET[mode];
  return start(p,questionId,'discuss','prepAnswer',async(model,interaction)=>{
   const {state:saved}=await update(p,dir,s=>prep.addChat(prep.question(s,questionId),{role:'user',text:instruction,mode}));
   const latest=prep.question(saved,questionId),ctx=context(p,saved,latest);
   const budget=Math.min(MAX_EVIDENCE,Math.floor((model.contextChars||60000)*EVIDENCE_SHARE*0.7));
   const passages=mode==='chinese'?[]:await gatherEvidence(p,dir,(ctx.premise?ctx.premise.text+'\n':'')+latest.text+'\n'+instruction,budget,ctx.focus);
   const comment=mode==='on-topic'||mode==='hints';
   const input={mode,question:latest.text,notes:latest.notes||[],premise:ctx.premise,siblings:ctx.siblings,instruction,answer:answerInput(latest),staleChinese:latest.answer.paragraphs.filter(p=>p.chineseStale).map(p=>p.id),history:latest.chat.slice(-9,-1).map(m=>({role:m.role,text:m.text.slice(0,2000)})),passages:passages.map(({cite,kind,source,pageIndex,printedPage,text})=>({cite,kind,source,page:pageIndex===null?null:pageIndex+1,printedPage,text}))};
   const result=await ask(deps.complete,model,await deps.skill('prep_revise'),input,raw=>{
    if(comment){if(typeof raw.comment!=='string'||!raw.comment.trim())throw Error('模型没有给出意见。');return {comment:raw.comment.trim().slice(0,8000)};}
    return {paragraphs:prep.modelParagraphs(raw.paragraphs),note:typeof raw.note==='string'?raw.note.slice(0,2000):''};
   },interaction);
   const {result:outcome}=await update(p,dir,s=>{
    const target=s.questions.find(x=>x.id===questionId);if(!target)return 'gone';
    if(comment){prep.addChat(target,{role:'ai',text:result.comment,mode});return 'comment';}
    const n=prep.setSuggestion(target,{paragraphs:result.paragraphs,mode,instruction,note:result.note,evidence:prep.citedEvidence([],passages)});
    prep.addChat(target,{role:'ai',text:n?(result.note||'修改建议已放在答案里，逐处决定是否采用。'):'AI 认为不需要改动。',mode,changes:n});
    return n?'suggested':'same';
   });
   return {message:{comment:'已回复',suggested:'修改建议已生成',same:'没有修改',gone:'题目已删除'}[outcome],outcome};
  });
 }

 return {
  store,running:runningFor,summary,
  async view(p,dir){await summary(p,dir);const info=await courseInfo(p,dir);return {...prep.prepView(await store.read(dir),info,runningFor(p.id)),courseInfo:info,readings:weekReadings(p).map(({sourceId,name})=>({sourceId,name}))};},
  find,draft,discuss,
  update,
  /** Stops this week's requests (before the week is deleted). */
  cancelWeek(id){for(const [key,entry] of running)if(key.startsWith(id+'|')&&entry.jobId)try{(entry.transport==='acp'?deps.acpJobs:deps.jobs[entry.transport]).cancel(entry.jobId);}catch{}}
 };
}

export const prepRoutes=['prep','prep-find','prep-draft','prep-discuss','prep-change','prep-answer','prep-question','prep-group','prep-order','prep-group-delete-plan','prep-final','prep-restore','prep-delete-plan','prep-delete','prep-export'];

/** Handles one of prepRoutes for week `p`; returns true when it answered. */
export async function handlePrep(service,{action,method,p,dir,url,payload,respond,res}){
 if(action==='prep'&&method==='GET')return respond(res,200,await service.view(p,dir)),true;
 if(action==='prep-export'&&method==='GET'){
  const text=prep.prepMarkdown(p.name,await service.store.read(dir),Object.fromEntries((p.files||[]).map(f=>[f.id,f.name])),await courseInfo(p,dir)),name=encodeURIComponent((p.name||'week')+' 课前问题.md').replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
  res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':"attachment; filename*=UTF-8''"+name,'Cache-Control':'no-store'});res.end(text);return true;
 }
 if(action==='prep-group-delete-plan'&&method==='GET')return respond(res,200,prep.groupDeletePlan(await service.store.read(dir),url.searchParams.get('group'))),true;
 if(action==='prep-delete-plan'&&method==='GET')return respond(res,200,prep.deletePlan(await service.store.read(dir),url.searchParams.get('question'))),true;
 if(method!=='POST')return false;
 const b=await payload();
 const edit=async change=>{const {result}=await service.update(p,dir,state=>change(state));return respond(res,200,{ok:true,result:result??null}),true;};
 const one=(state,id)=>{const q=prep.question(state,id);if(service.running(p.id)[id]&&!['prep-change','prep-answer','prep-final','prep-restore'].includes(action))throw Error('这道题正在等 AI 回复，请稍后再改。');return q;};
 switch(action){
  case 'prep-find':return respond(res,202,await service.find(p,dir)),true;
  case 'prep-draft':return respond(res,202,await service.draft(p,dir,b.questionId)),true;
  case 'prep-discuss':return respond(res,202,await service.discuss(p,dir,b.questionId,b.mode||'revise',b.message)),true;
  case 'prep-change':return edit(state=>{prep.decideChange(prep.question(state,b.questionId),b.changeId,b.action,{english:b.english,chinese:b.chinese});});
  case 'prep-answer':return edit(state=>prep.saveAnswer(prep.question(state,b.questionId),b.rev,b.paragraphs));
  case 'prep-final':return edit(state=>prep.setFinal(prep.question(state,b.questionId),b.final===true));
  case 'prep-restore':return edit(state=>prep.restoreVersion(prep.question(state,b.questionId),b.rev));
  case 'prep-question':return edit(state=>{if(b.action!=='add')one(state,b.questionId);if(b.action==='merge')one(state,b.otherId);const r=prep.editQuestions(state,b);return Array.isArray(r)?r.map(q=>q.id):r.id;});
  case 'prep-group':
   if(b.action==='delete'&&b.confirm!==true)throw Error('请先确认删除题组（题目会移到"其他问题"）。');
   return edit(state=>prep.editGroups(state,b).id);
  case 'prep-order':return edit(state=>{prep.orderSections(state,b.sections);return null;});
  case 'prep-delete':
   if(b.confirm!==true)throw Error('请先查看影响，再确认删除。');
   return edit(state=>{one(state,b.questionId);prep.deleteQuestion(state,b.questionId);});
 }
 return false;
}
