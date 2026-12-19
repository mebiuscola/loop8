// 发送时只取长度。摘要仅在单次文献任务的 Set 中存活，不落盘、不跨任务关联。
import {createHash} from 'node:crypto';

export function measureChatGPT(body,options){
 const text=body.input[0].content[0].text;
 const sizes={instructionChars:body.instructions.length,payloadChars:text.length};
 const stage=options.usageStage??options.route;
 if(options.usageSeen instanceof Set&&stage?.startsWith('reference')){
  const digest=createHash('sha256').update(JSON.stringify([stage,body])).digest('hex');
  sizes.repeated=options.usageSeen.has(digest);
  options.usageSeen.add(digest);
 }
 if(stage==='referenceTranslation'||stage==='referenceTerms'){
  // 格式纠正请求有时在 JSON 后追加说明，不能将整段输入长度当成原文长度。
  let payload;try{payload=JSON.parse(options.formatRetry?text.split('\n\nFormatting retry:',1)[0]:text);}catch{return sizes;}
  const terms=stage==='referenceTerms';
  const items=terms?payload?.pages:payload?.items??[payload];
  const key=terms?'text':'english';
  if(Array.isArray(items)&&items.every(item=>typeof item?.[key]==='string')){
   sizes.sourceChars=items.reduce((total,item)=>total+item[key].length,0);
   if(!terms){
    sizes.blocks=items.length;
    if(Array.isArray(payload.referenceTerminology))sizes.termChars=JSON.stringify(payload.referenceTerminology).length-2;
   }
  }
 }
 return sizes;
}

