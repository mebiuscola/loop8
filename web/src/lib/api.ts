// The only module that talks to the backend. Every call here is listed in docs/API.md.
import type {Course} from './courses';
export type {Course};
import type {Note,NoteAnchor,NoteColor} from './notes';
export type {Note,NoteAnchor,NoteColor};
import type {ConceptListItem,ConceptRelation,SkippedWeek,EntryDetail,DeletePlan,EntryType,RelationKind,ConceptAnchor} from './concepts';

/** Background task state reported by the project (docs/API.md). */
export type TaskStatus='queued'|'running'|'complete'|'partial'|'error'|'paused'|'cancelled'|'interrupted'|string;
export interface TaskRun{
 status:TaskStatus;runId?:string;started?:string;finished?:string;paused?:string;endReason?:string;
 phase?:'starting'|'glossary'|'translation'|'publishing';
 progress?:{total:number;completed:number;blocked:number;reused?:number};
 models?:Partial<Record<'referenceTerms'|'referenceTranslation',{model:string;provider?:string}>>;
}
export interface Task extends TaskRun{stage?:string;error?:string;queued?:string;request?:{sourceId?:string;sessionIds?:string[];model?:string;useNotes?:boolean};staleUsed?:number;
 /** Recognition only: where it is in the recording, and what it made. */
 recognized?:{doneMs:number;totalMs:number};result?:{fileId:string;cues:number;durationMs:number;model:string;adopted:boolean;speakers?:SpeakerSummary};resources?:{reads:string[];writes:string[]};waitingSince?:string;previous?:TaskRun;warnings?:unknown[];/** Run acknowledged with “知道了” (server rule taskRun). */dismissed?:string;}
/** Per-file AI parsing progress (lib/ai-material.mjs). Fields are optional: older projects lack some. */
export interface AiParse{status?:string;stage?:string;error?:string;model?:string;started?:number;finished?:number;prepared?:number;completed?:number;total?:number;drafted?:number;
 /** incomplete: pages that could not be recognised; hints: pages with unchecked hints; notes: file-wide notes (docs/API.md). */
 missing?:number[];failed?:number[];incomplete?:number;hints?:number;notes?:string[];pendingParts?:{page:number;parts:string[]}[];
 rounds?:{label:string;model?:string;success:number;total:number;status?:string}[];review?:DeckReview;}
/** The whole-deck check. Issues of kind "request"/"pending" are batches not yet checked; the others are suggested edits that failed verification and were not applied. */
export interface DeckReview{status?:string;completed?:number;total?:number;issues?:{batch?:number;kind?:string;error?:string}[];}
export interface SourceFile{id:string;name:string;sessionId?:string;role:'bb'|'ppt'|'reading'|'srt'|'audio'|string;parseStatus?:string;progress?:string;
 /** Where a parsed Reading / BB PDF's text came from (absent for older parses and imports). */
 parseSource?:'text-layer'|'mineru';pdfRepairSource?:'text-layer'|'mineru';
 size?:number;parsed?:boolean;error?:string;aiParse?:AiParse|null;aiTask?:Task;externalAnalysis?:string;importSummary?:unknown;
 /** Subtitles made by local speech recognition from a recording (docs/tasks/018-transcription-parakeet.md). */
 origin?:{kind:'asr';model:string;modelName:string;engine:string;audioId:string;created:string;speakers?:SpeakerSummary;/** A newer recognition with the same model replaced it; kept only while the script still uses it (card 024). */replacedBy?:string};}
/** What the Lecturer / Student step found (card 020). */
export interface SpeakerSummary{speakers?:number;lecturer?:boolean;lecturerShare?:number;labelled?:number;students?:number;error?:string;}
/** Settings → 语音识别: downloadable components and the models they make usable. */
export interface AsrComponent{id:string;name:string;license:string;credit:string;supported:boolean;size:number;installed:boolean;
 job:{status:'running'|'done'|'error'|'cancelled';received:number;total:number;error:string}|null;}
export interface AsrStatus{components:AsrComponent[];models:{id:string;name:string;languages:string;summary:string;missing:string[];missingIds:string[]}[];defaultModel:string;speakers?:{installed:boolean};}
export type Role='bb'|'ppt'|'reading';
/** What a page redo does again: the whole page, or only its translation or explanation. */
export type RedoPart='all'|'translation'|'explanation';
export interface MaterialDeletePlan{name:string;sharedOriginal?:boolean;notes?:number;}
export interface SubtitleDeletePlan{fileId:string;name:string;model:string|null;recognised:boolean;inUse:boolean;scriptBasis:boolean;deletable:boolean;reason:string;}
export interface SessionDeletePlan{title:string;subtitles:number;recordings:number;versions?:number;notes?:number;}
export interface WeekDeletePlan{name:string;sessions:number;materials:number;subtitles:number;recordings:number;notes?:number;}
export interface PartialResults{source:string;role:string;requiresComplete:boolean;total:number;completed:number;missing:number[];
 review?:DeckReview|null;reviewDiagnostics?:unknown[];
 pages:{page:number;status?:string;inspection?:{status?:string;fullPageViewed?:boolean};originalText?:{text:string}[];blocks?:{kind:string;text:string}[];learning?:{paragraphs?:{chinese:string}[];closeReading?:string};visualObservations?:{description:string;uncertainties?:string[]}[];analysis?:string[];uncertainties?:string[]}[];
 pending?:{page:number;parts:string[];draft?:{blocks:{original:string;chinese?:string}[];visuals:{description:string}[];explanation?:string;uncertainties:string[]}|null;diagnostic?:{stage:string;error:string;response:string}|null}[];
 provenance?:({model?:string}|null)[];}
