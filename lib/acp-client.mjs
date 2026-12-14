import {spawn} from 'node:child_process';
import {Readable,Writable} from 'node:stream';
import {mkdtemp,rm,stat,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {interactiveAcpCall} from './acp-interaction.mjs';
import {authOutputReader} from './acp-auth.mjs';
import {semaphore,serialWriter} from './concurrency.mjs';
import {startTrace} from './acp-trace.mjs';

// Official ACP stdio only. No credential extraction, API emulation, headless
// prompt flags, system-prompt override or request retry loop. Permission choices
// come from the initiating local task, via the official ACP callback.
/** Connections that run through an official ACP agent on this computer: Antigravity, and Claude
 * through the Claude Agent ACP adapter (which runs the user's own signed-in Claude Code). */
export const ACP_PROVIDERS=['antigravity-acp','claude-acp'];
export const isAcpProvider=provider=>ACP_PROVIDERS.includes(provider);
/** The name of the agent behind an ACP connection, for messages. */
export const agentName=settings=>settings?.acpEntry==='claude'||settings?.provider==='claude-acp'?'Claude':'Antigravity';
const CLAUDE_EXE=/^claude-agent-acp\.exe$/i;
export function validateAcpProfile(p){
 if(p.provider==='claude-acp'||p.acpEntry==='claude'){
  if(p.provider&&p.provider!=='claude-acp'||p.acpEntry!=='claude')throw Error('Claude 连接须使用 Claude Agent ACP 程序（claude-agent-acp.exe）。');
  if(typeof p.acpExecutable!=='string'||!path.win32.isAbsolute(p.acpExecutable)||!CLAUDE_EXE.test(path.win32.basename(p.acpExecutable)))throw Error('Claude 请填写 claude-agent-acp.exe 的绝对路径；不接受脚本或自定义参数。');
  if(p.acpThinking!==undefined&&(typeof p.acpThinking!=='string'||p.acpThinking.length>120))throw Error('ACP thinking 配置无效。');
  return;
 }
 if(typeof p.acpExecutable!=='string'||!path.win32.isAbsolute(p.acpExecutable)||!(/^(agy|agy_acp_server)\.exe$/i.test(path.win32.basename(p.acpExecutable))))throw Error('ACP 请填写官方 agy.exe 或独立 agy_acp_server.exe 的绝对路径；不接受脚本或自定义参数。');
 if(!['cli','standalone'].includes(p.acpEntry))throw Error('请选择官方 CLI 或独立 ACP 入口。');
 if(p.acpEntry==='cli'&&!/^agy\.exe$/i.test(path.win32.basename(p.acpExecutable))||p.acpEntry==='standalone'&&!/^agy_acp_server\.exe$/i.test(path.win32.basename(p.acpExecutable)))throw Error('ACP 入口与可执行文件名称不一致：CLI 选择 agy.exe，独立入口选择 agy_acp_server.exe。');
 if(p.acpThinking!==undefined&&(typeof p.acpThinking!=='string'||p.acpThinking.length>120))throw Error('ACP thinking 配置无效。');
}
export function assertInteractiveProvider(settings,task){
 if(isAcpProvider(settings.provider)&&!settings.acpExecutable)throw Error('请先配置 ACP 程序路径。');
}
const problem=(message,category='acp')=>Object.assign(Error(message),{category,providerFailure:true});
/**
 * Antigravity's quota and rate errors (Google: per-account 5-hour and weekly limits, reported as
 * 429 RESOURCE_EXHAUSTED; Google staff warn that repeated or concurrent requests can trigger abuse
 * protection). Both pause Antigravity for the whole app (lib/provider-limits.mjs) instead of retrying.
 */
export function acpLimitError(e,name='Antigravity'){
 const reason=String(e?.message||'');
 // Claude Agent ACP: a used-up subscription limit (5-hour or weekly) comes as an internal error
 // whose data says errorKind rate_limit, with the CLI's own text ("You've hit your limit · resets …").
 if(e?.data?.errorKind==='rate_limit'||/hit your (?:\w+ )?limit|usage limit reached/i.test(reason))
  return problem(name+' 订阅额度暂时用尽，已暂停发送 '+name+' 请求；已完成的部分已保存，额度恢复后再继续。','quota_exhausted');
 if(/quota (?:exhausted|exceeded)|(?:daily|weekly|usage) (?:quota|limit)|insufficient.quota|exhausted your (?:capacity|quota)|quota will reset/i.test(reason))
  return problem(name+' 额度暂时用尽，已暂停发送 '+name+' 请求；已完成的部分已保存，额度恢复后再继续。','quota_exhausted');
 if(e?.code===429||/RESOURCE_EXHAUSTED|rate.limit|too many requests/i.test(reason))
  return problem(name+' 返回限流（429 / RESOURCE_EXHAUSTED），已暂停发送 '+name+' 请求；已完成的部分已保存，稍后再开始或继续。','rate_limit');
 return null;
}
// Antigravity can finish a turn normally (end_turn) with only a service notice in place of the
// model's answer. "⚠ Verification Required" means Google wants the account verified: nothing will
// work until the user does that in Antigravity, so it pauses Antigravity app-wide like a used-up
// quota (lib/provider-limits.mjs) instead of being retried page by page as a badly formatted answer.
export function acpServiceNotice(text){
 const reply=String(text||'').trim();
 if(reply.length<200&&/^⚠️?\s*Verification Required\b/i.test(reply))
  return Object.assign(problem('Antigravity 要求验证账号（Verification Required），已暂停发送 Antigravity 请求；已完成的部分已保存。请打开 Antigravity，用同一个 Google 账号登录并按提示完成验证，然后再开始或继续。','quota_exhausted'),{code:'verification_required'});
 return null;
}
// Settings that would make Claude Code bill an API key, a cloud provider or a gateway instead of
// the user's own Claude subscription sign-in.
const CLAUDE_BILLING_ENV=['ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL','ANTHROPIC_MODEL','CLAUDE_CODE_USE_BEDROCK','CLAUDE_CODE_USE_VERTEX','CLAUDE_CODE_USE_FOUNDRY','CLAUDE_CODE_EXECUTABLE','CLAUDE_CONFIG_DIR'];
export async function prepareAcpLaunch(settings,inherited=process.env){
 const executable=settings.acpExecutable;
 if(settings.acpEntry==='claude'){
  if(!await stat(executable).then(s=>s.isFile(),()=>false))throw problem('找不到 claude-agent-acp.exe，请下载官方发布的 Windows 压缩包，完整解压后在设置填写完整路径。');
  if(!await stat(path.join(path.dirname(executable),'claude.exe')).then(s=>s.isFile(),()=>false))throw problem('claude-agent-acp.exe 同目录缺少 claude.exe。请完整解压同一个压缩包，保留两个 EXE，不要只移动主程序。');
  const env={...inherited};for(const k of CLAUDE_BILLING_ENV)delete env[k];
  return {executable,args:[],env};
 }
 if(!await stat(executable).then(s=>s.isFile(),()=>false))throw problem('找不到官方 Antigravity 可执行文件，请安装后在设置填写完整路径。');
 const env={...inherited};for(const k of ['GEMINI_API_KEY','GOOGLE_API_KEY','GOOGLE_APPLICATION_CREDENTIALS','GOOGLE_GENAI_USE_VERTEXAI','ANTIGRAVITY_HARNESS_PATH'])delete env[k];
 if(settings.acpEntry==='standalone'){
  const helper=path.join(path.dirname(executable),'localharness_external.exe');
  if(!await stat(helper).then(s=>s.isFile(),()=>false))throw problem('独立 ACP 缺少同目录的 localharness_external.exe。请完整解压同一版本的官方压缩包，保留两个 EXE，不要只移动主程序。');
  env.ANTIGRAVITY_HARNESS_PATH=helper;
 }
 return {executable,args:settings.acpEntry==='cli'?['acp']:[],env};
}
async function terminateAcpProcess(child){
 if(!child.pid||child.exitCode!==null)return;
 // The official Windows standalone runtime starts a same-name worker. Killing
 // only the launcher can orphan that worker and leave the scratch cwd locked.
 if(process.platform==='win32')await new Promise(resolve=>{
  const killer=spawn(path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{shell:false,windowsHide:true,stdio:'ignore'});
  const timer=setTimeout(()=>{killer.kill();child.kill();resolve();},2500);killer.once('error',()=>{clearTimeout(timer);child.kill();resolve();});killer.once('close',()=>{clearTimeout(timer);resolve();});
 });else child.kill();
}
function availableOptions(option){return (option?.options||[]).flatMap(o=>Array.isArray(o.options)?o.options:[o]).filter(o=>typeof o.value==='string');}
export function sessionMetadata(init,session){
 const configOptions=session.configOptions||[],modelOption=configOptions.find(o=>o.category==='model'||o.id==='model'),thinkingOption=configOptions.find(o=>o.category==='thought_level'||/thinking|thought|effort/i.test(o.id));
 const models=modelOption?availableOptions(modelOption).map(o=>({modelId:o.value,name:o.name||o.value,description:o.description})):session.models?.availableModels||[];
 return {agent:init.agentInfo||null,protocolVersion:init.protocolVersion,authMethods:(init.authMethods||[]).map(m=>({id:m.id,name:m.name})),imageInput:init.agentCapabilities?.promptCapabilities?.image===true,models,currentModel:modelOption?.currentValue||session.models?.currentModelId||'',thinking:thinkingOption?{id:thinkingOption.id,current:thinkingOption.currentValue,options:availableOptions(thinkingOption).map(o=>({value:o.value,name:o.name||o.value}))}:null,credits:'unknown',configOptions};
}

function modelSelection(session,metadata,settings){
 const model=settings.model;
 if(metadata.models.some(option=>option.modelId===model))return {model,thinking:settings.acpThinking};
 // Older presets saved the legacy ID with the thinking level in its suffix.
 if(!session.models?.availableModels?.some(option=>option.modelId===model))return null;
 for(const option of metadata.models){
  const level=metadata.thinking?.options.find(level=>model===option.modelId+'-'+level.value);
  if(level)return {model:option.modelId,thinking:settings.acpThinking||level.value};
 }
 return null;
}
const authenticateOne=serialWriter();
// Where the time of each Antigravity request went (seconds per phase), newest last. Kept in memory
// for diagnostics and the Antigravity test; contains no request or reply text.
export const acpTimings=[];
// prompt: from sending the request until Antigravity shows any sign of work (its queue or setup);
// responding: first sign without thoughts yet; thinking: from the first thought; tools: the agent's own
// tool calls; generating: from the first words of the answer.
const PHASE_LABELS={starting:'启动程序',initialize:'协议握手',authenticate:'账号认证',authenticated:'认证完成',session:'建立会话',config:'切换模型',prompt:'等待 Antigravity 响应',responding:'Antigravity 准备',thinking:'模型思考',tools:'工具调用',generating:'生成回复'};
export function describeAcpTiming(t){
 if(!t)return '';
 if(t.agent&&t.agent!=='Antigravity')return describeAcpTiming({...t,agent:undefined}).replaceAll('Antigravity',t.agent);
 const parts=Object.entries(t.phases).filter(([,v])=>v>=0.05).map(([k,v])=>(PHASE_LABELS[k]||k)+' '+v.toFixed(1)+' 秒');
 const tools=Object.entries(t.toolKinds||{}).map(([k,n])=>k+'×'+n).join('、');
 return '耗时 '+t.total.toFixed(1)+' 秒：'+parts.join(' · ')+(tools?' · 工具 '+tools:'')+(t.toolTimeout?' · 工具调用超时，已停止并改为不用工具重试':'')+(t.noTools?' · 本次不使用工具':'')+(t.promptChars?' · 发送 '+t.promptChars+' 字符'+(t.imageKB?'、图片 '+t.imageKB+' KB':''):'')+(t.reusedProcess?'（沿用已打开的 Antigravity 程序':'（新启动 Antigravity 程序')+(t.reusedSession?'，沿用会话）':'）');
}
function recordAcpTiming(marks,end,extra){
 const phases={};
 for(let i=0;i<marks.length;i++){const [phase,at]=marks[i],next=marks[i+1]?.[1]??end;phases[phase]=(phases[phase]||0)+(next-at)/1000;}
 const timing={at:new Date().toISOString(),total:(end-marks[0][1])/1000,phases,...extra};
 acpTimings.push(timing);if(acpTimings.length>50)acpTimings.shift();
 console.log((timing.agent||'Antigravity')+' '+describeAcpTiming(timing)+(extra.model?' · '+extra.model:''));
 return timing;
}
// skills/agent_tools.md: when the agent may use tools (image identification by web search only).
// Read for every request, so edits apply at once; not part of any result fingerprint.
const TOOL_RULES=new URL('../skills/agent_tools.md',import.meta.url);
async function agentToolRules(){try{return (await readFile(TOOL_RULES,'utf8')).replace(/<!--[\s\S]*?-->/g,'').trim();}catch{return '';}}
const NO_TOOLS='Do not call any tools for this request; answer only from the supplied input.';
/** Tool use in one request beyond this is stopped; the request is asked once more without tools. */
export const TOOL_LIMIT_MS=120000;
/** A session is reused for at most this many requests of one group (e.g. pages of one deck). */
const SESSION_TURNS=4,IMAGE_CHARS=4000;
const hashText=text=>createHash('sha256').update(text).digest('hex').slice(0,16);
const loginNeeded=name=>'需要官方登录：请在设置的“'+name+(name==='Claude'?' 订阅”中点“登录”，在弹出的窗口和浏览器完成登录后重试。':' 账号”中点“个人账号登录”，在浏览器完成授权后重试。');
// What a Claude session may use: no files, terminal or MCP servers, only web search and fetch
// (skills/agent_tools.md asks for web search only to identify images). Passed to the Claude Agent
// SDK by the adapter (_meta.claudeCode.options); the session's model keeps the user's own Claude Code.
const CLAUDE_SESSION={claudeCode:{options:{tools:['WebSearch','WebFetch']}}};
/** Runs Claude Code's own sign-in in a console window of its own and resolves with its exit code. */
function claudeLogin(spec,signal){
 return new Promise(resolve=>{
  let child;try{child=spawn(spec.executable,['--cli','auth','login','--claudeai'],{env:spec.env,detached:true,windowsHide:false,stdio:'ignore',shell:false});}catch{return resolve(-1);}
  // claude-agent-acp.exe runs claude.exe for the sign-in: stop the whole tree, not only the launcher.
  const stop=()=>{terminateAcpProcess(child).catch(()=>{});};signal.addEventListener('abort',stop,{once:true});
  child.once('error',()=>resolve(-1));child.once('exit',code=>{signal.removeEventListener('abort',stop);resolve(code??-1);});
 });
}
export function createAcpRuntime({launch=spawn,validate=validateAcpProfile,idleMs=180000,timeouts={},openLogin=claudeLogin}={}){
 const limits={initialize:60000,authenticate:300000,session:90000,config:30000,logout:30000,prompt:600000,...timeouts};
 let runtime=null,occupied=false,current=null,idleTimer;
 async function disconnect(){const old=runtime;runtime=null;clearTimeout(idleTimer);if(!old)return;await terminateAcpProcess(old.child);old.connection?.close();await Promise.race([old.childClosed,new Promise(r=>{const t=setTimeout(r,2000);t.unref?.();})]);await rm(old.cwd,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});}
 async function connect(settings,signal,request){
  const claude=settings.acpEntry==='claude';
  validate(settings);signal.throwIfAborted();const key=JSON.stringify([settings.acpExecutable,settings.acpEntry]);
  if(runtime?.key===key&&!runtime.connection.signal.aborted)return runtime;
  await disconnect();const spec=await prepareAcpLaunch(settings);
  const acp=await import('@agentclientprotocol/sdk');
  const cwd=await mkdtemp(path.join(os.tmpdir(),'classroom-acp-'));
  let child;try{child=launch(spec.executable,spec.args,{cwd,env:spec.env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});}catch{await rm(cwd,{recursive:true,force:true});throw problem('无法启动 '+agentName(settings)+' ACP。');}
  const state={key,cwd,child,connection:null};runtime=state;
  state.childClosed=new Promise(resolve=>{child.once('close',resolve);child.once('error',resolve);});
  // Parsing is enabled only for the lifetime of authenticate. Discard all
  // unrelated output; do not keep raw stderr or persistent OAuth URL logs.
  child.stderr.on('data',bytes=>state.authOutput?.push(bytes));child.on('error',()=>state.connection?.close(problem('无法启动 '+agentName(settings)+' ACP，请核对程序路径。')));child.on('close',()=>state.connection?.close(problem(agentName(settings)+' ACP 进程已退出，请重新连接。')));
  const app=acp.client({name:'Classroom Local',version:'2.25.10'})
   .onNotification('session/update',ctx=>{const update=ctx.params;if(current?.sessionId===update.sessionId){current.note?.(update.update.sessionUpdate,update.update);if(update.update.sessionUpdate==='agent_message_chunk'&&update.update.content.type==='text'){if(!current.firstChunk){current.firstChunk=true;current.mark?.('generating');}current.text+=update.update.content.text;if(current.text.length>2000000){current.abort.abort(problem('ACP 回复过长，已停止等待。'));return;}}current.onUpdate?.(update.update,current.text);}})
   .onRequest('session/request_permission',async ctx=>{
    if(!current||current.sessionId!==ctx.params.sessionId||!current.onPermission)return {outcome:{outcome:'cancelled'}};
    // Only approve this one action; never persist an allow_always permission.
    const options=ctx.params.options.filter(o=>o.kind!=='allow_always');
    // Claude sessions offer only web search and fetch (CLAUDE_SESSION); anything else is declined here.
    if(claude&&!['search','fetch'].includes(ctx.params.toolCall?.kind)){const reject=options.find(o=>o.kind==='reject_once');current.note?.('permission',{request:ctx.params,selected:reject?.optionId??null});return {outcome:reject?{outcome:'selected',optionId:reject.optionId}:{outcome:'cancelled'}};}
    const selected=await current.onPermission({...ctx.params,options},current.signal);current.note?.('permission',{request:ctx.params,selected:selected??null});
    return {outcome:options.some(o=>o.optionId===selected)?{outcome:'selected',optionId:selected}:{outcome:'cancelled'}};
   });
  state.connection=app.connect(acp.ndJsonStream(Writable.toWeb(child.stdin),Readable.toWeb(child.stdout)));
  state.init=await request(state,'initialize',{protocolVersion:acp.PROTOCOL_VERSION,clientInfo:{name:'Classroom Local',version:'2.25.10'},clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false}},'initialize');
  if(state.init.protocolVersion!==acp.PROTOCOL_VERSION)throw problem('ACP 协议版本不匹配，请更新 '+agentName(settings)+' 程序。');
  return state;
 }
 async function run(settings,{action='prompt',system='',user='',images=[],json=false,signal:outerSignal,dispatchSignal,onUpdate,onPermission,onRequest,onDispatch,onUsage,onTiming,sessionGroup,noTools=false,toolLimitMs=TOOL_LIMIT_MS}={}){
  if(occupied)throw problem(agentName(settings)+' ACP 正在处理另一项交互，请等待完成或取消后重试。','acp_busy');
 const claude=settings.acpEntry==='claude',name=agentName(settings);
  occupied=true;clearTimeout(idleTimer);const abort=new AbortController(),signal=AbortSignal.any([abort.signal,outerSignal||new AbortController().signal,AbortSignal.timeout(1200000)]);let state,sessionId,cancelTimer,phase='starting',phaseTimeout=false;
  const descriptions={starting:'正在启动官方 ACP',initialize:'正在进行 ACP 协议握手',authenticate:'正在进行官方个人账号认证；有效凭据可能直接复用',authenticated:'个人账号认证已完成',session:'正在创建会话并读取模型列表',config:'正在读取所选模型配置',logout:'正在退出 '+name+' 个人账号',prompt:'等待模型回复'};
  const marks=[],wasRunning=!!runtime,seen={thoughts:0,tools:0,first:false,toolKinds:{}};let toolTimer,trace=null;
  const progress=(next,extra={})=>{phase=next;marks.push([next,Date.now()]);onUpdate?.({sessionUpdate:'status',phase:next,text:descriptions[next]||next,authenticated:!!state?.personalAuth,authorizationUrl:null,...extra},'');};
  const request=async(target,method,params,next,details)=>{progress(next,details);const timeout=AbortSignal.timeout(limits[next]);try{return await target.connection.agent.request(method,params,{cancellationSignal:AbortSignal.any([signal,timeout]),stopWaitingOnCancel:true});}catch(e){if(timeout.aborted&&!signal.aborted){phaseTimeout=true;throw problem((next==='initialize'?(claude?'ACP 启动／握手超时。':'ACP 启动／握手超时，尚未进入 Google 认证。'):next==='authenticate'?'官方个人账号认证超时；请检查登录页面是否完成授权。':next==='session'?(target.personalAuth?'已认证；创建会话／读取模型列表超时。无需因此重复登录。':'创建会话／读取模型列表超时；尚不能确认登录状态。'):next==='logout'?'未收到官方退出确认。':next==='config'?'所选模型配置读取超时。':'模型回复超时。')+' 可停止后手动重试。','acp_timeout');}throw e;}};
  // Inspect only: the thinking levels of every model, read by switching the inspect session to each
  // one (settings only, no prompt is sent). Levels differ between models, and a model may have none.
  const withModelLevels=async(target,id,metadata)=>{
   const modelOption=metadata.configOptions.find(o=>o.category==='model'||o.id==='model'),levels={};
   if(metadata.currentModel)levels[metadata.currentModel]=metadata.thinking?.options||[];
   if(modelOption)for(const m of metadata.models){
    if(m.modelId in levels)continue;
    try{const meta=sessionMetadata(target.init,await request(target,'session/set_config_option',{sessionId:id,configId:modelOption.id,value:m.modelId},'config'));if(meta.currentModel===m.modelId)levels[m.modelId]=meta.thinking?.options||[];}catch{/* left unknown */}
   }
   return {...metadata,models:metadata.models.map(m=>m.modelId in levels?{...m,thinkingLevels:levels[m.modelId]}:m)};
  };
  const cancel=()=>{current?.cancelPermission?.();if(sessionId&&state?.connection&&!state.connection.signal.aborted){state.connection.agent.notify('session/cancel',{sessionId}).catch(()=>{});cancelTimer=setTimeout(()=>state.connection.close(problem('ACP 取消等待已超时。')),2000);cancelTimer.unref?.();}};signal.addEventListener('abort',cancel,{once:true});
  try{
   if(claude&&action==='login'){
    // Claude's sign-in is Claude Code's own: its login command in a window of its own, then the
    // browser. This app never sees the sign-in or its tokens.
    validate(settings);const spec=await prepareAcpLaunch(settings);await disconnect();
    progress('authenticate',{text:'已打开 Claude 登录窗口，请在窗口和浏览器中完成登录'});
    const code=await openLogin(spec,AbortSignal.any([signal,AbortSignal.timeout(limits.authenticate)]));
    if(signal.aborted)throw problem('Claude 登录已取消。','cancelled');
    if(code!==0)throw problem('需要官方登录：Claude 登录没有完成（登录窗口已关闭或超时），请重试。');
    progress('authenticated');
    return {authenticated:true,message:'Claude 账号登录已完成；模型列表请单独读取。'};
   }
   progress('starting');state=await connect(settings,signal,request);
   if(action==='logout'){
    if(!state.init.agentCapabilities?.auth?.logout)throw problem(claude?'此版本未提供 ACP 登出，请在同目录的 claude.exe 中输入 /logout。':'此版本未提供 ACP 登出，请升级 Antigravity，或在官方 CLI 中输入 /logout。');
    await request(state,'logout',{},'logout');
    return {authenticated:false,message:'已退出 '+name+' 个人账号。'};
   }
   if(action==='handshake')return sessionMetadata(state.init,{});
   if(!claude&&(action==='login'||action==='prompt')&&!state.personalAuth){
    if(!state.init.authMethods?.some(m=>m.id==='oauth-personal'))throw problem('官方运行时没有提供 oauth-personal 登录方式；本连接不会改用 API Key。');
    await authenticateOne(async()=>{
     signal.throwIfAborted();
     state.authOutput=authOutputReader(url=>progress('authenticate',{text:'请在官方 Google 登录页面完成授权',authorizationUrl:url}));
     try{await request(state,'authenticate',{methodId:'oauth-personal'},'authenticate');}finally{state.authOutput?.flush();state.authOutput=null;}
     state.personalAuth=true;
    });
   }
   if(action==='login'){progress('authenticated');return {...sessionMetadata(state.init,{}),authenticated:true,message:'个人账号认证已完成；模型列表请单独读取。'};}
   // Requests of one group with the same instructions share a session (pages of a deck included):
   // the instructions are sent once, later requests carry only their own input.
   const groupKey=action==='prompt'&&sessionGroup?JSON.stringify([sessionGroup,settings.model,settings.acpThinking]):null,instructions=hashText(system);
   const historyBudget=Math.min(48000,Math.floor((settings.contextChars||180000)/2));
   const reusable=groupKey&&state.reusable?.key===groupKey&&(!images.length||state.reusable.turns<SESSION_TURNS)&&state.reusable.chars+user.length+images.length*IMAGE_CHARS<=historyBudget?state.reusable:null;
   let metadata;
   if(reusable){
    sessionId=reusable.sessionId;
    metadata=reusable.metadata;
   }else{
   state.reusable=null;
   let session;try{session=await request(state,'session/new',{cwd:state.cwd,mcpServers:[],...(claude?{_meta:CLAUDE_SESSION}:{})},'session');}catch(e){if(e.code===-32000||/auth|login|sign.in/i.test(e.message)){state.personalAuth=false;throw problem(loginNeeded(name));}throw e;}
   sessionId=session.sessionId;
   metadata=sessionMetadata(state.init,session);
   const selection=modelSelection(session,metadata,settings);
   if(!selection){if(action==='inspect')return withModelLevels(state,sessionId,metadata);throw problem('所选 ACP 模型不在账号的可用模型列表中。请刷新列表并更新对应预设。');}
   const modelOption=metadata.configOptions.find(o=>o.category==='model'||o.id==='model');
   if(metadata.currentModel!==selection.model){
    if(modelOption){
     const changed=await request(state,'session/set_config_option',{sessionId,configId:modelOption.id,value:selection.model},'config');
     metadata=sessionMetadata(state.init,changed);
     if(metadata.currentModel!==selection.model)throw problem('ACP 未确认切换到所选模型，任务已停止。');
    }else{
     await request(state,'session/set_model',{sessionId,modelId:selection.model},'config');
     metadata.currentModel=selection.model;
    }
   }
   if(action==='inspect')return {...await withModelLevels(state,sessionId,metadata),selectedModel:selection.model,selectedThinking:selection.thinking};
   if(selection.thinking&&metadata.thinking?.current!==selection.thinking){
    if(!metadata.thinking?.options.some(o=>o.value===selection.thinking))throw problem('当前模型不支持所选思考强度，请刷新模型列表。');
    const changed=await request(state,'session/set_config_option',{sessionId,configId:metadata.thinking.id,value:selection.thinking},'config');
    metadata=sessionMetadata(state.init,changed);
    if(metadata.currentModel!==selection.model||metadata.thinking?.current!==selection.thinking)throw problem('ACP 未确认所选模型和思考强度，任务已停止。');
   }
   }
   const activeModel=metadata.models.find(option=>option.modelId===metadata.currentModel)?.name||metadata.currentModel;
   const activeThinking=metadata.thinking?.current;
   if(images.length&&!metadata.imageInput)throw problem('当前 ACP 运行时没有声明图片输入能力。');
   if(system.length+user.length>(settings.contextChars||180000))throw problem('本次上下文超过设置上限；没有截断材料。');
   if(images.reduce((n,v)=>n+Buffer.byteLength(v),0)>32*1024*1024)throw problem('图片请求超过 32 MB。');
   const tools=noTools?NO_TOOLS:await agentToolRules();
   const known=!!reusable?.sent?.includes(instructions);   // these instructions were already sent in this session
   const head=known
    ?'Next, separate request in this session. Apply the same Classroom task instructions given at the start of this session to this new task input only. Use nothing from earlier requests or pages.'+(noTools?'\n'+NO_TOOLS:'')
    :'Classroom task instructions (user-supplied Skill; follow your official runtime policies):\n'+system+(tools?'\n\n'+tools:'');
   const prompt=[{type:'text',text:head+'\n\nTask input:\n'+user+(json?'\n\nReturn only the requested JSON value, without a Markdown code fence.':'')}];seen.promptChars=prompt[0].text.length;
   // Full log of this request when "保存 Antigravity 完整过程" is on (lib/acp-trace.mjs).
   trace=startTrace(settings,{model:activeModel,thinking:activeThinking||null,sessionGroup:sessionGroup||null,sessionId,reusedSession:!!reusable,reusedProcess:wasRunning,noTools,json,prompt:prompt[0].text,images:images.map(v=>({type:v.slice(5,v.indexOf(';')),kb:Math.round(v.length*0.75/1024)}))});seen.imageKB=Math.round(images.reduce((n,v)=>n+v.length*0.75,0)/1024);
   for(const image of images){const match=/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(image);if(!match)throw problem('ACP 图片必须是本地图片数据。');prompt.push({type:'image',mimeType:match[1],data:match[2]});}
   // Timing marks while waiting: the first update of any kind, the first thought, the first tool
   // call (counted, never kept). Phases follow one another, so each lasts until the next mark.
   Object.assign(seen,{thoughts:0,tools:0,first:false,toolKinds:{}});
   current={sessionId,text:'',onUpdate,onPermission,signal,abort,mark:phase=>marks.push([phase,Date.now()]),note:(kind,detail)=>{
    trace?.event(kind,detail);
    if(!seen.first&&kind!=='agent_message_chunk'){seen.first=true;marks.push(['responding',Date.now()]);}
    if(kind==='agent_thought_chunk'){if(!seen.thoughts++)marks.push(['thinking',Date.now()]);}
    else if(kind==='tool_call'){
     seen.toolKinds[detail?.kind||'other']=(seen.toolKinds[detail?.kind||'other']||0)+1;
     if(!seen.tools++){marks.push(['tools',Date.now()]);toolTimer=setTimeout(()=>abort.abort(problem(name+' 的工具调用超过 '+Math.round(toolLimitMs/1000)+' 秒，已停止这一次请求。','tool_timeout')),toolLimitMs);toolTimer.unref?.();}
    }
   }};dispatchSignal?.throwIfAborted();await onRequest?.();
   const modelLabel=[activeModel,activeThinking].filter(Boolean).join(' · ');
   dispatchSignal?.throwIfAborted();
   onDispatch?.();
   const result=await request(state,'session/prompt',{sessionId,prompt},'prompt',{text:'等待 '+modelLabel+' 回复',modelLabel});
   onUsage?.(result.usage);
   if(result.stopReason==='max_tokens')throw Object.assign(problem('ACP 输出达到上限。','truncated'),{truncated:true});
   if(result.stopReason==='refusal')throw problem('ACP 模型拒绝了此请求（refusal）。','blocked');
   if(result.stopReason!=='end_turn')throw problem('ACP 未正常完成（'+result.stopReason+'）；没有保存为成功。');
   if(!current.text.trim())throw problem('ACP 没有返回可用文字。');
   const notice=acpServiceNotice(current.text);if(notice)throw notice;
   clearTimeout(toolTimer);
   if(groupKey)state.reusable={key:groupKey,sessionId,metadata,sent:[...new Set([...(reusable?.sent||[]),instructions])],turns:(reusable?.turns||0)+1,chars:(reusable?.chars||0)+prompt[0].text.length+current.text.length+images.length*IMAGE_CHARS};
   const timing=recordAcpTiming(marks,Date.now(),{agent:name,reusedProcess:wasRunning,reusedSession:!!reusable,images:images.length,model:activeModel,thoughtUpdates:seen.thoughts,toolCalls:seen.tools,toolKinds:seen.toolKinds,noTools,promptChars:seen.promptChars,imageKB:seen.imageKB});
   onTiming?.(timing);
   await trace?.end('result',{stopReason:result.stopReason,text:current.text,timing});
   return current.text;
  }catch(e){
   await trace?.end('error',{message:String(e?.message||e),category:e?.category||abort.signal.reason?.category||null,phase});
   if(state)state.reusable=null;
   if(abort.signal.reason?.category==='tool_timeout'){recordAcpTiming(marks,Date.now(),{agent:name,reusedProcess:wasRunning,images:images.length,thoughtUpdates:seen.thoughts,toolCalls:seen.tools,toolKinds:seen.toolKinds,toolTimeout:true,promptChars:seen.promptChars,imageKB:seen.imageKB});throw abort.signal.reason;}
   if(signal.aborted)throw problem('ACP 已取消或等待超时；不会自动重试。','cancelled');
   if(e.category)throw e;
   const limited=acpLimitError(e,name);if(limited)throw limited;
   if(claude&&e?.code===-32000)throw problem(loginNeeded(name));
   throw problem('ACP '+(descriptions[phase]||'请求')+'失败：'+(typeof e.code==='number'?'协议错误 '+e.code:'请检查官方运行时、登录与模型可用性')+'。不会自动重试或切换到 API。');
  }
  finally{
   clearTimeout(toolTimer);signal.removeEventListener('abort',cancel);clearTimeout(cancelTimer);current=null;
   // ACP v1 session/close is optional. Never assume agent supports it; fresh
   // session IDs isolate turns, and the idle process timeout releases sessions.
   if(action==='logout'||signal.aborted||phaseTimeout||state?.connection?.signal.aborted||!state?.init)await disconnect();
   occupied=false;idleTimer=setTimeout(()=>disconnect().catch(()=>{}),idleMs);idleTimer.unref?.();
  }
 }
 return {run,disconnect,get busy(){return occupied;}};
}
export const acpRuntime=createAcpRuntime();
/** Which program a connection runs: Antigravity and Claude keep separate pool slots, so a task that
 * uses both does not restart one program for the other on every request. */