const valid=n=>Number.isSafeInteger(n)&&n>=0;
const fmt=n=>n==null?'—':n.toLocaleString('zh-CN');
const ratio=(n,total)=>total>0&&n!=null?(100*n/total).toFixed(1)+'%':'—';
const sum=(rows,key)=>rows.reduce((s,r)=>valid(r[key])?(s??0)+r[key]:s,null);
const split=(rows,key)=>{
 const groups=new Map();
 for(const r of rows){
  if(!groups.has(r[key]))groups.set(r[key],[]);
  groups.get(r[key]).push(r);
 }
 return [...groups.values()];
};
function inconsistent(r){
 return (valid(r.input)&&valid(r.output)&&valid(r.total)&&r.input+r.output!==r.total)||
  (valid(r.cached)&&valid(r.input)&&r.cached>r.input)||(valid(r.reasoning)&&valid(r.output)&&r.reasoning>r.output);
}
function counts(rows){
 const known=rows.filter(r=>valid(r.total));
 return {requests:rows.length,known:known.length,total:sum(known,'total')};
}
function batchStats(rows){
 const body=rows.filter(r=>r.task==='referenceTranslation');
 const coverage=Object.fromEntries(['input','output','total','cached','reasoning'].map(key=>[key,body.filter(r=>valid(r[key])).length]));
 const batches=body.flatMap(r=>typeof r.batch?.truncated==='boolean'?[r.batch]:[]);
 const count=predicate=>batches.length?batches.filter(predicate).length:null;
 function histogram(key,values){
  if(!batches.some(b=>values.includes(b[key])))return null;
  return Object.fromEntries(values.map(value=>[value,count(b=>b[key]===value)]));
 }
 return {measured:batches.length,coverage,truncated:count(b=>b.truncated),
  salvaged:batches.length?sum(batches,'salvaged')??0:null,resentBlocks:sum(batches,'resentBlocks'),
  queueMs:sum(batches,'queueMs'),dispatchToEndMs:sum(batches,'dispatchToEndMs'),
  stops:histogram('stop',['chars','items','end','retry']),retries:histogram('retryKind',['truncated','missing','blocked','transport','rate_limit','format']),
  reportedTotals:count(b=>b.totalSource==='reported'),derivedTotals:count(b=>b.totalSource==='derived')};
}
function stats(rows){
 const sized=rows.filter(r=>valid(r.sourceChars)&&r.sourceChars>0&&valid(r.total)&&!inconsistent(r));
 const chars=sum(sized,'sourceChars');
 const result={...counts(rows),batch:batchStats(rows),measured:rows.filter(r=>valid(r.payloadChars)).length,
  mismatch:rows.filter(inconsistent).length,sourceChars:chars,sized:sized.length,
  perThousand:chars?Math.round(sum(sized,'total')*1000/chars):null};
 for(const key of ['input','output','cached','reasoning','blocks','instructionChars','payloadChars','termChars'])result[key]=sum(rows,key);
 return result;
}
function cost(c){
 if(!c.requests)return '0 次';
 return c.requests+' 次 / '+fmt(c.total)+' Token'+(c.known<c.requests?'（缺 '+(c.requests-c.known)+' 次）':'');
}
function diagnose(d){
 if(d.warning||d.known<d.requests||d.mismatch)return '先查数据完整性，缺失或不符的计数会影响优化判断。';
 if(!d.requests)return '此时段没有已结束的 ChatGPT 订阅请求。';
 if(d.flagged.requests){
  const stage=d.stages.filter(s=>s.flagged.requests).sort((a,b)=>b.flagged.total-a.flagged.total||b.flagged.requests-a.flagged.requests)[0];
  return '先查'+stage.label+'，其中 '+cost(stage.flagged)+' 涉及'+(stage.repeated.requests?'完整重发，请核对是否因失败或补译触发。':'失败或重试，请核对截断与补译。');
 }
 const top=d.stages[0];
 if(d.baseline){
  const lead='最近一次正文每千字符 '+fmt(d.baseline.latest)+' Token，之前 '+d.baseline.samples+' 次同模型、同推理设置的中位数为 '+fmt(d.baseline.median)+'。';
  if(d.baseline.latest<=d.baseline.median)return lead+'未高于可比记录的中位数。';
  const delta=k=>d.drivers[k]?d.drivers[k].latest-d.drivers[k].median:null;
  if(delta('input')==null||delta('output')==null)return lead+'输入输出明细不足，暂不能定位增量。';
  if(delta('output')>delta('input'))return lead+'输出增幅更大，先核对译文长度、文体和推理量。';
  return lead+'先核对输入。'+(delta('termChars')!=null&&delta('instructionChars')!=null&&delta('termChars')>0&&delta('termChars')>delta('instructionChars')?'随附术语的字符增量更大。':'可比较每批原文长度与指令开销。');
 }
 if(top.task==='referenceTranslation'){
  const terms=d.stages.find(s=>s.task==='referenceTerms');
  if(terms?.total)return '正文翻译用量最高，术语整理占 '+ratio(terms.total,d.total)+'。未发现重试或失败。'+(top.sized?'可比较每千字符用量和随附术语长度。':'旧记录缺少原文长度，暂不能判断是否需要优化。');
 }
 return top.label+'用量最高。未发现重试或失败，仅凭总量无法判断浪费。';
}

// 对比同模型、同推理选项、计数齐全且无补译或失败的正文批次。样本以运行区分。
function compare(batches){
 const series=batches.map(group=>{
  const body=group.filter(r=>r.task==='referenceTranslation');
  if(!body.length)return null;
  const s=stats(body),first=body[0];
  if(!first.model||first.model==='未标明'||s.sized!==body.length||
   body.some(r=>r.retry||r.failed||r.repeated||r.model!==first.model||r.effort!==first.effort))return null;
  const sample={model:first.model,effort:first.effort,total:s.perThousand};
  for(const key of ['input','output','instructionChars','termChars','reasoning']){
   if(body.every(r=>valid(r[key])))sample[key]=Math.round(s[key]*1000/s.sourceChars);
  }
  return sample;
 });
 const latest=series.shift();
 if(!latest)return {baseline:null,drivers:{}};
 const peers=series.filter(s=>s&&s.model===latest.model&&s.effort===latest.effort);
 if(peers.length<3)return {baseline:null,drivers:{}};
 function comparison(key){
  const values=peers.map(s=>s[key]).sort((a,b)=>a-b);
  const mid=Math.floor(values.length/2);
  return {latest:latest[key],samples:values.length,median:values.length%2?values[mid]:Math.round((values[mid-1]+values[mid])/2)};
 }
 const drivers={};
 for(const key of ['input','output','instructionChars','termChars','reasoning']){
  if(valid(latest[key])&&peers.every(s=>valid(s[key])))drivers[key]=comparison(key);
 }
 return {baseline:comparison('total'),drivers};
}