export interface SessionAudio{fileId:string;srtId:string|null;srtHash:string|null;offsetMs:number;}
/** Fingerprints of what the course context read from each material (lib/material-inputs.mjs). */
/** `pending`: not parsed yet (or its parse failed), so Deep Dives made now skip it (lib/workflow.mjs materialChanges). */
export type MaterialInputs=Record<string,{name:string;role:string;hash:string;pending?:boolean}>;
export interface AnalysisMeta{materialInputs?:MaterialInputs;generation?:string;generated?:string;materialRevision?:number;scriptGeneration?:string;outputRevision?:number;centralQuestion?:string;citationIssues?:unknown[];/** 我的笔记 given to the model for this Deep Dive, and which notes were read (null: turned off). */notesUsed?:number;notesKey?:string|null;}
export interface Session{id:string;type:'Lecture'|'Seminar'|'Other'|string;title:string;date?:string;revision:number;srtId?:string;generation?:string;generated?:string;materialRevision?:number;materialInputs?:MaterialInputs;outputRevision?:number;analysis?:AnalysisMeta;artifactStatus?:{script?:string;deepDive?:string};analysisError?:string;audio?:SessionAudio;/** The subtitles the current script was made from. */sourceSrtId?:string;}
export interface TranscriptParagraph{id:string;chapter:string;speaker:'Lecturer'|'Student'|'Unclear speaker';startMs:number;endMs:number;cueIds:number[];english:string;chinese:string;corrections:string[];}
export interface TranscriptAudio extends SessionAudio{name:string;url:string;matched:boolean;}
export type Transcript={available:false;message:string}|{available:true;sessionId:string;srtId:string;paragraphs:TranscriptParagraph[];contentAudit?:{segmentIndex:number;issues:string[]}[];legacy:boolean;audio:TranscriptAudio|null};
export interface ChatMessage{role:'user'|'assistant';text:string;scope:string;focus:unknown;contextLabel?:string;at:string;requestId?:string;}
/** One output with results made with older thinking/output settings; context counts the shared course context. */
export interface StaleItem{mode:'session'|'analysis'|'week';sessionId?:string;label:string;count:number;}
export interface StaleResults{context:number;items:StaleItem[];}
export interface ProjectSummary{id:string;name:string;courseId?:string;week?:number;created?:string;status?:string;stage?:string;error?:string;tasks?:Record<string,Task>;files?:SourceFile[];sessions?:Session[];job?:{sourceId?:string};}
export interface SessionInput{id:string;revision:number;generation?:string|null;}
export interface Weekly{materialInputs?:MaterialInputs;generation?:string;generated?:string;materialRevision?:number;selectedSessionIds?:string[];availableSessionIds?:string[];knownSessionIds?:string[];sessionInputs?:SessionInput[];pendingSessionInputs?:SessionInput[];analysis?:AnalysisMeta;}
/** Pre-class questions (docs/API.md §6A). */
export type PrepSource='ai_generated'|'ai_revised'|'manual';
export type PrepStatus='unanswered'|'draft'|'discussing'|'final';
export interface PrepParagraph{id:string;english:string;chinese:string;source:PrepSource;chineseStale?:boolean;rev?:number;}
export interface PrepChange{id:string;kind:'replace'|'insert'|'delete';paragraphId?:string;after?:string|null;english?:string;chinese?:string;chineseOnly?:boolean;state:'open'|'accepted'|'edited'|'rejected';}
export interface PrepEvidence{cite:string;sourceId:string;source:string;kind:'courseware'|'reference';pageIndex:number|null;printedPage?:string|number|null;use:string;}
export interface PrepRunning{kind:'find'|'draft'|'discuss';jobId:string|null;transport:'api'|'chatgpt'|'acp'|null;started:string;}
export interface PrepQuestion{id:string;groupId:string|null;number:string;/** The teacher's remarks around the question, word for word. */notes:string[];/** Where it starts in the course description, null when not there. */position:number|null;text:string;/** Changed by the student; originalText is the found sentence before that. */textEdited:boolean;originalText?:string;notesEdited?:boolean;origin:'extracted'|'manual';quote:string;found:boolean;inBb:boolean;final:boolean;status:PrepStatus;words:number;running:PrepRunning|null;
 answer:{rev:number;paragraphs:PrepParagraph[]};evidence:PrepEvidence[];uncertainty:string;
 suggestion:{id:string;baseRev:number;at:string;mode:string;instruction:string;note:string;changes:PrepChange[]}|null;
 versions:{rev:number;at:string;why:'draft'|'accept'|'manual'|'restore';paragraphs:PrepParagraph[]}[];
 chat:{role:'user'|'ai';text:string;at:string;mode?:string}[];}
export interface PrepSummary{total:number;unanswered:number;draft:number;discussing:number;final:number;bbChanged:boolean;}
export interface PrepReading{text:string;sourceId:string|null;}
/** A premise ("Read X and answer the following questions") with the readings it names. */
export interface PrepGroup{id:string;premise:string;premiseEdited:boolean;originalPremise?:string;notesEdited?:boolean;notes:string[];position:number|null;quote:string;found:boolean;inBb:boolean;origin:'extracted'|'manual';readings:PrepReading[];readingsEdited?:boolean;summary:Omit<PrepSummary,'bbChanged'>;}
export interface PrepView{/** The course description the questions are found in (saved text and description files). */courseInfo:string;found:string|null;bbChanged:boolean;summary:PrepSummary;finding:PrepRunning|null;groups:PrepGroup[];questions:PrepQuestion[];/** The order the list shows (the description's, or the student's own when manualOrder). */order:{groupId:string|null;questions:string[]}[];manualOrder:boolean;/** This week's references, for matching named readings. */readings:{sourceId:string;name:string}[];}
export type PrepDiscussMode='revise'|'concise'|'chinese'|'on-topic'|'hints';
export interface PrepJobStart{id:string;transport:'api'|'chatgpt'|'acp';}