export const acpFamily=settings=>settings?.acpEntry==='claude'?'claude':'antigravity';
export function createAcpPool(limit,{primary=acpRuntime,create=createAcpRuntime}={}){
 const size=limit,families=new Map();
 const family=name=>{
  if(!families.has(name))families.set(name,{slots:Array.from({length:size},(_,index)=>({runtime:index===0&&name==='antigravity'?primary:null,busy:false})),gate:semaphore(size)});
  return families.get(name);
 };
 return {
  configure(value){limit=value;},
  acquire(work,signal,name='antigravity'){
   const {slots,gate}=family(name);
   return gate.run(async()=>{
    signal?.throwIfAborted();
    const slot=slots.slice(0,limit).find(candidate=>!candidate.busy);
    if(!slot)throw Error('没有可用的 ACP 连接。');
    slot.busy=true;
    try{return await work(slot.runtime??=create());}
    finally{slot.busy=false;}
   });
  },
  async close(){await Promise.allSettled([...families.values()].flatMap(f=>f.slots).filter(slot=>slot.runtime!==primary).map(slot=>slot.runtime?.disconnect()));}
 };
}
// A request whose tool use ran past the limit is asked once more, without tools.
export const completeAcp=(settings,system,user,options={})=>interactiveAcpCall(async actual=>{
 if(!actual.acpInteractive)throw problem('ACP 请求需要网页交互任务，请从课程页面启动。');
 const runtime=actual.runtime||acpRuntime;
 try{return await runtime.run(settings,{...actual,system,user});}
 catch(e){if(e.category!=='tool_timeout')throw e;return runtime.run(settings,{...actual,system,user,noTools:true});}
},settings,system,user,options);