// 只使用固定标签和数字生成可复制文本，不带用户命名的模型、账号或运行标识。
export function chatgptReport(rows,labels,period,warning,reuse=[]){
 const d={...stats(rows),warning,stages:[],runs:[],localReuse:reuse.length?{runs:reuse.length,blocks:sum(reuse,'blocks')}:null};
 for(const [key,flag] of [['retries','retry'],['failures','failed'],['repeated','repeated']])d[key]=counts(rows.filter(r=>r[flag]===true));
 for(const group of split(rows,'task')){
  const task=group[0].task;
  const peak=group.reduce((max,r)=>valid(r.total)?Math.max(max??0,r.total):max,null);
  d.stages.push({...stats(group),task,label:labels[task],peak,flagged:counts(group.filter(r=>r.retry||r.failed||r.repeated)),retries:counts(group.filter(r=>r.retry)),
   failures:counts(group.filter(r=>r.failed)),repeated:counts(group.filter(r=>r.repeated))});
 }
 d.stages.sort((a,b)=>b.total-a.total||b.requests-a.requests);
 const ref=rows.filter(r=>r.run&&r.task.startsWith('reference'));
 const batches=split(ref,'run').sort((a,b)=>b.at(-1).at-a.at(-1).at).slice(0,20);
 Object.assign(d,compare(batches));
 d.runs=batches.map(group=>({...counts(group),last:group.at(-1).at,
  body:stats(group.filter(r=>r.task==='referenceTranslation')),
  terms:counts(group.filter(r=>r.task==='referenceTerms')),check:counts(group.filter(r=>r.task==='referenceCheck'))}));
 d.checked=ref.filter(r=>typeof r.repeated==='boolean').length;
 d.references=ref.length;
 d.flagged=counts(rows.filter(r=>r.retry||r.failed||r.repeated));
 d.advice=diagnose(d);
 const lines=['ChatGPT 订阅 · '+({today:'今天',week:'近七天',measurement:'记录时段'})[period]+' · '+cost(d),
  '输入 '+fmt(d.input)+'（缓存读取 '+fmt(d.cached)+'） · 输出 '+fmt(d.output)+'（推理 '+fmt(d.reasoning)+'）',
  '重试、失败或重发合并去重 '+cost(d.flagged)+'（需核查，不代表可全部节省）',
  '重试或补译 '+cost(d.retries)+' · 失败 '+cost(d.failures)+' · 同次文献重发 '+cost(d.repeated)+'（覆盖 '+d.checked+'/'+ref.length+' 次）',
  '计数不符 '+d.mismatch+' 次 · 有输入长度 '+d.measured+'/'+d.requests+' 次 · 未提供的数字记为 —，各项只加已知值，重叠项不累加。',
  d.advice];
 if(warning)lines.push('部分本机记录读写失败。');
 if(d.localReuse)lines.push('开始翻译时本地已完成 '+fmt(d.localReuse.blocks)+' 段（'+reuse.length+' 次核对，可跨次重复）。');
 const body=d.stages.find(s=>s.task==='referenceTranslation');
 if(body){
  const b=d.batch,c=b.coverage;
  lines.push('正文用量覆盖（共 '+body.requests+' 次） · 输入 '+c.input+' · 输出 '+c.output+' · 总量 '+c.total+' · 缓存 '+c.cached+' · 推理 '+c.reasoning);
  if(b.measured){
   lines.push('正文批次覆盖 '+b.measured+'/'+body.requests+' · 总量直报 '+b.reportedTotals+' · 补算 '+b.derivedTotals+' · 截断 '+b.truncated+' 次 · 可恢复 '+fmt(b.salvaged)+' 段 · 实际重发 '+fmt(b.resentBlocks)+' 段');
   if(b.stops)lines.push('分批结束 · 段数上限 '+b.stops.items+' · 字符上限 '+b.stops.chars+' · 末批 '+b.stops.end+' · 重试 '+b.stops.retry);
   if(b.retries)lines.push('重试原因 · 截断 '+b.retries.truncated+' · 缺段 '+b.retries.missing+' · 拒绝 '+b.retries.blocked+' · 传输 '+b.retries.transport+' · 限流 '+b.retries.rate_limit+' · 格式 '+b.retries.format);
   lines.push('累计排队 '+fmt(b.queueMs)+' 毫秒 · 派发至结束累计 '+fmt(b.dispatchToEndMs)+' 毫秒（并发时间重叠）');
  }else lines.push('旧记录缺少截断恢复和实际重发段数。');
 }
 if(d.baseline&&(d.flagged.requests||d.warning||d.mismatch||d.known<d.requests))lines.push('正文每千字符 '+fmt(d.baseline.latest)+' Token · 之前 '+d.baseline.samples+' 次同配置中位数 '+fmt(d.baseline.median)+'。');
 const metrics={input:'输入 Token',output:'输出 Token',reasoning:'其中推理 Token',instructionChars:'指令字符',termChars:'随附术语字符'};
 const details=Object.entries(d.drivers).map(([key,v])=>metrics[key]+' '+fmt(v.latest)+' / '+fmt(v.median));
 if(details.length)lines.push('每千原文字符（本次 / 过往中位数） · '+details.join(' · '));
 for(const s of d.stages){
  lines.push(s.label+'　'+cost(s)+' · 占已知总量 '+ratio(s.total,d.total)+' · 输入 '+fmt(s.input)+' · 输出 '+fmt(s.output)+' · 单次最高 '+fmt(s.peak));
  if(s.mismatch||s.known<s.requests)lines.push('  计数不符 '+s.mismatch+' 次 · 缺总量 '+(s.requests-s.known)+' 次');
  if(s.flagged.requests)lines.push('  重试 '+cost(s.retries)+' · 失败 '+cost(s.failures)+' · 重发 '+cost(s.repeated));
  if(s.measured)lines.push('  长度覆盖 '+s.measured+'/'+s.requests+' 次 · 指令 '+fmt(s.instructionChars)+' 字符 · 输入正文及结构 '+fmt(s.payloadChars)+' 字符'+(s.blocks!=null?' · '+fmt(s.blocks)+' 段 · 随附术语 '+fmt(s.termChars)+' 字符':''));
  if(s.sized)lines.push('  原文 '+fmt(s.sourceChars)+' 字符 · 每千原文字符 '+fmt(s.perThousand)+' Token（覆盖 '+s.sized+'/'+s.requests+' 次）');
 }
 for(const [i,r] of d.runs.slice(0,5).entries()){
  lines.push('文献运行 '+(i+1)+'（由近到远） · '+cost(r)+' · 正文 '+fmt(r.body.total)+' · 术语 '+fmt(r.terms.total)+' · 跨页 '+fmt(r.check.total)+' · 正文每千字符 '+fmt(r.body.perThousand));
 }
 lines.push('字符数按实际发送的文本长度统计，不等于 Token。仅统计本时段内结束的请求，无法换算套餐额度。');
 d.text=lines.join('\n');
 return d;
}