export interface Project extends ProjectSummary{prep?:PrepSummary;materialRevision?:number;materialInputs?:{revision:number;version?:number;sources:MaterialInputs};weekly?:Weekly|null;bbText?:string;preparation?:{generation?:string;pages?:{sourceId:string}[]}|null;
 deletionPending?:{sessionId:string;summary?:SessionDeletePlan}|null;materialDeletionPending?:({sourceId:string}&Partial<MaterialDeletePlan>)|null;weekDeletionPending?:boolean;
 lastUpload?:{kind:'reused'|'renamed'|'stored'|string;name:string;requestedName?:string};files:SourceFile[];sessions:Session[];chat?:ChatMessage[];job?:{mode:string;sessionId?:string;sourceId?:string};}
export interface InteractiveJob{id:string;status:string;stage?:string;message?:string;}
export interface ReaderParagraph{english:string;chinese:string;}
export interface ReaderPage{sourceId:string;pageIndex:number;pageType?:string;paragraphs:ReaderParagraph[];closeReading:string;learningStale?:boolean;inspection?:{status?:string};hints?:{text:string;checked:boolean}[];}
/** Who drew a deck's slide images: PowerPoint itself, a PDF, being drawn now, or the built-in approximation (with why). */
export interface SlideEngine{kind:'powerpoint'|'pdf'|'converting'|'approximate';engine?:string;generated?:string;reason?:string;}
export interface CoursewareReader{sourceId:string;source:string;sourceHash:string;renderKey?:string|null;drawnBy?:SlideEngine;previewIssue?:string;notes?:string[];generated:boolean;stale:boolean;sourceChanged?:boolean;learningStale?:boolean;nativePageCount?:number;pages:ReaderPage[];review?:{status?:string;issues?:unknown[]}|null;}
export interface ReferenceParagraph{key:string;pageIndex:number|null;endPageIndex?:number;earlierChinese?:string;printedPage?:string|null;kind:string;english:string;chinese:string;status:'complete'|'pending'|'blocked'|string;}
/** A reference's own glossary, compiled by AI from its text before translating (docs/API.md). */
export interface ReferenceTerm{english:string;chinese:string;scope?:string;pages:number[];alternatives?:string[];}
/** Where a Reading citation sits in the bilingual reading page (docs/API.md "reading-reference-locate"). */
/** A reference named or read aloud in a class transcript (card 031); start/end are places in the paragraph's English. */
export interface ReadingMention{paragraphId:string;start:number;end:number;kind:'title'|'author'|'quote';projectId:string;sourceId:string;source:string;pageIndex:number|null;key:string|null;excerpt:string|null;}
export interface CitationLocation{status:'found'|'page'|'visual'|'stale'|'courseware'|'removed'|'invalid';message:string;sourceId:string|null;source:string|null;role:string|null;pageIndex:number|null;printedPage:string|null;excerpt:string|null;evidenceKind:string|null;paragraph:{key:string;english:string;chinese:string;status:string;earlierChinese?:string}|null;}
export interface ReferenceReader{pageOrigins?:Record<number,'mineru'|'pdf-text-layer'>;reusableOcrPages?:number[];terminology?:{terms:ReferenceTerm[];status:'complete'|'partial'|string;error?:string;current:boolean}|null;sourceId:string;source:string;pdf:boolean;generated:boolean;stale:boolean;sourceChanged:boolean;needsReparse?:boolean;needsPublish?:boolean;pageBreakChecks?:number;paragraphs:ReferenceParagraph[];summary:{total:number;completed:number;blocked:number};taskStatus?:string;sourceWarnings?:{missingPages?:number[];uncertaintyCount?:number};}
/** Global search (docs/API.md "全局搜索", card 026). marks: [start, end) offsets in snippet.text. */
export type SearchGroupId='reading'|'transcript'|'notes';
interface SearchHitBase{projectId:string;weekName:string;courseId:string|null;course:string|null;week:number|null;matched:string;snippet:{text:string;marks:[number,number][]};}
export type SearchHit=
 (SearchHitBase&{field:'original'|'translation';sourceId:string;source:string;key:string;pageIndex:number|null;printedPage:string|null})|
 (SearchHitBase&{field:'original'|'translation'|'subtitle';sessionId:string;session:string;sessionType:string;atMs:number;endMs:number|null;speaker:string|null})|
 (SearchHitBase&{field:'note'|'quote';noteId:string;anchor:NoteAnchor;where:string;kind:'highlight'|'note';gone:boolean;sourceRole:string|null});
