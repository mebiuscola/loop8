import {parseJson} from './core.mjs';

const marker='{{referenceOutput}}';
const singleFormat='返回 JSON：{"chinese":"本段完整中文翻译"}。';
const batchFormat='返回 JSON：{"translations":[{"id":"原ID","chinese":"完整译文"}]}。按输入顺序逐项独立翻译，每个字符串 ID 原样出现一次。保留限定、否定、论证逻辑、歧义和出处，不编造。';
// 非订阅服务继续使用原指令。订阅仅用此旧版本定位已有缓存。
const BATCH_FORMAT='\n\nFor this batch, replace the single-paragraph output format with JSON {"translations":[{"id":"input ID","chinese":"complete translation"}]}. Apply the translation rules separately to each item and copy its ID exactly.';

export function referencePrompts(template,provider){
 const slot=template.includes(marker)?marker:singleFormat;
 const single=template.replace(slot,singleFormat),previousBatch=single+BATCH_FORMAT;
 if(provider.provider!=='chatgpt-plan')return {single,batch:previousBatch};
 const batch=template.includes(slot)?template.replace(slot,batchFormat):template+'\n'+batchFormat;
 return {single,batch,previousBatch};
}

export async function requestReferenceBatch(model,name,prompts,user,options){
 if(prompts.previousBatch&&model.cachedObject){
  // 和普通缓存一样尊重模型身份、主动重建与旧设置刷新。禁止拿缩短后的提示去匹配别的输入。
  const cached=model.cachedObject(name,prompts.previousBatch,user,raw=>{
   const rows=parseJson(raw)?.translations;
   const ids=new Set(options.referenceBatchIds);
   if(!Array.isArray(rows)||rows.length!==ids.size||!rows.every(r=>
    ids.delete(r?.id)&&typeof r.chinese==='string'&&r.chinese.trim()))throw Error('旧版翻译批次不完整。');
  },options);
  if(typeof cached==='string')return cached;
 }
 return model.text(name,prompts.batch,user,options);
}
