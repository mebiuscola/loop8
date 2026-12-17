// 不把正文挂到异常上。只允许同一进程内的调用方按异常对象取回一次。
const recovered=new WeakMap();
export const recoveredCount=error=>recovered.get(error)?.length;
export function takeRecovered(error){
 const rows=recovered.get(error);
 recovered.delete(error);
 return rows;
}

// 限定顶层 translations 数组，从开头连续读取扁平的 id/chinese 对。
// 遇到残缺对象停止，不能跳过任意坏数据去寻找后面的“合法”子串。
export function recoverReferenceRows(text,ids){
 const head=/^\s*\{\s*"translations"\s*:\s*\[\s*/.exec(text);
 if(!head||new Set(ids).size!==ids.length)return [];
 const expected=new Set(ids),rows=new Map();
 const string=/"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
 let pos=head[0].length;
 function space(){while(pos<text.length&&/\s/.test(text[pos]))pos++;}
 function eat(c){space();if(text[pos]!==c)return false;pos++;return true;}
 function read(){
  space();string.lastIndex=pos;
  const token=string.exec(text);if(!token)return;
  pos=string.lastIndex;
  return JSON.parse(token[0]);
 }
 while(eat('{')){
  const row={};
  for(let field=0;field<2;field++){
   if(field&&!eat(','))break;
   const key=read();
   if((key!=='id'&&key!=='chinese')||!eat(':'))return [];
   const value=read();
   if(value===undefined)break;
   if(Object.hasOwn(row,key))return [];
   row[key]=value;
   // 即使重复项的译文没有闭合，先前同一 ID 的结果也不再可信。
   if(key==='id'&&!expected.delete(value)){rows.delete(value);row.invalid=true;}
  }
  if(!eat('}'))break;
  if(!row.invalid&&row.id&&row.chinese?.trim())rows.set(row.id,{id:row.id,chinese:row.chinese.trim()});
  if(!eat(',')){
   if(eat(']')&&!/^\s*\}?\s*$/.test(text.slice(pos)))return [];
   break;
  }
 }
 return [...rows.values()];
}

export function rememberReferenceCut(error,ids,streamed,output){
 if(!Array.isArray(ids)||ids.length<2)return;
 const parts=(Array.isArray(output)?output:[]).flatMap(item=>item?.type==='message'&&Array.isArray(item.content)?item.content:[]);
 if(parts.some(p=>p?.type==='refusal'))return;
 const texts=parts.filter(p=>p?.type==='output_text');
 if(texts.length>1)return;
 const final=texts[0]?.text;
 if(streamed&&final&&streamed!==final)return;
 const text=streamed||final;
 if(typeof text==='string'&&text.length<=2_000_000)recovered.set(error,recoverReferenceRows(text,ids));
}