export interface SearchResult{query:string;terms:string[];groups:{id:SearchGroupId;total:number;hits:SearchHit[]}[];skipped:{projectId:string;name:string;reason:string}[];}
export type Provider='api'|'antigravity-acp'|'claude-acp'|'chatgpt-plan';
/** connectionId groups API models sharing an address and key (absent: the model is its own connection). */
export interface ModelProfile{id:string;name:string;provider?:Provider;connectionId?:string;baseUrl?:string;model:string;apiKey?:string;hasApiKey?:boolean;clearApiKey?:boolean;contextChars?:number;maxOutputTokens?:number;outputTokenField?:string;visionEnabled?:boolean;acpEntry?:'cli'|'standalone'|'claude';acpExecutable?:string;acpThinking?:string;}
export interface Settings{acpBundled:string;/** claude-agent-acp\claude-agent-acp.exe shipped beside the app ('' when absent). */claudeBundled?:string;/** A test copy of the app (scripts/test-server.mjs): no automatic Antigravity check. */testCopy?:boolean;modelProfiles:ModelProfile[];modelRoutes:Record<string,string>;/** Thinking level per function ('_default': the default model's); '' or absent = the model's own. */modelThinking?:Record<string,string>;defaultProfileId:string;fallbackProfileId:string;fallbackEnabled:boolean;acpPaths:Record<string,string>;
 hasMineruToken:boolean;mineruLanguage:string;uploadConcurrency:number;previewEngine:string;browserPath:string;libreOfficePath:string;
 contextConcurrency:number;parseConcurrency:number;acpConcurrency?:1|2;chatgptConcurrency?:1|2|3|4|5;compactPptImages:boolean;chunkChars:number;structuredOutput:boolean;/** Save full Antigravity request logs (troubleshooting). */acpTrace?:boolean;contextChars:number;maxOutputTokens:number;outputTokenField:string;visionEnabled:boolean;}
export type SettingsSave={section:'model';profile:ModelProfile;acpPaths?:Record<string,string>}|{section:'acp-paths';acpPaths:Record<string,string>}|{section:'delete-model';profileId:string}|{section:'delete-connection';connectionId:string}|{section:'models';defaultProfileId:string}
 |{section:'routes';modelRoutes:Record<string,string>;modelThinking?:Record<string,string>;fallbackProfileId:string;fallbackEnabled:boolean}|{section:'mineru'|'preview'|'advanced';[key:string]:unknown};
/** Phone/tablet access through Tailscale Serve (docs/API.md §8, card 014). remote: this page was opened through it. */
export interface RemoteAccess{enabled:boolean;hosts:string[];logins:string[];port:number;remote:boolean;login:string;lastRejected:{host:string;login:string;at:string}|null;}
/** Interactive job families with their own /api/<kind>/jobs endpoints (docs/API.md §7). */
export type JobKind='acp'|'chatgpt'|'preview'|'prep';
export interface TestJob{id:string;status:string;stage?:string;message?:string;transport?:'acp'|'chatgpt'|'api'|'preview';}
/** slides: the slide images were exported by PowerPoint (docs/API.md). */
export interface PreviewStatus{status:'ready'|'queued'|'running'|'error'|'missing'|string;slides?:boolean;generated?:string;engine?:string;pages?:number;direct?:boolean;warning?:string;error?:string;stage?:string;}
export interface InteractiveJobView extends InteractiveJob{phaseStarted?:number;authorizationUrl?:string;text?:string;modelLabel?:string;permission?:{id:string;title:string;details?:string;options:{optionId:string;name:string;kind:string}[]}|null;result?:{message?:string;models?:{modelId:string;name?:string}[];currentModel?:string;[k:string]:unknown};}
export interface ChatgptStatus{connected:boolean;email:string;pending:boolean;permissionDeclined:boolean;error:string;}
export type ProcessMode='preparation'|'reference'|'session'|'analysis'|'week';
export type AskResult={messages:ChatMessage[]}|{chatgptJobId:string}|{acpJobId:string};

export class ApiError extends Error{constructor(message:string,public status:number){super(message);}}

