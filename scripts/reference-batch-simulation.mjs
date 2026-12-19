// 只做离线评估，不读取课程目录，不初始化模型。候选参数不会改变正式分批。
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {referencePrompts} from '../lib/reference-prompts.mjs';
import {batchInput,planReferenceBatches,BATCH_CHARS,BATCH_ITEMS} from '../lib/reference-batches.mjs';
import {relevantReferenceTerms} from '../lib/reference-terms.mjs';

const prompts=referencePrompts(readFileSync(new URL('../skills/reference_translation.md',import.meta.url),'utf8'),{provider:'chatgpt-plan'});
export function fixtures(){
 const list=[];
 function add(name,n,size,kind='text',terms=[]){
  const items=Array.from({length:n},(_,i)=>{
   const length=typeof size==='function'?size(i):size;
   const start=(terms.length?'Motif ':'')+'“'+(i+1)+'”¹ ';
   return {id:String(i+1),page:1+Math.floor(i/6),index:i,kind,english:start.padEnd(length-1,'sample text ')+'.'};
  });
  list.push({name,items,terms});
  return items;
 }
 add('短脚注',120,i=>50+i%5*8,'footnote');
 add('书目',96,i=>90+i%6*6,'bibliography');
 add('标题',72,24,'heading');
 add('长短混合',80,i=>i%5===0?1300:70);
 add('普通长段',40,950);
 add('长引文',9,3100,'quote');
 add('超长单段',1,6400);
 const across=add('跨页段落',30,i=>i%7===0?530:90);
 across[5].endPage=across[5].page+1;
 add('密集术语',48,75,'text',[{english:'Motif',chinese:'母题',scope:'scope '.repeat(600),alternativeSenses:[{chinese:'动机',scope:'music'}]}]);
 add('极短尾批',13,65);
 const resumed=add('部分缓存续译',72,68);
 list.at(-1).items=resumed.filter((_,i)=>i%3!==0);
 return list;
}

export function simulateBatches(items,terms,limit,{contextChars=20000,outputBudget=4096}={}){
 const maxChars=Math.min(BATCH_CHARS,Math.floor(contextChars/4));
 const base=planReferenceBatches(items,maxChars).map(b=>b.items);
 function measure(group){
  const chars=group.reduce((s,i)=>s+i.english.length,0);
  const single=group.length===1,first=group[0];
  const payload=single?JSON.stringify({source:'Synthetic.pdf',pageIndex:first.page-1,kind:first.kind,english:first.english,
   referenceTerminology:relevantReferenceTerms(terms,first.english)}):batchInput('Synthetic.pdf',group,text=>relevantReferenceTerms(terms,text));
  const inputChars=(single?prompts.single:prompts.batch).length+payload.length+'Return one valid JSON object only.'.length;
  // 输出预留是筛选边界，不能当作实际 Token 预测。
  const outputReserve=chars+group.length*64+256;
  return {items:group,chars,inputChars,outputReserve};
 }
 function fits(group){
  if(group.length>limit||group.some(i=>i.english.length>200))return false;
  const b=measure(group);
  return b.chars<=Math.min(maxChars,2400)&&b.inputChars<=6000&&b.outputReserve<=outputBudget&&
   b.inputChars+b.outputReserve+1800<=contextChars;
 }
 if(limit<=BATCH_ITEMS)return base.map(measure);
 const result=[];
 // 仅重新划分连续短段区间，不向相邻普通批次借段。不能减少请求则保留原边界。
 for(let i=0;i<base.length;){
  if(!fits(base[i])){result.push(base[i++]);continue;}
  const start=i,part=[];
  while(i<base.length&&fits(base[i]))part.push(...base[i++]);
  const replacement=[];
  for(const item of part){
   const tail=replacement.at(-1);
   if(tail&&fits([...tail,item]))tail.push(item);
   else replacement.push([item]);
  }
  const tail=replacement.at(-1),prev=replacement.at(-2);
  if(prev&&tail.length<4){
   while(prev.length>tail.length+1&&fits([prev.at(-1),...tail]))tail.unshift(prev.pop());
  }
  if(replacement.length<i-start)result.push(...replacement);
  else result.push(...base.slice(start,i));
 }
 return result.map(measure);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log('合成场景 / 待译段数 / 12、16、20、24 段候选请求数');
 for(const {name,items,terms} of fixtures()){
  console.log(name,items.length,...[12,16,20,24].map(n=>simulateBatches(items,terms,n).length));
 }
 console.log('批量指令字符',prompts.previousBatch.length,'→',prompts.batch.length);
}
