import {translateReference,referenceProgress,referenceMarkdown} from './lib/reference-study.mjs';
import {clearReferenceRequest,finishReferenceTask,previousReferenceRun,referenceFailure} from './lib/reference-task.mjs';
import {readReferenceTerms} from './lib/reference-terms.mjs';
import {readingIndex,searchReading} from './lib/reading-index.mjs';
import {registerReadingReferences} from './lib/reading-references.mjs';
import {renderReadingCitations} from './lib/deep-dive.mjs';
import {resultIdentity,resultSettings,resolveModel,mergeModelProfiles,validateModelRouting,publicProfiles,taskForStage,migrateModelSettings,acpPathsForSettings,setAcpPaths,shareConnection,connectionOf} from './lib/model-routing.mjs';
import {acpInteraction} from './lib/acp-interaction.mjs';
import {acpRuntime,createAcpPool,acpTimings,describeAcpTiming,isAcpProvider} from './lib/acp-client.mjs';
import {interactiveJobs} from './lib/acp-jobs.mjs';
import {inspectRecognition,learningFreshness} from './lib/ppt-quality.mjs';
import {PPT_CONTENT_SCHEMA,draftToPage,normalizePptDraft} from './lib/ppt-response.mjs';
import {weeklyTerminology,withTerminology} from './lib/terminology.mjs';
import {recoverMaterialCommits,materialCommitPending} from './lib/material-commit.mjs';
import {assertMaterialAvailable,claimMaterial,processMaterial} from './lib/material-processing.mjs';
import {budgetObject} from './lib/context-budget.mjs';
import {readerPage,LEARNING_SCHEMA} from './lib/ppt-learning.mjs';
import {compactCoursewareCitations,compactCoursewareGuide} from './lib/courseware-citations.mjs';
import {pageCacheService,sameImages} from './lib/page-cache.mjs';
import {recoverMineruArchives} from './lib/mineru-recovery.mjs';
import {aiMaterialService,materialSettings} from './lib/ai-material.mjs';
import {localFontService,presentationFonts} from './lib/fonts.mjs';
import {migrateOutputs,outputPath} from './lib/outputs.mjs';
import {mergeProject,projectBase,rememberProject} from './lib/project-merge.mjs';
import {weekSummary,weekJournal,pendingWeeks,pendingProject,deleteWeek,renameWeek} from './lib/week-actions.mjs';
import {readNotes,notesOrNone,createNote,editNote,deleteNote,notesForAsk,notesForDeepDive,notesInput,notesKey,notesMarkdown,sortNotes,USER_NOTES_RULE} from './lib/notes.mjs';
import {deletionPlan,deleteSession,renameSession,titledOutput} from './lib/session-actions.mjs';
import {materialDeleteJournal,materialDeletionPlan,deleteMaterial} from './lib/material-delete.mjs';
import {legacyReading} from './lib/reader.mjs';
import {receiveAudio,serveAudio,serveLocalFile,streamHash} from './lib/audio.mjs';
import {resolveReadingReference} from './lib/reading-index.mjs';
import {locateReadingReference} from './lib/reading-locate.mjs';
import {searchAll} from './lib/search.mjs';
import {migrateReadingCitations} from './lib/reading-references.mjs';
import {loadTranscript,digest} from './lib/transcript.mjs';
import {transcriptMentions} from './lib/reading-mentions.mjs';
import {asrService} from './lib/asr/service.mjs';
import {asrRoot} from './lib/asr/install.mjs';
import {exportSubtitles} from './lib/asr/export.mjs';
import {isRecognised,markReplaced,clearMissingReplacements,prunable,deletePlan} from './lib/asr/versions.mjs';
import http from 'node:http';
import {readFile,writeFile,mkdir,readdir,rm,copyFile,access,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {json,save,atomic,safeName,chunks,parseSrt,cueBatches,parseJson,validateSegments} from './lib/core.mjs';
import {createUsage} from './lib/model-usage.mjs';
import {complete,setUsage,setChatGPTPlan,setProviderRequests} from './lib/adapters.mjs';
import {createChatGPTPlan} from './lib/chatgpt-plan.mjs';
import {materialRouteConfigured} from './lib/page-rounds.mjs';
import {testConnection,diagnosticError,MODEL_TEST_SECONDS} from './lib/diagnostics.mjs';
import {pipeline,forgetMaterialCache,readPipelineCache,staleResults} from './lib/pipeline.mjs';
import {mapPool,semaphore,serialByKey,serialWriter} from './lib/concurrency.mjs';
import {parseReadingPdf,parseSourceOf,repairReadingPdf,pdfRepairSource,saveReadingBase,fillArchivedPdf} from './lib/reading-parse.mjs';
import {contentListDocument,manualDocument,materialParts,contentHash} from './lib/materials.mjs';
import {externalPptDocument,PPT_SCHEMA} from './lib/ppt-import.mjs';
import {pptxSlideCount} from './lib/ppt-count.mjs';
import {migrateWeek,addSession,artifact,stale,validFocus} from './lib/week.mjs';
import {buildContext,classroom,clearContextCache,sessionDeepDive,preparation,publish,weekly} from './lib/study.mjs';
import {analysisState,taskKey} from './lib/workflow.mjs';
import {pauseInterruptedTasks,pauseTask,syncWeekState,taskJob} from './lib/task-state.mjs';
import {ACTIVE_STATUSES,blockingTasks,materialResources,taskResources} from './lib/task-resources.mjs';
import {PROVIDER_LIMIT,PROVIDER_MAX,normalizeConcurrency,providerLimiter} from './lib/provider-limits.mjs';
import {queuedTasks,taskBlocker,taskController,weekLocks} from './lib/scheduler.mjs';
import {refreshMaterialInputs} from './lib/material-inputs.mjs';
import {pptPages,pageText,pageImages} from './lib/pages.mjs';
import {bodyParagraphs} from './lib/reader.mjs';
import {storeSource,originalName,sourcePath,migrateSourceNames} from './lib/storage.mjs';
import {UNSAFE_PORTS} from './lib/ports.mjs';
import {setAcpTraceDir,listTraces,tracePath,clearTraces} from './lib/acp-trace.mjs';
import {migrateDoubtCounts,pageHints,deckNotes,doubtSummary,exactPages,readHintChecks,setHintCheck,checkpointFile,doubtRules} from './lib/doubts.mjs';
import {previewService,pdfInfo} from './lib/preview.mjs';
import {classifyRequest,normalizeRemote,remoteRefusal,validateRemote} from './lib/remote-access.mjs';
import {listCourses,createCourse,renameCourse,courseDeletePlan,deleteCourse,checkPlacement} from './lib/courses.mjs';
import {prepService,handlePrep,prepRoutes} from './lib/prep-work.mjs';
import {conceptIndex,listView,entryView,entryWithStats,weekView,courseView,createEntry,updateEntry,deletePlan as conceptDeletePlan,deleteEntry,mergeEntries,splitEntry,setHidden,fileHit,deleteHit,addRelation,deleteRelation,seedFromGlossaries} from './lib/concepts.mjs';

const ROOT=path.dirname(fileURLToPath(import.meta.url)),DATA=process.env.CLASSROOM_DATA||path.join(ROOT,'data');
const TEST_COPY=process.env.CLASSROOM_TEST_COPY==='1';
setAcpTraceDir(path.join(DATA,'diagnostics','acp'));   // full Antigravity logs, only when the setting is on
await mkdir(path.join(DATA,'classes'),{recursive:true});
if(!process.env.NODE_TEST_CONTEXT&&!TEST_COPY){
 try{for(const line of (await readFile(path.join(ROOT,'.env'),'utf8')).split(/\r?\n/)){const m=line.match(/^([A-Z_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2].trim().replace(/^['"]|['"]$/g,'');}}catch(e){if(e.code!=='ENOENT')throw e;}
}
const defaults={modelProfiles:[],modelRoutes:{},baseUrl:process.env.LLM_BASE_URL||'https://api.openai.com/v1',apiKey:process.env.LLM_API_KEY||'',model:process.env.LLM_MODEL||'',outputTokenField:'max_completion_tokens',maxOutputTokens:12000,contextChars:180000,chunkChars:6500,mineruMode:'cloud',mineruToken:process.env.MINERU_API_TOKEN||'',mineruModel:'vlm',mineruLanguage:'en',mineruExecutable:'',mineruArgs:['-p','{input}','-o','{output}'],mineruUrl:'',mineruKey:''};
Object.assign(defaults,{modelRoutingVersion:1,defaultProfileId:'',fallbackProfileId:''});
defaults.previewEngine='auto';defaults.libreOfficePath='';defaults.visionEnabled=true;defaults.uploadConcurrency=4;defaults.contextConcurrency=3;defaults.structuredOutput=process.env.LLM_JSON_MODE!=='false';defaults.acpTrace=false;defaults.modelThinking={};
Object.assign(defaults,{parseBaseUrl:'',parseModel:'',parseApiKey:'',parseConcurrency:2,compactPptImages:false,browserPath:'',fallbackEnabled:false,fallbackBaseUrl:'',fallbackModel:'',fallbackApiKey:''});
Object.assign(defaults,{acpConcurrency:PROVIDER_LIMIT,chatgptConcurrency:PROVIDER_LIMIT});
const config=async()=>({...defaults,...await json(path.join(DATA,'settings.json'),{})});
// Phone/tablet access (lib/remote-access.mjs): read once at start, changed only through /api/remote-access.
let remoteAccess=normalizeRemote((await config()).remoteAccess),lastRejected=null;
const classDir=id=>{if(!/^Week_[\w\-\u0080-\uffff]+$/.test(id)||id.includes('..'))throw Error('无效项目 ID。');return path.join(DATA,'classes',id);};
const projectWrites=new Map();
function readProject(id,dir=classDir(id)){
 const read=()=>json(path.join(dir,'project.json'),null);
 // Keep reads out of the file replacement window on Windows.
 return projectWrites.get(id)?.(read)??read();
}
const getClass=async id=>{const dir=classDir(id),pending=await weekJournal(DATA,id);if(pending)return rememberProject(pendingProject(pending));const p=await readProject(id,dir);if(!p)throw Error('课程不存在。');return rememberProject(migrateWeek(p));};
function adoptProject(p,loaded){
 for(const key of Object.keys(p))delete p[key];
 Object.assign(p,loaded);
 rememberProject(p);
}
// Server push (GET /api/events, docs/API.md): every open page keeps one event stream and is told
// when a course changed, so it reloads only that course instead of polling. Every course write goes
// through writeProject; requests that may add, rename or remove courses also announce the list.
const listeners=new Set();
function broadcast(event){
 const line='data: '+JSON.stringify(event)+'\n\n';
 for(const res of listeners){try{res.write(line);}catch{listeners.delete(res);}}
}
setInterval(()=>{for(const res of listeners){try{res.write(': keep-alive\n\n');}catch{listeners.delete(res);}}},25000).unref();
// Which run of a task was acknowledged ("知道了"); the frontend compares with the same rule.
const taskRun=t=>String(t?.finished||t?.paused||t?.started||'')+'|'+(t?.error||'');
function writeProject(id,change){
 if(!projectWrites.has(id))projectWrites.set(id,serialWriter());
 const file=path.join(classDir(id),'project.json');
 return projectWrites.get(id)(async()=>{const value=syncWeekState(change(await json(file,null))),saved=await save(file,value);broadcast({type:'course',id,revision:value?.revision??null});return saved;});
}
async function putClass(p,{replaceChat=false,base,alreadyApplied}={}){
 const snapshot=JSON.parse(JSON.stringify(p));
 let merged;
 await writeProject(p.id,latest=>{
  // Look up the base inside the queue in case this writer has another pending save.
  const baseline=base===undefined?projectBase(p):base;
  if(!latest)return merged=snapshot;
  if(baseline===undefined){
   if(process.env.NODE_TEST_CONTEXT)throw Error('课程写入缺少基准快照。');
   console.warn('课程写入缺少基准快照，使用完整副本保存。');
  }
  // A null base is reserved for recovery of a legacy output journal.
  if(!baseline)return merged={...snapshot,chat:replaceChat?snapshot.chat:latest.chat??snapshot.chat};
  migrateWeek(latest);
  return merged=alreadyApplied?.(latest)?latest:mergeProject(baseline,snapshot,latest,{replaceChat});
 });
 // Track what this writer submitted. Independent changes on disk are not part of its next edit.
 rememberProject(p,snapshot);
 return merged;
}
const skill=async name=>await readFile(path.join(ROOT,'skills',name+'.md'),'utf8');
const asking=new Map(),requestLocks=weekLocks(),mineruJobs=new Map(),runningTasks=new Map();
const withPublication=serialByKey();
const providerRequests=providerLimiter(),acpPool=createAcpPool(PROVIDER_LIMIT);
function configureProviderRequests(settings){
 acpPool.configure(normalizeConcurrency(settings.acpConcurrency));
 providerRequests.configure('antigravity-acp',settings.acpConcurrency);
 providerRequests.configure('claude-acp',settings.acpConcurrency);
 providerRequests.configure('chatgpt-plan',settings.chatgptConcurrency);
}
configureProviderRequests(await config());
setProviderRequests(providerRequests);
async function saveSettings(settings){
 validateSettings(settings);await save(path.join(DATA,'settings.json'),settings);configureProviderRequests(settings);
}
const acpJobs=interactiveJobs({autoApprove:true,abandonMs:0});
const chatgptPlan=createChatGPTPlan({data:DATA});
setChatGPTPlan(chatgptPlan);
const usage=createUsage(path.join(DATA,'model-usage'));
setUsage(usage);
const previewJobs=interactiveJobs({label:'API',starting:'准备单页试解析'});
const chatgptJobs=interactiveJobs({label:'ChatGPT',starting:'准备 ChatGPT 请求'});
const chatgptBatchJobs=interactiveJobs({label:'ChatGPT',starting:'准备 ChatGPT 生成任务',abandonMs:0});
const referenceJobs=interactiveJobs({label:'文献翻译',starting:'准备参考文献翻译',abandonMs:0});
const referenceTransport={acp:acpJobs,chatgpt:chatgptBatchJobs,api:referenceJobs};
// Pre-class question requests keep running when the page is closed (abandonMs 0), like generation.
const asr=asrService(asrRoot(ROOT));
const prepJobs=interactiveJobs({label:'课前问题',starting:'准备课前问题请求',abandonMs:0});
const usesChatGPT=profiles=>profiles.some(profile=>profile.provider==='chatgpt-plan');
async function checkModelConnections(profiles){
 for(const profile of profiles){
  if(!materialRouteConfigured(profile))throw Error('请先在设置中为所需功能保存有效的模型连接。');
 }
 if(usesChatGPT(profiles)&&!(await chatgptPlan.status()).connected)throw Error('请先在模型设置中连接 ChatGPT 订阅。');
}
function modelJobInteraction(job,model){
 const status=(phase,text)=>job.onUpdate({sessionUpdate:'status',phase,text,modelLabel:model},'');
 return {signal:job.signal,status,onRequest:()=>status('submitted','已发送，等待首段正文'),
  onText:text=>job.onUpdate({sessionUpdate:'status',phase:'streaming',text:'正在接收正文',modelLabel:model},text)};
}
function startAcpWorkflow(work,sessionGroup){
 return acpJobs.start(options=>acpInteraction.run({...options,acquire:acpPool.acquire,sessionGroup},()=>work(options)));
}
const prepWork=prepService({complete,skill,config,getClass,startAcp:work=>startAcpWorkflow(work),acpJobs,jobs:{api:prepJobs,chatgpt:prepJobs},interaction:modelJobInteraction,
 saveSummary:(id,summary)=>writeProject(id,latest=>latest&&({...latest,prep:summary}))});
// Account actions close the shared ACP pool, so they wait for both ACP providers to be idle.
const allAcpIdle=work=>providerRequests.exclusive('antigravity-acp',()=>providerRequests.exclusive('claude-acp',work));
const acpAccount=work=>allAcpIdle(async()=>{await acpPool.close();return work();});
function startAcpAccount(settings,action){
 const started=Promise.withResolvers();
 allAcpIdle(async()=>{
  const finished=Promise.withResolvers();
  const job=acpJobs.start(async options=>{
   try{await acpPool.close();return await acpRuntime.run(settings,{...options,action});}
   finally{finished.resolve();}
  });
  started.resolve(job);
  await finished.promise;
 }).catch(started.reject);
 return started.promise;
}
const readingJobs=id=>[...mineruJobs.values()].filter(job=>job.id===id&&!job.finished);
const readingKey=(id,sourceId)=>JSON.stringify([id,sourceId]);
async function updateReadingProject(job,change){
 const project=await getClass(job.id);
 change(project,project.files.find(file=>file.id===job.sourceId));
 await putClass(project);
}
const repairEngines=['text-layer','page-ocr','restore-page'];
// Older translations can exist only in the positional model cache. Save their text-based
// paragraph keys before clearing those slots, so moving a block cannot move its translation.
async function keepReadingTranslations(project,file,dir){
 const {paragraphs}=await referenceProgress(project,file,dir);
 const dest=path.join(dir,'Parsed',file.id,'reference-translation.json');
 const saved=await json(dest,{entries:{}});
 let changed=false;
 for(const {key,chinese,status,model} of paragraphs){
  if(chinese&&!saved.entries[key]?.chinese){saved.entries[key]={chinese,status,model};changed=true;}
 }
 if(changed)await save(dest,saved);
}
async function runReading(job,file,settings,request,control){
 const dir=classDir(job.id),folder=path.join(dir,'Parsed',file.id),input=sourcePath(dir,file.stored);
 const onProgress=detail=>{job.progress=detail;},signal=control.requestSignal;
 const repair=repairEngines.includes(request.engine);
 let error='',parseSource='',progress='',publish;
 try{
  if(repair){
   ({kind:parseSource,progress,publish}=await repairReadingPdf(dir,file,settings,request,onProgress,{signal}));
  }else{
   const sourceHash=contentHash(await readFile(input));
   const doc=await parseReadingPdf(settings,input,{id:file.id,name:file.name,role:file.role},onProgress,{archivePath:path.join(folder,'mineru_result.zip'),force:request.engine,signal});
   publish=()=>saveReadingBase(folder,doc,sourceHash);
   parseSource=parseSourceOf(doc);progress=parseSource==='text-layer'?'已读取 PDF 自带文字':'MinerU 已解析';
  }
  if(publish&&file.role==='reading'&&repair)await keepReadingTranslations(await getClass(job.id),file,dir);
  control.signal.throwIfAborted();
  control.publishing=true;
  if(publish){await forgetMaterialCache(dir,file.id);await publish();}
 }catch(e){error=e.message;}
 await updateReadingProject(job,(project,current)=>{
  const stopped=!!error&&control.signal.aborted;
  current.parseStatus=error?(current.parsed?'ready':stopped?'pending':'failed'):'ready';
  if(!error){
   current.progress=progress;current.parseSource=parseSource;delete current.error;
   if(publish){current.parsed=file.id+'/blocks.json';current.parsedAt=new Date().toISOString();project.materialRevision++;}
  }else if(!repair){
   current.progress=stopped?'解析已停止':'解析未完成';
   if(stopped)delete current.error;else current.error=error;
  }
  project.tasks||={};
  const task=project.tasks[job.taskKey]??={started:job.started,stage:'PDF 解析中'};
  if(stopped)stopTask(task,control);
  else if(error)Object.assign(task,{status:'error',error,failedStage:task.stage,stage:'PDF 解析未完成',finished:new Date().toISOString()});
  else Object.assign(task,{status:'complete',stage:'PDF 解析完成',finished:new Date().toISOString()});
 });
 job.finished=true;
}
// Whether a deck's saved analysis was made from other page images (lib/ppt-quality.mjs learningFreshness),
// remembered per report version: every slide image request needs it, and the report can be large.
// images: the page-cache result for the page (renderKey, imageKey, exact, renderBasis, sourceHash).
const staleMemo=new Map();
async function learningStaleFor(dir,f,images){
 if(!f.externalAnalysis)return false;
 const file=path.join(dir,'Parsed',f.externalAnalysis),info=await stat(file).catch(()=>null);if(!info)return false;
 const key=images.renderKey+'|'+images.imageKey,known=staleMemo.get(file);if(known&&known.mtime===info.mtimeMs&&known.size===info.size&&known.key===key)return known.stale;
 const report=await json(file,null),stale=report?learningFreshness(report,images).stale:false;
 staleMemo.set(file,{mtime:info.mtimeMs,size:info.size,key,stale});if(staleMemo.size>64)staleMemo.delete(staleMemo.keys().next().value);
 return stale;
}
const outputNames=['Class_Script_Bilingual.md','Deep_Dive.md'];
const diagnostics=new Map(),previews=previewService(ROOT),localFonts=localFontService();
// Courseware slides are drawn by PowerPoint (lib/preview.mjs), started automatically for PPT/PPTX.
// Test runs never start PowerPoint on the developer's computer unless CLASSROOM_POWERPOINT=1.
// A test copy (CLASSROOM_TEST_COPY=1, started by scripts/test-server.mjs) does not start PowerPoint
// or check the Antigravity account by itself either.
const autoPowerPoint=s=>process.platform==='win32'&&['auto','powerpoint'].includes(s.previewEngine||'auto')&&(!(process.env.NODE_TEST_CONTEXT||TEST_COPY)||process.env.CLASSROOM_POWERPOINT==='1');
const slideDeck=f=>f.role==='ppt'&&/\.pptx?$/i.test(f.name);
/** Starts PowerPoint's slide images for a deck that has none yet (a failed one is retried only on request). */
function startSlides(dir,f,s){if(slideDeck(f)&&autoPowerPoint(s))previews.ensure(dir,f,s).catch(()=>{});}
/** Who drew a deck's slide images, for the reader: PowerPoint, a PDF, being drawn, or the built-in approximation (with why). */
function slideEngine(st,f){
 if(st.direct)return {kind:'pdf',engine:'原始 PDF'};
 if(st.status==='ready')return st.slides?{kind:'powerpoint',generated:st.generated}:{kind:'pdf',engine:st.engine,generated:st.generated};
 if(['queued','running'].includes(st.status))return {kind:'converting'};
 return {kind:'approximate',reason:st.status==='error'?st.error:slideDeck(f)?'尚未用 PowerPoint 绘制。':''};
}
const pageCache=pageCacheService({root:ROOT,previews,fonts:localFonts});
const materialWrites=new Map();
const materialParser=aiMaterialService({root:ROOT,getClass,dirFor:classDir,previews,pageCache,prepareSlides:(dir,f,s)=>slideDeck(f)&&autoPowerPoint(s)?previews.settle(dir,f,s):null,mutate(id,change){if(!materialWrites.has(id))materialWrites.set(id,serialWriter());return materialWrites.get(id)(async()=>{const p=await getClass(id);change(p);await putClass(p);});}});
function mergeSettings(saved,input){const s={...saved};for(const key of Object.keys(defaults))if(key in input){if(['apiKey','parseApiKey','fallbackApiKey','mineruKey','mineruToken'].includes(key)&&input[key]==='')continue;s[key]=input[key];}s.modelProfiles=mergeModelProfiles(saved,input);if(input.clearApiKey)s.apiKey='';if(input.clearParseApiKey)s.parseApiKey='';if(input.clearFallbackApiKey)s.fallbackApiKey='';if(input.clearMineruKey)s.mineruKey='';if(input.clearMineruToken)s.mineruToken='';return s;}
async function classes(){const results=[];for(const d of await readdir(path.join(DATA,'classes'),{withFileTypes:true})){if(d.isDirectory()){const p=await readProject(d.name,path.join(DATA,'classes',d.name));if(p)results.push(rememberProject(migrateWeek(p)));}}for(const pending of await pendingWeeks(DATA)){const index=results.findIndex(p=>p.id===pending.id),value=pendingProject(pending);if(index<0)results.push(value);else results[index]=value;}return results.sort((a,b)=>b.created.localeCompare(a.created));}
for(const p of await classes()){
 const dir=classDir(p.id);
 await recoverMaterialCommits(dir,async change=>{const current=await getClass(p.id);change(current);adoptProject(p,await putClass(current));});
 if(p.weekDeletionPending||await materialDeleteJournal(dir))continue;
 await migrateSourceNames(p,dir,putClass);await migrateOutputs(p,dir,putClass);
 for(const f of p.files)if(f.aiParse?.status==='running'){f.aiParse.status='interrupted';f.aiParse.stage='上次解析被中断，可继续';f.aiParse.tasks={};f.progress='解析中断，可继续';}
 await refreshMaterialInputs(p,dir);
 const pending=await json(path.join(dir,'.session-delete.json'),null);
 if(pending){p.deletionPending={sessionId:pending.sessionId,summary:pending.summary};p.status='error';p.stage='课堂删除未完成';}
 for(const f of p.files){
  const key=taskKey('reference',f.id),task=p.tasks?.[key];
  if(task?.status==='running'){
   const saved=await referenceProgress(p,f,dir).catch(()=>null);
   if(saved)task.progress={...task.progress,...saved.summary};
  }
  if(f.parseStatus==='running'){
   const reading=p.tasks?.[taskKey('reading',f.id)]??p.tasks?.reading;
   const legacyReading=!reading&&p.status==='running'&&p.job?.mode==='reading'&&p.job.sourceId===f.id;
   if(reading?.status==='running'||legacyReading){
    f.parseStatus=f.parsed?'ready':'pending';
    if(!repairEngines.includes(reading?.request?.engine))delete f.progress;
   }
  }
 }
 for(const [key,task] of Object.entries(p.tasks||{})){
  if(key.startsWith('reference:')&&task.status==='running')clearReferenceRequest(task);
  if(key==='reading'&&p.job?.sourceId&&!task.request)task.request={mode:'reading',sourceId:p.job.sourceId};
 }
 if(!pauseInterruptedTasks(p,new Date().toISOString())&&p.status==='running'&&!p.deletionPending){
  // Older weeks may only have a week-level status.
  p.status='interrupted';p.stage='上次处理被中断；原始材料和已有输出已保留，可重新处理。';
 }
 await recoverMineruArchives(p,dir,putClass);await migrateDoubtCounts(p,dir);
 for(const f of p.files)if(f.aiTask?.status==='running')pauseTask(f.aiTask,new Date().toISOString());
 await putClass(p);await migrateReadingCitations(p,dir);
}
const parseModels=(s,f)=>(f.role==='ppt'?['pptRecognition','pptTranslation','pptExplanation','deckReview']:['pdfRecognition']).map(task=>materialSettings(s,task));
const scheduledProject=p=>({...p,tasks:{...p.tasks,...Object.fromEntries(p.files.filter(f=>f.aiTask).map(f=>['ai:'+f.id,f.aiTask]))}});
const deletionOptions=p=>Object.values(scheduledProject(p).tasks).some(task=>ACTIVE_STATUSES.has(task.status))?{clearContextCache}:undefined;
const taskRecord=(p,key)=>key.startsWith('ai:')?p.files.find(f=>f.id===key.slice(3))?.aiTask:p.tasks?.[key];
function setTaskRecord(p,key,task){
 const records=key.startsWith('ai:')?p.files.find(f=>f.id===key.slice(3)):(p.tasks??={});
 const field=key.startsWith('ai:')?'aiTask':key;
 if(task)records[field]=task;else delete records[field];
}
const taskStates={queued:'排队中',running:'运行中',paused:'已暂停'};
function taskName(p,key){
 const [mode,target]=key.split(/:(.*)/s);
 const name={transcribe:'录音识别',preparation:'课件导读',script:'讲稿',analysis:'本节 Deep Dive',week:'整周 Deep Dive',reference:'参考文献翻译',reading:'PDF 解析',ai:'AI 解析'}[mode]||key;
 const label=['script','analysis','transcribe'].includes(mode)?p.sessions.find(s=>s.id===target)?.title:p.files.find(f=>f.id===target)?.name;
 return label?name+' · '+label:name;
}
function assertEditable(p,resources){
 const scheduled=scheduledProject(p);
 const blockers=resources?blockingTasks(scheduled,resources):Object.keys(scheduled.tasks).filter(key=>ACTIVE_STATUSES.has(scheduled.tasks[key].status));
 if(blockers.length)throw Error(blockers.map(key=>'「'+taskName(p,key)+'」正在使用（'+taskStates[scheduled.tasks[key].status]+'）').join('、')+'；取消相关任务后才能修改。');
}
function assertDeletable(p,resources){
 assertEditable(p,resources);
 if(asking.has(p.id)||pageCache.busy(classDir(p.id)))throw Error('此课程还有问答或原页绘制，请等待完成后再删除。');
}
function scheduleResources(p,key,request){
 const resources=taskResources(p,key,request);
 const {mode,sourceId}=request;
 if(mode==='preparation'){
  // Preparation upgrades visual reports and normalizes legacy Markdown too.
  for(const f of materialResources(p).filter(f=>f.parsed&&(!/\.json$/i.test(f.parsed)||f.role==='ppt'&&f.externalAnalysis))){
   const name='material:'+f.id;
   resources.reads=resources.reads.filter(r=>r!==name);resources.writes.push(name);
  }
 }
 if(mode==='ai'&&p.files.find(f=>f.id===sourceId)?.role==='ppt'){
  // PPT recognition uses the week's course description, reading evidence and
  // the saved terminology of other decks. PDF rescue only reads its own file.
  resources.reads.push('bb',...materialResources(p).filter(f=>f.id!==sourceId).map(f=>'material:'+f.id));
 }
 if(resources.reads.includes('bb'))resources.reads.push(...p.files.filter(f=>f.role==='bb'&&!/\.pdf$/i.test(f.name)).map(f=>'material:'+f.id));
 return {reads:resources.reads.sort(),writes:resources.writes.sort()};
}
function taskInputFiles(p,resources){
 const names=new Set([...resources.reads,...resources.writes]);
 return p.files.filter(f=>names.has('material:'+f.id)||f.sessionId&&names.has('session:'+f.sessionId)).map(f=>f.id);
}
function restrictTaskInputs(p,task){
 if(task.inputFiles){
  const ids=new Set(task.inputFiles);
  p.files=p.files.filter(f=>ids.has(f.id));
 }
 if(task.inputName)p.name=task.inputName;
 if(task.inputTitles){
  if(task.request.mode==='week')p.sessions=p.sessions.filter(s=>Object.hasOwn(task.inputTitles,s.id));
  for(const session of p.sessions)if(Object.hasOwn(task.inputTitles,session.id))session.title=task.inputTitles[session.id];
 }
 rememberProject(p);
}
function freezeTaskNames(p,request,prior={}){
 if(!['session','analysis','week','preparation'].includes(request.mode))return {};
 const sessions=request.mode==='week'?p.sessions:p.sessions.filter(s=>s.id===request.sessionId);
 return {inputName:prior.inputName??p.name,inputTitles:prior.inputTitles??Object.fromEntries(sessions.map(s=>[s.id,s.title]))};
}
function stopTask(task,control){
 const reason=(control.requestSignal.reason||control.signal.reason)?.code;
 const now=new Date().toISOString();
 if(reason==='service_interrupted')pauseTask(task,now);
 else if(reason==='user_paused')Object.assign(task,{status:'paused',endReason:reason,paused:now,stage:'已暂停，可继续'});
 else Object.assign(task,{status:'cancelled',endReason:'user_cancelled',finished:now,stage:'已取消；已有结果保留'});
 delete task.error;delete task.parallel;delete task.parallelTasks;
 clearReferenceRequest(task);
}
// Results kept although they were made with older thinking/output settings, by what they belong to
// (docs/tasks/021-cache-reuse.md). Course context is shared by the week and is only reported;
// references keep their own saved paragraphs, so they are not listed.
function staleView(p,counts){
 const items=[];
 for(const [scope,count] of Object.entries(counts)){
  const [kind,id]=scope.split(/:(.*)/s);
  const session=p.sessions.find(s=>s.id===id);
  if(kind==='session'&&session)items.push({mode:'session',sessionId:id,label:session.title+' · 讲稿',count});
  else if(kind==='analysis'&&session)items.push({mode:'analysis',sessionId:id,label:session.title+' · Deep Dive',count});
  else if(kind==='week')items.push({mode:'week',label:'整周 Deep Dive',count});
 }
 return {context:counts.materials||0,items};
}
function processRequest(p,input){
 const mode=input.mode||(p.sessions.some(s=>s.srtId)?'session':'preparation');
 if(!['preparation','session','analysis','week','reading','reference','ai','transcribe'].includes(mode))throw Error('无效处理任务。');
 const request={mode,fresh:input.fresh===true};
 // Redo only results made with older thinking/output settings (docs/tasks/021-cache-reuse.md).
 if(input.refreshStale===true&&['session','analysis','week'].includes(mode)&&!request.fresh)request.refreshStale=true;
 if(mode==='session'||mode==='analysis')request.sessionId=input.sessionId||p.sessions.find(s=>s.srtId)?.id;
 if(mode==='transcribe'){
  request.sessionId=String(input.sessionId||'');request.model=asr.model(input.model).id;
  // Card 024: the Lecturer / Student step can be turned off for a run; labelOnly = only add labels to a version, do not switch to it.
  if(input.speakers===false)request.speakers=false;
  if(input.labelOnly===true)request.labelOnly=true;
 }
 if(['reference','reading','ai'].includes(mode))request.sourceId=input.sourceId;
 if(mode==='reading'&&input.engine!==undefined){
  if(!['mineru',...repairEngines].includes(input.engine))throw Error('无效的 PDF 解析方式。');
  request.engine=input.engine;
  if(['page-ocr','restore-page'].includes(input.engine)){
   if(!Number.isSafeInteger(input.pageIndex)||input.pageIndex<0)throw Error('无效的 PDF 页号。');
   request.pageIndex=input.pageIndex;
  }
 }
 if(mode==='reference'&&input.referenceProfileId)request.referenceProfileId=input.referenceProfileId;
 if(mode==='week')request.sessionIds=input.sessionIds===undefined?p.sessions.filter(s=>s.generation).map(s=>s.id):input.sessionIds;
 // My notes go to a Deep Dive unless the user turned them off for this run (docs/tasks/015-my-notes.md).
 if((mode==='analysis'||mode==='week')&&input.useNotes===false)request.useNotes=false;
 if(mode==='ai')Object.assign(request,{retryIssues:input.retryIssues===true,retryFailed:input.retryFailed===true,teachingPart:input.teachingPart,pages:input.pages,part:input.part});
 return request;
}
async function validateRun(p,request,settings,{starting=false}={}){
 const {mode,sourceId,sessionId,sessionIds}=request,scheduled=scheduledProject(p);
 const active=key=>ACTIVE_STATUSES.has(scheduled.tasks[key]?.status);
 const file=p.files.find(f=>f.id===sourceId);
 let referenceProvider,models;
 if(mode==='transcribe'){
  const session=p.sessions.find(s=>s.id===sessionId),audio=p.files.find(f=>f.id===session?.audio?.fileId&&f.sessionId===sessionId&&f.role==='audio');
  if(!audio)throw Error('请先为这节课上传录音。');
  await asr.ready(request.model);
  return {models:[]};
 }
 if(mode==='reading'){
  if(!file||!['reading','bb'].includes(file.role)||!/\.pdf$/i.test(file.name))throw Error('请选择 Reading 或 BB PDF。');
  if(repairEngines.includes(request.engine)&&!await pdfRepairSource(classDir(p.id),file))throw Error('请先用 PDF 自带文字或 MinerU 解析这份材料。');
  return {file,models:[]};
 }
 if(mode==='ai'){
  if(!file||!(['ppt','reading'].includes(file.role)||file.role==='bb'&&/\.pdf$/i.test(file.name)))throw Error('请选择可解析的材料。');
  const {pages,part,fresh,retryIssues,retryFailed,teachingPart,continuing}=request;
  if(pages!==undefined&&(file.role!=='ppt'||!Array.isArray(pages)||!pages.length||pages.length>200||pages.some(n=>!Number.isInteger(n)||n<1)||!continuing&&(fresh||retryIssues||retryFailed||teachingPart)))throw Error('无效的重做页面。');
  if(part!==undefined&&!['all','translation','explanation'].includes(part))throw Error('无效的重做内容。');
  if(pages&&(!file.aiParse?.total||pages.some(n=>n>file.aiParse.total)))throw Error('请选择这份课件中存在的页面。');
  const models=parseModels(settings,file);
  const fallback=settings.fallbackProfileId&&settings.modelProfiles.find(p=>p.id===settings.fallbackProfileId&&isAcpProvider(p.provider));
  await checkModelConnections(models);
  return {file,models,acpFallback:!!fallback&&(retryIssues||settings.fallbackEnabled&&!usesChatGPT(models))};
 }
 if(mode==='reference'){
  if(!file||file.role!=='reading'||!file.parsed&&(starting||!active('reading:'+sourceId)&&!active('ai:'+sourceId)))throw Error('请先为选中的参考文献完成解析。');
  if(request.referenceProfileId){
   if(!settings.modelProfiles.some(profile=>profile.id===request.referenceProfileId))throw Error('所选模型连接已不存在，请重新选择。');
   referenceProvider=resolveModel({...settings,modelRoutes:{...settings.modelRoutes,referenceTranslation:request.referenceProfileId}},'referenceTranslation');
  }
 }else if(mode==='session'&&!p.sessions.some(s=>s.id===sessionId&&s.srtId))throw Error('请先为选中的课堂上传 SRT。');
 else if(mode==='analysis'&&(!p.sessions.some(s=>s.id===sessionId&&s.generation)||stale(p,sessionId))&&(starting||!active('script:'+sessionId)))throw Error('请先生成或更新本节讲稿，再生成本节 Deep Dive。');
 else if(mode==='week'&&(!Array.isArray(sessionIds)||new Set(sessionIds).size!==sessionIds.length||sessionIds.some(id=>!p.sessions.some(s=>s.id===id&&(s.generation||!starting&&active('script:'+id))))))throw Error('纳入的课堂无效，请刷新后选择已有讲稿的课堂。');
 if(!p.bbText.trim()&&!p.files.some(f=>!['srt','audio'].includes(f.role)))throw Error('请先上传本周教学材料或填写 BB 信息。');
 const stages=mode==='session'?['context','classroom','transcriptTranslation']:mode==='analysis'?['context','deepDive']:mode==='week'?['context','weeklyDeepDive']:mode==='reference'?['referenceTranslation','referenceTerms']:['context','pptRecognition','pptTranslation','pptExplanation','deckReview'];
 models=stages.map(task=>(task==='referenceTranslation'||task==='referenceTerms'&&!settings.modelRoutes?.referenceTerms)&&referenceProvider?referenceProvider:resolveModel(settings,task));
 await checkModelConnections(models);
 return {models,referenceProvider};
}
let stopping=false;
const pendingDrains=new Set();
const transcribing=new Set(),asrWaiting=new Set();
function releaseAsr(id,key){
 if(!transcribing.delete(id+'\n'+key))return;
 for(const other of asrWaiting)scheduleDrain(other);
 asrWaiting.clear();
}
function scheduleDrain(id){
 if(stopping||pendingDrains.has(id))return;
 pendingDrains.add(id);
 void drain(id).catch(()=>console.error('后台任务队列未能保存。'));
}
function waitReason(p,key,task,settings){
 const blocker=taskBlocker(scheduledProject(p),key,task);
 if(blocker)return taskName(p,blocker);
 if(task.request.mode==='reading'&&readingJobs(p.id).length>=settings.uploadConcurrency)return '现有 PDF 解析';
 // Recognition fills the processor, so the whole app runs one at a time (docs/tasks/018-transcription-parakeet.md).
 if(task.request.mode==='transcribe'){
  const slot=p.id+'\n'+key;
  if(transcribing.size&&!transcribing.has(slot)){asrWaiting.add(p.id);return '另一节录音识别';}
  transcribing.add(slot);   // reserved now, so a start in another course cannot slip in while this one is validated
 }
}
async function drain(id){
 const release=await requestLocks.acquire(id);
 pendingDrains.delete(id);
 try{
  if(stopping)return;
  let p=await getClass(id);
  if(p.deletionPending||p.weekDeletionPending||await materialDeleteJournal(classDir(id)))return;
  const settings=await config();
  for(const [key] of queuedTasks(scheduledProject(p).tasks)){
   p=await getClass(id);
   const old=taskRecord(p,key),request=processRequest(p,{...taskJob(key),...old.request,...(key.startsWith('ai:')?{mode:'ai',sourceId:key.slice(3)}:{})});
   if(old.request?.continuing)request.continuing=true;
   const record={...old,...freezeTaskNames(p,request,old),request,resources:old.resources??scheduleResources(p,key,request)};
   record.inputFiles??=taskInputFiles(p,record.resources);
   record.inputRevision??=p.materialRevision;
   setTaskRecord(p,key,record);
   const waiting=waitReason(p,key,record,settings);
   if(waiting){const stage='排队中：等「'+waiting+'」完成';if(stage!==old.stage||!old.resources){record.stage=stage;await putClass(p);}continue;}
   try{await launchTask(p,key,record,settings,await validateRun(p,request,settings,{starting:true}));}
   catch(error){
    if(request.mode==='transcribe')releaseAsr(id,key);
    // Reload before writing so a failed start cannot roll back another worker's result.
    const latest=await getClass(id);
    const task=taskRecord(latest,key);
    if(task?.status==='queued')await saveTask(latest,key,{...task,status:'error',stage:'排队任务未能启动',endReason:'start_failed',error:error.message,finished:new Date().toISOString()});
   }
  }
 }finally{release();}
}
async function saveTask(p,key,task){
 setTaskRecord(p,key,task);
 return putClass(p);
}
async function submitTask(p,input,key,prior){
 providerRequests.resume();   // a user action may try a paused provider again (lib/provider-limits.mjs)
 const settings=await config();validateSettings(settings);
 const request=processRequest(p,input);
 const continuing=prior?.status==='paused';
 if(continuing)request.continuing=true;
 key??=request.mode==='ai'?'ai:'+request.sourceId:taskKey(request.mode,request.sourceId||request.sessionId);
 prior??=taskRecord(p,key);
 if(ACTIVE_STATUSES.has(prior?.status)&&!continuing)throw Error('「'+taskName(p,key)+'」'+taskStates[prior.status]+'，请先完成或取消该任务。');
 if(runningTasks.has(readingKey(p.id,key)))throw Error('这个任务正在结束，请刷新后查看。');
 const prepared=await validateRun(p,request,settings);
 const resources=continuing&&prior.resources||scheduleResources(p,key,request);
 const order=queuedTasks(scheduledProject(p).tasks).reduce((time,[,task])=>Math.max(time,Date.parse(task.queued||'')+1||0),Date.now());
 const record={status:'queued',queued:new Date(order).toISOString(),runId:randomUUID(),request,resources,
  ...freezeTaskNames(p,request,continuing?prior:undefined),
  inputFiles:continuing&&prior.inputFiles||taskInputFiles(p,resources),
  inputRevision:continuing&&prior.inputRevision!==undefined?prior.inputRevision:p.materialRevision,
  ...(prior?{beforeQueue:structuredClone(prior)}:{}),...(continuing?{resume:true}:{})};
 setTaskRecord(p,key,record);
 const waiting=waitReason(p,key,record,settings);
 if(waiting){
  record.stage='排队中：等「'+waiting+'」完成';
  const saved=await putClass(p);scheduleDrain(p.id);return saved;
 }
 try{
  await validateRun(p,request,settings,{starting:true});
  return await launchTask(p,key,record,settings,prepared);
 }catch(error){if(request.mode==='transcribe')releaseAsr(p.id,key);throw error;}
}
async function launchTask(p,key,record,settings,{file,models,referenceProvider,acpFallback}){
 const {request}=record,{mode,sourceId}=request,id=p.id,dir=classDir(id),workerKey=readingKey(id,key);
 const control=taskController(),ready=Promise.withResolvers(),done=Promise.withResolvers(),reference=mode==='reference';
 control.done=done.promise;
 const interactive=acpFallback||models.some(model=>isAcpProvider(model.provider)),chatgpt=usesChatGPT(models);
 const transport=interactive?'acp':chatgpt?'chatgpt':'api';
 const stage=mode==='reading'?'PDF 解析中':mode==='ai'?'准备 AI 解析':reference?'准备参考文献翻译':mode==='transcribe'?'准备识别':'准备处理';
 const {queued,beforeQueue,resume,...task}=record;
 Object.assign(task,{status:'running',stage,started:new Date().toISOString()});delete task.staleUsed;
 if(reference)Object.assign(task,{phase:'starting',models:{},transport,previous:previousReferenceRun(beforeQueue)||record.previous});
 const reading=mode==='reading'?{id,sourceId,taskKey:key,progress:'准备解析',started:task.started}:null;
 const release=reading?claimMaterial(dir,sourceId,'PDF 解析'):undefined;
 let job;
 async function work(interaction={}){
  const started=await ready.promise;
  if(!started)return;
  const abort=()=>{if(!control.publishing)control.cancel(interaction.signal.reason?.code==='service_interrupted'?'service_interrupted':'user_cancelled');};
  if(interaction.signal?.aborted)abort();
  else interaction.signal?.addEventListener('abort',abort,{once:true});
  try{
   if(reading)await runReading(reading,file,settings,request,control);
   else if(mode==='transcribe')await runTranscription(id,key,task,request,control);
   else if(mode==='ai'){
    control.signal.throwIfAborted();
    const entry=await materialParser.start(id,sourceId,settings,{...request,origin:serverOrigin(),signal:control.requestSignal,dispatchSignal:control.signal,inputFiles:task.inputFiles,
     onPublish:()=>{control.signal.throwIfAborted();control.publishing=true;}});
    await entry.done;
    const latest=await getClass(id);
    await saveTask(latest,key,{...task,status:'complete',stage:'AI 解析已完成',finished:new Date().toISOString()});
   }else{
    restrictTaskInputs(p,task);
    await run(p,settings,{...request,origin:serverOrigin(),referenceProvider,control,onProgress:chatgpt&&!interactive?text=>interaction.onUpdate({sessionUpdate:'status',text,phase:'working'},''):undefined});
   }
   const result=taskRecord(await getClass(id),key);
   if(result?.status==='paused'||result?.status==='cancelled')throw control.requestSignal.reason||control.signal.reason;
   if(result?.status==='error')throw Error(result.error);
  }catch(error){
   const latest=await getClass(id),current=taskRecord(latest,key);
   if(current?.status==='running'){
    if(control.signal.aborted)stopTask(current,control);
    else Object.assign(current,{status:'error',stage:'本次任务未完成；已有结果保留',failedStage:current.stage,error:error.message,finished:new Date().toISOString()});
    await saveTask(latest,key,current);
   }
   throw control.requestSignal.reason||control.signal.reason||error;
  }finally{
   interaction.signal?.removeEventListener('abort',abort);
   reading&&mineruJobs.delete(readingKey(id,sourceId));
   release?.();runningTasks.delete(workerKey);done.resolve();scheduleDrain(id);
   if(mode==='transcribe')releaseAsr(id,key);
  }
 }
 try{
  if(interactive)job=startAcpWorkflow(work,reference?task.runId:undefined);
  else if(chatgpt||reference)job=referenceTransport[transport].start(work);
  if(job)task.jobId=job.id;
  if(reading){
   file.parseStatus='running';
   // A live reading job supplies its own progress to GET. Keep the accepted material's
   // progress on disk until a repair succeeds, including across a service restart.
   if(!repairEngines.includes(request.engine)){file.progress=reading.progress;delete file.error;}
  }
  const saved=await saveTask(p,key,task);
  runningTasks.set(workerKey,control);
  if(reading)mineruJobs.set(readingKey(id,sourceId),reading);
  ready.resolve(true);
  if(!job)void work().catch(()=>{});
  return {...saved,...(interactive?{acpJobId:job.id}:chatgpt?{chatgptJobId:job.id}:{})};
 }catch(error){ready.resolve(false);release?.();if(mode==='transcribe')releaseAsr(id,key);throw error;}
}
const serverOrigin=()=> 'http://127.0.0.1:'+server.address().port;
// Makes `file` the class's subtitles. The recording alignment is kept per subtitle file, so switching
// back to an uploaded SRT restores the offset the user set for it; subtitles recognised from this very
// recording are aligned exactly (offset 0).
function useSubtitles(session,file,hash){
 if(session.srtId!==file.id){session.srtId=file.id;session.revision=(session.revision||0)+1;}
 const audio=session.audio;
 if(!audio)return;
 const saved={...audio.saved};
 if(audio.srtId)saved[audio.srtId]={srtHash:audio.srtHash,offsetMs:audio.offsetMs||0};
 const own=file.origin?.kind==='asr'&&file.origin.audioId===audio.fileId,before=saved[file.id];
 if(own)session.audio={...audio,srtId:file.id,srtHash:hash,offsetMs:0,saved};
 else if(before)session.audio={...audio,srtId:file.id,srtHash:before.srtHash,offsetMs:before.offsetMs,saved};
 else session.audio={...audio,saved};
}
// Local speech recognition of one class recording (docs/tasks/018-transcription-parakeet.md). The
// result is a new SRT file marked as machine output; originals are never changed. It becomes the
// class's subtitles unless the user uploaded their own, which stays in use.
async function runTranscription(id,key,task,request,control){
 const dir=classDir(id),p=await getClass(id),session=p.sessions.find(s=>s.id===request.sessionId);
 const audio=p.files.find(f=>f.id===session?.audio?.fileId&&f.sessionId===session.id&&f.role==='audio');
 if(!audio)throw Error('这节课的录音已不存在。');
 audio.sha256??=await streamHash(sourcePath(dir,audio.stored));
 const minutes=ms=>(ms/60000).toFixed(ms<600000?1:0);
 let shown=0,chain=Promise.resolve();
 const progress=async({doneMs,totalMs,device,phase})=>{
  const now=Date.now();if(now-shown<2000&&doneMs<totalMs)return;shown=now;
  const latest=await getClass(id),current=taskRecord(latest,key);if(current?.status!=='running')return;
  current.stage=phase==='speakers'?'区分讲师和学生…':'识别中'+(device?'（'+device+'）':'')+' · '+minutes(doneMs)+(totalMs?' / '+minutes(totalMs):'')+' 分钟';current.recognized={doneMs,totalMs};
  await putClass(latest);
 };
 const result=await asr.run({classDir:dir,sessionId:session.id,audio,audioPath:sourcePath(dir,audio.stored),modelId:request.model,fresh:request.fresh,speakers:request.speakers!==false,signal:control.signal,
  onProgress:value=>{chain=chain.then(()=>progress(value)).catch(()=>{});}});
 await chain;
 control.signal.throwIfAborted();control.publishing=true;
 const bytes=Buffer.from(result.srt,'utf8');parseSrt(result.srt);
 const latest=await getClass(id),target=latest.sessions.find(s=>s.id===session.id);
 if(!target)throw Error('这节课已被删除。');
 const name=audio.name.replace(/\.[^.]+$/,'')+' · 自动识别 '+result.model.name+'.srt';
 const placed=await storeSource(latest,dir,{name,role:'srt',session:target,bytes});
 let file=placed.existing;
 if(!file){file={id:randomUUID(),name:placed.name,originalName:name,stored:placed.stored,sha256:placed.sha256,role:'srt',sessionId:target.id,size:bytes.length,parseStatus:'ready'};latest.files.push(file);}
 // Same bytes as a file the user uploaded: that file stays theirs (rule 2), only machine files get the mark.
 if(!placed.existing||placed.existing.origin?.kind==='asr')file.origin={kind:'asr',model:result.model.id,modelName:result.model.name,engine:result.model.engine,audioId:audio.id,audioSha256:audio.sha256,created:new Date().toISOString(),
  // Lecturer / Student labels in this file are the machine's guess (card 020), never the user's.
  ...(result.speakers?{speakers:result.speakers}:{})};
 // One recognised version per model and recording (card 024): older ones are replaced.
 const replaced=isRecognised(file)?markReplaced(latest.files,target,file):[];
 const current=latest.files.find(f=>f.id===target.srtId);
 const adopted=!current||current.id===file.id||replaced.includes(current)||isRecognised(current)&&!request.labelOnly;
 if(adopted)useSubtitles(target,file,digest(bytes));
 const gone=dropVersions(latest,target,prunable(latest.files,target,await scriptSrtId(dir,target)));
 latest.revision++;
 const record=taskRecord(latest,key);
 Object.assign(record,{status:'complete',stage:'识别完成 · '+result.cues+' 条字幕'+speakerNote(result.speakers)+(adopted?'':'；本节已有上传的字幕，仍在使用'),finished:new Date().toISOString(),
  result:{fileId:file.id,cues:result.cues,durationMs:result.durationMs,model:result.model.id,adopted,...(result.speakers?{speakers:result.speakers}:{})}});
 delete record.recognized;
 await putClass(latest);
 await unlinkVersions(dir,latest,gone);
}
// The subtitles the current script of a class was made from: kept while that script exists (card 024).
async function scriptSrtId(dir,session){
 if(!session.generation)return null;
 if(session.sourceSrtId)return session.sourceSrtId;
 try{return JSON.parse(await readFile(path.join(dir,'Output','Sessions',session.id,'Transcript_Reader.json'),'utf8')).srtId||null;}catch{return null;}
}
// Takes recognised subtitle versions out of the class (the caller saves it, then unlinks the files).
function dropVersions(p,session,files){
 const ids=new Set(files.map(f=>f.id));if(!ids.size)return [];
 p.files=p.files.filter(f=>!ids.has(f.id));
 clearMissingReplacements(p.files);
 if(session.audio?.saved)for(const id of ids)delete session.audio.saved[id];
 return files;
}
async function unlinkVersions(dir,p,files){
 for(const f of files)if(!p.files.some(x=>x.stored===f.stored))await rm(sourcePath(dir,f.stored),{force:true}).catch(e=>console.warn('识别字幕旧版本未清理：'+e.code));
}
// Replaced versions the class no longer uses, after its script or subtitles changed.
async function tidyVersions(id,sessionId){
 const p=await getClass(id),session=p.sessions.find(s=>s.id===sessionId);if(!session)return;
 const gone=dropVersions(p,session,prunable(p.files,session,await scriptSrtId(classDir(id),session)));
 if(!gone.length)return;
 p.revision++;await putClass(p);await unlinkVersions(classDir(id),p,gone);
}
// What the speaker step found, in the task's closing line (card 020).
const speakerNote=s=>!s?'':s.error?'；未能区分讲师和学生':s.lecturer?'；已标出讲师'+(s.students?'和 '+s.students+' 位学生':''):'；没有明显的主讲人，未标说话人';
async function controlTask(p,key,action){
 const task=taskRecord(p,key);
 if(!task||!ACTIVE_STATUSES.has(task.status))throw Error('这个任务当前没有排队、运行或暂停。');
 if(action==='resume'){
  if(task.status!=='paused')throw Error('只能继续已暂停的任务。');
  const request={...taskJob(key),...(key==='reading'?{sourceId:p.job?.sourceId}:{}),...task.request,fresh:false};
  if(key.startsWith('ai:'))Object.assign(request,{mode:'ai',sourceId:key.slice(3)});
  return submitTask(p,request,key,task);
 }
 if(action==='pause'&&task.status!=='running')throw Error('只能暂停运行中的任务。');
 if(action==='pause'&&(key==='reading'||key.startsWith('reading:')))throw Error('PDF 解析不能暂停，可以取消。');
 if(task.status==='running'){
  const control=runningTasks.get(readingKey(p.id,key));
  if(!control)throw Error('这个任务正在结束，请刷新后查看。');
  if(control.publishing)throw Error('结果正在发布，请等待完成。');
  if(action==='pause')control.pause();
  else control.cancel();
  return p;
 }
 if(task.status==='queued'){
  const saved=await saveTask(p,key,task.beforeQueue);
  scheduleDrain(p.id);return saved;
 }
 const control=taskController();control.cancel();stopTask(task,control);
 const saved=await putClass(p);scheduleDrain(p.id);return saved;
}
async function updateStage(p,key,text){p.tasks[key].stage=text;p.updated=new Date().toISOString();await putClass(p);}
async function run(p,settings,{origin,fresh=false,refreshStale=false,mode='preparation',sessionId,sessionIds,sourceId,referenceProvider,control,onProgress,useNotes=true}={}){
 const dir=classDir(p.id);let model,rawModel;const warnings=[],usedModels={},busyMaterials=new Set();
 const {signal,requestSignal}=control;
 const reference=mode==='reference',key=taskKey(mode,reference?sourceId:sessionId);
 const publishResult=(project,scope,files,metadata,options)=>withPublication(project.id,async()=>{
  const latest=await getClass(project.id),session=latest.sessions.find(s=>s.id===scope);
  if(latest.name!==project.name||session&&session.title!==project.sessions.find(s=>s.id===scope)?.title){
   files=Object.fromEntries(Object.entries(files).map(([name,text])=>[
    name,name.endsWith('.md')?titledOutput(text,latest,session,name):text
   ]));
  }
  if(scope==='preparation'&&options.inputRevision!==undefined){
   const materialRevision=options.inputRevision;
   project=rememberProject({...project,materialRevision},{...projectBase(project),materialRevision});
  }
  signal.throwIfAborted();control.publishing=true;
  return publish(project,scope,files,metadata,options);
 });
 const waiting=new Map();
 const updateWaiting=()=>{const task=p.tasks[key];task.waitingSince=waiting.values().next().value;};
 const stage=async(project,text)=>{signal?.throwIfAborted();onProgress?.(text);await updateStage(project,key,text);};
 const skipBusy=async(f,work)=>{
  try{return await work();}
  catch(e){if(e.code!=='material_busy')throw e;busyMaterials.add(f.id);}
 };
 const parseDecks=async(files,options)=>{
  const jobs=await Promise.allSettled(files.map(f=>skipBusy(f,async()=>{
   const entry=await materialParser.start(p.id,f.id,settings,{origin,signal:requestSignal,dispatchSignal:signal,inputFiles:p.tasks[key].inputFiles,...options});await entry.done;
  })));
  adoptProject(p,await getClass(p.id));restrictTaskInputs(p,p.tasks[key]);signal.throwIfAborted();
  return jobs.find(result=>result.status==='rejected');
 };
 try{
  signal?.throwIfAborted();
  if(mode==='session'){const entry=p.sessions.find(s=>s.id===sessionId),file=p.files.find(f=>f.id===entry?.srtId);parseSrt(await readFile(sourcePath(dir,file.stored),'utf8'));}

  // On preparation, upgrade old visual reports to the integrated learning
  // contract. Explicit partial imports remain partial until the user resumes.
  const pending=mode==='preparation'?p.files.filter(f=>f.role==='ppt'&&(!f.parsed||settings.visionEnabled!==false&&f.externalAnalysis)):[];
  for(const f of pending)await skipBusy(f,()=>assertMaterialAvailable(dir,f.id));
  const availableDecks=pending.filter(f=>!busyMaterials.has(f.id));
  if(settings.visionEnabled===false&&availableDecks.some(f=>!f.parsed))throw Error('PPT 尚未解析；关闭视觉解析时，请先导入对应的解析 JSON。');
  if(availableDecks.length){
   const readings=p.files.filter(f=>f.role!=='ppt'&&f.role!=='srt'&&f.role!=='audio'&&!f.parsed&&/\.pdf$/i.test(f.name));
   const gate=semaphore(settings.uploadConcurrency);const parsed=await mapPool(readings,settings.uploadConcurrency,f=>skipBusy(f,()=>processMaterial(dir,f.id,'生成任务的 PDF 解析',async()=>{
    try{
    await stage(p,'解析 Reading · '+f.name);const archivePath=path.join(dir,'Parsed',f.id,'mineru_result.zip');let doc;
    let archive;try{archive=await readFile(archivePath);}catch(e){if(e.code!=='ENOENT')throw e;}
    const source={id:f.id,name:f.name,role:f.role},input=sourcePath(dir,f.stored),sourceHash=contentHash(await readFile(input));
    if(archive&&f.sha256&&f.sha256!==sourceHash)throw Error('原件已变化，不能直接复用旧 MinerU 结果包。');
    doc=archive?await fillArchivedPdf((await import('./lib/materials.mjs')).archiveDocument(archive,source),input):await parseReadingPdf(settings,input,source,async detail=>{f.progress=detail;await stage(p,'解析 Reading · '+f.name+' · '+detail);},{archivePath,uploadGate:gate,signal});
    signal?.throwIfAborted();
    await saveReadingBase(path.dirname(archivePath),doc,sourceHash);await forgetMaterialCache(dir,f.id);
    f.parsed=f.id+'/blocks.json';f.parseSource=parseSourceOf(doc);f.parseStatus='ready';p.materialRevision++;await putClass(p);
    }catch(e){f.parseStatus='failed';f.error=e.message;await putClass(p);throw e;}
   })));const failed=parsed.find(r=>r.status==='rejected');if(failed&&settings.visionEnabled===false)throw failed.reason;
  }
  if(availableDecks.length){await stage(p,'解析材料 · AI 解析 PPT');if(await parseDecks(availableDecks))throw Error('PPT 解析未全部完成，请查看材料行的问题说明并继续解析。PPT 不会上传 MinerU。');}
  if(availableDecks.filter(f=>!busyMaterials.has(f.id)).length>1){
   // All parallel decks see the same frozen terminology snapshot. Reconciliation
   // only opens review batches containing changed relevant terms, never OCR.
   const weeklyTermsSnapshot=await weeklyTerminology(p,dir,{forReview:true});await stage(p,'合并本周术语');
   const failed=await parseDecks(availableDecks.filter(f=>!busyMaterials.has(f.id)),{weeklyTermsSnapshot});
   if(failed)throw failed.reason;
  }
  const prompts={};for(const name of ['source_normalization','class_script','translation','deep_dive','deep_dive_plan','ppt_translation','ppt_close_reading','weekly_synthesis','class_script_repair','class_script_restore','reference_translation','reference_terminology','page_break_check'])prompts[name]=await skill(name);
  const rootTask=mode==='session'?'classroom':mode==='analysis'?'deepDive':mode==='week'?'weeklyDeepDive':mode==='reference'?'referenceTranslation':'pptExplanation',resolved=resolveModel(settings,rootTask);
  rawModel=await pipeline(dir,{...resolved,modelProfiles:settings.modelProfiles,redactionKeys:[settings.apiKey,settings.parseApiKey,settings.fallbackApiKey]},{fresh,refreshStale,scope:['session','analysis'].includes(mode)?mode+':'+sessionId:mode==='reference'?'reference:'+sourceId:mode,onStatus:text=>stage(p,text),signal:requestSignal,dispatchSignal:signal});
  const usageRun=randomUUID(),usageSeen=new Set();
  async function routedRequest(name,options,send){
   const taskName=taskForStage(mode,name),provider=reference&&options?.provider||resolveModel(settings,taskName);
   if(!reference){usedModels[taskName]={model:provider.model,baseUrl:provider.baseUrl,profileId:provider.profileId||null};return send({...options,provider,route:taskName});}
   const request=Symbol();
   try{return await send({...options,provider,route:taskName,usageRun,usageSeen,usageStage:name.startsWith('参考文献跨页段落检查')?'referenceCheck':taskName,onRequest:async()=>{
    if(!waiting.has(request)){
     waiting.set(request,new Date().toISOString());
     p.tasks[key].models[taskName]={model:provider.model,provider:provider.provider};
     updateWaiting();await putClass(p);
    }
    await options?.onRequest?.();
   }});}finally{
    if(waiting.delete(request)){updateWaiting();await putClass(p);}
   }
  }
  const routed={text:(n,sys,u,o)=>routedRequest(n,o,opts=>rawModel.text(n,sys,u,opts)),object:(n,sys,u,v,o)=>routedRequest(n,o,opts=>rawModel.object(n,sys,u,v,opts)),cachedObject:(n,sys,u,v,o)=>rawModel.cachedObject(n,sys,u,v,o),remaining:rawModel.remaining,finish:rawModel.finish};
  // A reference is translated with its own glossary (lib/reference-terms.mjs), not the week's courseware glossary.
  model=mode==='reference'?routed:withTerminology(routed,await weeklyTerminology(p,dir),await skill('terminology'));
  const common={dir,model,prompts,stage,putClass,getClass,sessionIds,signal,busyMaterials,publishResult,taskState:p.tasks[key],existingOnly:mode!=='preparation',allowIncompleteMaterials:mode==='preparation'&&p.files.some(f=>f.role==='ppt'&&f.parsed)};
  if(mode==='analysis'||mode==='week'){
   const mine=useNotes?notesForDeepDive(await notesOrNone(dir),mode==='analysis'?sessionId:null):[];
   Object.assign(common,{userNotes:notesInput(p,mine),notesKey:useNotes?notesKey(mine):null});
  }
  if(!reference){
   const latest=await getClass(p.id),inputIds=new Set(p.tasks[key].inputFiles);
   if(latest.files.some(f=>!['srt','audio'].includes(f.role)&&!inputIds.has(f.id)))common.inputRevision=p.tasks[key].inputRevision;
  }
  const {context,missingMaterials,materialSnapshot}=mode==='reference'?{context:'',missingMaterials:[]}:await buildContext(p,settings,common);
  Object.assign(common,{context,materialSnapshot});if(missingMaterials.length)warnings.push('部分材料未解析：'+missingMaterials.map(f=>f.name).join('、'));
  let referencePartial=false;
  if(reference){
   const file=p.files.find(f=>f.id===sourceId&&f.role==='reading');if(!file)throw Error('请选择参考文献。');
   const recordProgress=(phase,progress)=>Object.assign(p.tasks[key],{phase,progress});
   const summary=await translateReference(p,file,settings,{...common,referenceProvider,recordProgress,recordReuse:usage.localReuse});
   referencePartial=summary.blocked>0;
   if(summary.glossary?.error)warnings.push('本文术语表'+(summary.glossary.count?'只完成了一部分':'未生成')+'，部分译文可能未统一术语。');
   if(referencePartial)warnings.push(`${summary.blocked} 块被模型过滤，已保留原文，可仅补译缺失块。`);
  }else if(mode==='preparation'){
   const result=await preparation(p,settings,common);signal.throwIfAborted();await publishResult(p,'preparation',result.files,{pages:result.pages,readerVersion:result.readerVersion},common);
  }else if(mode==='session'){
   const entry=p.sessions.find(s=>s.id===sessionId);if(!entry)throw Error('课堂不存在。');
   const previous=analysisState(p,entry).available?{...entry.analysis,generation:entry.analysis?.generation||entry.generation,materialRevision:entry.analysis?.materialRevision??entry.materialRevision,scriptGeneration:entry.analysis?.scriptGeneration||entry.generation,outputRevision:entry.analysis?.outputRevision??entry.outputRevision}:null;
   const result=await classroom(p,entry,settings,common);
   signal?.throwIfAborted();
   await publishResult(p,sessionId,result.files,{merge:true,kind:'script',evidence:result.evidence,coverage:result.coverage,sourceSrtId:result.sourceSrtId,sourceSrtHash:result.sourceSrtHash,contentAudit:result.contentAudit,analysis:previous,artifactStatus:{script:'complete',deepDive:previous?'complete':'not_generated'}},common);
   // Keep the legacy endpoint available without changing older output files.
   p.generation=p.sessions.find(s=>s.id===sessionId).generation;p.coverage=result.coverage;p.outputRevision=p.revision;await putClass(p);
   await tidyVersions(p.id,sessionId).catch(e=>console.warn('识别字幕旧版本未清理：'+e.message));
  }else if(mode==='analysis'){
   const entry=p.sessions.find(s=>s.id===sessionId),analysis=await sessionDeepDive(p,entry,common);
   signal?.throwIfAborted();
   await publishResult(p,sessionId,{'Deep_Dive.md':analysis.text},{merge:true,kind:'analysis',artifactStatus:{script:'complete',deepDive:'complete'},analysisError:'',analysis:analysis.metadata},common);
  }else if(mode==='week')await weekly(p,settings,common);
  const staleUsed=rawModel.staleUsed?.()||0;
  await model.finish?.();
  const task=p.tasks[key];
  if(staleUsed)task.staleUsed=staleUsed;else delete task.staleUsed;
  task.stage=mode==='preparation'?'PPT 导读已完成':mode==='session'?'本节讲稿已完成':mode==='analysis'?'本节 Deep Dive 已完成':reference?(referencePartial?'参考文献部分已翻译，待补译':'参考文献翻译已完成'):'整周 Deep Dive 已完成';
  task.warnings=warnings;
  delete task.parallel;delete task.parallelTasks;
  if(reference)p.tasks[key]=finishReferenceTask(task,referencePartial?'content_filter':'complete');
  else Object.assign(task,{status:'complete',finished:new Date().toISOString(),models:usedModels});
  await putClass(p);
 }catch(e){
  const task=p.tasks[key],now=new Date().toISOString();
  if(signal.aborted){
   await rawModel?.settle();
   stopTask(task,control);
  }else{
   task.failedStage=task.stage;
   task.stage='本次任务未完成；已有结果保留';
   task.warnings=warnings;
   delete task.parallel;delete task.parallelTasks;
   if(reference){
    const failure=referenceFailure(e,signal);
    p.tasks[key]=finishReferenceTask(task,failure.endReason,failure.error);
   }else Object.assign(task,{status:'error',error:signal?.aborted?'任务已停止，可以继续；已保存完成的步骤。':e.message,finished:now});
  }
  await putClass(p);
 }finally{rawModel?.close();}
}
async function ask(p,question,settings,{scope='week',focus=null,useNotes=true,...interaction}={}){
 settings=resolveModel(settings,'qa');
 if(await materialCommitPending(classDir(p.id)))throw Error('材料结果正在提交，请稍后再提问或重启以恢复提交。');
 artifact(p,scope);focus=validFocus(p,scope,focus);
 const dir=classDir(p.id),context=await json(path.join(dir,'Parsed','context.json'),{sourceNotes:[]}),pool=[];
 const focusFile=focus?.sourceId?p.files.find(f=>f.id===focus.sourceId):null;
 if(focusFile&&!focusFile.parsed)throw Error(focusFile.parseStatus==='running'?'这份文件正在解析，结果就绪后即可提问。':'请先解析选中的材料，再提问。');
 if(focusFile){const doc=await json(path.join(dir,'Parsed',focusFile.parsed),null);if(doc?.externalPpt?.originalSource?.sha256&&doc.externalPpt.originalSource.sha256.toLowerCase()!==contentHash(await readFile(sourcePath(dir,focusFile.stored))))throw Error('PPT 原件已有变更，请重新导入解析 JSON 后提问。');}
 const sessions=scope==='preparation'?[]:scope==='week'?p.sessions:p.sessions.filter(s=>s.id===scope);
 for(const f of p.files){
  if(focusFile&&f.id!==focusFile.id)continue;
  if(f.role==='srt'&&!sessions.some(s=>s.id===f.sessionId&&s.srtId===f.id))continue;
  if(f.role==='bb'&&/\.(md|txt)$/i.test(f.name)||f.role==='srt'||f.parsed)(await materialParts(path.join(dir,f.parsed?'Parsed':'Source',f.parsed||f.stored),4500)).forEach((text,i)=>pool.push({source:f.name,sourceId:f.id,sessionId:f.sessionId,part:i+1,text}));
 }
 if(p.bbText&&!focusFile)chunks(p.bbText,4500).forEach((text,i)=>pool.push({source:'BB_Info.md',part:i+1,text}));
 const scopes=focusFile?[]:scope==='week'?['preparation',...sessions.map(s=>s.id),'week']:[scope];
 for(const selectedScope of scopes){const a=artifact(p,selectedScope);if(!a.value?.generation)continue;for(const name of a.names.filter(name=>name!=='Deep_Dive.md'||!a.value.artifactStatus||a.value.artifactStatus.deepDive==='complete')){const revision=name==='Deep_Dive.md'?(a.value.analysis?.materialRevision??a.value.materialRevision):a.value.materialRevision;if(p.lastMaterialDeletionRevision&&(revision??0)<p.lastMaterialDeletionRevision)continue;const text=await readFile(outputPath(dir,p,selectedScope,name),'utf8');chunks(text,4500).forEach((text,i)=>pool.push({source:name,scope:selectedScope,secondary:true,stale:name==='Deep_Dive.md'?analysisState(p,a.value).stale:stale(p,selectedScope),part:i+1,text}));}}
 let images=[],focusedEvidence=null;
 if(focus?.kind==='file')focusedEvidence={sourceId:focusFile.id,source:focusFile.name,scope:'whole PPT; selected original passages and material notes, not exhaustive full text'};
 if(focus?.kind==='page'&&focusFile.role==='ppt'){
  const file=p.files.find(f=>f.id===focus.sourceId),page=(await pptPages(dir,file)).find(p=>p.pageIndex===focus.pageIndex);if(!page)throw Error('页面不存在。');
  focusedEvidence={sourceId:file.id,source:file.name,pageIndex:page.pageIndex,text:pageText(page)};
  if(settings.visionEnabled){if(file.externalAnalysis){const visual=await pageCache.page(dir,file,settings,{origin:'http://127.0.0.1:'+server.address().port,index:page.pageIndex});images=['data:image/png;base64,'+visual.bytes.toString('base64')];focusedEvidence.visualCoverage='Shared full-page preview supplied; warnings: '+(visual.seed.warnings||[]).join('; ');}else{const visual=await pageImages(dir,file,page);images=visual.images;focusedEvidence.visualCoverage=visual.note;}}
 }
 let referenceEvidence=[];
 if(focusFile?.role==='reading'){
  const index=await readingIndex(p,dir),subset={...index,sources:index.sources.filter(s=>s.sourceId===focusFile.id),units:index.units.filter(u=>u.sourceId===focusFile.id&&(focus.kind!=='page'||u.pageIndex===focus.pageIndex))};
  if(!subset.units.length)throw Error('这页没有可用原文，请核对页码或补充解析。');referenceEvidence=searchReading(subset,[question]).map((e,i)=>({...e,cite:'R'+(i+1)}));const refs=await registerReadingReferences(dir,referenceEvidence.map(e=>e.reference));referenceEvidence=referenceEvidence.map(e=>({...e,reference:refs.get(e.reference)}));pool.length=0;for(const e of referenceEvidence)pool.push({source:e.source,sourceId:e.sourceId,pageIndex:e.pageIndex,printedPage:e.printedPage,cite:e.cite,text:e.text});focusedEvidence={sourceId:focusFile.id,source:focusFile.name,kind:focus.kind,pageIndex:focus.pageIndex,scope:'selected original passages from this reference only; not exhaustive reading'};
 }
 const terms=[...new Set(question.toLowerCase().match(/[a-z0-9]{2,}|[\u3400-\u9fff]/g)||[])];
 const ranked=pool.map((v,index)=>({...v,index,score:terms.reduce((n,t)=>n+v.text.toLowerCase().split(t).length-1,0)})).sort((a,b)=>b.score-a.score||a.index-b.index);
 const system=await skill('qa')+'\n\n'+await skill('terminology'),weeklyTerms=await weeklyTerminology(p,dir),focusKey=JSON.stringify(focus),history=(p.chat||[]).filter(e=>(!p.materialDeletedAt||e.at>=p.materialDeletedAt)&&(e.scope||'week')===scope&&JSON.stringify(e.focus||null)===focusKey).slice(-8);
 const rawBase={question,scope,focusedEvidence,weeklyTerminology:weeklyTerms,sourceNotes:!focusFile&&context.materialRevision===p.materialRevision?context.sourceNotes:[],history,coverage:{totalPassages:pool.length,selectedPassages:0,method:'lexical retrieval; scoped source notes plus selected passages',scope,materialsChanged:context.materialRevision!==p.materialRevision}};
 // The user's own notes in this scope, as their own field (docs/tasks/015-my-notes.md).
 const userNotes=useNotes?notesInput(p,notesForAsk(p,await notesOrNone(dir),scope,focus)):[];
 if(userNotes.length)Object.assign(rawBase,{userNotes,userNotesRule:USER_NOTES_RULE});
 const base=budgetObject({remaining:(sys,user)=>settings.contextChars-sys.length-user.length-3000},system,rawBase,{query:question,fields:['sourceNotes','history',...(userNotes.length?['userNotes']:[])]});
 let available=settings.contextChars-system.length-JSON.stringify(base).length-3000;if(available<1000)throw Error('本次问题或课程摘要过长，请提高上下文字符上限或缩小问题范围。');
 if(!pool.length&&!focusedEvidence)throw Error('请先生成预习或整理课堂，以便解析本周材料。');
 const selected=[];for(const v of ranked){const length=JSON.stringify(v).length;if(length<=available){selected.push(v);available-=length;}}
 base.coverage.selectedPassages=selected.length;let answer=await complete(settings,system,JSON.stringify({...base,passages:selected}),{images,...interaction,route:'qa'});interaction.signal?.throwIfAborted();if(referenceEvidence.length)answer=renderReadingCitations(answer,referenceEvidence.filter(e=>selected.some(p=>p.cite===e.cite)),p.id).text;
 const contextLabel=focusFile?(focus.kind==='page'?focusFile.name+' · 第 '+(focus.pageIndex+1)+' 页':focusFile.name+(focusFile.role==='reading'?' · 整篇参考文献':' · 整份课件')):scope==='week'?'本周课':scope==='preparation'?'本周教学材料':p.sessions.find(s=>s.id===scope)?.title;
 const metadata={scope,focus,contextLabel,at:new Date().toISOString(),requestId:randomUUID()};
 const messages=[{role:'user',text:question,...metadata},{role:'assistant',text:answer,...metadata,coverage:base.coverage}];
 await writeProject(p.id,latest=>({...latest,chat:[...(latest.chat||[]),...messages]}));
 return {answer,coverage:base.coverage,messages};
}
const respond=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
// Every week with its folder; weeks being deleted or committing material results are read later.
async function conceptWeeks(){
 const out=[];
 for(const p of await classes()){
  let dir;try{dir=classDir(p.id);}catch{continue;}
  const unavailable=p.weekDeletionPending?'整周课程正在删除':await materialCommitPending(dir)?'材料结果正在提交':null;
  out.push({project:p,dir,unavailable});
 }
 return out;
}
const conceptState=async()=>conceptIndex({data:DATA,weeks:await conceptWeeks(),courses:await listCourses(DATA)});
async function conceptRoute(req,res,url,[id,action,sub,subAction],method){
 if(!id){
  if(method==='GET'){let index=await conceptState();if((await seedFromGlossaries(DATA,index)).length)index=await conceptState();return respond(res,200,listView(index));}
  if(method==='POST'){const entry=await createEntry(DATA,await payload(req));return respond(res,200,entryWithStats(await conceptState(),entry.id));}
 }
 if(id==='relations'){
  if(!action&&method==='POST')return respond(res,200,await addRelation(DATA,await payload(req)));
  if(action&&sub==='delete'&&method==='POST')return respond(res,200,await deleteRelation(DATA,action,await payload(req)));
 }
 if(id==='week'&&action&&!sub&&method==='GET')return respond(res,200,weekView(await conceptState(),action));
 if(id==='course'&&action&&!sub&&method==='GET')return respond(res,200,courseView(await conceptState(),action));
 if(id&&!action&&method==='GET')return respond(res,200,entryView(await conceptState(),id));
 if(id&&method==='POST'){
  const b=await payload(req);
  if(action==='update'){await updateEntry(DATA,id,b);return respond(res,200,entryWithStats(await conceptState(),id));}
  if(action==='merge'){await mergeEntries(DATA,id,b.from);return respond(res,200,entryWithStats(await conceptState(),id));}
  if(action==='split'){const restored=await splitEntry(DATA,id,b.from);return respond(res,200,{restored:restored.id});}
  if(action==='hide')return respond(res,200,await setHidden(DATA,id,b.hit,b.hidden));
  if(action==='hits'&&!sub)return respond(res,200,await fileHit(DATA,await conceptState(),id,b.projectId,b.anchor));
  if(action==='hits'&&sub&&subAction==='delete')return respond(res,200,await deleteHit(DATA,id,sub,b));
  if(action==='delete')return respond(res,200,await deleteEntry(DATA,id,b));
 }
 if(id&&action==='delete-plan'&&method==='GET')return respond(res,200,await conceptDeletePlan(DATA,id));
 return respond(res,404,{error:'接口不存在。'});
}
async function body(req,limit=2*1024*1024){let size=0,parts=[];for await(const part of req){size+=part.length;if(size>limit)throw Error('文件过大。单文件上限 150 MB；文本请求上限 2 MB。');parts.push(part);}return Buffer.concat(parts);}
const payload=async req=>JSON.parse((await body(req)).toString('utf8')||'{}');
function validateSettings(s){validateModelRouting(s);
 normalizeConcurrency(s.acpConcurrency);normalizeConcurrency(s.chatgptConcurrency,PROVIDER_MAX['chatgpt-plan']);
 if(!['auto','powerpoint','libreoffice','manual'].includes(s.previewEngine))throw Error('无效预览转换方式。');
 if(typeof s.visionEnabled!=='boolean')throw Error('图片分析开关无效。');
 if(typeof s.structuredOutput!=='boolean')throw Error('结构化输出设置必须为布尔值。');
 if(s.acpTrace!==undefined&&typeof s.acpTrace!=='boolean')throw Error('保存 Antigravity 完整过程的设置必须为布尔值。');
 if(typeof s.fallbackEnabled!=='boolean')throw Error('备用模型开关无效。');
 if(s.fallbackEnabled&&!(s.modelRoutingVersion===2?s.fallbackProfileId:s.fallbackModel.trim()))throw Error('开启文献备用前请先选择备用模型。');
 for(const key of ['fallbackBaseUrl','fallbackApiKey','fallbackModel','parseBaseUrl','parseApiKey','parseModel','browserPath','baseUrl','apiKey','model','mineruExecutable','mineruUrl','mineruKey','mineruToken','mineruLanguage','libreOfficePath'])if(typeof s[key]!=='string')throw Error(`${key} 必须为文字。`);
 if(typeof s.compactPptImages!=='boolean')throw Error('课件传输图设置无效。');
 if(!Number.isInteger(s.parseConcurrency)||s.parseConcurrency<1||s.parseConcurrency>4)throw Error('材料解析并发数应为 1–4。');
 for(const key of ['baseUrl','parseBaseUrl','fallbackBaseUrl','mineruUrl'])if(s[key]){const u=new URL(s[key]);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('服务地址必须为 HTTP(S)，且不能在地址中嵌入凭据。');}
 for(const [key,min,max] of [['maxOutputTokens',1000,100000],['contextChars',20000,2000000],['chunkChars',1500,15000]])if(!Number.isInteger(s[key])||s[key]<min||s[key]>max)throw Error(`${key} 必须在 ${min}–${max} 之间。`);
 for(const key of ['uploadConcurrency','contextConcurrency'])if(!Number.isInteger(s[key])||s[key]<1||s[key]>8)throw Error(`${key} 必须为 1–8 的整数。`);
 if(!Array.isArray(s.mineruArgs)||s.mineruArgs.some(x=>typeof x!=='string'))throw Error('MinerU 参数应为 JSON 字符串数组。');
 if(!['cloud','cli','service'].includes(s.mineruMode))throw Error('无效 MinerU 模式。');
 if(!['vlm','pipeline'].includes(s.mineruModel))throw Error('无效 MinerU 模型。');
 if(!['max_completion_tokens','max_tokens'].includes(s.outputTokenField))throw Error('无效输出 token 参数。');
}
const server=http.createServer(async(req,res)=>{
 let releaseRequest;
 try{
  // This computer, or a phone/tablet through Tailscale Serve when allowed (lib/remote-access.mjs).
  const who=classifyRequest(req.headers,remoteAccess);
  if(!who.ok){if(who.rejected)lastRejected={...who.rejected,at:new Date().toISOString()};return respond(res,403,{error:who.error});}
  const host=req.headers.host;
  const url=new URL(req.url,`http://${host}`),parts=url.pathname.split('/').filter(Boolean),method=req.method;
  if(who.remote){const refusal=remoteRefusal(method,url.pathname);if(refusal)return respond(res,403,{error:refusal,remote:true});}
  if(url.pathname==='/api/remote-access'){
   if(method==='POST'){
    const next=validateRemote(normalizeRemote(await payload(req)));
    await saveSettings({...await config(),remoteAccess:next});remoteAccess=next;
    if(lastRejected&&next.logins.includes(lastRejected.login))lastRejected=null;
   }else if(method!=='GET')throw Error('无效操作。');
   return respond(res,200,{...remoteAccess,port:server.address().port,remote:who.remote,login:who.remote?who.login:'',lastRejected:who.remote?null:lastRejected});
  }
  if(url.pathname==='/api/usage'&&method==='GET')return respond(res,200,await usage.report(url.searchParams.get('period')??'week'));
  if(url.pathname==='/api/usage/reading'&&method==='POST')return respond(res,200,await usage.reading(await payload(req)));
  if(url.pathname==='/api/events'&&method==='GET'){
   res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
   res.write('retry: 3000\n\n');listeners.add(res);req.on('close',()=>listeners.delete(res));return;
  }
  if(parts[0]==='api'&&parts[1]==='parse-resource'&&method==='GET'){
   const resource=materialParser.resource(parts[2]);if(!resource)return respond(res,404,{error:'渲染资源已失效'});
   if(parts[3]==='native')return respond(res,200,resource.nativeParts);
   if(parts[3]!=='file')return respond(res,404,{error:'无效渲染资源'});
   res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(resource.bytes);
  }
  if(parts[0]==='api'&&parts[1]==='preview-font'&&parts.length===3&&method==='GET'){const bytes=await localFonts.bytes(parts[2]);res.writeHead(200,{'Content-Type':'font/ttf','Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'});return res.end(bytes);}
  if(url.pathname==='/api/ppt-skill'&&method==='GET'){res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="course-ppt-parser.zip"'});return res.end(await readFile(path.join(ROOT,'resources','course-ppt-parser.zip')));}
  if(url.pathname==='/api/chatgpt/status'&&method==='GET')return respond(res,200,await chatgptPlan.status());
  if(url.pathname==='/api/chatgpt/login'&&method==='POST')return respond(res,200,await chatgptPlan.start({reconsent:(await payload(req)).reconsent===true}));
  if(url.pathname==='/api/chatgpt/disconnect'&&method==='POST')return respond(res,200,await chatgptPlan.disconnect());
  if(url.pathname==='/api/chatgpt/models'&&method==='GET')return respond(res,200,await chatgptPlan.models());
  if(parts[0]==='api'&&['chatgpt','preview','prep'].includes(parts[1])&&parts[2]==='jobs'&&parts[3]){
   const jobs=parts[1]==='prep'?prepJobs:parts[1]==='preview'?previewJobs:chatgptBatchJobs.has(parts[3])?chatgptBatchJobs:chatgptJobs;
   if(method==='GET'&&parts.length===4)return respond(res,200,jobs.get(parts[3]));
   if(method==='POST'&&parts.length===5&&parts[4]==='cancel')return respond(res,200,jobs.cancel(parts[3]));
  }
  if(url.pathname==='/api/settings/editor'){
   const saved=await config();let s=migrateModelSettings(saved);
   if(method==='POST'){
    const b=await payload(req);
    if(b.section==='model'){
     const p=b.profile;if(!p?.id)throw Error('模型编号无效。');
     s.modelProfiles=mergeModelProfiles(s,{modelProfiles:[...s.modelProfiles.filter(x=>x.id!==p.id),p]});
     s.modelProfiles=shareConnection(s.modelProfiles,s.modelProfiles.find(x=>x.id===p.id),p);
     if(isAcpProvider(p.provider)&&b.acpPaths!==undefined)setAcpPaths(s,b.acpPaths);
    }
    // A program path typed before any model of that account is chosen (e.g. Claude's).
    else if(b.section==='acp-paths')setAcpPaths(s,b.acpPaths);
    // delete-model removes one model; delete-connection removes every model of an API connection.
    else if(b.section==='delete-model'||b.section==='delete-connection'){const gone=new Set(b.section==='delete-model'?[b.profileId]:s.modelProfiles.filter(p=>(!p.provider||p.provider==='api')&&connectionOf(p)===b.connectionId).map(p=>p.id));s.modelProfiles=s.modelProfiles.filter(p=>!gone.has(p.id));if(gone.has(s.defaultProfileId))s.defaultProfileId='';if(gone.has(s.fallbackProfileId)){s.fallbackProfileId='';s.fallbackEnabled=false;}for(const task of Object.keys(s.modelRoutes))if(gone.has(s.modelRoutes[task]))s.modelRoutes[task]='';}
    else {const allowed={models:['defaultProfileId'],routes:['modelRoutes','modelThinking','fallbackProfileId','fallbackEnabled'],mineru:['mineruToken','clearMineruToken','mineruLanguage','uploadConcurrency'],preview:['previewEngine','browserPath','libreOfficePath'],advanced:['contextConcurrency','parseConcurrency','acpConcurrency','chatgptConcurrency','compactPptImages','chunkChars','structuredOutput','acpTrace']}[b.section];if(!allowed)throw Error('无效设置分类。');s=mergeSettings(s,Object.fromEntries(allowed.filter(k=>Object.hasOwn(b,k)).map(k=>[k,b[k]])));}
    await saveSettings(s);
   }else if(method!=='GET')throw Error('无效设置操作。');
   const bundled=path.join(ROOT,'agy-acp-server','agy_acp_server.exe'),acpBundled=await access(bundled).then(()=>bundled,()=>'');
   // Claude Agent ACP shipped beside the app (claude-agent-acp\claude-agent-acp.exe with its claude.exe).
   const claudeDir=path.join(ROOT,'claude-agent-acp'),claudeExe=path.join(claudeDir,'claude-agent-acp.exe');
   const claudeBundled=await Promise.all([access(claudeExe),access(path.join(claudeDir,'claude.exe'))]).then(()=>claudeExe,()=>'');
   return respond(res,200,{...s,testCopy:TEST_COPY,acpBundled,claudeBundled,acpPaths:acpPathsForSettings(s),modelProfiles:publicProfiles(s),apiKey:undefined,parseApiKey:undefined,fallbackApiKey:undefined,mineruKey:undefined,mineruToken:undefined,hasMineruToken:!!s.mineruToken});
  }
  if(url.pathname==='/api/settings/acp-logout'&&method==='POST'){
   const input=await payload(req);
   if(input.confirm!==true)throw Error('请先确认退出共享的账号。');
   const settings=await config();
   // A saved model connection, or (signed in but no model chosen yet) the same account probe that sign-in uses.
   let selected=settings.modelProfiles.find(p=>isAcpProvider(p.provider)&&p.id===input.profileId);
   if(!selected&&input.profile&&typeof input.profile==='object'&&isAcpProvider(input.profile.provider)){validateModelRouting({modelProfiles:[input.profile],modelRoutes:{}});selected=input.profile;}
   if(!selected)throw Error('请先登录要退出的 Antigravity 或 Claude 账号。');
   const profile={...selected,acpExecutable:acpPathsForSettings(settings)[selected.acpEntry]||selected.acpExecutable};
   return respond(res,200,await acpAccount(()=>acpRuntime.run(profile,{action:'logout'})));
  }
  if(url.pathname==='/api/settings/model-test'&&method==='POST'){
   providerRequests.resume();   // a user action may try a paused provider again (lib/provider-limits.mjs)
   const b=await payload(req),saved=migrateModelSettings(await config());if(!['ai','text','json','vision','inspect','login'].includes(b.kind))throw Error('无效测试类型。');
   const profiles=mergeModelProfiles(saved,{modelProfiles:[b.profile]}),profile=profiles[0];
   const probe={...saved,acpPaths:undefined,modelProfiles:profiles,defaultProfileId:'',fallbackProfileId:'',modelRoutes:{qa:profile.id}};
   validateModelRouting(probe);
   const selected=resolveModel(probe,'qa');
   if(selected.provider==='chatgpt-plan'){
    if(!['ai','text','json','vision'].includes(b.kind))throw Error('请使用 ChatGPT 的独立登录和模型列表按钮。');
    return respond(res,202,{...chatgptJobs.start(async job=>{
     const interaction=modelJobInteraction(job,selected.model);
     const message=await testConnection(b.kind,selected,text=>interaction.status('testing',text),job.signal,interaction);
     return {message};
    }),transport:'chatgpt'});
   }
   if(isAcpProvider(selected.provider)){
    if(!['ai','text','json','vision','inspect','login'].includes(b.kind))throw Error('无效 ACP 测试类型。');
    if(['inspect','login'].includes(b.kind)){
     const job=await startAcpAccount(selected,b.kind);return respond(res,202,{...job,transport:'acp'});
    }
    const job=startAcpWorkflow(async options=>{
     let timing;
     const message=await testConnection(b.kind,selected,text=>options.onUpdate({sessionUpdate:'status',text},''),options.signal,{...options,onTiming:value=>{timing=value;}});
     return {message:message+(timing?' '+describeAcpTiming(timing)+'。':'')};
    });
    return respond(res,202,{...job,transport:'acp'});
   }
   if(!['ai','text','json','vision'].includes(b.kind))throw Error('API 连接不使用账号登录。');
   const job={id:randomUUID(),status:'running',stage:'准备测试',started:Date.now(),updated:Date.now(),limitSeconds:MODEL_TEST_SECONDS},controller=new AbortController();diagnostics.set(job.id,job);job.controller=controller;const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(MODEL_TEST_SECONDS*1000)]);
   testConnection(b.kind,{...selected,parseBaseUrl:selected.baseUrl,parseApiKey:selected.apiKey,parseModel:selected.model},async text=>{job.stage=text;job.updated=Date.now();},signal).then(message=>{job.status='success';job.message=message;}).catch(e=>{job.status='error';job.message=controller.signal.aborted?'\u6d4b\u8bd5\u5df2\u505c\u6b62\u3002':diagnosticError(e,signal,selected,'model');}).finally(()=>job.finished=Date.now());return respond(res,202,{...job,controller:undefined,transport:'api'});
  }
  if(parts[0]==='api'&&parts[1]==='settings'&&parts[2]==='test'&&parts[3]&&parts[4]==='cancel'&&method==='POST'){diagnostics.get(parts[3])?.controller?.abort();return respond(res,200,{ok:true});}
  // Where recent Antigravity requests spent their time (seconds per phase; no request or reply text).
  // Full Antigravity request logs (setting "保存 Antigravity 完整过程"): list, download one, clear all.
  if(url.pathname==='/api/acp/traces'&&method==='GET')return respond(res,200,{enabled:(await config()).acpTrace===true,...await listTraces()});
  if(parts[0]==='api'&&parts[1]==='acp'&&parts[2]==='traces'&&parts.length===4&&method==='GET'){
   const file=tracePath(decodeURIComponent(parts[3]));res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Content-Disposition':'attachment; filename="'+path.basename(file)+'"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(await readFile(file));
  }
  if(url.pathname==='/api/acp/traces-clear'&&method==='POST'){const b=await payload(req);if(b.confirm!==true)throw Error('请确认后再清除。');return respond(res,200,{deleted:await clearTraces()});}
  if(url.pathname==='/api/acp/timings'&&method==='GET')return respond(res,200,{timings:acpTimings});
  if(url.pathname==='/api/acp/connect'&&method==='POST'){
   providerRequests.resume();   // a user action may try a paused provider again (lib/provider-limits.mjs)
   const b=await payload(req);if(!['inspect','login','text','vision'].includes(b.action))throw Error('无效 ACP 操作。');
   const s=mergeSettings(await config(),b.settings||{});validateSettings(s);const profile=s.modelProfiles.find(p=>p.id===b.profileId&&isAcpProvider(p.provider));if(!profile)throw Error('请选择 ACP 连接。');
   const selected=resolveModel({...s,modelRoutes:{...s.modelRoutes,qa:profile.id}},'qa');
   if(['inspect','login'].includes(b.action))return respond(res,202,await startAcpAccount(selected,b.action));
   return respond(res,202,startAcpWorkflow(async options=>{
    const message=await testConnection(b.action==='vision'?'vision':'ai',selected,async text=>options.onUpdate({sessionUpdate:'status',text},''),options.signal,options);return {message};
   }));
  }
  if(parts[0]==='api'&&parts[1]==='acp'&&parts[2]==='jobs'&&parts[3]){
   if(method==='GET'&&parts.length===4)return respond(res,200,acpJobs.get(parts[3]));
   if(method==='POST'&&parts[4]==='cancel')return respond(res,200,acpJobs.cancel(parts[3]));
   if(method==='POST'&&parts[4]==='permission'){const b=await payload(req);return respond(res,200,acpJobs.decide(parts[3],b.permissionId,b.optionId));}
  }
  if(url.pathname==='/api/settings/test'&&method==='POST'){
   providerRequests.resume();   // a user action may try a paused provider again (lib/provider-limits.mjs)
   const b=await payload(req);if(!['ai','vision','fallback-vision','mineru','mineru-connection'].includes(b.kind))throw Error('无效测试类型。');
   let s=mergeSettings(await config(),b.settings||{});validateSettings(s);if(b.task){s=resolveModel(s,b.task);s={...s,parseBaseUrl:s.baseUrl,parseModel:s.model,parseApiKey:s.apiKey};}
   if(isAcpProvider(s.provider))throw Error('请使用 ACP 连接内的交互式测试按钮。');
   if((s.provider!=='chatgpt-plan'||b.kind.startsWith('mineru'))&&[...diagnostics.values()].some(j=>j.status==='running'))throw Error('已有连接测试正在进行，请等待结束。');
   for(const [id,j] of diagnostics)if(j.status!=='running')diagnostics.delete(id);
   const job={id:randomUUID(),kind:b.kind,status:'running',stage:'准备测试',started:Date.now(),updated:Date.now(),limitSeconds:b.kind==='mineru'?120:60};diagnostics.set(job.id,job);
   const signal=AbortSignal.timeout(job.limitSeconds*1000);
   testConnection(b.kind,s,async text=>{job.stage=text;job.updated=Date.now();},signal).then(message=>{job.status='success';job.message=message;}).catch(e=>{job.status='error';job.message=diagnosticError(e,signal,s);}).finally(()=>{job.finished=Date.now();});
   return respond(res,202,job);
  }
  if(parts[0]==='api'&&parts[1]==='settings'&&parts[2]==='test'&&parts[3]&&method==='GET'){const job=diagnostics.get(parts[3]);if(!job)return respond(res,404,{error:'测试记录不存在或服务已重启。'});return respond(res,200,job);}
  if(url.pathname==='/api/asr'&&method==='GET')return respond(res,200,await asr.status());
  if(url.pathname==='/api/asr/install'&&method==='POST'){asr.install(String((await payload(req)).id||''));return respond(res,202,await asr.status());}
  if(url.pathname==='/api/asr/default'&&method==='POST')return respond(res,200,await asr.setDefault(String((await payload(req)).model||'')));
  if(url.pathname==='/api/asr/install-cancel'&&method==='POST'){asr.cancelInstall(String((await payload(req)).id||''));return respond(res,200,await asr.status());}
  if(url.pathname==='/api/settings'){
   if(method==='GET'){const s=await config();return respond(res,200,{...s,modelProfiles:publicProfiles(s),apiKey:undefined,fallbackApiKey:undefined,hasFallbackApiKey:!!s.fallbackApiKey,parseApiKey:undefined,hasParseApiKey:!!s.parseApiKey,mineruKey:undefined,mineruToken:undefined,hasApiKey:!!s.apiKey,hasMineruKey:!!s.mineruKey,hasMineruToken:!!s.mineruToken});}
   if(method==='POST'){const input=await payload(req),s=mergeSettings(await config(),input);await saveSettings(s);return respond(res,200,{ok:true});}
  }
  // Global search across every week (card 026): local text only, no model calls, nothing written.
  if(url.pathname==='/api/search'&&method==='GET'){
   const limit=Number(url.searchParams.get('limit')||'');
   try{return respond(res,200,await searchAll({weeks:await conceptWeeks(),courses:await listCourses(DATA),query:url.searchParams.get('q')??'',group:url.searchParams.get('group')||null,limit:Number.isInteger(limit)&&limit>0?limit:undefined}));}
   catch(e){if(/搜索/.test(e.message))return respond(res,400,{error:e.message});throw e;}
  }
  if(url.pathname==='/api/courses'){
   if(method==='GET')return respond(res,200,{courses:await listCourses(DATA)});
   if(method==='POST'){const b=await payload(req);return respond(res,201,await createCourse(DATA,b.name));}
  }
  if(parts[0]==='api'&&parts[1]==='courses'&&parts[2]){
   const courseId=decodeURIComponent(parts[2]),action=parts[3];
   if(action==='rename'&&method==='POST'){const b=await payload(req);return respond(res,200,await renameCourse(DATA,courseId,b.name));}
   if(action==='delete-plan'&&method==='GET')return respond(res,200,await courseDeletePlan(DATA,courseId,await classes()));
   if(action==='delete'&&method==='POST'){const b=await payload(req);return respond(res,200,await deleteCourse(DATA,courseId,await classes(),{confirm:b.confirm}));}
  }
  if(parts[0]==='api'&&parts[1]==='concepts'){
   // Concept index across weeks and courses (docs/tasks/011-concept-index.md). Errors with a status (404) keep it.
   try{return await conceptRoute(req,res,url,parts.slice(2).map(decodeURIComponent),method);}catch(e){if(e.status)return respond(res,e.status,{error:e.message});throw e;}
  }
  if(url.pathname==='/api/projects'){
   if(method==='GET')return respond(res,200,await classes());
   if(method==='POST'){const b=await payload(req),place=b.courseId||b.week?checkPlacement({courseId:b.courseId,week:b.week},await listCourses(DATA),await classes()):{courseId:null,week:null},name=String(b.name||'').normalize('NFKC').replace(/[\x00-\x1f]/g,' ').trim().slice(0,100)||(place.week?'Week '+place.week:'Untitled'),id=`Week_${name.replace(/[^\w\-\u0080-\uffff]/g,'_')}_${randomUUID().slice(0,8)}`;const p={id,name,created:new Date().toISOString(),status:'idle',stage:'等待添加课程材料',files:[],bbText:'',revision:0,materialRevision:0,schemaVersion:2,sourceLayoutVersion:1,sessions:[],chat:[],...(place.courseId?{courseId:place.courseId}:{}),...(place.week?{week:place.week}:{})};for(const d of ['Source','Parsed','Output'])await mkdir(path.join(classDir(id),d),{recursive:true});await putClass(p);return respond(res,201,p);}
  }
  if(parts[0]==='api'&&parts[1]==='projects'&&parts[2]){
   const id=decodeURIComponent(parts[2]);
   if(method==='POST'&&parts[3]!=='ask')releaseRequest=await requestLocks.acquire(id);
   let p=await getClass(id);const dir=classDir(id),action=parts[3];
   const pendingMaterial=p.weekDeletionPending?null:await materialDeleteJournal(dir);
   if(pendingMaterial&&!action&&method==='GET')return respond(res,200,{...p,materialDeletionPending:{sourceId:pendingMaterial.sourceId,...pendingMaterial.summary}});
   if(pendingMaterial&&action&&!['material-delete','material-delete-plan','task-cancel','queue-cancel'].includes(action))throw Error('请先完成待清理的材料删除。');
   if(['reader','analysis','ask','output','transcript','reading-mentions','reading-reference-data','reading-reference-locate','reference-reader','reference-file'].includes(action)&&await materialCommitPending(dir))return respond(res,409,{error:'材料结果正在提交；若持续出现，请重启以恢复完整提交。'});
   if(['output','transcript','reader','reading-mentions'].includes(action)&&await json(path.join(dir,'.output-transaction.json'),null))return respond(res,409,{error:'结果正在提交；如果此提示持续出现，请重启软件完成恢复。'});
   if(!action&&method==='GET'){
    for(const job of readingJobs(id)){
     const file=p.files.find(file=>file.id===job.sourceId);
     if(file?.parseStatus==='running')file.progress=job.progress;
    }
    // Fingerprints of the materials, recomputed once after each material change (no model calls), so
    // Deep Dives can tell which material really changed (lib/workflow.mjs materialChanges).
    if(!p.weekDeletionPending&&await refreshMaterialInputs(p,dir)){const inputs=p.materialInputs;await writeProject(id,latest=>{if(latest&&latest.materialRevision===inputs.revision)latest.materialInputs=inputs;return latest;});}
    await Promise.all(p.files.map(async f=>{const kind=await pdfRepairSource(dir,f);if(kind)f.pdfRepairSource=kind;}));
    return respond(res,200,p);
   }
   if(p.weekDeletionPending&&!['week-delete','week-delete-plan'].includes(action))throw Error('整周课程尚未删除完成，请先继续删除。');
   // Old citation addresses (exported Markdown, copied links) open the cited paragraph in the app's reading page (card 025).
   if(action==='reading-reference'&&method==='GET'){const ref=url.searchParams.get('ref')||'';if(!/^[A-Za-z0-9_-]{1,1800}$/.test(ref))return respond(res,400,{error:'Reading 引用无效。'});res.writeHead(302,{'Location':'/#/w/'+encodeURIComponent(p.id)+'/read/cite/'+ref,'Cache-Control':'no-store'});return res.end();}
   if(action==='reading-reference-locate'&&method==='GET')return respond(res,200,await locateReadingReference(p,dir,url.searchParams.get('ref')));
   if(action==='reading-reference-data'&&method==='GET'){const data=await resolveReadingReference(p,dir,url.searchParams.get('ref'));const {file,...publicData}=data;return respond(res,200,publicData);}
   // 我的笔记 (docs/tasks/015-my-notes.md): the user's own words, stored in Notes/notes.json.
   if(action==='notes'){
    if(!parts[4]&&method==='GET')return respond(res,200,{notes:sortNotes(p,await readNotes(dir))});
    if(!parts[4]&&method==='POST')return respond(res,201,await createNote(p,dir,await payload(req)));
    const noteId=decodeURIComponent(parts[4]||'');
    if(noteId&&!parts[5]&&method==='POST')return respond(res,200,await editNote(dir,noteId,await payload(req)));
    if(noteId&&parts[5]==='delete'&&!parts[6]&&method==='POST')return respond(res,200,await deleteNote(dir,noteId,await payload(req)));
   }
   if(action==='notes-export'&&method==='GET'){
    const name=encodeURIComponent(p.name+' · 我的笔记.md').replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
    res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':"attachment; filename*=UTF-8''"+name,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    return res.end(notesMarkdown(p,await readNotes(dir)));
   }
   if(action==='stale-results'&&method==='GET'){const settings=await config();return respond(res,200,staleView(p,staleResults(await readPipelineCache(dir),route=>{const m=resolveModel(settings,route);return {tag:resultSettings(m),model:resultIdentity(m,{images:false})};})));}
   if(action==='week-delete-plan'&&method==='GET'){const pending=await weekJournal(DATA,id);return respond(res,200,pending?.summary||{...weekSummary(p),notes:(await notesOrNone(dir)).length});}
   if(action==='week-place'&&method==='POST'){const b=await payload(req),place=checkPlacement({courseId:b.courseId,week:b.week},await listCourses(DATA),await classes(),id);await writeProject(id,latest=>{if(!latest)return latest;for(const [k,v] of Object.entries(place)){if(v===null)delete latest[k];else latest[k]=v;}return latest;});return respond(res,200,await getClass(id));}
   if(action==='week-rename'&&method==='POST'){if(p.deletionPending)throw Error('请先完成课堂清理。');const b=await payload(req);return respond(res,200,await withPublication(id,()=>renameWeek(DATA,p,b.name,putClass)));}
   if(action==='week-delete'&&method==='POST'){assertDeletable(p);if(previews.busy(dir))throw Error('本周课件正在转换，请等待预览转换结束后再删除。');const b=await payload(req);if(b.confirm!==true)throw Error('请确认永久删除整周课程。');prepWork.cancelWeek(id);const result=await deleteWeek(DATA,p);projectWrites.delete(id);return respond(res,200,result);}
   if(p.deletionPending&&!['session-delete','session-delete-plan'].includes(action))throw Error('有课堂删除尚未完成，请先继续清理。');
   if(action==='material-delete-plan'&&method==='GET'){
    const sourceId=url.searchParams.get('source');
    if(pendingMaterial&&pendingMaterial.sourceId!==sourceId)throw Error('请先完成另一份材料的删除。');
    // My notes on this material are kept (shown as "原处已删除"); the plan says how many.
    return respond(res,200,{...(pendingMaterial?.summary||(await materialDeletionPlan(p,sourceId,dir)).summary),notes:(await notesOrNone(dir)).filter(n=>n.anchor.sourceId===sourceId).length});
   }
   if(action==='material-delete'&&method==='POST'){
    const b=await payload(req);
    if(b.confirm!==true)throw Error('请确认永久删除材料。');
    const plan=pendingMaterial||await materialDeletionPlan(p,b.sourceId,dir);
    assertDeletable(p,['material:'+b.sourceId,'output:reference:'+b.sourceId,...(plan.prunePreparation?['output:preparation']:[])]);
    if(previews.busy(dir))throw Error('本周课件正在转换，请等待预览转换结束。');
    if(await materialCommitPending(dir))throw Error('材料结果尚未提交完成，请重启软件完成恢复后再删除。');
    const removedBb=p.files.some(f=>f.id===b.sourceId&&f.role==='bb');
    const removed=syncWeekState(await withPublication(id,()=>processMaterial(dir,b.sourceId,'删除材料',()=>deleteMaterial(p,b.sourceId,dir,putClass,deletionOptions(p)))));
    // A deleted course-description text changes what the questions were found in.
    if(removedBb&&await prepWork.summary(p,dir).catch(()=>null))return respond(res,200,syncWeekState(await getClass(id)));
    return respond(res,200,removed);
   }
   if(['ppt-page-preview','chatgpt-ppt-page'].includes(action)&&method==='POST'){
    providerRequests.resume();   // a user action may try a paused provider again (lib/provider-limits.mjs)
    if(await materialCommitPending(dir))throw Error('材料结果正在提交，请稍后重试。');
    const b=await payload(req),file=p.files.find(item=>item.id===b.sourceId&&item.role==='ppt');
    if(!file||!Number.isSafeInteger(b.pageIndex)||b.pageIndex<0)throw Error('请先选择一页有效的课件。');
    const s=await config(),selected=resolveModel(s,'pptPreview');
    await checkModelConnections([selected]);
    if(selected.visionEnabled===false)throw Error('单页 PPT 试解析需要图片输入，请在该模型设置中启用或选择支持图片的模型。');
    const transport=selected.provider==='chatgpt-plan'?'chatgpt':isAcpProvider(selected.provider)?'acp':'preview';
    assertMaterialAvailable(dir,file.id);
     const work=async job=>{
      const interaction={...job,...modelJobInteraction(job,selected.model)};
       interaction.status('preparing','准备当前页原图和原生文本');
       const {seed,bytes,sourceHash:hash,renderKey,imageKey}=await pageCache.page(dir,file,s,{origin:url.origin,index:b.pageIndex,signal:job.signal});
       const input={page:b.pageIndex+1,source:file.name,nativeText:seed.nativeText||'',speakerNotes:seed.speakerNotes||'',hidden:!!seed.hidden,renderWarnings:seed.warnings||[],responseContract:PPT_CONTENT_SCHEMA};
       const raw=await complete(selected,(await doubtRules(ROOT))(await skill('ppt_learning')),JSON.stringify(input),{...interaction,route:'pptPreview',json:true,images:['data:image/png;base64,'+bytes.toString('base64')]});
       job.signal.throwIfAborted();
       const page=draftToPage(normalizePptDraft(parseJson(raw)),{fileName:file.name,format:path.extname(file.name).slice(1).toLowerCase(),sha256:hash},input);
       inspectRecognition(page,seed,renderKey,imageKey);
       return {message:'单页校验通过 · 试解析',page:readerPage(page,file,hash),warnings:page.uncertainties};
     };
     const job=transport==='acp'?startAcpWorkflow(work):transport==='chatgpt'?chatgptJobs.start(work):previewJobs.start(work);
     return respond(res,202,{id:job.id,transport,...(transport==='chatgpt'?{chatgptJobId:job.id}:{})});
   }
   if(action==='ai-parse'&&method==='POST'){
    const started=await submitTask(p,{...await payload(req),mode:'ai'});
    return respond(res,202,{started:true,...started});
   }
   if(action==='ai-parse-cancel'&&method==='POST'){
    const b=await payload(req),key='ai:'+b.sourceId;
    if(ACTIVE_STATUSES.has(taskRecord(p,key)?.status))await controlTask(p,key,'cancel');
    else materialParser.cancel(id,b.sourceId);
    return respond(res,200,{ok:true});
   }
   // Marks one hint of one page as checked against the original page (or undoes it). The hint
   // must be one the page actually has; the parse result itself is not changed. Other background
   // work (e.g. drawing original pages) does not block it: only this file's own counters change.
   // "知道了" for a failed or stopped task: kept on the task itself, so every device agrees. It
   // records which run was acknowledged; a later run that fails again shows up again.
   if(action==='task-dismiss'&&method==='POST'){
    const b=await payload(req),key=String(b.key||''),task=p.tasks?.[key];
    if(!task||!['error','partial','interrupted','cancelled'].includes(task.status))throw Error('只能确认失败或停止的任务。');
    await writeProject(id,latest=>{const t=latest.tasks?.[key];if(t)t.dismissed=taskRun(t);latest.revision=(latest.revision||0)+1;return latest;});
    return respond(res,200,{key,dismissed:taskRun(task)});
   }
   if(['task-cancel','task-pause','task-resume','queue-cancel','reference-cancel'].includes(action)&&method==='POST'){
    const b=await payload(req),key=action==='reference-cancel'?taskKey('reference',b.sourceId):b.key;
    if(typeof key!=='string'||!key)throw Error('无效任务键。');
    const task=taskRecord(p,key);
    if(action==='reference-cancel'&&(!task?.runId||task.runId!==b.runId))throw Error('翻译任务已变化，请刷新后再试。');
    if(action==='queue-cancel'&&task?.status!=='queued')throw Error('这个任务不在排队中。');
    const command=action==='task-resume'?'resume':action==='task-pause'?'pause':'cancel';
    const result=await controlTask(p,key,command);
    return respond(res,action==='queue-cancel'?200:202,action==='reference-cancel'?{}:result);
   }
   if(action==='hint-check'&&method==='POST'){
    if(p.weekDeletionPending)throw Error('本周正在删除。');const b=await payload(req),f=p.files.find(f=>f.id===b.sourceId&&f.aiParse);if(!f)throw Error('材料没有 AI 解析结果。');
    assertEditable(p,['material:'+f.id]);
    return await processMaterial(dir,f.id,'核对解析提示',async()=>{
    if(f.aiParse.status==='running')throw Error('这份材料正在解析，完成后再核对。');
    const checkpoint=await json(checkpointFile(dir,f),null),page=checkpoint?.pages?.find(x=>x?.page===Number(b.page)),exact=f.role==='ppt'&&exactPages(await previews.status(dir,f).catch(()=>null));
    if(!page||typeof b.hint!=='string'||!pageHints(page,{exact}).includes(b.hint))throw Error('这一页没有这条提示。');
    const checks=await setHintCheck(dir,f.id,page.page,b.hint,b.checked!==false);
    const summary=doubtSummary(checkpoint,f.role==='ppt',checks,{exact});
    await writeProject(id,latest=>{const g=latest.files?.find(x=>x.id===f.id);if(g?.aiParse)Object.assign(g.aiParse,summary);latest.revision=(latest.revision||0)+1;return latest;});
    return respond(res,200,{sourceId:f.id,page:page.page,checked:checks[String(page.page)]||[],hints:summary.hints});
    });
   }
   if(action==='ai-partial'&&method==='GET')return respond(res,200,await materialParser.partial(id,url.searchParams.get('source')));
   if(action==='ai-partial-import'&&method==='POST'){const b=await payload(req);if(b.confirm!==true)throw Error('请明确确认使用部分结果。');assertEditable(p,['material:'+b.sourceId]);await materialParser.acceptPartial(id,b.sourceId);return respond(res,200,await getClass(id));}
   if(action==='page-image'&&method==='GET'){
    const f=p.files.find(f=>f.id===url.searchParams.get('source')&&f.role==='ppt');if(!f)throw Error('请选择本周 PPT。');const value=url.searchParams.get('page');if(!/^\d+$/.test(value||''))throw Error('无效页码。');const index=Number(value)-1;
    const image=await pageCache.page(dir,f,await config(),{origin:url.origin,index});if(url.searchParams.has('hash')&&url.searchParams.get('hash')!==image.sourceHash)throw Error('原件已变化，请刷新后重新核对页面。');const outdated=await learningStaleFor(dir,f,image),etag='"'+image.renderKey+'-'+index+'"';const headers={'X-Render-Key':image.renderKey,'X-Learning-Stale':outdated?'1':'0','Cache-Control':'no-cache','ETag':etag,'X-Content-Type-Options':'nosniff','X-Preview-Warnings':encodeURIComponent((image.seed.warnings||[]).join('；'))};
    // The browser asks again each time a slide is shown; an unchanged slide is answered without the image.
    if(req.headers['if-none-match']===etag){res.writeHead(304,headers);return res.end();}
    res.writeHead(200,{...headers,'Content-Type':'image/png'});return res.end(image.bytes);
   }
   if(['page-cache-clear','ai-cache-clear'].includes(action)&&method==='POST'){
    const b=await payload(req);
    assertEditable(p,['material:'+b.sourceId]);
    return await processMaterial(dir,b.sourceId,action==='page-cache-clear'?'清理页图缓存':'清理 AI 缓存',async()=>{
     const f=p.files.find(f=>f.id===b.sourceId&&(action==='ai-cache-clear'||f.role==='ppt'));if(!f)throw Error('材料不存在。');
     await rm(path.join(dir,'.Cache',f.role==='ppt'?'Pages':'AI',f.id),{recursive:true,force:true});
     return respond(res,200,{ok:true});
    });
   }
   if(action==='audio-upload'&&method==='POST'){
    const session=p.sessions.find(s=>s.id===req.headers['x-session-id']);if(!session)throw Error('请选择录音所属课堂。');
    assertEditable(p,['session:'+session.id]);
    const result=await receiveAudio(req,p,session,dir,decodeURIComponent(req.headers['x-file-name']||''));if(!p.files.some(f=>f.id===result.file.id))p.files.push(result.file);
    const srt=p.files.find(f=>f.id===session.srtId&&f.sessionId===session.id&&f.role==='srt');session.audio={fileId:result.file.id,srtId:srt?.id||null,srtHash:srt?digest(await readFile(sourcePath(dir,srt.stored))):null,offsetMs:0};
    p.lastUpload={kind:result.kind,name:result.file.name};p.revision++;await putClass(p);
    // Recognition progress of a recording that is no longer this class's is not needed any more.
    const asrDir=path.join(dir,'Parsed','asr',session.id);
    for(const name of await readdir(asrDir).catch(()=>[]))if(name!==result.file.id)await rm(path.join(asrDir,name),{recursive:true,force:true});
    return respond(res,201,p);
   }
   if(action==='audio'&&['GET','HEAD'].includes(method)){const file=p.files.find(f=>f.id===url.searchParams.get('id')&&f.role==='audio');if(!file)throw Error('录音不存在。');return await serveAudio(req,res,dir,file);}
   if(action==='session-srt'&&method==='POST'){
    const b=await payload(req),session=p.sessions.find(s=>s.id===b.sessionId),file=p.files.find(f=>f.id===b.fileId&&f.role==='srt'&&f.sessionId===session?.id);
    if(!file)throw Error('这节课没有这份字幕。');
    assertEditable(p,['session:'+session.id]);
    if(session.srtId!==file.id){useSubtitles(session,file,digest(await readFile(sourcePath(dir,file.stored))));p.revision++;}
    const gone=dropVersions(p,session,prunable(p.files,session,await scriptSrtId(dir,session)));if(gone.length)p.revision++;
    await putClass(p);await unlinkVersions(dir,p,gone);return respond(res,200,p);
   }
   // Recognised subtitle versions can be deleted in two steps; uploaded ones are originals (card 024).
   if(action==='subtitle-delete-plan'&&method==='GET'){
    const file=p.files.find(f=>f.id===url.searchParams.get('file')&&f.role==='srt'),session=p.sessions.find(s=>s.id===file?.sessionId);
    if(!file||!session)throw Error('这节课没有这份字幕。');
    return respond(res,200,deletePlan(p.files,session,file,await scriptSrtId(dir,session)));
   }
   if(action==='subtitle-delete'&&method==='POST'){
    const b=await payload(req),file=p.files.find(f=>f.id===b.fileId&&f.role==='srt'),session=p.sessions.find(s=>s.id===file?.sessionId);
    if(!file||!session)throw Error('这节课没有这份字幕。');
    assertEditable(p,['session:'+session.id]);
    const plan=deletePlan(p.files,session,file,await scriptSrtId(dir,session));
    if(!plan.deletable)throw Error(plan.reason);
    if(b.confirm!==true)throw Error('删除前请先确认。');
    const gone=dropVersions(p,session,[file]);p.revision++;await putClass(p);await unlinkVersions(dir,p,gone);
    return respond(res,200,p);
   }
   if(action==='subtitle-export'&&method==='GET'){
    const file=p.files.find(f=>f.id===url.searchParams.get('id')&&f.role==='srt');if(!file)throw Error('字幕不存在。');
    const out=exportSubtitles(await readFile(sourcePath(dir,file.stored),'utf8'),url.searchParams.get('format')||'srt'),name=file.name.replace(/\.srt$/i,'')+out.ext;
    res.writeHead(200,{'Content-Type':out.mime,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(name)}`,'Cache-Control':'private, no-store'});return res.end(out.body);
   }
   if(action==='audio-binding'&&method==='POST'){
    const b=await payload(req),session=p.sessions.find(s=>s.id===b.sessionId);if(!session?.audio||!p.files.some(f=>f.id===session.audio.fileId&&f.sessionId===session.id&&f.role==='audio'))throw Error('本节课尚未上传录音。');
    assertEditable(p,['session:'+session.id]);
    if(b.offsetMs!==undefined){if(!Number.isFinite(b.offsetMs)||Math.abs(b.offsetMs)>86400000)throw Error('时间偏移应在正负 24 小时以内。');session.audio.offsetMs=Math.round(b.offsetMs);}
    if(b.bindCurrent===true){const f=p.files.find(f=>f.id===session.srtId&&f.sessionId===session.id&&f.role==='srt');if(!f)throw Error('请先上传本节字幕。');session.audio.srtId=f.id;session.audio.srtHash=digest(await readFile(sourcePath(dir,f.stored)));}
    p.revision++;await putClass(p);return respond(res,200,p);
   }
   if(action==='transcript'&&method==='GET'){
    const session=p.sessions.find(s=>s.id===url.searchParams.get('session'));if(!session)throw Error('课堂不存在。');const generation=url.searchParams.get('version')||session.generation;
    if(!generation||generation!==session.generation)throw Error('没有这个讲稿版本。');
    try{const timeline=await loadTranscript(dir,session,p.files,generation),file=p.files.find(f=>f.id===session.audio?.fileId&&f.sessionId===session.id&&f.role==='audio');return respond(res,200,{available:true,...timeline,audio:file?{...session.audio,name:file.name,url:`/api/projects/${encodeURIComponent(id)}/audio?id=${encodeURIComponent(file.id)}`,matched:session.audio.srtId===timeline.srtId&&session.audio.srtHash===timeline.srtHash}:null});}catch(e){return respond(res,200,{available:false,message:e.message});}
   }
   // References named or read aloud in a class transcript (card 031): found locally, never by a model.
   if(action==='reading-mentions'&&method==='GET'){
    const session=p.sessions.find(s=>s.id===url.searchParams.get('session'));if(!session)throw Error('课堂不存在。');
    const others=[];
    if(p.courseId)for(const o of await classes()){
     if(o.id===p.id||o.courseId!==p.courseId||o.deletionPending||o.weekDeletionPending)continue;
     const d=classDir(o.id);if(await materialCommitPending(d)||await materialDeleteJournal(d))continue;others.push({project:o,dir:d});
    }
    return respond(res,200,{mentions:await transcriptMentions({project:p,dir,session,others})});
   }
   if(prepRoutes.includes(action)){
    if(p.deletionPending||p.weekDeletionPending)throw Error('这一周正在清理，请稍后再试。');
    if(await handlePrep(prepWork,{action,method,p,dir,url,res,respond,payload:()=>payload(req)}))return;
   }
   if(action==='bb'&&method==='POST'){const b=await payload(req);if(typeof b.text!=='string')throw Error('课程介绍应为文字。');if(b.text===(p.bbText??''))return respond(res,200,p);assertEditable(p,['bb']);p.bbText=b.text;p.revision++;p.materialRevision++;await atomic(path.join(dir,'Source','BB_Info.md'),b.text);await putClass(p);await prepWork.summary(p,dir);return respond(res,200,await getClass(id));}
   if(action==='upload'&&method==='POST'){
    const name=originalName(decodeURIComponent(req.headers['x-file-name']||'')),role=req.headers['x-file-role'];
    const allowed={bb:['.md','.txt','.pdf'],ppt:['.ppt','.pptx','.pdf'],reading:['.pdf'],srt:['.srt']};if(!allowed[role]?.includes(path.extname(name).toLowerCase()))throw Error('材料类型与扩展名不匹配。');
    let session;if(role==='srt'){const sid=req.headers['x-session-id'];session=sid?p.sessions.find(s=>s.id===sid):addSession(p,{});if(!session)throw Error('请先添加或选择课堂记录。');assertEditable(p,['session:'+session.id]);}
    const bytes=await body(req,150*1024*1024);if(!bytes.length)throw Error('不能上传空文件。');if(role==='srt')parseSrt(bytes.toString('utf8'));
    const placed=await storeSource(p,dir,{name,role,session,bytes});p.lastUpload={kind:placed.kind,name:placed.name,requestedName:name};
    if(placed.existing){if(session&&session.srtId!==placed.existing.id){session.srtId=placed.existing.id;session.revision++;p.revision++;if(session.audio&&!session.audio.srtId){session.audio.srtId=placed.existing.id;session.audio.srtHash=digest(bytes);}}await putClass(p);return respond(res,201,p);}
    const fid=randomUUID(),f={id:fid,name:placed.name,originalName:name,stored:placed.stored,sha256:placed.sha256,role,...(session?{sessionId:session.id}:{}),size:bytes.length,parseStatus:role==='ppt'?'awaiting-json':role==='reading'||role==='bb'&&/\.pdf$/i.test(name)?'pending':'ready'};p.files.push(f);p.revision++;if(session){session.srtId=fid;session.revision++;if(session.audio&&!session.audio.srtId){session.audio.srtId=fid;session.audio.srtHash=digest(bytes);}}else p.materialRevision++;await putClass(p);
    if(role==='ppt')startSlides(dir,f,await config());if(role==='bb'){await prepWork.summary(p,dir);return respond(res,201,await getClass(id));}return respond(res,201,p);
   }
   if(action==='parsed'&&method==='POST'){
    const f=p.files.find(f=>f.id===url.searchParams.get('source'));if(!f||!(['ppt','reading'].includes(f.role)||f.role==='bb'&&/\.pdf$/i.test(f.name)))throw Error('请选择原始 PPT、Reading 或 BB PDF。');
    assertEditable(p,['material:'+f.id]);
    return await processMaterial(dir,f.id,'导入解析结果',async()=>{
    const text=(await body(req,30*1024*1024)).toString('utf8').replace(/^\uFEFF/,'');if(!text.trim())throw Error('导入内容不能为空。');const source={id:f.id,name:f.name,role:f.role};let doc;
    if(req.headers['x-parse-format']==='json'){
     let report;try{report=JSON.parse(text);}catch{throw Error('解析文件不是合法 JSON，请重新导出完整 JSON。');}
     if(report?.schema===PPT_SCHEMA){
      const original=await readFile(path.join(dir,'Source',f.stored)),expected=contentHash(original);doc=externalPptDocument(report,source,expected);
      if(report.source.format!==path.extname(f.name).slice(1).toLowerCase())throw Error('PPT 解析报告的原始文件格式与上传原件不符。');
      if(/\.pptx$/i.test(f.name)){const count=pptxSlideCount(original);if(count!==doc.pageCount)throw Error('PPT 解析 JSON 页数与原始 PPTX 幻灯片数量不符，请检查是否遗漏隐藏页或空白页。');}
      if(/\.pdf$/i.test(f.name)&&(await pdfInfo(original)).pages!==doc.pageCount)throw Error('PPT 解析 JSON 页数与课件 PDF 页数不符，请检查是否漏页。');
      const rawPath=f.id+'/ppt_analysis_'+contentHash(text).slice(0,16)+'.json';await save(path.join(dir,'Parsed',rawPath),report);doc.rawReport=rawPath;
     }else if(Array.isArray(report))doc=contentListDocument(report,source);
     else throw Error('请选择 course-ppt-parser 生成的完整 PPT JSON，或原生 MinerU content_list 数组；不支持其他 JSON 格式。');
    }else doc=manualDocument(text,source);
    if(doc.provenance!=='external-ppt-skill')doc.provenance='manual-import';
    await save(path.join(dir,'Parsed',f.id,'blocks.json'),doc);await forgetMaterialCache(dir,f.id);
    f.parsed=f.id+'/blocks.json';f.parsedAt=new Date().toISOString();f.parseStatus='manual';f.importSummary=doc.externalPpt?.summary;f.externalAnalysis=doc.rawReport;f.progress=doc.externalPpt?`AI 解析已收录 · ${f.importSummary.pages} 页 · 记录整页查看 ${f.importSummary.viewed} 页 · 待核查 ${f.importSummary.incomplete} 页`:'补充解析已收录';delete f.error;p.revision++;p.materialRevision++;await putClass(p);return respond(res,200,p);
    });
   }
   if(action==='analysis'&&method==='GET'){
    const f=p.files.find(f=>f.id===url.searchParams.get('source'));if(!f?.externalAnalysis)throw Error('尚未导入完整 PPT 分析 JSON。');const text=await readFile(path.join(dir,'Parsed',f.externalAnalysis),'utf8');res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(f.name+'_PPT_Analysis.json')}`});return res.end(text);
   }
   if(['preview','preview-pdf','preview-clear','preview-status','preview-file','preview-source','reader'].includes(action)){
    const f=p.files.find(f=>f.id===url.searchParams.get('source')&&f.role==='ppt');if(!f)throw Error('请选择本周 PPT 课件。');
    if(action==='preview-source'&&method==='GET'){if(!/\.pptx$/i.test(f.name))throw Error('浏览器预览仅支持 PPTX。');const bytes=await readFile(sourcePath(dir,f.stored));res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.presentationml.presentation','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(bytes);}
    if(action==='preview'&&method==='POST'){const b=await payload(req);if(b.force===true)assertEditable(p,['material:'+f.id]);return respond(res,202,await previews.ensure(dir,f,await config(),{force:b.force===true}));}
    if(action==='preview-status'&&method==='GET')return respond(res,200,await previews.status(dir,f));
    if(action==='preview-pdf'&&method==='POST'){assertEditable(p,['material:'+f.id]);return respond(res,200,await previews.associate(dir,f,await body(req,150*1024*1024)));}
    if(action==='preview-clear'&&method==='POST'){assertEditable(p,['material:'+f.id]);return respond(res,200,await previews.clear(dir,f));}
    if(action==='preview-file'&&method==='GET'){const result=await previews.pdf(dir,f);res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(result.bytes);}
    if(action==='reader'&&method==='GET'){
     const version=url.searchParams.get('version'),a=p.preparation;if(version&&version!==a?.generation)throw Error('无效预习历史版本。');
     const generation=version||a?.generation;let reader=generation?await json(outputPath(dir,p,'preparation','PPT_Reader.json'),null):null;if(!reader&&generation){try{reader=await legacyReading(await readFile(outputPath(dir,p,'preparation','PPT_Bilingual_Guide.md'),'utf8'),p.files.filter(f=>f.role==='ppt'));}catch(e){if(e.code!=='ENOENT')throw e;}}
     const sourceHash=contentHash(await readFile(sourcePath(dir,f.stored))),parsedDoc=f.parsed?await json(path.join(dir,'Parsed',f.parsed),null):null,reportChanged=!!parsedDoc?.externalPpt?.originalSource?.sha256&&parsedDoc.externalPpt.originalSource.sha256.toLowerCase()!==sourceHash;let pages=reader?.pages.filter(page=>page.sourceId===f.id),learningReady=false;
     if(f.externalAnalysis&&(!pages?.length||a?.materialRevision!==p.materialRevision)){
      const report=await json(path.join(dir,'Parsed',f.externalAnalysis),null);if(report?.learningSchema===LEARNING_SCHEMA&&report.source.sha256===sourceHash){learningReady=true;pages=report.pages.map(page=>page.learning?readerPage(page,f,sourceHash):({sourceId:f.id,source:f.name,pageIndex:page.page-1,sourceHash,paragraphs:[],closeReading:'本页尚未完成识别与学习，请补全失败页。',inspection:page.inspection}));}
     }
     // Pages from the file's own page-by-page guide (learningReady) were made from this very original
     // (checked by hash above); finishing them raises the week's material revision, so comparing with
     // the older whole-week guide would call them outdated again forever. Only the original counts.
     if(!pages?.length)pages=f.parsed?(await pptPages(dir,f)).map(page=>({sourceId:f.id,source:f.name,pageIndex:page.pageIndex,paragraphs:bodyParagraphs(page).map(english=>({english,chinese:''})),closeReading:'',inspection:page.externalInspection})):[];
     startSlides(dir,f,await config());const slideState=await previews.status(dir,f),drawnBy=slideEngine(slideState,f),exact=exactPages(slideState);
     let renderKey=null,images=null,previewIssue='';try{images=await pageCache.describe(dir,f,await config());renderKey=images.renderKey;}catch(e){previewIssue=e.message;}
     // A page's guide is outdated only when the picture it was made from changed (lib/ppt-quality.mjs sameImages):
     // not when Edge updates or the drawing code changes while the pages are drawn by PowerPoint or from a PDF.
     // Pages saved before imageKey existed are judged by the drawing basis their guide recorded.
     let savedBasis;const basisOf=async()=>savedBasis??=(f.externalAnalysis?(await json(path.join(dir,'Parsed',f.externalAnalysis),null))?.parser?.renderBasis:null)||null;
     const outdated=async page=>{if(!(page.closeReading||page.paragraphs?.some(p=>p.chinese)))return false;if(!page.renderKey&&!page.imageKey)return true;if(!images)return page.renderKey!==renderKey;
      if(page.imageKey||page.renderKey===renderKey||!images.exact)return !sameImages({imageKey:page.imageKey,renderKey:page.renderKey},images);
      return !sameImages({renderKey:page.renderKey,renderBasis:await basisOf(),sourceHash:page.sourceHash},images);};
     pages=await Promise.all(pages.map(async page=>({...page,closeReading:compactCoursewareCitations(page.closeReading||'',p.files),learningStale:await outdated(page)})));
     // Each page's hints (doubts from parsing) and whether the reader has checked them; file-wide notes once.
     const checkpoint=f.aiParse?await json(checkpointFile(dir,f),null):null,checks=checkpoint?await readHintChecks(dir,f.id):{};
     if(checkpoint)pages=pages.map(page=>{const own=checkpoint.pages?.find(x=>x?.page===page.pageIndex+1),done=checks[String(page.pageIndex+1)]||[];return own?{...page,hints:pageHints(own,{exact}).map(text=>({text,checked:done.includes(text)}))}:page;});
     const notes=checkpoint?deckNotes(checkpoint,{exact}):[];
     // Counts shown on the overview follow the same rule: recount once the slides are drawn exactly.
     if(checkpoint&&f.aiParse&&f.aiParse.status!=='running'){const summary=doubtSummary(checkpoint,true,checks,{exact});if(summary.hints!==f.aiParse.hints||JSON.stringify(summary.notes)!==JSON.stringify(f.aiParse.notes||[]))await writeProject(id,latest=>{const g=latest.files?.find(x=>x.id===f.id);if(g?.aiParse&&g.aiParse.status!=='running')Object.assign(g.aiParse,{hints:summary.hints,notes:summary.notes});latest.revision=(latest.revision||0)+1;return latest;});}
     return respond(res,200,{sourceId:f.id,source:f.name,sourceHash,renderKey,previewIssue,drawnBy,review:f.aiParse?.review||null,notes,learningStale:pages.some(page=>page.learningStale),nativePageCount:/\.pptx$/i.test(f.name)?pptxSlideCount(await readFile(sourcePath(dir,f.stored))):undefined,generation,legacy:!!reader?.legacy||!!generation&&!reader,generated:learningReady||!!reader?.pages.some(page=>page.sourceId===f.id),stale:reportChanged||!learningReady&&!!a&&(a.materialRevision!==p.materialRevision||pages.some(page=>page.sourceHash&&page.sourceHash!==sourceHash)),sourceChanged:reportChanged||pages.some(page=>page.sourceHash&&page.sourceHash!==sourceHash),pages});
    }
   }
   if(action==='session-delete-plan'&&method==='GET'){const sessionId=url.searchParams.get('session');return respond(res,200,{...(await deletionPlan(p,sessionId,dir)).summary,notes:(await notesOrNone(dir)).filter(n=>n.anchor.sessionId===sessionId).length});}
   if(action==='session-rename'&&method==='POST'){if(asking.has(id))throw Error('请等待本周问答完成后再重命名课堂。');const b=await payload(req);return respond(res,200,await withPublication(id,()=>renameSession(p,b.sessionId,b.title,dir,project=>putClass(project,{replaceChat:true}))));}
   if(action==='session-delete'&&method==='POST'){
    const b=await payload(req);if(b.confirm!==true)throw Error('请确认删除范围。');
    assertDeletable(p,['session:'+b.sessionId,'output:script:'+b.sessionId,'output:analysis:'+b.sessionId,'output:week']);
    return respond(res,200,await withPublication(id,()=>deleteSession(p,b.sessionId,dir,project=>putClass(project,{replaceChat:true}),deletionOptions(p))));
   }
   if(action==='sessions'&&method==='POST'){const session=addSession(p,await payload(req));await putClass(p);return respond(res,201,{project:p,session});}
   if(action==='preview-fonts'&&method==='GET'){const f=p.files.find(f=>f.id===(url.searchParams.get('source')||url.searchParams.get('id'))&&f.role==='ppt');if(!f||!/^.*\.pptx$/i.test(f.name))throw Error('请选择 PPTX 课件。');const names=presentationFonts(await readFile(sourcePath(dir,f.stored)));return respond(res,200,await localFonts.manifest(names));}
   if(action==='process'&&method==='POST'){
    const input=await payload(req);
    if(input.mode==='ai')throw Error('请使用 AI 解析接口。');
    return respond(res,202,await submitTask(p,input));
   }
   if(action==='ask'&&method==='POST'){
    providerRequests.resume();   // a user action may try a paused provider again (lib/provider-limits.mjs)
    const b=await payload(req);
    if(typeof b.question!=='string'||!b.question.trim()||b.question.length>10000)throw Error('问题应为 1–10000 字符。');
    p=await getClass(id);
    if(requestLocks.busy(id)||p.deletionPending||p.weekDeletionPending)throw Error('课程正在保存或清理，请稍后提问。');
    const scope=b.scope||'week',focus=validFocus(p,scope,b.focus||null),key=JSON.stringify([scope,focus]),useNotes=b.useNotes!==false;
    const pending=asking.get(id)||new Set();
    if(pending.has(key))throw Error('这个对话正在回答，请稍候。');
    asking.set(id,pending);pending.add(key);
    const settings=await config(),selected=resolveModel(settings,'qa');
    if(selected.provider==='chatgpt-plan'){
     try{
      const job=chatgptJobs.start(async job=>{
       try{return await ask(p,b.question,settings,{scope,focus,useNotes,...modelJobInteraction(job,selected.model)});}
       finally{pending.delete(key);if(!pending.size)asking.delete(id);}
      });
      return respond(res,202,{chatgptJobId:job.id});
     }catch(error){pending.delete(key);if(!pending.size)asking.delete(id);throw error;}
    }
    if(isAcpProvider(selected.provider)){
     try{
      const job=startAcpWorkflow(async interaction=>{try{return await ask(p,b.question,settings,{scope,focus,useNotes,...interaction});}finally{pending.delete(key);if(!pending.size)asking.delete(id);}});
      return respond(res,202,{acpJobId:job.id});
     }catch(error){pending.delete(key);if(!pending.size)asking.delete(id);throw error;}
    }
    try{return respond(res,200,await ask(p,b.question,settings,{scope,focus,useNotes}));}
    finally{pending.delete(key);if(!pending.size)asking.delete(id);}
   }
   if(action==='output'&&method==='GET'){
    let name=url.searchParams.get('name'),scope=url.searchParams.get('scope');
    if(!scope){const session=p.sessions.find(s=>s.generation===p.generation);if(!session)throw Error('输出尚未生成。');scope=session.id;}
    if(scope==='week'&&name==='Deep_Dive.md')name='Weekly_Deep_Dive.md';
    const a=artifact(p,scope);if(name==='Deep_Dive.md'&&!analysisState(p,a.value).available)throw Error('本节 Deep Dive 尚未生成，请到 Deep Dive 页面单独生成。');if(!a.names.includes(name))throw Error('无效输出文档。');
    const version=url.searchParams.get('version'),currentVersion=name==='Deep_Dive.md'?a.value?.analysis?.generation||a.value?.generation:a.value?.generation;if(version&&version!==currentVersion)throw Error('仅提供当前结果，请刷新页面。');
    const reference=name==='Bilingual.md'&&scope.startsWith('reference:')?p.files.find(f=>f.id===scope.slice(10)&&f.role==='reading'):null;
    let text;
    if(reference){const task=taskRecord(p,taskKey('reference',reference.id));const {source,paragraphs,summary}=await referenceProgress(p,reference,dir,{includeCheckpoint:task?.status!=='cancelled'&&task?.status!=='paused'});if(!summary.completed&&!summary.blocked)throw Error('输出尚未生成。');text=referenceMarkdown(reference,source,paragraphs);}
    else{if(!a.value?.generation)throw Error('输出尚未生成。');text=titledOutput(await readFile(outputPath(dir,p,scope,name),'utf8'),p,p.sessions.find(s=>s.id===scope),name);if(name==='PPT_Bilingual_Guide.md')text=compactCoursewareGuide(text,p.files);}
    res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Cache-Control':'no-store',...(url.searchParams.has('download')?{'Content-Disposition':(reference?"attachment; filename*=UTF-8''"+encodeURIComponent(reference.name.replace(/\.[^.]+$/,'')+'_Bilingual.md'):`attachment; filename="${name}"`)}:{})});return res.end(text);
   }
   if(action==='material-role'&&method==='POST'){
    const b=await payload(req),f=p.files.find(f=>f.id===b.sourceId&&!['srt','audio'].includes(f.role));if(!f||!['ppt','reading','bb'].includes(b.role))throw Error('无效材料用途。');
    assertEditable(p,['material:'+f.id]);
    return await processMaterial(dir,f.id,'更改材料用途',async()=>{
     if(b.role!=='bb'&&!/\.(pdf|pptx?)$/i.test(f.name))throw Error('课件和参考文献需要 PDF/PPT 文件。');
     if(f.role!==b.role){await forgetMaterialCache(dir,f.id);f.role=b.role;p.materialRevision++;p.revision++;await putClass(p);}
     return respond(res,200,p);
    });
   }
   if(action==='reference-reader'&&method==='GET'){
    const f=p.files.find(f=>f.id===url.searchParams.get('source')&&f.role==='reading');if(!f)throw Error('参考文献不存在。');
    const task=p.tasks?.[taskKey('reference',f.id)],settings=await config();
    const {source,paragraphs,pageOrigins,reusableOcrPages,pageBreakChecks,summary,stale,sourceChanged,needsReparse,reader}=await referenceProgress(p,f,dir,{includeCheckpoint:task?.status!=='cancelled'&&task?.status!=='paused'}),glossary=await readReferenceTerms(dir,f.id,source);
    const needsPublish=summary.completed>0&&summary.completed===summary.total&&(!reader||reader.summary?.blocked>0);
    return respond(res,200,{sourceId:f.id,source:f.name,pageOrigins,reusableOcrPages,sourceWarnings:{missingPages:source.parserCoverage?.missing||[],uncertaintyCount:source.uncertainties?.length||0},filtered:{...(source.hiddenReasons||{}),restored:source.restoredBlocks||0,furniture:source.furnitureBlocks||0},pdf:/\.pdf$/i.test(f.name),generated:summary.completed>0||summary.blocked>0,stale,sourceChanged,needsReparse,needsPublish,pageBreakChecks:pageBreakChecks.length,paragraphs,summary,terminology:glossary?{terms:glossary.terms,status:glossary.status,error:glossary.error,current:glossary.current}:null,taskStatus:task?.status,taskError:task?.error,models:settings.modelProfiles.map(({id,name,model})=>({id,name,model}))});
   }
   if(action==='reference-file'&&['GET','HEAD'].includes(method)){
    const f=p.files.find(f=>f.id===url.searchParams.get('source')&&f.role==='reading');if(!f)throw Error('参考文献不存在。');return serveLocalFile(req,res,dir,f,{mime:/\.pdf$/i.test(f.name)?'application/pdf':'application/octet-stream'});
   }
   if(action==='source'&&method==='GET'){const f=p.files.find(f=>f.id===url.searchParams.get('id'));if(!f)throw Error('原文件不存在。');if(f.role==='audio')return await serveAudio(req,res,dir,f,true);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`});return res.end(await readFile(path.join(dir,'Source',f.stored)));}
  }
  if(method==='GET'&&['/vendor/pdfjs/','/vendor/pptx-renderer/'].some(prefix=>url.pathname.startsWith(prefix))){
   const root=path.join(ROOT,'public','vendor'),relative=decodeURIComponent(url.pathname.slice('/vendor/'.length)),target=path.resolve(root,relative),checked=path.relative(root,target);if(!checked||checked.startsWith('..')||path.isAbsolute(checked))throw Error('无效资源路径。');const bytes=await readFile(target);res.writeHead(200,{'Content-Type':target.endsWith('.mjs')?'text/javascript':target.endsWith('.wasm')?'application/wasm':'application/octet-stream','X-Content-Type-Options':'nosniff'});return res.end(bytes);
  }
  if(method==='GET'&&['/pptx-frame.html','/parse-render.html'].includes(url.pathname)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; worker-src 'self' blob:; font-src 'self' data: blob:; img-src 'self' data: blob:; media-src blob: data:; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff'});return res.end(await readFile(path.join(ROOT,'public',url.pathname.slice(1))));}
  // The new frontend: its page at /, its built files under /next/. /next and /next/ (the
  // address used during the redesign) lead to /.
  if(method==='GET'&&(url.pathname==='/next'||url.pathname==='/next/'||url.pathname==='/next/index.html')){res.writeHead(302,{Location:'/'});return res.end();}
  if(method==='GET'&&url.pathname==='/yuki'){res.writeHead(302,{Location:'/yuki/'});return res.end();}
  const yuki=url.pathname.startsWith('/yuki/');
  if(method==='GET'&&(url.pathname==='/'||url.pathname.startsWith('/next/')||yuki)){
   const frontend=yuki?'yuki':'next';
   const relative=url.pathname==='/'||url.pathname==='/yuki/'?'index.html':decodeURIComponent(url.pathname.slice(frontend.length+2));
   const root=path.join(ROOT,'public',frontend),target=path.resolve(root,relative),checked=path.relative(root,target);if(!checked||checked.startsWith('..')||path.isAbsolute(checked))return respond(res,400,{error:'无效资源路径。'});
   const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'},type=types[path.extname(target)];
   let bytes;try{bytes=await readFile(target);}catch{return respond(res,404,{error:relative==='index.html'?'新界面尚未构建。':'未找到资源。'});}
   res.writeHead(200,{'Content-Type':type||'application/octet-stream','Cache-Control':relative==='index.html'?'no-cache':'max-age=31536000, immutable','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; connect-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff'});return res.end(bytes);
  }
  // The old frontend was removed in 2.26.0; its address leads to the new one.
  if(method==='GET'&&(url.pathname==='/legacy'||url.pathname==='/legacy/')){res.writeHead(302,{Location:'/'});return res.end();}
  // Standalone pages' scripts and styles: page rendering (parse-render, pptx-frame) and the citation viewer.
  if(method==='GET'&&['/parse-render.js','/render-audit.js','/pptx-frame.js'].includes(url.pathname)){const file=url.pathname.slice(1);res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':'text/javascript','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; connect-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; object-src 'none'; frame-src 'self'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'});return res.end(await readFile(path.join(ROOT,'public',file)));}
  respond(res,404,{error:'未找到页面。'});
 }catch(e){respond(res,[404,409].includes(e.httpStatus)?e.httpStatus:400,{error:e.message});}finally{releaseRequest?.();if(!['GET','HEAD'].includes(req.method)&&/^\/api\/(projects|courses)(\/|$)/.test(req.url||''))broadcast({type:'list'});}
});
server.requestTimeout=0;
const port=Number(process.env.PORT||4317);
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?`Port ${port} is already in use. Close the existing app or set PORT to another port.`:e.message);process.exitCode=1;});
server.requestTimeout=30*60*1000;
// SIGHUP: the Start.cmd window was closed (Windows gives a few seconds); background programs stop with the app.
for(const event of ['SIGINT','SIGTERM','SIGHUP'])process.once(event,async()=>{
 stopping=true;
 const guard=setTimeout(()=>process.exit(0),4000);guard.unref();
 const controls=[...runningTasks.values()];
 for(const control of controls)if(!control.publishing)control.cancel('service_interrupted');
 await Promise.all([asr.close(),previewJobs.close(),prepJobs.close(),acpJobs.close(),chatgptJobs.close(),chatgptBatchJobs.close(),referenceJobs.close(),...controls.map(control=>control.done)]);
 await acpPool.close();await acpRuntime.disconnect();process.exit(0);
});
// A random port (PORT=0, used by the tests) that browsers and fetch refuse (lib/ports.mjs) is drawn again.
function start(){server.listen(port,'127.0.0.1',async()=>{if(port===0&&UNSAFE_PORTS.has(server.address().port)){server.close(()=>start());return;}const address=serverOrigin();console.log(`Classroom Local: ${address}\nKeep this window open. Ctrl+C to stop.\nData: ${DATA}`);for(const p of await classes())if(!p.weekDeletionPending&&!p.deletionPending&&queuedTasks(scheduledProject(p).tasks).length)scheduleDrain(p.id);if(process.argv.includes('--open')&&process.platform==='win32')spawn('explorer.exe',[address],{windowsHide:true,stdio:'ignore'});});}
start();