async function request<T>(path:string,init?:RequestInit):Promise<T>{
 let response:Response;
 try{response=await fetch(path,init);}
 catch{throw new ApiError('无法连接本地服务。请确认 Classroom 窗口仍在运行。',0);}
 const text=await response.text();
 let data:any=null;
 try{data=text?JSON.parse(text):null;}catch{/* non-JSON error body */}
 if(!response.ok)throw new ApiError(data?.error||'请求失败（'+response.status+'）。',response.status);
 return data as T;
}
const post=<T>(path:string,body:unknown)=>request<T>(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const project=(id:string)=>'/api/projects/'+encodeURIComponent(id);
const concept=(id:string)=>'/api/concepts/'+encodeURIComponent(id);

export type UsagePeriod='today'|'week'|'measurement';
export interface UsageCounts{
 requests:number;failed:number;retries:number;known:number;
 input:number|null;output:number|null;cached:number|null;reasoning:number|null;total:number|null;
}
interface Reading{at:number;remaining:number}
interface Meter{start:Reading;end:Reading|null;points:number|null}
export interface UsageReport{
 chatgpt:{requests:number;known:number;total:number|null;advice:string;text:string;
  flagged:{requests:number;total:number|null};stages:{label:string;total:number|null}[]};
 period:UsagePeriod;summary:UsageCounts;meter:Meter|null;weekly:Reading|null;warning:boolean;
 groups:(UsageCounts&{label:string;provider:string;model:string;effort:string})[];
 days:(UsageCounts&{day:string})[];
 translations:(UsageCounts&{first:number;last:number;referenceTranslation?:number;referenceCheck?:number;referenceTerms?:number})[];
}

export const api={
 usage:(period:UsagePeriod)=>request<UsageReport>('/api/usage?period='+period),
 usageReading:(action:'start'|'end',remaining:number)=>post<Meter>('/api/usage/reading',{action,remaining}),
 /** Server push of course changes (GET /api/events). */
 eventsUrl:()=>'/api/events',
 /** Full Antigravity request logs (docs/API.md). */
 acpTraces:()=>request<{enabled:boolean;files:{name:string;size:number;at:string}[];totalBytes:number}>('/api/acp/traces'),
 acpTraceUrl:(name:string)=>'/api/acp/traces/'+encodeURIComponent(name),
 clearAcpTraces:()=>post<{deleted:number}>('/api/acp/traces-clear',{confirm:true}),
 taskDismiss:(id:string,key:string)=>post<{key:string;dismissed:string}>(project(id)+'/task-dismiss',{key}),
 listProjects:()=>request<ProjectSummary[]|{projects:ProjectSummary[]}>('/api/projects').then(r=>Array.isArray(r)?r:r.projects),
 getProject:(id:string)=>request<Project>(project(id)),
 createProject:(name:string,courseId?:string|null,week?:number|null)=>post<Project>('/api/projects',{name,...(courseId?{courseId}:{}),...(week?{week}:{})}),
 /** Courses group the weeks of one subject (docs/API.md "课程"). */
 listCourses:()=>request<{courses:Course[]}>('/api/courses').then(r=>r.courses),
 createCourse:(name:string)=>post<Course>('/api/courses',{name}),
 renameCourse:(courseId:string,name:string)=>post<Course>('/api/courses/'+encodeURIComponent(courseId)+'/rename',{name}),
 courseDeletePlan:(courseId:string)=>request<{id:string;name:string;weeks:number;deletable:boolean}>('/api/courses/'+encodeURIComponent(courseId)+'/delete-plan'),
 courseDelete:(courseId:string)=>post<{ok:true}>('/api/courses/'+encodeURIComponent(courseId)+'/delete',{confirm:true}),
 weekPlace:(id:string,courseId:string|null,week:number|null)=>post<Project>(project(id)+'/week-place',{courseId,week}),
 reader:(id:string,sourceId:string)=>request<CoursewareReader>(project(id)+'/reader?source='+encodeURIComponent(sourceId)),
 pageImageUrl:(id:string,sourceId:string,pageIndex:number,hash:string)=>project(id)+'/page-image?source='+encodeURIComponent(sourceId)+'&page='+(pageIndex+1)+'&hash='+encodeURIComponent(hash),
 search:(q:string,o:{group?:SearchGroupId;limit?:number}={},signal?:AbortSignal)=>request<SearchResult>('/api/search?q='+encodeURIComponent(q)+(o.group?'&group='+o.group:'')+(o.limit?'&limit='+o.limit:''),{signal}),
 locateReference:(id:string,ref:string)=>request<CitationLocation>(project(id)+'/reading-reference-locate?ref='+encodeURIComponent(ref)),
 referenceReader:(id:string,sourceId:string)=>request<ReferenceReader>(project(id)+'/reference-reader?source='+encodeURIComponent(sourceId)),
 referenceFileUrl:(id:string,sourceId:string)=>project(id)+'/reference-file?source='+encodeURIComponent(sourceId),
 /** Starts a background generation; the task then shows up in project.tasks. */
 process:(id:string,mode:ProcessMode,ref?:string)=>post<Project>(project(id)+'/process',{mode,...(ref?(mode==='session'||mode==='analysis'?{sessionId:ref}:{sourceId:ref}):{})}),
 /** Weekly Deep Dive over the chosen classes (only classes that have a transcript). */
 /** Translates a reference; with a profile, the remaining paragraphs use that model this time only. */
 processReference:(id:string,sourceId:string,referenceProfileId?:string)=>post<unknown>(project(id)+'/process',{mode:'reference',sourceId,...(referenceProfileId?{referenceProfileId}:{})}),
 /** Results kept although made with older thinking/output settings (docs/tasks/021-cache-reuse.md). */
 staleResults:(id:string)=>request<StaleResults>(project(id)+'/stale-results'),
 /** Makes again only the results of one output that were made with older settings. */
 redoOlder:(id:string,item:StaleItem,request?:{sessionIds?:string[];useNotes?:boolean})=>post<unknown>(project(id)+'/process',{mode:item.mode,refreshStale:true,...(item.sessionId?{sessionId:item.sessionId}:{}),...(item.mode==='week'&&request?.sessionIds?{sessionIds:request.sessionIds}:{}),...(request?.useNotes===false?{useNotes:false}:{})}),
 taskCancel:(id:string,key:string)=>post<Project>(project(id)+'/task-cancel',{key}),
 queueCancel:(id:string,key:string)=>post<Project>(project(id)+'/queue-cancel',{key}),
 taskPause:(id:string,key:string)=>post<Project>(project(id)+'/task-pause',{key}),
 taskResume:(id:string,key:string)=>post<Project>(project(id)+'/task-resume',{key}),
 processWeek:(id:string,sessionIds:string[],useNotes=true)=>post<unknown>(project(id)+'/process',{mode:'week',sessionIds,...(useNotes?{}:{useNotes:false})}),
 /** One class's Deep Dive; useNotes:false leaves 我的笔记 out this time. */
 processAnalysis:(id:string,sessionId:string,useNotes=true)=>post<Project>(project(id)+'/process',{mode:'analysis',sessionId,...(useNotes?{}:{useNotes:false})}),
 /** A generated Markdown document (Deep Dive, transcript) as text. */
 outputText:async(id:string,name:string,scope:string)=>{
  let response:Response;
  try{response=await fetch(project(id)+'/output?name='+encodeURIComponent(name)+'&scope='+encodeURIComponent(scope));}
  catch{throw new ApiError('无法连接本地服务。请确认 Classroom 窗口仍在运行。',0);}
  const text=await response.text();
  if(!response.ok){let message='';try{message=JSON.parse(text).error;}catch{/* not JSON */}throw new ApiError(message||'读取失败（'+response.status+'）。',response.status);}
  return text;
 },

 // Classes (docs/API.md §3).
 transcript:(id:string,sessionId:string)=>request<Transcript>(project(id)+'/transcript?session='+encodeURIComponent(sessionId)),
 readingMentions:(id:string,sessionId:string)=>request<{mentions:ReadingMention[]}>(project(id)+'/reading-mentions?session='+encodeURIComponent(sessionId)),
 uploadSrt:(id:string,sessionId:string,file:File)=>request<Project>(project(id)+'/upload',{method:'POST',headers:{'X-File-Name':encodeURIComponent(file.name),'X-File-Role':'srt','X-Session-Id':sessionId},body:file}),
 /** Recordings can be large, so this one reports upload progress (0–1). */
 uploadAudio:(id:string,sessionId:string,file:File,onProgress?:(fraction:number)=>void)=>new Promise<Project>((resolve,reject)=>{
  const xhr=new XMLHttpRequest();
  xhr.open('POST',project(id)+'/audio-upload');
  xhr.setRequestHeader('X-File-Name',encodeURIComponent(file.name));xhr.setRequestHeader('X-Session-Id',sessionId);
  xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress?.(e.loaded/e.total);};
  xhr.onload=()=>{let data:any=null;try{data=JSON.parse(xhr.responseText);}catch{/* non-JSON */}xhr.status>=200&&xhr.status<300?resolve(data):reject(new ApiError(data?.error||'上传失败（'+xhr.status+'）。',xhr.status));};
  xhr.onerror=()=>reject(new ApiError('无法连接本地服务。请确认 Classroom 窗口仍在运行。',0));
  xhr.send(file);
 }),
 audioBinding:(id:string,sessionId:string,change:{offsetMs:number}|{bindCurrent:true})=>post<Project>(project(id)+'/audio-binding',{sessionId,...change}),
 outputUrl:(id:string,name:string,scope:string)=>project(id)+'/output?name='+encodeURIComponent(name)+'&scope='+encodeURIComponent(scope)+'&download=1',
 sourceUrl:(id:string,sourceId:string)=>project(id)+'/source?id='+encodeURIComponent(sourceId),

 // Local speech recognition (docs/API.md §3b).
 asrStatus:()=>request<AsrStatus>('/api/asr'),
 asrInstall:(componentId:string)=>post<AsrStatus>('/api/asr/install',{id:componentId}),
 asrInstallCancel:(componentId:string)=>post<AsrStatus>('/api/asr/install-cancel',{id:componentId}),
 asrDefault:(model:string)=>post<AsrStatus>('/api/asr/default',{model}),
 transcribe:(id:string,sessionId:string,o:{model?:string;fresh?:boolean;speakers?:boolean;labelOnly?:boolean}={})=>post<Project>(project(id)+'/process',{mode:'transcribe',sessionId,...(o.model?{model:o.model}:{}),...(o.fresh?{fresh:true}:{}),...(o.speakers===false?{speakers:false}:{}),...(o.labelOnly?{labelOnly:true}:{})}),
 subtitleDeletePlan:(id:string,fileId:string)=>request<SubtitleDeletePlan>(project(id)+'/subtitle-delete-plan?file='+encodeURIComponent(fileId)),
 subtitleDelete:(id:string,fileId:string)=>post<Project>(project(id)+'/subtitle-delete',{fileId,confirm:true}),
 sessionSrt:(id:string,sessionId:string,fileId:string)=>post<Project>(project(id)+'/session-srt',{sessionId,fileId}),
 subtitleUrl:(id:string,fileId:string,format:'srt'|'vtt'|'txt')=>project(id)+'/subtitle-export?id='+encodeURIComponent(fileId)+'&format='+format,

 // Original-page previews of courseware (docs/API.md §5).
 previewStatus:(id:string,sourceId:string)=>request<PreviewStatus>(project(id)+'/preview-status?source='+encodeURIComponent(sourceId)),
 /** Converts the courseware to a PDF preview in the background (PowerPoint or LibreOffice, see settings). */
 previewEnsure:(id:string,sourceId:string,force=false)=>post<PreviewStatus>(project(id)+'/preview?source='+encodeURIComponent(sourceId),{force}),
 /** Links a PDF the user exported from the courseware (raw bytes, at most 150 MB). */
 previewAssociate:(id:string,sourceId:string,file:File)=>request<PreviewStatus>(project(id)+'/preview-pdf?source='+encodeURIComponent(sourceId),{method:'POST',body:file}),
 previewClear:(id:string,sourceId:string)=>post<unknown>(project(id)+'/preview-clear?source='+encodeURIComponent(sourceId),{}),
 previewFileUrl:(id:string,sourceId:string)=>project(id)+'/preview-file?source='+encodeURIComponent(sourceId),
 previewSourceUrl:(id:string,sourceId:string)=>project(id)+'/preview-source?source='+encodeURIComponent(sourceId),
 /** Trial-parses one slide with the model assigned to it; the result is only shown, never saved. */
 pptPagePreview:(id:string,sourceId:string,pageIndex:number)=>post<TestJob>(project(id)+'/ppt-page-preview',{sourceId,pageIndex}),

 // Overview: the week, its materials and classes (docs/API.md §1–3). Deletions are two-step: plan, then confirm.
 weekRename:(id:string,name:string)=>post<Project>(project(id)+'/week-rename',{name}),
 weekDeletePlan:(id:string)=>request<WeekDeletePlan>(project(id)+'/week-delete-plan'),
 weekDelete:(id:string)=>post<unknown>(project(id)+'/week-delete',{confirm:true}),
 saveBb:(id:string,text:string)=>post<Project>(project(id)+'/bb',{text}),
 uploadMaterial:(id:string,file:File,role:Role)=>request<Project>(project(id)+'/upload',{method:'POST',headers:{'X-File-Name':encodeURIComponent(file.name),'X-File-Role':role},body:file}),
 materialRole:(id:string,sourceId:string,role:Role)=>post<Project>(project(id)+'/material-role',{sourceId,role}),
 materialDeletePlan:(id:string,sourceId:string)=>request<MaterialDeletePlan>(project(id)+'/material-delete-plan?source='+encodeURIComponent(sourceId)),
 materialDelete:(id:string,sourceId:string)=>post<Project>(project(id)+'/material-delete',{sourceId,confirm:true}),
 /** Imports an external parse: PPT skill JSON, or supplementary text / JSON for a PDF. */
 importParsed:(id:string,sourceId:string,file:File)=>request<Project>(project(id)+'/parsed?source='+encodeURIComponent(sourceId),{method:'POST',headers:{'X-Parse-Format':/\.json$/i.test(file.name)?'json':'text'},body:file}),
 analysisUrl:(id:string,sourceId:string)=>project(id)+'/analysis?source='+encodeURIComponent(sourceId),
 pptSkillUrl:()=>'/api/ppt-skill',
 /** Parses a Reading / BB PDF: its own text layer first, MinerU for scans; engine 'mineru' always uses MinerU. */
 parsePdf:(id:string,sourceId:string,engine?:'mineru'|'text-layer'|'page-ocr'|'restore-page',pageIndex?:number)=>post<unknown>(project(id)+'/process',{mode:'reading',sourceId,engine,pageIndex}),
 /** pages + part: redo chosen courseware pages only; the previous result stays until the new one is saved. */
 aiParse:(id:string,sourceId:string,options:{fresh?:true;retryIssues?:true;retryFailed?:true;teachingPart?:'translation'|'explanation';pages?:number[];part?:RedoPart}={})=>post<unknown>(project(id)+'/ai-parse',{sourceId,...options}),
 aiPartial:(id:string,sourceId:string)=>request<PartialResults>(project(id)+'/ai-partial?source='+encodeURIComponent(sourceId)),
 aiPartialImport:(id:string,sourceId:string)=>post<Project>(project(id)+'/ai-partial-import',{sourceId,confirm:true}),
 hintCheck:(id:string,sourceId:string,page:number,hint:string,checked:boolean)=>post<{page:number;checked:string[];hints:number}>(project(id)+'/hint-check',{sourceId,page,hint,checked}),
 aiCacheClear:(id:string,sourceId:string)=>post<unknown>(project(id)+'/ai-cache-clear',{sourceId}),
 createSession:(id:string,type:string,title:string,date:string)=>post<{project:Project;session:Session}>(project(id)+'/sessions',{type,title,date}),
 sessionRename:(id:string,sessionId:string,title:string)=>post<Project>(project(id)+'/session-rename',{sessionId,title}),
 sessionDeletePlan:(id:string,sessionId:string)=>request<SessionDeletePlan>(project(id)+'/session-delete-plan?session='+encodeURIComponent(sessionId)),
 sessionDelete:(id:string,sessionId:string)=>post<Project>(project(id)+'/session-delete',{sessionId,confirm:true}),
 ask:(id:string,question:string,scope:string,focus:unknown=null,useNotes=true)=>post<AskResult>(project(id)+'/ask',{question,scope,focus,...(useNotes?{}:{useNotes:false})}),
 /** 我的笔记 (docs/API.md 6b): the user's own highlights and notes of one week. */
 notes:(id:string)=>request<{notes:Note[]}>(project(id)+'/notes').then(r=>r.notes),
 createNote:(id:string,anchor:NoteAnchor,text='',color:NoteColor='yellow')=>post<Note>(project(id)+'/notes',{anchor,text,color}),
 editNote:(id:string,noteId:string,change:{text?:string;color?:NoteColor})=>post<Note>(project(id)+'/notes/'+encodeURIComponent(noteId),change),
 deleteNote:(id:string,noteId:string)=>post<{deleted:string}>(project(id)+'/notes/'+encodeURIComponent(noteId)+'/delete',{confirm:true}),
 notesExportUrl:(id:string)=>project(id)+'/notes-export',

 // Concept index across weeks and courses (docs/API.md 0b).
 concepts:()=>request<{entries:ConceptListItem[];relations:ConceptRelation[];skippedWeeks:SkippedWeek[]}>('/api/concepts'),
 concept:(id:string)=>request<EntryDetail>(concept(id)),
 createConcept:(value:{type:EntryType;name:string;aliases?:string[];chinese?:string;note?:string})=>post<ConceptListItem>('/api/concepts',value),
 updateConcept:(id:string,change:{type?:EntryType;name?:string;aliases?:string[];chinese?:string;note?:string})=>post<ConceptListItem>(concept(id)+'/update',change),
 mergeConcept:(id:string,from:string)=>post<ConceptListItem>(concept(id)+'/merge',{from}),
 splitConcept:(id:string,from:string)=>post<{restored:string}>(concept(id)+'/split',{from}),
 hideConceptHit:(id:string,hit:string,hidden:boolean)=>post<unknown>(concept(id)+'/hide',{hit,hidden}),
 fileConceptHit:(id:string,projectId:string,anchor:ConceptAnchor)=>post<{id:string}>(concept(id)+'/hits',{projectId,anchor}),
 removeConceptHit:(id:string,hitId:string)=>post<unknown>(concept(id)+'/hits/'+encodeURIComponent(hitId)+'/delete',{confirm:true}),
 conceptDeletePlan:(id:string)=>request<DeletePlan>(concept(id)+'/delete-plan'),
 deleteConcept:(id:string)=>post<unknown>(concept(id)+'/delete',{confirm:true}),
 addConceptRelation:(value:{from:string;to:string;kind:RelationKind;note?:string})=>post<ConceptRelation>('/api/concepts/relations',value),
 deleteConceptRelation:(relationId:string)=>post<unknown>('/api/concepts/relations/'+encodeURIComponent(relationId)+'/delete',{confirm:true}),

 // Pre-class questions (docs/API.md §6A).
 prep:(id:string)=>request<PrepView>(project(id)+'/prep'),
 prepFind:(id:string)=>post<PrepJobStart>(project(id)+'/prep-find',{}),
 prepDraft:(id:string,questionId:string)=>post<PrepJobStart>(project(id)+'/prep-draft',{questionId}),
 prepDiscuss:(id:string,questionId:string,mode:PrepDiscussMode,message?:string)=>post<PrepJobStart>(project(id)+'/prep-discuss',{questionId,mode,message}),
 prepChange:(id:string,questionId:string,changeId:string,action:'accept'|'reject'|'accept-edited',edited?:{english:string;chinese:string})=>post<unknown>(project(id)+'/prep-change',{questionId,changeId,action,...edited}),
 prepAnswer:(id:string,questionId:string,rev:number,paragraphs:{id?:string;english:string;chinese:string}[])=>post<unknown>(project(id)+'/prep-answer',{questionId,rev,paragraphs}),
 prepQuestion:(id:string,change:{action:'add';text:string;after?:string;groupId?:string|null}|{action:'edit';questionId:string;text?:string;number?:string;notes?:string[]}|{action:'move';questionId:string;to:number}|{action:'group';questionId:string;groupId:string|null}|{action:'merge';questionId:string;otherId:string;text?:string})=>post<{result:string}>(project(id)+'/prep-question',change),
 prepGroup:(id:string,change:{action:'add';premise:string}|{action:'edit';groupId:string;premise?:string;notes?:string[]}|{action:'readings';groupId:string;readings:PrepReading[]}|{action:'move';groupId:string;to:number}|{action:'delete';groupId:string;confirm:true})=>post<{result:string}>(project(id)+'/prep-group',change),
 prepOrder:(id:string,sections:{groupId:string|null;questions:string[]}[])=>post<unknown>(project(id)+'/prep-order',{sections}),
 prepGroupDeletePlan:(id:string,groupId:string)=>request<{groupId:string;premise:string;questions:number;answered:number}>(project(id)+'/prep-group-delete-plan?group='+encodeURIComponent(groupId)),
 prepFinal:(id:string,questionId:string,final:boolean)=>post<unknown>(project(id)+'/prep-final',{questionId,final}),
 prepRestore:(id:string,questionId:string,rev:number)=>post<unknown>(project(id)+'/prep-restore',{questionId,rev}),
 prepDeletePlan:(id:string,questionId:string)=>request<{questionId:string;text:string;status:PrepStatus;paragraphs:number;versions:number;chat:number}>(project(id)+'/prep-delete-plan?question='+encodeURIComponent(questionId)),
 prepDelete:(id:string,questionId:string)=>post<unknown>(project(id)+'/prep-delete',{questionId,confirm:true}),
 prepExportUrl:(id:string)=>project(id)+'/prep-export',
 job:(kind:JobKind,jobId:string)=>request<InteractiveJobView>('/api/'+kind+'/jobs/'+encodeURIComponent(jobId)),
 cancelJob:(kind:JobKind,jobId:string)=>post<unknown>('/api/'+kind+'/jobs/'+encodeURIComponent(jobId)+'/cancel',{}),
 answerPermission:(kind:JobKind,jobId:string,permissionId:string,optionId:string|null)=>post<unknown>('/api/'+kind+'/jobs/'+encodeURIComponent(jobId)+'/permission',{permissionId,optionId}),

 // Settings (docs/API.md §8). Keys and tokens are write-only: the editor only reports hasApiKey / hasMineruToken.
 settings:()=>request<Settings>('/api/settings/editor'),
 saveSettings:(payload:SettingsSave)=>post<Settings>('/api/settings/editor',payload),
 remoteAccess:()=>request<RemoteAccess>('/api/remote-access'),
 saveRemoteAccess:(value:{enabled:boolean;hosts:string[];logins:string[]})=>post<RemoteAccess>('/api/remote-access',value),
 modelTest:(kind:'ai'|'text'|'json'|'vision'|'inspect'|'login',profile:ModelProfile)=>post<TestJob>('/api/settings/model-test',{kind,profile}),
 settingsTest:(kind:string,settings:Record<string,unknown>)=>post<TestJob>('/api/settings/test',{kind,settings}),
 testJob:(jobId:string)=>request<TestJob>('/api/settings/test/'+encodeURIComponent(jobId)),
 cancelTest:(jobId:string)=>post<unknown>('/api/settings/test/'+encodeURIComponent(jobId)+'/cancel',{}),
 acpLogout:(profileId:string,profile?:ModelProfile)=>post<{message?:string}>('/api/settings/acp-logout',{profileId,profile,confirm:true}),
 chatgptStatus:()=>request<ChatgptStatus>('/api/chatgpt/status'),
 chatgptLogin:(reconsent=false)=>post<{authorizationUrl:string}>('/api/chatgpt/login',{reconsent}),
 chatgptDisconnect:()=>post<unknown>('/api/chatgpt/disconnect',{}),
 chatgptModels:()=>request<{models:{modelId:string;name:string}[]}>('/api/chatgpt/models'),
};
