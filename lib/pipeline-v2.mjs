import {createHash} from 'node:crypto';
import {unlink} from 'node:fs/promises';
import path from 'node:path';
import {json,save,parseJson} from './core.mjs';
import {serialWriter} from './concurrency.mjs';
import {complete} from './adapters.mjs';
import {failureKind} from './page-rounds.mjs';
import {modelIdentity,isAcpProvider,resultIdentity,resultSettings} from './model-routing.mjs';

const caches=new Map(),buckets=['entries','drafts','failures'];
const owners=e=>e.owners||(e.scope||e.slot?[{scope:e.scope,slot:e.slot}]:[]);
function detach(bucket,key,predicate){
 const entry=bucket[key],left=owners(entry).filter(owner=>!predicate(owner));
 if(left.length){entry.owners=left;Object.assign(entry,left.at(-1));}
 else delete bucket[key];
}
async function acquireCache(dir){
 const file=path.resolve(dir,'Parsed','.pipeline.json');
 let state=caches.get(file);
 if(!state){
  state={users:0,write:serialWriter(),active:new Set(),lastUse:new WeakMap(),forgotten:new Map(),clock:0,loaded:json(file,null)};
  caches.set(file,state);
 }
 state.users++;
 const release=()=>{if(--state.users===0)caches.delete(file);};
 try{await state.loaded;}catch(e){release();throw e;}
 return {file,state,release};
}
function cacheFor(state,disk){
 const cached=state.cache??=disk??{version:1,entries:{}};
 if(cached.version!==1||!cached.entries)throw Error('课程检查点格式无效，请保留文件并检查。');
 cached.drafts??={};cached.failures??={};
 return cached;
}
function fromMaterial(loc,id){
 if(loc.scope==='reference:'+id||loc.slot?.startsWith?.('reference:'+id+':'))return true;
 if(typeof loc.slot!=='string'||!loc.slot.startsWith('['))return false;
 try{const slot=JSON.parse(loc.slot);return slot[1]===id||slot[0]===id;}catch{return false;}
}
export async function readPipelineCache(dir){
 const {state,release}=await acquireCache(dir);
 try{const disk=await state.loaded;return await state.write(()=>structuredClone(state.cache??disk));}
 finally{release();}
}
async function discardCache(dir,match,clearDiagnostic){
 const {file,state,release}=await acquireCache(dir);
 try{
  state.forgotten.set(match,++state.clock);
  await state.write(async()=>{
   const disk=await state.loaded;
   if(state.cache||disk){
    const cached=cacheFor(state,disk);let changed=false;
    for(const name of buckets)for(const [key,entry] of Object.entries(cached[name])){
     if(owners(entry).some(match)){detach(cached[name],key,match);changed=true;}
    }
    if(changed)await save(file,cached);
   }
   if(clearDiagnostic){
    const last=path.join(dir,'Parsed','.last_model_failure.json'),failure=await json(last,null);
    if(failure&&match(failure))await unlink(last).catch(e=>{if(e.code!=='ENOENT')throw e;});
   }
  });
 }finally{release();}
}
export const forgetMaterialCache=(dir,sourceId,clearDiagnostic=false)=>discardCache(dir,loc=>fromMaterial(loc,sourceId),clearDiagnostic);
export const forgetSessionCache=(dir,sessionId)=>discardCache(dir,loc=>['session:'+sessionId,'analysis:'+sessionId,'week'].includes(loc.scope),true);
export const sharedCachePath=relative=>['.pipeline.json','.last_model_failure.json','context.json'].some(name=>
 relative==='Parsed/'+name||relative.endsWith('.tmp')&&(relative.startsWith('Parsed/'+name+'.')||relative.startsWith('Parsed/.'+name+'.')));

/**
 * Counts, per place a result belongs to (its cache scope), the saved results made with thinking or
 * output settings other than the ones now set for their function. now(route) gives {tag, model} for
 * a function's current model; results of another model, or without a record, are not counted.
 */
