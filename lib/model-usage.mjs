import {recoveredCount} from './reference-recovery.mjs';
// 只保留计数和受限的标识符。禁止把请求、响应、异常、课程名或设置对象写入文件。
import {appendFile,mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {serialWriter} from './concurrency.mjs';
import {chatgptReport} from './chatgpt-usage.mjs';
import {MODEL_TASKS} from './model-routing.mjs';

const labels={...MODEL_TASKS,referenceCheck:'文献跨页检查',diagnostic:'连接测试',other:'其他请求'};
const metrics=['input','output','cached','reasoning','total'];
const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const percent=n=>Number.isFinite(n)&&n>=0&&n<=100;
const round=n=>Math.round(n*100)/100;
function tokenCounts(u){
 const input=count(u?.input_tokens??u?.prompt_tokens??u?.inputTokens);
 const output=count(u?.output_tokens??u?.completion_tokens??u?.outputTokens);
 const cached=count(u?.input_tokens_details?.cached_tokens??u?.prompt_tokens_details?.cached_tokens??u?.cachedReadTokens);
 const reasoning=count(u?.output_tokens_details?.reasoning_tokens??u?.completion_tokens_details?.reasoning_tokens??u?.thoughtTokens);
 const total=count(u?.total_tokens??u?.totalTokens)??(input!=null&&output!=null?count(input+output):null);
 return {input,output,cached,reasoning,total};
}
// 不假定某个槽固定为周限额。缺少窗口长度、数字或明确单位时不推算。
export function weeklyRemaining(headers){
 for(const slot of ['primary','secondary']){
  const prefix='x-codex-'+slot+'-';
  const value=headers.get(prefix+'used-percent');
  if(headers.get(prefix+'window-minutes')==='10080'&&/^\d+(\.\d+)?$/.test(value??'')&&percent(Number(value)))return round(100-Number(value));
 }
 return null;
}
function dayKey(time,offset=0){
 const d=new Date(time);d.setDate(d.getDate()+offset);
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function empty(){
 return {requests:0,failed:0,retries:0,known:0,input:null,output:null,cached:null,reasoning:null,total:null};
}
function add(row,event){
 row.requests++;if(event.failed)row.failed++;if(event.retry)row.retries++;
 if(count(event.total)!=null)row.known++;
 for(const key of metrics)if(count(event[key])!=null)row[key]=(row[key]??0)+event[key];
}
function group(map,key,meta,event){
 if(!map.has(key))map.set(key,{...meta,...empty()});
 add(map.get(key),event);
}
const identifier=value=>typeof value==='string'&&/^[\p{L}\p{N}._:/+() -]{1,100}$/u.test(value)&&!/(?:sk-|Bearer |https?:|@)/i.test(value)?value:'';
const weekMs=7*86400000;
function snapshot(records,now){
 let meter=null;
 for(const r of records){
  if(!percent(r.remaining)||r.at>now||now-r.at>=weekMs)continue;
  const point={at:r.at,remaining:r.remaining};
  if(r.action==='start')meter={start:point,end:null,points:null};
  else if(r.action==='end'&&meter&&!meter.end&&r.remaining<=meter.start.remaining){
   meter.end=point;meter.points=round(meter.start.remaining-r.remaining);
  }
 }
 return meter;
}

export function createUsage(dir,clock=Date.now){
 const serial=serialWriter();
 let warning=false;
 const file=day=>path.join(dir,day+'.jsonl');
 async function append(record){
  await mkdir(dir,{recursive:true});
  await appendFile(file(dayKey(record.at)),JSON.stringify(record)+'\n',{mode:0o600});
 }
 async function read(now){
  const records=[];
  // 多读一天以覆盖不足 168 小时、但已跨过七次午夜的手动测量。
  for(let i=-7;i<=0;i++){
   let raw;
   try{raw=await readFile(file(dayKey(now,i)),'utf8');}
   catch(e){if(e.code!=='ENOENT')warning=true;continue;}
   for(const line of raw.split('\n')){
    if(!line)continue;
    try{
     const r=JSON.parse(line);
     if(Number.isSafeInteger(r?.at))records.push(r);else warning=true;
    }catch{warning=true;}
   }
  }
  return records;
 }
 function localReuse(blocks){
  if(count(blocks)==null)return;
  return serial(()=>append({at:clock(),event:'referenceReuse',blocks})).catch(()=>{warning=true;});
 }
 function record(settings,options,usage,remaining,failed,retry,sizes,batch){
  const provider=['chatgpt-plan','antigravity-acp','claude-acp'].includes(settings.provider)?settings.provider:'api';
  const stage=options.usageStage??options.route;
  const task=Object.hasOwn(labels,stage)?stage:'other';
  const run=/^[\da-f-]{36}$/i.test(options.usageRun||'')?options.usageRun:null;
  const detail={at:clock(),task,run,provider,model:identifier(settings.model)||'未标明',
   effort:identifier(provider.endsWith('-acp')?settings.acpThinking:settings.reasoningEffort),
   failed,retry:!!(retry||options.usageRetry),...tokenCounts(usage)};
  if(provider==='chatgpt-plan'&&sizes){
   for(const key of ['instructionChars','payloadChars','sourceChars','blocks','termChars'])if(count(sizes[key])!=null)detail[key]=sizes[key];
   if(typeof sizes.repeated==='boolean')detail.repeated=sizes.repeated;
  }
  if(batch){
   detail.batch=batch;
   if(count(usage?.total_tokens??usage?.totalTokens)!=null)batch.totalSource='reported';
   else if(detail.total!=null)batch.totalSource='derived';
  }
  if(provider==='chatgpt-plan'&&percent(remaining))detail.weekly=remaining;
  return serial(()=>append(detail)).catch(()=>{warning=true;});
 }
 // 调用方只在传输实际开始时触发 dispatch，缓存、排队取消和预检失败不会记账。
 async function track(settings,options,send){
  let sent=false,failed=true,retry=false,usage,remaining,sizes;
  const reference=settings.provider==='chatgpt-plan'&&Array.isArray(options.referenceBlockIds);
  const started=performance.now();
  let batch,dispatched;
  function onDequeued(){if(reference)batch={queueMs:Math.round(performance.now()-started)};}
  function onDispatch(measures){
   if(sent){void record(settings,options,usage,remaining,true,retry,sizes);retry=true;}
   sent=true;sizes=measures;usage=remaining=undefined;
   if(reference){
    dispatched=performance.now();
    batch??={};
    batch.truncated=false;
    if(['items','chars','end','retry'].includes(options.batchStopReason))batch.stop=options.usageRetry?'retry':options.batchStopReason;
    if(['truncated','blocked','missing','transport','rate_limit','format'].includes(options.retryKind))batch.retryKind=options.retryKind;
    if(options.usageSeen instanceof Set){
     batch.resentBlocks=0;
     for(const id of options.referenceBlockIds){
      const key='block:'+id;
      if(options.usageSeen.has(key))batch.resentBlocks++;
      options.usageSeen.add(key);
     }
    }
   }
  }
  try{
   const result=await send({...options,onDispatch,onDequeued,onUsage:(u,w)=>{usage=u;remaining=w;}});
   failed=false;return result;
  }catch(error){
   if(sent&&batch&&error?.category==='truncated'){
    batch.truncated=true;
    batch.salvaged=recoveredCount(error)??0;
   }
   throw error;
  }finally{
   if(sent&&batch)batch.dispatchToEndMs=Math.round(performance.now()-dispatched);
   if(sent)await record(settings,options,usage,remaining,failed,retry,sizes,batch);
  }
 }
 function reading(data){
  return serial(async()=>{
   const {remaining,action}=data??{},at=clock();
   if(!percent(remaining)||!['start','end'].includes(action))throw Error('请填写 0 到 100 之间的每周剩余百分比。');
   const rows=await read(at),meter=snapshot(rows,at);
   if(action==='end'&&(!meter||meter.end||remaining>meter.start.remaining))throw Error('读数已回升、过期或缺少起点，请重新开始记录。');
   const entry={at,action,remaining:round(remaining)};
   try{await append(entry);}catch{throw Error('本机无法保存用量读数。');}
   return snapshot([...rows,entry],at);
  });
 }
 function report(period='week'){
  return serial(async()=>{
   if(!['today','week','measurement'].includes(period))throw Error('无效的用量统计时段。');
   const now=clock(),rows=await read(now),meter=snapshot(rows,now);
   const subscription=[],reuse=[],summary=empty(),groups=new Map(),days=new Map(),runs=new Map();
   let weekly=null;
   for(const r of rows){
    if(r.at>now)continue;
    if(percent(r.weekly)&&now-r.at<weekMs)weekly={remaining:r.weekly,at:r.at};
    const day=dayKey(r.at);
    if(period==='measurement'){
     if(!meter||r.at<meter.start.at||r.at>(meter.end?.at??now))continue;
    }else if(day<dayKey(now,period==='today'?0:-6))continue;
    if(r.event==='referenceReuse'&&count(r.blocks)!=null){reuse.push(r);continue;}
    if(typeof r.task!=='string'||!Object.hasOwn(labels,r.task))continue;
    if(r.provider==='chatgpt-plan')subscription.push(r);
    add(summary,r);
    const meta={label:labels[r.task],provider:r.provider,model:r.model,effort:r.effort};
    group(groups,JSON.stringify(meta),meta,r);
    group(days,day,{day},r);
    if(r.run&&r.task.startsWith('reference')){
     group(runs,r.run,{first:r.at},r);
     const run=runs.get(r.run);
     run.last=r.at;
     run[r.task]=(run[r.task]??0)+1;
    }
   }
   return {period,chatgpt:chatgptReport(subscription,labels,period,warning,reuse),summary,groups:[...groups.values()].sort((a,b)=>b.total-a.total||b.requests-a.requests),
    days:[...days.values()].reverse(),translations:[...runs.values()].sort((a,b)=>b.last-a.last).slice(0,20),meter,weekly,warning};
  });
 }
 return {track,report,reading,localReuse};
}