export function staleResults(cache,now){
 const counts={};
 for(const entry of Object.values(cache?.entries||{})){
  if(!entry?.tag||!entry.route)continue;
  let current;try{current=now(entry.route);}catch{continue;}
  if(!current||current.model!==entry.model||current.tag===entry.tag)continue;
  for(const scope of new Set(owners(entry).map(owner=>owner.scope)))counts[scope]=(counts[scope]||0)+1;
 }
 return counts;
}
export async function pipeline(dir,settings,{fresh=false,scope='legacy',onStatus=async()=>{},call=complete,backoff=ms=>new Promise(r=>setTimeout(r,ms)),signal,dispatchSignal=signal,refreshStale=false}={}){
 const {file,state,release}=await acquireCache(dir);
 let cached;
 try{cached=cacheFor(state,await state.loaded);}catch(e){release();throw e;}
 const {write,lastUse,active}=state,inflight=new Map(),touched=new Set(),scopes=new Set(),started=++state.clock;
 const persist=()=>write(()=>save(file,cached));
 active.add(touched);
 const mark=entry=>{
  const latest=lastUse.get(entry)??[];
  lastUse.set(entry,[{run:touched,at:++state.clock},...latest.filter(use=>use.run!==touched).slice(0,1)]);
 };
 const protectedEntry=(key,entry)=>(lastUse.get(entry)||[]).some(use=>use.run!==touched&&use.at>started)||[...active].some(run=>run!==touched&&run.has(key));
 const valid=(loc,since)=>[...state.forgotten].every(([match,at])=>at<=since||!match(loc));
 const same=(a,b)=>a.scope===b.scope&&a.slot===b.slot;
 const attach=(entry,loc)=>{entry.owners=owners(entry).filter(owner=>!same(owner,loc)).concat(loc);Object.assign(entry,loc);mark(entry);};
 let closed=false;
 function close(){
  if(closed)return;
  closed=true;
  for(const name of buckets)for(const key of touched){const entry=cached[name][key];if(entry)mark(entry);}
  active.delete(touched);release();
 }
 const redact=s=>{let value=String(s||'');for(const secret of [...['apiKey','parseApiKey','fallbackApiKey','mineruKey','mineruToken'].map(k=>settings[k]),...(settings.modelProfiles||[]).map(p=>p.apiKey),...(settings.redactionKeys||[])].filter(Boolean))value=value.replaceAll(secret,'[已隐藏密钥]');return value;};
 // A saved result is found by its request and its model only (docs/tasks/021-cache-reuse.md).
 const keyFor=(n,s,u,o={})=>{const actual=o.provider||settings,images=o.images||[];return createHash('sha256').update(JSON.stringify({v:2,name:n,system:s,user:u,model:resultIdentity(actual,{images:images.length>0}),images})).digest('hex');};
 // Results saved before 021 were found by the whole model setup (for API and ChatGPT models without
 // the thinking level, so their settings are not known: such entries get no tag and are never listed as older); they are moved to the new key the
 // first time the same request is made with the same setup, so nothing is made again.
 const legacyKeyFor=(n,s,u,o={})=>{const actual=o.provider||settings;return createHash('sha256').update(JSON.stringify({name:n,system:s,user:u,...(isAcpProvider(actual.provider)||actual.provider==='chatgpt-plan'?{provider:modelIdentity(actual)}:{}),model:actual.model,base:actual.baseUrl,tokens:actual.maxOutputTokens,tokenField:actual.outputTokenField,images:o.images||[]})).digest('hex');};
 const settingsOf=o=>resultSettings(o.provider||settings),stamp=o=>({tag:settingsOf(o),route:o.route??null,model:resultIdentity(o.provider||settings,{images:false})});
 function adopt(key,n,s,u,o){
  if(cached.entries[key]||cached.drafts[key])return;
  const legacy=legacyKeyFor(n,s,u,o);if(legacy===key)return;
  for(const name of buckets){const entry=cached[name][legacy];if(!entry)continue;delete cached[name][legacy];if(!cached[name][key])cached[name][key]=name==='entries'?{...entry,...stamp(o),...(isAcpProvider((o.provider||settings).provider)?{}:{tag:undefined})}:entry;}
 }
 // A result made with other thinking/output settings is used, and counted; a "redo old ones" run makes it again.
 const old=(entry,o)=>Boolean(entry?.tag)&&entry.tag!==settingsOf(o);
 const staleUsed=new Set();
 function location(name,user,options){let value;try{value=JSON.parse(user);}catch{}return {scope:options.cacheScope||(/^构建课程上下文/.test(name)?'materials':scope),slot:options.cacheSlot||JSON.stringify([name.replace(/(\d+)\/\d+$/,'$1'),value?.sourceId??null,value?.pageIndex??null,value?.part??null])};}
 async function failure(key,name,error,raw,attempts,loc,since){const record={...loc,stage:name,key,at:new Date().toISOString(),attempts,reason:redact(error.message),details:error.details,response:redact(raw).slice(0,150000),responseTruncated:String(raw||'').length>150000};if(valid(loc,since)){cached.failures[key]=record;mark(record);await persist();}await write(()=>{if(valid(loc,since))return save(path.join(dir,'Parsed','.last_model_failure.json'),record);});}
 function checkDispatch(){signal?.throwIfAborted();dispatchSignal?.throwIfAborted();}
 async function invoke(system,user,name,options){let retryKind;for(let a=0;;a++)try{checkDispatch();const {provider,...safe}=options,actual=provider||settings;if(signal)safe.signal=safe.signal?AbortSignal.any([signal,safe.signal]):signal;if(dispatchSignal)safe.dispatchSignal=dispatchSignal;if(actual.visionEnabled===false)safe.images=undefined;if(actual.contextChars&&system.length+user.length+1800>actual.contextChars)throw Error(name+'：超过此功能模型的 contextChars 配置，请提高额度或减少材料；没有截断必要原文。');if(a){safe.usageRetry=true;safe.retryKind=retryKind;}return await call(actual,system,user,safe);}catch(e){checkDispatch();if(!['transport','rate_limit'].includes(failureKind(e))||a>=2){e.providerFailure=!e.formatError;throw e;}retryKind=failureKind(e);await onStatus(`${name} · 网络退避 ${a+1}/2`);await backoff(1000*(a+1));}}
 async function request(name,system,user,validate,options,key){
  checkDispatch();const loc=location(name,user,options),since=state.clock;scopes.add(loc.scope);touched.add(key);
  const accept=async output=>{
   if(!valid(loc,since))return output;
   const previous=cached.entries[key],entry={owners:previous?owners(previous):[],name,output,created:new Date().toISOString(),...stamp(options)};staleUsed.delete(key);
   attach(entry,loc);cached.entries[key]=entry;
   for(const bucket of [cached.drafts,cached.failures])if(bucket[key])detach(bucket,key,owner=>same(owner,loc));
   for(const name of buckets)for(const [other,e] of Object.entries(cached[name])){
    if(other!==key&&!protectedEntry(other,e)&&owners(e).some(owner=>same(owner,loc)))detach(cached[name],other,owner=>same(owner,loc));
   }
   await persist();return output;
  };
  const force=fresh&&loc.scope===scope||refreshStale&&loc.scope===scope&&old(cached.entries[key],options),saved=!force&&cached.entries[key];if(saved)try{if(validate)validate(saved.output);if(old(saved,options))staleUsed.add(key);attach(saved,loc);return saved.output;}catch{if(options.repair){cached.drafts[key]={...loc,output:saved.output};mark(cached.drafts[key]);}if(!protectedEntry(key,saved))detach(cached.entries,key,owner=>same(owner,loc));}
  let raw='',error,attempts=0;
  async function check(value){
   if(!validate)return accept(value);
   const draft={...loc,output:value,at:new Date().toISOString()};
   if(valid(loc,since)){cached.drafts[key]=draft;mark(draft);await persist();}
   try{validate(value);return accept(value);}catch(e){
    if(!options.repair)throw e;
    await onStatus(name+' · 局部核对：'+e.message);
    try{const repaired=await options.repair({value,error:e,key});validate(repaired);return accept(repaired);}catch(next){if(next.regenerate){if(cached.drafts[key]===draft)delete cached.drafts[key];throw next;}next.localRepair=true;throw next;}
   }
  }
  if(!force&&options.repair&&cached.drafts[key])try{return await check(structuredClone(cached.drafts[key].output));}catch(e){error=e;raw=JSON.stringify(cached.drafts[key]?.output||'');if(e.localRepair){await failure(key,name,e,raw,0,loc,since);throw e;}}
  for(let i=0;i<(validate?3:1);i++){
   attempts=i+1;let retry='';if(i){await onStatus(`${name} · 核对失败，针对具体错误重试 ${i}/2`);const details=JSON.stringify({error:error?.message,details:error?.details,previousResponse:raw.slice(0,16000),responseExcerpted:raw.length>16000});retry='\n\nFormatting retry: correct this specific failure; preserve all evidence and valid content. Return one complete JSON object.\n'+details;}
   try{raw=await invoke(system,user+retry,name,{...options,usageRetry:!!i||options.usageRetry,...(i?{retryKind:'format',formatRetry:true}:{}),...(validate&&settings.structuredOutput!==false?{json:true}:{})});return await check(validate?parseJson(raw):raw);}catch(e){
    if((signal?.aborted||dispatchSignal?.aborted)&&(raw||e.rawResponse))await failure(key,name,e,e.rawResponse||raw,attempts,loc,since);
    checkDispatch();error=e;if(e.rawResponse)raw=e.rawResponse;if(e.localRepair||e.providerFailure||(!e.formatError&&(e.httpStatus||e.category||e.truncated||['transport','rate_limit'].includes(failureKind(e))))){await failure(key,name,e,e.rawResponse||raw,attempts,loc,since);throw e;}}
  }
  await failure(key,name,error,raw,attempts,loc,since);throw Error(`${name}：模型返回的 JSON 格式或字段连续 ${attempts} 次未通过。已保存当前失败与可恢复内容。原因：${error.message}`);
 }
 function once(name,system,user,validate,options={}){const key=keyFor(name,system,user,options);adopt(key,name,system,user,options);if(inflight.has(key))return inflight.get(key);const task=request(name,system,user,validate,options,key);inflight.set(key,task);task.then(()=>inflight.delete(key),()=>inflight.delete(key));return task;}
 return {text:(n,s,u,o)=>once(n,s,u,undefined,o),object:(n,s,u,v,o)=>once(n,s,u,v,o),remaining:(s,u)=>(settings.contextChars||Infinity)-s.length-u.length-1800,
  cachedObject(n,s,u,validate,options={}){const loc=location(n,u,options),key=keyFor(n,s,u,options);adopt(key,n,s,u,options);const entry=cached.entries[key];if(!entry||fresh&&loc.scope===scope||refreshStale&&loc.scope===scope&&old(entry,options))return;try{validate(entry.output);}catch{return;}if(old(entry,options))staleUsed.add(key);scopes.add(loc.scope);touched.add(key);attach(entry,loc);return entry.output;},
  close,
  /** How many results this run used that were made with other thinking/output settings. */
  staleUsed:()=>staleUsed.size,
  async settle(){await Promise.allSettled(inflight.values());await write(()=>{});},
  async finish(){
   if(closed)return;
   try{
    for(const name of buckets)for(const [key,e] of Object.entries(cached[name])){
     if(!touched.has(key)&&!protectedEntry(key,e)&&owners(e).some(owner=>scopes.has(owner.scope)))detach(cached[name],key,owner=>scopes.has(owner.scope));
    }
    await persist();
   }finally{close();}
  }};
}
